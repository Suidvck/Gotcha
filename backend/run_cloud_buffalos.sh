#!/usr/bin/env bash
# Detached Cloud reindex using buffalo_s (the model the browser ships).
# Reads ALL settings themselves; no reliance on the shell's env/-aliases.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# ── resolve Cloud creds from .env.local (source of truth) ──────────────────
NEXT_URL="$(grep -m1 '^NEXT_PUBLIC_QDRANT_URL=' .env.local | cut -d= -f2-)"
NEXT_KEY="$(grep -m1 '^NEXT_PUBLIC_QDRANT_API_KEY=' .env.local | cut -d= -f2-)"
NEXT_COLL="$(grep -m1 '^NEXT_PUBLIC_QDRANT_COLLECTION=' .env.local | cut -d= -f2-)"

DATASET="$ROOT/src/Data Base/dataset_facebook-photos-scraper_2026-09-15_12-14-54-739.json"
LOG="/tmp/opencode/CLOUD_buffaloS.log"
VENV="$ROOT/backend/.venv/bin/python"

echo "[run_cloud_buffalos $(date -Iseconds)] starting …" >> "$LOG"

export QDRANT_URL="$NEXT_URL"
export QDRANT_API_KEY="$NEXT_KEY"
export QDRANT_COLLECTION="$NEXT_COLL"

# The browser uses buffalo_s. Force it; swallow insightface's loader noise.
export INSIGHTFACE_MODEL=buffalo_s

# Use the recognize-only submodel from buffalo_s that the UI serves from
# public/models/ (w600k_mbf). Server ingest normally ENABLES detection too
# for auto-embedding; the dataset already has bbox+kps, so we only need the
# recognition model — matches the browser embed step exactly.
export INSIGHTFACE_REC_ONLY=1

exec setsid "$VENV" -u -m ingest.dataset_ingest \
  --dataset "$DATASET" \
  --workers 6 >> "$LOG" 2>&1
