"""AI Proposal Generator service."""

from __future__ import annotations

import json
import re
import sqlite3

from pydantic import BaseModel, Field

from ..database import parse_json_field, row_to_dict, rows_to_dicts, utc_now
from ..gemini_client import generate_structured_json

REQUIRED_SECTIONS = [
    "Executive Summary",
    "Company Profile",
    "Understanding of Requirements",
    "Technical Approach",
    "Implementation Plan",
    "Deliverables",
    "Project Timeline",
    "Team and Capabilities",
    "Relevant Experience",
    "Compliance Response",
]


class ProposalSection(BaseModel):
    title: str
    content: str
    source_refs: list[str] = Field(default_factory=list)
    evidence_refs: list[str] = Field(default_factory=list)
    has_evidence_gap: bool = False


class GeneratedProposal(BaseModel):
    title: str
    summary_notes: str = ""
    sections: list[ProposalSection] = Field(default_factory=list)


SYSTEM_PROMPT = """You are ProposalPilot AI, a senior proposal architect writing an evidence-grounded bid proposal.

CRITICAL ANTI-HALLUCINATION RULES:
- Every company-specific factual claim (years of experience, team size, certifications, past clients, revenue, tools, awards) MUST be supported by the provided verified evidence chunks.
- Cite RFP source refs (e.g., [RFP-P1]) and evidence refs (e.g., [EV-01]) inline where relevant.
- Whenever required company proof, timeline data, pricing, certifications, or experience is NOT present in the evidence chunks, explicitly write `[EVIDENCE GAP: explain precisely what is needed]`.
- NEVER invent company facts, dates, budgets, client names, or credentials to make the proposal look complete.
- Include ALL 10 sections in this exact order:
  1. Executive Summary
  2. Company Profile
  3. Understanding of Requirements
  4. Technical Approach
  5. Implementation Plan
  6. Deliverables
  7. Project Timeline
  8. Team and Capabilities
  9. Relevant Experience
  10. Compliance Response"""


def _normalize_section_title(title: str) -> str:
    """Strip accidental leading numbering like '1. ' or '02) ' before matching."""
    return re.sub(r"^\s*\d+[\.\)\-:]\s*", "", (title or "").strip()).strip()


