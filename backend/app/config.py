"""Centralized configuration for ProposalPilot AI backend."""

from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

APP_DIR = Path(__file__).resolve().parent
BACKEND_DIR = APP_DIR.parent

# Load backend/.env if present without overwriting existing environment variables.
load_dotenv(BACKEND_DIR / ".env", override=False)

STORAGE_DIR = BACKEND_DIR / "storage"
PROJECTS_STORAGE_DIR = STORAGE_DIR / "projects"
DB_PATH = BACKEND_DIR / "proposalpilot.db"

STORAGE_DIR.mkdir(parents=True, exist_ok=True)
PROJECTS_STORAGE_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTENSIONS = {".pdf", ".docx"}
MAX_UPLOAD_SIZE_MB = max(1, int(os.getenv("MAX_UPLOAD_SIZE_MB", "20")))
MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024

DEFAULT_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "https://proposal-pilot-ai-ten.vercel.app",
]

# Tightly scoped regex allowing this project's own Vercel preview deployments.
DEFAULT_CORS_ORIGIN_REGEX = r"^https://proposal-pilot-ai(-[a-z0-9-]+)?\.vercel\.app$"


def get_cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "").strip()
    if not raw:
        return list(DEFAULT_CORS_ORIGINS)
    origins = [origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()]
    return origins or list(DEFAULT_CORS_ORIGINS)


def get_gemini_api_key() -> str:
    return (
        os.getenv("GEMINI_API_KEY", "").strip()
        or os.getenv("GOOGLE_API_KEY", "").strip()
    )


def get_gemini_model() -> str:
    return os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"


def is_gemini_configured() -> bool:
    return bool(get_gemini_api_key())


def get_project_storage_dir(project_id: int) -> Path:
    project_dir = (PROJECTS_STORAGE_DIR / f"project_{project_id}").resolve()
    base_dir = PROJECTS_STORAGE_DIR.resolve()
    if base_dir not in project_dir.parents:
        raise ValueError("Invalid project storage path.")
    project_dir.mkdir(parents=True, exist_ok=True)
    return project_dir
