/**
 * Silnik układu grafu — symulacja siłowa (Fruchterman–Reingold) z odpychaniem
 * kolizyjnym węzłów, dzięki czemu etykiety i węzły NIE nachodzą na siebie.
 * Wynik jest deterministyczny (stała liczba iteracji) — identyczny na każdym renderze.
 */
import { GraphEdge, GraphNode } from "./data";

export interface Point {
  x: number;
  y: number;
}
export type PosMap = Record<string, Point>;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Oblicza pozycje węzłów w ramce [0,W]x[0,H].
 * - nodeRadius: promień wizualny (do odpychania / marginesów)
 * - iterations: liczba kroków symulacji
 */
export function forceLayout(
  nodes: GraphNode[],
  edges: GraphEdge[],
  width: number,
  height: number,
  nodeRadius = 30,
  iterations = 300,
): PosMap {
  const ids = nodes.map((n) => String(n.id));
  const n = ids.length;
  const pos: PosMap = {};
  if (n === 0) return pos;

  // inicjalizacja: koło
  const cx = width / 2, cy = height / 2;
  const rad = Math.min(width, height) * 0.36;
  for (let i = 0; i < n; i++) {
    const ang = -Math.PI / 2 + (2 * Math.PI * i) / n;
    pos[ids[i]] = { x: cx + rad * Math.cos(ang), y: cy + rad * Math.sin(ang) };
  }

  // krawędzie jako macierz sprężyn (siła = 1 - similarity)
  const spring: Record<string, number> = {};
  for (const e of edges) {
    if (!(e.source in pos) || !(e.target in pos)) continue;
    const k = 1 - clamp(e.similarity, 0, 1); // 0 = bardzo blisko, 1 = daleko
    spring[`${e.source}|${e.target}`] = k;
  }

  // stałe siłowe
  const area = Math.max(1, width * height);
  const k = Math.sqrt(area / Math.max(n, 1));
  const K = 0.9; // sprężyna docelowa
  const T0 = width * 0.03; // "temperatura" wygaszająca ruchy
  const nodeR = nodeRadius * 1.9;

  for (let it = 0; it < iterations; it++) {
    const temp = T0 * (1 - it / iterations);
    if (temp <= 0) break;

    // odpychanie wszystkich par
    const disp: PosMap = {};
    for (const id of ids) disp[id] = { x: 0, y: 0 };
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const ai = pos[ids[i]], bj = pos[ids[j]];
        const d = Math.max(dist(ai, bj), 0.1);
        const force = (k * k) / d;
        const dx = (ai.x - bj.x) / d, dy = (ai.y - bj.y) / d;
        disp[ids[i]].x += dx * force;
        disp[ids[i]].y += dy * force;
        disp[ids[j]].x -= dx * force;
        disp[ids[j]].y -= dy * force;
      }
    }

    // przyciąganie po krawędziach (słabsze przy większym podobieństwie)
    for (const e of edges) {
      const s = strId(e.source), t = strId(e.target);
      if (!(s in pos) || !(t in pos)) continue;
      const a = pos[s], b = pos[t];
      const d = Math.max(dist(a, b), 0.1);
      const rest = (spring[`${s}|${t}`] ?? 0.5) * K * k;
      const force = Math.min((d - rest) * 0.05, k * 0.5);
      const dx = (a.x - b.x) / d, dy = (a.y - b.y) / d;
      disp[s].x -= dx * force;
      disp[s].y -= dy * force;
      disp[t].x += dx * force;
      disp[t].y += dy * force;
    }

    // odpychanie kolizyjne — twarda separacja węzłów
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = pos[ids[i]], b = pos[ids[j]];
        const d = dist(a, b);
        if (d > 0 && d < nodeR) {
          const push = (nodeR - d) * 0.5;
          const dx = (a.x - b.x) / d, dy = (a.y - b.y) / d;
          disp[ids[i]].x += dx * push;
          disp[ids[i]].y += dy * push;
          disp[ids[j]].x -= dx * push;
          disp[ids[j]].y -= dy * push;
        }
      }
    }

    // zastosuj przemieszczenia z klipowaniem do ramki
    for (const id of ids) {
      const p = pos[id];
      const d = Math.max(Math.hypot(disp[id].x, disp[id].y), 0.1);
      const mx = Math.min(disp[id].x / d, 1);
      const my = Math.min(disp[id].y / d, 1);
      p.x = clamp(p.x + mx * temp, nodeRadius + 8, width - nodeRadius - 8);
      p.y = clamp(p.y + my * temp, nodeRadius + 8, height - nodeRadius - 8);
    }
  }

  // wycentruj środek masy dla estetyki
  const mid = centroid(ids.map((i) => pos[i]));
  for (const id of ids) {
    pos[id].x = clamp(pos[id].x - mid.x + cx, nodeRadius + 8, width - nodeRadius - 8);
    pos[id].y = clamp(pos[id].y - mid.y + cy, nodeRadius + 8, height - nodeRadius - 8);
  }
  return pos;
}

function strId(v: unknown): string {
  return String(v ?? "");
}

function centroid(pts: Point[]): Point {
  let x = 0, y = 0;
  for (const p of pts) { x += p.x; y += p.y; }
  return { x: x / Math.max(pts.length, 1), y: y / Math.max(pts.length, 1) };
}

/** Upraszcza listę krawędzi do par, które faktycznie istnieją w układzie. */
export function layoutEdges(edges: GraphEdge[], pos: PosMap): GraphEdge[] {
  return edges.filter((e) => e.source in pos && e.target in pos);
}

export interface EdgeStyle {
  color: string;
  width: number;
  opacity: number;
}

/** Styl krawędzi wg podobieństwa (spójny z legendą). */
export function edgeStyle(sim: number): EdgeStyle {
  if (sim >= 0.8) return { color: "#2FD6B4", width: 2.4, opacity: 0.85 };
  if (sim >= 0.5) return { color: "#F6B94E", width: 1.6, opacity: 0.6 };
  return { color: "#8F98BF", width: 1, opacity: 0.3 };
}

export interface NodeVisual {
  fill: string;
  stroke: string;
  radius: number;
}

/** Styl węzła: koalicja / poza / wybrany. */
export function nodeVisual(id: string, inCoal: boolean, selected: boolean): NodeVisual {
  if (selected) return { fill: "#FF5C8A", stroke: "#FF5C8A", radius: 27 };
  return inCoal
    ? { fill: "#7C6BFF", stroke: "#7C6BFF", radius: 22 }
    : { fill: "#161A2C", stroke: "#F6B94E", radius: 22 };
}
