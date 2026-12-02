/**
 * deck-4a-1 (agent-runtime 1800 3, DD 1814 B·C, team-lead 1806): what line-threshold, market-table and the big cards draw,
 * from the day's reading — its figures and the bodies it read (macro.ts's cache, expired or not; the deck sends no request
 * of its own). A series ends at its figure's day and value or is not drawn, and a market row stops at its reading's day:
 * a chart or a row never shows another number than the figure the deck names. Numbers are the code's; the words beside
 * them (labels, edition) are the server's.
 */
import { momFromIndex, num, pct, pp, rate, type EscapeStage, type Point } from "@pickle/quant";
import type { Core } from "../core.ts";
import { kstDay } from "../invest/calendar.ts";
import { dayWords } from "../invest/forecasts.ts";
import { cachedFredSeries, cachedIndexBars, type FredId } from "../invest/macro.ts";
import { MARKET } from "../invest/report.ts";
import { figureIcon, heroIcon } from "./icons";
import { figureText } from "./text";
import { DECK4A_DRAWN, type DeckData, type DeckFigure, type DeckKind, type DeckMarketRow, type DeckSeries } from "./types";

/** the readings line-threshold may draw, each with its FRED series (core CPI as its month-on-month change, as A4 reads it) */
export const SERIES_FEEDS: Readonly<Record<string, { fred: FredId; cadence: DeckSeries["cadence"]; mom?: true }>> = {
  vix: { fred: "VIXCLS", cadence: "daily" },
  hy: { fred: "BAMLH0A0HYM2", cadence: "daily" },
  ust10y: { fred: "DGS10", cadence: "daily" },
  nfci: { fred: "NFCI", cadence: "weekly" },
  claims4w: { fred: "IC4WSA", cadence: "weekly" },
  sahm: { fred: "SAHMREALTIME", cadence: "monthly" },
  core_cpi_mom: { fred: "CPILFESL", cadence: "monthly", mom: true },
};
/** DD 1814 C1: six months of days (A1's 6개월 최저 is inside the picture), a year of weeks, three years of months */
export const SERIES_LENGTH: Readonly<Record<DeckSeries["cadence"], number>> = { daily: 130, weekly: 52, monthly: 36 };
/** DD 2013 2: the window a full series spans, the word before its path */
export const SERIES_WINDOW: Readonly<Record<DeckSeries["cadence"], string>> = { daily: "6개월", weekly: "1년", monthly: "3년" };

/**
 * a panel's right column (MF 1900 B3, DD 2013 2): a series of its full length says its window (6개월 3.00%p → 3.60%p),
 * a shorter one the day it starts (8월 1일부터 3.00%p → 3.60%p; 2025년 8월 1일부터 in another year than the reading's).
 * A month's point is the month, not its 1st (DD 2106): 3월부터, 2024년 1월부터
 */
export function pathWords(cadence: DeckSeries["cadence"], points: readonly [string, number][], from: string, to: string, at: number): string {
  const first = points[0]![0];
  const month = () => (first.slice(0, 4) === kstDay(at).slice(0, 4) ? `${Number(first.slice(5, 7))}월` : `${Number(first.slice(0, 4))}년 ${Number(first.slice(5, 7))}월`);
  const when = points.length >= SERIES_LENGTH[cadence] ? SERIES_WINDOW[cadence] : `${cadence === "monthly" ? month() : dayWords(first, at)}부터`;
  return `${when} ${from} → ${to}`;
}

/** each rule line's condition, for its label (3.5%p(A1)): the stage rules that hold the number */
export const THRESHOLD_RULES: Readonly<Record<string, string>> = {
  vix_th: "A2",
  vix_severe_th: "D2",
  hy_th: "A1",
  hy_severe_th: "D1",
  hy_widen_th: "A1",
  ust10y_th: "A5",
  core_cpi_th: "A4",
  sahm_th: "A7",
  sahm_severe_th: "D4",
  claims_th: "A7",
  nfci_th: "D5",
  breadth_th: "R4",
  spx_dev_th: "D3",
  usdkrw_th: "A8",
  capex_th: "A6",
};

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
/** the same number, as a stored reading and the series it came from may carry it */
const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));

