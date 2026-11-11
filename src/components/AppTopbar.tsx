export function AppTopbar({
  active,
}: {
  active: "library" | "architecture";
}) {
  return (
    <div className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#05070b]/80 backdrop-blur-md">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <a href="/" className="flex min-w-0 items-center gap-2.5 text-white">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] border border-white/20 bg-gradient-to-br from-blue-500 to-blue-700 text-lg font-extrabold text-white shadow-lg shadow-blue-600/30">
            G
          </div>
          <div className="min-w-0">
            <p className="truncate text-[16.5px] font-extrabold leading-tight tracking-tight text-white">
              Gotcha
            </p>
            <p className="hidden truncate text-[11px] font-medium text-slate-500 sm:block">
              Face Recognition Search
            </p>
          </div>
        </a>

        <nav className="flex shrink-0 items-center gap-1.5" aria-label="เมนูหลัก">
          <a
            href="/"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-slate-200 transition hover:border-sky-400/45 hover:bg-blue-500/15 hover:text-white sm:min-h-[38px] sm:px-3.5"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-3.5 w-3.5 fill-none stroke-current"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            ค้นหา
          </a>
          <a
            href="/library"
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition sm:min-h-[38px] sm:px-3.5 ${
              active === "library"
                ? "border-sky-400/50 bg-blue-500/20 text-white"
                : "border-white/10 bg-white/[0.04] text-slate-200 hover:border-sky-400/45 hover:bg-blue-500/15 hover:text-white"
            }`}
          >
            คลังรูป
          </a>
          <a
            href="/architecture"
            className={`inline-flex min-h-[36px] items-center rounded-full border px-3 text-xs font-semibold transition sm:min-h-[38px] sm:px-3.5 ${
              active === "architecture"
                ? "border-sky-400/50 bg-blue-500/20 text-white"
                : "border-white/10 bg-white/[0.04] text-slate-200 hover:border-sky-400/45 hover:bg-blue-500/15 hover:text-white"
            }`}
          >
            สถาปัตยกรรม
          </a>
        </nav>
      </header>
    </div>
  );
}
