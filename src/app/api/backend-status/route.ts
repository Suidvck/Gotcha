export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const faceApi = process.env.FACE_API_URL;
  if (!faceApi) {
    return Response.json({ ok: false, offline: true }, { status: 503 });
  }
  try {
    const res = await fetch(`${faceApi.replace(/\/$/, "")}/health`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return Response.json({ ok: false, offline: true }, { status: 502 });
    }
    const data = await res.json();
    return Response.json({ ok: true, ...data });
  } catch {
    return Response.json({ ok: false, offline: true }, { status: 502 });
  }
}