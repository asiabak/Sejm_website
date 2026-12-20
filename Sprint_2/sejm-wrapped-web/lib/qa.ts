/**
 * Warstwa RAG (server-only) — retrieval po głosowaniach końcowych nad ustawami
 * z rozbiciem głosów na partie. Ten moduł importują wyłącznie ścieżki serwerowe
 * (route handler), dzięki czemu duży plik `glosowania_koncowe.json` NIE trafia
 * do bundle'a przeglądarki.
 *
 * Źródła danych:
 *  - glosowania_koncowe.json — wszystkie końcowe głosowania nad ustawami
 *    (305) wraz z wynikami poszczególnych ugrupowań,
 *  - tematy_opisy.json — powiązanie głosowania (sklejony klucz) z tematem,
 *  - opisy_tematow_llm.json — podsumowania LLM dla każdego tematu.
 */
import finalVotingsRaw from "./data/glosowania_koncowe.json";
import topicVotingsRaw from "./data/tematy_opisy.json";
import topicSummaryRaw from "./data/opisy_tematow_llm.json";
import graphDataRaw from "./data/graph_data.json";

export interface PartyVote {
  ugrupowanie: string;
  klucz_opisu?: string;
  za: number;
  przeciw: number;
  wstrzymalo_sie: number;
  nie_glosowalo: number;
  liczba_poslow: number;
  procent_za: number;
  procent_przeciw: number;
  procent_wstrzymujacych: number;
  procent_nieglosujacych: number;
}

export interface SejmVoting {
  id: string;
  data: string;
  posiedzenie: number;
  numer_glosowania: number;
  temat_projektu: string;
  temat_glosowania: string;
  opis: string;
  typ_dokumentu: string;
  czy_uchwalono: boolean;
  pdf: string;
  sejm_razem: { za: number; przeciw: number; wstrzymalo_sie: number; nie_glosowalo: number };
  wyniki_ugrupowan: PartyVote[];
}

const finalVotings: SejmVoting[] = (finalVotingsRaw as unknown as SejmVoting[]).map((v) => ({
  ...v,
  wyniki_ugrupowan: Array.isArray(v.wyniki_ugrupowan) ? v.wyniki_ugrupowan : [],
}));

/** Buduje ten sam sklejony klucz, którym `tematy_opisy.json` wiąże głosowanie z tematem. */
function votingKey(v: { temat_projektu?: string | null; temat_glosowania?: string | null; opis?: string | null; typ_dokumentu?: string | null }): string {
  return `temat_projektu: ${v.temat_projektu ?? ""} | temat_glosowania: ${v.temat_glosowania ?? ""} | opis: ${v.opis ?? ""} | typ_dokumentu: ${v.typ_dokumentu ?? ""}`;
}

/** Mapa ID głosowania -> lista tematów. */
const votingTopicsMap: Record<string, string[]> = (() => {
  const keyToTopics: Record<string, string[]> = {};
  for (const [cat, list] of Object.entries(topicVotingsRaw as Record<string, string[]>)) {
    for (const s of list) (keyToTopics[s] ??= []).push(cat);
  }
  const map: Record<string, string[]> = {};
  for (const v of finalVotings) {
    const topics = keyToTopics[votingKey(v)] ?? [];
    if (topics.length) map[v.id] = Array.from(new Set(topics));
  }
  return map;
})();

const summaries = topicSummaryRaw as Record<string, string>;

export function topicsForVoting(id: string): string[] {
  return votingTopicsMap[id] ?? [];
}

export function topicSummary(topic: string): string {
  return summaries[topic] ?? "Brak zapisanego opisu.";
}

export function allTopics(): string[] {
  return Array.from(new Set(Object.values(votingTopicsMap).flat())).sort((a, b) => a.localeCompare(b, "pl"));
}

export function votingsForTopic(topic: string): SejmVoting[] {
  return finalVotings.filter((v) => topicsForVoting(v.id).includes(topic));
}

