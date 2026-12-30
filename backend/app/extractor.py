"""Document text extraction for PDF and DOCX files with source references."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from docx import Document
from pypdf import PdfReader
from pypdf.errors import PdfReadError


def _count_words(text: str) -> int:
    return len(text.split()) if text else 0


def extract_pdf(file_path: str | Path) -> list[dict[str, Any]]:
    """
    Extract text from a PDF, page by page, preserving page numbers.
    """
    path = Path(file_path)
    try:
        reader = PdfReader(str(path))
    except PdfReadError as error:
        raise ValueError(f"Unable to read PDF file: {error}") from error
    except Exception as error:
        raise ValueError(f"Corrupted or unreadable PDF file: {error}") from error

    if getattr(reader, "is_encrypted", False):
        try:
            decrypted = reader.decrypt("")
            if not decrypted:
                raise ValueError("PDF is password-protected and cannot be extracted.")
        except Exception as error:
            raise ValueError("PDF is password-protected and cannot be extracted.") from error

    extracted_pages: list[dict[str, Any]] = []
    for page_number, page in enumerate(reader.pages, start=1):
        try:
            text = (page.extract_text() or "").strip()
        except Exception:
            text = ""

        extracted_pages.append({
            "page_number": page_number,
            "ref": f"P{page_number}",
            "text": text,
        })

    return extracted_pages


def extract_docx(file_path: str | Path) -> str:
    """
    Extract text from a Word document including headings, paragraphs, and tables.
    Backward-compatible string return value.
    """
    sections = extract_docx_sections(file_path)
    return "\n\n".join(section["text"] for section in sections if section["text"].strip())


def extract_docx_sections(file_path: str | Path) -> list[dict[str, Any]]:
    """
    Extract structured sections from a DOCX document (paragraphs + tables).
    Preserves document order so references like EV-01-S1 / RFP-S1 stay meaningful.
    """
    path = Path(file_path)
    try:
        document = Document(str(path))
    except Exception as error:
        raise ValueError(f"Unable to read DOCX file: {error}") from error

    sections: list[dict[str, Any]] = []
    current_title = "Document Content"
    current_lines: list[str] = []

    def flush_section() -> None:
        nonlocal current_lines
        joined = "\n".join(line for line in current_lines if line.strip()).strip()
        if joined:
            idx = len(sections) + 1
            sections.append({
                "section_number": idx,
                "section_title": current_title,
                "ref": f"S{idx}",
                "text": joined,
            })
        current_lines = []

    # Iterate through body XML children in order to preserve paragraph & table sequence.
    from docx.oxml.text.paragraph import CT_P
    from docx.oxml.table import CT_Tbl
    from docx.text.paragraph import Paragraph
    from docx.table import Table

    for child in document.element.body.iterchildren():
        if isinstance(child, CT_P):
            para = Paragraph(child, document)
            text = para.text.strip()
            if not text:
                continue
            style_name = (para.style.name or "").lower() if para.style else ""
            if style_name.startswith("heading") or style_name == "title":
                flush_section()
                current_title = text
            else:
                current_lines.append(text)
        elif isinstance(child, CT_Tbl):
            table = Table(child, document)
            table_rows: list[str] = []
            for row in table.rows:
                cells = [cell.text.replace("\n", " ").strip() for cell in row.cells]
                if any(cells):
                    table_rows.append(" | ".join(cells))
            if table_rows:
                current_lines.append("[Table]\n" + "\n".join(table_rows))

    flush_section()

    # Include non-empty header text if body had very little content.
    header_lines: list[str] = []
    for sec in document.sections:
        for para in sec.header.paragraphs:
            t = para.text.strip()
            if t and t not in header_lines:
                header_lines.append(t)
    if header_lines and not sections:
        sections.append({
            "section_number": 1,
            "section_title": "Header",
            "ref": "S1",
            "text": "\n".join(header_lines),
        })

    return sections


def build_document_chunks(
    extracted_data: dict[str, Any],
    doc_role: str = "rfp",
    evidence_code: str = "",
) -> list[dict[str, Any]]:
    """
    Convert extracted document payload into normalized chunks with source references:
    - RFP PDF pages: RFP-P1, RFP-P2, ...
    - RFP DOCX sections: RFP-S1, RFP-S2, ...
    - Evidence documents: EV-01, EV-01-P2, EV-01-S2, ...
    """
    prefix = (evidence_code.strip().upper() if doc_role == "evidence" and evidence_code else "RFP")
    file_type = extracted_data.get("file_type", "")
    chunks: list[dict[str, Any]] = []

    if file_type == "pdf":
        pages = extracted_data.get("content", [])
        for page in pages:
            page_num = page.get("page_number", 1)
            text = (page.get("text") or "").strip()
            if not text:
                continue
            ref = prefix if (doc_role == "evidence" and len(pages) == 1) else f"{prefix}-P{page_num}"
            chunks.append({
                "chunk_ref": ref,
                "page_number": page_num,
                "section_title": f"Page {page_num}",
                "content": text,
            })
    elif file_type == "docx":
        sections = extracted_data.get("sections")
        if sections:
            for sec in sections:
                sec_num = sec.get("section_number", 1)
                text = (sec.get("text") or "").strip()
                if not text:
                    continue
                ref = prefix if (doc_role == "evidence" and len(sections) == 1) else f"{prefix}-S{sec_num}"
                chunks.append({
                    "chunk_ref": ref,
                    "page_number": sec_num,
                    "section_title": sec.get("section_title") or f"Section {sec_num}",
                    "content": text,
                })
        else:
            raw_text = (extracted_data.get("content") or "").strip()
            if raw_text:
                chunks.append({
                    "chunk_ref": prefix if doc_role == "evidence" else f"{prefix}-S1",
                    "page_number": 1,
                    "section_title": "Document Content",
                    "content": raw_text,
                })

    return chunks


def extract_document(file_path: str | Path) -> dict[str, Any]:
    """
    Identify the file type and extract text, metadata, and structured chunks.
    """
    path = Path(file_path)
    file_extension = path.suffix.lower()

    if file_extension == ".pdf":
        pages = extract_pdf(path)
        full_text = "\n\n".join(p["text"] for p in pages if p["text"])
        empty = not full_text.strip()
        return {
            "file_type": "pdf",
            "page_count": len(pages),
            "word_count": _count_words(full_text),
            "is_empty": empty,
            "warning": (
                "No selectable text found in this PDF. It may be scanned or image-based."
                if empty
                else ""
            ),
            "content": pages,
        }

    elif file_extension == ".docx":
        sections = extract_docx_sections(path)
        full_text = "\n\n".join(s["text"] for s in sections if s["text"])
        empty = not full_text.strip()
        return {
            "file_type": "docx",
            "page_count": max(1, len(sections)) if sections else 0,
            "word_count": _count_words(full_text),
            "is_empty": empty,
            "warning": (
                "This DOCX document appears to contain no extractable text."
                if empty
                else ""
            ),
            "content": full_text,
            "sections": sections,
        }

    else:
        raise ValueError("Unsupported file format. Upload PDF or DOCX.")
