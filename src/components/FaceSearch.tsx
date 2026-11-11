"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FaceMatch, SearchFaceResponse } from "@/lib/types";
import { ResultsGrid } from "./ResultsGrid";
import { toJpegOrNull } from "@/lib/image";

const TOP_K = Number(process.env.NEXT_PUBLIC_TOP_K ?? "1000");

export function FaceSearch() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SearchFaceResponse | null>(null);
  const [sensitivity, setSensitivity] = useState(0.28);
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = async (f: File | undefined | null) => {
    if (!f) return;
    // Never gate the upload on the browser being able to decode the photo
    // (HEIC/RAW on phones often can't). Best effort: render + compress to a
    // smaller JPEG for the preview; otherwise submit the original bytes and
    // let the server normalise them.
    const ready = await toJpegOrNull(f);
    setError(null);
    setResult(null);
    setFile(ready ?? f);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(ready ?? f));
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    pick(e.dataTransfer.files?.[0]);
  };

  // ── search (always via /api/search-face -> FastAPI backend) ───────────────
  const search = useCallback(async () => {
    if (!file) return;
    setLoading(true);
    setError(null);
    const started = Date.now();
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("top_k", String(TOP_K));
      fd.append("min_similarity", String(sensitivity));
      const res = await fetch("/api/search-face", { method: "POST", body: fd });
      const data = (await res.json()) as SearchFaceResponse | { ok: false; error: string };
      if (!data.ok) throw new Error(data.error);
      setResult({ ...data, durationMs: Date.now() - started, engine: data.engine ?? "server" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
    } finally {
      setLoading(false);
    }
  }, [file, sensitivity]);

  // Re-run search automatically when the cosine slider is moved,
  // so results update live (debounced) instead of "nothing changing".
  useEffect(() => {
    if (!file || !result || loading) return;
    const t = window.setTimeout(() => void search(), 500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sensitivity]);

  const reset = () => {
    setFile(null);
    setResult(null);
    setError(null);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <div className="space-y-10">
      {/* Upload zone */}
      <section className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`relative flex min-h-[320px] w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed p-6 text-center transition ${
            dragging
              ? "border-gotcha-ice bg-gotcha-ice/10"
              : "border-white/15 bg-gotcha-panel/70 hover:border-gotcha-blue/60"
          }`}
        >
          {/* Native file input laid on top of the whole zone: tapping it opens
              the OS file picker directly — reliable on iOS/Android too. */}
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
            className={`absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 ${
              loading ? "pointer-events-none" : ""
            }`}
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          {preview ? (
            <div className="relative inline-block max-w-full">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={preview}
                alt="preview"
                className="mx-auto block max-h-[360px] w-auto rounded-2xl object-contain shadow-2xl"
              />
              <span className="absolute inset-x-0 bottom-0 rounded-b-2xl bg-black/60 px-3 py-2 text-xs text-stone-200">
                แตะเพื่อเปลี่ยนรูป
              </span>
              {loading && (
                <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
                  <div className="animate-scan absolute inset-x-0 top-0 h-1/4 bg-gradient-to-b from-transparent via-gotcha-ice/60 to-transparent" />
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-gotcha-blue/20 text-3xl">
                📷
              </div>
              <p className="text-lg font-semibold">ลากหรือแตะเพื่อเลือกใบหน้าของคุณ</p>
              <p className="mt-1 text-sm text-stone-400">รองรับทุกไฟล์ภาพ (JPG / PNG / WEBP / HEIC / GIF / BMP) · สูงสุด 8MB</p>
            </>
          )}
        </label>

        <div className="flex flex-col justify-between rounded-3xl bg-gotcha-panel/70 p-6 ring-1 ring-white/10">
          <div>
            <h2 className="text-xl font-semibold">ประมวลผล</h2>
            <div className="mt-4">
              <div className="flex items-center justify-between text-sm text-stone-300">
                <span>{loading ? "กำลังตรวจจับใบหน้าและค้นหา…" : file ? "พร้อมค้นหา" : "รออัปโหลดรูปใบหน้า"}</span>
                <span className="font-mono text-xs text-stone-500">{loading ? "…" : file ? "100%" : "0%"}</span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    loading ? "w-2/3 animate-pulse bg-gotcha-ice" : file ? "w-full bg-emerald-400" : "w-0"
                  }`}
                />
              </div>
            </div>
            {error && (
              <p className="mt-4 rounded-xl bg-gotcha-blue/15 px-4 py-3 text-sm text-sky-100 ring-1 ring-gotcha-blue/40">
                {error}
              </p>
            )}
          </div>
          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="text-stone-400">ความไวในการค้นหา</span>
              <span className="font-mono text-gotcha-ice">
                {sensitivity.toFixed(3)} <span className="text-stone-500">(cosine)</span>
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={0.45}
              step={0.005}
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              disabled={loading}
              className="gotcha-range mt-2 w-full"
              title="ค่าความไว — ยิ่งต่ำยิ่งได้ผลลัพธ์มาก (จับคนหน้าเหมือนได้เพิ่ม)"
            />
            <div className="mt-1 flex justify-between text-[10px] text-stone-600">
              <span>ไวขึ้น (ผลมากขึ้น)</span>
              <span>เข้มขึ้น (แม่นขึ้น)</span>
            </div>
          </div>
          <div className="mt-4 flex gap-3">
            <button
              onClick={search}
              disabled={!file || loading}
              className="flex-1 rounded-2xl bg-gotcha-blue px-5 py-3 font-semibold text-white shadow-lg shadow-gotcha-blue/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {loading ? (
                <span className="inline-flex items-center gap-2">
                  <Spinner /> กำลังค้นหา…
                </span>
              ) : (
                "🔍 ค้นหาใบหน้า"
              )}
            </button>
            {file && (
              <button
                onClick={reset}
                disabled={loading}
                className="rounded-2xl px-4 py-3 text-sm text-stone-300 ring-1 ring-white/15 transition hover:bg-white/5"
              >
                ล้าง
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Loading skeleton */}
      {loading && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="aspect-[4/5] animate-pulse rounded-2xl bg-white/5" />
          ))}
        </div>
      )}

      {/* Results */}
      {result && <ResultsGrid result={result} />}
    </div>
  );
}

export function Spinner() {
  return <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />;
}

export type { FaceMatch };