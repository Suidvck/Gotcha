#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND="$ROOT/backend"
STAGE=/tmp/opencode
TUNNEL_LOG="$STAGE/tunnel.log"
TOKEN_FILE="$HOME/.local/share/com.vercel.cli/auth.json"
PROJECT_ID="${VERCEL_PROJECT_ID:-prj_6tlRPN9wY5TGRvdzu4lnEj83AUrf}"
PROBE="$STAGE/probe.jpg"

log() { printf '\n== %s ==\n' "$*"; }

log "1/5 stopping old backend + tunnel"
pkill -9 -f "uvicorn app.main:app" 2>/dev/null || true
pkill -9 -f "cloudflared tunnel" 2>/dev/null || true
sleep 2

log "2/5 starting FastAPI backend"
setsid "$BACKEND/detach_backend.sh" >/dev/null 2>&1 &
for i in $(seq 1 30); do
  if curl -sf -m 2 http://127.0.0.1:8000/health >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -sf -m 5 http://127.0.0.1:8000/health || { echo "ERROR: backend did not start (see $STAGE/backend.log)"; exit 1; }

log "3/5 starting Cloudflare tunnel"
rm -f "$TUNNEL_LOG"
setsid cloudflared tunnel --url http://127.0.0.1:8000 --no-autoupdate >"$TUNNEL_LOG" 2>&1 &
TUNNEL_URL=""
for i in $(seq 1 60); do
  TUNNEL_URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" 2>/dev/null | head -n1 || true)"
  [ -n "$TUNNEL_URL" ] && break
  sleep 1
done
[ -n "$TUNNEL_URL" ] || { echo "ERROR: no tunnel URL in $TUNNEL_LOG (see $TUNNEL_LOG)"; exit 1; }
log "new tunnel URL: $TUNNEL_URL"
echo "$TUNNEL_URL" > "$STAGE/PUBLIC_URL.txt"
echo "$TUNNEL_URL" | sed 's|https://||' > "$STAGE/LIVE_HOST.txt"
echo "$TUNNEL_URL" > "$STAGE/LIVE_URL.txt"

log "4/5 updating Vercel FACE_API_URL"
TOKEN="$(grep '"token"' "$TOKEN_FILE" | sed 's/.*"token": "\(.*\)",/\1/')"
ENV_ID="$(curl -sf -m 30 -H "Authorization: Bearer $TOKEN" "https://api.vercel.com/v9/projects/$PROJECT_ID/env" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(next((e['id'] for e in d['envs'] if e['key']=='FACE_API_URL'),''))")"
if [ -n "$ENV_ID" ]; then
  curl -sf -m 30 -X DELETE -H "Authorization: Bearer $TOKEN" "https://api.vercel.com/v9/projects/$PROJECT_ID/env/$ENV_ID" >/dev/null
fi
curl -sf -m 30 -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d "{\"key\":\"FACE_API_URL\",\"value\":\"$TUNNEL_URL\",\"type\":\"sensitive\",\"target\":[\"production\"]}" \
  "https://api.vercel.com/v9/projects/$PROJECT_ID/env" >/dev/null
log "FACE_API_URL -> $TUNNEL_URL"

log "5/5 redeploying Vercel frontend"
cd "$ROOT"
set +e
DEPLOY_OUT="$(npx --yes vercel@latest deploy --prod --yes 2>&1)"
DEPLOY_RC=$?
set -e
if [ $DEPLOY_RC -ne 0 ]; then
  echo "$DEPLOY_OUT" | tail -20
  exit 1
fi
DEPLOY_URL="$(echo "$DEPLOY_OUT" | grep -oE 'Aliased\s+https://[a-z0-9-]+\.vercel\.app' | grep -oE 'https://[a-z0-9-]+\.vercel\.app' | head -n1)"
PROD_URL="${DEPLOY_URL:-$(echo "$DEPLOY_OUT" | grep -oE 'https://[a-z0-9-]+\.vercel\.app' | tail -n1)}"
PROD_URL="${PROD_URL:-https://hanoi-tunk.vercel.app}"
echo "$PROD_URL" > "$STAGE/PROD_URL.txt"
log "production URL: $PROD_URL"

log "6/6 verifying frontend -> tunnel -> backend"
[ -s "$PROBE" ] || "$BACKEND/.venv/bin/python" -c "from PIL import Image; Image.new('RGB',(32,32),(10,10,10)).save('$PROBE','JPEG')"
LIVE=0
LAST=""
for i in $(seq 1 150); do
  LAST="$(curl -sSL -m 20 -X POST "$PROD_URL/api/search-face" -F "file=@$PROBE" -F top_k=5 -F min_similarity=0.1 2>/dev/null || true)"
  if printf "%s" "$LAST" | grep -q "ไม่พบใบหน้าในรูป"; then
    LIVE=1
    break
  fi
  sleep 2
done
if [ "$LIVE" = 1 ]; then
  log "verification OK - production reaches backend through the new tunnel"
else
  echo "WARNING: production not confirmed yet. Last response: $LAST"
fi

log "DONE - backend + tunnel running, Vercel linked to: $TUNNEL_URL"