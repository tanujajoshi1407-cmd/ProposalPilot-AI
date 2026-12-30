"""Evidence Intelligence service: organizing company proof and mapping to RFP items."""

from __future__ import annotations

import json
import sqlite3
from typing import Literal

from pydantic import BaseModel, Field

from ..database import parse_json_field, rows_to_dicts, utc_now
from ..gemini_client import generate_structured_json

EvidenceMatchStatus = Literal["supported", "partial", "gap"]


class RequirementEvidenceMatch(BaseModel):
    item_code: str
    evidence_refs: list[str] = Field(default_factory=list)
    status: EvidenceMatchStatus = "gap"
    rationale: str = ""


class EvidenceMappingResult(BaseModel):
    summary: str = ""
    mappings: list[RequirementEvidenceMatch] = Field(default_factory=list)


SYSTEM_PROMPT = """You are ProposalPilot AI's Evidence Intelligence Specialist.
Map ONLY verified company evidence chunks to the extracted RFP requirements.

STRICT RULES:
- NEVER fabricate company credentials, certifications, projects, financial figures, or capabilities.
- Use ONLY the exact chunk_ref IDs provided in the evidence list (e.g., EV-01, EV-01-S1, EV-02-P1).
- If no evidence chunk clearly proves a requirement, set evidence_refs=[], status="gap", and explain "[EVIDENCE GAP] ...".
- If evidence only partially addresses a requirement, set status="partial" and note what proof is missing.
- Set status="supported" ONLY when concrete evidence directly supports the requirement."""


def get_evidence_overview(conn: sqlite3.Connection, project_id: int) -> dict:
    docs = rows_to_dicts(
        conn.execute(
            """
            SELECT id, doc_role, original_filename, file_type, file_size, page_count,
                   word_count, extraction_status, extraction_error, category,
                   evidence_code, summary, created_at
            FROM documents
            WHERE project_id = ? AND doc_role = 'evidence'
            ORDER BY id ASC
            """,
            (project_id,),
        ).fetchall()
    )

    chunks_by_doc: dict[int, list[dict]] = {}
    all_chunks = rows_to_dicts(
        conn.execute(
            """
            SELECT dc.id, dc.document_id, dc.chunk_ref, dc.page_number, dc.section_title, dc.content
            FROM document_chunks dc
            JOIN documents d ON d.id = dc.document_id
            WHERE dc.project_id = ? AND d.doc_role = 'evidence'
            ORDER BY dc.document_id, dc.page_number, dc.id
            """,
            (project_id,),
        ).fetchall()
    )
    for chunk in all_chunks:
        chunks_by_doc.setdefault(chunk["document_id"], []).append(chunk)

    evidence_docs = []
    for doc in docs:
        doc_chunks = chunks_by_doc.get(doc["id"], [])
        evidence_docs.append({
            **doc,
            "chunk_count": len(doc_chunks),
            "chunk_refs": [c["chunk_ref"] for c in doc_chunks],
            "chunks": doc_chunks,
        })

    reqs = rows_to_dicts(
        conn.execute(
            """
            SELECT id, item_code, category, title, description, mandatory,
                   source_ref, evidence_refs_json, evidence_status, metadata_json
            FROM rfp_items
            WHERE project_id = ? AND item_type = 'requirement'
            ORDER BY id ASC
            """,
            (project_id,),
        ).fetchall()
    )

    mappings = []
    status_counts = {"supported": 0, "partial": 0, "gap": 0, "pending": 0}
    for req in reqs:
        refs = parse_json_field(req["evidence_refs_json"], [])
        meta = parse_json_field(req["metadata_json"], {})
        st = (req["evidence_status"] or "pending").lower()
        if st not in status_counts:
            st = "pending"
        status_counts[st] += 1
        mappings.append({
            "id": req["id"],
            "item_code": req["item_code"],
            "category": req["category"],
            "title": req["title"],
            "description": req["description"],
            "mandatory": bool(req["mandatory"]),
            "source_ref": req["source_ref"],
            "evidence_refs": refs,
            "status": st,
            "rationale": meta.get("evidence_rationale", ""),
        })

    return {
        "evidence_count": len(evidence_docs),
        "chunk_count": len(all_chunks),
        "evidence_documents": evidence_docs,
        "mappings": mappings,
        "status_counts": status_counts,
        "gap_count": status_counts["gap"],
    }


