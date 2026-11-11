"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { FaceMatch, SearchFaceResponse } from "@/lib/types";

export function ResultsGrid({ result }: { result: SearchFaceResponse }) {
  const { matches, engine, model, durationMs, facesDetected, threshold } = result;
  const [lightbox, setLightbox] = useState<FaceMatch | null>(null);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setLightbox(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox]);

  return (
    <section className="animate-fade-up space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">ผลการค้นหา</h2>
          <p className="mt-1 text-sm text-stone-400">
            พบ {matches.length} รูปที่ใกล้เคียง · ตรวจพบ {facesDetected} ใบหน้า · ใช้เวลา{" "}
            {(durationMs / 1000).toFixed(2)} วินาที · engine:{" "}
            <span className="text-stone-200">{engine}</span>
            {model && (
              <> · model: <span className="text-gotcha-gold font-mono text-xs">{model}</span></>
            )}
            {threshold != null && (
              <> · threshold: <span className="font-mono text-xs">{(threshold * 100).toFixed(0)}%</span></>
            )}
          </p>
        </div>
        {engine === "demo" && (
          <p className="max-w-md text-xs text-gotcha-gold/80">
            * Demo mode ใช้ image embedding อย่างง่ายแทน ArcFace — ตั้งค่า{" "}
            <code className="rounded bg-white/10 px-1">FACE_API_URL</code> เพื่อใช้ InsightFace จริง
          </p>
        )}
      </div>

      {matches.length === 0 ? (
        <div className="rounded-3xl bg-gotcha-panel/70 p-10 text-center text-stone-400 ring-1 ring-white/10">
          ยังไม่มีข้อมูลใน Index — กดปุ่ม “📥 Index Dataset” ด้านบน หรือรัน {`dataset_ingest.py`}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {matches.map((m, i) => (
              <article
                key={m.photoId}
                className="group animate-fade-up overflow-hidden rounded-2xl bg-gotcha-panel ring-1 ring-white/10 transition hover:-translate-y-1 hover:ring-gotcha-gold/50"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <div className="relative aspect-[4/5] overflow-hidden bg-black/40">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={m.imageUrl}
                    alt={m.caption ?? "match"}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                  <div className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-medium text-stone-300 backdrop-blur">
                    #{i + 1}
                  </div>
                  <ScoreBadge score={m.similarity} isMatch={m.isMatch} />
                </div>
                <div className="space-y-2 p-3">
                  <SimilarityBar score={m.similarity} {...(m.rawScore != null ? { raw: m.rawScore } : {})} />
                  <p className="line-clamp-2 min-h-[2.5rem] text-xs text-stone-300">{m.caption ?? "—"}</p>
                  {m.postedAt && (
                    <p className="text-[10px] text-stone-500">
                      {new Date(m.postedAt).toLocaleDateString("th-TH", {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setLightbox(m)}
                      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                    >
                      <ExpandIcon /> ดูรูปเต็ม
                    </button>
                    <a
                      href={m.imageUrl}
                      download
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-1 rounded-xl bg-gotcha-gold/20 px-3 py-2 text-xs font-semibold text-gotcha-gold ring-1 ring-gotcha-gold/40 transition hover:bg-gotcha-gold/30"
                      title="ดาวน์โหลดรูป"
                    >
                      <DownloadIcon />
                    </a>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {/* Lightbox: ดูรูปเต็ม */}
          {lightbox &&
            createPortal(
              <div className="fixed inset-0 z-50 bg-black/90 p-4 backdrop-blur" onClick={() => setLightbox(null)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={lightbox.imageUrl}
                  alt={lightbox.caption ?? "match"}
                  onClick={(e) => e.stopPropagation()}
                  className="fixed left-1/2 top-1/2 max-h-[85vh] max-w-[90vw] -translate-x-1/2 -translate-y-1/2 rounded-xl object-contain shadow-2xl"
                />
                <div className="fixed inset-x-0 bottom-4 mx-auto flex max-w-3xl items-center justify-between gap-3 px-4" onClick={(e) => e.stopPropagation()}>
                  <p className="truncate text-sm text-stone-300">{lightbox.caption ?? "—"}</p>
                  <div className="flex shrink-0 gap-2">
                    <a
                      href={lightbox.imageUrl}
                      download
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 rounded-xl bg-gotcha-red px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110"
                    >
                      <DownloadIcon /> ดาวน์โหลด
                    </a>
                    <button
                      type="button"
                      onClick={() => setLightbox(null)}
                      className="rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                    >
                      ปิด (Esc)
                    </button>
                  </div>
                </div>
              </div>,
              document.body,
            )}
        </>
      )}
    </section>
  );
}

function ExpandIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
    </svg>
  );
}

function ScoreBadge({ score, isMatch }: { score: number; isMatch?: boolean | null }) {
  const tone =
    score >= 80
      ? "bg-emerald-500 text-black"
      : score >= 60
        ? "bg-gotcha-gold text-black"
        : isMatch === false
          ? "bg-stone-300 text-black"
          : "bg-white/80 text-black";
  const label = isMatch === false ? "ใกล้เคียง" : "ตรงกัน";
  return (
    <div className={`absolute right-2 top-2 rounded-full px-2.5 py-1 text-xs font-bold shadow ${tone}`}>
      {label} · {score.toFixed(1)}%
    </div>
  );
}

function SimilarityBar({ score, raw }: { score: number; raw?: number }) {
  const color = score >= 80 ? "bg-emerald-400" : score >= 60 ? "bg-gotcha-gold" : "bg-stone-400";
  return (
    <div>
      <div className="mb-1 flex justify-between text-[10px] uppercase tracking-wide text-stone-500">
        <span>Similarity {raw != null && <span className="normal-case text-stone-600">· cosine {raw.toFixed(3)}</span>}</span>
        <span>{score.toFixed(1)}%</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${score}%` }} />
      </div>
    </div>
  );
}
