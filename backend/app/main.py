"""
Gotcha Face Service — FastAPI

    uvicorn app.main:app --host 0.0.0.0 --port 8000

Endpoints
    GET  /health
    POST /api/search-face   multipart(file, top_k?, page_id?)
    POST /api/ingest/dataset  trigger dataset ingestion
    GET  /api/ingest/status   check ingestion status
"""
from __future__ import annotations

import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import uuid
from typing import Optional

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

from .config import settings
from .face_engine import cosine_to_percent, primary_face, detect_faces, _app
from .paths import BACKEND_DIR, LOCAL_PHOTO_DIR, default_dataset_file
from .vector_store import VectorStore

_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".tif", ".tiff"}
_SAFE_LOCAL_NAME = re.compile(r"^[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp|gif|bmp|tif|tiff)$", re.IGNORECASE)
_LOCAL_PHOTO_TTL = 300.0
_local_photo_lock = threading.Lock()
_local_photo_set: set[str] | None = None
_local_photo_loaded_at = 0.0


def _get_local_photo_set(force: bool = False) -> set[str]:
    global _local_photo_set, _local_photo_loaded_at
    if not LOCAL_PHOTO_DIR:
        return set()
    now = time.monotonic()
    if not force and _local_photo_set is not None and (now - _local_photo_loaded_at) < _LOCAL_PHOTO_TTL:
        return _local_photo_set
    with _local_photo_lock:
        now = time.monotonic()
        if not force and _local_photo_set is not None and (now - _local_photo_loaded_at) < _LOCAL_PHOTO_TTL:
            return _local_photo_set
        names: set[str] = set()
        try:
            with os.scandir(LOCAL_PHOTO_DIR) as it:
                for entry in it:
                    if entry.is_file():
                        names.add(entry.name)
        except OSError:
            return _local_photo_set or set()
        _local_photo_set = names
        _local_photo_loaded_at = time.monotonic()
        return names


def _add_local_photo_name(filename: str) -> None:
    with _local_photo_lock:
        if _local_photo_set is not None:
            _local_photo_set.add(filename)


def _local_photo_name(image_url: str) -> str | None:
    if not LOCAL_PHOTO_DIR or not image_url:
        return None
    photos = _get_local_photo_set()
    if image_url.startswith("/api/local-photo/"):
        candidate = image_url.rsplit("/", 1)[-1]
        if _SAFE_LOCAL_NAME.match(candidate) and candidate in photos:
            return candidate
        return None
    digest = hashlib.sha1(image_url.encode("utf-8")).hexdigest()[:20]
    ext = os.path.splitext(urllib.parse.urlparse(image_url).path)[1].lower()
    if ext not in _IMAGE_EXTS:
        ext = ".jpg"
    candidate = digest + ext
    if candidate in photos:
        return candidate
    return None


def _resolve_image_url(image_url: str) -> str:
    local_name = _local_photo_name(image_url)
    if local_name:
        return f"/api/local-photo/{local_name}"
    return image_url

app = FastAPI(title="Gotcha Face Service", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_methods=["POST", "GET"],
    allow_headers=["*"],
)

store = VectorStore()


@app.exception_handler(HTTPException)
async def _http_exception_handler(request: Request, exc: HTTPException):
    """Return HTTPException bodies with a flat {ok, error} shape.

    FastAPI otherwise wraps errors in ``{"detail": ...}`` which confuses the
    Next.js proxy + frontend error handling.
    """
    detail = exc.detail
    if isinstance(detail, dict):
        return JSONResponse(status_code=exc.status_code, content=detail)
    return JSONResponse(
        status_code=exc.status_code,
        content={"ok": False, "error": str(detail)},
    )


# ── schemas (mirror src/lib/types.ts) ────────────────────────────────────────
class FaceMatch(BaseModel):
    photoId: str
    imageUrl: str
    postUrl: str
    caption: Optional[str] = None
    postedAt: Optional[str] = None
    similarity: float
    bbox: Optional[list[int]] = None
    rawScore: Optional[float] = None  # raw ArcFace cosine
    isMatch: Optional[bool] = None  # True if raw cosine >= min_similarity


class SearchFaceResponse(BaseModel):
    ok: bool = True
    engine: str = "insightface"
    model: str = "buffalo_l"
    facesDetected: int
    durationMs: int
    matches: list[FaceMatch]
    threshold: Optional[float] = None  # ArcFace cosine threshold used


class IndexPhotoResponse(BaseModel):
    ok: bool = True
    facesIndexed: int
    photoId: str
    imageUrl: Optional[str] = None


# ── auth ─────────────────────────────────────────────────────────────────────
def require_api_key(x_api_key: Optional[str] = Header(default=None)) -> None:
    if settings.api_key and x_api_key != settings.api_key:
        raise HTTPException(401, {"ok": False, "error": "invalid api key"})


# ── routes ───────────────────────────────────────────────────────────────────
@app.on_event("startup")
def _startup() -> None:
    store.ensure_collection()
    _get_local_photo_set(force=True)
    try:
        _app()
    except Exception:
        pass