/** a figure's rule lines: the thresholds of it, in its unit, lowest first */
function ruleLines(id: string, figures: Readonly<Record<string, DeckFigure>>): [string, DeckFigure & { value: number }][] {
  const unit = figures[id]?.unit ?? "";
  return Object.entries(figures)
    .filter((e): e is [string, DeckFigure & { value: number }] => e[1].role === "threshold" && e[1].of === id && isNum(e[1].value) && (e[1].unit ?? "") === unit)
    .sort((a, b) => a[1].value - b[1].value);
}

/**
 * a panel's second line on the right (DD 2013 1, DD 2152 5): how far the reading is from its nearest line, with no word
 * for above or below and no sign — 3.5%p(A1)에서 0.10%p. A tie goes to the lower line, then to the first drawn. The
 * distance is in the figure's own form at its digits, but a rate, a percentage or a change of one is a difference of
 * percents, so %p (5.0%(A5)에서 0.50%p); none at those digits: 3.5%p(A1)에 닿음
 */
export function gapWords(f: DeckFigure & { value: number }, lines: DeckSeries["lines"]): string {
  const near = [...lines].sort((a, b) => Math.abs(a.value - f.value) - Math.abs(b.value - f.value) || a.value - b.value)[0]!;
  const d = Math.abs(f.value - near.value);
  const far = PERCENT_FORMATS.has(f.format) ? `${num(d, f.digits ?? 2)}%p` : figureText({ ...f, value: d });
  return /[1-9]/.test(far) ? `${near.label}에서 ${far}` : `${near.label}에 닿음`;
}
/** the forms whose distance is %p (DD 2152 5) */
const PERCENT_FORMATS: ReadonlySet<DeckFigure["format"]> = new Set(["rate", "pct", "pp"]);

/** the series the day's reading read for each drawable figure, ending at the figure's own day and value, with its lines */
export function seriesFor(core: Core, figures: Readonly<Record<string, DeckFigure>>, at: number, fredKey: (day: string) => string): Record<string, DeckSeries> {
  const out: Record<string, DeckSeries> = {};
  for (const [id, feed] of Object.entries(SERIES_FEEDS)) {
    const f = figures[id];
    if (!f || !isNum(f.value)) continue;
    const s = cachedFredSeries(core, feed.fred, at);
    if (!s) continue;
    const pts = (feed.mom ? momFromIndex(s.points) : s.points).filter((p): p is Point & { v: number } => isNum(p.v) && p.t <= f.asOf);
    const last = pts.at(-1);
    if (!last || last.t !== f.asOf || !same(last.v, f.value)) continue;
    const lines: DeckSeries["lines"] = ruleLines(id, figures).map(([ref, th]) => ({ value: th.value, label: `${figureText(th)}(${THRESHOLD_RULES[ref] ?? ""})`, ref }));
    // A1's other half: six months' low + 1.0%p, a line no figure is (agent-runtime 1800 3); the low is the reading's own
    const low = figures.hy_from_low?.value;
    const widen = figures.hy_widen_th?.value;
    if (id === "hy" && isNum(low) && isNum(widen)) lines.push({ value: Number((f.value - low + widen).toFixed(6)), label: `6개월 최저+${num(widen, 1)}%p(A1)` });
    if (!lines.length) continue;
    const points = pts.slice(-SERIES_LENGTH[feed.cadence]);
    const drawn = points.map((p): [string, number] => [p.t, p.v]);
    out[id] = { points: drawn, cadence: feed.cadence, lines, asOf: last.t, source: fredKey(last.t), path: pathWords(feed.cadence, drawn, figureText({ ...f, value: points[0]!.v }), figureText(f), at), gap: gapWords({ ...f, value: last.v }, lines) };
  }
  return out;
}

/**
 * a market row's figure: the row stops at that figure's day; where the figure is the row's own level (same), the row's
 * last value must be the figure's or the row has none (확인 불가) — yen_1m and usdkrw_1m are changes, they only cut the day
 */
const ROW_FIGURE: Readonly<Record<string, { id: string; same: boolean }>> = {
  spx: { id: "spx", same: true },
  kospi: { id: "kospi", same: true },
  vix: { id: "vix", same: true },
  dgs10: { id: "ust10y", same: true },
  dgs2: { id: "ust2y", same: true },
  hy: { id: "hy", same: true },
  usdjpy: { id: "yen_1m", same: false },
  usdkrw: { id: "usdkrw_1m", same: false },
};
export const MARKET_SPARK = 60;
export const MARKET_MIN_ROWS = 6;

