/**
 * deck-4a's pages (DD 1734 2–5, DD 1814 B·C, DD 1823): stat cards, the takeaway band, the market table, line-threshold,
 * the divider, the cover's stage row and icon, the board name, the icons' files, and the page check's B2-icon and
 * B2-takeaway. Synthetic data only; the Chrome tests run when Chrome is installed.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DISCLAIMER } from "@pickle/quant";
import { accepted, buildDeck, DECK_FACE, pngSize } from "../src/deck/build";
import { fontFileSrc, type DeckFont } from "../src/deck/font";
import { pageCheckExpression, type DomReport } from "../src/deck/check";
import { DEFAULT_CHROME, withChrome } from "../src/deck/chrome";
import { ICON_DIR, iconSrc } from "../src/deck/icon-file";
import { DECK_ICONS } from "../src/deck/icons";
import { barShares, BODY_H, FONT_LICENCE, renderDeck, splitUnit, TAKEAWAY_CUT, vizIssues } from "../src/deck/render";
import { sparkSvg, thresholdChart } from "../src/deck/linechart";
import { deckCss, FA3 } from "../src/deck/style";
import { gapWords } from "../src/deck/series";
import type { DeckData, DeckFigure, DeckPage, DeckPages, DeckSeries, DividerSlide, Slide } from "../src/deck/types";
import { deckFixture } from "./deck-fixtures";

const CHROME = process.env.PICKLE_DECK_CHROME || DEFAULT_CHROME;
const HAS_CHROME = existsSync(CHROME);
/** the deck's font when QA names it (env only; the path is never written out), else local() and the font rule set aside */
const FONT_PATH = process.env.PICKLE_DECK_FONT;
const withFont = (spec: DeckPages, data: DeckData) => renderDeck(spec, data, FONT_PATH ? { fontSrc: fontFileSrc(FONT_PATH) } : {});

/** a page's markup without narrowDots' wrappers (deck.test's undot) */
const undot = (h: string) =>
  h
    .replace(/<span class="dot">·<\/span>/g, "·")
    .replace(/<span class="nw">([^<]*)<\/span>/g, "$1")
    .replace(/<tspan class="dot" dx="-0.14em">·<\/tspan>/g, "·")
    .replace(/<tspan dx="-0.14em">([^<]*)<\/tspan>/g, "$1");
