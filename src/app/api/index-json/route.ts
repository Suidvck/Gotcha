import { NextRequest } from "next/server";
import { isLibraryRequestAuthorized } from "@/lib/library-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 50 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    if (!(await isLibraryRequestAuthorized(req))) {
      return json({ ok: false, error: "กรุณายืนยันรหัสผ่านก่อนเพิ่มข้อมูล" }, 401);
    }
    const form = await req.formData();
    const file = form.get("file");

    if (!(file instanceof File)) {
      return json({ ok: false, error: "กรุณาแนบไฟล์ JSON (field: file)" }, 400);
    }
    if (!file.name.endsWith(".json")) {
      return json({ ok: false, error: "กรุณาใช้ไฟล์ .json" }, 415);
    }
    if (file.size > MAX_BYTES) {
      return json({ ok: false, error: "ไฟล์ JSON ใหญ่เกิน 50MB" }, 413);
    }

    const faceApi = process.env.FACE_API_URL;
    if (!faceApi) {
      return json({ ok: false, error: "ยังไม่ได้ตั้งค่า FACE_API_URL" }, 501);
    }

    const upstream = new FormData();
    upstream.append("file", file, file.name);
    const res = await fetch(`${faceApi.replace(/\/$/, "")}/api/index-json`, {
      method: "POST",
      body: upstream,
      headers: process.env.FACE_API_KEY ? { "x-api-key": process.env.FACE_API_KEY } : {},
    });
    return json(await res.json(), res.status);
  } catch (err) {
    console.error("[index-json]", err);
    return json({ ok: false, error: "ไม่สามารถประมวลผลไฟล์ JSON ได้ กรุณาลองใหม่" }, 500);
  }
}

function json(body: unknown, status: number) {
  return Response.json(body, { status });
}