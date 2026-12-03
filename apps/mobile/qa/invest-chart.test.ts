import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FULL_VIEW, PHONE_CARD, type Bar, type ChartLevel, type LineKey } from "@pickle/quant";
import { Legend } from "../src/ui/InvestChart";
import { chartHeight, chartName, DAYS_MAX, DAYS_MIN, dayWords, daysFor, drawChart, drawnKey, drawnOf, nearestBar, readings, themeAt, type ChartInput } from "../src/ui/investChartFit";

// synthetic weekday bars from 2025-12-01, a slow wave around 30 (no market data)
function barsOf(n: number, base = 30, amp = 3): Bar[] {
  const out: Bar[] = [];
  const d = new Date(Date.UTC(2025, 11, 1));
  for (let i = 0; out.length < n; i++) {
    const day = new Date(d.getTime() + i * 86_400_000);
    if (day.getUTCDay() === 0 || day.getUTCDay() === 6) continue;
    const k = out.length;
    const c = base + amp * Math.sin(k / 9) + 0.01 * k;
    out.push({ t: day.toISOString().slice(0, 10), o: c - 0.2, h: c + 0.5, l: c - 0.6, c, v: 1_000_000 + 1000 * k });
  }
  return out;
}
const LEVELS: ChartLevel[] = [
  { kind: "stop", price: 25.8 },
  { kind: "target1", price: 36.5 },
  { kind: "buyZone", price: 30, hi: 31.5 },
];
const SENTENCE = "11월 26일 종가 32.57달러. 합성 데이터.";
const input = (bars = barsOf(260), currency?: "USD" | "KRW"): ChartInput => ({ symbol: "SOXL", bars, levels: LEVELS, summary: SENTENCE, currency });
const ariaOf = (svg: string) => /aria-label="([^"]*)"/.exec(svg)?.[1] ?? null;

