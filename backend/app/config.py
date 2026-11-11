"""Gotcha face service configuration (env-driven)."""
import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    qdrant_url: str = os.getenv("QDRANT_URL", "http://localhost:6333")
    qdrant_api_key: str | None = os.getenv("QDRANT_API_KEY") or None
    collection: str = os.getenv("QDRANT_COLLECTION", "gotcha_faces")
    embedding_dim: int = 512  # ArcFace (buffalo_l)
    model_name: str = os.getenv("INSIGHTFACE_MODEL", "buffalo_l")
    det_size: int = int(os.getenv("DET_SIZE", "640"))
    min_face_px: int = int(os.getenv("MIN_FACE_PX", "40"))
    min_det_score: float = float(os.getenv("MIN_DET_SCORE", "0.4"))
    max_pose: float = float(os.getenv("MAX_POSE", "45.0"))  # reject faces with pitch/yaw beyond this (deg)
    min_sharpness: float = float(os.getenv("MIN_SHARPNESS", "40.0"))  # Laplacian var threshold for indexable faces
    min_similarity: float = float(os.getenv("MIN_SIMILARITY", "0.35"))  # ArcFace cosine, same-person >= 0.3
    api_key: str | None = os.getenv("FACE_API_KEY") or None
    cors_origins: list[str] = tuple(  # type: ignore[assignment]
        o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
    )
    max_upload_mb: int = int(os.getenv("MAX_UPLOAD_MB", "8"))


settings = Settings()