type Kind = (typeof MARKET)[number]["kind"];
const valueText = (kind: Kind, v: number) => (kind === "rate" ? rate(v, 2) : kind === "spread" ? `${num(v, 2)}%p` : num(v, 2));
const changeText = (kind: Kind, last: number, prev: number) => (kind === "rate" || kind === "spread" ? pp(last - prev, 2) : prev !== 0 ? pct((last / prev - 1) * 100, 2) : null);

/** market-table's ten rows (A15 §2's, as the daily report has them), or null when fewer than six have a value */
/**
 * the deck table's names (DD 2354): one line each in its 118 px cell, as the deck's chart titles and headlines say them;
 * the report and the app keep MARKET's
 */
export const MARKET_SHORT: Readonly<Record<string, string>> = {
  spx: "S&P500",
  ndx: "나스닥100",
  sox: "반도체(SOX)",
  kospi: "코스피",
  vix: "VIX",
  dgs10: "미 10년물",
  dgs2: "미 2년물",
  hy: "하이일드",
  usdjpy: "엔/달러",
  usdkrw: "원/달러",
};

export function marketFor(
  core: Core,
  figures: Readonly<Record<string, DeckFigure>>,
  at: number,
  day: string,
  keyOf: (source: "fred" | "yahoo", day: string) => string,
): { rows: DeckMarketRow[] } | null {
  const rows = MARKET.map((d): DeckMarketRow => {
    const read = d.fred ? cachedFredSeries(core, d.fred, at) : cachedIndexBars(core, d.index!);
    const values: Point[] = !read ? [] : "points" in read ? read.points : read.bars.map((b) => ({ t: b.t, v: b.c }));
    const rf = ROW_FIGURE[d.key];
    const f = rf ? figures[rf.id] : undefined;
    const pts = values.filter((p): p is Point & { v: number } => isNum(p.v) && p.t <= (f?.asOf ?? day));
    const last = pts.at(-1);
    if (!last || (rf?.same && f && (!isNum(f.value) || last.t !== f.asOf || !same(last.v, f.value))))
      return { id: d.key, name: MARKET_SHORT[d.key] ?? d.name, value: null, change: null, spark: [], asOf: null, source: null };
    const prev = pts.at(-2);
    return {
      id: d.key,
      name: MARKET_SHORT[d.key] ?? d.name,
      value: valueText(d.kind, last.v),
      change: prev ? changeText(d.kind, last.v, prev.v) : null,
      spark: pts.slice(-MARKET_SPARK).map((p) => p.v),
      asOf: last.t,
      source: keyOf(d.fred ? "fred" : "yahoo", last.t),
    };
  });
  return rows.filter((r) => r.value != null).length >= MARKET_MIN_ROWS ? { rows } : null;
}

/** a share's figures: their bar runs 0–100 (DD 1734 2: 시장 폭) */
export const SHARE_FIGURES: ReadonlySet<string> = new Set(["breadth"]);

/** a bar's ticks (DD 2018): of three lines or more the two nearest the value, a tie to the lower, lowest first */
function ticksOf(v: number, lines: readonly number[]): number[] {
  if (lines.length <= 2) return [...lines];
  return [...lines].sort((a, b) => Math.abs(a - v) - Math.abs(b - v) || a - b).slice(0, 2).sort((a, b) => a - b);
}

/** a big card's bar (DD 1814 B2), or undefined: no line and no share, or a value or a line under 0 */
export function barOf(id: string, figures: Readonly<Record<string, DeckFigure>>): DeckFigure["bar"] {
  const v = figures[id]?.value;
  if (!isNum(v)) return undefined;
  const lines = ruleLines(id, figures).map(([, th]) => th.value);
  if (SHARE_FIGURES.has(id)) return v >= 0 && v <= 100 && lines.every((x) => x >= 0 && x <= 100) ? { max: 100, ticks: ticksOf(v, lines) } : undefined;
  if (!lines.length || v < 0 || lines.some((x) => x < 0)) return undefined;
  return { max: Math.max(v, ...lines) * 1.25, ticks: ticksOf(v, lines) };
}

/** the figures each A and D condition reads (data.ts's put lines); R's never go red */
export const RISK_FIGURES: Readonly<Record<string, readonly string[]>> = {
  A1: ["hy", "hy_from_low"],
  A2: ["vix"],
  A3: ["spx"],
  A4: ["core_cpi_mom"],
  A5: ["ust10y"],
  A6: ["capex_below20"],
  A7: ["sahm", "claims4w"],
  A8: ["kospi", "usdkrw_1m"],
  D1: ["hy", "hy_from_low"],
  D2: ["vix"],
  D3: ["spx_dev200"],
  D4: ["sahm"],
  D5: ["nfci"],
};