const pagesOf = (html: string) => [...html.matchAll(/<section class="page" data-n="(\d+)" data-kind="([a-z0-9+-]+)">([\s\S]*?)<\/section>/g)].map((m) => ({ n: Number(m[1]), kind: m[2]!, html: undot(m[3]!) }));
const textOf = (h: string) => h.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** a seeded walk from a to b, n points */
function walk(n: number, a: number, b: number, noise: number, seed = 7): number[] {
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5;
  return Array.from({ length: n }, (_, i) => Math.round((a + ((b - a) * i) / (n - 1) + r() * noise) * 100) / 100);
}
function tradingDays(n: number, end: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(end); out.length < n; t -= 86_400_000) if (![0, 6].includes(new Date(t).getUTCDay())) out.unshift(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** sample (c) with deck-4a's data and one slide of each new kind after the cover; `takeaway` adds the band where it may go */
function deck4a(o: { takeaway?: boolean } = {}): { spec: DeckPages; data: DeckData } {
  const { spec, data } = deckFixture("c");
  const days = tradingDays(130, "2026-11-26");
  const series = (vs: number[], last: number) => vs.map((v, i) => [days[i]!, i === vs.length - 1 ? last : v] as [string, number]);
  // what data.ts gives (agent-runtime 4a-1): the lines, the bars (DD 1814 B2), the big card's icon, the risk reading
  data.figures.hy_d1 = { value: 4.0, format: "spread", digits: 1, source: "rule", asOf: "2026-11-26", role: "threshold", of: "hy" };
  data.figures.vix_d2 = { value: 30, format: "index", digits: 0, source: "rule", asOf: "2026-11-26", role: "threshold", of: "vix" };
  data.figures.hy = { ...data.figures.hy!, bar: { max: 5, ticks: [3.5, 4] }, icon: "shield-alert", name: "하이일드 스프레드" };
  data.figures.vix = { ...data.figures.vix!, bar: { max: 37.5, ticks: [25, 30] }, icon: "thermometer", name: "VIX 종가" };
  data.figures.breadth = { ...data.figures.breadth!, bar: { max: 100, ticks: [60] }, icon: "line-card", name: "200일선 위 종목 비율" };
  data.figures.ust10y = { ...data.figures.ust10y!, name: "미 10년물 금리" };
  // each series' second line as series.ts writes it (DD 2013 1, DD 2152 5)
  const gap = (ref: string, sr: Omit<DeckSeries, "gap">): DeckSeries => ({ ...sr, gap: gapWords(data.figures[ref] as DeckFigure & { value: number }, sr.lines) });
  data.series = {
    hy: gap("hy", { points: series(walk(130, 2.84, 3.92, 0.12), 3.92), cadence: "daily", lines: [{ value: 4, label: "4.0%p(D1)", ref: "hy_d1" }, { value: 3.5, label: "3.5%p(A1)", ref: "hy_th" }, { value: 3.34, label: "6개월 최저+0.5" }], asOf: "2026-11-25", source: "fred", path: "6개월 2.84%p → 3.92%p" }),
    vix: gap("vix", { points: series(walk(130, 16, 27.4, 3), 27.4), cadence: "daily", lines: [{ value: 30, label: "30(D2)", ref: "vix_d2" }, { value: 25, label: "25(A2)", ref: "vix_th" }], asOf: "2026-11-26", source: "cboe", path: "6개월 16.00 → 27.40" }),
    ust10y: gap("ust10y", { points: series(walk(130, 4.2, 4.53, 0.12), 4.53), cadence: "daily", lines: [{ value: 5, label: "5.0%(A5)", ref: "ust_th" }], asOf: "2026-11-26", source: "fred", path: "6개월 4.20% → 4.53%" }),
  };
  const row = (id: string, name: string, value: string, change: string, source: string) => ({ id, name, value, change, spark: walk(60, 10, 12, 1), asOf: "2026-11-26", source });
  data.market = {
    rows: [
      row("spx", "S&P500", "6,012.45", "−1.84%", "toss"),
      row("ndx", "나스닥100", "21,304.90", "−2.31%", "toss"),
      row("sox", "반도체(SOX)", "4,938.71", "+2.74%", "toss"),
      row("vix", "VIX", "27.40", "+7.77%", "cboe"),
      row("ust10y", "미 10년", "4.53%", "+0.09%p", "fred"),
      row("ust2y", "미 2년", "4.41%", "—", "fred"),
      row("hy", "하이일드", "3.92%p", "+0.09%p", "fred"),
      row("kospi", "코스피", "2,512.34", "−1.12%", "krx"),
      row("usdkrw", "원/달러", "1,398원", "+0.21%", "toss"),
      row("usdjpy", "엔/달러", "154.28엔", "+0.04%", "toss"),
    ],
  };
  data.edition = "11월 27일 아침판";
  data.heroIcon = "shield-alert";
  const tk = (text: string, em: string) => (o.takeaway ? { takeaway: { text, em } } : {});
  const sec = spec.sections;
  const extra: DeckPage[] = [
    { kind: "stat-cards", section: sec[1], kicker: "핵심 지표", headline: "신용은 경보선 위, 변동성은 아래예요", cards: [{ ref: "hy", line: "하이일드 스프레드" }, { ref: "vix", line: "변동성은 경보선까지 남았나요?" }, { ref: "breadth", line: "200일선 위 종목은 얼마나 되나요?" }], ...tk("신용은 경계 쪽이고 변동성은 아직 지켜볼 때예요", "지켜볼 때예요") },
    { kind: "line-threshold", section: sec[1], kicker: "신용 · 하이일드", headline: "하이일드는 6개월 최저에서 올라왔어요", panels: [{ ref: "hy", note: "경보선은 넘었지만 심각선까지는 남았어요." }], ...tk("경보선을 넘었으니 심각선을 지켜봐요", "심각선을 지켜봐요") },
    { kind: "line-threshold", section: sec[1], kicker: "변동성 · 금리", headline: "VIX와 미 10년물은 선 아래예요", panels: [{ ref: "vix", note: "경보선 아래에서 오르내리고 있어요." }, { ref: "ust10y", note: "5% 선까지는 아직 거리가 있어요." }] },
    { kind: "market-table", section: sec[0], kicker: "시장 데이터", headline: "지수는 내리고 신용 스프레드는 넓어졌어요" },
    { kind: "divider", section: sec[2], no: "01", title: "오늘의 이슈", line: "확인한 것과 아직 확인하지 못한 것을 나눠 적었어요.", icon: "newspaper" },
  ];
  const pages: DeckPage[] = [...spec.slides];
  pages.splice(1, 0, ...extra);
  return { spec: { ...spec, slides: pages }, data };
}

async function checkHtml(html: string): Promise<DomReport> {
  return withChrome(CHROME, async (page) => {
    const f = `${page.dir}/p.html`;
    await Bun.write(f, html);
    await page.viewport(1280, 720);
    await page.goto(`file://${f}`);
    await page.evaluate("document.fonts.ready.then(() => true)");
    return page.evaluate<DomReport>(pageCheckExpression({ disclaimer: DISCLAIMER, playbook: null, licence: FONT_LICENCE, palette: Object.values(FA3), fontFamily: DECK_FACE }));
  });
}
/** a page check's fails, less the font's when no font file was named */
const fails = (r: DomReport) => r.fails.filter((f) => FONT_PATH || f.rule !== "B2-font");

describe("the board name at the head's right (DD 1734 0-5, DD 1814 B5)", () => {
  test("every page carries the server's words once, in the head; a deck without them draws none", () => {
    const { spec, data } = deck4a();
    const ps = pagesOf(renderDeck(spec, data));
    expect(ps.length).toBe(spec.slides.length);
    for (const p of ps) expect(p.html.split('data-role="board-name"').length - 1).toBe(1);
    expect(ps[0]!.html).toContain('<div class="board" data-role="board-name">11월 27일 아침판</div>');
    const { edition: _e, ...rest } = data;
    expect(renderDeck(spec, rest)).not.toContain("board-name");
  });
});

describe("stat cards (DD 1734 2, DD 1814 B1·B2)", () => {
  const { spec, data } = deck4a();
  const p = pagesOf(renderDeck(spec, data)).find((x) => x.kind === "stat-cards")!;
  const card = (ref: string) => p.html.match(new RegExp(`<div class="stc-c [^"]*" data-ref="${ref}">[\\s\\S]*?<p class="g t-foot">[^<]*</p></div></div>`))![0];
  test("a number and its unit apart; the big card's icon is the code's pick for its figure, the small cards have none", () => {
    expect(splitUnit("3.92%p")).toEqual(["3.92", "%p"]);
    expect(splitUnit("25.0% 아래")).toEqual(["25.0", "% 아래"]);
    expect(splitUnit("−1.84%")).toEqual(["−1.84", "%"]);
    expect(splitUnit("1,398원")).toEqual(["1,398", "원"]);
    expect(splitUnit("확인 불가")).toEqual(["확인 불가", ""]);
    expect(card("hy")).toContain('class="stc-c big"');
    expect(card("hy")).toMatch(/<img class="icon" src="data:image\/png;base64,[^"]+" width="120" height="120" alt="" data-viz="icon" data-icon="shield-alert">/);
    expect(card("hy")).toContain('<div class="v">3.92<span class="u">%p</span></div>');
    for (const r of ["vix", "breadth"]) {
      expect(card(r)).toContain('class="stc-c small');
      expect(card(r)).not.toContain("<img");
    }
    expect(p.html.split('data-viz="icon"').length - 1).toBe(1);
  });
  test("a big card whose figure has no icon closes up, with no picture; the icon is the data's, never the card's ref", () => {
    const d = deck4a();
    const s = d.spec.slides.find((x) => x.kind === "stat-cards")!;
    if (s.kind !== "stat-cards") throw new Error("no stat cards");
    s.cards[0] = { ref: "us2y_spread", line: "장단기 금리차" };
    const h = pagesOf(renderDeck(d.spec, d.data)).find((x) => x.kind === "stat-cards")!.html;
    expect(h).toContain('class="stc-c big no-icon" data-ref="us2y_spread"');
    expect(h).not.toContain("<img");
  });
  test("the number is ink, red only for a risk reading: a negative number keeps the ink (principle 3, DD 1734 7)", () => {
    const d = deck4a();
    d.data.figures.vix = { ...d.data.figures.vix!, value: -27.4 };
    d.data.figures.hy = { ...d.data.figures.hy!, risk: true };
    const h = pagesOf(renderDeck(d.spec, d.data)).find((x) => x.kind === "stat-cards")!.html;
    expect(h).toMatch(/data-ref="hy">[\s\S]*?<div class="v risk">/);
    expect(h).toMatch(/data-ref="vix">[\s\S]*?<div class="v">−27/);
  });
  test("the bar is the data's (DD 1814 B2): the fill and two ticks at most as shares of max; none under a value below 0", () => {
    const f = data.figures;
    const b = barShares(f.breadth!)!;
    expect(b.fill).toBeCloseTo(52.4, 9);
    expect(b.ticks.map((t) => Math.round(t * 1e6) / 1e6)).toEqual([60]);
    const v = barShares(f.vix!)!;
    expect(v.fill).toBeCloseTo((27.4 / 37.5) * 100, 9);
    expect(v.ticks.map((t) => Math.round(t * 10) / 10)).toEqual([66.7, 80]);
    expect(barShares({ ...f.vix!, bar: { max: 37.5, ticks: [10, 25, 30] } })!.ticks.length).toBe(2);
    // no bar from the data, an unknown value, a value under 0, a max that is not above 0: none
    expect(barShares(f.sp500!)).toBeNull();
    expect(barShares({ ...f.vix!, value: null })).toBeNull();
    expect(barShares({ ...f.vix!, value: -1 })).toBeNull();
    expect(barShares({ ...f.vix!, bar: { max: 0, ticks: [] } })).toBeNull();
    // past max the fill stops at the end; a tick past max is not drawn
    expect(barShares({ ...f.breadth!, value: 140 })!.fill).toBe(100);
    expect(barShares({ ...f.breadth!, bar: { max: 100, ticks: [60, 120] } })!.ticks.length).toBe(1);
  });
  test("the grey line names the lines (임계) and the figure's source and day", () => {
    expect(textOf(card("breadth"))).toContain("임계 60% · 모시 계산 · B · 11/26 기준");
    expect(textOf(card("hy"))).toContain("임계 3.5%p · 4.0%p · FRED · A · 11/25 기준");
    // a tick no threshold figure has is written in the figure's own format
    const d = deck4a();
    d.data.figures.vix = { ...d.data.figures.vix!, bar: { max: 40, ticks: [32] } };
    expect(textOf(pagesOf(renderDeck(d.spec, d.data)).find((x) => x.kind === "stat-cards")!.html)).toContain("임계 32.00 · CBOE");
    expect(card("hy").split('class="tick"').length - 1).toBe(2);
  });
});

describe("the takeaway band (DD 1734 3)", () => {
  test("its last piece in blue 800 when the text ends with it; the body 80 shorter; only on its four kinds (DD 1955 1)", () => {
    const { spec, data } = deck4a({ takeaway: true });
    const ps = pagesOf(renderDeck(spec, data));
    const sc = ps.find((x) => x.kind === "stat-cards")!.html;
    expect(sc).toContain('<div class="tk" data-role="takeaway"><p>신용은 경계 쪽이고 변동성은 아직 <em>지켜볼 때예요</em></p></div>');
    expect(sc).toContain(`<div class="body" style="height:${BODY_H - TAKEAWAY_CUT}px">`);
    // a page without it keeps the whole body
    const lt2 = ps.filter((x) => x.kind === "line-threshold")[1]!.html;
    expect(lt2).not.toContain('class="tk"');
    expect(lt2).toContain('<div class="body">');
    // an em that is not the text's end is not drawn as one
    const s = spec.slides.find((x) => x.kind === "table")!;
    if (s.kind !== "table") throw new Error("no table");
    s.takeaway = { text: "표의 값은 모두 직전 마감 기준이에요", em: "모두" };
    expect(pagesOf(renderDeck(spec, data)).find((x) => x.kind === "table")!.html).toContain('<div class="tk" data-role="takeaway"><p>표의 값은 모두 직전 마감 기준이에요</p></div>');
    // a kind the band does not go on draws none, whatever its JSON carries: flows and the market table too (DD 1955 1,
    // DD 1734 3)
    for (const k of ["gauges", "flows", "market-table"]) {
      const g = spec.slides.find((x) => x.kind === k)!;
      (g as unknown as { takeaway: unknown }).takeaway = { text: "덧붙인 띠예요", em: "띠예요" };
      const h = pagesOf(renderDeck(spec, data)).find((x) => x.kind === k)!.html;
      expect(h).not.toContain('class="tk"');
      expect(h).not.toContain('<div class="body" style="height');
    }
  });
});

describe("a flows page takes no band (DD 1955 1)", () => {
  test("its chart and notes keep the whole body, whatever its JSON carries", () => {
    const { spec, data } = deck4a();
    const s = spec.slides.find((x) => x.kind === "flows")!;
    if (s.kind !== "flows") throw new Error("no flows");
    const n = spec.slides.indexOf(s);
    // the chart's height, the notes where the stylesheet puts them (348 = 416 − 68), and no band
    const at = (h: string) => [Number(h.match(/<div class="fl-l viz"[^>]*><svg[^>]*viewBox="0 0 760 (\d+)"/)![1]), h.includes('<div class="fl-notes"><p'), h.includes('data-role="takeaway"')];
    expect(at(pagesOf(renderDeck(spec, data))[n]!.html)).toEqual([BODY_H - 68, true, false]);
    (s as unknown as { takeaway: unknown }).takeaway = { text: "외국인 매도는 줄었지만 방향은 아직 몰라요", em: "아직 몰라요" };
    expect(at(pagesOf(renderDeck(spec, data))[n]!.html)).toEqual([BODY_H - 68, true, false]);
    expect(deckCss("x")).toContain(".fl-notes{position:absolute;left:0;top:348px;width:760px}");
  });
});

describe("the market table (DD 1734 5)", () => {
  const { spec, data } = deck4a();
  const h = pagesOf(renderDeck(spec, data)).find((x) => x.kind === "market-table")!.html;
  test("two columns of five rows: name, value, the day's change as text (no colour), the 60-day line, day and source", () => {
    const tables = h.match(/<table class="mt">[\s\S]*?<\/table>/g)!;
    expect(tables.length).toBe(2);
    expect(tables.map((t) => t.split("<tr data-row=").length - 1)).toEqual([5, 5]);
    expect(tables[0]).toContain('<tr data-row="spx"><td class="t-table nm">S&amp;P500</td><td class="t-table r v"><span class="fig">6,012.45</span></td><td class="t-table r ch"><span class="fig">−1.84%</span></td>');
    expect(tables[1]).toContain('data-row="ust2y"');
    // no colour on the change: no style in its cell
    expect(h).not.toMatch(/class="t-table r ch"[^>]*style/);
    // each line: 60 points and one end dot
    const sparks = h.match(/<polyline points="([^"]+)"[^>]*data-role="spark"/g)!;
    expect(sparks.length).toBe(10);
    expect(sparks[0]!.match(/points="([^"]+)"/)![1]!.split(" ").length).toBe(60);
    expect(h.split('data-role="end"').length - 1).toBe(10);
    expect(textOf(h)).toContain("11/26 FRED");
  });
  test("a row the day's reading had no value for says 확인 불가; no change, day or source draws a dash", () => {
    const d = deck4a();
    d.data.market!.rows[1] = { ...d.data.market!.rows[1]!, value: null, change: null, asOf: null, source: null };
    const m = pagesOf(renderDeck(d.spec, d.data)).find((x) => x.kind === "market-table")!.html;
    expect(m).toContain('<tr data-row="ndx"><td class="t-table nm">나스닥100</td><td class="t-table r v"><span class="fig">확인 불가</span></td><td class="t-table r ch"><span class="fig">—</span></td>');
    expect(m).toMatch(/data-row="ndx">[\s\S]*?<td class="t-foot bs">—<\/td><\/tr>/);
  });
  test("its footer names the rows' sources", () => {
    expect(textOf(h.match(/<span class="l" data-role="foot-left">([\s\S]*?)<\/span>/)![1]!)).toBe("출처: 토스증권, CBOE, FRED, KRX · 판정 2026-11-27 08:00 KST");
  });
  test("a sparkline needs two points; a flat one sits in the middle", () => {
    expect(sparkSvg([1])).toBe("");
    expect(sparkSvg([2, 2, 2])).toContain('points="3.0,12.0 56.0,12.0 109.0,12.0"');
  });
});