export function votingParties(): string[] {
  const seen = new Set<string>();
  for (const v of finalVotings) for (const pv of v.wyniki_ugrupowan) seen.add(pv.ugrupowanie);
  return Array.from(seen).sort();
}

export interface PartyProfile {
  name: string;
  votings: number;
  pctZa: number;
  pctPrzeciw: number;
  pctWstrzymanie: number;
  pctNieglosujacy: number;
  majorityVote: "za" | "przeciw" | "wstrzymanie" | "mieszane";
}

export function partyVotingProfile(party: string): PartyProfile | null {
  const norm = (p: string) => p.trim().toLowerCase();
  let za = 0;
  let przeciw = 0;
  let wstrzymanie = 0;
  let nieglosujacy = 0;
  let count = 0;

  for (const v of finalVotings) {
    const pv = v.wyniki_ugrupowan.find((w) => norm(w.ugrupowanie) === norm(party));
    if (!pv) continue;
    za += pv.za;
    przeciw += pv.przeciw;
    wstrzymanie += pv.wstrzymalo_sie;
    nieglosujacy += pv.nie_glosowalo;
    count++;
  }
  if (!count) return null;

  const total = Math.max(1, za + przeciw + wstrzymanie + nieglosujacy);
  const pctZa = (za / total) * 100;
  const pctPrzeciw = (przeciw / total) * 100;
  const pctWstrzymanie = (wstrzymanie / total) * 100;
  const pctNieglosujacy = (nieglosujacy / total) * 100;

  const max = Math.max(pctZa, pctPrzeciw, pctWstrzymanie);
  let majorityVote: PartyProfile["majorityVote"] =
    max === pctZa ? "za" : max === pctPrzeciw ? "przeciw" : "wstrzymanie";
  if (max < 55) majorityVote = "mieszane";

  return { name: party, votings: count, pctZa, pctPrzeciw, pctWstrzymanie, pctNieglosujacy, majorityVote };
}

// ---------------------------------------------------------------------------
// Retrieval + budowa kontekstu
// ---------------------------------------------------------------------------
interface Hit {
  score: number;
  kind: "topic" | "voting" | "party";
  label: string;
}

function findRelevant(queryRaw: string, limit = 8): Hit[] {
  const q = queryRaw.trim().toLowerCase();
  const words = q.split(/\s+/).filter((w) => w.length > 2);
  const hits: Hit[] = [];

  // Tematy (nazwa + podsumowanie)
  for (const t of allTopics()) {
    const combined = `${t} ${topicSummary(t)}`.toLowerCase();
    let score = 0;
    for (const w of words) if (combined.includes(w)) score += 1;
    if (t.toLowerCase().includes(q)) score += 5;
    if (score > 0) hits.push({ score, kind: "topic", label: t });
  }

  // Głosowania końcowe
  for (const v of finalVotings) {
    let score = 0;
    const hay = `${v.temat_projektu} ${v.temat_glosowania} ${v.opis ?? ""}`.toLowerCase();
    for (const w of words) if (hay.includes(w)) score += 1;
    if (v.temat_projektu.toLowerCase().includes(q)) score += 5;
    for (const pv of v.wyniki_ugrupowan) if (q.includes(pv.ugrupowanie.toLowerCase())) score += 3;
    if (score > 0) hits.push({ score, kind: "voting", label: `${v.id} · ${v.temat_projektu}` });
  }

  // Partie
  for (const p of votingParties()) {
    const pl = p.toLowerCase();
    if (q.includes(pl) || pl.includes(q)) hits.push({ score: 12, kind: "party", label: p });
  }

  const unique = new Map<string, Hit>();
  for (const h of hits) {
    const k = `${h.kind}:${h.label}`;
    if (!unique.has(k) || unique.get(k)!.score < h.score) unique.set(k, h);
  }
  return Array.from(unique.values()).sort((a, b) => b.score - a.score).slice(0, limit);
}

