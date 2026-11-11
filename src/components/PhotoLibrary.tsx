"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Spinner } from "./FaceSearch";
import { toJpegOrNull } from "@/lib/image";

type Mode = "images" | "json";
type RowResult = { name: string; ok: boolean; detail: string };

type IngestStatus = {
  running?: boolean;
  last_result?: { ok: boolean; stdout?: string; stderr?: string } | null;
};

export function PhotoLibrary() {
  const [mode, setMode] = useState<Mode>("images");
  const [files, setFiles] = useState<File[]>([]);
  const [jsonFile, setJsonFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<RowResult[]>([]);
  const [ingestStatus, setIngestStatus] = useState<IngestStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const pickFiles = useCallback(
    async (list: FileList | null) => {
      if (!list) return;
      setResults([]);
      setError(null);
      setIngestStatus(null);
      const chosen = Array.from(list);
      if (mode === "json") {
        const j = chosen.find((f) => f.name.toLowerCase().endsWith(".json"));
        setJsonFile(j ?? null);
        if (!j) setError("กรุณาเลือกไฟล์ .json");
        return;
      }
      const next: File[] = [];
      for (const f of chosen) {
        const ready = await toJpegOrNull(f);
        if (ready) next.push(ready);
      }
      if (next.length === 0) setError("ไม่พบไฟล์ภาพที่รองรับ (JPG / PNG / WEBP / HEIC)");
      setFiles((prev) => [...prev, ...next]);
    },
    [mode],
  );

  const pollIngest = useCallback(async () => {
    try {
      const r = await fetch("/api/ingest/dataset", { cache: "no-store" });
      const s = (await r.json()) as IngestStatus;
      setIngestStatus(s);
      if (s.running || !s.last_result) {
        window.setTimeout(pollIngest, 4000);
      }
    } catch {
      window.setTimeout(pollIngest, 4000);
    }
  }, []);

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
        pollIngest();
      } else {
        if (!files.length) throw new Error("กรุณาเลือกรูปภาพก่อน");
        for (const f of files) {
          try {
            const fd = new FormData();
            fd.append("file", f);
            const res = await fetch("/api/index-photo", { method: "POST", body: fd });
            const d = (await res.json()) as { ok?: boolean; facesIndexed?: number; error?: string };
            if (d.ok) acc.push({ name: f.name, ok: true, detail: `${d.facesIndexed} ใบหน้า` });
            else acc.push({ name: f.name, ok: false, detail: d.error ?? "ล้มเหลว" });
          } catch {
            acc.push({ name: f.name, ok: false, detail: "ล้มเหลว" });
          }
          setResults([...acc]);
        }
        setFiles([]);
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
    setFiles((prev) => {
      const next = [...prev];
      next.splice(idx, 1);
      return next;
    });

  const done = results.filter((r) => r.ok).length;
  const jsonIngesting = mode === "json" && ingestStatus?.running;
  const isRunning = running || (mode === "json" && ingestStatus?.running);

  const summary =
    IngestStatusSummary(ingestStatus, mode);

  return (
    <section className="rounded-3xl bg-gotcha-panel/70 p-6 ring-1 ring-white/10">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">📥 เพิ่มข้อมูลเข้าคลัง</h2>
          <p className="mt-1 text-sm text-stone-400">
            เพิ่มรูปภาพเดี่ยวๆ (เร็ว ~1 วินาที/รูป) หรืออัปโหลดไฟล์ JSON ทั้งชุด (เหมือนสคริปต์ scrap)
          </p>
        </div>
        <button
          onClick={run}
          disabled={!files.length && !jsonFile || isRunning}
          className="shrink-0 rounded-2xl bg-gotcha-gold px-5 py-3 font-semibold text-black shadow-lg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isRunning ? (
            <span className="inline-flex items-center gap-2">
              <Spinner /> กำลังทำงาน…
            </span>
          ) : (
            `เริ่มทำงาน (${mode === "json" ? (jsonFile ? 1 : 0) : files.length})`
          )}
        </button>
      </div>

      {/* Mode tabs */}
      <div className="mt-5 flex gap-2">
        {(["images", "json"] as Mode[]).map((m) => (
          <button
            key={m}
            onClick={() => {
              setMode(m);
              setFiles([]);
              setJsonFile(null);
              setResults([]);
              setError(null);
              setIngestStatus(null);
            }}
            className={`rounded-full px-4 py-2 text-sm font-medium ring-1 transition ${
              mode === m
                ? "bg-gotcha-gold text-black ring-gotcha-gold"
                : "text-stone-300 ring-white/15 hover:bg-white/5"
            }`}
          >
            {m === "images" ? "🖼️ รูปภาพ (หลายใบ)" : "📄 ไฟล์ JSON (dataset)"}
          </button>
        ))}
      </div>

      {mode === "json" && (
        <div className="mt-3 rounded-xl bg-white/5 px-4 py-3 text-xs text-stone-400 ring-1 ring-white/10">
          JSON ต้องเป็น list ของออบเจกต์เช่น:{" "}
          <code className="text-stone-300">{"[{ \"id\": \"...\", \"image\": \"https://...\", \"url\": \"...\", \"ocrText\": \"...\" }]"}</code>
        </div>
      )}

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
        className={`relative mt-5 block cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition ${
          dragging ? "border-gotcha-gold bg-gotcha-gold/10" : "border-white/15 hover:border-gotcha-red/60"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={mode === "json" ? ".json,application/json" : "image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"}
          multiple={mode === "images"}
          className={`absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 ${
            mode === "json" ? (jsonFile ? "pointer-events-none" : "") : files.length ? "pointer-events-none" : ""
          }`}
          onChange={(e) => {
            pickFiles(e.target.files);
            e.target.value = "";
          }}
        />

        {mode === "json" && jsonFile ? (
          <p className="text-sm font-medium text-stone-200">
            📄 {jsonFile.name} ({Math.round(jsonFile.size / 1024)} KB) — แตะเพื่อเปลี่ยนไฟล์
          </p>
        ) : mode === "images" && files.length ? (
          <>
            <div className="flex flex-wrap gap-3">
              {files.map((f, i) => (
                <span key={`${f.name}-${i}`} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={URL.createObjectURL(f)}
                    alt={f.name}
                    className="h-20 w-20 rounded-xl object-cover ring-1 ring-white/20"
                  />
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      remove(i);
                    }}
                    className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-gotcha-red text-[10px] text-white"
                    aria-label="ลบ"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
            <label className="relative z-10 mx-auto mt-3 inline-block cursor-pointer">
              <span className="block rounded-full bg-white/5 px-4 py-2 text-xs text-stone-300 ring-1 ring-white/15">
                ➕ เพิ่มรูปเพิ่ม (รวมเป็นชุดเดียว)
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
                multiple
                className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                onChange={(e) => {
                  pickFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
          </>
        ) : (
          <p className="text-sm text-stone-400">
            {mode === "json"
              ? "คลิกหรือลากไฟล์ dataset .json มาตรงนี้"
              : "คลิกหรือลากรูปภาพหลายๆ รูปมาตรงนี้"}
          </p>
        )}
      </label>

      {error && (
        <p className="mt-4 rounded-xl bg-gotcha-red/15 px-4 py-3 text-sm text-red-200 ring-1 ring-gotcha-red/40">
          {error}
        </p>
      )}

      {summary && (
        <div className="mt-4 rounded-xl bg-white/5 px-4 py-3 text-sm text-stone-300 ring-1 ring-white/10">
          {summary}
        </div>
      )}

      {mode === "images" && results.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-semibold text-stone-200">
            ✅ สำเร็จ {done}/{results.length} รูป
          </p>
          <div className="mt-2 max-h-48 space-y-1 overflow-auto">
            {results.map((r) => (
              <p key={r.name} className="flex items-center gap-2 text-xs text-stone-400">
                <span className={r.ok ? "text-emerald-400" : "text-red-400"}>
                  {r.ok ? "✔" : "✖"}
                </span>
                <span className="truncate">{r.name}</span>
                <span className="ml-auto shrink-0 text-stone-500">{r.detail}</span>
              </p>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function IngestStatusSummary(s: IngestStatus | null, mode: Mode): string | null {
  if (!s) return null;
  if (s.running) return "⏳ กำลัง Index รูปจาก JSON… จะรีเฟรชอัตโนมัติ";
  if (s.last_result) {
    const out = s.last_result.stdout ?? "";
    const err = s.last_result.stderr ?? "";
    const tail = (out.split("\n").filter(Boolean).pop() ?? "").trim();
    const progress = out.match(/done: (\{[^}]+\})/)?.[1];
    return s.last_result.ok
      ? `✅ เสร็จสิ้น ${progress ? "→ " + progress : ""}`
      : `❌ ล้มเหลว: ${err.split("\n").filter(Boolean).pop() ?? "unknown"}`;
  }
  return null;
}