/** a value on a line's signal side: at or past it, past it for a strict (> or <) rule */
const past = (v: number, l: DeckFigure & { value: number }) =>
  l.signalSide === "above" ? (l.strict ? v > l.value : v >= l.value) : l.signalSide === "below" ? (l.strict ? v < l.value : v <= l.value) : false;

/** the figures the judgment reads as risk now: of a met A or D condition, past one of its lines when it has lines */
export function riskIds(figures: Readonly<Record<string, DeckFigure>>, met: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const c of met)
    for (const id of RISK_FIGURES[c] ?? []) {
      const v = figures[id]?.value;
      if (!isNum(v)) continue;
      const lines = ruleLines(id, figures).map(([, l]) => l);
      if (!lines.length || lines.some((l) => past(v, l))) out.add(id);
    }
  return out;
}

/** the figures with their bar, icon and risk (the code's choices), the rest as they were */
export function withBarsAndIcons(figures: Readonly<Record<string, DeckFigure>>, symbolPrefixes: readonly string[], met: readonly string[] = []): Record<string, DeckFigure> {
  const risk = riskIds(figures, met);
  const out: Record<string, DeckFigure> = {};
  for (const [id, f] of Object.entries(figures)) {
    const bar = barOf(id, figures);
    const icon = figureIcon(id, symbolPrefixes);
    out[id] = { ...f, ...(bar ? { bar } : {}), ...(icon ? { icon } : {}), ...(risk.has(id) ? { risk: true as const } : {}) };
  }
  return out;
}

/** the head's edition (DD 1814 B5): a requested deck says when it was made, a scheduled one which edition it is */
export function editionLabel(at: number, now: number, edition?: "morning" | "preopen"): string {
  const day = dayWords(kstDay(at), now);
  if (edition) return `${day} ${edition === "morning" ? "아침판" : "미장 전판"}`;
  return `${day} ${new Date(at + 9 * 3_600_000).toISOString().slice(11, 16)} 기준`;
}

/** deck-4a-2: whether deck-4a is drawn (DECK4A_DRAWN; deps.deck4a in tests) */
export function deck4aOn(core: Core): boolean {
  return core.deps.deck4a ?? DECK4A_DRAWN;
}

/** the readings a big card may take (agent-runtime 1800 5): a number of its own, not a line */
const cardable = (f: DeckFigure) => typeof f.value === "number" && f.role !== "threshold" && !f.of;

/**
 * deck-4a-2 (agent-runtime 1800 5): deck-4a's kinds this data can fill — stat-cards with three readings or more,
 * line-threshold with a series (each has a rule line), market-table with its rows (six or more: marketFor)
 */
export function deck4aKinds(figures: Readonly<Record<string, DeckFigure>>, four: Pick<DeckData, "series" | "market">): DeckKind[] {
  return [
    ...(Object.values(figures).filter(cardable).length >= 3 ? (["stat-cards"] as const) : []),
    ...(Object.keys(four.series ?? {}).length ? (["line-threshold"] as const) : []),
    ...(four.market?.rows.length ? (["market-table"] as const) : []),
  ];
}

/** deck-4a's part of a deck's data: series, market rows and hero's icon when the day's reading is there; the edition always */
export function deck4aData(
  core: Core,
  o: {
    figures: Readonly<Record<string, DeckFigure>>;
    /** the day's reading: when it was read, its KST day, its escape stage */
    reading: { at: number; day: string; escape: Pick<EscapeStage, "floor"> } | null;
    generatedAt: number;
    now: number;
    keyOf: (source: "fred" | "yahoo", day: string) => string;
  },
): Pick<DeckData, "series" | "market" | "edition" | "heroIcon"> {
  const r = o.reading;
  const series = r ? seriesFor(core, o.figures, r.at, (day) => o.keyOf("fred", day)) : {};
  const market = r ? marketFor(core, o.figures, r.at, r.day, o.keyOf) : null;
  return {
    ...(Object.keys(series).length ? { series } : {}),
    ...(market ? { market } : {}),
    edition: editionLabel(o.generatedAt, o.now),
    ...(r ? { heroIcon: heroIcon(r.escape) } : {}),
  };
}