@app.get("/health")
def health():
    try:
        return {"ok": True, "vectors": store.count(), "model": settings.model_name}
    except Exception as exc:  # pragma: no cover
        raise HTTPException(503, {"ok": False, "error": str(exc)})


@app.get("/api/local-photo/{filename}")
def get_local_photo(filename: str):
    if not LOCAL_PHOTO_DIR or not _SAFE_LOCAL_NAME.match(filename):
        raise HTTPException(404, {"ok": False, "error": "not found"})
    base = pathlib.Path(LOCAL_PHOTO_DIR).resolve()
    target = (base / filename).resolve()
    if target.parent != base or not target.is_file():
        raise HTTPException(404, {"ok": False, "error": "not found"})
    _add_local_photo_name(filename)
    return FileResponse(target, headers={"Cache-Control": "public, max-age=86400"})


def _run_search_face(
    data: bytes,
    top_k: int,
    page_id: Optional[str],
    min_similarity: Optional[float],
) -> SearchFaceResponse:
    started = time.perf_counter()

    # 1) detect + embed
    face, n_faces = primary_face(data)
    if face is None:
        raise HTTPException(422, {"ok": False, "error": "ไม่พบใบหน้าในรูป กรุณาใช้รูปที่เห็นหน้าชัดเจน"})

    # 2) vector search
    min_score = min_similarity if min_similarity is not None else settings.min_similarity
    hits = store.search(
        face.embedding.tolist(),
        top_k=max(1, top_k),
        page_id=page_id,
        min_score=min_score,
    )

    # 3) de-dup per photo before resolving local URLs, keep best face, map score -> %
    best: dict[str, tuple[float, dict, float]] = {}
    for h in hits:
        p = h.payload or {}
        pid = str(p.get("photo_id"))
        raw = float(h.score)
        pct = cosine_to_percent(raw)
        if pid in best and best[pid][0] >= pct:
            continue
        best[pid] = (pct, p, raw)

    ordered = sorted(best.items(), key=lambda kv: kv[1][0], reverse=True)[:top_k]
    matches = [
        FaceMatch(
            photoId=pid,
            imageUrl=_resolve_image_url(p.get("image_url", "")),
            postUrl=p.get("post_url", ""),
            caption=p.get("caption"),
            postedAt=p.get("posted_at"),
            similarity=pct,
            rawScore=round(raw, 4),
            isMatch=bool(raw >= min_score),
            bbox=p.get("bbox"),
        )
        for pid, (pct, p, raw) in ordered
    ]

    return SearchFaceResponse(
        facesDetected=n_faces,
        durationMs=int((time.perf_counter() - started) * 1000),
        matches=matches,
        model=settings.model_name,
        threshold=round(min_score, 4),
    )


@app.post("/api/search-face", response_model=SearchFaceResponse, dependencies=[Depends(require_api_key)])
async def search_face(
    file: UploadFile = File(...),
    top_k: int = Form(1000),
    page_id: Optional[str] = Form(None),
    min_similarity: Optional[float] = Form(None),
):
    if file.content_type not in {"image/jpeg", "image/png", "image/webp"} and not (file.content_type or "").startswith("image/"):
        raise HTTPException(415, {"ok": False, "error": "รองรับเฉพาะไฟล์ภาพเท่านั้น (JPG, PNG, WEBP, BMP, GIF, TIFF, …)"})
    data = await file.read()
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, {"ok": False, "error": f"ไฟล์ใหญ่เกิน {settings.max_upload_mb}MB"})

    return await run_in_threadpool(_run_search_face, data, top_k, page_id, min_similarity)


def _run_index_photo(
    data: bytes,
    filename: Optional[str],
    image_url: Optional[str],
    post_url: Optional[str],
    caption: Optional[str],
) -> IndexPhotoResponse:
    faces = detect_faces(data)
    photo_id = str(uuid.uuid4())
    resolved_image_url = image_url or ""
    if not resolved_image_url and LOCAL_PHOTO_DIR and os.path.isdir(LOCAL_PHOTO_DIR):
        ext = os.path.splitext(filename or "")[1].lower()
        if ext not in _IMAGE_EXTS:
            ext = ".jpg"
        local_filename = f"{photo_id.replace('-', '')[:20]}{ext}"
        with open(os.path.join(LOCAL_PHOTO_DIR, local_filename), "wb") as out_f:
            out_f.write(data)
        _add_local_photo_name(local_filename)
        resolved_image_url = f"/api/local-photo/{local_filename}"

    points = []
    for i, f in enumerate(faces):
        payload = {
            "photo_id": photo_id,
            "page_id": None,
            "image_url": resolved_image_url,
            "post_url": post_url or "",
            "caption": (caption or "")[:200],
            "bbox": list(f.bbox),
            "face_index": i,
            "det_score": f.det_score,
        }
        points.append((store.point_id(photo_id, i), f.embedding.tolist(), payload))

    if points:
        store.upsert(points)

    return IndexPhotoResponse(
        facesIndexed=len(points),
        photoId=photo_id,
        imageUrl=resolved_image_url or None,
    )


