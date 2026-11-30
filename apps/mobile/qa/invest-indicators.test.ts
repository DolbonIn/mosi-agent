// ui/InvestIndicators (DD 0059 §1-4, DD 0058, DD 0426 §1): the indicator and condition rows, shared by `11지표와 단계
// 조건` (GET /api/invest/stages) and the report screen (a report's core11 / worse / recovery sections, DD 0059 §2-5 3·4).
// Both uses go through the same component here. Every word is the server's: the condition sentences come from the
// server's own module. Layout (the value under the name, the state beside a long condition) is measured in a browser (the
// invest8 probe); here: what is drawn, in which order, and what is read.
//   bun test ./qa/invest-indicators.test.ts
import { describe, expect, test } from "bun:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SIGNAL_WORD } from "@pickle/quant";
import type { InvestReportSection, InvestStagesDetail } from "@pickle/protocol";
import { condGroupOf, condStateOf, IvCondRow, IvCoreRow, signalOf, type IvCondRowData, type IvCoreRowData } from "../src/ui/InvestIndicators";
import { CONDITION_TEXT } from "../../server/src/invest/stages.ts";
import { CORE_SAMPLES, COND_SAMPLES } from "../src/dev/indicatorStates";

const html = (el: ReactElement) => renderToStaticMarkup(el);
// a nbsp from the app's ties reads as a space, a word joiner as nothing
const NBSP = String.fromCharCode(0xa0);
const WJ = String.fromCharCode(0x2060);
const text = (markup: string) => markup.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").split(NBSP).join(" ").split(WJ).join("");
/** the text of each element with that class, in order, nested elements and all (its own closing tag by depth) */
function texts(markup: string, cls: string): string[] {
  const out: string[] = [];
  for (const m of markup.matchAll(new RegExp(`<(p|span|div) class="${cls}[" ][^>]*>`, "g"))) {
    const tags = new RegExp(`<(/?)${m[1]}[\\s>]`, "g");
    tags.lastIndex = m.index! + m[0].length;
    let depth = 1;
    let end = markup.length;
    for (let t = tags.exec(markup); t; t = tags.exec(markup)) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) {
        end = t.index;
        break;
      }
    }
    out.push(text(markup.slice(m.index! + m[0].length, end)));
  }
  return out;
}
const count = (markup: string, needle: string) => markup.split(needle).length - 1;

const core = (no: number, signal: string, value: string | null, basis: string, reason: string, name = `지표 ${no}`): IvCoreRowData => ({ no, name, signal: signal as IvCoreRowData["signal"], value, basis, reason });
const cond = (id: string, state: string, detail: string): IvCondRowData => ({ id, text: CONDITION_TEXT[id]!, state: state as IvCondRowData["state"], stateText: { met: "충족", unmet: "미충족", unknown: "확인 불가" }[state] ?? state, detail });

const HY = core(3, "caution", "3.60%p", "11월 26일 · FRED · A", "3.60% − 6개월 최저 3.20% = +0.40%p (+0.3~0.5%p)", "하이일드 스프레드");
const BREADTH = core(7, "unknown", null, "받을 곳이 아직 없어요", "", "S&P500 시장 폭");
const A2 = cond("A2", "met", "26.10 · 11월 26일 · CBOE · A");
const A3 = cond("A3", "unmet", "6,120.00 · 200일선 5,850.00 · 11월 26일 · Yahoo(지연 시세) · B+");
const D1 = cond("D1", "met", "4.10%p · 6개월 최저보다 +0.90%p · 11월 26일 · FRED · A");
const D2 = cond("D2", "unknown", "오늘 받지 못했어요");
const R1 = cond("R1", "met", "21.30 · 11월 26일 · CBOE · A");

