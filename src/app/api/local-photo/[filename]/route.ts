import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SAFE_NAME = /^[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp|gif|bmp|tif|tiff)$/i;

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ filename: string }> },
) {
  const { filename } = await context.params;
  if (!SAFE_NAME.test(filename)) {
    return new Response("Not found", { status: 404 });
  }
  const faceApi = process.env.FACE_API_URL;
  if (!faceApi) {
    return new Response("Backend not configured", { status: 503 });
  }
  try {
    const res = await fetch(
      `${faceApi.replace(/\/$/, "")}/api/local-photo/${encodeURIComponent(filename)}`,
      { signal: AbortSignal.timeout(15000) },
    );
    if (!res.ok) {
      return new Response("Not found", { status: res.status });
    }
    return new Response(res.body, {
      status: 200,
      headers: {
        "Content-Type": res.headers.get("Content-Type") ?? "image/jpeg",
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch {
    return new Response("Upstream unreachable", { status: 502 });
  }
}
