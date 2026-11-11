"""
Gotcha — Facebook Page ingestion & face indexing

Usage:
    python -m ingest.fb_ingest --page-id 1234567890 [--limit 500] [--since 2025-01-01]

Env:
    FB_ACCESS_TOKEN   Page access token with pages_read_engagement (or user token w/ page access)
    QDRANT_URL        default http://localhost:6333
    DATABASE_URL      optional; if set, metadata is mirrored into PostgreSQL (fb_photos / face_embeddings)

Flow:
    Graph API /{page}/photos?type=uploaded  ─►  download largest rendition
      ─►  InsightFace detect all faces  ─►  ArcFace 512-d embeddings
      ─►  Qdrant upsert(payload={photo_id, page_id, image_url, post_url, caption, posted_at, bbox})
      ─►  (optional) PostgreSQL mirror
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import sys
import time
from dataclasses import dataclass
from typing import Iterator, Optional

import requests

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.config import settings  # noqa: E402
from app.face_engine import detect_faces  # noqa: E402
from app.vector_store import VectorStore  # noqa: E402

GRAPH = "https://graph.facebook.com/v19.0"
log = logging.getLogger("gotcha.ingest")


@dataclass
class PagePhoto:
    photo_id: str
    post_id: Optional[str]
    image_url: str
    post_url: str
    caption: Optional[str]
    posted_at: Optional[str]


# ── 1) Facebook Graph API ────────────────────────────────────────────────────
def iter_page_photos(page_id: str, token: str, since: str | None = None) -> Iterator[PagePhoto]:
    """Yield every uploaded photo on the page, following pagination."""
    url = f"{GRAPH}/{page_id}/photos"
    params = {
        "type": "uploaded",
        "fields": "id,link,name,created_time,images,page_story_id",
        "limit": 100,
        "access_token": token,
    }
    if since:
        params["since"] = since

    while url:
        r = requests.get(url, params=params, timeout=30)
        if r.status_code == 429 or (r.status_code == 400 and "rate" in r.text.lower()):
            log.warning("rate limited – sleeping 60s")
            time.sleep(60)
            continue
        r.raise_for_status()
        body = r.json()
        for item in body.get("data", []):
            images = sorted(item.get("images", []), key=lambda i: i.get("width", 0), reverse=True)
            if not images:
                continue
            yield PagePhoto(
                photo_id=item["id"],
                post_id=item.get("page_story_id"),
                image_url=images[0]["source"],
                post_url=item.get("link") or f"https://www.facebook.com/{item['id']}",
                caption=item.get("name"),
                posted_at=item.get("created_time"),
            )
        url = body.get("paging", {}).get("next")
        params = {}  # `next` already contains the query string


def download(url: str, retries: int = 3) -> bytes:
    for attempt in range(retries):
        try:
            r = requests.get(url, timeout=30)
            r.raise_for_status()
            return r.content
        except requests.RequestException as exc:
            if attempt == retries - 1:
                raise
            log.warning("download retry %s: %s", attempt + 1, exc)
            time.sleep(2 ** attempt)
    raise RuntimeError("unreachable")


# ── 2) optional PostgreSQL mirror ────────────────────────────────────────────
class PgMirror:
    def __init__(self, dsn: str) -> None:
        import psycopg  # lazy

        self.conn = psycopg.connect(dsn, autocommit=True)

    def upsert_photo(self, page_id: str, p: PagePhoto) -> int:
        with self.conn.cursor() as cur:
            cur.execute(
                """
                insert into fb_photos (fb_photo_id, fb_post_id, page_id, image_url, post_url, caption, posted_at)
                values (%s,%s,%s,%s,%s,%s,%s)
                on conflict (fb_photo_id) do update
                  set image_url = excluded.image_url, post_url = excluded.post_url, caption = excluded.caption
                returning id
                """,
                (p.photo_id, p.post_id, page_id, p.image_url, p.post_url, p.caption, p.posted_at),
            )
            return cur.fetchone()[0]

    def insert_face(self, photo_row_id: int, face_index: int, bbox, embedding) -> None:
        with self.conn.cursor() as cur:
            cur.execute(
                """
                insert into face_embeddings (photo_id, face_index, bbox, model, dims, embedding)
                values (%s,%s,%s,'arcface',512,%s)
                """,
                (photo_row_id, face_index, json.dumps(list(bbox)), json.dumps([float(x) for x in embedding])),
            )


# ── 3) main pipeline ─────────────────────────────────────────────────────────
def run(page_id: str, token: str, limit: int | None, since: str | None, force: bool) -> None:
    store = VectorStore()
    store.ensure_collection()
    pg = PgMirror(os.environ["DATABASE_URL"]) if os.getenv("DATABASE_URL") else None

    stats = {"photos": 0, "faces": 0, "skipped": 0, "no_face": 0, "failed": 0}

    for n, photo in enumerate(iter_page_photos(page_id, token, since), start=1):
        if limit and n > limit:
            break
        if not force and store.has_photo(photo.photo_id):
            stats["skipped"] += 1
            continue
        try:
            data = download(photo.image_url)
            faces = detect_faces(data)
            if not faces:
                stats["no_face"] += 1
                log.info("[%s] no face", photo.photo_id)
                continue

            row_id = pg.upsert_photo(page_id, photo) if pg else None
            points = []
            for i, f in enumerate(faces):
                payload = {
                    "photo_id": photo.photo_id,
                    "post_id": photo.post_id,
                    "page_id": page_id,
                    "image_url": photo.image_url,
                    "post_url": photo.post_url,
                    "caption": photo.caption,
                    "posted_at": photo.posted_at,
                    "bbox": list(f.bbox),
                    "face_index": i,
                    "det_score": f.det_score,
                }
                points.append((store.point_id(photo.photo_id, i), f.embedding.tolist(), payload))
                if pg and row_id is not None:
                    pg.insert_face(row_id, i, f.bbox, f.embedding)

            store.upsert(points)
            stats["photos"] += 1
            stats["faces"] += len(points)
            log.info("[%s] indexed %d face(s)", photo.photo_id, len(points))
        except Exception as exc:  # keep going on individual failures
            stats["failed"] += 1
            log.exception("[%s] failed: %s", photo.photo_id, exc)

    log.info("done: %s  (total vectors in collection: %d)", stats, store.count())


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    ap = argparse.ArgumentParser(description="Index Facebook Page photos into Qdrant")
    ap.add_argument("--page-id", required=True)
    ap.add_argument("--limit", type=int, default=None)
    ap.add_argument("--since", default=None, help="ISO date, e.g. 2025-01-01")
    ap.add_argument("--force", action="store_true", help="re-index photos already present")
    args = ap.parse_args()

    tok = os.getenv("FB_ACCESS_TOKEN")
    if not tok:
        sys.exit("FB_ACCESS_TOKEN is required")
    run(args.page_id, tok, args.limit, args.since, args.force)
