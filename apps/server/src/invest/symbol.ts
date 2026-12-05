/**
 * The symbol screen's server words (screens-more 0913 A1–A3, DD 0914 D2 · A3, team-lead 0931): the chart's levels in
 * @pickle/quant levelChart's shape, its screen-reader sentence, its foot, the note when there is no chart, and each recent
 * alert's line; the level chart card (DD 1935 §2-5, agent-runtime 1947) from the same pieces. Pure: no clock, no
 * database, no network.
 */
import type { InvestChartLevel, InvestChartLevelKind, InvestLevelChartCard, InvestLevelRow, InvestSource } from "@pickle/protocol";
import { atr, LEVEL_WORD, num, PHONE_CARD, rsi, type Bar, type LevelKind } from "@pickle/quant";
import type { Market } from "./calendar.ts";
import { dayWords, kindWord, money, ruleLeft, SEEN_SPLIT, zoneText, type RuleSpec } from "./rules.ts";

/**
 * The protocol's level kinds are levelChart's, both ways (DD 1539): a kind added to @pickle/quant's LevelKind or to
 * InvestChartLevelKind alone makes this false, and tsc fails here.
 */
type SameKinds<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export const LEVEL_KINDS_SAME: SameKinds<InvestChartLevelKind, LevelKind> = true;

/** fewer finished daily bars than this → no chart (DD 0914 D5: the screen shows 30 days at the least) */
export const CHART_MIN_BARS = 30;

export const CHART_NOTE = {
  off: "시세를 받지 않아서 차트를 그리지 않아요.",
  short: "일봉이 아직 모자라서 차트를 그리지 않아요.",
  missed: "오늘 일봉을 받지 못해서 차트를 그리지 않아요.",
} as const;

/**
 * the order levels are listed and read in (DD 1935 §2-5's example: 손절, 1차 익절, 매수 검토 구간): invalidate by the stop
 * (the price that undoes the strategy), the person's own alert price after the targets
 */
const LEVEL_ORDER: readonly InvestChartLevel["kind"][] = ["stop", "invalidate", "target1", "target2", "target3", "alert", "buyZone", "resistance", "support"];

/**
 * The person's levels on the chart: stops, invalidate, targets 1–3, alert prices, the buy zone as one band and
 * resistance, in LEVEL_ORDER (alert and invalidate since @pickle/quant has them, team-lead 0931 · 1534). Left out:
 * expired rules (no longer watched) and rules a split or a merge stopped (their prices are from before it, the bars are
 * adjusted; DD 1442 2).
 */
export function chartLevels(market: Market, rules: readonly (RuleSpec & { state: string; seen_slot?: string | null })[]): InvestChartLevel[] {
  const out: InvestChartLevel[] = [];
  for (const r of rules) {
    if (r.state === "expired" || (r.state === "paused" && r.seen_slot === SEEN_SPLIT)) continue;
    const label = ruleLeft(market, r);
    if (r.kind === "buy_zone" && r.lo != null && r.hi != null) out.push({ kind: "buyZone", price: r.lo, hi: r.hi, label });
    else if (r.price == null) continue;
    else if (r.kind === "stop") out.push({ kind: "stop", price: r.price, label });
    else if (r.kind === "target" && (r.level === 1 || r.level === 2 || r.level === 3)) out.push({ kind: `target${r.level}`, price: r.price, label });
    else if (r.kind === "resistance") out.push({ kind: "resistance", price: r.price, label });
    else if (r.kind === "invalidate") out.push({ kind: "invalidate", price: r.price, label });
    else if (r.kind === "alert") out.push({ kind: "alert", price: r.price, label });
  }
  return out.sort((a, b) => LEVEL_ORDER.indexOf(a.kind) - LEVEL_ORDER.indexOf(b.kind));
}

const plain = (market: Market, x: number) => (market === "US" ? num(x, 2) : num(x));
const spoken = (market: Market, x: number) => (market === "US" ? `${num(x, 2)}달러` : `${num(x)}원`);

