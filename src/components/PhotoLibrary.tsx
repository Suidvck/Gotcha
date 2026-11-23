"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Spinner } from "./FaceSearch";
import { toJpegOrNull } from "@/lib/image";

type Mode = "images" | "json";
type RowResult = { name: string; ok: boolean; detail: string };
type QueuedPhoto = { id: string; file: File; previewUrl: string };

type IngestStatus = {
  running?: boolean;
  last_result?: { ok: boolean; stdout?: string; stderr?: string } | null;
};

export function PhotoLibrary() {
  const [mode, setMode] = useState<Mode>("images");
  const [photos, setPhotos] = useState<QueuedPhoto[]>([]);
  const [jsonFile, setJsonFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<RowResult[]>([]);
  const [ingestStatus, setIngestStatus] = useState<IngestStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<QueuedPhoto[]>([]);

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    return () => {
      photosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
  }, []);

  const clearPhotos = useCallback(() => {
    setPhotos((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });
  }, []);

  const pickFiles = useCallback(
    async (list: FileList | null) => {
      if (!list) return;
      setResults([]);
      setError(null);
      setIngestStatus(null);
      setProgress(null);
      const chosen = Array.from(list);
      if (mode === "json") {
        const j = chosen.find((f) => f.name.toLowerCase().endsWith(".json"));
        setJsonFile(j ?? null);
        if (!j) setError("กรุณาเลือกไฟล์ .json");
        return;
      }
      const next: QueuedPhoto[] = [];
      for (const f of chosen) {
        const ready = await toJpegOrNull(f);
        const finalFile = ready ?? (f.type.startsWith("image/") ? f : null);
        if (finalFile) {
          next.push({
            id: `${finalFile.name}-${finalFile.size}-${Math.random().toString(36).slice(2)}`,
            file: finalFile,
            previewUrl: URL.createObjectURL(finalFile),
          });
        }
      }
      if (next.length === 0) setError("ไม่พบไฟล์ภาพที่รองรับ (JPG / PNG / WEBP / HEIC)");
      setPhotos((prev) => [...prev, ...next]);
    },
    [mode],
  );

  const [polling, setPolling] = useState(false);

  useEffect(() => {
    if (!polling) return;
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      try {
        const r = await fetch("/api/ingest/dataset", { cache: "no-store" });
        const s = (await r.json()) as IngestStatus;
        if (cancelled) return;
        setIngestStatus(s);
        if (s.running || !s.last_result) {
          timer = window.setTimeout(tick, 4000);
        } else {
          setPolling(false);
        }
      } catch {
        if (!cancelled) timer = window.setTimeout(tick, 4000);
      }
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [polling]);

  const run = async () => {
    if (running) return;
    setRunning(true);
    setError(null);
    setResults([]);
    setIngestStatus(null);
    const acc: RowResult[] = [];

    try {
      if (mode === "json") {
        if (!jsonFile) throw new Error("กรุณาเลือกไฟล์ .json ก่อน");
        const fd = new FormData();
        fd.append("file", jsonFile);
        const res = await fetch("/api/index-json", { method: "POST", body: fd });
        const d = (await res.json()) as { ok: boolean; message?: string; error?: string };
        if (!d.ok) throw new Error(d.error ?? "Index JSON ไม่สำเร็จ");
        acc.push({ name: jsonFile.name, ok: true, detail: d.message ?? "started" });
        setPolling(true);
      } else {
        if (!photos.length) throw new Error("กรุณาเลือกรูปภาพก่อน");
        setProgress({ done: 0, total: photos.length });
        for (let i = 0; i < photos.length; i++) {
          const item = photos[i];
          try {
            const fd = new FormData();
            fd.append("file", item.file);
            const res = await fetch("/api/index-photo", { method: "POST", body: fd });
            const d = (await res.json()) as { ok?: boolean; facesIndexed?: number; error?: string };
            if (d.ok) acc.push({ name: item.file.name, ok: true, detail: `${d.facesIndexed} ใบหน้า` });
            else acc.push({ name: item.file.name, ok: false, detail: d.error ?? "ล้มเหลว" });
          } catch {
            acc.push({ name: item.file.name, ok: false, detail: "ล้มเหลว" });
          }
          setResults([...acc]);
          setProgress({ done: i + 1, total: photos.length });
        }
        clearPhotos();
        if (inputRef.current) inputRef.current.value = "";
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
    } finally {
      setResults([...acc]);
      setRunning(false);
    }
  };

  const remove = (idx: number) =>
    setPhotos((prev) => {
      const next = [...prev];
      const [removed] = next.splice(idx, 1);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return next;
    });

  const done = results.filter((r) => r.ok).length;
  const queuedCount = mode === "json" ? (jsonFile ? 1 : 0) : photos.length;
  const isRunning = running || Boolean(mode === "json" && ingestStatus?.running);
  const summary = ingestSummary(ingestStatus);

  return (
    <section className="rounded-[22px] border border-white/[0.09] bg-[#0b101b] p-4 shadow-2xl shadow-black/50 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-white sm:text-xl">เพิ่มข้อมูลเข้าคลัง</h2>
          <p className="mt-1 text-xs text-slate-400 sm:text-sm">
            อัปโหลดรูปภาพหลายใบพร้อมกัน หรือนำเข้าไฟล์ JSON จาก Facebook scraper
          </p>
        </div>

        <button
          type="button"
          onClick={run}
          disabled={!queuedCount || isRunning}
          className="inline-flex min-h-[48px] w-full shrink-0 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-500 to-blue-600 px-5 text-sm font-bold text-white shadow-lg shadow-blue-600/25 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
        >
          {isRunning ? (
            <>
              <Spinner />
              {progress ? `กำลังอัปโหลด ${progress.done}/${progress.total}…` : "กำลังทำงาน…"}
            </>
          ) : (
            `เริ่มเพิ่มเข้าคลัง (${queuedCount})`
          )}
        </button>
      </div>

      {/* Mode segmented control */}
      <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-2xl border border-white/[0.08] bg-[#05070b]/80 p-1 sm:inline-grid sm:w-auto">
        {(["images", "json"] as Mode[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setMode(m);
              clearPhotos();
              setJsonFile(null);
              setResults([]);
              setError(null);
              setProgress(null);
              setIngestStatus(null);
            }}
            className={`min-h-[40px] rounded-xl px-4 text-xs font-semibold transition sm:text-sm ${
              mode === m
                ? "bg-blue-600 text-white shadow"
                : "text-slate-400 hover:bg-white/5 hover:text-white"
            }`}
          >
            {m === "images" ? "รูปภาพ (หลายใบ)" : "ไฟล์ JSON (dataset)"}
          </button>
        ))}
      </div>

      {mode === "json" && (
        <div className="mt-3 overflow-x-auto rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-xs text-slate-400">
          รูปแบบ JSON:{" "}
          <code className="text-sky-200">
            {'[{ "id": "...", "image": "https://...", "url": "...", "ocrText": "..." }]'}
          </code>
        </div>
      )}

      {/* Upload Dropzone */}
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          pickFiles(e.dataTransfer.files);
        }}
        className={`relative mt-4 block cursor-pointer rounded-2xl border-2 border-dashed p-5 text-center transition sm:p-6 ${
          dragging
            ? "border-sky-400 bg-sky-400/10"
            : "border-white/15 bg-[#05070b]/55 hover:border-blue-500/60"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={
            mode === "json"
              ? ".json,application/json"
              : "image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
          }
          multiple={mode === "images"}
          className={`absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 ${
            mode === "json"
              ? jsonFile
                ? "pointer-events-none"
                : ""
              : photos.length
                ? "pointer-events-none"
                : ""
          }`}
          onChange={(e) => {
            pickFiles(e.target.files);
            e.target.value = "";
          }}
        />

        {mode === "json" && jsonFile ? (
          <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
            <p className="truncate text-sm font-semibold text-white">
              {jsonFile.name}{" "}
              <span className="font-normal text-slate-400">
                ({Math.round(jsonFile.size / 1024)} KB)
              </span>
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setJsonFile(null);
              }}
              className="relative z-20 min-h-[36px] rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
            >
              เปลี่ยนไฟล์
            </button>
          </div>
        ) : mode === "images" && photos.length ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-6">
              {photos.map((item, i) => (
                <div key={item.id} className="relative aspect-square">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.previewUrl}
                    alt={item.file.name}
                    className="h-full w-full rounded-xl object-cover ring-1 ring-white/15"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      remove(i);
                    }}
                    className="absolute -right-1.5 -top-1.5 z-20 grid h-7 w-7 place-items-center rounded-full border border-white/25 bg-[#05070b]/90 text-xs font-bold text-white shadow hover:bg-red-600"
                    aria-label="ลบรูป"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <label className="relative z-20 inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 text-xs font-semibold text-slate-200 hover:bg-white/10">
                + เพิ่มรูปเพิ่ม
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
                  multiple
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  onChange={(e) => {
                    pickFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  clearPhotos();
                }}
                className="relative z-20 min-h-[40px] rounded-full border border-white/10 px-4 text-xs font-medium text-slate-400 hover:bg-white/5 hover:text-white"
              >
                ล้างทั้งหมด
              </button>
            </div>
          </div>
        ) : (
          <div className="py-5">
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl border border-blue-400/25 bg-blue-500/15 text-sky-300">
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5 fill-none stroke-current"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </div>
            <p className="text-sm font-semibold text-white">
              {mode === "json"
                ? "แตะหรือลากไฟล์ dataset .json มาวางตรงนี้"
                : "แตะเพื่อเลือกรูปภาพหลายใบพร้อมกัน"}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {mode === "json"
                ? "รองรับไฟล์ .json จาก Facebook scraper"
                : "รองรับ JPG, PNG, WEBP, HEIC"}
            </p>
          </div>
        )}
      </label>

      {error && (
        <p className="mt-4 rounded-xl border border-blue-400/40 bg-blue-500/15 px-4 py-3 text-xs font-medium text-sky-100 sm:text-sm">
          {error}
        </p>
      )}

      {summary && (
        <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs text-slate-200 sm:text-sm">
          {summary}
        </div>
      )}

      {mode === "images" && results.length > 0 && (
        <div className="mt-5 rounded-2xl border border-white/[0.08] bg-[#05070b]/60 p-4">
          <p className="text-sm font-bold text-white">
            ดำเนินการแล้ว {done}/{results.length} รูป
          </p>
          <div className="mt-2.5 max-h-52 space-y-1.5 overflow-auto pr-1">
            {results.map((r, idx) => (
              <p key={`${r.name}-${idx}`} className="flex items-center gap-2 text-xs text-slate-300">
                <span className={r.ok ? "text-emerald-400" : "text-rose-400"}>
                  {r.ok ? "✔" : "✖"}
                </span>
                <span className="truncate">{r.name}</span>
                <span className="ml-auto shrink-0 font-mono text-[11px] text-slate-500">
                  {r.detail}
                </span>
              </p>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function ingestSummary(s: IngestStatus | null): string | null {
  if (!s) return null;
  if (s.running) return "กำลัง Index รูปจาก JSON… ระบบจะอัปเดตสถานะให้อัตโนมัติ";
  if (s.last_result) {
    const out = s.last_result.stdout ?? "";
    const err = s.last_result.stderr ?? "";
    const progress = out.match(/done: (\{[^}]+\})/)?.[1];
    return s.last_result.ok
      ? `เสร็จสิ้น ${progress ? "→ " + progress : ""}`
      : `ล้มเหลว: ${err.split("\n").filter(Boolean).pop() ?? "unknown"}`;
  }
  return null;
}
