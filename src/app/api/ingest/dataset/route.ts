/**
 * POST /api/ingest/dataset
 * Triggers real face indexing (InsightFace + ArcFace -> Qdrant) on the
 * FastAPI backend. When FACE_API_URL is set, proxies to `/api/ingest/dataset`.
 * Otherwise returns instructions (real recognition requires the backend).
 *
 * Query params:
 *   offset  – start index (default 0)
 *   limit   – max photos to process (default 50, max 200)
 */
import { isLibraryRequestAuthorized } from "@/lib/library-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  if (!(await isLibraryRequestAuthorized(req))) {
    return Response.json({ ok: false, error: "กรุณายืนยันรหัสผ่านก่อนเพิ่มข้อมูล" }, { status: 401 });
  }
  // ── Production path: real face recognition via FastAPI + Qdrant ─────────
  const faceApi = process.env.FACE_API_URL;
  if (faceApi) {
    const url = new URL(req.url);
    const offset = url.searchParams.get("offset") ?? "0";
    const limit = url.searchParams.get("limit") ?? "";
    const res = await fetch(
      `${faceApi.replace(/\/$/, "")}/api/ingest/dataset?offset=${offset}&limit=${limit}`,
      {
        method: "POST",
        headers: process.env.FACE_API_KEY ? { "x-api-key": process.env.FACE_API_KEY } : {},
        body: JSON.stringify({}),
      },
    );
    const data = await res.json();
    return Response.json(data, { status: res.status });
  }

  // ── Demo path: fallback lightweight embedding into PostgreSQL ───────────
  return Response.json({ ok: false, error: "Demo mode ไม่รองรับการค้นหาคนจริง กรุณารัน FastAPI backend (docker compose up)" }, { status: 501 });
}

export async function GET(req: Request) {
  if (!(await isLibraryRequestAuthorized(req))) {
    return Response.json({ ok: false, error: "กรุณายืนยันรหัสผ่านก่อนเพิ่มข้อมูล" }, { status: 401 });
  }
  // check ingestion status on the FastAPI backend
  const faceApi = process.env.FACE_API_URL;
  if (!faceApi) {
    return Response.json({ ok: false, available: false }, { status: 501 });
  }
  const res = await fetch(`${faceApi.replace(/\/$/, "")}/api/ingest/status`, {
    headers: process.env.FACE_API_KEY ? { "x-api-key": process.env.FACE_API_KEY } : {},
  });
  const data = await res.json();
  return Response.json({ ok: true, available: true, ...data });
}