describe("an indicator's row (DD 0058 §1)", () => {
  test("the name and the value; the mark and the word as one box, ' · ' and the reason; the basis last", () => {
    const m = html(createElement(IvCoreRow, { row: HY }));
    expect(texts(m, "ivi-name t-copy")).toStrictEqual(["하이일드 스프레드"]);
    expect(texts(m, "tnum ivi-value")).toStrictEqual(["3.60%p"]);
    expect(texts(m, "ivi-judged")).toStrictEqual(["경계 ·"]);
    expect(texts(m, "ivi-reason t-copy")).toStrictEqual(["경계 · 3.60% − 6개월 최저 3.20% = +0.40%p (+0.3~0.5%p)"]);
    expect(texts(m, "ivi-basis t-copy")).toStrictEqual(["11월 26일 · FRED · A"]);
    // ui/Invest's SignalLabel inside the box: the mark and the word in the signal's colour; one mark in the row
    expect(m).toContain('<span class="ivi-judged"><span class="ivsig " data-signal="caution"><svg class="sigmark "');
    expect(count(m, 'class="sigmark ')).toBe(1);
    // judgment, then basis (DD 0058 §1: 판정 → 근거)
    const t = text(m);
    expect(t.indexOf("3.60%p")).toBeLessThan(t.indexOf("경계"));
    expect(t.indexOf("경계")).toBeLessThan(t.indexOf("11월 26일"));
  });
  test("every signal's word is ui/Invest's, with its mark", () => {
    for (const s of ["risk", "caution", "normal", "unknown"] as const) {
      const m = html(createElement(IvCoreRow, { row: core(1, s, "4.50%", "b", "r") }));
      expect(texts(m, "ivsig ")).toStrictEqual([SIGNAL_WORD[s]]);
      expect(m).toContain(`<span class="ivsig " data-signal="${s}"><svg class="sigmark " viewBox="0 0 16 16" aria-hidden="true" data-signal="${s}"`);
    }
  });
  test("no value: the value's place is empty and 확인 불가 is said once, by the word", () => {
    const m = html(createElement(IvCoreRow, { row: { ...BREADTH, reason: "6개월 이력 부족" } }));
    expect(m).not.toContain("ivi-value");
    expect(count(text(m), "확인 불가")).toBe(1);
    expect(texts(m, "ivi-reason t-copy")).toStrictEqual(["확인 불가 · 6개월 이력 부족"]);
    expect(m).toContain("stroke-dasharray");
  });
  test("no reason (DD 0058, DD 0059-b): the mark and the word stay, no ' · '; the basis says why", () => {
    const m = html(createElement(IvCoreRow, { row: BREADTH }));
    expect(texts(m, "ivi-reason t-copy")).toStrictEqual(["확인 불가"]);
    expect(m).not.toContain("ivi-judged");
    expect(count(m, 'class="sigmark ')).toBe(1);
    expect(texts(m, "ivi-basis t-copy")).toStrictEqual(["받을 곳이 아직 없어요"]);
  });
  test("a value with 확인 불가 (9; 6 and 11 per company: DD 1857-b 3) keeps its value", () => {
    const m = html(createElement(IvCoreRow, { row: core(9, "unknown", "20일 −1.2조원", "토스증권을 연결하면 받아요", "") }));
    expect(texts(m, "tnum ivi-value")).toStrictEqual(["20일 −1.2조원"]);
    expect(texts(m, "ivsig ")).toStrictEqual(["확인 불가"]);
  });
  test("a value of several companies: ui/Invest's figure boxes, the line breaks only after a ' · '", () => {
    const m = html(createElement(IvCoreRow, { row: core(11, "risk", "MSFT +12.3% · GOOGL +8.1% · META +30.2% · AMZN +15.0%", "b", "r") }));
    expect(texts(m, "ivitem")).toStrictEqual(["MSFT +12.3% ·", "GOOGL +8.1% ·", "META +30.2% ·", "AMZN +15.0%"]);
    expect(texts(m, "tnum ivi-value")).toStrictEqual(["MSFT +12.3% · GOOGL +8.1% · META +30.2% · AMZN +15.0%"]);
  });
  test("an empty basis or value draws no empty line or box", () => {
    const m = html(createElement(IvCoreRow, { row: core(1, "normal", "", "", "4.50% ≤ 5%") }));
    expect(m).not.toContain("ivi-basis");
    expect(m).not.toContain("ivi-value");
  });
  test("a signal this app does not know is drawn as 확인 불가, never as a judgment", () => {
    expect(signalOf("later")).toBe("unknown");
    expect(signalOf("risk")).toBe("risk");
    expect(texts(html(createElement(IvCoreRow, { row: core(1, "later", "4.50%", "b", "r") })), "ivsig ")).toStrictEqual(["확인 불가"]);
  });
  test("the name and the reason go through copy(): a number is one piece (WebKit's keep-all splits 4.00% and +0.40%p)", () => {
    const m = html(createElement(IvCoreRow, { row: HY }));
    expect(m).toContain('<span class="t-tie">3.20%</span> <span class="t-tie">=\u00a0+0.40%p</span>'); // "=" rides on its number (DD 0612 4)
    const n = html(createElement(IvCoreRow, { row: core(2, "normal", "−0.18%p", "b", "3.82% − 4.00% = −0.18%p ≤ 0", "상단 3.82%") }));
    expect(n).toContain('<span class="t-tie">4.00%</span>');
    expect(texts(n, "ivi-name t-copy")).toStrictEqual(["상단 3.82%"]);
    expect(n).toContain('<span class="ivi-name t-copy">상단 <span class="t-tie">3.82%</span></span>');
  });
});

