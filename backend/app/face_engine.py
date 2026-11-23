"""InsightFace wrapper: detection + ArcFace embedding with quality gating.

Uses ``insightface.app.FaceAnalysis`` when installed, and falls back to a
pure ``onnxruntime`` + OpenCV SCRFD/ArcFace pipeline when only ONNX Runtime
is available (e.g. Windows environments without C++ build tools).
"""
from __future__ import annotations

import io
import math
import os
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from PIL import Image, ImageOps

from .config import settings
from .paths import REPO_ROOT

ARCFACE_DST = np.array(
    [
        [38.2946, 51.6963],
        [73.5318, 51.5014],
        [56.0252, 71.7366],
        [41.5493, 92.3655],
        [70.7299, 92.2041],
    ],
    dtype=np.float32,
)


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


class _OnnxFace:
    """Lightweight face record matching the attributes used by detect_faces."""

    def __init__(self, bbox: np.ndarray, det_score: float, normed_embedding: np.ndarray) -> None:
        self.bbox = bbox
        self.det_score = det_score
        self.normed_embedding = normed_embedding
        self.pitch = 0.0
        self.yaw = 0.0


def _umeyama(src: np.ndarray, dst: np.ndarray) -> np.ndarray:
    """Estimate 2x3 similarity transform (matching skimage.transform.SimilarityTransform)."""
    num = src.shape[0]
    src_mean = src.mean(axis=0)
    dst_mean = dst.mean(axis=0)
    src_demean = src - src_mean
    dst_demean = dst - dst_mean
    A = (dst_demean.T @ src_demean) / num
    d = np.ones((2,), dtype=np.float64)
    if np.linalg.det(A) < 0:
        d[1] = -1.0
    U, S, Vt = np.linalg.svd(A)
    rank = np.linalg.matrix_rank(A)
    if rank == 0:
        raise ValueError("Degenerate landmarks")
    if rank == 1:
        if np.linalg.det(U) * np.linalg.det(Vt) > 0:
            R = U @ Vt
        else:
            s = d[1]
            d[1] = -1.0
            R = U @ np.diag(d) @ Vt
            d[1] = s
    else:
        R = U @ np.diag(d) @ Vt
    var_src = np.sum(src_demean ** 2) / num
    scale = float(np.sum(S * d) / max(var_src, 1e-12))
    t = dst_mean - scale * (R @ src_mean)
    M = np.zeros((2, 3), dtype=np.float32)
    M[:, :2] = scale * R
    M[:, 2] = t
    return M


def _nms(dets: np.ndarray, thresh: float = 0.4) -> list[int]:
    x1, y1, x2, y2, scores = dets[:, 0], dets[:, 1], dets[:, 2], dets[:, 3], dets[:, 4]
    areas = (x2 - x1 + 1.0) * (y2 - y1 + 1.0)
    order = scores.argsort()[::-1]
    keep: list[int] = []
    while order.size > 0:
        i = int(order[0])
        keep.append(i)
        xx1 = np.maximum(x1[i], x1[order[1:]])
        yy1 = np.maximum(y1[i], y1[order[1:]])
        xx2 = np.minimum(x2[i], x2[order[1:]])
        yy2 = np.minimum(y2[i], y2[order[1:]])
        w = np.maximum(0.0, xx2 - xx1 + 1.0)
        h = np.maximum(0.0, yy2 - yy1 + 1.0)
        inter = w * h
        ovr = inter / np.maximum(areas[i] + areas[order[1:]] - inter, 1e-9)
        inds = np.where(ovr <= thresh)[0]
        order = order[inds + 1]
    return keep


