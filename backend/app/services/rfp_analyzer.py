"""RFP Intelligence analysis service."""

from __future__ import annotations

import json
import sqlite3
from typing import Literal

from pydantic import BaseModel, Field

from ..database import parse_json_field, rows_to_dicts, utc_now
from ..gemini_client import generate_structured_json

RequirementCategory = Literal[
    "mandatory",
    "technical",
    "eligibility",
    "deadline",
    "deliverable",
    "required_document",
    "evaluation",
    "financial",
    "clause",
]


class ExtractedRequirement(BaseModel):
    category: RequirementCategory = "mandatory"
    title: str
    description: str
    mandatory: bool = True
    source_ref: str = ""
    details: str = ""


class RfpAnalysisResult(BaseModel):
    summary: str = ""
    requirements: list[ExtractedRequirement] = Field(default_factory=list)


SYSTEM_PROMPT = """You are ProposalPilot AI, an expert RFP Analyst.
Extract ONLY facts explicitly stated in the provided RFP text.
STRICT RULES:
- Never invent requirements, deadlines, evaluation weights, budgets, or clauses.
- Every extracted item MUST include its exact source_ref (e.g., RFP-P1, RFP-P2, RFP-S1) from the input text.
- If a date, figure, or detail is not present, omit it or explicitly note it is not stated.
- Categorize every item into one of:
  mandatory, technical, eligibility, deadline, deliverable, required_document, evaluation, financial, clause.
- Set mandatory=true only for required/must/shall obligations, deadlines, eligibility gates, or required submission documents.
- Return valid JSON matching the requested schema."""


def _format_chunks(chunks: list[dict]) -> str:
    parts = []
    for chunk in chunks:
        parts.append(f"[{chunk['chunk_ref']}] ({chunk.get('section_title', '')})\n{chunk['content']}")
    return "\n\n---\n\n".join(parts)


def run_rfp_analysis(conn: sqlite3.Connection, project_id: int) -> dict:
    rfp_chunks = rows_to_dicts(
        conn.execute(
            """
            SELECT dc.document_id, dc.chunk_ref, dc.page_number, dc.section_title, dc.content
            FROM document_chunks dc
            JOIN documents d ON d.id = dc.document_id
            WHERE dc.project_id = ? AND d.doc_role = 'rfp'
            ORDER BY dc.document_id, dc.page_number, dc.id
            """,
            (project_id,),
        ).fetchall()
    )

    if not rfp_chunks:
        raise ValueError("No extracted RFP text found. Upload a readable PDF or DOCX RFP first.")

    user_prompt = (
        "Analyze the following RFP document excerpts and extract all mandatory requirements, "
        "technical requirements, eligibility conditions, submission deadlines, deliverables, "
        "required documents, evaluation criteria, financial requirements, and important clauses.\n\n"
        f"{_format_chunks(rfp_chunks)}"
    )

    result: RfpAnalysisResult = generate_structured_json(
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=RfpAnalysisResult,
        temperature=0.1,
    )

    # Clear previous requirement analysis for this project only and store fresh results.
    now = utc_now()
    primary_doc_id = rfp_chunks[0]["document_id"]
    conn.execute(
        "DELETE FROM rfp_items WHERE project_id = ? AND item_type = 'requirement'",
        (project_id,),
    )

    for idx, req in enumerate(result.requirements, start=1):
        conn.execute(
            """
            INSERT INTO rfp_items (
                project_id, document_id, item_type, item_code, category,
                title, description, severity, mandatory, source_ref,
                suggested_action, evidence_refs_json, evidence_status,
                metadata_json, created_at
            ) VALUES (?, ?, 'requirement', ?, ?, ?, ?, '', ?, ?, '', '[]', 'pending', ?, ?)
            """,
            (
                project_id,
                primary_doc_id,
                f"REQ-{idx:02d}",
                req.category,
                req.title.strip(),
                req.description.strip(),
                1 if req.mandatory else 0,
                req.source_ref.strip(),
                json.dumps({"details": req.details.strip()}),
                now,
            ),
        )

    # Update primary RFP document summary if available.
    if result.summary.strip():
        conn.execute(
            "UPDATE documents SET summary = ? WHERE id = ?",
            (result.summary.strip(), primary_doc_id),
        )

    conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))

    return get_rfp_analysis(conn, project_id)


def get_rfp_analysis(conn: sqlite3.Connection, project_id: int) -> dict:
    items = rows_to_dicts(
        conn.execute(
            """
            SELECT * FROM rfp_items
            WHERE project_id = ? AND item_type = 'requirement'
            ORDER BY id ASC
            """,
            (project_id,),
        ).fetchall()
    )

    summary_row = conn.execute(
        """
        SELECT summary FROM documents
        WHERE project_id = ? AND doc_role = 'rfp' AND summary != ''
        ORDER BY id DESC LIMIT 1
        """,
        (project_id,),
    ).fetchone()

    formatted = []
    category_counts: dict[str, int] = {}
    for item in items:
        cat = item["category"]
        category_counts[cat] = category_counts.get(cat, 0) + 1
        formatted.append({
            "id": item["id"],
            "item_code": item["item_code"],
            "category": cat,
            "title": item["title"],
            "description": item["description"],
            "mandatory": bool(item["mandatory"]),
            "source_ref": item["source_ref"],
            "evidence_refs": parse_json_field(item["evidence_refs_json"], []),
            "evidence_status": item["evidence_status"],
            "metadata": parse_json_field(item["metadata_json"], {}),
            "created_at": item["created_at"],
        })

    return {
        "summary": summary_row["summary"] if summary_row else "",
        "total": len(formatted),
        "mandatory_count": sum(1 for i in formatted if i["mandatory"]),
        "category_counts": category_counts,
        "requirements": formatted,
    }
