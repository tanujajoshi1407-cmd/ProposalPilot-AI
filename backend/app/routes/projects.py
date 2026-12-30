"""Project management and workspace summary routes."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..database import db_session, row_to_dict, rows_to_dicts, utc_now

router = APIRouter(prefix="/api/projects", tags=["projects"])


class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    client_name: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=1000)


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    client_name: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    status: str | None = Field(default=None, max_length=40)


def _enrich_project(conn, project: dict) -> dict:
    pid = project["id"]
    rfp_docs = conn.execute(
        "SELECT COUNT(*) FROM documents WHERE project_id = ? AND doc_role = 'rfp'",
        (pid,),
    ).fetchone()[0]
    ev_docs = conn.execute(
        "SELECT COUNT(*) FROM documents WHERE project_id = ? AND doc_role = 'evidence'",
        (pid,),
    ).fetchone()[0]
    req_count = conn.execute(
        "SELECT COUNT(*) FROM rfp_items WHERE project_id = ? AND item_type = 'requirement'",
        (pid,),
    ).fetchone()[0]
    risk_count = conn.execute(
        "SELECT COUNT(*) FROM rfp_items WHERE project_id = ? AND item_type = 'risk'",
        (pid,),
    ).fetchone()[0]
    high_risk_count = conn.execute(
        "SELECT COUNT(*) FROM rfp_items WHERE project_id = ? AND item_type = 'risk' AND severity = 'High'",
        (pid,),
    ).fetchone()[0]
    evidence_gaps = conn.execute(
        "SELECT COUNT(*) FROM rfp_items WHERE project_id = ? AND item_type = 'requirement' AND evidence_status = 'gap'",
        (pid,),
    ).fetchone()[0]
    proposal_row = conn.execute(
        "SELECT id, version FROM proposals WHERE project_id = ? ORDER BY version DESC, id DESC LIMIT 1",
        (pid,),
    ).fetchone()
    audit_score = None
    if proposal_row:
        aud = conn.execute(
            "SELECT readiness_score FROM audit_findings WHERE proposal_id = ? LIMIT 1",
            (proposal_row["id"],),
        ).fetchone()
        if aud:
            audit_score = aud["readiness_score"]

    comp_total = conn.execute(
        "SELECT COUNT(*) FROM compliance_items WHERE project_id = ?",
        (pid,),
    ).fetchone()[0]
    comp_ok = conn.execute(
        "SELECT COUNT(*) FROM compliance_items WHERE project_id = ? AND status = 'Compliant'",
        (pid,),
    ).fetchone()[0]
    comp_part = conn.execute(
        "SELECT COUNT(*) FROM compliance_items WHERE project_id = ? AND status = 'Partially Compliant'",
        (pid,),
    ).fetchone()[0]
    compliance_percent = (
        round(((comp_ok + 0.5 * comp_part) / comp_total) * 100, 1) if comp_total > 0 else None
    )

    return {
        **project,
        "stats": {
            "rfp_documents": rfp_docs,
            "evidence_documents": ev_docs,
            "requirements": req_count,
            "risks": risk_count,
            "high_risks": high_risk_count,
            "evidence_gaps": evidence_gaps,
            "proposal_version": proposal_row["version"] if proposal_row else None,
            "readiness_score": audit_score,
            "compliance_total": comp_total,
            "compliance_percent": compliance_percent,
        },
    }


@router.get("")
def list_projects():
    with db_session() as conn:
        rows = rows_to_dicts(conn.execute("SELECT * FROM projects ORDER BY updated_at DESC, id DESC").fetchall())
        return {"projects": [_enrich_project(conn, r) for r in rows]}


@router.post("", status_code=201)
def create_project(payload: ProjectCreate):
    now = utc_now()
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO projects (name, client_name, description, status, created_at, updated_at)
            VALUES (?, ?, ?, 'active', ?, ?)
            """,
            (payload.name.strip(), payload.client_name.strip(), payload.description.strip(), now, now),
        )
        created = row_to_dict(conn.execute("SELECT * FROM projects WHERE id = ?", (cur.lastrowid,)).fetchone())
        return _enrich_project(conn, created)


@router.get("/{project_id}")
def get_project(project_id: int):
    with db_session() as conn:
        row = row_to_dict(conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone())
        if not row:
            raise HTTPException(status_code=404, detail="Project not found.")
        return _enrich_project(conn, row)


@router.patch("/{project_id}")
def update_project(project_id: int, payload: ProjectUpdate):
    with db_session() as conn:
        existing = row_to_dict(conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone())
        if not existing:
            raise HTTPException(status_code=404, detail="Project not found.")

        name = payload.name.strip() if payload.name is not None else existing["name"]
        client_name = payload.client_name.strip() if payload.client_name is not None else existing["client_name"]
        description = payload.description.strip() if payload.description is not None else existing["description"]
        status = payload.status.strip() if payload.status is not None else existing["status"]

        conn.execute(
            """
            UPDATE projects
            SET name = ?, client_name = ?, description = ?, status = ?, updated_at = ?
            WHERE id = ?
            """,
            (name, client_name, description, status, utc_now(), project_id),
        )
        updated = row_to_dict(conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone())
        return _enrich_project(conn, updated)
