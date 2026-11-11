"""
Gotcha — Dataset ingestion & face indexing (from scraped JSON)

Usage:
    cd backend
    python -m ingest.dataset_ingest [--limit 500] [--force] [--offset 0]

Env:
    QDRANT_URL        default http://localhost:6333
    DATABASE_URL      optional; if set, metadata is mirrored into PostgreSQL

Flow:
    Read JSON dataset  ─►  download each image
      ─►  InsightFace detect all faces  ─►  ArcFace 512-d embeddings
      ─►  Qdrant upsert(payload={photo_id, page_id, image_url, post_url, caption, bbox})
      ─►  (optional) PostgreSQL mirror
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from typing import Optional

import requests

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.config import settings  # noqa: E402
from app.face_engine import detect_faces  # noqa: E402
from app.paths import DATASET_DIR, DATASET_FILENAME  # noqa: E402
from app.vector_store import VectorStore  # noqa: E402

log = logging.getLogger("gotcha.dataset_ingest")

PAGE_ID = "dataset.prtunk"


@dataclass
class DatasetPhoto:
    photo_id: str
    image_url: str
    post_url: str
    caption: Optional[str]


def load_dataset(path: str) -> list[dict]:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def iter_photos(dataset_path: str, offset: int = 0, limit: int | None = None):
    raw = load_dataset(dataset_path)
    if limit:
        raw = raw[offset : offset + limit]
    else:
        raw = raw[offset:]

    for entry in raw:
        photo_id = entry["id"][-20:]
        yield DatasetPhoto(
            photo_id=photo_id,
            image_url=entry["image"],
            post_url=entry.get("url", ""),
            caption=entry.get("ocrText", ""),
        )


def download(url: str, retries: int = 3) -> bytes:
    for attempt in range(retries):
        try:
            r = requests.get(url, timeout=30, headers={"User-Agent": "Mozilla/5.0"})
            r.raise_for_status()
            return r.content
        except requests.RequestException as exc:
            if attempt == retries - 1:
                raise
            log.warning("download retry %s: %s", attempt + 1, exc)
            time.sleep(2 ** attempt)
    raise RuntimeError("unreachable")


class PgMirror:
    def __init__(self, dsn: str) -> None:
        import psycopg
        self.conn = psycopg.connect(dsn, autocommit=True)

    def upsert_photo(self, page_id: str, p: DatasetPhoto) -> int:
        with self.conn.cursor() as cur:
            cur.execute(
                """
                insert into fb_photos (fb_photo_id, fb_post_id, page_id, image_url, post_url, caption)
                values (%s,%s,%s,%s,%s,%s)
                on conflict (fb_photo_id) do update
                  set image_url = excluded.image_url, post_url = excluded.post_url, caption = excluded.caption
                returning id
                """,
                (p.photo_id, p.photo_id, page_id, p.image_url, p.post_url, p.caption),
            )
            return cur.fetchone()[0]

    def insert_face(self, photo_row_id: int, face_index: int, bbox, embedding) -> None:
        with self.conn.cursor() as cur:
            cur.execute(
                """
                insert into face_embeddings (photo_id, face_index, bbox, model, dims, embedding)
                values (%s,%s,%s,'arcface',512,%s)
                """,
                (photo_row_id, face_index, json.dumps(list(bbox)),
                 json.dumps([float(x) for x in embedding])),
            )


def process_one(store: VectorStore, pg, photo: DatasetPhoto, force: bool):
    """Download, detect, embed and upsert a single photo. Returns status str."""
    try:
        if not force and store.has_photo(photo.photo_id):
            return "skipped"
        data = download(photo.image_url)
        faces = detect_faces(data)
        if not faces:
            log.info("[%s] no face", photo.photo_id)
            return "no_face"

        row_id = pg.upsert_photo(PAGE_ID, photo) if pg else None
        points = []
        for i, f in enumerate(faces):
            payload = {
                "photo_id": photo.photo_id,
                "page_id": PAGE_ID,
                "image_url": photo.image_url,
                "post_url": photo.post_url,
                "caption": (photo.caption or "")[:200],
                "bbox": list(f.bbox),
                "face_index": i,
                "det_score": f.det_score,
            }
            points.append((store.point_id(photo.photo_id, i), f.embedding.tolist(), payload))
            if pg and row_id is not None:
                pg.insert_face(row_id, i, f.bbox, f.embedding)

        store.upsert(points)
        log.info("[%s] indexed %d face(s)", photo.photo_id, len(points))
        return "indexed"
    except Exception as exc:
        log.exception("[%s] failed: %s", photo.photo_id, exc)
        return "failed"


def run(dataset_path: str, limit: int | None, offset: int, force: bool, workers: int = 8) -> None:
    store = VectorStore()
    store.ensure_collection()
    pg = PgMirror(os.environ["DATABASE_URL"]) if os.getenv("DATABASE_URL") else None

    stats = {"indexed": 0, "skipped": 0, "no_face": 0, "failed": 0}

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {
            pool.submit(process_one, store, pg, photo, force): photo.photo_id
            for photo in iter_photos(dataset_path, offset, limit)
        }
        log.info("submitted %d photos, processing with %d workers", len(futures), workers)
        for fut in as_completed(futures):
            status = fut.result()
            stats[status] = stats.get(status, 0) + 1
            if (sum(stats.values())) % 25 == 0:
                log.info("progress: %s", stats)
        for f in futures:
            try:
                f.result()
            except Exception as exc:
                log.exception("task failed: %s", exc)

    log.info("done: %s  (total vectors: %d)", stats, store.count())


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    ap = argparse.ArgumentParser(description="Index scraped dataset into Qdrant (InsightFace + ArcFace)")

    default_path = os.path.join(DATASET_DIR, DATASET_FILENAME)
    ap.add_argument("--dataset", default=default_path,
                    help="path to scraped JSON dataset")
    ap.add_argument("--offset", type=int, default=0, help="start index in dataset")
    ap.add_argument("--limit", type=int, default=None, help="max photos to process")
    ap.add_argument("--force", action="store_true", help="re-index photos already present")
    ap.add_argument("--workers", type=int, default=8, help="parallel download/detect workers")
    args = ap.parse_args()

    if not os.path.isfile(args.dataset):
        sys.exit(f"dataset not found: {args.dataset}")

    log.info("dataset: %s (offset=%d, limit=%s)", args.dataset, args.offset, args.limit)
    run(args.dataset, args.limit, args.offset, args.force, workers=args.workers)
