"use client";

import { useState } from "react";
import { palette } from "@/lib/palette";

/**
 * Zakładka Q&A (RAG).
 * Klient wysyła pytanie do `/api/qa`; retrieval po tematach, głosowaniach
 * końcowych i wynikach głosowań partii odbywa się po stronie serwera
 * (`lib/qa.ts` + `glosowania_koncowe.json`), więc duży zbiór danych nie trafia
 * do przeglądarki. Odpowiedź generuje LLM z API PCSS.
 */

interface Source {
  name: string;
  snippet: string;
  kind: string;
}

const SUGGESTED_QUESTIONS = [
  "Jak zazwyczaj głosuje Lewica?",
  "Które tematy najbardziej dzielą Sejm?",
  "Z kim najczęściej zgadza się Konfederacja?",
  "Gdzie koalicja 15 X miała największe rozjazdy?",
];

export default function QaView() {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [copied, setCopied] = useState(false);

  const runQuery = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || loading) return;

    setQuery(q);
    setLoading(true);
    setAnswer(null);
    setSources([]);
    setCopied(false);

    try {
      const response = await fetch("/api/qa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || "Błąd API");
      }
      const data = await response.json();
      setAnswer(data.answer);
      setSources(Array.isArray(data.sources) ? data.sources : []);
    } catch (err) {
      console.error("Błąd QA:", err);
      setAnswer(`Przepraszam, wystąpił błąd: ${(err as Error).message}. Spróbuj ponownie.`);
      setSources([]);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!answer) return;
    try {
      await navigator.clipboard.writeText(answer);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const isEmptyState = !loading && answer === null;

  return (
    <div className="mx-auto w-full max-w-[1040px] px-6 pb-24">
      <div className={isEmptyState ? "flex min-h-[62vh] flex-col items-center justify-center" : "pt-8"}>
        {/* Nagłówek sekcji */}
        <div className={isEmptyState ? "mb-7 max-w-2xl text-center" : "mb-5"}>
          <div
            className="text-[11px] font-extrabold uppercase tracking-[0.16em]"
            style={{ color: palette.pink }}
          >
            Asystent danych sejmowych
          </div>
          <h2 className="mt-8 text-3xl font-black tracking-tight text-[color:var(--text)] sm:text-4xl">
            Zapytaj o głosowania i kluby
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-[color:var(--muted)] sm:text-[15px]">
            a ja wyszukam potrzebne informacje w zgromadzonych źródłach
          </p>
        </div>

        {/* Pasek pytania */}
        <div className="w-full max-w-3xl">
          <div
            className="flex items-center gap-2 rounded-2xl border border-[color:var(--border)] p-2 shadow-xl transition focus-within:border-[color:var(--violet)]"
            style={{ background: "linear-gradient(180deg,#181D31,#121626)" }}
          >
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && runQuery(query)}
              placeholder="Np. kiedy Razem głosuje podobnie z Konfederacją?"
              className="min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-sm text-[color:var(--text)] placeholder:text-[color:var(--muted)]/70 outline-none sm:text-[15px]"
            />
            <button
              onClick={() => runQuery(query)}
              disabled={loading || !query.trim()}
              className="shrink-0 rounded-xl px-5 py-2.5 text-sm font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-45"
              style={{
                background: `linear-gradient(135deg, ${palette.pink}, ${palette.violet})`,
              }}
            >
              {loading ? "Analizuję…" : "Wyślij"}
            </button>
          </div>

          {/* Podpowiedzi */}
          {isEmptyState && (
            <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
              {SUGGESTED_QUESTIONS.map((item) => (
                <button
                  key={item}
                  onClick={() => runQuery(item)}
                  className="rounded-full border border-[color:var(--border)] bg-white/[0.025] px-3.5 py-1.5 text-xs font-medium text-[color:var(--muted)] transition hover:border-white/25 hover:bg-white/[0.06] hover:text-[color:var(--text)]"
                >
                  {item}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Stan ładowania */}
        {loading && (
          <div
            className="mt-8 w-full max-w-3xl rounded-3xl border border-[color:var(--border)] p-8 text-center"
            style={{ background: "linear-gradient(180deg,#161A2C,#101322)" }}
          >
            <div
              className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-white/15"
              style={{ borderTopColor: palette.pink }}
            />
            <p className="mt-4 text-sm font-medium text-[color:var(--text)]">
              Analizuję pytanie i przeszukuję dane…
            </p>
            <p className="mt-1 text-xs text-[color:var(--muted)]">
              Sprawdzam tematy, głosowania końcowe oraz rozkład głosów klubów.
            </p>
          </div>
        )}

        {/* Odpowiedź */}
        {!loading && answer !== null && (
          <div
            className="mt-7 w-full max-w-3xl rounded-3xl border border-[color:var(--border)] p-6 shadow-2xl sm:p-7"
            style={{ background: "linear-gradient(180deg,#161A2C,#0F1322)" }}
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--border)] pb-4">
              <div className="flex items-center gap-2.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ background: palette.violet }}
                />
                <h3 className="text-lg font-extrabold tracking-tight text-[color:var(--text)]">
                  Odpowiedź
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  className="rounded-xl border border-[color:var(--border)] bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-[color:var(--muted)] transition hover:border-white/20 hover:text-[color:var(--text)]"
                >
                  {copied ? "Skopiowano" : "Kopiuj"}
                </button>
                <button
                  onClick={() => {
                    setAnswer(null);
                    setSources([]);
                    setQuery("");
                  }}
                  className="rounded-xl border border-[color:var(--border)] bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-[color:var(--muted)] transition hover:border-white/20 hover:text-[color:var(--text)]"
                >
                  Nowe pytanie
                </button>
              </div>
            </div>

            <div className="whitespace-pre-wrap text-[15px] leading-relaxed text-[color:var(--text)]">
              {answer}
            </div>

            {sources.length > 0 && (
              <div className="mt-6 border-t border-[color:var(--border)] pt-5">
                <div className="mb-3 text-[11px] font-extrabold uppercase tracking-[0.14em] text-[color:var(--muted)]">
                  Źródła ({sources.length})
                </div>
                <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {sources.map((s, i) => (
                    <li
                      key={i}
                      className="rounded-2xl border border-[color:var(--border)] bg-white/[0.025] p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-[color:var(--text)]">
                          {s.name}
                        </span>
                        {s.kind && (
                          <span
                            className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                            style={{
                              background: "rgba(124, 107, 255, 0.16)",
                              color: palette.violet,
                            }}
                          >
                            {s.kind}
                          </span>
                        )}
                      </div>
                      {s.snippet && (
                        <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-[color:var(--muted)]">
                          {s.snippet}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}