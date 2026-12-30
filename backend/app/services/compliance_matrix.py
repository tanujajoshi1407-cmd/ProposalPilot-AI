"""Compliance Matrix generation and review service."""

from __future__ import annotations

import sqlite3
from typing import Literal

from pydantic import BaseModel, Field

from ..database import parse_json_field, rows_to_dicts, utc_now
from ..gemini_client import generate_structured_json, is_gemini_configured

ComplianceStatus = Literal[
    "Compliant",
    "Partially Compliant",
    "Non-Compliant",
    "Evidence Missing",
    "Pending Review",
]

ALLOWED_STATUSES = {
    "Compliant",
    "Partially Compliant",
    "Non-Compliant",
    "Evidence Missing",
    "Pending Review",
}


class MatrixEntry(BaseModel):
    req_id: str
    rfp_requirement: str
    source_ref: str = ""
    proposal_section: str = ""
    evidence_ref: str = ""
    status: ComplianceStatus = "Pending Review"
    remarks: str = ""


class ComplianceMatrixResult(BaseModel):
    entries: list[MatrixEntry] = Field(default_factory=list)


SYSTEM_PROMPT = """You are ProposalPilot AI's Compliance Matrix specialist.
Build an honest, traceable compliance matrix matching every RFP requirement to the draft proposal and verified company evidence.

Allowed statuses ONLY:
- Compliant
- Partially Compliant
- Non-Compliant
- Evidence Missing
- Pending Review

RULES:
- Never mark a requirement "Compliant" unless both the proposal addresses it AND verified evidence supports any company claims.
- Use "Evidence Missing" when proof is absent or marked [EVIDENCE GAP].
- Keep exact req_id, source_ref (RFP-P1, etc.), and evidence_ref (EV-01, etc.)."""


def _build_deterministic_matrix(
    conn: sqlite3.Connection,
    project_id: int,
    proposal_id: int | None,
    requirements: list[dict],
) -> None:
    now = utc_now()
    conn.execute("DELETE FROM compliance_items WHERE project_id = ?", (project_id,))
    for req in requirements:
        refs = parse_json_field(req["evidence_refs_json"], [])
        ev_status = (req["evidence_status"] or "pending").lower()
        if ev_status == "supported":
            comp_status = "Compliant" if proposal_id else "Pending Review"
            remarks = "Supported by linked company evidence."
        elif ev_status == "partial":
            comp_status = "Partially Compliant"
            remarks = "Partially supported; review missing proof before submission."
        elif ev_status == "gap":
            comp_status = "Evidence Missing"
            remarks = "[EVIDENCE GAP] Supporting company evidence is missing."
        else:
            comp_status = "Pending Review"
            remarks = "Link evidence and generate a proposal to confirm compliance."

        conn.execute(
            """
            INSERT INTO compliance_items (
                project_id, proposal_id, req_id, rfp_requirement,
                source_ref, proposal_section, evidence_ref, status, remarks, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                project_id,
                proposal_id,
                req["item_code"],
                f"{req['title']}: {req['description']}",
                req["source_ref"],
                "Compliance Response" if proposal_id else "",
                ", ".join(refs) if refs else "[EVIDENCE GAP]",
                comp_status,
                remarks,
                now,
            ),
        )


def generate_compliance_matrix(conn: sqlite3.Connection, project_id: int, use_ai: bool = True) -> dict:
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
    if not requirements:
        raise ValueError("No extracted RFP requirements found. Run RFP Intelligence first.")

    prop = conn.execute(
        "SELECT id, title, sections_json FROM proposals WHERE project_id = ? ORDER BY version DESC, id DESC LIMIT 1",
        (project_id,),
    ).fetchone()
    proposal_id = prop["id"] if prop else None

    if not use_ai or not is_gemini_configured():
        _build_deterministic_matrix(conn, project_id, proposal_id, requirements)
        conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (utc_now(), project_id))
        return get_compliance_matrix(conn, project_id)

    sections = parse_json_field(prop["sections_json"], []) if prop else []
    req_block = "\n".join(
        f"- {r['item_code']} ({r['source_ref']}): {r['title']} — {r['description']} "
        f"| Evidence: {', '.join(parse_json_field(r['evidence_refs_json'], [])) or '[EVIDENCE GAP]'} "
        f"(status={r['evidence_status']})"
        for r in requirements
    )
    prop_block = (
        "\n\n".join(f"[{s.get('title', '')}]\n{s.get('content', '')}" for s in sections)
        if sections
        else "No proposal generated yet."
    )

    user_prompt = (
        f"REQUIREMENTS:\n{req_block}\n\n"
        f"DRAFT PROPOSAL:\n{prop_block}\n\n"
        "Generate a compliance matrix entry for every requirement."
    )

    result: ComplianceMatrixResult = generate_structured_json(
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=ComplianceMatrixResult,
        temperature=0.1,
    )

    now = utc_now()
    conn.execute("DELETE FROM compliance_items WHERE project_id = ?", (project_id,))
    for entry in result.entries:
        conn.execute(
            """
            INSERT INTO compliance_items (
                project_id, proposal_id, req_id, rfp_requirement,
                source_ref, proposal_section, evidence_ref, status, remarks, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                project_id,
                proposal_id,
                entry.req_id.strip(),
                entry.rfp_requirement.strip(),
                entry.source_ref.strip(),
                entry.proposal_section.strip(),
                entry.evidence_ref.strip() or "[EVIDENCE GAP]",
                entry.status,
                entry.remarks.strip(),
                now,
            ),
        )

    conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))
    return get_compliance_matrix(conn, project_id)


