/**
 * The level chart card's fixtures (DD 1022 8; lead 1020b): synthetic daily bars and levels, no market data. The card is
 * the protocol's InvestLevelChartCard (agent-runtime 1947, snap-lc): `market`, `chart.source`, the chart levels in the
 * symbol view's shape (kind, price, hi?, label) and one row per chart level with its kind, price (a buy zone's low end)
 * and hi, in the server's order (invest/symbol.ts LEVEL_ORDER; no support: no rule has it). Each row's basis in DD
 * 1737's words, from the bars: the last close's distance in percent and in 14-day ATRs, written the way the server
 * writes figures (@pickle/quant format.ts). Three kinds of price: two-digit dollars (SOXL), three-digit dollars (the
 * label column widens), won (no cents). Shared by qa/invest-level-chart.test.ts and the dev probe's stub.
 */
import type { InvestBar, InvestLevelChartCard, InvestMarket, InvestSource } from "@pickle/protocol";
import { LEVEL_WORD, atr, krw, num, usd, type LevelKind } from "@pickle/quant";

/** `n` weekday bars ending on 2026-11-26, oldest first: a slow wave around `base` with a small drift (deterministic) */
export function fixtureBars(n: number, base: number, amp: number): InvestBar[] {
  const days: string[] = [];
  const end = Date.UTC(2026, 10, 26);
  for (let i = 0; days.length < n; i++) {
    const d = new Date(end - i * 86_400_000);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    days.push(d.toISOString().slice(0, 10));
  }
  days.reverse();
  return days.map((t, k) => {
    const c = base + amp * Math.sin(k / 9) + amp * 0.35 * Math.sin(k / 2.7) + (amp / 200) * k;
    const r = (x: number) => Math.round(x * 100) / 100;
    return { t, o: r(c - amp * 0.05), h: r(c + amp * 0.12), l: r(c - amp * 0.15), c: r(c), v: 1_000_000 + 1000 * k };
  });
}

type Lv = { kind: LevelKind; price: number; hi?: number };

/** the server's order of a symbol's levels (invest/symbol.ts LEVEL_ORDER) */
const ORDER: readonly LevelKind[] = ["stop", "invalidate", "target1", "target2", "target3", "alert", "buyZone", "resistance", "support"];
const SOURCE: InvestSource = { name: "Yahoo(지연 시세)", grade: "B+", asOf: "2026-11-26" };

/**
 * The basis (agent-runtime 1947 §2, DD 1737 (가)): where the level sits against the last close, by the numbers (not the
 * kind), the level the subject: `종가보다 20.8% 아래 · ATR 3.1배`, `종가보다 12.1% 위 · ATR 1.8배`; a distance that rounds
 * to 0.0% `종가와 같은 가격`. A band is measured to its end nearest the close in the same form (`종가보다 7.7% 아래 · ATR
 * 5.1배` to its top, `종가보다 2.0% 위 · ATR 0.7배` to its bottom), `종가가 구간 안` with the close in it. No ATR, no
 * ` · ATR …`
 */
function basisOf(l: Lv, close: number, a: number | null): string {
  if (l.hi !== undefined && close >= l.price && close <= l.hi) return "종가가 구간 안";
  const at = l.hi !== undefined && close > l.hi ? l.hi : l.price;
  const pct = num((Math.abs(at - close) / close) * 100, 1);
  if (pct === "0.0") return "종가와 같은 가격";
  const times = a ? ` · ATR ${num(Math.abs(at - close) / a, 1)}배` : "";
  return `종가보다 ${pct}% ${at < close ? "아래" : "위"}${times}`;
}

