import { NextRequest } from "next/server";
import { db } from "@/db";
import { searchLogs } from "@/db/schema";
import { embedImageDemo, searchDemo } from "@/lib/demo-engine";
import type { SearchFaceResponse, SearchFaceError } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 8 * 1024 * 1024;
const PASS_THROUGH = ["image/jpeg", "image/png", "image/webp"];

export async function POST(req: NextRequest) {
  const started = Date.now();
  try {
    const form = await req.formData();
    const file = form.get("file");
    const topK = Math.max(1, Number(form.get("top_k") ?? 1000) || 1000);
      const minSim = form.get("min_similarity");
      const minSimVal = minSim && Number(minSim) > 0 ? Number(minSim) : null;

    if (!(file instanceof File)) {
      return json({ ok: false, error: "กรุณาแนบไฟล์รูปภาพ (field: file)" }, 400);
    }
    if (file.size > MAX_BYTES) {
      return json({ ok: false, error: "ไฟล์ใหญ่เกิน 8MB" }, 413);
    }

    // Accept any file type: normalise decodable images to JPEG so the
    // InsightFace backend always receives image/jpeg (or pass through the
    // original bytes when sharp can't decode it, e.g. BMP).
    const image = await toJpeg(file);

    // ── 1) Production path: proxy to FastAPI + InsightFace + Qdrant ─────────
    const faceApi = process.env.FACE_API_URL;
    if (faceApi) {
      const upstream = new FormData();
      upstream.append("file", image.image, image.image.name);
      upstream.append("top_k", String(topK));
      if (minSimVal != null) upstream.append("min_similarity", String(minSimVal));
      let res: Response;
      try {
        res = await fetch(`${faceApi.replace(/\/$/, "")}/api/search-face`, {
          method: "POST",
          body: upstream,
          headers: process.env.FACE_API_KEY ? { "x-api-key": process.env.FACE_API_KEY } : {},
          signal: AbortSignal.timeout(55000),
        });
      } catch (err) {
        console.error("[search-face] backend unreachable", err);
        return json({ ok: false, offline: true, error: "ตอนนี้ปิดระบบ อยากใช้ทักมาบอก" }, 502);
      }
      const data = (await res.json().catch(() => null)) as SearchFaceResponse | SearchFaceError | null;
      if (!data || (data.ok === false && !("error" in data))) {
        return json({ ok: false, offline: true, error: "ตอนนี้ปิดระบบ อยากใช้ทักมาบอก" }, 502);
      }
      if (res.ok && data.ok) {
        await log("insightface", data.facesDetected, data.matches, Date.now() - started);
      }
      return json(data, res.status);
    }

    // ── 2) Demo path: requires PostgreSQL ─────────────────────────────────
    if (!db) {
      return json(
        { ok: false, error: "Demo mode ต้องตั้งค่า FACE_API_URL เพื่อใช้ FastAPI backend" },
        501,
      );
    }
    const query = await embedImageDemo(image.buffer);
    const matches = await searchDemo(query, topK, minSimVal ?? undefined);
    const durationMs = Date.now() - started;
    await log("demo", 1, matches, durationMs);

    const body: SearchFaceResponse = {
      ok: true,
      engine: "demo",
      facesDetected: 1,
      durationMs,
      matches,
    };
    return json(body, 200);
  } catch (err) {
    console.error("[search-face]", err);
    return json({ ok: false, error: "ประมวลผลรูปภาพไม่สำเร็จ กรุณาลองใหม่" }, 500);
  }
}

async function toJpeg(file: File): Promise<{ image: File; buffer: Buffer }> {
  const buffer = Buffer.from(await file.arrayBuffer());
  if (PASS_THROUGH.includes(file.type)) {
    return { image: file, buffer };
  }
  try {
    const sharp = (await import("sharp")).default;
    const base = file.name.replace(/\.[^.]+$/, "") || "photo";
    const jpeg = await sharp(buffer).rotate().jpeg({ quality: 90 }).toBuffer();
    return { image: new File([jpeg], `${base}.jpg`, { type: "image/jpeg" }), buffer: jpeg };
  } catch {
    // sharp unavailable (e.g. native lib missing on Vercel) or can't decode the
    // format — hand the original bytes to the FastAPI backend, whose OpenCV
    // decoder understands more formats.
    return { image: file, buffer };
  }
}

async function log(
  engine: string,
  facesDetected: number,
  matches: { similarity: number }[],
  durationMs: number,
) {
  if (!db) return;
  try {
    await db.insert(searchLogs).values({
      engine,
      facesDetected,
      topScore: matches[0]?.similarity ?? null,
      resultCount: matches.length,
      durationMs,
    });
  } catch (e) {
    console.warn("search log failed", e);
  }
}

function json(body: unknown, status: number) {
  return Response.json(body, { status });
}
