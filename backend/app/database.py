"""SQLite database initialization and helpers for ProposalPilot AI."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator

from .config import DB_PATH


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """Create database tables if they do not exist and seed an initial project if empty."""
    with db_session() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                client_name TEXT DEFAULT '',
                description TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'active',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS documents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                doc_role TEXT NOT NULL CHECK(doc_role IN ('rfp', 'evidence')),
                original_filename TEXT NOT NULL,
                stored_filename TEXT NOT NULL,
                relative_path TEXT NOT NULL,
                file_type TEXT NOT NULL CHECK(file_type IN ('pdf', 'docx')),
                file_size INTEGER NOT NULL DEFAULT 0,
                page_count INTEGER NOT NULL DEFAULT 0,
                word_count INTEGER NOT NULL DEFAULT 0,
                extraction_status TEXT NOT NULL DEFAULT 'ok',
                extraction_error TEXT DEFAULT '',
                category TEXT DEFAULT '',
                evidence_code TEXT DEFAULT '',
                summary TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS document_chunks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                document_id INTEGER NOT NULL,
                project_id INTEGER NOT NULL,
                chunk_ref TEXT NOT NULL,
                page_number INTEGER,
                section_title TEXT DEFAULT '',
                content TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS rfp_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                document_id INTEGER,
                item_type TEXT NOT NULL CHECK(item_type IN ('requirement', 'risk')),
                item_code TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'general',
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                severity TEXT DEFAULT '',
                mandatory INTEGER NOT NULL DEFAULT 0,
                source_ref TEXT DEFAULT '',
                suggested_action TEXT DEFAULT '',
                evidence_refs_json TEXT NOT NULL DEFAULT '[]',
                evidence_status TEXT DEFAULT '',
                metadata_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
                FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS proposals (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                version INTEGER NOT NULL DEFAULT 1,
                title TEXT NOT NULL,
                sections_json TEXT NOT NULL,
                summary_notes TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'draft',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS audit_findings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                proposal_id INTEGER NOT NULL,
                finding_code TEXT NOT NULL,
                severity TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'general',
                title TEXT NOT NULL,
                explanation TEXT NOT NULL,
                source_ref TEXT DEFAULT '',
                proposal_section TEXT DEFAULT '',
                recommendation TEXT DEFAULT '',
                readiness_score REAL,
                score_rationale TEXT DEFAULT '',
                score_breakdown_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
                FOREIGN KEY (proposal_id) REFERENCES proposals(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS compliance_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                proposal_id INTEGER,
                req_id TEXT NOT NULL,
                rfp_requirement TEXT NOT NULL,
                source_ref TEXT DEFAULT '',
                proposal_section TEXT DEFAULT '',
                evidence_ref TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'Pending Review',
                remarks TEXT DEFAULT '',
                updated_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
                FOREIGN KEY (proposal_id) REFERENCES proposals(id) ON DELETE SET NULL
            );

            CREATE INDEX IF NOT EXISTS idx_documents_project ON documents(project_id);
            CREATE INDEX IF NOT EXISTS idx_chunks_document ON document_chunks(document_id);
            CREATE INDEX IF NOT EXISTS idx_chunks_project ON document_chunks(project_id);
            CREATE INDEX IF NOT EXISTS idx_rfp_items_project_type ON rfp_items(project_id, item_type);
            CREATE INDEX IF NOT EXISTS idx_proposals_project ON proposals(project_id);
            CREATE INDEX IF NOT EXISTS idx_audit_proposal ON audit_findings(proposal_id);
            CREATE INDEX IF NOT EXISTS idx_compliance_project ON compliance_items(project_id);
            """
        )

        # Ensure at least one initial workspace exists without ever wiping existing data.
        count = conn.execute("SELECT COUNT(*) FROM projects").fetchone()[0]
        if count == 0:
            now = utc_now()
            conn.execute(
                """
                INSERT INTO projects (name, client_name, description, status, created_at, updated_at)
                VALUES (?, ?, ?, 'active', ?, ?)
                """,
                (
                    "Untitled Proposal",
                    "",
                    "Upload an RFP and company evidence documents to start analyzing.",
                    now,
                    now,
                ),
            )


def row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    return dict(row)


def rows_to_dicts(rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    return [dict(r) for r in rows]


def parse_json_field(value: Any, fallback: Any) -> Any:
    if not value:
        return fallback
    if isinstance(value, (dict, list)):
        return value
    try:
        return json.loads(value)
    except (TypeError, json.JSONDecodeError):
        return fallback


def next_evidence_code(conn: sqlite3.Connection, project_id: int) -> str:
    rows = conn.execute(
        "SELECT evidence_code FROM documents WHERE project_id = ? AND doc_role = 'evidence'",
        (project_id,),
    ).fetchall()
    max_num = 0
    for row in rows:
        code = (row["evidence_code"] or "").strip().upper()
        if code.startswith("EV-"):
            suffix = code[3:]
            if suffix.isdigit():
                max_num = max(max_num, int(suffix))
    return f"EV-{max_num + 1:02d}"
