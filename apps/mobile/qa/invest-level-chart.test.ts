/**
 * The level chart card (DD 1935 §2-5, DD 1022, DD 1119; lead 1020b): which rows show before 레벨 근거 N개 더, the part's
 * input from the card, and the card as CardView draws it before the part has measured (a static render: no width, no
 * days). The fixtures are synthetic protocol cards (agent-runtime 1947, snap-lc; qa/level-chart-fixtures.ts).
 */
import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Card, InvestLevelChartCard, InvestLevelRow } from "@pickle/protocol";
import { DISCLAIMER, UNKNOWN_TEXT, type ChartIssue } from "@pickle/quant";
import { CardView } from "../src/screens/chat/cards/CardView";
import { chartInputOf, priceHidden, splitRows } from "../src/screens/chat/cards/levelRows";
import { LEVEL_CHARTS } from "./level-chart-fixtures";

const view = (card: Card, interactive = true) => renderToStaticMarkup(createElement(CardView, { card, messageId: "m1", threadId: "t1", tools: [], onSend: () => {}, interactive }));
const text = (s: string) => s.replace(/<[^>]+>/g, "").replace(/ /g, " ");
const count = (s: string, part: string) => s.split(part).length - 1;
const labels = (rows: { label: string }[]) => rows.map((r) => r.label);
const issue = (code: ChartIssue["code"], kind: ChartIssue["kind"], price: number): ChartIssue => ({ code, kind, price });

describe("the rows before 레벨 근거 N개 더 (DD 1935 §2-5 4, DD 1022 4, DD 1119 2–3)", () => {
  const soxl = LEVEL_CHARTS.soxl!;

  test("the fixture is the server's order, one row per chart level, each row naming its level (agent-runtime 1947)", () => {
    expect(labels(soxl.levels)).toEqual(["손절", "1차 익절", "2차 익절", "알림", "매수 검토 구간", "저항"]);
    expect(soxl.levels.map((r) => [r.kind, r.price, r.hi])).toEqual(soxl.chart.levels.map((l) => [l.kind, l.price, l.hi]));
  });

  test("손절, 1차 익절 and 매수 검토 first, the rest behind, each in the server's order", () => {
    const { shown, more } = splitRows(soxl.levels, []);
    expect(labels(shown)).toEqual(["손절", "1차 익절", "매수 검토 구간"]);
    expect(labels(more)).toEqual(["2차 익절", "알림", "저항"]);
    const reordered = [soxl.levels[5]!, soxl.levels[0]!, soxl.levels[2]!, soxl.levels[4]!, soxl.levels[3]!];
    expect(labels(splitRows(reordered, []).shown)).toEqual(["손절", "매수 검토 구간"]);
  });

  test("a row whose price the chart does not show is among the first, whatever the reason", () => {
    for (const code of ["label_price_dropped", "level_offscale", "label_dropped", "level_invalid"] as const) {
      const { shown, more } = splitRows(soxl.levels, [issue(code, "target2", 40)]);
      expect([code, labels(shown)]).toEqual([code, ["손절", "1차 익절", "2차 익절", "매수 검토 구간"]]);
      expect(labels(more)).toEqual(["알림", "저항"]);
    }
  });

  test("the current price's dropped label is no row's; a first row with its price dropped is shown once", () => {
    expect(labels(splitRows(soxl.levels, [issue("label_dropped", "current", 32.1)]).shown)).toEqual(["손절", "1차 익절", "매수 검토 구간"]);
    expect(labels(splitRows(soxl.levels, [issue("label_price_dropped", "stop", 25.8)]).shown)).toEqual(["손절", "1차 익절", "매수 검토 구간"]);
  });

  test("a buy zone's issue names its low end, the row's price: it matches; another price of the kind does not", () => {
    const zone = soxl.levels.find((r) => r.kind === "buyZone")!;
    expect(priceHidden(zone, [issue("label_dropped", "buyZone", 30)])).toBe(true);
    expect(priceHidden(zone, [issue("label_dropped", "buyZone", 31.5)])).toBe(false);
  });

  test("every row shown once the chart hides every price; none behind, so no 더", () => {
    const all = soxl.levels.map((r) => issue("label_price_dropped", r.kind, r.price));
    expect(splitRows(soxl.levels, all)).toEqual({ shown: [...soxl.levels], more: [] });
  });

  test("two levels of one kind: with prices, only the one the chart hid comes up", () => {
    const rows: InvestLevelRow[] = [
      { label: "손절", value: "$25.80", basis: "", kind: "stop", price: 25.8 },
      { label: "알림", value: "$33.00", basis: "", kind: "alert", price: 33 },
      { label: "알림", value: "$35.00", basis: "", kind: "alert", price: 35 },
      { label: "알림", value: "$37.00", basis: "", kind: "alert", price: 37 },
    ];
    const hid = [issue("label_dropped", "alert", 35)];
    expect(rows.map((r) => priceHidden(r, hid))).toEqual([false, false, true, false]);
    expect(splitRows(rows, hid).shown.map((r) => r.value)).toEqual(["$25.80", "$35.00"]);
    expect(splitRows(rows, hid).more.map((r) => r.value)).toEqual(["$33.00", "$37.00"]);
  });

  test("a row of a kind this app does not know (a newer server) goes behind 더, even with an issue at its price", () => {
    const odd = (kind: string, price: number, label: string): InvestLevelRow => ({ kind: kind as InvestLevelRow["kind"], price, label, value: "", basis: "" });
    const rows = [soxl.levels[0]!, soxl.levels[1]!, soxl.levels[4]!, odd("volume", 1.8, "거래량 급증"), odd("gap", 33.1, "갭")];
    expect(labels(splitRows(rows, [issue("label_dropped", "alert", 33.1)]).more)).toEqual(["거래량 급증", "갭"]);
  });

  test("one row behind would be a button for one row (DD 1119 3): every row shown, none behind", () => {
    const four = LEVEL_CHARTS.four!;
    expect(splitRows(four.levels, [])).toEqual({ shown: [...four.levels], more: [] });
    const { shown, more } = splitRows(soxl.levels, [issue("label_price_dropped", "target2", 40), issue("level_offscale", "alert", 33)]);
    expect([labels(shown), more]).toEqual([["손절", "1차 익절", "2차 익절", "알림", "매수 검토 구간", "저항"], []]);
  });

  test("rows brought up stay in their place in the server's order (DD 1119 2)", () => {
    const { shown } = splitRows(soxl.levels, [issue("level_offscale", "alert", 33)]);
    expect(labels(shown)).toEqual(["손절", "1차 익절", "알림", "매수 검토 구간"]);
    const moved = [soxl.levels[3]!, soxl.levels[0]!, soxl.levels[5]!, soxl.levels[1]!, soxl.levels[2]!, soxl.levels[4]!];
    expect(labels(splitRows(moved, [issue("level_offscale", "alert", 33)]).shown)).toEqual(["알림", "손절", "1차 익절", "매수 검토 구간"]);
  });
});

