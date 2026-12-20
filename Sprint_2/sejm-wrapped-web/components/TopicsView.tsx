"use client";

import { useMemo, useState } from "react";
import { computeTopics, cleanVoting, topicVotingsMap, TopicCard } from "@/lib/data";
import { palette } from "@/lib/palette";

function formatPartyLabel(party?: string) {
  return party ? party.replace(/_/g, " ") : "";
}

function formatPartyGroup(parties?: string[]) {
  if (!parties || parties.length === 0) return "";
  const formatted = parties.map((p) => formatPartyLabel(p));
  if (formatted.length === 1) return formatted[0];
  const rest = formatted.length - 1;
  const word = rest === 1 ? "inna" : rest < 5 ? "inne" : "innych";
  return `${formatted[0]} + ${rest} ${word}`;
}

/** Zakładka 3 — „Tematy": nowoczesny, równy układ kart. */
export default function TopicsView() {
  const topics = useMemo(() => computeTopics(), []);
  const [query, setQuery] = useState("");
  const [onlyPolarizing, setOnlyPolarizing] = useState(false);
  const [open, setOpen] = useState<TopicCard | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return topics
      .filter((t) => (onlyPolarizing ? !!t.polarizing : true))
      .filter((t) => (q ? t.name.toLowerCase().includes(q) : true));
  }, [topics, query, onlyPolarizing]);

  return (
    <div className="mx-auto w-full max-w-[1320px] px-6 pb-20">
      {/* Pasek filtrów */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            className={`filter-chip ${!onlyPolarizing ? "active" : ""}`}
            onClick={() => setOnlyPolarizing(false)}
          >
            Wszystkie
          </button>
          <button
            className={`filter-chip ${onlyPolarizing ? "active" : ""}`}
            onClick={() => setOnlyPolarizing(true)}
          >
            Najbardziej polaryzujące
          </button>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Szukaj…"
            className="rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] px-4 py-2 text-sm text-[color:var(--text)] outline-none transition focus:border-[color:var(--violet)]"
          />
        </div>
      </div>

      {/* Siatka kart */}
      <div className="cards-grid mt-6">
        {filtered.map((t, i) => (
          <TopicCardView key={t.name} topic={t} index={i} onClick={() => setOpen(t)} />
        ))}
        {filtered.length === 0 && (
          <div className="col-span-full rounded-2xl border border-dashed border-[color:var(--border)] p-16 text-center text-[color:var(--muted)]">
            Brak wyników spełniających kryteria wyszukiwania.
          </div>
        )}
      </div>

      {open && <TopicModal topic={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function TopicCardView({
  topic,
  index,
  onClick,
}: {
  topic: TopicCard;
  index: number;
  onClick: () => void;
}) {
  const accent = topic.polarizing ? palette.amber : palette.violet;
  const showPairRow = topic.closest.a && topic.closest.b;

  return (
    <article
      className="wrapped-card cursor-pointer"
      onClick={onClick}
      style={
        {
          "--card-accent": accent,
          animationDelay: `${Math.min(index * 35, 450)}ms`,
          minHeight: 220,
        } as React.CSSProperties
      }
    >
      {/* Tytuł zawsze w tej samej linii u góry */}
      <h3 className="text-[1.15rem] font-extrabold leading-tight tracking-tight text-[color:var(--text)]">
        {topic.name}
      </h3>

      {/* Etykieta „Polaryzujący” pod tytułem (puste miejsce bez skakania opisu) */}
      <div className="mt-1.5 mb-2.5 min-h-[16px]">
        {topic.polarizing && (
          <span
            className="text-[10px] font-extrabold uppercase tracking-wider"
            style={{ color: accent }}
          >
            Polaryzujący
          </span>
        )}
      </div>

      {/* Opis */}
      <p className="mb-4 line-clamp-3 text-[0.83rem] leading-relaxed text-[color:var(--muted)]">
        {topic.summary}
      </p>

      {/* Pary partii */}
      {showPairRow && (
        <div className="mt-auto flex flex-col gap-1.5 rounded-xl border border-[color:var(--border)] bg-black/20 px-3 py-2.5 text-[11px]">
          <div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-wider text-[color:var(--muted)] opacity-70">
            <span>Pary klubów</span>
            <span>Zgodność</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[color:var(--muted)]">
              <span className="font-semibold" style={{ color: palette.mint }}>
                Najbliżej:
              </span>{" "}
              {formatPartyLabel(topic.closest.a)} + {formatPartyLabel(topic.closest.b)}
            </span>
            <span
              className="shrink-0 font-bold"
              style={{ color: palette.mint }}
              title="Zgodność głosowań"
            >
              {Math.round(topic.closest.sim * 100)}%
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[color:var(--muted)]">
              <span className="font-semibold" style={{ color: palette.red }}>
                Najdalej:
              </span>{" "}
              {formatPartyLabel(topic.farthest.a)} ↔ {formatPartyLabel(topic.farthest.b)}
            </span>
            <span
              className="shrink-0 font-bold"
              style={{ color: palette.red }}
              title="Zgodność głosowań"
            >
              {Math.round(topic.farthest.sim * 100)}%
            </span>
          </div>
        </div>
      )}

      {/* Stopka */}
      <div className="mt-3 flex items-center justify-between pt-1 text-[11px] font-semibold">
        <span className="text-[color:var(--muted)]">
          {topic.votingsCount} głosowań
        </span>
        <span style={{ color: accent }}>Szczegóły →</span>
      </div>
    </article>
  );
}

function TopicModal({ topic, onClose }: { topic: TopicCard; onClose: () => void }) {
  const votings = (topicVotingsMap[topic.name] ?? [])
    .map((v) => cleanVoting(String(v)))
    .filter(Boolean)
    .slice(0, 5);
  const accent = topic.polarizing ? palette.amber : palette.violet;

  const minLabel = formatPartyGroup(topic.polarizing?.minParties);
  const maxLabel = formatPartyGroup(topic.polarizing?.maxParties);
  const partyRange = minLabel && maxLabel ? `${minLabel} – ${maxLabel}` : undefined;

  const fullMinList = topic.polarizing?.minParties?.map(formatPartyLabel).join(", ");
  const fullMaxList = topic.polarizing?.maxParties?.map(formatPartyLabel).join(", ");
  const partyRangeTitle =
    fullMinList && fullMaxList ? `${fullMinList} – ${fullMaxList}` : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-[color:var(--border)] p-7 shadow-2xl sm:p-8"
        style={{ background: "linear-gradient(180deg,#161A2C,#0E111E)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Nagłówek */}
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="text-[11px] font-extrabold uppercase tracking-[0.14em]"
                style={{ color: accent }}
              >
                {topic.votingsCount} głosowań
              </span>
              {topic.polarizing && (
                <span
                  className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                  style={{
                    background: "rgba(246, 185, 78, 0.14)",
                    color: palette.amber,
                  }}
                >
                  Polaryzujący
                </span>
              )}
            </div>
            <h2 className="mt-2 text-3xl font-black tracking-tight text-[color:var(--text)]">
              {topic.name}
            </h2>
          </div>

          <button
            className="shrink-0 rounded-xl border border-[color:var(--border)] bg-white/[0.03] px-3.5 py-2 text-xs font-semibold text-[color:var(--muted)] transition hover:border-white/20 hover:text-[color:var(--text)]"
            onClick={onClose}
          >
            ✕ Zamknij
          </button>
        </div>

        {/* Opis */}
        <p className="mb-7 border-b border-[color:var(--border)] pb-6 text-[15px] leading-relaxed text-[color:var(--muted)]">
          {topic.summary}
        </p>

        {/* Statystyki w równej siatce */}
        <div className="mb-7 grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          {topic.closest.a && (
            <MiniStat
              label="Najbliżej"
              color={palette.mint}
              text={`${formatPartyLabel(topic.closest.a)} + ${formatPartyLabel(topic.closest.b)}`}
              value={`${Math.round(topic.closest.sim * 100)}% zgodności`}
            />
          )}
          {topic.farthest.a && (
            <MiniStat
              label="Najdalej"
              color={palette.red}
              text={`${formatPartyLabel(topic.farthest.a)} ↔ ${formatPartyLabel(topic.farthest.b)}`}
              value={`${Math.round(topic.farthest.sim * 100)}% zgodności`}
            />
          )}
          {topic.polarizing && (
            <MiniStat
              label="Podział izby"
              color={palette.amber}
              text="Rozkład głosów ZA"
              value={`${topic.polarizing.min}% – ${topic.polarizing.max}%`}
              subvalue={partyRange}
              subvalueTitle={partyRangeTitle}
            />
          )}
        </div>

        {votings.length > 0 && (
          <div>
            <div className="mb-3 text-[11px] font-extrabold uppercase tracking-[0.14em] text-[color:var(--muted)]">
              Przykładowe głosowania
            </div>
            <ul className="flex flex-col gap-2">
              {votings.map((v, i) => (
                <li
                  key={i}
                  className="rounded-2xl border border-[color:var(--border)] bg-white/[0.025] px-4 py-3 text-sm leading-snug text-[color:var(--text)]"
                >
                  {v}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function MiniStat({
  label,
  color,
  text,
  value,
  subvalue,
  subvalueTitle,
}: {
  label: string;
  color: string;
  text: string;
  value: string;
  subvalue?: string;
  subvalueTitle?: string;
}) {
  return (
    <div className="flex flex-col justify-between rounded-2xl border border-[color:var(--border)] bg-white/[0.025] p-4">
      <div>
        <div
          className="text-[10px] font-extrabold uppercase tracking-[0.12em]"
          style={{ color }}
        >
          {label}
        </div>
        <div className="mt-1.5 text-sm font-bold leading-snug text-[color:var(--text)]">
          {text}
        </div>
      </div>

      <div className="mt-3">
        <div className="text-xs font-extrabold" style={{ color }}>
          {value}
        </div>
        {subvalue && (
          <div
            className="mt-1 cursor-help text-[11px] font-medium text-[color:var(--muted)]"
            title={subvalueTitle}
          >
            {subvalue}
          </div>
        )}
      </div>
    </div>
  );
}