function formatPartyVotes(v: SejmVoting): string {
  const entries = v.wyniki_ugrupowan
    .slice(0, 12)
    .map((pv) => `${pv.ugrupowanie}: za ${pv.za}, przeciw ${pv.przeciw}, wstrz. ${pv.wstrzymalo_sie}, nie głosowało ${pv.nie_glosowalo}`)
    .join("; ");
  return `[Sejm ogółem: za ${v.sejm_razem.za}, przeciw ${v.sejm_razem.przeciw}, wstrz. ${v.sejm_razem.wstrzymalo_sie}, nie głosowało ${v.sejm_razem.nie_glosowalo}] Partie: ${entries}`;
}

// ---------------------------------------------------------------------------
// Podobieństwo głosowania PARTII — liczone na WSZYSTKICH 305 głosowaniach
// (macierz dystansów z graph_data.json, ten sam silnik, z którego powstał graf
// współgłosowania). Używane, gdy pytanie dotyczy tego, które partie głosują
// najbardziej zgodnie / podobnie / skorelowanie.
// ---------------------------------------------------------------------------
export interface PartySimilarity {
  a: string;
  b: string;
  similarity: number; // 0..1 (1 = idealnie zgodnie)
  distance: number;
}

/**
 * Zwraca listę wszystkich par partii posortowaną wg podobieństwa malejąco
 * (wyliczonego na wszystkich głosowaniach końcowych nad ustawami).
 */
export function partySimilarities(): PartySimilarity[] {
  const all = (graphDataRaw as any)?.graphByCategory?.["ALL"];
  const dm = all?.distanceMatrix as Record<string, Record<string, number>> | undefined;
  if (!dm) return [];

  const pairs: PartySimilarity[] = [];
  const names = Object.keys(dm);
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = names[i];
      const b = names[j];
      const distance = dm[a]?.[b] ?? dm[b]?.[a];
      if (typeof distance !== "number" || Number.isNaN(distance)) continue;
      pairs.push({ a, b, similarity: Math.max(0, Math.min(1, 1 - distance)), distance });
    }
  }
  return pairs.sort((x, y) => y.similarity - x.similarity);
}

/** Czy zapytanie dotyczy zgodności / podobieństwa / korelacji partii? */
function isAgreementQuestion(q: string): boolean {
  const markers = [
    "zgodni", "zgodnie", "zgodność", "zgodnosc",
    "podobnie", "podobieństwo", "podobienstwo", "podobny",
    "korelacj", "korelac",
    "współpracu", "wspolpracu", "głosu razem", "głasują razem",
    "blisko głosu", "agreement", "coefficient", "similarity", "konsensus", "sojusz",
  ];
  return markers.some((m) => q.includes(m));
}

export interface QaContext {
  context: string;
  sources: Array<{ name: string; snippet: string; kind: string }>;
}

