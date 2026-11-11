#!/bin/bash
# Detached launcher for the Gotcha FastAPI backend.
# Usage: setsid /home/sopz/Downloads/Gotcha/backend/detach_backend.sh
set -e
PIDFILE=/tmp/opencode/backend.pid
LOG=/tmp/opencode/backend.log

pkill -9 -f "uvicorn app.main:app" 2>/dev/null || true
sleep 1
rm -f "$LOG"

exec >"$LOG" 2>&1
cd "$(dirname "$0")"

echo $$ > "$PIDFILE"

export QDRANT_URL="https://470c415d-50fc-4c5c-be91-76812f2f2631.eu-central-1-0.aws.cloud.qdrant.io"
export QDRANT_API_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJhY2Nlc3MiOiJtIiwic3ViamVjdCI6ImFwaS1rZXk6YzRlMGRhYzEtNjI3NC00MzU0LWJjNzMtNjIwNWY3ZjE4OGJiIn0.84ITc9enp4EYKJ5Ywz4GqJWTOH2irgdOgHYLbQKz_Oc"
export QDRANT_COLLECTION="gotcha_faces"
export INSIGHTFACE_MODEL="buffalo_s"
export CORS_ORIGINS="http://localhost:3000"
export FACE_API_KEY="${FACE_API_KEY:-a637c0e44ccc2c3b77d75c2f69997485359b6a5166ff744bf61a91b23526d20e}"
export MIN_SHARPNESS="${MIN_SHARPNESS:-40.0}"
export MAX_POSE="${MAX_POSE:-45.0}"
export MIN_SIMILARITY="${MIN_SIMILARITY:-0.28}"

V="$(pwd)/.venv/lib/python3.12/site-packages"
export LD_LIBRARY_PATH="${V}/nvidia/curand/lib:${V}/nvidia/cublas/lib:${V}/nvidia/cuda_nvrtc/lib:${V}/nvidia/cuda_runtime/lib:${V}/nvidia/cudnn/lib:${V}/nvidia/cufft/lib:${V}/nvidia/cusparse/lib:${V}/onnxruntime/capi:${LD_LIBRARY_PATH}"

exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000