/**
 * The chart's screen-reader sentence (DD 1935 §2-5) after the chart's name: the app puts "SOXL 일봉 40일. " in front, the
 * days it drew (DD 1442 1, DD 0914 D5). `11월 26일 종가 32.57달러. 손절 25.80, 1차 익절 36.50, 매수 검토 구간 30.00에서
 * 31.50. RSI 48.`
 */
export function chartAria(market: Market, bars: readonly Bar[], levels: readonly InvestChartLevel[]): string {
  const last = bars.at(-1)!;
  const parts = [`${dayWords(last.t)} 종가 ${spoken(market, last.c)}.`];
  const words = levels.map((l) => (l.kind === "buyZone" ? `${LEVEL_WORD.buyZone} 구간 ${plain(market, l.price)}에서 ${plain(market, l.hi!)}` : `${LEVEL_WORD[l.kind]} ${plain(market, l.price)}`));
  if (words.length) parts.push(`${words.join(", ")}.`);
  const r = rsi(bars.map((b) => b.c)).at(-1);
  if (r != null && Number.isFinite(r)) parts.push(`RSI ${Math.round(r)}.`);
  return parts.join(" ");
}

/** the chart's foot: its basis, where the bars came from and that source's grade (DD 0914 A3, DD 1442 3) */
export const chartFoot = (asOf: string, source: { name: string; grade: string }) => `기준 ${dayWords(asOf)} 종가 · ${source.name} · ${source.grade}`;

/** why there is no chart, and its tone (DD 0426: nowhere to get it → quiet, not received → caution) */
export function chartNote(o: { source: boolean; bars: number | null }): { chartNote: string; chartNoteTone: "quiet" | "caution" } | null {
  if (!o.source) return { chartNote: CHART_NOTE.off, chartNoteTone: "quiet" };
  if (o.bars == null) return { chartNote: CHART_NOTE.missed, chartNoteTone: "caution" };
  if (o.bars < CHART_MIN_BARS) return { chartNote: CHART_NOTE.short, chartNoteTone: "quiet" };
  return null;
}

// ───────────────────────────── the level chart card ─────────────────────────────

/** a row's word: the rule's (kindWord), the buy zone as 매수 검토 구간 (DD 1935 §2-5 4); support is no rule's kind */
export const ROW_WORD: Readonly<Record<InvestChartLevelKind, string>> = {
  stop: kindWord("stop", null),
  invalidate: kindWord("invalidate", null),
  target1: kindWord("target", 1),
  target2: kindWord("target", 2),
  target3: kindWord("target", 3),
  alert: kindWord("alert", null),
  buyZone: `${kindWord("buy_zone", null)} 구간`,
  resistance: kindWord("resistance", null),
  support: LEVEL_WORD.support,
};

const pct1 = (x: number) => `${num(Math.abs(x), 1)}%`;

/**
 * Where a level sits from the last close, in code's words (agent-runtime 1947: the rules keep no reason for a price, so
 * none is made up): one price by the side it is on — 종가보다 20.8% 아래 · ATR 3.1배, 종가보다 12.1% 위 · ATR 1.8배,
 * 종가와 같은 가격 when it rounds to 0.0% —, the ATR part only with a 14-day ATR and a multiple that does not round to
 * 0.0 (DD 2022: 0.0배 reads as none beside a 0.1%); a buy zone the same way from its end nearer the close, or 종가가
 * 구간 안 (DD 1737)
 */
