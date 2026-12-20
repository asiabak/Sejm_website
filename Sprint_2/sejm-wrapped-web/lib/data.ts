/**
 * Warstwa danych — ładuje JSON-y z katalogu /lib/data i udostępnia
 * typowane akcesory + silnik wniosków przepisany 1:1 z wersji Python/Tkinter.
 */
import analysisRaw from "./data/analiza_pelna.json";
import graphRaw from "./data/graph_data.json";
import partyDescRaw from "./data/opisy_partii_clean.json";
import topicSummaryRaw from "./data/opisy_tematow_llm.json";
import topicVotingsRaw from "./data/tematy_opisy.json";

export const DEFAULT_COALITION = ["KO", "Lewica", "PSL", "PSL-TD", "Polska2050"];

export const PALETTE = {
  bg: "#0D0F1A",
  surface: "#161A2C",
  surfaceAlt: "#1D2238",
  surfaceHover: "#242A44",
  border: "#262D48",
  text: "#F4F6FF",
  muted: "#8F98BF",
  pink: "#FF5C8A",
  violet: "#7C6BFF",
  mint: "#2FD6B4",
  amber: "#F6B94E",
  red: "#FF5E6C",
  blue: "#5B9BFF",
} as const;

// ---------------------------------------------------------------------------
// Typy danych (odpowiadają strukturze JSON-ów)
// ---------------------------------------------------------------------------
export interface PartyStats {
  za: number;
  przeciw: number;
  wstrzymanie: number;
  nieobecni?: number;
}
export interface GraphNode {
  id: string;
  label?: string;
  stats?: Partial<PartyStats>;
  shares?: { za?: number; przeciw?: number; wstrzymanie?: number };
  sampleSize?: number;
}
export interface GraphEdge {
  source: string;
  target: string;
  similarity: number;
  distance: number;
  baselineSimilarity?: number;
  similarityDelta?: number;
  distanceDelta?: number;
  relation?: string;
  isUnofficialCoalition?: boolean;
}
export interface CategoryGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
export interface WrappedHighlights {
  headline_stat?: Record<string, unknown>;
  superlatives?: Record<string, unknown>;
  coalition_15_oct_summary?: Record<string, unknown>;
  surprise_topic_coalitions?: Array<Record<string, unknown>>;
  most_polarizing_categories?: Array<Record<string, unknown>>;
  closest_pairs_by_distance?: Array<Record<string, unknown>>;
  farthest_pairs_by_distance?: Array<Record<string, unknown>>;
  unexpected_topic_splits?: Array<Record<string, unknown>>;
  most_crossover_votings?: Array<Record<string, unknown>>;
}

