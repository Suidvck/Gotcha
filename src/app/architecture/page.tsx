const TREE = `gotcha/
├── src/                          # Next.js 16 (App Router) — Gotcha Web
│   ├── app/
│   │   ├── page.tsx              # หน้า Upload + ผลลัพธ์
│   │   ├── architecture/page.tsx # หน้านี้
│   │   └── api/
│   │       ├── search-face/route.ts   # proxy -> FastAPI (หรือ demo mode)
│   │       ├── ingest/demo/route.ts   # seed index สำหรับ demo
│   │       ├── stats/route.ts
│   │       └── health/route.ts
│   ├── components/
│   │   ├── FaceSearch.tsx        # Drag & Drop, loading state
│   │   └── ResultsGrid.tsx       # Grid: รูป, % similarity, ปุ่มเปิด FB
│   ├── lib/
│   │   ├── types.ts              # API contract (shared)
│   │   ├── demo-engine.ts        # fallback embedding + cosine search
│   │   └── demo-photos.ts
│   └── db/
│       ├── schema.ts             # fb_photos, face_embeddings, search_logs
│       └── index.ts              # Drizzle + PostgreSQL
│
├── backend/                      # Python service
│   ├── app/
│   │   ├── main.py               # FastAPI: POST /api/search-face
│   │   ├── face_engine.py        # InsightFace (buffalo_l / ArcFace 512-d)
│   │   ├── vector_store.py       # Qdrant client wrapper
│   │   └── config.py
│   ├── ingest/
│   │   └── fb_ingest.py          # Graph API -> download -> embed -> upsert
│   ├── requirements.txt
│   └── Dockerfile
│
├── docker-compose.yml            # web + api + qdrant + postgres
└── .env.example`;

const FLOW = [
  ["1", "Upload", "ผู้ใช้ลากรูปมาวางที่ Gotcha Web (React, Tailwind)"],
  ["2", "Proxy", "Next.js /api/search-face ตรวจไฟล์ แล้วส่งต่อไป FastAPI (เก็บ API key ฝั่ง server)"],
  ["3", "Detect", "InsightFace (RetinaFace/SCRFD) ตรวจจับใบหน้า เลือกใบหน้าที่ใหญ่ที่สุด"],
  ["4", "Embed", "ArcFace สกัด embedding 512 มิติ + L2 normalise"],
  ["5", "Search", "Qdrant cosine search top-k ใน collection gotcha_faces (payload: image_url, post_url)"],
  ["6", "Score", "cosine → % similarity, de-dup ต่อรูป, บันทึก search_logs"],
  ["7", "Render", "Grid view: รูป, badge %, ปุ่ม “เปิดโพสต์บน Facebook”"],
];

export default function ArchitecturePage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <a href="/" className="text-sm text-stone-400 hover:text-stone-200">
        ← กลับหน้าค้นหา
      </a>
      <h1 className="mt-4 text-4xl font-bold tracking-tight">
        Gotcha <span className="text-gotcha-gold">Architecture</span>
      </h1>
      <p className="mt-2 max-w-2xl text-stone-400">
        Next.js (UI + BFF) · FastAPI (Face service) · InsightFace · Qdrant (vectors) · PostgreSQL (metadata & logs)
      </p>

      <section className="mt-10 grid gap-6 lg:grid-cols-2">
        <div className="rounded-3xl bg-gotcha-panel/70 p-6 ring-1 ring-white/10">
          <h2 className="text-lg font-semibold">Request flow</h2>
          <ol className="mt-4 space-y-3">
            {FLOW.map(([n, title, desc]) => (
              <li key={n} className="flex gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gotcha-red text-xs font-bold">
                  {n}
                </span>
                <div>
                  <p className="text-sm font-semibold">{title}</p>
                  <p className="text-xs text-stone-400">{desc}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className="rounded-3xl bg-gotcha-panel/70 p-6 ring-1 ring-white/10">
          <h2 className="text-lg font-semibold">Ingestion pipeline</h2>
          <pre className="mt-4 overflow-x-auto rounded-xl bg-black/50 p-4 text-[11px] leading-relaxed text-stone-300">
{`fb_ingest.py --page-id <PAGE_ID>
  └─ GET /{page}/photos?type=uploaded
       &fields=id,link,name,created_time,images
     (paginate: paging.next)
  └─ download largest image
  └─ InsightFace: detect all faces
  └─ for each face: 512-d embedding
  └─ Qdrant upsert(id=hash(photo_id,face_i),
        vector, payload={image_url, post_url,
        caption, posted_at, bbox})
  └─ Postgres: fb_photos / face_embeddings`}
          </pre>
          <h3 className="mt-5 text-sm font-semibold">API contract</h3>
          <pre className="mt-2 overflow-x-auto rounded-xl bg-black/50 p-4 text-[11px] leading-relaxed text-stone-300">
{`POST /api/search-face  (multipart: file, top_k)
200 {
  ok: true, engine: "insightface",
  facesDetected: 1, durationMs: 412,
  matches: [{ photoId, imageUrl, postUrl,
              caption, postedAt, similarity: 87.3, bbox }]
}`}
          </pre>
        </div>
      </section>

      <section className="mt-6 rounded-3xl bg-gotcha-panel/70 p-6 ring-1 ring-white/10">
        <h2 className="text-lg font-semibold">Project structure</h2>
        <pre className="mt-4 overflow-x-auto rounded-xl bg-black/50 p-4 text-[11px] leading-relaxed text-stone-300">
          {TREE}
        </pre>
      </section>

      <section className="mt-6 grid gap-4 text-sm sm:grid-cols-3">
        {[
          ["Privacy", "รูปที่อัปโหลดประมวลผลใน memory ไม่ถูกเก็บ; เก็บเฉพาะ log สถิติ"],
          ["Scale", "Qdrant HNSW index รองรับล้าน vectors; FastAPI แยก scale จาก web"],
          ["Fallback", "ไม่มี FACE_API_URL → Next.js ใช้ demo engine เพื่อทดสอบ UI/flow"],
        ].map(([t, d]) => (
          <div key={t} className="rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
            <p className="font-semibold text-gotcha-gold">{t}</p>
            <p className="mt-1 text-xs text-stone-400">{d}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
