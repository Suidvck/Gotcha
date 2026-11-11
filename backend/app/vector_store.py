"""Qdrant vector store wrapper for Gotcha."""
from __future__ import annotations

import hashlib
import uuid
from typing import Any, Iterable

from qdrant_client import QdrantClient
from qdrant_client.http import models as qm

from .config import settings
from .paths import QDRANT_STORAGE_DIR


class VectorStore:
    def __init__(self) -> None:
        url = settings.qdrant_url
        if url == "local" or not url:
            self.client = QdrantClient(path=QDRANT_STORAGE_DIR)
        else:
            self.client = QdrantClient(url=url, api_key=settings.qdrant_api_key)
        self.collection = settings.collection

    # ── lifecycle ────────────────────────────────────────────────────────────
    def ensure_collection(self) -> None:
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
        batch = [qm.PointStruct(id=pid, vector=vec, payload=payload) for pid, vec, payload in points]
        if not batch:
            return 0
        self.client.upsert(collection_name=self.collection, points=batch, wait=True)
        return len(batch)

    def has_photo(self, photo_id: str) -> bool:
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
        return self.client.count(self.collection, exact=True).count