describe("the part's input from the card", () => {
  test("bars as sent, levels in levelChart's shape (a band's top kept), the server's sentence, dollars for US", () => {
    const card = LEVEL_CHARTS.soxl!;
    const input = chartInputOf(card);
    expect(input.symbol).toBe("SOXL");
    expect(input.bars).toBe(card.chart.bars);
    expect(input.summary).toBe(card.aria);
    expect(input.currency).toBe("USD");
    expect(input.levels).toEqual([
      { kind: "stop", price: 25.8 },
      { kind: "target1", price: 36.5 },
      { kind: "target2", price: 40 },
      { kind: "alert", price: 33 },
      { kind: "buyZone", price: 30, hi: 31.5 },
      { kind: "resistance", price: 34.2 },
    ]);
  });

  test("the market says the currency (the symbol screen's way): KR in won, US in dollars", () => {
    expect(chartInputOf(LEVEL_CHARTS.won!).currency).toBe("KRW");
    expect(chartInputOf(LEVEL_CHARTS.big!).currency).toBe("USD");
  });

  test("a kind this app does not know is left out of the chart (forward compatible)", () => {
    const card = LEVEL_CHARTS.soxl!;
    const odd = { ...card, chart: { ...card.chart, levels: [...card.chart.levels, { kind: "gap", label: "갭", price: 33 }] } } as InvestLevelChartCard;
    expect(chartInputOf(odd).levels.map((l) => l.kind)).not.toContain("gap" as never);
    expect(chartInputOf(odd).levels).toHaveLength(6);
  });
});

describe("the card as drawn before the part has measured (static render)", () => {
  test("title, no days yet (the part says them once it has drawn), the chart as the press, three rows, 더, foot, the closing sentence once", () => {
    const soxl = LEVEL_CHARTS.soxl!;
    const html = view(soxl);
    expect(html).toContain('data-card="invest_level_chart"');
    expect(text(html)).toContain("SOXL 레벨 차트");
    expect(html).not.toContain("일봉");
    expect(count(html, 'class="ivlc-open"')).toBe(1);
    expect(html).toContain('aria-haspopup="dialog"');
    expect(count(html, 'class="ivlc-row"')).toBe(3);
    expect(text(html)).toContain(soxl.levels[0]!.basis);
    expect(text(html)).not.toContain(soxl.levels[5]!.basis);
    expect(text(html)).toContain("레벨 근거 3개 더");
    expect(html).toContain('aria-expanded="false"');
    expect(text(html)).toContain("Yahoo(지연 시세)");
    expect(count(text(html), DISCLAIMER)).toBe(1);
  });

  test("four rows: all four, no 더 (DD 1119 3); not interactive: the chart is no press", () => {
    const four = view(LEVEL_CHARTS.four!);
    expect(count(four, 'class="ivlc-row"')).toBe(4);
    expect(four).not.toContain("ivlc-more");
    expect(text(four)).not.toContain("레벨 근거");
    expect(view(LEVEL_CHARTS.soxl!, false)).not.toContain("ivlc-open");
  });

  test("a price the server could not write (money()'s 확인 불가, spaces around it or not) is drawn unknown, not as a figure", () => {
    const soxl = LEVEL_CHARTS.soxl!;
    const levels = soxl.levels.map((r, i) => (i === 0 ? { ...r, value: UNKNOWN_TEXT } : i === 1 ? { ...r, value: ` ${UNKNOWN_TEXT} ` } : r));
    const rows = view({ ...soxl, levels }).split('class="ivlc-row"').slice(1);
    expect(rows.map((r) => r.includes('data-signal="unknown"'))).toEqual([true, true, false]);
  });

  test("no closing sentence when the server did not mark this card", () => {
    const { disclaimer: _, ...bare } = LEVEL_CHARTS.soxl!;
    expect(count(text(view(bare as Card)), DISCLAIMER)).toBe(0);
  });
});