export function levelBasis(level: Pick<InvestChartLevel, "kind" | "price" | "hi">, close: number, atr14: number | null): string {
  // DD 1737 (가): a buy zone in the same words, from its end nearer the close (its top when it is below the close, its
  // bottom when above); the level is each row's subject, the close the base of the %
  let price = level.price;
  if (level.kind === "buyZone" && level.hi != null) {
    if (close >= level.price && close <= level.hi) return "종가가 구간 안";
    if (close > level.hi) price = level.hi;
  }
  const d = ((price - close) / close) * 100;
  // DD 1737: a fragment like every other row's, also for a distance that rounds to 0.0% (under 0.05%)
  if (num(Math.abs(d), 1) === "0.0") return "종가와 같은 가격";
  const k = atr14 != null && Number.isFinite(atr14) && atr14 > 0 ? num(Math.abs(price - close) / atr14, 1) : null;
  const by = k != null && k !== "0.0" ? ` · ATR ${k}배` : "";
  return `종가보다 ${pct1(d)} ${d < 0 ? "아래" : "위"}${by}`;
}

/** the card's rows: one per chart level, in its order, with its word, its price as the rules write it and its basis */
export function levelRows(market: Market, bars: readonly Bar[], levels: readonly InvestChartLevel[]): InvestLevelRow[] {
  const close = bars.at(-1)!.c;
  const a = atr(bars, 14).at(-1) ?? null;
  return levels.map((l) => ({
    kind: l.kind,
    price: l.price,
    ...(l.hi != null ? { hi: l.hi } : {}),
    label: ROW_WORD[l.kind],
    value: l.kind === "buyZone" && l.hi != null ? zoneText(market, l.price, l.hi) : money(market, l.price),
    basis: levelBasis(l, close, a),
  }));
}

/** a chart the app can draw (DD 1022 7): CHART_MIN_BARS bars or more, every price and volume a number */
export const drawable = (bars: readonly Bar[]): boolean => bars.length >= CHART_MIN_BARS && bars.every((b) => [b.o, b.h, b.l, b.c, b.v].every(Number.isFinite));

/**
 * The level chart card of one watched symbol from the symbol screen's chart (its bars, levels, source, aria and foot as
 * InvestSymbolDetail.chart has them): its title (SOXL 레벨 차트), span (the days PHONE_CARD draws at most), the rows and
 * the A17 line (settleInvestCards keeps it on the message's last invest card only)
 */
export function levelChartCard(
  symbol: string,
  market: Market,
  chart: { bars: Bar[]; levels: InvestChartLevel[]; asOf: string; source: InvestSource; aria: string; foot: string },
): InvestLevelChartCard {
  return {
    type: "invest_level_chart",
    symbol,
    market,
    title: `${symbol} 레벨 차트`,
    span: `일봉 ${Math.min(chart.bars.length, PHONE_CARD.days)}일`,
    chart: { bars: chart.bars, levels: chart.levels, asOf: chart.asOf, source: chart.source },
    levels: levelRows(market, chart.bars, chart.levels),
    aria: chart.aria,
    foot: chart.foot,
    disclaimer: true,
  };
}

/**
 * A recent alert's line on the symbol screen: its banner's title without the symbol (DD 0914 D2). The stored title is
 * the card's (a stop record's is its banner's), so the two kinds whose banner varies read it.
 */
export function alertLine(a: { kind: string; title: string; symbol: string }, level: number | null): string {
  switch (a.kind) {
    case "stop":
      return "손절 관찰가 도달";
    case "target": {
      const n = level ?? (Number(/([123])차 익절/.exec(a.title)?.[1]) || null);
      return `${kindWord("target", n)} 관찰가 도달`;
    }
    case "buy_zone":
      return "매수 검토 구간 진입";
    case "resistance":
      return a.title.endsWith("위에 있어요") ? "저항 위" : "저항 돌파";
    case "invalidate":
      return "전략 다시 보기";
    case "alert":
      return "내가 정한 가격 도달";
    case "expired":
      return "감시 기간 끝";
    case "gap":
      return a.title.includes("높게 시작") ? "갭 상승 출발" : "갭 하락 출발";
    case "chase":
      return "매수 검토 구간 크게 벗어남";
    case "split":
      return "가격 규칙 멈춤";
    default:
      return a.title.startsWith(`${a.symbol} `) ? a.title.slice(a.symbol.length + 1) : a.title;
  }
}