def run_evidence_mapping(conn: sqlite3.Connection, project_id: int) -> dict:
    reqs = rows_to_dicts(
        conn.execute(
            """
            SELECT id, item_code, category, title, description, source_ref, metadata_json
            FROM rfp_items
            WHERE project_id = ? AND item_type = 'requirement'
            ORDER BY id ASC
            """,
            (project_id,),
        ).fetchall()
    )
    if not reqs:
        raise ValueError("Run RFP Intelligence first so requirements exist to map evidence against.")

    evidence_chunks = rows_to_dicts(
        conn.execute(
            """
            SELECT dc.chunk_ref, dc.section_title, dc.content, d.original_filename, d.evidence_code, d.category
            FROM document_chunks dc
            JOIN documents d ON d.id = dc.document_id
            WHERE dc.project_id = ? AND d.doc_role = 'evidence'
            ORDER BY dc.document_id, dc.page_number, dc.id
            """,
            (project_id,),
        ).fetchall()
    )

    now = utc_now()
    if not evidence_chunks:
        # Honest deterministic gap marking when no evidence docs exist yet — no AI call needed.
        for req in reqs:
            meta = parse_json_field(req["metadata_json"], {})
            meta["evidence_rationale"] = (
                "[EVIDENCE GAP] No company evidence documents have been uploaded yet."
            )
            conn.execute(
                """
                UPDATE rfp_items
                SET evidence_refs_json = '[]', evidence_status = 'gap', metadata_json = ?
                WHERE id = ?
                """,
                (json.dumps(meta), req["id"]),
            )
        conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))
        return get_evidence_overview(conn, project_id)

    req_block = "\n".join(
        f"- {r['item_code']} ({r['category']}, {r['source_ref']}): {r['title']} — {r['description']}"
        for r in reqs
    )
    ev_block = "\n\n---\n\n".join(
        f"[{c['chunk_ref']}] File: {c['original_filename']} (Category: {c.get('category') or 'general'})\n{c['content']}"
        for c in evidence_chunks
    )
    valid_refs = {c["chunk_ref"] for c in evidence_chunks}

    user_prompt = (
        "Map the RFP requirements below strictly to the verified company evidence chunks.\n\n"
        f"RFP REQUIREMENTS:\n{req_block}\n\n"
        f"COMPANY EVIDENCE CHUNKS:\n{ev_block}"
    )

    result: EvidenceMappingResult = generate_structured_json(
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=EvidenceMappingResult,
        temperature=0.1,
    )

    by_code = {m.item_code.strip().upper(): m for m in result.mappings}

    for req in reqs:
        match = by_code.get(req["item_code"].upper())
        meta = parse_json_field(req["metadata_json"], {})
        if match:
            filtered_refs = [ref for ref in match.evidence_refs if ref in valid_refs]
            status = match.status
            rationale = match.rationale.strip()
            if not filtered_refs and status != "gap":
                status = "gap"
            if status == "gap" and "[EVIDENCE GAP]" not in rationale:
                rationale = f"[EVIDENCE GAP] {rationale or 'No supporting evidence document found.'}"
            meta["evidence_rationale"] = rationale
            conn.execute(
                """
                UPDATE rfp_items
                SET evidence_refs_json = ?, evidence_status = ?, metadata_json = ?
                WHERE id = ?
                """,
                (json.dumps(filtered_refs), status, json.dumps(meta), req["id"]),
            )
        else:
            meta["evidence_rationale"] = "[EVIDENCE GAP] No matching evidence identified."
            conn.execute(
                """
                UPDATE rfp_items
                SET evidence_refs_json = '[]', evidence_status = 'gap', metadata_json = ?
                WHERE id = ?
                """,
                (json.dumps(meta), req["id"]),
            )

    conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))
    return get_evidence_overview(conn, project_id)


def update_manual_evidence_link(
    conn: sqlite3.Connection,
    project_id: int,
    item_id: int,
    evidence_refs: list[str],
    status: str,
    rationale: str = "",
) -> dict:
    req = conn.execute(
        "SELECT id, metadata_json FROM rfp_items WHERE id = ? AND project_id = ? AND item_type = 'requirement'",
        (item_id, project_id),
    ).fetchone()
    if not req:
        raise LookupError("Requirement item not found.")

    allowed_status = {"supported", "partial", "gap", "pending"}
    normalized_status = status.lower().strip()
    if normalized_status not in allowed_status:
        raise ValueError("Invalid evidence status.")

    meta = parse_json_field(req["metadata_json"], {})
    clean_refs = [r.strip() for r in evidence_refs if r and r.strip()]
    note = rationale.strip()
    if normalized_status == "gap" and "[EVIDENCE GAP]" not in note:
        note = f"[EVIDENCE GAP] {note or 'Marked manually as missing evidence.'}"
    meta["evidence_rationale"] = note

    conn.execute(
        """
        UPDATE rfp_items
        SET evidence_refs_json = ?, evidence_status = ?, metadata_json = ?
        WHERE id = ?
        """,
        (json.dumps(clean_refs), normalized_status, json.dumps(meta), item_id),
    )
    conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (utc_now(), project_id))
    return get_evidence_overview(conn, project_id)
