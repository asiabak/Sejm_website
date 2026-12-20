"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, MapContainer } from "react-leaflet";
import type { Feature, FeatureCollection } from "geojson";
import type { GeoJSON as LeafletGeoJSON, Layer, PathOptions } from "leaflet";
import "leaflet/dist/leaflet.css";

import mapaGminyRaw from "@/lib/data/mapa_gminy.json";
import gminyGeoRaw from "@/lib/data/gminy_geo.json";

interface Gmina {
  Nazwa: string;
  ludnosc_ogolem: number;
  zwyciezca: string;
  zwyciezca_pct: number;
  komitety?: Record<string, number>;
  [key: string]: unknown;
}

const DATA = mapaGminyRaw as unknown as Record<string, Gmina>;
const GEO = gminyGeoRaw as unknown as FeatureCollection;

const REAL_AGES = [
  "18_24",
  "25_34",
  "35_44",
  "45_54",
  "55_64",
  "65_plus",
] as const;

const AGES = [
  ["all", "Wszystkie"],
  ["18_24", "18–24"],
  ["25_34", "25–34"],
  ["35_44", "35–44"],
  ["45_54", "45–54"],
  ["55_64", "55–64"],
  ["65_plus", "65+"],
] as const;

const SEXES = [
  ["ogol", "Wszyscy"],
  ["kobiety", "Kobiety"],
  ["mezczyzni", "Mężczyźni"],
] as const;

const SCOPES = [
  [100, "Wszystkie"],
  [50, "Górne 50%"],
  [25, "Górne 25%"],
  [10, "Górne 10%"],
] as const;

// light = niższy wynik (jaśniejszy odcień), dark = wyższy wynik (ciemniejszy odcień)
const PARTIES = [
  {
    name: "PiS",
    match: "SPRAWIEDLIWOŚĆ",
    color: "#3b82f6",
    light: "#93c5fd",
    dark: "#1e3a8a",
  },
  {
    name: "KO",
    match: "KOALICJA OBYWATELSKA",
    color: "#f97316",
    light: "#fdba74",
    dark: "#7c2d12",
  },
  {
    name: "Trzecia Droga",
    match: "TRZECIA DROGA",
    color: "#eab308",
    light: "#fde047",
    dark: "#713f12",
  },
  {
    name: "Lewica",
    match: "LEWICA",
    color: "#f43f5e",
    light: "#fda4af",
    dark: "#881337",
  },
  {
    name: "Konfederacja",
    match: "KONFEDERACJA",
    color: "#94a3b8",
    light: "#f1f5f9",
    dark: "#334155",
  },
  {
    name: "Mniejszość Niemiecka",
    match: "MNIEJSZOŚĆ NIEMIECKA",
    color: "#10b981",
    light: "#6ee7b7",
    dark: "#064e3b",
  },
];

const shortName = (full: string) =>
  PARTIES.find((p) => p.name === full || full.toUpperCase().includes(p.match))
    ?.name ?? full;

const colorOf = (name: string) =>
  PARTIES.find((p) => p.name === name)?.color ?? "#64748b";

function getGroupShare(g: Gmina, age: string, sex: string): number {
  if (age !== "all") {
    const val = Number(g[`udzial_${age}_${sex}_pct`]);
    return Number.isFinite(val) ? val : 0;
  }
  return REAL_AGES.reduce((sum, a) => {
    const val = Number(g[`udzial_${a}_${sex}_pct`]);
    return sum + (Number.isFinite(val) ? val : 0);
  }, 0);
}

