"""Independent AI Proposal Auditor service."""

from __future__ import annotations

import json
import sqlite3
from typing import Literal

from pydantic import BaseModel, Field

from ..database import parse_json_field, rows_to_dicts, utc_now
from ..gemini_client import generate_structured_json

AuditSeverity = Literal["High", "Medium", "Low"]
AuditCategory = Literal[
    "unsupported_claim",
    "missing_requirement",
    "contradiction",
    "unverified_statement",
    "missing_evidence",
    "incomplete_section",
    "compliance_failure",
]


class AuditFindingModel(BaseModel):
    severity: AuditSeverity = "Medium"
    category: AuditCategory = "missing_evidence"
    title: str
    explanation: str
    source_ref: str = ""
    proposal_section: str = ""
    recommendation: str = ""


class ScoreBreakdown(BaseModel):
    requirement_coverage: int = Field(ge=0, le=100)
    evidence_support: int = Field(ge=0, le=100)
    consistency_accuracy: int = Field(ge=0, le=100)
    completeness: int = Field(ge=0, le=100)


class IndependentAuditResult(BaseModel):
    readiness_score: int = Field(ge=0, le=100)
    score_rationale: str
    score_breakdown: ScoreBreakdown
    findings: list[AuditFindingModel] = Field(default_factory=list)


SYSTEM_PROMPT = """You are an INDEPENDENT, skeptical RFP Proposal Auditor.
You did NOT write the proposal. Your job is to rigorously catch every flaw BEFORE submission.

Check for:
1. unsupported_claim — any company factual claim not backed by verified evidence chunks.
2. missing_requirement — mandatory RFP requirements ignored or insufficiently addressed.
3. contradiction — conflicts between proposal sections, evidence, or RFP terms.
4. unverified_statement — dates, metrics, certifications, or promises with no proof.
5. missing_evidence — [EVIDENCE GAP] markers or absent documentation.
6. incomplete_section — thin, vague, or generic sections.
7. compliance_failure — breaches of deadlines, eligibility, submission, or formatting rules.

SCORING RULES:
- Never assign an arbitrary high score.
- Compute readiness_score honestly (0-100) directly aligned with score_breakdown:
  requirement_coverage (30%), evidence_support (30%), consistency_accuracy (20%), completeness (20%).
- Explain the exact deductions in score_rationale.
- Cite RFP source refs (RFP-P1, etc.) and proposal sections precisely."""