describe("InvestChart's arithmetic (DD 2145, DD 0914 D3 / D5)", () => {
  test("days: floor(plot ÷ 3), at least 30, at most 60 (or the layout's own)", () => {
    expect([226, 180, 120, 93, 60, 0].map((w) => daysFor(w))).toEqual([60, 60, 40, 31, 30, 30]);
    expect(daysFor(226, 40)).toBe(40);
    // a layout asking for more than 60 still gets 60 (DD 0914 D5's most)
    expect(daysFor(400, 90)).toBe(60);
    expect([DAYS_MIN, DAYS_MAX]).toEqual([30, 60]);
  });
  test("type at 13 × the text size, never under 13 px; the full view is 420 high, the card 264", () => {
    expect([themeAt(1).tick.size, themeAt(1).label.size, themeAt(1.3).tick.size, themeAt(1.15).label.size, themeAt(0.9).label.size, themeAt(0.9).tick.size]).toEqual([13, 13, 16.9, 15, 13, 13]);
    expect([chartHeight(FULL_VIEW), chartHeight(PHONE_CARD)]).toEqual([420, 264]);
  });
  test("drawn at the measured width, 1:1 (no viewBox scaling), its type at the text size", () => {
    const a = drawChart(input(), 358, 1);
    expect(a.days).toBe(60);
    expect(a.chart.width).toBe(358);
    expect(a.chart.svg).toContain('viewBox="0 0 358 420" width="358" height="420"');
    expect(a.chart.bars.length).toBe(60);
    const b = drawChart(input(), 288, 1.3);
    expect(b.chart.svg).toContain('viewBox="0 0 288 420" width="288"');
    expect(b.chart.svg).toContain('font-size="16.9"');
    expect(b.chart.svg).not.toContain('font-size="13"');
    // the days fit the plot that was drawn with them: a fixed point of daysFor
    expect(b.days).toBe(daysFor(b.chart.plot.x1 - b.chart.plot.x0));
    expect(b.days).toBeLessThan(60);
    expect(b.chart.bars.length).toBe(b.days);
    // labels keep a line apart at the larger type
    expect(b.layout.minGap).toBeGreaterThanOrEqual(22);
    // a width with a fraction (any caller; the part's own clientWidth is whole) is drawn at its whole px: no half-px SVG
    const f = drawChart(input(), 358.6, 1);
    expect(f.chart.width).toBe(358);
    expect(f.chart.svg).toContain('viewBox="0 0 358 420" width="358" height="420"');
  });
  test("fewer bars than days: the days shown are the bars there are", () => {
    const c = drawChart(input(barsOf(40)), 358, 1);
    expect(c.days).toBe(40);
    expect(c.chart.bars.length).toBe(40);
  });
  test("the crosshair's reading: the day and close, then the 20- and 50-day averages (quant's formatter)", () => {
    const inp = input();
    const { chart } = drawChart(inp, 358, 1);
    const rs = readings(inp, chart);
    expect(rs.length).toBe(60);
    const last = inp.bars.at(-1)!;
    expect(rs.at(-1)!.head).toBe(`${dayWords(last.t)} · 종가 $${last.c.toFixed(2)}`);
    expect(rs.at(-1)!.averages).toMatch(/^20일 \d+\.\d{2} · 50일 \d+\.\d{2}$/);
    expect(rs.every((r, i) => r.x === chart.bars[i]!.x)).toBe(true);
    // won: whole numbers and 원; too few days for an average: 확인 불가
    const won = input(barsOf(40, 189_000, 3_000), "KRW");
    const w = drawChart(won, 358, 1);
    const wr = readings(won, w.chart);
    expect(wr[0]!.head).toMatch(/^\d+월 \d+일 · 종가 [\d,]+원$/);
    expect(wr[0]!.averages).toBe("20일 확인 불가 · 50일 확인 불가");
    expect(wr.at(-1)!.averages).toMatch(/^20일 [\d,]+ · 50일 확인 불가$/);
  });
  test("the picture's name: the symbol and the days drawn, then the server's sentence (DD 1442 §1)", () => {
    expect(chartName("SOXL", 40, SENTENCE)).toBe("SOXL 일봉 40일. 11월 26일 종가 32.57달러. 합성 데이터.");
    expect(chartName("005930", 60, "  ")).toBe("005930 일봉 60일.");
    const wide = drawChart(input(), 358, 1);
    expect(ariaOf(wide.chart.svg)).toBe(`SOXL 일봉 60일. ${SENTENCE}`);
    // fitted days: the name says the days the legend says and the bars drawn
    const narrow = drawChart(input(), 288, 1.3);
    expect(narrow.days).toBeLessThan(60);
    expect([ariaOf(narrow.chart.svg), narrow.chart.bars.length]).toEqual([`SOXL 일봉 ${narrow.days}일. ${SENTENCE}`, narrow.days]);
    // fewer bars than days: the bars there are
    const few = drawChart(input(barsOf(40)), 358, 1);
    expect([ariaOf(few.chart.svg), few.chart.bars.length]).toEqual([`SOXL 일봉 40일. ${SENTENCE}`, 40]);
  });
  test("the nearest drawn bar to a point", () => {
    const { chart } = drawChart(input(), 358, 1);
    expect(nearestBar(chart, chart.bars[10]!.x + 0.4)).toBe(10);
    expect(nearestBar(chart, -50)).toBe(0);
    expect(nearestBar(chart, 9999)).toBe(chart.bars.length - 1);
    expect(dayWords("2026-11-26")).toBe("11월 26일");
  });
  test("what the part tells a card (screens-chat 1055): the days and quant's issues, keyed so an equal draw tells nothing", () => {
    // a stop far under the plot, an alert that is not a number, and two supports and a resistance crowding the close
    const crowd = [...LEVELS.slice(1), { kind: "stop", price: 5 }, { kind: "alert", price: Number.NaN }, { kind: "support", price: 29.9 }, { kind: "support", price: 30.1 }, { kind: "resistance", price: 30.2 }] as ChartLevel[];
    const at = (w: number, s: number, levels = crowd) => drawChart({ ...input(), levels }, w, s, PHONE_CARD);
    const wide = at(358, 1);
    const told = drawnOf(wide)!;
    expect(told.days).toBe(wide.days);
    expect(told.issues).toBe(wide.chart.issues);
    expect(told.issues.map((i) => [i.code, i.kind])).toEqual([["level_invalid", "alert"], ["level_offscale", "stop"]]);
    // narrow and large type: the crowded labels give way (their rows are the ones a card lifts)
    const big = drawnOf(at(288, 2))!;
    expect(big.issues.map((i) => `${i.code}:${i.kind}:${i.price}`)).toEqual(["level_invalid:alert:NaN", "level_offscale:stop:5", "label_dropped:support:30.1", "label_dropped:support:29.9", "label_price_dropped:target1:36.5", "label_price_dropped:resistance:30.2"]);
    expect(drawnKey(big)).toBe(`${big.days}|level_invalid:alert:NaN,level_offscale:stop:5,label_dropped:support:30.1,label_dropped:support:29.9,label_price_dropped:target1:36.5,label_price_dropped:resistance:30.2`);
    // the same days and issues at another width: the same key (nothing new to tell)
    expect(drawnKey(drawnOf(at(360, 1)))).toBe(drawnKey(told));
    // other days, the same issues; the same days, other issues: other keys
    const narrow = drawnOf(at(288, 1))!;
    const codes = (d: NonNullable<typeof told>) => d.issues.map((i) => `${i.code}:${i.kind}:${i.price}`);
    expect([narrow.days !== told.days, codes(narrow), drawnKey(narrow) !== drawnKey(told)]).toEqual([true, codes(told), true]);
    const calm = drawnOf(at(358, 1, LEVELS))!;
    expect([calm.days, calm.issues.length, drawnKey(calm) !== drawnKey(told)]).toEqual([told.days, 0, true]);
    // the same days and codes, a level's price or kind changed (a card matches its rows by kind and price): other keys
    const swap = (k: number, lv: ChartLevel) => crowd.map((l, i) => (i === k ? lv : l));
    const moved = drawnOf(at(358, 1, swap(2, { kind: "stop", price: 4 })))!;
    const other = drawnOf(at(358, 1, swap(3, { kind: "invalidate", price: Number.NaN })))!;
    expect([moved.days, other.days, codes(moved), codes(other)]).toEqual([told.days, told.days, ["level_invalid:alert:NaN", "level_offscale:stop:4"], ["level_invalid:invalidate:NaN", "level_offscale:stop:5"]]);
    expect(new Set([drawnKey(told), drawnKey(moved), drawnKey(other)]).size).toBe(3);
    // cannot draw: null
    expect([drawnOf(null), drawnKey(null)]).toEqual([null, "none"]);
  });
});

