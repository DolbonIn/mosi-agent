import type { InvestChartLevel, InvestLevelChartCard, InvestLevelRow } from "@pickle/protocol";
import { LEVEL_WORD, type ChartIssue, type ChartLevel, type LevelKind } from "@pickle/quant";
import type { ChartInput } from "../../../ui/investChartFit";

/**
 * The level chart card's arithmetic (DD 1935 §2-5, DD 1022), kept out of the component so it is tested without a DOM.
 *
 * Rows: 손절, 1차 익절 and 매수 검토 first; the rest behind 레벨 근거 N개 더 when two or more (one row behind a button
 * of a row's height saves nothing: DD 1119 3). A row whose level the chart drew without its
 * price is shown too (DD 1022 4, DD 2145): the label column had no room for the price (label_price_dropped), the level
 * sits off the scale as its word and an arrow (level_offscale), its label was left out (label_dropped), or its price is
 * not a number (level_invalid). The chart does not show that price, so the row is the only place it is.
 */

type Row = InvestLevelRow;

/** the rows shown before 레벨 근거 N개 더 (DD 1935 §2-5) */
export const FIRST_KINDS: readonly LevelKind[] = ["stop", "target1", "buyZone"];

const KINDS = Object.keys(LEVEL_WORD) as LevelKind[];
const isKind = (k: string): k is LevelKind => (KINDS as string[]).includes(k);

/** a chart level of the card in levelChart's shape; a kind this app does not know is left out (forward compatible) */
const chartLevel = (l: InvestChartLevel): ChartLevel | null => {
  if (!isKind(l.kind)) return null;
  return l.hi !== undefined ? { kind: l.kind, price: l.price, hi: l.hi } : { kind: l.kind, price: l.price };
};

/**
 * the part's input: the card's bars and levels, the server's sentence after the picture's name, and the currency by the
 * card's market as the symbol screen gives it (rules.ts chartInput: KR in won, no cents; anything else in dollars)
 */
export function chartInputOf(card: InvestLevelChartCard): ChartInput {
  return {
    symbol: card.symbol,
    bars: card.chart.bars,
    levels: card.chart.levels.map(chartLevel).filter((l): l is ChartLevel => l !== null),
    summary: card.aria,
    currency: card.market === "KR" ? "KRW" : "USD",
  };
}

/**
 * whether the chart drew this row's level without its price: an issue the part reports names the row's level, by its
 * kind and price (agent-runtime 1947: one row per chart level, a buy zone's price its low end, as the part's issues name
 * it). A row of a kind this app does not know has no level in the chart, so no issue names it
 */
export function priceHidden(row: Row, issues: readonly ChartIssue[]): boolean {
  return issues.some((i) => i.kind === row.kind && i.price === row.price);
}

/**
 * the rows shown and the rows behind 레벨 근거 N개 더, each in the server's order (a row brought up stays in its place:
 * DD 1119 2): shown are the first kinds' and the rows whose price the chart does not show; when that leaves only one
 * behind, every row is shown and none is behind
 */
export function splitRows(rows: readonly Row[], issues: readonly ChartIssue[]): { shown: Row[]; more: Row[] } {
  const shown: Row[] = [];
  const more: Row[] = [];
  for (const r of rows) {
    if (FIRST_KINDS.includes(r.kind) || priceHidden(r, issues)) shown.push(r);
    else more.push(r);
  }
  return more.length === 1 ? { shown: [...rows], more: [] } : { shown, more };
}
