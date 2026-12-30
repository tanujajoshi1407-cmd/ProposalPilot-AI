"""Project-scoped document upload, extraction, preview, and management routes."""

from __future__ import annotations

import re
import uuid
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from ..config import (
    ALLOWED_EXTENSIONS,
    MAX_UPLOAD_SIZE_BYTES,
    MAX_UPLOAD_SIZE_MB,
    STORAGE_DIR,
    get_project_storage_dir,
)
from ..database import db_session, next_evidence_code, row_to_dict, rows_to_dicts, utc_now
from ..extractor import build_document_chunks, extract_document

router = APIRouter(prefix="/api/projects/{project_id}/documents", tags=["documents"])


def _sanitize_original_filename(raw_name: str) -> str:
    base = Path(raw_name or "document").name
    cleaned = re.sub(r"[\r\n\t\x00-\x1f]+", "", base).strip()
    return cleaned[:200] or "document"


async def save_and_extract_upload(
    file: UploadFile,
    project_id: int,
    doc_role: str = "rfp",
    category: str = "",
) -> dict:
    if doc_role not in ("rfp", "evidence"):
        raise HTTPException(status_code=400, detail="Document role must be 'rfp' or 'evidence'.")

    original_name = _sanitize_original_filename(file.filename or "")
    file_extension = Path(original_name).suffix.lower()

    if file_extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Only PDF (.pdf) and Word (.docx) files are supported.",
        )

    # Stream file with strict size cap so huge uploads cannot exhaust disk/memory.
    project_dir = get_project_storage_dir(project_id)
    unique_filename = f"{uuid.uuid4().hex}{file_extension}"
    file_path = (project_dir / unique_filename).resolve()
    if project_dir not in file_path.parents:
        raise HTTPException(status_code=400, detail="Invalid upload path.")

    bytes_written = 0
    try:
        with file_path.open("wb") as buffer:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                bytes_written += len(chunk)
                if bytes_written > MAX_UPLOAD_SIZE_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds the maximum allowed size of {MAX_UPLOAD_SIZE_MB} MB.",
                    )
                buffer.write(chunk)

        if bytes_written == 0:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")

        extracted_data = extract_document(file_path)
    except HTTPException:
        if file_path.exists():
            file_path.unlink(missing_ok=True)
        raise
    except ValueError as error:
        if file_path.exists():
            file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail=str(error)) from error
    except Exception as error:
        if file_path.exists():
            file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Failed to process document: {error}") from error
    finally:
        await file.close()

    relative_path = str(file_path.relative_to(STORAGE_DIR.resolve()))
    extraction_status = "empty" if extracted_data.get("is_empty") else "ok"
    extraction_error = extracted_data.get("warning", "")
    now = utc_now()

    with db_session() as conn:
        proj = conn.execute("SELECT id FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not proj:
            file_path.unlink(missing_ok=True)
            raise HTTPException(status_code=404, detail="Project not found.")

        evidence_code = next_evidence_code(conn, project_id) if doc_role == "evidence" else ""
        chunks = build_document_chunks(extracted_data, doc_role=doc_role, evidence_code=evidence_code)

        cur = conn.execute(
            """
            INSERT INTO documents (
                project_id, doc_role, original_filename, stored_filename,
                relative_path, file_type, file_size, page_count, word_count,
                extraction_status, extraction_error, category, evidence_code,
                summary, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
            """,
            (
                project_id,
                doc_role,
                original_name,
                unique_filename,
                relative_path,
                extracted_data["file_type"],
                bytes_written,
                extracted_data.get("page_count", 0),
                extracted_data.get("word_count", 0),
                extraction_status,
                extraction_error,
                category.strip(),
                evidence_code,
                now,
            ),
        )
        document_id = cur.lastrowid

        for chunk in chunks:
            conn.execute(
                """
                INSERT INTO document_chunks (
                    document_id, project_id, chunk_ref, page_number, section_title, content, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    document_id,
                    project_id,
                    chunk["chunk_ref"],
                    chunk.get("page_number"),
                    chunk.get("section_title", ""),
                    chunk["content"],
                    now,
                ),
            )

        conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))

        doc_row = row_to_dict(conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone())
        stored_chunks = rows_to_dicts(
            conn.execute(
                "SELECT id, chunk_ref, page_number, section_title, content FROM document_chunks WHERE document_id = ? ORDER BY id ASC",
                (document_id,),
            ).fetchall()
        )

    return {
        "message": (
            "Document uploaded, but no selectable text was found (it may be scanned)."
            if extraction_status == "empty"
            else "Document uploaded and extracted successfully!"
        ),
        "document": {
            **doc_row,
            "chunk_count": len(stored_chunks),
            "chunks": stored_chunks,
        },
        "filename": original_name,
        "extracted_data": extracted_data,
    }


@router.get("")
def list_documents(project_id: int, role: str | None = None):
    with db_session() as conn:
        if not conn.execute("SELECT id FROM projects WHERE id = ?", (project_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Project not found.")

        if role and role in ("rfp", "evidence"):
            rows = rows_to_dicts(
                conn.execute(
                    "SELECT * FROM documents WHERE project_id = ? AND doc_role = ? ORDER BY id DESC",
                    (project_id, role),
                ).fetchall()
            )
        else:
            rows = rows_to_dicts(
                conn.execute(
                    "SELECT * FROM documents WHERE project_id = ? ORDER BY doc_role ASC, id DESC",
                    (project_id,),
                ).fetchall()
            )

        result = []
        for doc in rows:
            chunks = rows_to_dicts(
                conn.execute(
                    "SELECT id, chunk_ref, page_number, section_title, content FROM document_chunks WHERE document_id = ? ORDER BY id ASC",
                    (doc["id"],),
                ).fetchall()
            )
            result.append({
                **doc,
                "chunk_count": len(chunks),
                "chunk_refs": [c["chunk_ref"] for c in chunks],
                "chunks": chunks,
            })

        return {"documents": result}


@router.post("", status_code=201)
async def upload_project_document(
    project_id: int,
    file: UploadFile = File(...),
    role: str = Form("rfp"),
    category: str = Form(""),
):
    return await save_and_extract_upload(file=file, project_id=project_id, doc_role=role.strip().lower(), category=category)


@router.get("/{document_id}")
def get_document_detail(project_id: int, document_id: int):
    with db_session() as conn:
        doc = row_to_dict(
            conn.execute(
                "SELECT * FROM documents WHERE id = ? AND project_id = ?",
                (document_id, project_id),
            ).fetchone()
        )
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")

        chunks = rows_to_dicts(
            conn.execute(
                "SELECT id, chunk_ref, page_number, section_title, content FROM document_chunks WHERE document_id = ? ORDER BY id ASC",
                (document_id,),
            ).fetchall()
        )
        return {**doc, "chunk_count": len(chunks), "chunks": chunks}


@router.delete("/{document_id}")
def delete_document(project_id: int, document_id: int):
    with db_session() as conn:
        doc = row_to_dict(
            conn.execute(
                "SELECT * FROM documents WHERE id = ? AND project_id = ?",
                (document_id, project_id),
            ).fetchone()
        )
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")

        # Delete DB record first (chunks cascade), then remove only this project's uploaded file safely.
        conn.execute("DELETE FROM documents WHERE id = ? AND project_id = ?", (document_id, project_id))
        conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (utc_now(), project_id))

    # Only delete files residing strictly inside projects_storage_dir.
    try:
        target = (STORAGE_DIR / doc["relative_path"]).resolve()
        projects_root = (STORAGE_DIR / "projects").resolve()
        if projects_root in target.parents and target.exists():
            target.unlink(missing_ok=True)
    except Exception:
        pass

    return {"message": "Document removed.", "document_id": document_id}
