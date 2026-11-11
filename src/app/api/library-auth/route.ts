import { NextRequest, NextResponse } from "next/server";
import {
  createLibraryToken,
  isLibraryCookieAuthorized,
  LIBRARY_COOKIE_NAME,
  LIBRARY_COOKIE_OPTIONS,
  verifyLibraryPassword,
} from "@/lib/library-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const authenticated = await isLibraryCookieAuthorized();
  return NextResponse.json({ ok: true, authenticated });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { password?: unknown };
    const password = typeof body?.password === "string" ? body.password : "";

    if (!verifyLibraryPassword(password)) {
      return NextResponse.json({ ok: false, error: "รหัสผ่านไม่ถูกต้อง" }, { status: 401 });
    }

    const res = NextResponse.json({ ok: true, authenticated: true });
    res.cookies.set(LIBRARY_COOKIE_NAME, createLibraryToken(), LIBRARY_COOKIE_OPTIONS);
    return res;
  } catch {
    return NextResponse.json({ ok: false, error: "คำขอไม่ถูกต้อง" }, { status: 400 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true, authenticated: false });
  res.cookies.set(LIBRARY_COOKIE_NAME, "", {
    ...LIBRARY_COOKIE_OPTIONS,
    maxAge: 0,
  });
  return res;
}
