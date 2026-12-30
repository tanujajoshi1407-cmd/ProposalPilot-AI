"""ProposalPilot AI FastAPI application entrypoint."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from .config import DEFAULT_CORS_ORIGIN_REGEX, MAX_UPLOAD_SIZE_MB, get_cors_origins
from .database import db_session, init_db
from .gemini_client import get_ai_status
from .routes import documents as document_routes
from .routes import intelligence as intelligence_routes
from .routes import projects as project_routes
from .routes.documents import save_and_extract_upload


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="ProposalPilot AI",
    description="AI-powered RFP Analysis, Evidence Intelligence & Proposal Platform",
    version="1.1.0",
    lifespan=lifespan,
)

# Proper CORS configuration for local Vite frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_origin_regex=DEFAULT_CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

# Register API routers
app.include_router(project_routes.router)
app.include_router(document_routes.router)
app.include_router(intelligence_routes.router)


@app.get("/")
def home():
    return {
        "message": "Welcome to ProposalPilot AI!",
        "status": "Backend is running successfully",
        "ai": get_ai_status(),
    }


@app.get("/health")
def health_check():
    ai = get_ai_status()
    return {
        "status": "healthy",
        "max_upload_size_mb": MAX_UPLOAD_SIZE_MB,
        "ai_configured": ai["configured"],
        "ai_model": ai["model"],
        "ai_message": ai["message"],
    }


@app.get("/api/ai/status")
def ai_status():
    return get_ai_status()


# Backward-compatible upload endpoint (attaches to the most recent active project)
@app.post("/upload")
async def upload_document(file: UploadFile = File(...)):
    with db_session() as conn:
        row = conn.execute("SELECT id FROM projects ORDER BY updated_at DESC, id DESC LIMIT 1").fetchone()
        if not row:
            raise HTTPException(status_code=500, detail="No active project workspace found.")
        project_id = row["id"]

    return await save_and_extract_upload(file=file, project_id=project_id, doc_role="rfp")
