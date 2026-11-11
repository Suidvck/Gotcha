# Gotcha — Face Search over a Facebook Page

Upload a selfie → detect face → ArcFace embedding → cosine search in Qdrant → grid of matching
Facebook Page photos with % similarity and "Open post on Facebook" links.

## Architecture
```
Browser ──► Next.js (UI + /api/search-face BFF) ──► FastAPI (InsightFace) ──► Qdrant
                    │                                                     └──► PostgreSQL (metadata, logs)
                    └── demo mode (no FACE_API_URL): in-process embedding + cosine search in PostgreSQL
```

## Run (full stack — real face recognition)
```bash
cp .env.example .env
docker compose up -d --build qdrant postgres face-api
npx drizzle-kit push                       # create fb_photos / face_embeddings / search_logs
npm run dev
```

Then open http://localhost:3000 and click **"📥 Index Dataset"** to index all 1655 scraped
photos with InsightFace + ArcFace (does detection + 512-d embeddings → Qdrant), or run
manually from `./backend`:

```bash
python -m ingest.dataset_ingest --limit 500   # index first 500 photos from the JSON dataset
python -m ingest.dataset_ingest --force       # re-index everything, skipping none
```

## Run (demo mode, no Python)
```bash
npm run dev            # then click "Run demo ingestion" or POST /api/ingest/demo
```
Demo mode uses a naive image histogram – NOT real face recognition. Use the full stack above.

See `/architecture` in the app for the request flow and project tree.