export function buildContext(questionRaw: string): QaContext {
  const relevant = findRelevant(questionRaw);
  const topics = relevant.filter((h) => h.kind === "topic").slice(0, 3);
  const parties = relevant.filter((h) => h.kind === "party").slice(0, 5);
  const votings = relevant
    .filter((h) => h.kind === "voting")
    .slice(0, 5)
    .map((h) => finalVotings.find((v) => `${v.id} · ${v.temat_projektu}` === h.label))
    .filter((v): v is SejmVoting => Boolean(v));

  const chunks: string[] = [];
  const sources: QaContext["sources"] = [];

  // Pytanie o zgodność / podobieństwo partii → dołączamy ZBIORCZY pomiar
  // na wszystkich głosowaniach (macierz podobieństwa z graph_data).
  const q = questionRaw.toLowerCase();
  if (isAgreementQuestion(q)) {
    const sims = partySimilarities();
    if (sims.length) {
      chunks.push(
        "ZBIORCZA ZGODNOŚĆ GŁOSOWANIA PARTII (miara similarity wyliczona na wszystkich 305 " +
          "głosowaniach końcowych nad ustawami; similarity=1.000 = partie głosują identycznie, " +
          "niższe = mniej zgodnie). Pary posortowane od najbardziej zgodnych:" +
          "\n" +
          sims
            .map((s) => `- ${s.a} – ${s.b}: ${s.similarity.toFixed(3)}`)
            .join("\n")
      );
      sources.push({
        name: "Zgodność głosowania partii (wszystkie pary, 305 głosowań)",
        snippet: sims
          .slice(0, 4)
          .map((s) => `${s.a}–${s.b} (${s.similarity.toFixed(2)})`)
          .join(", "),
        kind: "similarity",
      });
    }
  }

  if (topics.length) {
    chunks.push(
      "TEMATY (kontekst ogólny):\n" +
        topics
          .map((t) => `- ${t.label}\n  Podsumowanie: ${topicSummary(t.label)}\n  Liczba głosowań w kategorii (z graph_data): ${votingsForTopic(t.label).length}`)
          .join("\n")
    );
    topics.forEach((t) => {
      sources.push({ name: `Temat: ${t.label}`, snippet: topicSummary(t.label).substring(0, 200), kind: "topic" });
    });
  }

  if (parties.length) {
    chunks.push(
      "PROFILE GŁOSOWANIA PARTII (zagregowane po 305 głosowaniach końcowych nad ustawami):\n" +
        parties
          .map((p) => {
            const prof = partyVotingProfile(p.label);
            if (!prof) return null;
            return `- ${prof.name}: ZA w ~${prof.pctZa.toFixed(1)}%, PRZECIW w ~${prof.pctPrzeciw.toFixed(1)}%, wstrzymało się w ~${prof.pctWstrzymanie.toFixed(1)}%, nie głosowało w ~${prof.pctNieglosujacy.toFixed(1)}% (na ${prof.votings} głosowań). Dominujący głos: ${prof.majorityVote}.`;
          })
          .filter(Boolean)
          .join("\n")
    );
    parties.forEach((p) => {
      const prof = partyVotingProfile(p.label);
      sources.push({
        name: `Profil partii: ${p.label}`,
        snippet: prof ? `ZA ~${prof.pctZa.toFixed(0)}% · PRZECIW ~${prof.pctPrzeciw.toFixed(0)}% · wstrz. ~${prof.pctWstrzymanie.toFixed(0)}%` : "",
        kind: "party",
      });
    });
  }

  if (votings.length) {
    chunks.push(
      "GŁOSOWANIA KOŃCOWE NAD USTAWAMI (z wynikami partii):\n" +
        votings
          .map((v) => {
            const topics = topicsForVoting(v.id).join(", ") || "brak przypisanych tematów";
            const uchwalono = v.czy_uchwalono ? "tak" : "nie";
            return `- ${v.id} (${v.data}) „${v.temat_projektu}”. ${v.temat_glosowania}. Uchwalono: ${uchwalono}. Tematy: ${topics}.\n  ${formatPartyVotes(v)} (PDF: ${v.pdf})`;
          })
          .join("\n")
    );
    votings.slice(0, 3).forEach((v) => {
      const partiesStr = v.wyniki_ugrupowan
        .slice(0, 5)
        .map((pv) => `${pv.ugrupowanie} (za ${pv.za}, przeciw ${pv.przeciw})`)
        .join(", ");
      sources.push({ name: `Głosowanie ${v.id} · ${v.temat_projektu}`, snippet: `Wyniki partii: ${partiesStr}`, kind: "voting" });
    });
  }

  if (!chunks.length) {
    chunks.push("Brak dopasowanych danych — odpowiedz, że nie znaleziono informacji.");
    sources.push({ name: "Brak wyników", snippet: "Zapytanie nie dopasowało się do żadnego tematu, głosowania ani partii.", kind: "none" });
  }

  return { context: chunks.join("\n\n"), sources };
}
