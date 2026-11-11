"use client";

import { FormEvent, useState } from "react";
import { PhotoLibrary } from "./PhotoLibrary";

export function LibraryGate({ initialUnlocked }: { initialUnlocked: boolean }) {
  const [unlocked, setUnlocked] = useState(initialUnlocked);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/library-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "รหัสผ่านไม่ถูกต้อง");
        return;
      }
      setPassword("");
      setUnlocked(true);
    } catch {
      setError("ไม่สามารถตรวจสอบรหัสผ่านได้ กรุณาลองใหม่");
    } finally {
      setLoading(false);
    }
  };

  const handleLock = async () => {
    try {
      await fetch("/api/library-auth", { method: "DELETE" });
    } finally {
      setUnlocked(false);
      setPassword("");
      setError(null);
    }
  };

  if (!unlocked) {
    return (
      <section className="mx-auto max-w-md rounded-[22px] border border-white/10 bg-[#0b101b] p-5 shadow-2xl shadow-black/60 sm:p-7">
        <div className="mb-5 flex items-center gap-3.5">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-blue-400/30 bg-blue-500/15 text-sky-300">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 fill-none stroke-current"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>
          <div>
            <h2 className="text-base font-bold text-white sm:text-lg">ยืนยันรหัสผ่าน</h2>
            <p className="text-xs text-slate-400">ใส่รหัสผ่านเพื่อเข้าถึงการเพิ่มข้อมูลลงคลัง</p>
          </div>
        </div>

        <form onSubmit={handleUnlock} className="space-y-4">
          <div>
            <label htmlFor="library-password" className="mb-1.5 block text-xs font-medium text-slate-300">
              รหัสผ่านหน้าคลัง
            </label>
            <div className="relative">
              <input
                id="library-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="กรอกรหัสผ่าน…"
                autoFocus
                autoComplete="current-password"
                className="min-h-[48px] w-full rounded-xl border border-white/15 bg-[#05070b] px-4 py-3 pr-16 text-base text-white placeholder-slate-500 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/25 sm:text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2 top-1/2 min-h-[36px] -translate-y-1/2 rounded-lg px-2.5 text-xs font-semibold text-slate-400 transition hover:bg-white/5 hover:text-white"
              >
                {showPassword ? "ซ่อน" : "แสดง"}
              </button>
            </div>
          </div>

          {error && (
            <p className="rounded-xl border border-blue-400/35 bg-blue-500/10 px-3.5 py-2.5 text-xs font-medium text-sky-200">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!password.trim() || loading}
            className="min-h-[48px] w-full rounded-xl bg-gradient-to-r from-blue-500 to-blue-600 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/25 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {loading ? "กำลังตรวจสอบ…" : "ปลดล็อกเพื่อเพิ่มข้อมูล"}
          </button>
        </form>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b101b]/90 px-4 py-2.5 text-xs text-slate-300">
        <span className="inline-flex items-center gap-2 font-medium">
          <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
          ปลดล็อกสิทธิ์การเพิ่มข้อมูลแล้ว
        </span>
        <button
          type="button"
          onClick={handleLock}
          className="min-h-[34px] rounded-xl border border-white/10 bg-white/5 px-3 font-semibold text-slate-200 transition hover:border-blue-400/40 hover:bg-white/10"
        >
          ล็อกหน้านี้
        </button>
      </div>
      <PhotoLibrary />
    </div>
  );
}
