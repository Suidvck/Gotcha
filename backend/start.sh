#!/bin/bash
cd "$(dirname "$0")"

export QDRANT_URL="https://470c415d-50fc-4c5c-be91-76812f2f2631.eu-central-1-0.aws.cloud.qdrant.io"
export QDRANT_API_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJhY2Nlc3MiOiJtIiwic3ViamVjdCI6ImFwaS1rZXk6YzRlMGRhYzEtNjI3NC00MzU0LWJjNzMtNjIwNWY3ZjE4OGJiIn0.84ITc9enp4EYKJ5Ywz4GqJWTOH2irgdOgHYLbQKz_Oc"
export QDRANT_COLLECTION="gotcha_faces"
export INSIGHTFACE_MODEL="buffalo_s"
export CORS_ORIGINS="http://localhost:3000"
export MIN_SHARPNESS="${MIN_SHARPNESS:-40.0}"
export MAX_POSE="${MAX_POSE:-45.0}"

# make onnxruntime CUDA EP find the nvidia libs that pip installs into the venv
V="$(pwd)/.venv/lib/python3.12/site-packages"
export LD_LIBRARY_PATH="${V}/nvidia/curand/lib:${V}/nvidia/cublas/lib:${V}/nvidia/cuda_nvrtc/lib:${V}/nvidia/cuda_runtime/lib:${V}/nvidia/cudnn/lib:${V}/nvidia/cufft/lib:${V}/nvidia/cusparse/lib:${V}/onnxruntime/capi:${LD_LIBRARY_PATH}"

exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000