function card(symbol: string, bars: InvestBar[], given: Lv[], market: InvestMarket = "US"): InvestLevelChartCard {
  const won = market === "KR";
  const levels = [...given].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const price = (x: number) => (won ? krw(x) : usd(x));
  // a band as the server writes a rule's (invest/rules.ts): $30.00–31.50, 182,000–186,500원
  const value = (l: Lv) => (l.hi === undefined ? price(l.price) : won ? `${num(l.price, 0)}–${krw(l.hi)}` : `${usd(l.price)}–${num(l.hi, 2)}`);
  const word = (l: Lv) => (l.kind === "buyZone" ? "매수 검토 구간" : LEVEL_WORD[l.kind]);
  const last = bars.at(-1)!;
  const a = atr(bars).at(-1) ?? null;
  const close = won ? `${num(last.c, 0)}원` : `${num(last.c, 2)}달러`;
  const said = levels.map((l) => `${LEVEL_WORD[l.kind]} ${l.hi !== undefined ? `${num(l.price, won ? 0 : 2)}에서 ${num(l.hi, won ? 0 : 2)}` : num(l.price, won ? 0 : 2)}`).join(", ");
  return {
    type: "invest_level_chart",
    symbol,
    market,
    title: `${symbol} 레벨 차트`,
    span: "일봉 60일",
    chart: {
      bars,
      levels: levels.map((l) => ({ kind: l.kind, price: l.price, ...(l.hi !== undefined ? { hi: l.hi } : {}), label: `${word(l)} ${value(l)}` })),
      asOf: "2026-11-26",
      source: SOURCE,
    },
    levels: levels.map((l) => ({ kind: l.kind, price: l.price, ...(l.hi !== undefined ? { hi: l.hi } : {}), label: word(l), value: value(l), basis: basisOf(l, last.c, a) })),
    aria: [`11월 26일 종가 ${close}.`, said && `${said}.`, "RSI 48."].filter(Boolean).join(" "),
    foot: "기준 11월 26일 종가 · Yahoo(지연 시세) · B+",
    disclaimer: true,
  };
}

const SOXL: Lv[] = [
  { kind: "stop", price: 25.8 },
  { kind: "target1", price: 36.5 },
  { kind: "target2", price: 40 },
  { kind: "alert", price: 33 },
  { kind: "buyZone", price: 30, hi: 31.5 },
  { kind: "resistance", price: 34.2 },
];

export const LEVEL_CHARTS: Record<string, InvestLevelChartCard> = {
  /** two-digit dollars: six rows (손절, 1차 익절, 2차 익절, 알림, 매수 검토 구간, 저항), three shown and 레벨 근거 3개 더 */
  soxl: card("SOXL", fixtureBars(260, 31, 3.2), SOXL),
  /** three-digit dollars: the label column widens (DD 2145: 136.50 → about 104) */
  big: card("NVDA", fixtureBars(260, 136, 9), [
    { kind: "stop", price: 118.4 },
    { kind: "target1", price: 152 },
    { kind: "target2", price: 168.5 },
    { kind: "buyZone", price: 128, hi: 131.5 },
    { kind: "resistance", price: 146.2 },
  ]),
  /** won, whole (market KR: no cents on the chart either): 1차 익절 212,000 (DD 2145: about 112) */
  won: card(
    "000660",
    fixtureBars(260, 189_400, 11_000),
    [
      { kind: "stop", price: 168_000 },
      { kind: "invalidate", price: 160_000 },
      { kind: "target1", price: 212_000 },
      { kind: "buyZone", price: 182_000, hi: 186_500 },
      { kind: "resistance", price: 201_500 },
    ],
    "KR",
  ),
  /** a level far above the candles (level_offscale: its word and ↑ at the column's top, its price only in its row) */
  offscale: card("SOXL", fixtureBars(260, 31, 3.2), [...SOXL, { kind: "target3", price: 62 }]),
  /** four rows: one would be behind 더, so all four are shown (DD 1119 3) */
  four: card("SOXL", fixtureBars(260, 31, 3.2), [SOXL[0]!, SOXL[1]!, SOXL[4]!, SOXL[5]!]),
  /** one bar: the chart cannot be drawn (DD 1022 7) */
  short: card("SOXL", fixtureBars(1, 31, 3.2), [SOXL[0]!, SOXL[1]!, SOXL[4]!]),
};