def get_compliance_matrix(conn: sqlite3.Connection, project_id: int) -> dict:
    items = rows_to_dicts(
        conn.execute(
            """
            SELECT * FROM compliance_items
            WHERE project_id = ?
            ORDER BY id ASC
            """,
            (project_id,),
        ).fetchall()
    )

    status_counts = {s: 0 for s in [
        "Compliant",
        "Partially Compliant",
        "Non-Compliant",
        "Evidence Missing",
        "Pending Review",
    ]}
    for item in items:
        st = item["status"] if item["status"] in status_counts else "Pending Review"
        status_counts[st] += 1

    total = len(items)
    compliant_score = (
        round(((status_counts["Compliant"] + 0.5 * status_counts["Partially Compliant"]) / total) * 100, 1)
        if total > 0
        else None
    )

    return {
        "total": total,
        "status_counts": status_counts,
        "coverage_percent": compliant_score,
        "items": items,
    }


def update_compliance_item(
    conn: sqlite3.Connection,
    project_id: int,
    item_id: int,
    status: str | None = None,
    proposal_section: str | None = None,
    evidence_ref: str | None = None,
    remarks: str | None = None,
) -> dict:
    existing = conn.execute(
        "SELECT * FROM compliance_items WHERE id = ? AND project_id = ?",
        (item_id, project_id),
    ).fetchone()
    if not existing:
        raise LookupError("Compliance matrix item not found.")

    new_status = existing["status"]
    if status is not None:
        if status not in ALLOWED_STATUSES:
            raise ValueError(f"Status must be one of: {', '.join(sorted(ALLOWED_STATUSES))}")
        new_status = status

    conn.execute(
        """
        UPDATE compliance_items
        SET status = ?, proposal_section = ?, evidence_ref = ?, remarks = ?, updated_at = ?
        WHERE id = ? AND project_id = ?
        """,
        (
            new_status,
            proposal_section if proposal_section is not None else existing["proposal_section"],
            evidence_ref if evidence_ref is not None else existing["evidence_ref"],
            remarks if remarks is not None else existing["remarks"],
            utc_now(),
            item_id,
            project_id,
        ),
    )
    return get_compliance_matrix(conn, project_id)
