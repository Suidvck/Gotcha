/**
 * POST /api/ingest/demo
 * Demo-mode equivalent of `backend/ingest/fb_ingest.py`:
 *   fetch page photos -> download -> extract embedding -> upsert into index.
 */
import { db } from "@/db";
import { faceEmbeddings, fbPhotos } from "@/db/schema";
import { DEMO_DIMS, DEMO_MODEL, embedImageDemo } from "@/lib/demo-engine";
import { DEMO_PAGE_ID, DEMO_PHOTOS } from "@/lib/demo-photos";
import { and, eq } from "drizzle-orm";
import { isLibraryRequestAuthorized } from "@/lib/library-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  if (!(await isLibraryRequestAuthorized(req))) {
    return Response.json({ ok: false, error: "กรุณายืนยันรหัสผ่านก่อนเพิ่มข้อมูล" }, { status: 401 });
  }
  if (!db) {
    return Response.json(
      { ok: false, error: "Demo ingestion ต้องตั้งค่า DATABASE_URL (PostgreSQL)" },
      { status: 501 },
    );
  }
  const results: { fbPhotoId: string; status: "indexed" | "skipped" | "failed"; error?: string }[] = [];

  for (const p of DEMO_PHOTOS) {
    try {
      // upsert photo metadata
      const [photo] = await db
        .insert(fbPhotos)
        .values({
          fbPhotoId: p.fbPhotoId,
          fbPostId: p.fbPhotoId,
          pageId: DEMO_PAGE_ID,
          imageUrl: p.imageUrl,
          postUrl: p.postUrl,
          caption: p.caption,
          postedAt: new Date(p.postedAt),
        })
        .onConflictDoUpdate({
          target: fbPhotos.fbPhotoId,
          set: { imageUrl: p.imageUrl, postUrl: p.postUrl, caption: p.caption },
        })
        .returning({ id: fbPhotos.id });

      // already indexed?
      const existing = await db
        .select({ id: faceEmbeddings.id })
        .from(faceEmbeddings)
        .where(and(eq(faceEmbeddings.photoId, photo.id), eq(faceEmbeddings.model, DEMO_MODEL)))
        .limit(1);
      if (existing.length) {
        results.push({ fbPhotoId: p.fbPhotoId, status: "skipped" });
        continue;
      }

      const res = await fetch(p.imageUrl, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const embedding = await embedImageDemo(buf);

      await db.insert(faceEmbeddings).values({
        photoId: photo.id,
        faceIndex: 0,
        bbox: null,
        model: DEMO_MODEL,
        dims: DEMO_DIMS,
        embedding,
      });
      results.push({ fbPhotoId: p.fbPhotoId, status: "indexed" });
    } catch (err) {
      results.push({
        fbPhotoId: p.fbPhotoId,
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const indexed = results.filter((r) => r.status === "indexed").length;
  const skipped = results.filter((r) => r.status === "skipped").length;
  const failed = results.filter((r) => r.status === "failed").length;
  return Response.json({ ok: true, indexed, skipped, failed, results });
}