// akcesor typów z surowych obiektów
type AnyRec = Record<string, unknown>;
const num = (v: unknown, d = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const str = (v: unknown): string => (v == null ? "" : String(v));
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// ---------------------------------------------------------------------------
// Koalicja 15 X
// ---------------------------------------------------------------------------
const coalitionRaw = (analysisRaw.coalition_15_oct ?? {}) as AnyRec;
export function getCoalitionMembers(): Set<string> {
  const matched = coalitionRaw.matched_parties;
  const configured = coalitionRaw.configured_members;
  const members = Array.isArray(matched)
    ? matched
    : Array.isArray(configured)
      ? configured
      : DEFAULT_COALITION;
  return new Set(members.filter(Boolean).map((m) => String(m).trim().toLowerCase()));
}

export function inCoalition(party: string): boolean {
  return getCoalitionMembers().has(String(party).trim().toLowerCase());
}

// ---------------------------------------------------------------------------
// Opisy partii + klasyfikator profilu ideowego (port _extract_profile/_fallback)
// ---------------------------------------------------------------------------
const PARTY_KEY_MAP: Record<string, string> = {
  PiS: "PIS",
  Konfederacja_KP: "KONFEDERACJA",
  Konfederacja: "KONFEDERACJA",
  KO: "KO",
  Lewica: "LEWICA",
  PSL: "PSL",
  "PSL-TD": "PSL",
  Polska2050: "POLSKA2050",
  "Polska 2050": "POLSKA2050",
  Razem: "RAZEM",
  "niez.": "NIEZRZESZENI",
  Niezrzeszeni: "NIEZRZESZENI",
  RozwojPlus: "ROZWOJPLUS",
  Rozwoj_plus: "ROZWOJPLUS",
};

const partyDescs = partyDescRaw as Record<string, { opis?: string; src?: string[] }>;

export function getPartyDescription(party: string): string {
  if (!party) return "";
  const candidates = [party, PARTY_KEY_MAP[party] ?? "", party.toUpperCase(), party.toLowerCase()];
  const reverseMap = Object.fromEntries(
    Object.entries(PARTY_KEY_MAP).map(([k, v]) => [v.toLowerCase(), k]),
  );
  if (reverseMap[party.toLowerCase()]) candidates.push(reverseMap[party.toLowerCase()]);

  const lowerIndex: Record<string, string> = {};
  for (const k of Object.keys(partyDescs)) lowerIndex[k.toLowerCase()] = k;

  for (const cand of candidates) {
    if (!cand) continue;
    if (partyDescs[cand]) {
      const d = (partyDescs[cand].opis ?? "").trim();
      if (d) return d;
    }
    const lk = lowerIndex[cand.toLowerCase()];
    if (lk) {
      const d = (partyDescs[lk].opis ?? "").trim();
      if (d) return d;
    }
  }
  return "Brak szczegółowego opisu ugrupowania w pliku opisów.";
}

const PROFILE_PATTERNS: Array<[RegExp, string]> = [
  [/skrajnie prawicow/i, "SKRAJNA PRAWICA"],
  [/centroprawicow|chrześcijańsko-demokratyczn|chadeck/i, "CENTRUM / PRAWICA"],
  [/centrolewicow/i, "CENTRUM / LEWICA"],
  [/lewicow|socjaldemokrat|demokratyczno-socjalistyczn|socjalistyczn|progresyw/i, "LEWICA"],
  [/prawicow|konserwatywn|tradycjonalistyczn|narodow/i, "PRAWICA"],
  [/wolnorynk|liberaln|wolnościow|socjalliberaln/i, "LIBERALNA / WOLNOŚCIOWA"],
  [/centrow|środka/i, "CENTRUM"],
];

export function extractProfile(desc: string): string {
  for (const [re, label] of PROFILE_PATTERNS) {
    if (re.test(desc)) return label;
  }
  return "";
}

export function fallbackProfile(party: string): string {
  const low = party.toLowerCase();
  if (low.includes("konfederacja_kp") || low.includes("koron")) return "SKRAJNA PRAWICA";
  if (low.includes("konfederacja")) return "PRAWICA / WOLNOŚCIOWA";
  if (low.includes("lewica") || low.includes("razem")) return "LEWICA";
  if (low.includes("pis")) return "PRAWICA";
  if (low.includes("psl") || low.includes("polska2050")) return "CENTRUM / CHADECJA";
  if (low === "ko") return "CENTRUM / LIBERALNA";
  if (low.includes("niez")) return "NIEZRZESZENI";
  return "KLUB PARLAMENTARNY";
}

export function getPartyProfile(party: string): string {
  // twardy wyjątek: KO jest ugrupowaniem centrowo-liberalnym, a nie lewicowym
  // (opis zawiera słowa typu „progresywny", które błędnie odczytywał klasyfikator)
  if (String(party).trim().toUpperCase() === "KO") return "CENTRUM";
  const desc = getPartyDescription(party);
  if (!desc || desc.startsWith("Brak szczegółowego")) return fallbackProfile(party);
  return extractProfile(desc) || fallbackProfile(party);
}

// ---------------------------------------------------------------------------
// Akcesory grafowe
// ---------------------------------------------------------------------------
type GraphByCategory = Record<string, CategoryGraph>;
const graphData = graphRaw as unknown as {
  categories?: string[];
  graphByCategory: GraphByCategory;
};

export function graphCategories(): string[] {
  return graphData.categories ?? Object.keys(graphData.graphByCategory ?? {});
}
export function edgesForCat(cat: string): GraphEdge[] {
  return (graphData.graphByCategory[cat] ?? { edges: [] }).edges ?? [];
}
export function nodesForCat(cat: string): GraphNode[] {
  return (graphData.graphByCategory[cat] ?? { nodes: [] }).nodes ?? [];
}
export function pairSim(cat: string, a: string, b: string): number | null {
  for (const e of edgesForCat(cat)) {
    if (new Set([e.source, e.target]).size === 2 && setEq([e.source, e.target], [a, b])) {
      return e.similarity;
    }
  }
  return null;
}
function setEq(x: string[], y: string[]): boolean {
  const s = new Set(y);
  return x.length === s.size && x.every((v) => s.has(v));
}
export function allParties(): string[] {
  const pa = (analysisRaw.party_analysis ?? {}) as AnyRec;
  const att = (pa.party_attendance ?? {}) as AnyRec;
  const keys = Object.keys(att);
  if (keys.length) return keys.sort();
  return nodesForCat("ALL")
    .map((n) => String(n.id))
    .sort();
}

// ---------------------------------------------------------------------------
// Silnik wniosków — port _compute_wrapped_sections()
// ---------------------------------------------------------------------------
export interface InsightCard {
  kicker: string;
  head: string;
  body: string;
  accent: string;
  bigNum?: string;
}
export interface InsightSection {
  title: string;
  accent: string;
  cards: InsightCard[];
}

const wrapped = (analysisRaw.wrapped_highlights ?? {}) as WrappedHighlights;
const hl = (wrapped.headline_stat ?? {}) as AnyRec;
const sup = (wrapped.superlatives ?? {}) as AnyRec;
const cohSum = (wrapped.coalition_15_oct_summary ?? {}) as AnyRec;
const paAll = (analysisRaw.party_analysis ?? {}) as AnyRec;
const partyAtt = (paAll.party_attendance ?? {}) as AnyRec;
const abst = (paAll.abstention_summary ?? {}) as AnyRec;
const membersBreakdown = (coalitionRaw.members_breakdown ?? {}) as AnyRec;

export function computeWrappedSections(): InsightSection[] {
  const sections: InsightSection[] = [];

  // 0. Górny rząd najważniejszych liczb
  const hero: InsightCard[] = [];
  const mf = (sup.most_for ?? {}) as AnyRec;
  if (mf.party) {
    hero.push({
      kicker: "Najczęściej ZA",
      head: `${mf.party} · ${mf.pct_za}%`,
      body: `${getPartyProfile(String(mf.party))} · lider poparcia projektów`,
      accent: PALETTE.mint,
    });
  }
  const mc = (sup.most_against ?? {}) as AnyRec;
  if (mc.party) {
    hero.push({
      kicker: "Najczęściej PRZECIW",
      head: `${mc.party} · ${mc.pct_przeciw}%`,
      body: `${getPartyProfile(String(mc.party))} · hamulec izby`,
      accent: PALETTE.red,
    });
  }
  const ma = (sup.most_abstaining ?? {}) as AnyRec;
  if (ma.party) {
    hero.push({
      kicker: "Najwięcej wstrzymań",
      head: `${ma.party} · ${ma.pct_wstrzymanie}%`,
      body: `${getPartyProfile(String(ma.party))} · najczęściej unika jednoznacznego głosu`,
      accent: PALETTE.amber,
    });
  }
  if (Object.keys(cohSum).length) {
    hero.push({
      kicker: "Koalicja 15 X · wyłomy",
      head: `${cohSum.split_or_rebel_votings_count ?? 0} rozjazdów`,
      body: `Zgodność głosów ZA: ${cohSum.pct_za ?? 0}% jednomyślne głosowania: ${cohSum.unanimous_za_pct ?? 0}%`,
      accent: PALETTE.pink,
    });
  } else if (hl.top_category) {
    hero.push({
      kicker: "Dominujący temat",
      head: String(hl.top_category),
      body: `${hl.top_category_count ?? 0} głosowań w tej kategorii.`,
      accent: PALETTE.violet,
    });
  }
  if (hero.length) sections.push({ title: "", accent: PALETTE.pink, cards: hero.slice(0, 4) });

  // 2. Tematy, które dzielą izbę
  const pol: InsightCard[] = [];
  for (const item of (wrapped.most_polarizing_categories ?? []).slice(0, 4)) {
    pol.push({
      kicker: str(item.category),
      bigNum: `${num(item.pct_za_spread)}`,
      head: "pkt polaryzacji",
      body: `rozpiętość % głosów ZA (${Math.round(num(item.min_pct_za))}% ↔ ${Math.round(num(item.max_pct_za))}%)`,
      accent: PALETTE.amber,
    });
  }
  if (pol.length) sections.push({ title: "Tematy, które dzielą izbę", accent: PALETTE.pink, cards: pol });

  // 3. Najbliżej i najdalej od siebie
  const pairs: InsightCard[] = [];
  for (const item of (wrapped.closest_pairs_by_distance ?? []).slice(0, 2)) {
    const p = arr(item.pair);
    if (p.length >= 2) {
      const pct = Math.round(num(item.similarity) * 100);
      pairs.push({
        kicker: `${item.category} · najbliżej`,
        head: `${p[0]} ↔ ${p[1]}`,
        body: `Zgodność głosowań: ${pct}%`,
        accent: PALETTE.mint,
      });
    }
  }
  for (const item of (wrapped.farthest_pairs_by_distance ?? []).slice(0, 2)) {
    const p = arr(item.pair);
    if (p.length >= 2) {
      const pct = Math.round(num(item.similarity) * 100);
      pairs.push({
        kicker: `${item.category} · najdalej`,
        head: `${p[0]} ↔ ${p[1]}`,
        body: `Zgodność głosowań: ${pct}%`,
        accent: PALETTE.red,
      });
    }
  }
  if (pairs.length) {
    sections.push({
      title: "Najbliżej i najdalej od siebie",
      accent: PALETTE.violet,
      cards: pairs,
    });
  }

  // 4. Aktywność i jedność w głosowaniach
  const club: InsightCard[] = [];
  if (Object.keys(membersBreakdown).length) {
    const entries = Object.entries(membersBreakdown).map(([k, v]) => [k, v as AnyRec] as const);
    const [topRebel, rInfo] = entries.reduce((a, b) =>
      num(b[1].rebel_votings_count) > num(a[1].rebel_votings_count) ? b : a,
    );
    const rebelCount = num(rInfo.rebel_votings_count);
    const rebelLabel = rebelCount === 1 ? "1 głosowanie" : `${rebelCount} głosowań`;
    club.push({
      kicker: "Zerwanie wspólnego frontu",
      head: `${topRebel} · ${rebelLabel}`,
      body: "poza szykiem koalicji 15 X",
      accent: PALETTE.pink,
    });
  }
  if (Object.keys(partyAtt).length) {
    const attEntries = Object.entries(partyAtt).map(([k, v]) => [k, v as AnyRec] as const);
    const top = attEntries.reduce((a, b) =>
      num(b[1].attendance_pct) > num(a[1].attendance_pct) ? b : a,
    );
    const low = attEntries.reduce((a, b) =>
      num(b[1].attendance_pct) < num(a[1].attendance_pct) ? b : a,
    );
    club.push({
      kicker: "Najwyższa frekwencja",
      head: `${top[0]} · ${top[1].attendance_pct}%`,
      body: `${getPartyProfile(top[0])} · najrzadziej opuszcza głosowania`,
      accent: PALETTE.mint,
    });
    club.push({
      kicker: "Najniższa frekwencja",
      head: `${low[0]} · ${low[1].attendance_pct}%`,
      body: `${getPartyProfile(low[0])} · najwięcej nieobecności`,
      accent: PALETTE.red,
    });
  }
  if (Object.keys(abst).length) {
    const abEntries = Object.entries(abst).map(([k, v]) => [k, v as AnyRec] as const);
    const low = abEntries.reduce((a, b) =>
      num(b[1].overall_pct_wstrzymanie) < num(a[1].overall_pct_wstrzymanie) ? b : a,
    );
    club.push({
      kicker: "Najmniej wstrzymań",
      head: `${low[0]} · ${low[1].overall_pct_wstrzymanie}%`,
      body: `${getPartyProfile(low[0])} · niemal zawsze zajmuje jasne stanowisko`,
      accent: PALETTE.blue,
    });
  }
  if (club.length) {
    sections.push({
      title: "Aktywność i jedność w głosowaniach",
      accent: PALETTE.mint,
      cards: club.slice(0, 4),
    });
  }

  if (!sections.length) {
    sections.push({
      title: "",
      accent: PALETTE.violet,
      cards: [
        {
          kicker: "Brak danych",
          head: "Wczytaj analiza_pelna.json",
          body: "Ustaw dane w katalogu /lib/data.",
          accent: PALETTE.violet,
        },
      ],
    });
  }
  return sections;
}

// ---------------------------------------------------------------------------
// Tematy — zestawienie widoku „Tematy" (ten sam format kart co zakładka 1)
// ---------------------------------------------------------------------------
export interface TopicCard {
  name: string;
  summary: string;
  votingsCount: number;
  closest: { a: string; b: string; sim: number };
  farthest: { a: string; b: string; sim: number };
  polarizing?: {
    spread: number;
    min: number;
    max: number;
    minParties?: string[];
    maxParties?: string[];
  };
}

const topicSummaries = topicSummaryRaw as Record<string, string>;
const topicVotings = topicVotingsRaw as Record<string, unknown[]>;

const polarizingMap = new Map<string, AnyRec>();
for (const item of arr(wrapped.most_polarizing_categories ?? [])) {
  const rec = item as AnyRec;
  polarizingMap.set(str(rec.category), rec);
}

export function computeTopics(): TopicCard[] {
  const out: TopicCard[] = [];
  for (const cat of Object.keys(graphData.graphByCategory ?? {})) {
    if (cat === "ALL") continue;
    const edges = edgesForCat(cat);
    const nodes = nodesForCat(cat);
    const votes: unknown[] = Array.isArray(topicVotings[cat])
      ? (topicVotings[cat] as unknown[])
      : [];
    let closest: TopicCard["closest"] | null = null;
    let farthest: TopicCard["farthest"] | null = null;
    if (edges.length) {
      const sorted = [...edges].sort((x, y) => y.similarity - x.similarity);
      const best = sorted[0];
      const worst = sorted[sorted.length - 1];
      closest = { a: best.source, b: best.target, sim: best.similarity };
      farthest = { a: worst.source, b: worst.target, sim: worst.similarity };
    }

    // Zbierz wszystkie partie z wynikiem równym min i max % ZA
    const nodesWithZa = nodes.filter((n) => typeof n.shares?.za === "number");
    let minParties: string[] | undefined;
    let maxParties: string[] | undefined;
    if (nodesWithZa.length >= 2) {
      const vals = nodesWithZa.map((n) => num(n.shares?.za));
      const minVal = Math.min(...vals);
      const maxVal = Math.max(...vals);

      minParties = nodesWithZa
        .filter((n) => Math.abs(num(n.shares?.za) - minVal) < 0.0001)
        .map((n) => String(n.label || n.id));
      maxParties = nodesWithZa
        .filter((n) => Math.abs(num(n.shares?.za) - maxVal) < 0.0001)
        .map((n) => String(n.label || n.id));
    }

    const pol = polarizingMap.get(cat);
    out.push({
      name: cat,
      summary: topicSummaries[cat] ?? "Brak zapisanego opisu LLM dla tego tematu.",
      votingsCount: votes.length,
      closest: closest ?? { a: "", b: "", sim: 0 },
      farthest: farthest ?? { a: "", b: "", sim: 0 },
      polarizing: pol
        ? {
            spread: num(pol.pct_za_spread),
            min: num(pol.min_pct_za),
            max: num(pol.max_pct_za),
            minParties: minParties ?? (str(pol.min_party) ? [str(pol.min_party)] : undefined),
            maxParties: maxParties ?? (str(pol.max_party) ? [str(pol.max_party)] : undefined),
          }
        : undefined,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "pl"));
}

// ---------------------------------------------------------------------------
// Czyszczenie nazw głosowań (port _clean_voting)
// ---------------------------------------------------------------------------
export function cleanVoting(raw: string): string {
  const m = /temat_projektu:\s*(.+?)\s*(?:\||$)/.exec(raw);
  if (m) return m[1].trim();
  const cleaned = raw
    .replace(/(?:temat_projektu|temat_glosowania|opis|typ_dokumentu):\s*/g, "")
    .replace(/\s*\|\s*/g, " — ")
    .trim();
  return cleaned || raw;
}

/** Krótkie podsumowania LLM (mapa temat → tekst). */
export const topicSummaryMap: Record<string, string> = topicSummaries;
/** Głosowania (mapa temat → lista surowych opisów). */
export const topicVotingsMap: Record<string, unknown[]> = topicVotings;

/** Profile partii do legendy / paska w grafie. */
export const partyProfileMap: Record<string, string> = {};
for (const p of allParties()) partyProfileMap[p] = getPartyProfile(p);