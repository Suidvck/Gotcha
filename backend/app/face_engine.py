"""InsightFace wrapper: detection + ArcFace embedding with quality gating."""
from __future__ import annotations

import io
import math
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from PIL import Image, ImageOps

from .config import settings


@dataclass
class DetectedFace:
    bbox: tuple[int, int, int, int]  # x1, y1, x2, y2
    det_score: float
    embedding: np.ndarray  # (512,) L2-normalised float32
    sharpness: float = 0.0  # Laplacian variance of the face crop
    pose: tuple[float, float] = (0.0, 0.0)  # (pitch, yaw) degrees from insightface

    @property
    def area(self) -> int:
        x1, y1, x2, y2 = self.bbox
        return max(0, x2 - x1) * max(0, y2 - y1)


@lru_cache(maxsize=1)
def _app():
    # Lazy import so the module can be imported without GPU/onnxruntime installed.
    from insightface.app import FaceAnalysis

    app = FaceAnalysis(
        name=settings.model_name,
        providers=["CUDAExecutionProvider", "CPUExecutionProvider"],
    )
    # providers list is order-dependant: CUDA first is what we want.
    app.prepare(ctx_id=0, det_size=(settings.det_size, settings.det_size))
    return app


def load_bgr(data: bytes) -> np.ndarray:
    """bytes -> BGR ndarray (InsightFace expects OpenCV-style BGR)."""
    img = Image.open(io.BytesIO(data))
    img = ImageOps.exif_transpose(img).convert("RGB")
    return np.asarray(img)[:, :, ::-1].copy()


def _laplacian_var(crop_bgr: np.ndarray) -> float:
    """Blur metric: variance of the Laplacian. Higher = sharper."""
    try:
        import cv2
        if crop_bgr.size == 0:
            return 0.0
        gray = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2GRAY)
        if gray.shape[0] < 8 or gray.shape[1] < 8:
            return 0.0
        return float(cv2.Laplacian(gray, cv2.CV_64F).var())
    except Exception:
        return 99999.0  # cv2 missing -> don't gate


def _crop(bgr: np.ndarray, face) -> np.ndarray:
    h, w = bgr.shape[:2]
    x1, y1, x2, y2 = [int(v) for v in face.bbox]
    x1, y1 = max(0, x1), max(0, y1)
    x2, y2 = min(w - 1, x2), min(h - 1, y2)
    crop = bgr[y1 : y2 + 1, x1 : x2 + 1]
    return crop


def _pose_magnitude(face) -> float:
    """Pitch/yaw magnitude in degrees for an insightface Face object."""
    pitch = getattr(face, "pitch", 0.0)
    yaw = getattr(face, "yaw", 0.0)
    if not isinstance(pitch, (int, float)) or not isinstance(yaw, (int, float)):
        return 0.0
    return math.hypot(float(pitch), float(yaw))


def detect_faces(data: bytes, gate_quality: bool = True) -> list[DetectedFace]:
    bgr = load_bgr(data)
    faces = _app().get(bgr)
    out: list[DetectedFace] = []
    for f in faces:
        x1, y1, x2, y2 = [int(v) for v in f.bbox]
        if min(x2 - x1, y2 - y1) < settings.min_face_px:
            continue
        if f.det_score < settings.min_det_score:
            continue
        sharp = _laplacian_var(_crop(bgr, f))
        pose = _pose_magnitude(f)
        if gate_quality:
            # A blurry or nearly-profile face yields a misleading embedding,
            # pulling clusters together or apart incorrectly.
            if sharp < settings.min_sharpness:
                continue
            if pose > settings.max_pose:
                continue
        emb = f.normed_embedding.astype(np.float32)  # already L2 normalised
        out.append(DetectedFace((x1, y1, x2, y2), float(f.det_score), emb, float(sharp), (pose, 0.0)))
    return out


def primary_face(data: bytes) -> tuple[DetectedFace | None, int]:
    """Return the largest face (query use-case) and total faces detected.

    The query path should be lenient: even slightly blurry or tilted faces
    are usable as search queries. Quality gating is only applied at index
    time (in detect_faces with gate_quality=True) to keep the collection clean.
    """
    faces = detect_faces(data, gate_quality=False)
    if not faces:
        return None, 0
    return max(faces, key=lambda f: f.area), len(faces)


def cosine_to_percent(score: float) -> float:
    """
    ArcFace cosine similarity (buffalo_l / w600k_r50). Calibration from real
    dataset statistics: same person intra-cluster mean≈0.74, min≈0.54;
    strangers are mostly <0.2. Map such that:
        s<=0.00 ->  0%,  0.35 -> ~45%, 0.54 -> ~70%, 0.74 -> ~90%, 1.0 -> 100%.
    """
    score = max(0.0, min(1.0, score))
    if score <= 0.0:
        return 0.0
    # piecewise: gentle below 0.2 (noise), steep 0.2–0.74 (boundary), saturate to 100
    if score < 0.2:
        pct = score / 0.2 * 30.0
    elif score < 0.74:
        pct = 30.0 + (score - 0.2) / (0.74 - 0.2) * 60.0
    else:
        pct = 90.0 + (score - 0.74) / 0.26 * 10.0
    return round(float(max(0.0, min(100.0, pct))), 1)