function mixHex(hexA: string, hexB: string, t: number): string {
  const c = Math.max(0, Math.min(1, t));
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(
    ((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * c
  );
  const g = Math.round(
    ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * c
  );
  const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * c);
  return `#${[r, g, bl].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

function getPartyScaleColor(
  partyName: string,
  pct: number,
  minPct: number,
  maxPct: number
): string {
  const meta = PARTIES.find((p) => p.name === partyName);
  if (!meta) return "#64748b";
  if (maxPct <= minPct) return meta.color;
  const ratio = Math.max(0, Math.min(1, (pct - minPct) / (maxPct - minPct)));
  if (ratio < 0.5) {
    return mixHex(meta.light, meta.color, ratio * 2);
  }
  return mixHex(meta.color, meta.dark, (ratio - 0.5) * 2);
}

function supportOf(g: Gmina, party: string): number | null {
  const hit = Object.entries(g.komitety ?? {}).find(
    ([k]) => shortName(k) === party
  );
  return hit ? Number(hit[1]) : null;
}

const HAS_ALL_RESULTS =
  Object.keys(DATA).length > 0 &&
  Object.values(DATA).every((g) => Boolean(g.komitety));

const terytOf = (f?: Feature) => {
  const p = f?.properties ?? {};
  const raw =
    p.TERYT ??
    p.teryt ??
    p.TERYT_Gminy ??
    p.JPT_KOD_JE ??
    p.kod ??
    p.Kod;
  return String(raw ?? "")
    .trim()
    .replace(/\.0$/, "")
    .slice(0, 6)
    .padStart(6, "0");
};

const fmt = (n: number, d = 1) =>
  n.toLocaleString("pl-PL", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });

function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-bold uppercase tracking-wider text-[color:var(--muted)]">
        {label}
      </legend>
      <div className="inline-flex flex-wrap gap-1 rounded-xl border border-[color:var(--border)] bg-black/25 p-1">
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === value}
            onClick={() => onChange(v)}
            className={`rounded-lg px-3 py-1.5 text-sm transition ${
              v === value
                ? "bg-[color:var(--surfaceHover)] font-semibold text-[color:var(--text)] shadow-sm ring-1 ring-white/15"
                : "text-[color:var(--muted)] hover:bg-white/[0.04] hover:text-[color:var(--text)]"
            }`}
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default function DemographicMapView() {
  const [mounted, setMounted] = useState(false);
  const [mountKey, setMountKey] = useState(0);

  // Leaflet/MapContainer nie czyści się dobrze przy ponownym wejściu przez
  // nawigację client-side (biały ekran). Montujemy mapę dopiero po pełnym
  // załadowaniu klienta i wymuszamy świeży mount przy każdym wejściu.
  useEffect(() => {
    setMountKey((k) => k + 1);
    setMounted(true);
  }, []);

  const [sex, setSex] = useState<string>("ogol");
  const [age, setAge] = useState<string>("18_24");
  const [scope, setScope] = useState<number>(25);
  const [view, setView] = useState<string>("winner");
  const layerRef = useRef<LeafletGeoJSON | null>(null);

  const sexLabel = SEXES.find((s) => s[0] === sex)![1];
  const ageLabel = AGES.find((a) => a[0] === age)![1];
  const groupLabel =
    age === "all" ? sexLabel : `${sexLabel}, ${ageLabel} lat`;

  const stats = useMemo(() => {
    const all = Object.values(DATA);
    if (all.length === 0) {
      return {
        threshold: 0,
        avgSelected: 0,
        avgNational: 0,
        rows: [],
        viewMin: 0,
        viewMax: 60,
      };
    }

    const sorted = all
      .map((g) => getGroupShare(g, age, sex))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => b - a);

    const idx = Math.max(
      0,
      Math.min(sorted.length - 1, Math.ceil((sorted.length * scope) / 100) - 1)
    );
    const threshold = sorted[idx] ?? 0;
    const selected = all.filter((g) => getGroupShare(g, age, sex) >= threshold);

    const avgSelected =
      selected.length > 0
        ? selected.reduce((s, g) => s + getGroupShare(g, age, sex), 0) /
          selected.length
        : 0;
    const avgNational =
      all.length > 0
        ? all.reduce((s, g) => s + getGroupShare(g, age, sex), 0) / all.length
        : 0;

    let viewMin = 0;
    let viewMax = 60;
    if (view !== "winner") {
      const vals = all
        .map((g) => supportOf(g, view))
        .filter((v): v is number => v !== null && Number.isFinite(v))
        .sort((a, b) => a - b);
      if (vals.length > 0) {
        viewMin = vals[Math.floor(vals.length * 0.05)] ?? vals[0];
        viewMax = vals[Math.floor(vals.length * 0.95)] ?? vals[vals.length - 1];
      }
    }

    const winShare = (list: Gmina[], party: string) =>
      (100 * list.filter((g) => shortName(g.zwyciezca) === party).length) /
      (list.length || 1);

    const rows = PARTIES.map(({ name }) => {
      let sum = 0;
      let weight = 0;
      for (const g of selected) {
        const s = supportOf(g, name);
        if (s === null) continue;
        const share = getGroupShare(g, age, sex);
        const w = Number(g.ludnosc_ogolem || 0) * share;
        sum += s * w;
        weight += w;
      }
      return {
        name,
        share: winShare(selected, name),
        national: winShare(all, name),
        support: weight ? sum / weight : null,
      };
    })
      .filter((r) => (HAS_ALL_RESULTS ? r.support !== null : r.national > 0))
      .sort((a, b) =>
        HAS_ALL_RESULTS ? b.support! - a.support! : b.share - a.share
      );

    return {
      threshold,
      avgSelected,
      avgNational,
      rows,
      viewMin,
      viewMax,
    };
  }, [age, sex, scope, view]);

  const latestRef = useRef({
    age,
    sex,
    scope,
    view,
    groupLabel,
    threshold: stats.threshold,
    viewMin: stats.viewMin,
    viewMax: stats.viewMax,
  });
  latestRef.current = {
    age,
    sex,
    scope,
    view,
    groupLabel,
    threshold: stats.threshold,
    viewMin: stats.viewMin,
    viewMax: stats.viewMax,
  };

  const style = (f?: Feature): PathOptions => {
    const {
      age: curAge,
      sex: curSex,
      view: curView,
      threshold,
      viewMin,
      viewMax,
    } = latestRef.current;
    const g = DATA[terytOf(f)];
    if (!g || getGroupShare(g, curAge, curSex) < threshold) {
      return {
        fillColor: "#1b2036",
        fillOpacity: 0.75,
        color: "#2c3456",
        weight: 0.35,
      };
    }

    if (curView === "winner") {
      const party = shortName(g.zwyciezca);
      return {
        fillColor: colorOf(party),
        fillOpacity: 0.88,
        color: "#0d0f1a",
        weight: 0.45,
      };
    }

    const pct = supportOf(g, curView) ?? 0;
    return {
      fillColor: getPartyScaleColor(curView, pct, viewMin, viewMax),
      fillOpacity: 0.92,
      color: "#0d0f1a",
      weight: 0.45,
    };
  };

  const tooltip = (teryt: string) => {
    const { age: curAge, sex: curSex, groupLabel: curGroup } = latestRef.current;
    const g = DATA[teryt];
    const results = g.komitety
      ? Object.entries(g.komitety)
          .sort((a, b) => Number(b[1]) - Number(a[1]))
          .slice(0, 5)
          .map(([k, v]) => `${shortName(k)}: <b>${fmt(Number(v))}%</b>`)
          .join("<br/>")
      : `Wygrywa ${shortName(g.zwyciezca)}: <b>${fmt(Number(g.zwyciezca_pct))}%</b>`;
    return `<b>${g.Nazwa}</b><br/>${curGroup}: ${fmt(getGroupShare(g, curAge, curSex))}% mieszkańców<br/>${results}`;
  };

  const tooltipRef = useRef(tooltip);
  tooltipRef.current = tooltip;

  useEffect(() => {
    layerRef.current?.setStyle(style);
  }, [age, sex, scope, view, stats.threshold, stats.viewMin, stats.viewMax]);

  const onEachFeature = (f: Feature, layer: Layer) => {
    const teryt = terytOf(f);
    if (DATA[teryt]) {
      layer.bindTooltip(() => tooltipRef.current(teryt), { sticky: true });
    }
  };

  const legendStart =
    view === "winner"
      ? "#f8fafc"
      : getPartyScaleColor(view, stats.viewMin, stats.viewMin, stats.viewMax);
  const legendMid =
    view === "winner"
      ? "#64748b"
      : getPartyScaleColor(
          view,
          (stats.viewMin + stats.viewMax) / 2,
          stats.viewMin,
          stats.viewMax
        );
  const legendEnd =
    view === "winner"
      ? "#1e293b"
      : getPartyScaleColor(view, stats.viewMax, stats.viewMin, stats.viewMax);

  const avgDiff = stats.avgSelected - stats.avgNational;

  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-5 px-6 pb-20 pt-4 text-[color:var(--text)]">
      <header>
        <h1 className="text-2xl font-black tracking-tight text-[color:var(--text)]">
          Jak głosują gminy?
        </h1>
        <p className="mt-1 text-sm text-[color:var(--muted)]">
          Wybierz grupę, a mapa zostawi gminy, w których stanowi ona
          największą część mieszkańców.
        </p>
      </header>

      <div className="flex flex-wrap gap-x-6 gap-y-4 rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface)] p-4">
        <Segmented
          label="Płeć"
          options={SEXES}
          value={sex}
          onChange={setSex}
        />
        <Segmented label="Wiek" options={AGES} value={age} onChange={setAge} />
        <Segmented
          label="Gminy z największym udziałem grupy"
          options={SCOPES}
          value={scope}
          onChange={setScope}
        />
        {HAS_ALL_RESULTS && (
          <Segmented
            label="Kolor mapy"
            options={[
              ["winner", "Zwycięzca"],
              ...PARTIES.slice(0, 5).map((p) => [p.name, p.name] as const),
            ]}
            value={view}
            onChange={setView}
          />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-2.5">
          <div className="h-[600px] overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface)]">
            {mounted && (
              <MapContainer
                key={mountKey}
                center={[52.07, 19.48]}
                zoom={6}
                preferCanvas
                className="h-full w-full !bg-[#0e1222]"
              >
                <GeoJSON
                  ref={layerRef}
                  data={GEO}
                  style={style}
                  onEachFeature={onEachFeature}
                />
              </MapContainer>
            )}
          </div>

          {HAS_ALL_RESULTS && view !== "winner" && (
            <div className="flex items-center gap-3 rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface)] px-4 py-3 text-xs text-[color:var(--muted)]">
              <span className="whitespace-nowrap font-semibold text-[color:var(--text)]">
                {view}: niższy wynik ({fmt(stats.viewMin)}%)
              </span>
              <div
                className="h-3.5 flex-1 rounded-full border border-white/10"
                style={{
                  background: `linear-gradient(90deg, ${legendStart} 0%, ${legendMid} 50%, ${legendEnd} 100%)`,
                }}
              />
              <span className="whitespace-nowrap font-semibold text-[color:var(--text)]">
                wyższy wynik ({fmt(stats.viewMax)}%)
              </span>
            </div>
          )}
        </div>

        <aside className="space-y-4 rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface)] p-5">
          <div>
            <h2 className="text-base font-extrabold text-[color:var(--text)]">
              {groupLabel}
            </h2>
          </div>

          {/* Średni udział grupy — w tych gminach vs cały kraj */}
          <div className="rounded-xl border border-[color:var(--border)] bg-black/25 p-3">
            <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[color:var(--muted)]">
              <span>Średni udział grupy</span>
              {scope < 100 && avgDiff > 0 && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-extrabold text-emerald-400">
                  +{fmt(avgDiff)} pp
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] text-[color:var(--muted)]">
                  Wybrane gminy
                </div>
                <div className="text-lg font-extrabold text-[color:var(--text)]">
                  {fmt(stats.avgSelected)}%
                </div>
              </div>
              <div className="border-l border-[color:var(--border)] pl-3">
                <div className="text-[11px] text-[color:var(--muted)]">
                  Cały kraj
                </div>
                <div className="text-lg font-bold text-[color:var(--muted)]">
                  {fmt(stats.avgNational)}%
                </div>
              </div>
            </div>
          </div>

          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[color:var(--muted)]">
            {HAS_ALL_RESULTS
              ? "Średnie poparcie w tych gminach"
              : "W ilu z tych gmin partia wygrała"}
          </h3>
          <ul className="space-y-3">
            {stats.rows.map((r) => {
              const value = HAS_ALL_RESULTS ? r.support! : r.share;
              return (
                <li key={r.name} className="text-sm">
                  <div className="mb-1 flex justify-between">
                    <span className="font-medium text-[color:var(--text)]">
                      {r.name}
                    </span>
                    <b className="text-[color:var(--text)]">{fmt(value)}%</b>
                  </div>
                  <div className="h-2 rounded-full bg-white/10">
                    <div
                      className="h-2 rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(0, value))}%`,
                        background: colorOf(r.name),
                      }}
                    />
                  </div>
                  {!HAS_ALL_RESULTS && (
                    <span className="mt-0.5 block text-xs text-[color:var(--muted)]">
                      w całym kraju: {fmt(r.national)}%
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="border-t border-[color:var(--border)] pt-3 text-xs leading-relaxed text-[color:var(--muted)]">
            Im ciemniejszy kolor, tym wyższy wynik w danej gminie. Gminy poza
            filtrem są wygaszone. To wyniki całych gmin, a nie głosy samej
            wybranej grupy.
          </p>
        </aside>
      </div>
    </div>
  );
}