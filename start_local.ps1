$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

# Put portable Node.js on PATH if node isn't globally installed
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  $PortableNode = "C:\Users\Administrator\AppData\Local\Temp\opencode\node22\node-v22.20.0-win-x64"
  if (Test-Path $PortableNode) {
    $env:PATH = "$PortableNode;$env:PATH"
  }
}

$env:QDRANT_URL = "local"
$env:QDRANT_STORAGE_DIR = "F:\Hanoi-Tunk-main\Hanoi-Tunk-main\backend\data\qdrant_storage"
$env:QDRANT_COLLECTION = "hanoi_faces"
$env:INSIGHTFACE_MODEL = "buffalo_l"
$env:LOCAL_PHOTO_DIR = "F:\Hanoi-Tunk-Photos-2026-11-01"
$env:FACE_API_URL = "http://127.0.0.1:8000"
$env:CORS_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"

$Py = Join-Path $Root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $Py)) {
  throw "Missing backend\.venv. Run uv venv + pip install first."
}

Write-Host "Starting FastAPI backend (67,505 indexed faces) on http://127.0.0.1:8000 ..."
$BackendProc = Start-Process -FilePath $Py -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" -WorkingDirectory (Join-Path $Root "backend") -PassThru

try {
  for ($i = 0; $i -lt 30; $i++) {
    try {
      $h = Invoke-RestMethod -Uri "http://127.0.0.1:8000/health" -TimeoutSec 2
      if ($h.ok) {
        Write-Host "Backend ready: $($h.vectors) vectors ($($h.model))"
        break
      }
    } catch {
      Start-Sleep -Seconds 1
    }
  }

  Write-Host "Starting Next.js web app on http://localhost:3000 ..."
  npm run start
} finally {
  if ($BackendProc -and -not $BackendProc.HasExited) {
    Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
  }
}
