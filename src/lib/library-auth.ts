import crypto from "node:crypto";
import { cookies } from "next/headers";

export const LIBRARY_COOKIE_NAME = "gotcha_lib_auth";
const COOKIE_TTL_SECONDS = 60 * 60 * 24;

function expectedPassword(): string {
  return process.env.LIBRARY_ACCESS_PASSWORD || "tunk2026";
}

function signingSecret(): string {
  return process.env.LIBRARY_AUTH_SECRET || `gotcha-lib-secret:${expectedPassword()}`;
}

export function safeEqualText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyLibraryPassword(candidate: string): boolean {
  if (!candidate) return false;
  return safeEqualText(candidate, expectedPassword());
}

export function createLibraryToken(nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + COOKIE_TTL_SECONDS;
  const payload = String(exp);
  const sig = crypto.createHmac("sha256", signingSecret()).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

export function verifyLibraryToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const exp = Number(payload);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expectedSig = crypto.createHmac("sha256", signingSecret()).update(payload).digest("hex");
  return safeEqualText(sig, expectedSig);
}

export async function isLibraryCookieAuthorized(): Promise<boolean> {
  const jar = await cookies();
  return verifyLibraryToken(jar.get(LIBRARY_COOKIE_NAME)?.value);
}

export async function isLibraryRequestAuthorized(req: Request): Promise<boolean> {
  const headerPw = req.headers.get("x-library-password");
  if (headerPw && verifyLibraryPassword(headerPw)) return true;
  return isLibraryCookieAuthorized();
}

export const LIBRARY_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: COOKIE_TTL_SECONDS,
};
