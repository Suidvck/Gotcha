"""Qdrant vector store wrapper for Gotcha."""
from __future__ import annotations

import base64
import hashlib
import os
import pickle
import sqlite3
import threading
import uuid
from dataclasses import dataclass
from typing import Any, Iterable

import numpy as np
from qdrant_client import QdrantClient
from qdrant_client.http import models as qm

from .config import settings
from .paths import QDRANT_STORAGE_DIR


@dataclass
class _LocalHit:
    score: float
    payload: dict[str, Any]


class _LocalSqliteVectorStore:
    """Fast in-memory NumPy search backed by Qdrant's local ``storage.sqlite``.

    Qdrant's pure-Python local mode unpickles every point on every search,
    which takes ~40s for 67k faces. Loading the normalized vectors into a
    single float32 matrix once at startup brings search latency to ~12ms while
    preserving full compatibility with Qdrant's ``storage.sqlite`` format.
    """

    def __init__(self, storage_dir: str, collection: str) -> None:
        self.storage_dir = storage_dir
        self.collection = collection
        self.db_path = os.path.join(storage_dir, "collection", collection, "storage.sqlite")
        self._lock = threading.RLock()
        self._matrix: np.ndarray = np.empty((0, settings.embedding_dim), dtype=np.float32)
        self._payloads: list[dict[str, Any]] = []
        self._id_to_idx: dict[str, int] = {}
        self._photo_ids: set[str] = set()
        self._ensure_schema()
        self._load_all()

    def _ensure_schema(self) -> None:
        os.makedirs(os.path.dirname(self.db_path), exist_ok=True)
        conn = sqlite3.connect(self.db_path)
        try:
            conn.execute(
                "CREATE TABLE IF NOT EXISTS points (id TEXT PRIMARY KEY, point BLOB)"
            )
            conn.commit()
        finally:
            conn.close()

    def _load_all(self) -> None:
        if not os.path.isfile(self.db_path):
            return
        conn = sqlite3.connect(self.db_path)
        try:
            rows = conn.execute("SELECT point FROM points").fetchall()
        finally:
            conn.close()

        vecs: list[np.ndarray] = []
        payloads: list[dict[str, Any]] = []
        id_to_idx: dict[str, int] = {}
        photo_ids: set[str] = set()

        for (blob,) in rows:
            point = pickle.loads(blob)
            vec = getattr(point, "vector", None)
            if isinstance(vec, dict):
                vec = next(iter(vec.values()), None)
            if vec is None or len(vec) != settings.embedding_dim:
                continue
            arr = np.asarray(vec, dtype=np.float32)
            norm = float(np.linalg.norm(arr))
            if norm > 0:
                arr = arr / norm
            pl = dict(getattr(point, "payload", None) or {})
            pid_key = str(getattr(point, "id", ""))
            idx = len(vecs)
            vecs.append(arr)
            payloads.append(pl)
            if pid_key:
                id_to_idx[pid_key] = idx
            if "photo_id" in pl and pl["photo_id"] is not None:
                photo_ids.add(str(pl["photo_id"]))

        with self._lock:
            self._matrix = (
                np.vstack(vecs).astype(np.float32)
                if vecs
                else np.empty((0, settings.embedding_dim), dtype=np.float32)
            )
            self._payloads = payloads
            self._id_to_idx = id_to_idx
            self._photo_ids = photo_ids

    def upsert(self, points: Iterable[tuple[str, list[float], dict[str, Any]]]) -> int:
        items = list(points)
        if not items:
            return 0
        with self._lock:
            conn = sqlite3.connect(self.db_path)
            try:
                new_vecs: list[np.ndarray] = []
                for pid, vec, payload in items:
                    struct = qm.PointStruct(id=pid, vector=vec, payload=payload)
                    blob = pickle.dumps(struct)
                    id_key = base64.b64encode(pickle.dumps(pid)).decode("ascii")
                    conn.execute(
                        "INSERT OR REPLACE INTO points (id, point) VALUES (?, ?)",
                        (id_key, blob),
                    )
                    arr = np.asarray(vec, dtype=np.float32)
                    norm = float(np.linalg.norm(arr))
                    if norm > 0:
                        arr = arr / norm
                    pl = dict(payload)
                    if "photo_id" in pl and pl["photo_id"] is not None:
                        self._photo_ids.add(str(pl["photo_id"]))
                    if pid in self._id_to_idx:
                        idx = self._id_to_idx[pid]
                        self._matrix[idx] = arr
                        self._payloads[idx] = pl
                    else:
                        self._id_to_idx[pid] = len(self._payloads) + len(new_vecs)
                        new_vecs.append(arr)
                        self._payloads.append(pl)
                conn.commit()
                if new_vecs:
                    stacked = np.vstack(new_vecs).astype(np.float32)
                    self._matrix = (
                        np.vstack([self._matrix, stacked])
                        if self._matrix.shape[0] > 0
                        else stacked
                    )
            finally:
                conn.close()
        return len(items)

    def has_photo(self, photo_id: str) -> bool:
        with self._lock:
            return photo_id in self._photo_ids

    def search(
        self,
        vector: list[float],
        top_k: int = 12,
        page_id: str | None = None,
        min_score: float = 0.0,
    ) -> list[_LocalHit]:
        with self._lock:
            if self._matrix.shape[0] == 0:
                return []
            q = np.asarray(vector, dtype=np.float32)
            norm = float(np.linalg.norm(q))
            if norm > 0:
                q = q / norm
            scores = self._matrix @ q
            limit = max(top_k * 3, 50)

            mask = scores >= min_score
            if page_id is not None:
                page_mask = np.fromiter(
                    (pl.get("page_id") == page_id for pl in self._payloads),
                    dtype=bool,
                    count=len(self._payloads),
                )
                mask = mask & page_mask

            cand = np.where(mask)[0]
            if cand.size == 0:
                return []
            if cand.size > limit:
                part = np.argpartition(-scores[cand], limit)[:limit]
                cand = cand[part]
            cand = cand[np.argsort(-scores[cand])]
            return [_LocalHit(score=float(scores[i]), payload=self._payloads[i]) for i in cand]

    def count(self) -> int:
        with self._lock:
            return len(self._payloads)


