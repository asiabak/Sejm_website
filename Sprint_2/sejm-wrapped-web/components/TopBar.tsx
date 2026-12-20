"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type WrappedTabId = "wrapped" | "graph" | "topics" | "qa";

const WRAPPED_TABS: Array<{ id: WrappedTabId; label: string }> = [
  { id: "wrapped", label: "Szybkie strzały" },
  { id: "graph", label: "Podobieństwo głosowań" },
  { id: "topics", label: "Tematy" },
  { id: "qa", label: "Q&A" },
];

function TopBarInner() {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const searchParams = useSearchParams();

  const isWrappedRoute = pathname.startsWith("/sejm-wrapped");
  const isAnalyticsRoute = pathname.startsWith("/analizy-wyborcze");

  const rawTab = searchParams.get("tab");
  const activeWrappedTab: WrappedTabId =
    rawTab === "graph" || rawTab === "topics" || rawTab === "qa"
      ? rawTab
      : "wrapped";

  const meta = isWrappedRoute
    ? { badge: "W", title: "Sejm Wrapped", subtitle: "Rok obrad w pigułce" }
    : isAnalyticsRoute
      ? {
          badge: "A",
          title: "Analizy wyborcze",
          subtitle: "Demografia, elektoraty i porównania",
        }
      : {
          badge: "PC",
          title: "PoliCount",
          subtitle: "Obejrzyj polską politykę w liczbach",
        };

  const setWrappedTab = (next: WrappedTabId) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "wrapped") {
      params.delete("tab");
    } else {
      params.set("tab", next);
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <header className="sticky top-0 z-20">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-3 px-6 py-5 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-lg font-black tracking-tight"
            style={{
              background: "linear-gradient(135deg,#FF5C8A,#7C6BFF)",
              color: "#0D0F1A",
            }}
          >
            {meta.badge}
          </Link>
          <div className="min-w-0">
            <div className="app-title whitespace-nowrap">{meta.title}</div>
            <div className="app-subtitle whitespace-nowrap">{meta.subtitle}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <nav className="tabnav" aria-label="Nawigacja główna">
            <Link
              href="/"
              className={`tab-pill whitespace-nowrap ${pathname === "/" ? "active" : ""}`}
            >
              Strona główna
            </Link>
            <Link
              href="/analizy-wyborcze"
              prefetch={false}
              className={`tab-pill whitespace-nowrap ${isAnalyticsRoute ? "active" : ""}`}
            >
              Analizy wyborcze
            </Link>
            <Link
              href="/sejm-wrapped"
              className={`tab-pill whitespace-nowrap ${isWrappedRoute ? "active" : ""}`}
            >
              Sejm Wrapped
            </Link>
          </nav>

          {isWrappedRoute && (
            <nav className="tabnav" aria-label="Zakładki Sejm Wrapped">
              {WRAPPED_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`tab-pill whitespace-nowrap ${activeWrappedTab === t.id ? "active" : ""}`}
                  onClick={() => setWrappedTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </nav>
          )}

          {isAnalyticsRoute && (
            <nav className="tabnav" aria-label="Zakładki analiz wyborczych">
              <span className="tab-pill active whitespace-nowrap">Mapa</span>
            </nav>
          )}
        </div>
      </div>
      <div
        className="h-px w-full"
        style={{
          background: "linear-gradient(90deg,transparent,#7C6BFF,transparent)",
        }}
      />
    </header>
  );
}

export default function TopBar() {
  return (
    <Suspense fallback={null}>
      <TopBarInner />
    </Suspense>
  );
}