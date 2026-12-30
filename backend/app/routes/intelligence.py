"""Routes for RFP Intelligence, Risk Radar, Evidence Intelligence, Proposals, Auditing, Compliance Matrix, and Exports."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field

from ..database import db_session, row_to_dict
from ..gemini_client import GeminiAPIError, GeminiNotConfiguredError, GeminiTransientError
from ..services.auditor import get_audit_report, run_independent_audit
from ..services.compliance_matrix import (
    generate_compliance_matrix,
    get_compliance_matrix,
    update_compliance_item,
)
from ..services.evidence_service import (
    get_evidence_overview,
    run_evidence_mapping,
    update_manual_evidence_link,
)
from ..services.exporter import (
    export_compliance_csv,
    export_compliance_docx,
    export_compliance_pdf,
    export_proposal_docx,
    export_proposal_pdf,
    safe_filename,
)
from ..services.proposal_generator import (
    generate_proposal,
    get_latest_proposal,
    update_proposal_sections,
)
from ..services.rfp_analyzer import get_rfp_analysis, run_rfp_analysis
from ..services.risk_analyzer import get_risk_analysis, run_risk_analysis

router = APIRouter(prefix="/api/projects/{project_id}", tags=["intelligence"])


def _ensure_project(conn, project_id: int) -> dict:
    project = row_to_dict(conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone())
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    return project


def _handle_service_error(error: Exception):
    if isinstance(error, GeminiNotConfiguredError):
        raise HTTPException(status_code=503, detail=str(error)) from error
    if isinstance(error, GeminiTransientError):
        raise HTTPException(status_code=503, detail=str(error)) from error
    if isinstance(error, GeminiAPIError):
        raise HTTPException(status_code=502, detail=str(error)) from error
    if isinstance(error, LookupError):
        raise HTTPException(status_code=404, detail=str(error)) from error
    if isinstance(error, ValueError):
        raise HTTPException(status_code=400, detail=str(error)) from error
    raise HTTPException(status_code=500, detail=str(error)) from error


# --- RFP Intelligence ---
@router.get("/rfp-analysis")
def read_rfp_analysis(project_id: int):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        return get_rfp_analysis(conn, project_id)


@router.post("/rfp-analysis/run")
def trigger_rfp_analysis(project_id: int):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        try:
            return run_rfp_analysis(conn, project_id)
        except Exception as error:
            _handle_service_error(error)


# --- Risk Radar ---
@router.get("/risk-radar")
def read_risk_radar(project_id: int):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        return get_risk_analysis(conn, project_id)


@router.post("/risk-radar/run")
def trigger_risk_radar(project_id: int):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        try:
            return run_risk_analysis(conn, project_id)
        except Exception as error:
            _handle_service_error(error)


# --- Evidence Intelligence ---
class EvidenceLinkUpdate(BaseModel):
    evidence_refs: list[str] = Field(default_factory=list)
    status: str
    rationale: str = ""


@router.get("/evidence")
def read_evidence(project_id: int):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        return get_evidence_overview(conn, project_id)


@router.post("/evidence/map")
def trigger_evidence_mapping(project_id: int):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        try:
            return run_evidence_mapping(conn, project_id)
        except Exception as error:
            _handle_service_error(error)


@router.patch("/evidence/requirements/{item_id}")
def patch_evidence_link(project_id: int, item_id: int, payload: EvidenceLinkUpdate):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        try:
            return update_manual_evidence_link(
                conn,
                project_id=project_id,
                item_id=item_id,
                evidence_refs=payload.evidence_refs,
                status=payload.status,
                rationale=payload.rationale,
            )
        except Exception as error:
            _handle_service_error(error)


# --- AI Proposal Generator ---
class ProposalSectionEdit(BaseModel):
    title: str
    content: str
    source_refs: list[str] = Field(default_factory=list)
    evidence_refs: list[str] = Field(default_factory=list)


class ProposalUpdate(BaseModel):
    title: str | None = None
    sections: list[ProposalSectionEdit]


@router.get("/proposal")
def read_proposal(project_id: int):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        proposal = get_latest_proposal(conn, project_id)
        return {"proposal": proposal}


@router.post("/proposal/generate")
def trigger_proposal_generation(project_id: int):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        try:
            proposal = generate_proposal(conn, project_id)
            return {"proposal": proposal}
        except Exception as error:
            _handle_service_error(error)


@router.put("/proposal/{proposal_id}")
def save_proposal_edits(project_id: int, proposal_id: int, payload: ProposalUpdate):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        try:
            proposal = update_proposal_sections(
                conn,
                project_id=project_id,
                proposal_id=proposal_id,
                title=payload.title,
                sections=[s.model_dump() for s in payload.sections],
            )
            return {"proposal": proposal}
        except Exception as error:
            _handle_service_error(error)


# --- Independent AI Auditor ---
@router.get("/audit")
def read_audit(project_id: int):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        return get_audit_report(conn, project_id)


@router.post("/audit/run")
def trigger_audit(project_id: int):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        try:
            return run_independent_audit(conn, project_id)
        except Exception as error:
            _handle_service_error(error)


# --- Compliance Matrix ---
class ComplianceItemUpdate(BaseModel):
    status: str | None = None
    proposal_section: str | None = None
    evidence_ref: str | None = None
    remarks: str | None = None


@router.get("/compliance")
def read_compliance(project_id: int):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        return get_compliance_matrix(conn, project_id)


@router.post("/compliance/generate")
def trigger_compliance_generation(project_id: int, use_ai: bool = Query(default=True)):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        try:
            return generate_compliance_matrix(conn, project_id, use_ai=use_ai)
        except Exception as error:
            _handle_service_error(error)


@router.patch("/compliance/{item_id}")
def patch_compliance_item(project_id: int, item_id: int, payload: ComplianceItemUpdate):
    with db_session() as conn:
        _ensure_project(conn, project_id)
        try:
            return update_compliance_item(
                conn,
                project_id=project_id,
                item_id=item_id,
                status=payload.status,
                proposal_section=payload.proposal_section,
                evidence_ref=payload.evidence_ref,
                remarks=payload.remarks,
            )
        except Exception as error:
            _handle_service_error(error)


# --- Exports ---
@router.get("/export/proposal")
def export_proposal(project_id: int, format: str = Query(default="docx", pattern="^(docx|pdf)$")):
    with db_session() as conn:
        project = _ensure_project(conn, project_id)
        proposal = get_latest_proposal(conn, project_id)
        if not proposal:
            raise HTTPException(status_code=404, detail="No generated proposal available to export.")

    base_name = safe_filename(proposal.get("title") or project.get("name"), "proposal")
    if format == "pdf":
        data = export_proposal_pdf(project, proposal)
        media_type = "application/pdf"
        filename = f"{base_name}.pdf"
    else:
        data = export_proposal_docx(project, proposal)
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        filename = f"{base_name}.docx"

    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export/compliance")
def export_compliance(project_id: int, format: str = Query(default="pdf", pattern="^(pdf|docx|csv)$")):
    with db_session() as conn:
        project = _ensure_project(conn, project_id)
        matrix = get_compliance_matrix(conn, project_id)
        if matrix["total"] == 0:
            raise HTTPException(status_code=404, detail="No compliance matrix entries available to export.")

    base_name = safe_filename(f"{project.get('name', 'project')}_compliance_matrix", "compliance_matrix")
    if format == "csv":
        data = export_compliance_csv(matrix)
        media_type = "text/csv; charset=utf-8"
        filename = f"{base_name}.csv"
    elif format == "docx":
        data = export_compliance_docx(project, matrix)
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        filename = f"{base_name}.docx"
    else:
        data = export_compliance_pdf(project, matrix)
        media_type = "application/pdf"
        filename = f"{base_name}.pdf"

    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