class VectorStore:
    def __init__(self) -> None:
        url = settings.qdrant_url
        self.collection = settings.collection
        if url == "local" or not url:
            self._local: _LocalSqliteVectorStore | None = _LocalSqliteVectorStore(
                QDRANT_STORAGE_DIR, self.collection
            )
            self.client: QdrantClient | None = None
        else:
            self._local = None
            self.client = QdrantClient(url=url, api_key=settings.qdrant_api_key)

    # ── lifecycle ────────────────────────────────────────────────────────────
    def ensure_collection(self) -> None:
        if self._local is not None:
            return
        assert self.client is not None
        existing = {c.name for c in self.client.get_collections().collections}
        if self.collection in existing:
            return
        self.client.create_collection(
            collection_name=self.collection,
            vectors_config=qm.VectorParams(size=settings.embedding_dim, distance=qm.Distance.COSINE),
            hnsw_config=qm.HnswConfigDiff(m=16, ef_construct=128),
        )
        self.client.create_payload_index(self.collection, "photo_id", qm.PayloadSchemaType.KEYWORD)
        self.client.create_payload_index(self.collection, "page_id", qm.PayloadSchemaType.KEYWORD)

    # ── write ────────────────────────────────────────────────────────────────
    @staticmethod
    def point_id(photo_id: str, face_index: int) -> str:
        digest = hashlib.sha1(f"{photo_id}:{face_index}".encode()).hexdigest()
        return str(uuid.UUID(digest[:32]))

    def upsert(self, points: Iterable[tuple[str, list[float], dict[str, Any]]]) -> int:
        if self._local is not None:
            return self._local.upsert(points)
        assert self.client is not None
        batch = [qm.PointStruct(id=pid, vector=vec, payload=payload) for pid, vec, payload in points]
        if not batch:
            return 0
        self.client.upsert(collection_name=self.collection, points=batch, wait=True)
        return len(batch)

    def has_photo(self, photo_id: str) -> bool:
        if self._local is not None:
            return self._local.has_photo(photo_id)
        assert self.client is not None
        res, _ = self.client.scroll(
            collection_name=self.collection,
            scroll_filter=qm.Filter(must=[qm.FieldCondition(key="photo_id", match=qm.MatchValue(value=photo_id))]),
            limit=1,
            with_payload=False,
            with_vectors=False,
        )
        return len(res) > 0

    # ── read ─────────────────────────────────────────────────────────────────
    def search(self, vector: list[float], top_k: int = 12, page_id: str | None = None, min_score: float = 0.0):
        if self._local is not None:
            return self._local.search(vector, top_k=top_k, page_id=page_id, min_score=min_score)
        assert self.client is not None
        flt = None
        if page_id:
            flt = qm.Filter(must=[qm.FieldCondition(key="page_id", match=qm.MatchValue(value=page_id))])
        # over-fetch so we can de-duplicate per photo
        res = self.client.query_points(
            collection_name=self.collection,
            query=vector,
            limit=max(top_k * 3, 50),
            query_filter=flt,
            with_payload=True,
            score_threshold=min_score,
        )
        if hasattr(res, "points"):
            return res.points
        return [p for p in res]

    def count(self) -> int:
        if self._local is not None:
            return self._local.count()
        assert self.client is not None
        return self.client.count(self.collection, exact=True).count
