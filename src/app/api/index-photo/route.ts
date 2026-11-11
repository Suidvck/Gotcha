import { NextRequest } from "next/server";
import { isLibraryRequestAuthorized } from "@/lib/library-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 8 * 1024 * 1024;
const PASS_THROUGH = ["image/jpeg", "image/png", "image/webp"];

export async function POST(req: NextRequest) {
  try {
    if (!(await isLibraryRequestAuthorized(req))) {
      return json({ ok: false, error: "กรุณายืนยันรหัสผ่านก่อนเพิ่มข้อมูล" }, 401);
    }
    const form = await req.formData();
    const file = form.get("file");

    if (!(file instanceof File)) {
      return json({ ok: false, error: "กรุณาแนบไฟล์รูปภาพ (field: file)" }, 400);
    }
    if (file.size > MAX_BYTES) {
      return json({ ok: false, error: "ไฟล์ใหญ่เกิน 8MB" }, 413);
    }

    const faceApi = process.env.FACE_API_URL;
    if (!faceApi) {
      return json({ ok: false, error: "ยังไม่ได้ตั้งค่า FACE_API_URL" }, 501);
    }

    // Accept any file type: normalise decodable images to JPEG (pass through
    // original bytes when sharp can't decode it, e.g. BMP).
    const image = await toJpeg(file);

    const upstream = new FormData();
    upstream.append("file", image.image, image.image.name);

    // Uploaded photos have no external URL — embed a small thumbnail as a
    // data URL so the photo actually shows up in search results.
    const existing = form.get("image_url");
    if (existing && typeof existing === "string") {
      upstream.append("image_url", existing);
    } else {
      const thumb = await thumbnailDataUrl(image.buffer);
      if (thumb) upstream.append("image_url", thumb);
    }

    const res = await fetch(`${faceApi.replace(/\/$/, "")}/api/index-photo`, {
      method: "POST",
      body: upstream,
      headers: process.env.FACE_API_KEY ? { "x-api-key": process.env.FACE_API_KEY } : {},
    });
    return json(await res.json(), res.status);
  } catch (err) {
    console.error("[index-photo]", err);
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

async function thumbnailDataUrl(buffer: Buffer): Promise<string | null> {
  try {
    const sharp = (await import("sharp")).default;
    const data = await sharp(buffer)
      .rotate()
      .resize({ width: 256, height: 256, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 70 })
      .toBuffer();
    return `data:image/jpeg;base64,${data.toString("base64")}`;
  } catch {
    return null;
  }
}

function json(body: unknown, status: number) {
  return Response.json(body, { status });
}