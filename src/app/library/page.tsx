import { LibraryGate } from "@/components/LibraryGate";
import { isLibraryCookieAuthorized } from "@/lib/library-auth";

export const dynamic = "force-dynamic";

export default async function LibraryPage() {
  const initialUnlocked = await isLibraryCookieAuthorized();

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-10 flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl border border-blue-400/35 bg-gradient-to-br from-blue-500 to-blue-700 text-lg font-black text-white shadow-lg shadow-blue-600/25">
            G
          </div>
          <div>
            <p className="text-xl font-bold tracking-tight text-white">
              Gotcha <span className="text-sky-400">·</span> หน้าคลัง
            </p>
            <p className="text-xs text-slate-400">เพิ่มรูปภาพหรือไฟล์ JSON dataset ลงฐานข้อมูลใบหน้า</p>
          </div>
        </div>
        <nav className="flex gap-2 text-xs">
          <a
            href="/"
            className="rounded-full border border-white/15 bg-white/5 px-4 py-2 font-medium text-slate-200 transition hover:border-blue-400/50 hover:bg-white/10"
          >
            ← กลับไปหน้าค้นหา
          </a>
        </nav>
      </header>

      <section className="mb-8">
        <h1 className="text-3xl font-bold leading-[1.1] tracking-tight text-white">
          เพิ่มข้อมูล<span className="text-sky-400">ลงคลัง</span>ใบหน้า
        </h1>
        <p className="mt-2.5 max-w-2xl text-sm text-slate-400">
          เลือกโหมดอัปโหลด ทั้งแบบรูปภาพเดียว/หลายใบ หรือไฟล์ JSON ของ Facebook scraper — ระบบจะตรวจจับใบหน้า
          สกัด embedding แล้วบันทึกให้ค้นหาได้ทันที
        </p>
      </section>

      <LibraryGate initialUnlocked={initialUnlocked} />

      <footer className="mt-16 border-t border-white/10 pt-6 text-xs text-slate-500">
        Gotcha · Next.js + FastAPI + InsightFace + Qdrant · หน้านี้ใช้สำหรับเพิ่มข้อมูลเข้าสู่คลังค้นหาเท่านั้น
      </footer>
    </main>
  );
}