def generate_proposal(conn: sqlite3.Connection, project_id: int) -> dict:
    project = row_to_dict(conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone())
    if not project:
        raise LookupError("Project not found.")

    rfp_chunks = rows_to_dicts(
        conn.execute(
            """
            SELECT dc.chunk_ref, dc.section_title, dc.content
            FROM document_chunks dc
            JOIN documents d ON d.id = dc.document_id
            WHERE dc.project_id = ? AND d.doc_role = 'rfp'
            ORDER BY dc.document_id, dc.page_number, dc.id
            """,
            (project_id,),
        ).fetchall()
    )
    if not rfp_chunks:
        raise ValueError("Upload an RFP document before generating a proposal.")

    requirements = rows_to_dicts(
        conn.execute(
            """
            SELECT item_code, category, title, description, source_ref, evidence_refs_json, evidence_status
            FROM rfp_items
            WHERE project_id = ? AND item_type = 'requirement'
            ORDER BY id ASC
            """,
            (project_id,),
        ).fetchall()
    )
    evidence_chunks = rows_to_dicts(
        conn.execute(
            """
            SELECT dc.chunk_ref, d.original_filename, d.category, dc.content
            FROM document_chunks dc
            JOIN documents d ON d.id = dc.document_id
            WHERE dc.project_id = ? AND d.doc_role = 'evidence'
            ORDER BY dc.document_id, dc.page_number, dc.id
            """,
            (project_id,),
        ).fetchall()
    )

    rfp_text = "\n\n".join(f"[{c['chunk_ref']}]\n{c['content']}" for c in rfp_chunks)
    req_text = (
        "\n".join(
            f"- {r['item_code']} [{r['category']}] ({r['source_ref']}): {r['title']} — {r['description']} "
            f"| Evidence: {', '.join(parse_json_field(r['evidence_refs_json'], [])) or '[EVIDENCE GAP]'}"
            for r in requirements
        )
        if requirements
        else "No pre-extracted requirements yet. Derive directly from the RFP text below."
    )
    ev_text = (
        "\n\n".join(
            f"[{c['chunk_ref']}] ({c['original_filename']} - {c.get('category') or 'evidence'})\n{c['content']}"
            for c in evidence_chunks
        )
        if evidence_chunks
        else "NO COMPANY EVIDENCE UPLOADED. Mark all company-specific claims with [EVIDENCE GAP]."
    )

    user_prompt = (
        f"PROJECT: {project['name']}\n"
        f"CLIENT: {project.get('client_name') or 'Not specified'}\n"
        f"DESCRIPTION: {project.get('description') or ''}\n\n"
        f"EXTRACTED RFP REQUIREMENTS:\n{req_text}\n\n"
        f"RAW RFP EXCERPTS:\n{rfp_text}\n\n"
        f"VERIFIED COMPANY EVIDENCE:\n{ev_text}\n\n"
        "Draft the complete 10-section proposal strictly grounded in the evidence above."
    )

    result: GeneratedProposal = generate_structured_json(
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=GeneratedProposal,
        temperature=0.25,
    )

    sections_payload = []
    seen_titles: set[str] = set()
    for sec in result.sections:
        clean_title = _normalize_section_title(sec.title)
        key = clean_title.lower()
        if not clean_title or key in seen_titles:
            continue
        seen_titles.add(key)
        has_gap = sec.has_evidence_gap or "[EVIDENCE GAP" in sec.content.upper()
        sections_payload.append({
            "title": clean_title,
            "content": sec.content.strip(),
            "source_refs": sec.source_refs,
            "evidence_refs": sec.evidence_refs,
            "has_evidence_gap": has_gap,
        })

    # Ensure all 10 required sections appear even if a model omitted one.
    for req_title in REQUIRED_SECTIONS:
        if req_title.lower() not in seen_titles:
            sections_payload.append({
                "title": req_title,
                "content": f"[EVIDENCE GAP: Content for '{req_title}' requires verified company input.]",
                "source_refs": [],
                "evidence_refs": [],
                "has_evidence_gap": True,
            })

    version_row = conn.execute(
        "SELECT COALESCE(MAX(version), 0) AS max_v FROM proposals WHERE project_id = ?",
        (project_id,),
    ).fetchone()
    next_version = int(version_row["max_v"]) + 1
    now = utc_now()

    cur = conn.execute(
        """
        INSERT INTO proposals (project_id, version, title, sections_json, summary_notes, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)
        """,
        (
            project_id,
            next_version,
            result.title.strip() or f"{project['name']} Proposal",
            json.dumps(sections_payload),
            result.summary_notes.strip(),
            now,
            now,
        ),
    )
    conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))
    return get_latest_proposal(conn, project_id, proposal_id=cur.lastrowid)


def get_latest_proposal(
    conn: sqlite3.Connection,
    project_id: int,
    proposal_id: int | None = None,
) -> dict | None:
    if proposal_id:
        row = conn.execute(
            "SELECT * FROM proposals WHERE id = ? AND project_id = ?",
            (proposal_id, project_id),
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT * FROM proposals WHERE project_id = ? ORDER BY version DESC, id DESC LIMIT 1",
            (project_id,),
        ).fetchone()

    if not row:
        return None

    sections = parse_json_field(row["sections_json"], [])
    gap_count = sum(1 for s in sections if "[EVIDENCE GAP" in (s.get("content") or "").upper())
    return {
        "id": row["id"],
        "project_id": row["project_id"],
        "version": row["version"],
        "title": row["title"],
        "summary_notes": row["summary_notes"],
        "status": row["status"],
        "sections": sections,
        "evidence_gap_sections": gap_count,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def update_proposal_sections(
    conn: sqlite3.Connection,
    project_id: int,
    proposal_id: int,
    title: str | None,
    sections: list[dict],
) -> dict:
    row = conn.execute(
        "SELECT * FROM proposals WHERE id = ? AND project_id = ?",
        (proposal_id, project_id),
    ).fetchone()
    if not row:
        raise LookupError("Proposal not found.")

    cleaned_sections = []
    for sec in sections:
        content = (sec.get("content") or "").strip()
        cleaned_sections.append({
            "title": (sec.get("title") or "Untitled Section").strip(),
            "content": content,
            "source_refs": sec.get("source_refs") or [],
            "evidence_refs": sec.get("evidence_refs") or [],
            "has_evidence_gap": "[EVIDENCE GAP" in content.upper(),
        })

    new_title = title.strip() if title and title.strip() else row["title"]
    now = utc_now()
    conn.execute(
        """
        UPDATE proposals
        SET title = ?, sections_json = ?, updated_at = ?
        WHERE id = ? AND project_id = ?
        """,
        (new_title, json.dumps(cleaned_sections), now, proposal_id, project_id),
    )
    conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))
    return get_latest_proposal(conn, project_id, proposal_id=proposal_id)
