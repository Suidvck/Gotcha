import { AppTopbar } from "@/components/AppTopbar";
import { LibraryGate } from "@/components/LibraryGate";
import { isLibraryCookieAuthorized } from "@/lib/library-auth";

export const dynamic = "force-dynamic";

export default async function LibraryPage() {
  const initialUnlocked = await isLibraryCookieAuthorized();

  return (
    <>
      <AppTopbar active="library" />

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
        <section className="mb-6 sm:mb-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/25 bg-blue-500/10 px-3 py-1 text-[11px] font-semibold text-sky-200">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
            จัดการคลังใบหน้า
          </div>
          <h1 className="mt-3 text-2xl font-extrabold leading-tight tracking-tight text-white sm:text-3xl">
            เพิ่มข้อมูล<span className="bg-gradient-to-r from-white via-blue-200 to-sky-400 bg-clip-text text-transparent">ลงคลังใบหน้า</span>
          </h1>
          <p className="mt-2 max-w-2xl text-xs leading-relaxed text-slate-400 sm:text-sm">
            อัปโหลดรูปภาพเดี่ยว หลายรูปพร้อมกัน หรือไฟล์ JSON dataset — ระบบจะตรวจจับใบหน้า สกัด embedding และอัปเดตให้ค้นหาได้ทันที
          </p>
        </section>

        <LibraryGate initialUnlocked={initialUnlocked} />

        <footer className="mt-12 border-t border-white/[0.08] pt-5 text-center text-[11px] text-slate-500 sm:text-left">
          Gotcha · Next.js + FastAPI + InsightFace + Qdrant
        </footer>
      </main>
    </>
  );
}
