import { AppTopbar } from "@/components/AppTopbar";

const TREE = `gotcha/
├── public/
│   └── face.html                 # หน้า Search หลัก (Zero-JS-framework, Mobile-first)
├── src/                          # Next.js 16 (App Router) — Gotcha Web
│   ├── app/
│   │   ├── library/page.tsx      # หน้าคลังเพิ่มข้อมูล (ป้องกันด้วยรหัสผ่าน)
│   │   ├── architecture/page.tsx # หน้านี้
│   │   └── api/
│   │       ├── search-face/route.ts   # proxy -> FastAPI (หรือ demo mode)
│   │       ├── backend-status/route.ts
│   │       ├── index-photo/route.ts
│   │       ├── index-json/route.ts
│   │       └── stats/route.ts
│   ├── components/               # UI components (/library)
│   └── db/                       # Drizzle + PostgreSQL
│
├── backend/                      # Python service
│   ├── app/
│   │   ├── main.py               # FastAPI: POST /api/search-face
│   │   ├── face_engine.py        # InsightFace (buffalo_l / ArcFace 512-d)
│   │   ├── vector_store.py       # Qdrant client wrapper
│   │   └── config.py
│   └── ingest/                   # Facebook & dataset ingestion
│
└── docker-compose.yml            # web + api + qdrant + postgres`;

const FLOW = [
  ["1", "Upload", "ผู้ใช้เลือกหรือถ่ายรูปใบหน้าบน Gotcha Web (บีบอัด JPEG ฝั่ง client ให้เร็วบนมือถือ)"],
  ["2", "Proxy", "Next.js /api/search-face ตรวจไฟล์ แปลงฟอร์แมต แล้วส่งต่อไป FastAPI"],
  ["3", "Detect", "InsightFace (RetinaFace/SCRFD) ตรวจจับใบหน้าและเลือกใบหน้าที่ชัดเจนที่สุด"],
  ["4", "Embed", "ArcFace สกัด embedding 512 มิติ + L2 normalise"],
  ["5", "Search", "Qdrant cosine search top-k ใน collection gotcha_faces"],
  ["6", "Score", "คำนวณ cosine → % similarity, de-dup ต่อรูป, บันทึก search_logs"],
  ["7", "Render", "Grid view กรองผลได้ พร้อม Lightbox เลื่อนดูทีละรูปบนมือถือ"],
];

export default function ArchitecturePage() {
  return (
    <>
      <AppTopbar active="architecture" />

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
        <section>
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/25 bg-blue-500/10 px-3 py-1 text-[11px] font-semibold text-sky-200">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
            System Overview
          </div>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-white sm:text-4xl">
            Gotcha <span className="text-sky-400">Architecture</span>
          </h1>
          <p className="mt-2 max-w-2xl text-xs leading-relaxed text-slate-400 sm:text-sm">
            Next.js (UI + BFF) · FastAPI (Face service) · InsightFace · Qdrant (vectors) · PostgreSQL (metadata & logs)
          </p>
        </section>

        <section className="mt-7 grid gap-5 lg:grid-cols-2">
          <div className="rounded-[22px] border border-white/[0.09] bg-[#0b101b] p-5 sm:p-6">
            <h2 className="text-base font-bold text-white sm:text-lg">Request flow</h2>
            <ol className="mt-4 space-y-3.5">
              {FLOW.map(([n, title, desc]) => (
                <li key={n} className="flex gap-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-600 text-xs font-bold text-white shadow shadow-blue-600/30">
                    {n}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">{title}</p>
                    <p className="text-xs leading-relaxed text-slate-400">{desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="min-w-0 rounded-[22px] border border-white/[0.09] bg-[#0b101b] p-5 sm:p-6">
            <h2 className="text-base font-bold text-white sm:text-lg">Ingestion pipeline</h2>
            <pre className="mt-3 overflow-x-auto rounded-xl border border-white/[0.06] bg-black/55 p-3.5 text-[11px] leading-relaxed text-slate-300">
{`fb_ingest.py --page-id <PAGE_ID>
  └─ GET /{page}/photos?type=uploaded
       &fields=id,link,name,created_time,images
  └─ download largest image
  └─ InsightFace: detect all faces
  └─ for each face: 512-d embedding
  └─ Qdrant upsert(id=hash(photo_id,face_i),
        vector, payload={image_url, post_url,
        caption, posted_at, bbox})`}
            </pre>

            <h3 className="mt-5 text-sm font-bold text-white">API contract</h3>
            <pre className="mt-2 overflow-x-auto rounded-xl border border-white/[0.06] bg-black/55 p-3.5 text-[11px] leading-relaxed text-slate-300">
{`POST /api/search-face  (multipart: file, top_k)
200 {
  ok: true, engine: "insightface",
  facesDetected: 1, durationMs: 412,
  matches: [{ photoId, imageUrl, postUrl,
              caption, postedAt, similarity: 87.3 }]
}`}
            </pre>
          </div>
        </section>

        <section className="mt-5 rounded-[22px] border border-white/[0.09] bg-[#0b101b] p-5 sm:p-6">
          <h2 className="text-base font-bold text-white sm:text-lg">Project structure</h2>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-white/[0.06] bg-black/55 p-3.5 text-[11px] leading-relaxed text-slate-300">
            {TREE}
          </pre>
        </section>

        <section className="mt-5 grid gap-3.5 text-sm sm:grid-cols-3">
          {[
            ["Privacy", "รูปที่อัปโหลดประมวลผลใน memory ไม่ถูกเก็บถาวร เก็บเฉพาะ log สถิติ"],
            ["Scale", "Qdrant HNSW index รองรับล้าน vectors และ FastAPI แยก scale จาก web"],
            ["Mobile Fast", "บีบอัดรูปฝั่งเบราว์เซอร์ก่อนอัปโหลด ลดเวลาส่งข้อมูลบนเครือข่ายมือถือ"],
          ].map(([t, d]) => (
            <div key={t} className="rounded-2xl border border-white/[0.08] bg-[#0b101b] p-4">
              <p className="font-bold text-sky-400">{t}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{d}</p>
            </div>
          ))}
        </section>
      </main>
    </>
  );
}
