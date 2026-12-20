"use client";

import { useMemo, useState } from "react";
import {
  graphCategories,
  nodesForCat,
  edgesForCat,
  getPartyProfile,
  getPartyDescription,
  inCoalition,
} from "@/lib/data";
import { forceLayout, layoutEdges, edgeStyle } from "@/lib/graph";
import { palette } from "@/lib/palette";

const W = 1000;
const H = 640;

interface Props {
  /** węzeł wybrany z zewnątrz (np. z panelu) — obsłużone lokalnie, zostawione na elastyczność */
  externalSelected?: string | null;
}

export default function GraphView({}: Props) {
  const categories = graphCategories();
  const [category, setCategory] = useState("ALL");
  const [mode, setMode] = useState<"all" | "outside">("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [showFull, setShowFull] = useState(false);

  // „bez koalicjantów” — partie koalicji pozostają widoczne, ale z grafu i z listy
  // relacji wybranego klubu znikają krawędzie łączące dwóch koalicjantów
  // (np. klikając KO nie zobaczysz w relacjach LEWICY, PSL-TD ani Polska2050)
  const nodes = nodesForCat(category);
  const allEdges =
    mode === "outside"
      ? edgesForCat(category).filter(
          (e) => !(inCoalition(e.source) && inCoalition(e.target))
        )
      : edgesForCat(category);

  // deterministyczny układ siłowy — brak nachodzenia węzłów
  const pos = useMemo(
    () => forceLayout(nodes, allEdges, W, H, 26, 300),
    [nodes, allEdges]
  );
  const visibleEdges = useMemo(
    () => layoutEdges(allEdges, pos),
    [allEdges, pos]
  );

  // dane wybranego węzła
  const nodeShares = useMemo(() => {
    const m: Record<string, number> = {};
    for (const n of nodesForCat("ALL")) {
      m[n.id] = Math.round((n.shares?.za ?? 0) * 100);
    }
    return m;
  }, []);

  // ciągła lista zgodności: od największej do najmniejszej
  const rels = useMemo(() => {
    if (!selected) return [] as typeof allEdges;
    return allEdges
      .filter((e) => e.source === selected || e.target === selected)
      .slice()
      .sort((a, b) => b.similarity - a.similarity);
  }, [selected, allEdges]);

  const otherId = (e: { source: string; target: string }) =>
    e.source === selected ? e.target : e.source;

  return (
    <div className="mx-auto w-full max-w-[1320px] px-6 pb-20 pt-6">
      {/* Pasek narzędzi */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {["ALL", ...categories.filter((c) => c !== "ALL")]
            .slice(0, 12)
            .map((c) => (
              <button
                key={c}
                className={`filter-chip ${category === c ? "active" : ""}`}
                onClick={() => {
                  setCategory(c);
                  setSelected(null);
                }}
              >
                {c === "ALL" ? "Całość" : c}
              </button>
            ))}
          {categories.length > 12 && (
            <span className="text-xs text-[color:var(--muted)]">
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <button
            className={`tab-pill ${mode === "all" ? "active" : ""}`}
            style={{ background: mode === "all" ? undefined : "transparent" }}
            onClick={() => setMode("all")}
          >
            Całość
          </button>
          <button
            className={`tab-pill ${mode === "outside" ? "active" : ""}`}
            style={{ background: mode === "outside" ? undefined : "transparent" }}
            onClick={() => setMode("outside")}
          >
            Bez koalicjantów
          </button>
        </div>
      </div>

      <div className="graph-shell">
        {/* Graf SVG */}
        <div className="graph-canvas-wrap">
          <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img">
            <defs>
              <radialGradient id="nodeGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#7C6BFF" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#7C6BFF" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* tło */}
            <rect width={W} height={H} fill="transparent" />

            {/* krawędzie */}
            {visibleEdges.map((e, i) => {
              const s = pos[e.source];
              const t = pos[e.target];
              if (!s || !t) return null;
              const st = edgeStyle(e.similarity);
              const isSelEdge =
                selected && (e.source === selected || e.target === selected);
              const dim = selected && !isSelEdge;
              return (
                <line
                  key={i}
                  x1={s.x}
                  y1={s.y}
                  x2={t.x}
                  y2={t.y}
                  // kolor krawędzi zawsze zgodny z legendą (wg podobieństwa);
                  // zaznaczenie węzła tylko pogrubia/podkreśla jego krawędzie, nie przemalowuje
                  stroke={st.color}
                  strokeWidth={isSelEdge ? st.width + 1.4 : st.width}
                  strokeOpacity={dim ? 0.3 : st.opacity}
                  strokeLinecap="round"
                  style={{ transition: "stroke 0.25s ease, opacity 0.25s ease" }}
                />
              );
            })}

            {/* glow pod wybranym */}
            {selected && pos[selected] && (
              <circle
                cx={pos[selected].x}
                cy={pos[selected].y}
                r={46}
                fill="url(#nodeGlow)"
              />
            )}

            {/* węzły */}
            {nodes.map((n) => {
              const p = pos[n.id];
              if (!p) return null;
              const isSel = n.id === selected;
              const isHov = n.id === hovered;
              const coal = inCoalition(n.id);
              const fill = isSel
                ? palette.pink
                : coal
                ? palette.violet
                : palette.surface;
              const stroke = isSel
                ? palette.pink
                : coal
                ? palette.violet
                : palette.amber;
              const radius = 22 + (isSel ? 5 : isHov ? 2 : 0);
              const dim = selected && !isSel;
              return (
                <g
                  key={n.id}
                  opacity={dim ? 0.3 : 1}
                  style={{ transition: "opacity 0.25s ease" }}
                  onMouseEnter={() => setHovered(n.id)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() => setSelected(isSel ? null : n.id)}
                  className="cursor-pointer"
                >
                  <circle cx={p.x} cy={p.y} r={radius + 10} fill="transparent" />
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={radius}
                    fill={coal || isSel ? fill : palette.surface}
                    stroke={stroke}
                    strokeWidth={isSel ? 3 : 2}
                    style={{ transition: "r 0.2s ease" }}
                  />
                  <text
                    x={p.x}
                    y={p.y + 4}
                    textAnchor="middle"
                    fontSize="14"
                    fontWeight="800"
                    fill={coal || isSel ? "#0D0F1A" : palette.amber}
                  >
                    {nodeShares[n.id] ?? 0}%
                  </text>
                </g>
              );
            })}

            {/* etykiety z liniami prowadzącymi */}
            {nodes.map((n) => {
              const p = pos[n.id];
              if (!p) return null;
              const right = p.x < W / 2;
              const lx = right ? p.x + 32 : p.x - 32;
              const anchor = right ? "start" : "end";
              return (
                <g key={n.id + "-lbl"}>
                  <line
                    x1={p.x + (right ? 22 : -22)}
                    y1={p.y}
                    x2={lx}
                    y2={p.y}
                    stroke={palette.muted}
                    strokeOpacity={0.5}
                    strokeWidth={1}
                  />
                  <text
                    x={lx}
                    y={p.y + 4}
                    textAnchor={anchor}
                    fontSize="14"
                    fontWeight="700"
                    fill="#F4F6FF"
                  >
                    {n.id}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Legenda i info */}
          <div className="pointer-events-none absolute bottom-3 left-4 flex flex-col gap-1 rounded-xl bg-black/30 px-3 py-2 text-[11px] text-[color:var(--muted)] backdrop-blur-sm">
            <span className="flex items-center gap-2">
              <span
                className="legend-dot"
                style={{ background: palette.violet }}
              />{" "}
              koalicja 15 X
            </span>
            <span className="flex items-center gap-2">
              <span
                className="legend-dot"
                style={{
                  background: palette.surface,
                  border: `2px solid ${palette.amber}`,
                }}
              />{" "}
              poza koalicją
            </span>
            <span className="flex items-center gap-2">
              <span
                className="legend-line"
                style={{ background: palette.mint }}
              />{" "}
              blisko (sim ≥ 0.8)
            </span>
            <span className="flex items-center gap-2">
              <span
                className="legend-line"
                style={{ background: palette.amber }}
              />{" "}
              średnio
            </span>
            <span className="flex items-center gap-2">
              <span
                className="legend-line"
                style={{ background: palette.muted }}
              />{" "}
              daleko
            </span>
          </div>
        </div>

        {/* Panel szczegółów */}
        <aside className="detail-card" style={{ minHeight: 560 }}>
          {!selected ? (
            <>
              <div className="mb-2 text-2xl font-extrabold tracking-tight">
                Wybierz dowolne ugrupowanie
              </div>
              <p className="text-sm leading-relaxed text-[color:var(--muted)]">
                Zobacz profil, opis oraz pełny ranking zgodności w głosowaniach
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                {nodes.map((n) => (
                  <button
                    key={n.id}
                    className="value-pill"
                    onClick={() => setSelected(n.id)}
                  >
                    {n.id}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-4">
              <div>
                <div className="card-kicker" style={{ color: palette.pink }}>
                  {getPartyProfile(selected)}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-3xl font-black tracking-tight">
                    {selected}
                  </span>
                  <span
                    className="rounded-lg px-3 py-1 text-xl font-black"
                    style={{
                      background: "rgba(47,214,180,0.15)",
                      color: palette.mint,
                    }}
                  >
                    {nodeShares[selected] ?? 0}% ZA
                  </span>
                </div>
              </div>

              <p
                className="text-sm leading-relaxed text-[color:var(--muted)]"
                style={{ maxHeight: 150, overflow: "auto" }}
              >
                {showFull
                  ? getPartyDescription(selected)
                  : getPartyProfile(selected)}
              </p>
              <button
                className="btn w-fit"
                onClick={() => setShowFull(!showFull)}
              >
                {showFull ? "Pokaż tylko profil" : "Pokaż pełny opis"}
              </button>

              <div className="h-px bg-[color:var(--border)]" />

              <div>
                <div className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[color:var(--muted)]">
                  Zgodność z partiami
                </div>
                <div className="flex flex-col gap-2.5">
                  {rels.map((e, i) => (
                    <RelationRow
                      key={i}
                      label={otherId(e)}
                      sim={e.similarity}
                      color={
                        e.similarity >= 0.8
                          ? palette.mint
                          : e.similarity >= 0.65
                          ? palette.amber
                          : palette.red
                      }
                    />
                  ))}
                  {rels.length === 0 && (
                    <EmptyRow text="brak relacji w tej kategorii" />
                  )}
                </div>
              </div>

              <button
                className="mt-auto text-xs text-[color:var(--muted)] hover:text-[color:var(--text)]"
                onClick={() => setSelected(null)}
              >
                ← wróć do wyboru partii
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function RelationRow({
  label,
  sim,
  color,
}: {
  label: string;
  sim: number;
  color: string;
}) {
  const widthPct = Math.round(sim * 100);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-sm">
        <span className="font-bold text-[color:var(--text)]">{label}</span>
        <span className="font-semibold" style={{ color }}>
          {sim.toFixed(2)}
        </span>
      </div>
      <div
        className="h-[6px] w-full overflow-hidden rounded-full"
        style={{ background: palette.surface }}
      >
        <div
          className="h-full rounded-full"
          style={{ width: `${widthPct}%`, background: color }}
        />
      </div>
    </div>
  );
}

function EmptyRow({ text }: { text: string }) {
  return <div className="text-xs text-[color:var(--muted)]">{text}</div>;
}