@app.post("/api/index-photo", response_model=IndexPhotoResponse, dependencies=[Depends(require_api_key)])
async def index_photo(
    file: UploadFile = File(...),
    image_url: Optional[str] = Form(None),
    post_url: Optional[str] = Form(None),
    caption: Optional[str] = Form(None),
):
    if file.content_type not in {"image/jpeg", "image/png", "image/webp"} and not (file.content_type or "").startswith("image/"):
        raise HTTPException(415, {"ok": False, "error": "รองรับเฉพาะไฟล์ภาพเท่านั้น (JPG, PNG, WEBP, BMP, GIF, TIFF, …)"})
    data = await file.read()
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, {"ok": False, "error": f"ไฟล์ใหญ่เกิน {settings.max_upload_mb}MB"})

    return await run_in_threadpool(_run_index_photo, data, file.filename, image_url, post_url, caption)


# ── JSON dataset ingestion (uploadable) ──────────────────────────────────────

@app.post("/api/index-json", dependencies=[Depends(require_api_key)])
async def index_json(
    file: UploadFile = File(...),
):
    if file.content_type not in {"application/json"} and not file.filename.endswith(".json"):
        raise HTTPException(415, {"ok": False, "error": "กรุณาใช้อัปโหลดไฟล์ JSON (.json)"})
    data = await file.read()
    if len(data) > 50 * 1024 * 1024:
        raise HTTPException(413, {"ok": False, "error": "ไฟล์ JSON ใหญ่เกิน 50MB"})

    try:
        entries = __import__("json").loads(data.decode("utf-8"))
        if not isinstance(entries, list) or not entries or "image" not in entries[0]:
            raise HTTPException(422, {"ok": False, "error": "JSON ต้องเป็น list ของ {id, image, url, ocrText}"})
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(422, {"ok": False, "error": f"JSON ไม่ถูกต้อง: {exc}"})

    if _ingest_status["running"]:
        raise HTTPException(409, {"ok": False, "error": "ingestion กำลังทำงานอยู่"})

    tmp_dir = tempfile.mkdtemp(prefix="gotcha_json_")
    dataset_path = str(pathlib.Path(tmp_dir) / "dataset.json")
    with open(dataset_path, "w", encoding="utf-8") as f:
        json.dump(entries, f, ensure_ascii=False)

    t = threading.Thread(
        target=_run_ingest_cleanup,
        args=(dataset_path, tmp_dir, None, 0, False),
        daemon=True,
    )
    t.start()
    return {"ok": True, "message": "ingestion started (JSON)", "photos": len(entries)}


def _run_ingest_cleanup(dataset_path: str, tmp_dir: str, limit, offset, force) -> None:
    try:
        _run_ingest(dataset_path, limit, offset, force)
    finally:
        import shutil
        shutil.rmtree(tmp_dir, ignore_errors=True)


# ── dataset ingestion ────────────────────────────────────────────────────────
_ingest_status: dict = {"running": False, "last_result": None}


def _run_ingest(dataset_path: str, limit: int | None, offset: int, force: bool) -> None:
    """Run dataset_ingest.py in a subprocess (non-blocking)."""
    global _ingest_status
    _ingest_status = {"running": True, "last_result": None}
    try:
        cmd = [
            sys.executable, "-m", "ingest.dataset_ingest",
            "--dataset", dataset_path,
            "--offset", str(offset),
        ]
        if limit is not None:
            cmd += ["--limit", str(limit)]
        if force:
            cmd.append("--force")

        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            cwd=BACKEND_DIR,
            timeout=3600,
        )
        _ingest_status["last_result"] = {
            "ok": result.returncode == 0,
            "stdout": result.stdout[-4000:] if result.stdout else "",
            "stderr": result.stderr[-4000:] if result.stderr else "",
        }
    except Exception as exc:
        _ingest_status["last_result"] = {"ok": False, "error": str(exc)}
    finally:
        _ingest_status["running"] = False


class IngestRequest(BaseModel):
    dataset: Optional[str] = None  # path to JSON; defaults to bundled dataset
    offset: int = 0
    limit: Optional[int] = None
    force: bool = False


@app.post("/api/ingest/dataset", dependencies=[Depends(require_api_key)])
async def ingest_dataset(body: Optional[IngestRequest] = None):
    if _ingest_status["running"]:
        raise HTTPException(409, {"ok": False, "error": "ingestion already running"})

    body = body or IngestRequest()
    dataset_path = body.dataset or default_dataset_file()

    t = threading.Thread(target=_run_ingest, args=(dataset_path, body.limit, body.offset, body.force), daemon=True)
    t.start()
    return {"ok": True, "message": "ingestion started", "dataset": dataset_path}


@app.get("/api/ingest/status", dependencies=[Depends(require_api_key)])
async def ingest_status():
    return _ingest_status