describe("a condition's row", () => {
  const row = (r: IvCondRowData) => html(createElement(IvCondRow, { row: r }));
  test("met: one filled circle, the server's word; its group by the id (A 악화, D 심각, R 회복)", () => {
    const m = row(A2);
    expect(texts(m, "ivi-cond-words t-copy")).toStrictEqual([CONDITION_TEXT.A2]);
    // the words in a cell: under 160 px they wrap plainly (pretty only adds lines there: ui/Text.css .t-cell)
    expect(m).toContain('<span class="ivi-cond-text t-cell"><span class="ivi-cond-words t-copy">');
    expect(m).toContain('<span class="ivi-state" data-state="met" data-group="worse"><svg class="sigmark " viewBox="0 0 16 16" aria-hidden="true" data-signal="risk"');
    expect(count(m, 'class="sigmark ')).toBe(1);
    expect(texts(m, "ivi-state")).toStrictEqual(["충족"]);
    expect(texts(m, "ivi-detail t-copy")).toStrictEqual(["26.10 · 11월 26일 · CBOE · A"]);
    expect(row(D1)).toContain('data-group="severe"');
    expect(row(R1)).toContain('data-group="recover"');
    expect([condGroupOf("A8"), condGroupOf("D5"), condGroupOf("R6"), condGroupOf("X1"), condGroupOf("")]).toStrictEqual(["worse", "severe", "recover", null, null]);
  });
  test("an id of no group: no group (the mark in --label)", () => {
    expect(row({ ...A2, id: "X1" })).not.toContain("data-group");
  });
  test("unmet: no mark, the word only", () => {
    const m = row(A3);
    expect(count(m, "<svg")).toBe(0);
    expect(texts(m, "ivi-state")).toStrictEqual(["미충족"]);
  });
  test("unknown: the dotted ring", () => {
    const m = row(D2);
    expect(m).toContain('<span class="ivi-state" data-state="unknown" data-group="severe"><svg class="sigmark " viewBox="0 0 16 16" aria-hidden="true" data-signal="unknown"');
    expect(texts(m, "ivi-state")).toStrictEqual(["확인 불가"]);
  });
  test("a state this app does not know is drawn as 확인 불가's ring; an empty detail draws no line", () => {
    expect(condStateOf("later")).toBe("unknown");
    expect(condStateOf("unmet")).toBe("unmet");
    const m = row({ ...A2, state: "later" as never, detail: "" });
    expect(m).toContain('data-state="unknown"');
    expect(m).toContain('data-signal="unknown"');
    expect(m).not.toContain("ivi-detail");
  });
});

