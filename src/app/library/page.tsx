import { PhotoLibrary } from "@/components/PhotoLibrary";

export const dynamic = "force-dynamic";

export default function LibraryPage() {
  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-10 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-gotcha-blue text-xl font-black text-white shadow-lg shadow-gotcha-blue/40">
            G
          </div>
          <div>
            <p className="text-2xl font-bold tracking-tight">
              Gotcha <span className="text-gotcha-ice">·</span> หน้าคลัง
            </p>
            <p className="text-xs text-stone-400">เพิ่มรูปภาพหรือไฟล์ JSON dataset ลงฐานข้อมูลใบหน้า</p>
          </div>
        </div>
        <nav className="flex gap-2 text-xs">
          <a
            href="/"
            className="rounded-full px-4 py-2 text-stone-300 ring-1 ring-white/15 transition hover:bg-white/5"
          >
            ← กลับไปหน้าค้นหา
          </a>
        </nav>
      </header>

      <section className="mb-10">
        <h1 className="text-3xl font-bold leading-[1.05] tracking-tight">
          เพิ่มข้อมูล<span className="text-gotcha-ice">ลงคลัง</span>ใบหน้า
        </h1>
        <p className="mt-3 max-w-2xl text-stone-400">
          เลือกโหมดอัปโหลด ทั้งแบบรูปภาพเดียว/หลายใบ หรือไฟล์ JSON ของ Facebook scraper — ระบบจะตรวจจับใบหน้า
          สกัด embedding แล้วบันทึกให้ค้นหาได้ทันที
        </p>
      </section>

      <PhotoLibrary />

      <footer className="mt-16 border-t border-white/10 pt-6 text-xs text-stone-500">
        Gotcha POC · Next.js + FastAPI + InsightFace + Qdrant · หน้านี้ใช้สำหรับเพิ่มข้อมูลเข้าสู่คลังค้นหาเท่านั้น
      </footer>
    </main>
  );
}