describe("the legend names the lines drawn (DD 1746)", () => {
  const legend = (lines: readonly LineKey[], days: number | null) => renderToStaticMarkup(createElement(Legend, { lines, days }));
  const words = (html: string) => [...html.matchAll(/<\/svg>([^<]+)<\/span>/g)].map((m) => m[1]);
  test("only the lines quant drew, in the order 20일 · 50일 · 200일 · VWAP, then the days", () => {
    expect(words(legend(["ma20", "ma50", "ma200", "vwap"], 60))).toEqual(["20일", "50일", "200일", "VWAP"]);
    expect(words(legend(["ma20", "ma50", "vwap"], 30))).toEqual(["20일", "50일", "VWAP"]);
    expect(words(legend(["vwap", "ma20"], null))).toEqual(["20일", "VWAP"]);
    expect(legend(["ma20", "ma50", "vwap"], 30)).toContain('<span class="ivc-days tnum">일봉 30일</span>');
    expect(legend(["ma20"], null)).not.toContain("ivc-days");
  });
  test("no line drawn: the days alone where they are said, no legend row at all where they are not (days={false})", () => {
    expect(words(legend([], 30))).toEqual([]);
    expect(legend([], 30)).toBe('<div class="ivc-legend" aria-hidden="true"><span class="ivc-days tnum">일봉 30일</span></div>');
    expect(legend([], null)).toBe("");
  });
  test("the 30-day won card at 256 × 1.3 (DD 1737's picture): quant draws the 20- and 50-day averages and the VWAP, not the 200-day", () => {
    // the bars of screens-chat's level-chart fixtures (fixtureBars(260, 189_400, 11_000)): a wave with a small drift
    const r = (x: number) => Math.round(x * 100) / 100;
    const bars: Bar[] = barsOf(260).map((b, k) => {
      const c = 189_400 + 11_000 * Math.sin(k / 9) + 11_000 * 0.35 * Math.sin(k / 2.7) + 55 * k;
      return { ...b, o: r(c - 550), h: r(c + 1320), l: r(c - 1650), c: r(c) };
    });
    const levels: ChartLevel[] = [
      { kind: "stop", price: 168_000 },
      { kind: "invalidate", price: 160_000 },
      { kind: "target1", price: 212_000 },
      { kind: "buyZone", price: 182_000, hi: 186_500 },
      { kind: "resistance", price: 201_500 },
    ];
    const won: ChartInput = { symbol: "000660", bars, levels, summary: SENTENCE, currency: "KRW" };
    const d = drawChart(won, 256, 1.3, PHONE_CARD);
    expect(d.days).toBe(30);
    expect(d.chart.lines).toEqual(["ma20", "ma50", "vwap"]);
    expect(words(legend(d.chart.lines, d.days))).toEqual(["20일", "50일", "VWAP"]);
  });
});
