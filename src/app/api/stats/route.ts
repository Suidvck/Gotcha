import { db } from "@/db";
import { faceEmbeddings, fbPhotos, searchLogs } from "@/db/schema";
import { count } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  const engine = process.env.FACE_API_URL ? "insightface" : "demo";

  // If no PostgreSQL, proxy to FastAPI /health for vector count
  if (!db) {
    try {
      const faceApi = process.env.FACE_API_URL;
      if (faceApi) {
        const res = await fetch(`${faceApi.replace(/\/$/, "")}/health`);
        const data = await res.json();
        return Response.json({
          ok: true,
          engine: "insightface",
          photos: 0,
          faces: data.vectors ?? 0,
          searches: 0,
        });
      }
    } catch {
      // fall through
    }
    return Response.json({ ok: true, engine, photos: 0, faces: 0, searches: 0 });
  }

  const [[photos], [faces], [searches]] = await Promise.all([
    db.select({ n: count() }).from(fbPhotos),
    db.select({ n: count() }).from(faceEmbeddings),
    db.select({ n: count() }).from(searchLogs),
  ]);
  return Response.json({
    ok: true,
    engine,
    photos: photos.n,
    faces: faces.n,
    searches: searches.n,
  });
}
