"""Central, repo-relative path resolution for the Gotcha backend.

Everything here derives from ``__file__`` so the backend can move anywhere
(e.g. /home/<user>/Gotcha) without hard-coded absolute paths.
"""
from __future__ import annotations

import os

# backend/app/paths.py -> backend/app -> backend
BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# backend -> repo root
REPO_ROOT = os.path.dirname(BACKEND_DIR)

DATASET_DIR = os.path.join(REPO_ROOT, "src", "Data Base")
QDRANT_STORAGE_DIR = os.getenv("QDRANT_STORAGE_DIR") or os.path.join(BACKEND_DIR, "data", "qdrant_storage")
LOCAL_PHOTO_DIR = os.getenv("LOCAL_PHOTO_DIR", "")

DATASET_FILENAME = "dataset_facebook-photos-scraper_2026-09-15_12-14-54-739.json"


def default_dataset_file() -> str:
    """Path to the bundled dataset, resolved relative to the repo root.

    The Docker mount (``./src/Data Base:/srv/dataset:ro``) lives at an absolute
    path inside the container, so it is kept as a fallback candidate.
    """
    candidates = [
        os.path.join("/srv", "dataset", DATASET_FILENAME),  # docker mount (container only)
        os.path.join(DATASET_DIR, DATASET_FILENAME),        # repo-relative
    ]
    for c in candidates:
        if os.path.isfile(c):
            return c
    return candidates[1] if os.name != "posix" else candidates[0]