describe("line-threshold (DD 1734 5, DD 1814 C1·C2)", () => {
  const { spec, data } = deck4a();
  const ps = pagesOf(renderDeck(spec, data)).filter((x) => x.kind === "line-threshold");
  test("one panel: the chart with its caption (unit, day, source), each line red and dashed with its name, the number and note at the right", () => {
    const h = ps[0]!.html;
    expect(h).toContain('data-role="caption">단위 %p · 11월 25일 기준 · FRED</text>');
    expect(h.split('data-role="threshold"').length - 1).toBe(3);
    for (const l of ["4.0%p(D1)", "3.5%p(A1)", "6개월 최저+0.5"]) expect(h).toContain(`data-role="threshold-label">${l}</text>`);
    expect(h).toContain('data-role="end-label">3.92%p</text>');
    expect(h).toContain(`stroke="${FA3.red}" stroke-width="1.5" stroke-dasharray="6 5"`);
    expect(h).toContain(`fill="${FA3.rule2}" fill-opacity="0.7" data-role="area"`);
    expect(textOf(h.match(/<div class="lt-r">[\s\S]*$/)![0])).toContain("하이일드 스프레드3.92%p6개월 2.84%p → 3.92%p4.0%p(D1)에서 0.08%p경보선은 넘었지만 심각선까지는 남았어요.");
    // the second line (DD 2013 1): the distance from the nearest line, as series.ts wrote it, under the path
    expect(h).toContain('<p class="path">6개월 2.84%p → 3.92%p</p><p class="aux">4.0%p(D1)에서 0.08%p</p><p class="note t-body">');
    expect(h).toMatch(/<svg [^>]*viewBox="0 0 760 416"/);
    expect(h).toContain('<div class="num">3.92%p</div>');
    // a risk reading: the number red, as on a card (by the reading, never the sign)
    const d = deck4a();
    d.data.figures.hy = { ...d.data.figures.hy!, risk: true };
    expect(pagesOf(renderDeck(d.spec, d.data)).filter((x) => x.kind === "line-threshold")[0]!.html).toContain('<div class="num risk">3.92%p</div>');
    // a negative number that is no risk reading keeps the ink: no big number turns red by its sign (DD 1734 7, DD 2354 K2)
    const e = deck4a();
    e.data.figures.hy = { ...e.data.figures.hy!, value: -3.92 };
    expect(pagesOf(renderDeck(e.spec, e.data)).filter((x) => x.kind === "line-threshold")[0]!.html).toContain('<div class="num">−3.92%p</div>');
  });
  test("two panels: half each, the name over the chart and the note under it", () => {
    const h = ps[1]!.html;
    expect(h.split('class="ltp"').length - 1).toBe(2);
    expect(h.match(/viewBox="0 0 564 316"/g)!.length).toBe(2);
    expect(textOf(h)).toContain("VIX 종가단위 포인트 · 11월 26일 기준 · CBOE");
    expect(textOf(h)).toContain("미 10년물 금리단위 % · 11월 26일 기준 · FRED");
  });
  test("the right-hand labels never cross: stacked 18 px apart at least, in the chart", () => {
    // the last point between two lines a hair apart: all three labels want nearly one height
    const pts = tradingDays(30, "2026-11-26").map((d, i) => [d, 2.5 + i * (0.996 / 29)] as [string, number]);
    const c = thresholdChart({ points: pts, lines: [{ value: 3.5, label: "3.5%p(A1)" }, { value: 3.49, label: "6개월 최저+0.5" }], width: 760, height: 416, caption: "단위 %p · 11월 26일 기준 · FRED", endLabel: "3.50%p", digits: 2 });
    const ys = [...c.svg.matchAll(/<text x="[\d.]+" y="([\d.]+)"[^>]*data-role="(?:threshold|end)-label"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
    expect(ys.length).toBe(3);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(17.9);
    for (const y of ys) expect(y >= c.plot.y0 && y <= c.plot.y1 + 15).toBe(true);
  });
  test("the time axis: M/D within a year, YYYY.M over a longer span (36 months)", () => {
    const daily = thresholdChart({ points: tradingDays(130, "2026-11-26").map((d, i) => [d, i] as [string, number]), lines: [], width: 760, height: 416, caption: "c", endLabel: "e", digits: 0 });
    expect([...daily.svg.matchAll(/data-role="day">([^<]+)</g)].map((m) => m[1])).toEqual(["5/29", "8/27", "11/26"]);
    const months = Array.from({ length: 36 }, (_, i) => [`${2023 + Math.floor((i + 11) / 12)}-${String(((i + 11) % 12) + 1).padStart(2, "0")}-01`, i] as [string, number]);
    const monthly = thresholdChart({ points: months, lines: [], width: 760, height: 416, caption: "c", endLabel: "e", digits: 0 });
    expect([...monthly.svg.matchAll(/data-role="day">([^<]+)</g)].map((m) => m[1])).toEqual(["2023.12", "2025.5", "2026.11"]);
  });
  test("the axis numbers take the step's decimals", () => {
    const pts = tradingDays(30, "2026-11-26").map((d, i) => [d, 2.6 + i * 0.05] as [string, number]);
    const c = thresholdChart({ points: pts, lines: [{ value: 3.5, label: "3.5%p(A1)" }], width: 760, height: 416, caption: "단위 %p · 11월 26일 기준 · FRED", endLabel: "4.05%p", digits: 2 });
    const ticks = [...c.svg.matchAll(/data-role="tick"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(ticks).toEqual(["2.5", "3.0", "3.5", "4.0"]);
  });
});

describe("the line-threshold chart: its axis numbers, its lines, its labels (lead 0014, DD 0017)", () => {
  /** 20 days from a to b */
  const walk20 = (a: number, b: number) => Array.from({ length: 20 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, "0")}`, Math.round((a + ((b - a) * i) / 19) * 1e4) / 1e4] as [string, number]);
  /** each chart's axis on a page: [the number drawn, the tick's value] */
  const axes = (html: string) => html.split("<svg").slice(1).map((s) => [...s.matchAll(/data-role="tick" data-v="([^"]+)">([^<]+)</g)].map((m) => [m[2]!, Number(m[1])] as const));
  /** hy's chart drawn over a to b (no lines), as the first line-threshold page draws it */
  const hyPage = (a: number, b: number, lines: DeckSeries["lines"] = []) => {
    const d = deck4a();
    d.data.series!.hy = { ...d.data.series!.hy!, points: walk20(a, b), lines };
    return pagesOf(renderDeck(d.spec, d.data)).find((x) => x.kind === "line-threshold")!.html;
  };
  /** the number an axis label writes (1,380.2, −0.5) */
  const read = (s: string) => Number(s.replace(/,/g, "").replace("−", "-"));

  test("an axis number is its tick's value, never rounded, never one number on two ticks; a step finer than the digits widens (DD 0017 R11)", () => {
    // 10 to 100 takes one decimal at most: the step 0.05 widens to 0.1 (three ticks at most)
    expect(axes(hyPage(18.2, 18.35))[0]!.map((x) => x[0])).toEqual(["18.2", "18.3"]);
    // under 10, two: 0.025 widens to 0.05 (3.875 is never drawn 3.88)
    expect(axes(hyPage(3.84, 3.92))[0]!.map((x) => x[0])).toEqual(["3.85", "3.90"]);
    // too flat for two ticks inside one decimal: the step's own digits, the one way past them
    expect(axes(hyPage(18.21, 18.33))[0]!.map((x) => x[0])).toEqual(["18.25", "18.30"]);
    // every chart drawn: the fixture's pages and these
    const pages = [...pagesOf(renderDeck(deck4a().spec, deck4a().data)).map((p) => p.html), ...[[18.2, 18.35], [3.84, 3.92], [18.21, 18.33], [3.9, 3.92], [12.4, 12.9], [1380.2, 1380.9]].map(([a, b]) => hyPage(a!, b!))];
    let charts = 0;
    for (const axis of pages.flatMap(axes).filter((a) => a.length)) {
      charts++;
      for (const [s, v] of axis) expect([s, Math.abs(read(s) - v) < 1e-9]).toEqual([s, true]);
      expect(new Set(axis.map((x) => x[0])).size).toBe(axis.length);
    }
    expect(charts).toBeGreaterThanOrEqual(9);
  });

  test("a pp series's caption says 단위 %p (a change, as its figure is written)", () => {
    const d = deck4a();
    d.data.figures.hy = { ...d.data.figures.hy!, format: "pp" };
    const h = pagesOf(renderDeck(d.spec, d.data)).find((x) => x.kind === "line-threshold")!.html;
    expect(h).toMatch(/data-role="caption">단위 %p · /);
  });

  test("a line above or below every point is drawn inside the plot", () => {
    const { svg, plot } = thresholdChart({ points: walk20(3.0, 3.5), lines: [{ value: 4.5, label: "4.5%p(D1)" }, { value: 2.0, label: "2.0%p(B1)" }], width: 760, height: 416, caption: "단위 %p", endLabel: "3.50%p", digits: 2 });
    const ys = [...svg.matchAll(/<line [^>]*y1="([\d.-]+)"[^>]*data-role="threshold"/g)].map((m) => Number(m[1]));
    expect(ys.length).toBe(2);
    for (const y of ys) expect([y >= plot.y0, y <= plot.y1]).toEqual([true, true]);
  });

  test("a flat series with a line at its value: every coordinate is a number", () => {
    const { svg } = thresholdChart({ points: walk20(3.5, 3.5), lines: [{ value: 3.5, label: "3.5%p(A1)" }], width: 760, height: 416, caption: "단위 %p", endLabel: "3.50%p", digits: 2 });
    expect(svg).not.toContain("NaN");
    const coords = [...svg.matchAll(/ (?:x|y|x1|x2|y1|y2|cx|cy)="([^"]*)"/g)].map((m) => Number(m[1]));
    expect(coords.length).toBeGreaterThan(10);
    expect(coords.every((v) => Number.isFinite(v))).toBe(true);
  });

  test("labels pushed more than 18 px from their line's height are counted: the chart's data-issues, the job's vizIssues", () => {
    // three lines at the last value: four labels wanting one height, stacked 18 px apart (two move 27 px)
    const crowd = [{ value: 3.92, label: "4.0%p(D1)" }, { value: 3.92, label: "3.5%p(A1)" }, { value: 3.92, label: "6개월 최저+0.5" }];
    const h = hyPage(3.5, 3.92, crowd);
    expect(Number(/data-viz="chart" data-issues="(\d+)"/.exec(h)![1])).toBeGreaterThanOrEqual(1);
    expect(vizIssues(h).chart).toBeGreaterThanOrEqual(1);
    // the fixture's own charts keep their labels where they belong
    expect(vizIssues(pagesOf(renderDeck(deck4a().spec, deck4a().data)).map((p) => p.html).join("")).chart).toBe(0);
  });
});

describe("the build takes pages: the model's slides checked, a divider drawn and never counted (DD 1814 B3, FA4-7)", () => {
  // a font that is there as far as the build knows (its path only reaches a URL), and no browser: a build that passes
  // the check stops at Chrome
  const font: DeckFont = { ok: true, path: "/no/such/font.ttf", family: "Noto Sans KR", wght: [100, 900], bytes: 1 };
  const o = { name: "pages", font, chrome: "/no/such/chrome", generatedAt: "2026-11-27T00:00:00.000Z" };
  const div: DividerSlide = { kind: "divider", no: "01", title: "오늘의 이슈", line: "확인한 것과 아직 확인하지 못한 것을 나눠 적었어요.", icon: "newspaper" };
  test("a deck with a divider passes the check as it does without one; a fail is filed on the page its slide is drawn on", async () => {
    const { spec, data } = deckFixture("c");
    const pages: DeckPages = { ...spec, slides: [spec.slides[0]!, div, ...spec.slides.slice(1)] };
    expect(await buildDeck(spec, data, o)).toMatchObject({ ok: false, reason: "browser" });
    expect(await buildDeck(pages, data, o)).toMatchObject({ ok: false, reason: "browser" });
    // the model's second slide names a figure the data has not: refused, on page 3 (the divider is page 2)
    const bad = { ...spec.slides[1]!, headline: `${(spec.slides[1] as { headline: string }).headline} {nope}` } as Slide;
    const r = await buildDeck({ ...pages, slides: [pages.slides[0]!, div, bad, ...pages.slides.slice(3)] }, data, o);
    if (r.ok || r.reason !== "check") throw new Error(`not refused by the check: ${JSON.stringify(r).slice(0, 200)}`);
    expect(r.check!.perSlide.filter((x) => x.fails.length).map((x) => [x.n, x.kind])).toEqual([[3, bad.kind]]);
    expect([r.check!.slides, r.check!.dividers]).toEqual([spec.slides.length + 1, 1]);
  });
  test("accepted: 24–30 of the model's slides, the dividers on top, and the PDF as many pages as drawn", () => {
    const ok = { slides: 32, pdfPages: 32, fails: 0, disclaimerOk: true, dividers: 2 };
    expect(accepted(ok)).toBe(true);
    expect(accepted({ ...ok, slides: 26, pdfPages: 26 })).toBe(true);
    expect(accepted({ ...ok, slides: 33, pdfPages: 33 })).toBe(false);
    expect(accepted({ ...ok, slides: 25, pdfPages: 25 })).toBe(false);
    expect(accepted({ ...ok, pdfPages: 30 })).toBe(false);
    expect(accepted({ ...ok, dividers: undefined })).toBe(false);
  });
});

describe("the divider (DD 1734 5, DD 1814 B3)", () => {
  test("navy, its number, title and line, its icon; no body", () => {
    const { spec, data } = deck4a();
    const h = pagesOf(renderDeck(spec, data)).find((x) => x.kind === "divider")!.html;
    expect(h).toContain('<div class="dv-box"><div class="dv-no">01</div><h2 class="dv-t">오늘의 이슈</h2><p class="dv-l">확인한 것과 아직 확인하지 못한 것을 나눠 적었어요.</p></div>');
    expect(h).toContain('data-viz="icon" data-icon="newspaper"');
    expect(h).toContain('width="240" height="240"');
    expect(h).not.toContain('class="body"');
    expect(deckCss("x")).toContain(`.page[data-kind="divider"]{background:${FA3.ink};background-image:none}`);
    // the band's last piece is blue 800 (DD 1734 3)
    expect(deckCss("x")).toContain(`.tk em{font-style:normal;font-weight:800;color:${FA3.blue}}`);
  });
});

describe("the cover's stage row and icon (DD 1734 1·4, DD 1814 B4·C3)", () => {
  test("탈출, 회복 and the scenario code gave; two cells without one; the icon at the lead's right", () => {
    const { spec, data } = deck4a();
    const h = pagesOf(renderDeck(spec, data))[0]!.html;
    expect(h.split('class="hs-c"').length - 1).toBe(3);
    expect(textOf(h)).toContain("탈출 단계탈출 3단계 방어 준비회복 단계회복 1단계 바닥 탐색시나리오A 닷컴·서브프라임형");
    expect(h).toContain('<div class="lr"><p class="lead">');
    expect(h).toContain('data-viz="icon" data-icon="shield-alert"');
    // the row's figures come from the stages' sources: the footer names them
    expect(textOf(h.match(/<span class="l" data-role="foot-left">([\s\S]*?)<\/span>/)![1]!)).toBe("출처: FRED, CBOE, BLS, KRX, 판정 규칙 · 판정 2026-11-27 08:00 KST");
    const { scenario: _s, ...rest } = data.stages!;
    const two = pagesOf(renderDeck(spec, { ...data, stages: rest }))[0]!.html;
    expect(two.split('class="hs-c"').length - 1).toBe(2);
    expect(two).not.toContain("시나리오");
    // no icon: the lead as it was, no row around it
    const { heroIcon: _h, ...noIcon } = data;
    const plain = pagesOf(renderDeck(spec, noIcon))[0]!.html;
    expect(plain).not.toContain('class="lr"');
    expect(plain).not.toContain("<img");
  });
  test("a stage value too wide for one line at 40 px is drawn at 28", () => {
    const { spec, data } = deck4a();
    const long = pagesOf(renderDeck(spec, { ...data, stages: { ...data.stages!, scenario: "C 2023년 10월형 상승 전환" } }))[0]!.html;
    expect(long).toContain('data-stage="scenario"><div class="hs-l">시나리오</div><div class="hs-v sm">C 2023년 10월형 상승 전환</div>');
    expect(long).toContain('data-stage="escape"><div class="hs-l">탈출 단계</div><div class="hs-v">');
  });
});

describe("the icons (DD 1734 4, DD 1823)", () => {
  test("32 ids, one 384 × 384 PNG each and no other file; an id outside the list has no picture", () => {
    expect(DECK_ICONS.length).toBe(32);
    expect(readdirSync(ICON_DIR).sort()).toEqual(DECK_ICONS.map((id) => `${id}.png`).sort());
    for (const id of DECK_ICONS) expect(pngSize(new Uint8Array(readFileSync(join(ICON_DIR, `${id}.png`))))).toEqual({ width: 384, height: 384 });
    expect(iconSrc("chip")!.startsWith("data:image/png;base64,iVBORw0KGgo")).toBe(true);
    // a path out of the list never reaches the file system, not even one that names a real file
    for (const bad of ["../chip", "../deck-icons/chip", "nope", "", null, undefined]) expect(iconSrc(bad)).toBeNull();
  });
});

describe.skipIf(!HAS_CHROME)("the page check on deck-4a's pages (DD 1734 7)", () => {
  test(
    "every new kind, with and without the band, passes: no overlap, no clip, colours in FA3, icons only where they go",
    async () => {
      for (const takeaway of [false, true]) {
        const { spec, data } = deck4a({ takeaway });
        const r = await checkHtml(withFont(spec, data));
        expect(r.pages).toBe(spec.slides.length);
        expect(fails(r).filter((f) => f.n <= 6)).toEqual([]);
      }
    },
    90_000,
  );
  test(
    "B2-icon: an icon on a data page, a fourth icon, an icon over a text; FA4-3 takes an icon but no other picture",
    async () => {
      const { spec, data } = deck4a();
      const html = withFont(spec, data);
      const icon = html.match(/<img class="icon"[^>]*>/)![0];
      const lt = html.indexOf('data-kind="line-threshold"');
      // an icon put on the line-threshold page, after its headline
      const onData = html.slice(0, lt) + html.slice(lt).replace('<h2 class="headline">', `${icon}<h2 class="headline">`);
      const r1 = fails(await checkHtml(onData));
      expect(r1.some((f) => f.rule === "B2-icon" && f.n === 3 && f.what.includes("line-threshold"))).toBe(true);
      // four on the cover
      const four = html.replace('<div class="lr">', `${icon}${icon}${icon}<div class="lr">`);
      const r2 = fails(await checkHtml(four));
      expect(r2.some((f) => f.rule === "B2-icon" && f.n === 1 && f.what.includes("4개"))).toBe(true);
      expect(r2.some((f) => f.rule === "B2-icon" && f.what.includes("글자와 겹쳐요"))).toBe(true);
      // the cover's icon pushed down onto the stage row (its rule, not a text): far enough with the deck's font or without
      // it (a headline of one line or two)
      const low = html.replace('<div class="lr"><p class="lead">', '<div class="lr" style="margin-top:200px"><p class="lead">');
      expect(fails(await checkHtml(low)).some((f) => f.rule === "B2-icon" && f.n === 1 && f.what.includes("단계 줄"))).toBe(true);
      // an icon whose picture does not load
      const broken = html.replace(/src="data:image\/png;base64,[^"]+"( width="240")/, 'src="data:image/png;base64,AAAA"$1');
      expect(fails(await checkHtml(broken)).some((f) => f.rule === "B2-icon" && f.n === 6 && f.what.includes("읽지 못했어요"))).toBe(true);
      // an image that is neither a capture nor an icon
      const other = html.replace('data-viz="icon" data-icon="newspaper"', 'data-viz="picture"');
      expect(fails(await checkHtml(other)).some((f) => f.rule === "FA4-3")).toBe(true);
    },
    90_000,
  );
  test(
    "B2-takeaway: a body that runs into the band fails, by its text or its picture",
    async () => {
      const { spec, data } = deck4a({ takeaway: true });
      const html = withFont(spec, data);
      // the stat cards' page with its body grown past the band
      const grown = html.replace('<div class="body" style="height:336px"><div class="stc">', '<div class="body" style="height:336px"><div class="stc" style="height:420px">');
      const r = fails(await checkHtml(grown));
      expect(r.some((f) => f.rule === "B2-takeaway" && f.n === 2 && f.what.includes("글자"))).toBe(true);
      // a chart grown past it: its picture, though no text of it reaches the band
      const lt = html.indexOf('data-kind="line-threshold"');
      const tall = html.slice(0, lt) + html.slice(lt).replace('<div class="lt-l">', '<div class="lt-l" style="padding-top:150px">');
      const r2 = fails(await checkHtml(tall));
      expect(r2.some((f) => f.rule === "B2-takeaway" && f.n === 3 && f.what.includes("그림"))).toBe(true);
    },
    90_000,
  );
  test(
    "B2-takeaway: text that reaches the band by 4 px fails too (lead 0014 C4)",
    async () => {
      const { spec, data } = deck4a({ takeaway: true });
      const html = withFont(spec, data).replace('<div class="body" style="height:336px"><div class="stc">', '<div class="body" style="height:336px"><p id="near" style="position:absolute;left:0;top:0;margin:0;font-size:17px">띠에 거의 닿는 글</p><div class="stc">');
      const r = await withChrome(CHROME, async (page) => {
        const f = `${page.dir}/p.html`;
        await Bun.write(f, html);
        await page.viewport(1280, 720);
        await page.goto(`file://${f}`);
        await page.evaluate("document.fonts.ready.then(() => true)");
        // the line moved so its text reaches 4 px into the band, as the check reads a text (its em around the line's middle)
        await page.evaluate(`(() => { const p = document.getElementById("near"); const tk = p.closest(".page").querySelector(".tk").getBoundingClientRect().top; const g = document.createRange(); g.selectNodeContents(p); const b = g.getBoundingClientRect(); p.style.top = (tk + 4 - ((b.top + b.bottom) / 2 + parseFloat(getComputedStyle(p).fontSize) / 2)) + "px"; return 1; })()`);
        return page.evaluate<DomReport>(pageCheckExpression({ disclaimer: DISCLAIMER, playbook: null, licence: FONT_LICENCE, palette: Object.values(FA3), fontFamily: DECK_FACE }));
      });
      expect(fails(r).some((f) => f.rule === "B2-takeaway" && f.n === 2 && f.what.includes("띠에 거의"))).toBe(true);
    },
    90_000,
  );
});
