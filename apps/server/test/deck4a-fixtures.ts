/**
 * deck-4a-1 (agent-runtime 1800 7): a fixture's data with deck-4a's parts, for 4a-3's drawing (MF) — three series, the
 * ten market rows, bars, icons, risk, the edition and hero's icon, all synthetic and fixed. deck-fixtures.ts stays as it
 * is, so the samples HEAD draws are the samples this draws until a deck-4a kind is in the spec.
 */
import { MARKET } from "../src/invest/report.ts";
import { heroIcon } from "../src/deck/icons.ts";
import { gapWords, pathWords, THRESHOLD_RULES, withBarsAndIcons } from "../src/deck/series.ts";
import { figureText } from "../src/deck/text.ts";
import type { DeckData, DeckMarketRow, DeckSeries } from "../src/deck/types.ts";

/** weekdays back from `last`, oldest first */
function weekdaysBack(last: string, n: number): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${last}T00:00:00Z`); out.length < n; t -= 86_400_000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) out.unshift(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** a fixed walk of n points that ends at `end` (each run the same) */
function walk(seed: number, n: number, end: number, swing: number): number[] {
  let x = seed;
  const r = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
  const out = [end];
  for (let i = 1; i < n; i++) out.unshift(Number((out[0]! - (r() - 0.5) * swing - Math.sin(i / 9) * swing * 0.2).toFixed(2)));
  return out;
}

/** the fixture's data with series (vix, hy, ust10y), market rows, bars, icons, risk on hy, the edition and hero's icon */
export function deck4aFixture(base: DeckData): DeckData {
  const met = ["A1"];
  // the fixture's lines carry no side; the server's (THRESHOLDS) do, and risk reads it: above, as theirs
  const sided = Object.fromEntries(Object.entries(base.figures).map(([id, f]) => [id, f.role === "threshold" && !f.signalSide ? { ...f, signalSide: "above" as const } : f]));
  const figures = withBarsAndIcons(sided, [], met);
  const series: Record<string, DeckSeries> = {};
  for (const [id, seed, swing] of [["vix", 7, 1.6], ["hy", 11, 0.08], ["ust10y", 13, 0.05]] as const) {
    const f = figures[id];
    if (!f || typeof f.value !== "number") continue;
    const days = weekdaysBack(f.asOf, 130);
    const vals = walk(seed, 130, f.value, swing);
    const lines = Object.entries(figures)
      .filter(([, l]) => l.role === "threshold" && l.of === id && typeof l.value === "number")
      // the fixture's own line ids (ust_th) name the rule the server's would (ust10y_th: A5)
      .map(([ref, l]) => ({ value: l.value as number, label: `${figureText(l)}(${THRESHOLD_RULES[ref] ?? THRESHOLD_RULES[`${id}_th`] ?? ""})`, ref }));
    const points = days.map((t, i): [string, number] => [t, vals[i]!]);
    series[id] = { points, cadence: "daily", lines, asOf: f.asOf, source: f.source, path: pathWords("daily", points, figureText({ ...f, value: vals[0]! }), figureText(f), Date.parse(`${f.asOf}T00:00:00Z`)), gap: gapWords({ ...f, value: f.value }, lines) };
  }
  const rows: DeckMarketRow[] = MARKET.map((d, k) => {
    const spark = walk(17 + k, 60, 100 + k * 10, 2);
    const value = d.kind === "rate" ? `${(4 + k * 0.1).toFixed(2)}%` : d.kind === "spread" ? "3.76%p" : (1000 + k * 111.11).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const change = d.kind === "rate" || d.kind === "spread" ? (k % 2 ? "+0.04%p" : "−0.02%p") : k % 2 ? "+0.81%" : "−1.20%";
    return { id: d.key, name: d.name, value, change, spark, asOf: "2026-11-26", source: d.fred ? "fred" : "yahoo" };
  });
  const yahoo = { name: "Yahoo(지연 시세)", title: "지연 시세·일봉(합성)", publisher: "합성 데이터", date: "2026-11-26", url: "example.invalid/yahoo", grade: "B+" as const };
  return { ...base, figures, sources: { ...base.sources, yahoo }, series, market: { rows }, edition: "11월 27일 아침판", heroIcon: heroIcon({ floor: 2 }) };
}