describe("both uses draw the same rows: `11지표와 단계 조건` and a report", () => {
  // the screen's groups (one group a section) and a report's sections (악화·위험: A and D together, met rows only)
  const groups: InvestStagesDetail["groups"] = [
    { key: "worse", title: "악화 신호 A1–A8", rows: [A2, A3], next: "" },
    { key: "severe", title: "심각 신호 D1–D5", rows: [D1, D2], next: "" },
    { key: "recover", title: "회복 신호 R1–R6", rows: [R1], next: "" },
  ];
  const sections: InvestReportSection[] = [
    { key: "core11", title: "핵심 11지표", tally: "위험 0 · 경계 1 · 정상 0 · 확인 불가 1", rows: [HY, BREADTH] },
    { key: "worse", title: "악화·위험 신호", gauges: [], rows: [A2, D1], next: [] },
    { key: "recovery", title: "회복 신호", gauges: [], rows: [R1], next: [] },
  ];
  const screenRows = (id: string) => {
    const g = groups.find((x) => x.rows.some((r) => r.id === id))!;
    return html(createElement(IvCondRow, { row: g.rows.find((r) => r.id === id)! }));
  };
  test("a core11 row is the same markup in both", () => {
    const report = sections.find((s) => s.key === "core11") as Extract<InvestReportSection, { key: "core11" }>;
    for (const r of report.rows) expect(html(createElement(IvCoreRow, { row: r }))).toBe(html(createElement(IvCoreRow, { row: [HY, BREADTH].find((x) => x.no === r.no)! })));
  });
  test("a condition in a report's 악화·위험 section is the same markup as in its group on the screen", () => {
    const report = sections.filter((s): s is Extract<InvestReportSection, { key: "worse" | "recovery" }> => s.key === "worse" || s.key === "recovery");
    const drawn = report.flatMap((s) => s.rows.map((r) => [r.id, html(createElement(IvCondRow, { row: r }))] as const));
    expect(drawn.map(([id]) => id)).toStrictEqual(["A2", "D1", "R1"]);
    for (const [id, m] of drawn) expect(m).toBe(screenRows(id));
    // D1 in the 악화·위험 section keeps 심각's colour
    expect(drawn[1]![1]).toContain('data-group="severe"');
  });
});

describe("the gallery's rows (dev/indicatorStates)", () => {
  test("every signal, a row with no value and no reason, a value kept with 확인 불가, four companies", () => {
    expect(new Set(CORE_SAMPLES.map((r) => r.signal))).toStrictEqual(new Set(["risk", "caution", "normal", "unknown"]));
    expect(CORE_SAMPLES.some((r) => r.value === null && r.reason === "")).toBe(true);
    expect(CORE_SAMPLES.some((r) => r.signal === "unknown" && !!r.value)).toBe(true);
    expect(CORE_SAMPLES.some((r) => (r.value ?? "").split(" · ").length === 4)).toBe(true);
  });
  test("every state, A and D met in one list, each condition in the server's words", () => {
    const rows = COND_SAMPLES.flatMap((g) => g.rows);
    expect(new Set(rows.map((r) => r.state))).toStrictEqual(new Set(["met", "unmet", "unknown"]));
    expect(COND_SAMPLES.some((g) => g.rows.some((r) => r.id.startsWith("A") && r.state === "met") && g.rows.some((r) => r.id.startsWith("D") && r.state === "met"))).toBe(true);
    for (const r of rows) expect(r.text).toBe(CONDITION_TEXT[r.id]!);
  });
});