class _OnnxFaceAnalysis:
    """Pure ONNX Runtime implementation of SCRFD + ArcFace."""

    def __init__(self, det_path: str, rec_path: str, det_size: int = 640) -> None:
        import onnxruntime as ort

        avail = ort.get_available_providers()
        providers = [p for p in ("CUDAExecutionProvider", "CPUExecutionProvider") if p in avail]
        if not providers:
            providers = ["CPUExecutionProvider"]
        self.det = ort.InferenceSession(det_path, providers=providers)
        self.rec = ort.InferenceSession(rec_path, providers=providers)
        self.det_size = det_size
        self.det_input = self.det.get_inputs()[0].name
        self.rec_input = self.rec.get_inputs()[0].name
        self._centers: dict[int, np.ndarray] = {}

    def _anchors(self, stride: int) -> np.ndarray:
        if stride not in self._centers:
            fh = self.det_size // stride
            gy, gx = np.mgrid[:fh, :fh]
            centers = np.stack([gx, gy], axis=-1).reshape(-1, 2) * stride
            self._centers[stride] = np.repeat(centers, 2, axis=0).astype(np.float32)
        return self._centers[stride]

    def get(self, bgr: np.ndarray) -> list[_OnnxFace]:
        import cv2

        h, w = bgr.shape[:2]
        im_ratio = float(h) / max(w, 1)
        if im_ratio > 1.0:
            new_h = self.det_size
            new_w = max(1, int(new_h / im_ratio))
        else:
            new_w = self.det_size
            new_h = max(1, int(new_w * im_ratio))
        det_scale = float(new_h) / max(h, 1)
        resized = cv2.resize(bgr, (new_w, new_h))
        det_img = np.zeros((self.det_size, self.det_size, 3), dtype=np.uint8)
        det_img[:new_h, :new_w, :] = resized
        blob = cv2.dnn.blobFromImage(
            det_img, 1.0 / 128.0, (self.det_size, self.det_size), (127.5, 127.5, 127.5), swapRB=True
        )
        outs = self.det.run(None, {self.det_input: blob})

        scores_list, bboxes_list, kpss_list = [], [], []
        strides = (8, 16, 32)
        fmc = 3
        for idx, stride in enumerate(strides):
            scores = outs[idx].reshape(-1)
            bbox_preds = outs[idx + fmc].reshape(-1, 4) * stride
            kps_preds = outs[idx + fmc * 2].reshape(-1, 10) * stride
            centers = self._anchors(stride)
            pos = np.where(scores >= settings.min_det_score)[0]
            if pos.size == 0:
                continue
            c = centers[pos]
            b = bbox_preds[pos]
            boxes = np.stack([c[:, 0] - b[:, 0], c[:, 1] - b[:, 1], c[:, 0] + b[:, 2], c[:, 1] + b[:, 3]], axis=1)
            k = kps_preds[pos].reshape(-1, 5, 2)
            kps = c[:, None, :] + k
            scores_list.append(scores[pos])
            bboxes_list.append(boxes / det_scale)
            kpss_list.append(kps / det_scale)

        if not scores_list:
            return []

        scores_all = np.concatenate(scores_list, axis=0)
        bboxes_all = np.concatenate(bboxes_list, axis=0)
        kpss_all = np.concatenate(kpss_list, axis=0)
        pre_det = np.hstack([bboxes_all, scores_all[:, None]]).astype(np.float32)
        keep = _nms(pre_det, 0.4)

        faces: list[_OnnxFace] = []
        for i in keep:
            M = _umeyama(kpss_all[i].astype(np.float64), ARCFACE_DST.astype(np.float64))
            crop = cv2.warpAffine(bgr, M, (112, 112), borderValue=0.0)
            cblob = cv2.dnn.blobFromImage(crop, 1.0 / 127.5, (112, 112), (127.5, 127.5, 127.5), swapRB=True)
            emb = self.rec.run(None, {self.rec_input: cblob})[0].reshape(-1).astype(np.float32)
            norm = float(np.linalg.norm(emb))
            if norm > 0:
                emb /= norm
            faces.append(_OnnxFace(bboxes_all[i], float(scores_all[i]), emb))
        return faces


def _find_onnx_models() -> tuple[str, str]:
    """Locate (det_onnx, rec_onnx) for settings.model_name."""
    model_dir = os.getenv("INSIGHTFACE_MODEL_DIR") or os.path.join(
        os.path.expanduser("~"), ".insightface", "models", settings.model_name
    )
    candidates = [
        (os.path.join(model_dir, "det_10g.onnx"), os.path.join(model_dir, "w600k_r50.onnx")),
        (os.path.join(model_dir, "det_500m.onnx"), os.path.join(model_dir, "w600k_mbf.onnx")),
        (
            os.path.join(REPO_ROOT, "public", "models", "det_500m.onnx"),
            os.path.join(REPO_ROOT, "public", "models", "w600k_mbf.onnx"),
        ),
    ]
    for det_p, rec_p in candidates:
        if os.path.isfile(det_p) and os.path.isfile(rec_p):
            return det_p, rec_p
    raise FileNotFoundError(
        f"ONNX face models not found for '{settings.model_name}'. Expected them in {model_dir}"
    )


@lru_cache(maxsize=1)
def _app():
    # Lazy import so the module can be imported without GPU/onnxruntime installed.
    try:
        from insightface.app import FaceAnalysis

        app = FaceAnalysis(
            name=settings.model_name,
            providers=["CUDAExecutionProvider", "CPUExecutionProvider"],
        )
        # providers list is order-dependant: CUDA first is what we want.
        app.prepare(ctx_id=0, det_size=(settings.det_size, settings.det_size))
        return app
    except ImportError:
        det_p, rec_p = _find_onnx_models()
        return _OnnxFaceAnalysis(det_p, rec_p, det_size=settings.det_size)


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
