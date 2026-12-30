"""Risk Radar analysis service."""

from __future__ import annotations

import json
import sqlite3
from typing import Literal

from pydantic import BaseModel, Field

from ..database import rows_to_dicts, utc_now
from ..gemini_client import generate_structured_json

Severity = Literal["High", "Medium", "Low"]
RiskCategory = Literal[
    "ambiguous_clause",
    "eligibility",
    "unclear_deliverable",
    "tight_deadline",
    "penalty",
    "legal_contractual",
    "missing_information",
    "disqualification",
]


class ExtractedRisk(BaseModel):
    title: str
    explanation: str
    severity: Severity = "Medium"
    category: RiskCategory = "ambiguous_clause"
    source_ref: str = ""
    suggested_action: str = ""


class RiskRadarResult(BaseModel):
    overview: str = ""
    risks: list[ExtractedRisk] = Field(default_factory=list)


SYSTEM_PROMPT = """You are ProposalPilot AI's Risk Radar analyst.
Critically examine the provided RFP text for proposal, legal, compliance, operational, and disqualification risks.
Look specifically for:
- ambiguous clauses
- strict eligibility conditions
- unclear or unbounded deliverables
- tight or unrealistic deadlines
- penalties / liquidated damages / SLAs
- legal and contractual risks
- missing information (e.g., missing budget, missing submission portal, undefined acceptance criteria, missing evaluation rubric)
- conditions that could disqualify an applicant

STRICT RULES:
- Base every risk directly on the provided RFP text (or note missing standard information explicitly).
- Assign an honest severity: High, Medium, or Low.
- Always include the exact source_ref (e.g., RFP-P1, RFP-P2) when referencing a clause, or "Missing from RFP" for omitted critical terms.
- Provide a concrete, actionable suggested_action for each risk.
- Never fabricate contract clauses that do not exist."""


def _format_chunks(chunks: list[dict]) -> str:
    return "\n\n---\n\n".join(
        f"[{c['chunk_ref']}] ({c.get('section_title', '')})\n{c['content']}" for c in chunks
    )


def run_risk_analysis(conn: sqlite3.Connection, project_id: int) -> dict:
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
        raise ValueError("No extracted RFP text found. Upload a readable RFP document first.")

    user_prompt = (
        "Inspect the following RFP document excerpts and produce a complete Risk Radar report "
        "including explicit risks and important missing information.\n\n"
        f"{_format_chunks(rfp_chunks)}"
    )

    result: RiskRadarResult = generate_structured_json(
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=RiskRadarResult,
        temperature=0.15,
    )

    now = utc_now()
    primary_doc_id = rfp_chunks[0]["document_id"]
    conn.execute(
        "DELETE FROM rfp_items WHERE project_id = ? AND item_type = 'risk'",
        (project_id,),
    )

    for idx, risk in enumerate(result.risks, start=1):
        conn.execute(
            """
            INSERT INTO rfp_items (
                project_id, document_id, item_type, item_code, category,
                title, description, severity, mandatory, source_ref,
                suggested_action, evidence_refs_json, evidence_status,
                metadata_json, created_at
            ) VALUES (?, ?, 'risk', ?, ?, ?, ?, ?, 0, ?, ?, '[]', '', ?, ?)
            """,
            (
                project_id,
                primary_doc_id,
                f"RISK-{idx:02d}",
                risk.category,
                risk.title.strip(),
                risk.explanation.strip(),
                risk.severity,
                risk.source_ref.strip(),
                risk.suggested_action.strip(),
                json.dumps({"overview": result.overview.strip() if idx == 1 else ""}),
                now,
            ),
        )

    conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))
    return get_risk_analysis(conn, project_id)


def get_risk_analysis(conn: sqlite3.Connection, project_id: int) -> dict:
    items = rows_to_dicts(
        conn.execute(
            """
            SELECT * FROM rfp_items
            WHERE project_id = ? AND item_type = 'risk'
            ORDER BY
                CASE severity WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END,
                id ASC
            """,
            (project_id,),
        ).fetchall()
    )

    severity_counts = {"High": 0, "Medium": 0, "Low": 0}
    overview = ""
    formatted = []

    for item in items:
        sev = item["severity"] if item["severity"] in severity_counts else "Medium"
        severity_counts[sev] += 1
        meta = json.loads(item["metadata_json"]) if item["metadata_json"] else {}
        if meta.get("overview") and not overview:
            overview = meta["overview"]
        formatted.append({
            "id": item["id"],
            "item_code": item["item_code"],
            "category": item["category"],
            "title": item["title"],
            "explanation": item["description"],
            "severity": sev,
            "source_ref": item["source_ref"],
            "suggested_action": item["suggested_action"],
            "created_at": item["created_at"],
        })

    return {
        "overview": overview,
        "total": len(formatted),
        "severity_counts": severity_counts,
        "risks": formatted,
    }
