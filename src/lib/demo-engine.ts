/**
 * Demo face engine (no Python required).
 *
 * In production, `/api/search-face` proxies to the FastAPI + InsightFace
 * service (see /backend). When FACE_API_URL is not set, we fall back to this
 * lightweight engine so the full Gotcha workflow can be exercised end-to-end:
 *
 *   image -> center crop (naive "face region") -> 16x16 grayscale + colour
 *   histogram -> L2-normalised 320-d vector -> cosine search in PostgreSQL.
 *
 * It is NOT a real face recogniser – it's a stand-in so the UI, API contract,
 * DB schema and scoring pipeline behave identically to the real thing.
 */
import { db } from "@/db";
import { faceEmbeddings, fbPhotos } from "@/db/schema";
import { eq } from "drizzle-orm";
import type { FaceMatch } from "./types";

export const DEMO_MODEL = "demo-v1";
export const DEMO_DIMS = 16 * 16 + 64; // 320

export async function embedImageDemo(buffer: Buffer): Promise<number[]> {
  const sharp = (await import("sharp")).default;
  const img = sharp(buffer).rotate();
  const meta = await img.metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;

  // Naive "face detection": take the central 70% square of the image.
  const side = Math.floor(Math.min(w, h) * 0.7) || Math.min(w, h);
  const left = Math.max(0, Math.floor((w - side) / 2));
  const top = Math.max(0, Math.floor((h - side) / 2));

  const cropped = side > 0 ? img.extract({ left, top, width: side, height: side }) : img;

  const gray = await cropped
    .clone()
    .resize(16, 16, { fit: "fill" })
    .grayscale()
    .raw()
    .toBuffer();

  const color = await cropped
    .clone()
    .resize(32, 32, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer();

  const vec: number[] = [];

  // 256 luminance values, mean-centred
  const lum = Array.from(gray).map((v) => v / 255);
  const mean = lum.reduce((a, b) => a + b, 0) / lum.length;
  for (const v of lum) vec.push(v - mean);

  // 64-bin colour histogram (4x4x4 RGB)
  const hist = new Array<number>(64).fill(0);
  for (let i = 0; i < color.length; i += 3) {
    const r = color[i] >> 6;
    const g = color[i + 1] >> 6;
    const b = color[i + 2] >> 6;
    hist[(r << 4) | (g << 2) | b] += 1;
  }
  const total = color.length / 3;
  for (const c of hist) vec.push((c / total) * 4); // weight histogram a bit

  return l2norm(vec);
}

export function l2norm(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1;
  return v.map((x) => x / n);
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) dot += a[i] * b[i];
  return dot; // vectors are already L2-normalised
}

/** Map cosine [-1,1] to a friendlier 0-100 % similarity. */
export function toPercent(cos: number): number {
  const pct = ((cos + 1) / 2) * 100;
  return Math.round(Math.max(0, Math.min(100, pct)) * 10) / 10;
}

export async function searchDemo(
  query: number[],
  topK = 12,
  minSimilarity?: number,
): Promise<FaceMatch[]> {
  if (!db) return [];
  const rows = await db
    .select({
      embedding: faceEmbeddings.embedding,
      bbox: faceEmbeddings.bbox,
      photoId: fbPhotos.fbPhotoId,
      imageUrl: fbPhotos.imageUrl,
      postUrl: fbPhotos.postUrl,
      caption: fbPhotos.caption,
      postedAt: fbPhotos.postedAt,
    })
    .from(faceEmbeddings)
    .innerJoin(fbPhotos, eq(faceEmbeddings.photoId, fbPhotos.id))
    .where(eq(faceEmbeddings.model, DEMO_MODEL));

  const scored = [] as FaceMatch[];
  for (const r of rows) {
    const raw = cosine(query, r.embedding);
    if (minSimilarity != null && raw < minSimilarity) continue;
    scored.push({
      photoId: r.photoId,
      imageUrl: r.imageUrl,
      postUrl: r.postUrl,
      caption: r.caption,
      postedAt: r.postedAt ? r.postedAt.toISOString() : null,
      bbox: r.bbox ?? null,
      similarity: toPercent(raw),
      rawScore: Math.round(raw * 10000) / 10000,
      isMatch: minSimilarity != null ? raw >= minSimilarity : null,
    });
  }

  // de-duplicate by photo (keep best face per photo)
  const best = new Map<string, FaceMatch>();
  for (const m of scored) {
    const prev = best.get(m.photoId);
    if (!prev || prev.similarity < m.similarity) best.set(m.photoId, m);
  }
  return Array.from(best.values())
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);
}