def run_independent_audit(
    conn: sqlite3.Connection,
    project_id: int,
    proposal_id: int | None = None,
) -> dict:
    if proposal_id:
        prop_row = conn.execute(
            "SELECT * FROM proposals WHERE id = ? AND project_id = ?",
            (proposal_id, project_id),
        ).fetchone()
    else:
        prop_row = conn.execute(
            "SELECT * FROM proposals WHERE project_id = ? ORDER BY version DESC, id DESC LIMIT 1",
            (project_id,),
        ).fetchone()

    if not prop_row:
        raise ValueError("Generate a proposal first before running the Independent AI Auditor.")

    target_proposal_id = prop_row["id"]
    sections = parse_json_field(prop_row["sections_json"], [])

    rfp_chunks = rows_to_dicts(
        conn.execute(
            """
            SELECT dc.chunk_ref, dc.content
            FROM document_chunks dc
            JOIN documents d ON d.id = dc.document_id
            WHERE dc.project_id = ? AND d.doc_role = 'rfp'
            ORDER BY dc.document_id, dc.page_number, dc.id
            """,
            (project_id,),
        ).fetchall()
    )
    requirements = rows_to_dicts(
        conn.execute(
            """
            SELECT item_code, category, mandatory, title, description, source_ref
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
            SELECT dc.chunk_ref, d.original_filename, dc.content
            FROM document_chunks dc
            JOIN documents d ON d.id = dc.document_id
            WHERE dc.project_id = ? AND d.doc_role = 'evidence'
            ORDER BY dc.document_id, dc.page_number, dc.id
            """,
            (project_id,),
        ).fetchall()
    )

    proposal_text = "\n\n".join(
        f"### {s.get('title', 'Section')}\n{s.get('content', '')}" for s in sections
    )
    rfp_text = "\n\n".join(f"[{c['chunk_ref']}]\n{c['content']}" for c in rfp_chunks)
    req_text = "\n".join(
        f"- {r['item_code']} ({'MANDATORY' if r['mandatory'] else 'Optional'}, {r['source_ref']}): "
        f"{r['title']} — {r['description']}"
        for r in requirements
    ) or "Refer directly to raw RFP text."
    ev_text = "\n\n".join(
        f"[{c['chunk_ref']}] ({c['original_filename']})\n{c['content']}" for c in evidence_chunks
    ) or "NO VERIFIED EVIDENCE DOCUMENTS UPLOADED."

    user_prompt = (
        "Perform an independent pre-submission audit on the proposal below.\n\n"
        f"RAW RFP EXCERPTS:\n{rfp_text}\n\n"
        f"EXTRACTED REQUIREMENTS:\n{req_text}\n\n"
        f"VERIFIED COMPANY EVIDENCE:\n{ev_text}\n\n"
        f"DRAFT PROPOSAL (Version {prop_row['version']} — {prop_row['title']}):\n{proposal_text}"
    )

    result: IndependentAuditResult = generate_structured_json(
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_model=IndependentAuditResult,
        temperature=0.1,
    )

    # Enforce weighted formula transparency so the headline score always matches breakdown.
    bd = result.score_breakdown
    weighted_score = round(
        bd.requirement_coverage * 0.30
        + bd.evidence_support * 0.30
        + bd.consistency_accuracy * 0.20
        + bd.completeness * 0.20,
        1,
    )

    now = utc_now()
    conn.execute("DELETE FROM audit_findings WHERE proposal_id = ?", (target_proposal_id,))

    findings_to_store = result.findings or [
        AuditFindingModel(
            severity="Low",
            category="incomplete_section",
            title="Audit completed with no critical defects flagged",
            explanation="Perform a final human review of pricing, signatures, and submission formatting.",
            source_ref="All",
            proposal_section="General",
            recommendation="Verify all [EVIDENCE GAP] markers and appendices before submitting.",
        )
    ]

    for idx, finding in enumerate(findings_to_store, start=1):
        conn.execute(
            """
            INSERT INTO audit_findings (
                project_id, proposal_id, finding_code, severity, category,
                title, explanation, source_ref, proposal_section, recommendation,
                readiness_score, score_rationale, score_breakdown_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                project_id,
                target_proposal_id,
                f"AUD-{idx:02d}",
                finding.severity,
                finding.category,
                finding.title.strip(),
                finding.explanation.strip(),
                finding.source_ref.strip(),
                finding.proposal_section.strip(),
                finding.recommendation.strip(),
                weighted_score,
                result.score_rationale.strip(),
                json.dumps(bd.model_dump()),
                now,
            ),
        )

    conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))
    return get_audit_report(conn, project_id, proposal_id=target_proposal_id)


def get_audit_report(
    conn: sqlite3.Connection,
    project_id: int,
    proposal_id: int | None = None,
) -> dict:
    if not proposal_id:
        prop = conn.execute(
            "SELECT id FROM proposals WHERE project_id = ? ORDER BY version DESC, id DESC LIMIT 1",
            (project_id,),
        ).fetchone()
        if not prop:
            return {
                "proposal_id": None,
                "readiness_score": None,
                "score_rationale": "",
                "score_breakdown": None,
                "severity_counts": {"High": 0, "Medium": 0, "Low": 0},
                "findings": [],
            }
        proposal_id = prop["id"]

    rows = rows_to_dicts(
        conn.execute(
            """
            SELECT * FROM audit_findings
            WHERE project_id = ? AND proposal_id = ?
            ORDER BY
                CASE severity WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END,
                id ASC
            """,
            (project_id, proposal_id),
        ).fetchall()
    )

    if not rows:
        return {
            "proposal_id": proposal_id,
            "readiness_score": None,
            "score_rationale": "",
            "score_breakdown": None,
            "severity_counts": {"High": 0, "Medium": 0, "Low": 0},
            "findings": [],
        }

    severity_counts = {"High": 0, "Medium": 0, "Low": 0}
    findings = []
    for r in rows:
        sev = r["severity"] if r["severity"] in severity_counts else "Medium"
        severity_counts[sev] += 1
        findings.append({
            "id": r["id"],
            "finding_code": r["finding_code"],
            "severity": sev,
            "category": r["category"],
            "title": r["title"],
            "explanation": r["explanation"],
            "source_ref": r["source_ref"],
            "proposal_section": r["proposal_section"],
            "recommendation": r["recommendation"],
            "created_at": r["created_at"],
        })

    return {
        "proposal_id": proposal_id,
        "readiness_score": rows[0]["readiness_score"],
        "score_rationale": rows[0]["score_rationale"],
        "score_breakdown": parse_json_field(rows[0]["score_breakdown_json"], {}),
        "severity_counts": severity_counts,
        "findings": findings,
    }
