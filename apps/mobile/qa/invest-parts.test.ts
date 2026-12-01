// 투자's shared parts (DD 1935 §0-3, §0-4, §1, §0-7) and the top bar's status capsule (DD 1935 §3-1, DD 2008 §1).
// The marks, words, figures and closing sentence come from @pickle/quant, the one source the server and the deck share.
//   bun test ./qa/invest-parts.test.ts
import { describe, expect, test } from "bun:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DISCLAIMER, SIGNAL_SHAPES, estimate, pct, usd, type Signal } from "@pickle/quant";
import { TopBar } from "../src/app/TopBar";
import { topBarStore } from "../src/app/topBarStore";
import { InvestNum, IvDisclaimer, IvFoot, IvHero, IvRow, IvRows, ModeWord, SignalLabel, SignalMark } from "../src/ui/Invest";

const html = (el: ReactElement) => renderToStaticMarkup(el);
const text = (markup: string) => markup.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/[ ⁠]/g, (c) => (c === " " ? " " : ""));
const SIGNALS: Signal[] = ["risk", "caution", "normal", "unknown"];

describe("signal marks", () => {
  test("each mark draws quant's shape, hidden from assistive tech, in the signal's colour slot", () => {
    for (const s of SIGNALS) {
      const m = html(createElement(SignalMark, { signal: s }));
      expect(m).toContain(SIGNAL_SHAPES[s]);
      expect(m).toContain('viewBox="0 0 16 16"');
      expect(m).toContain('aria-hidden="true"');
      expect(m).toContain(`data-signal="${s}"`);
    }
  });
  test("a label is the mark and its word: 위험, 경계, 정상, 확인 불가 (colour is never the only cue)", () => {
    expect(SIGNALS.map((s) => text(html(createElement(SignalLabel, { signal: s }))))).toEqual(["위험", "경계", "정상", "확인 불가"]);
    expect(html(createElement(SignalLabel, { signal: "caution" }))).toMatch(/^<span class="ivsig " data-signal="caution"><svg/);
  });
});

describe("figures", () => {
  test("a missing figure is 확인 불가 with its mark, never 0 or a dash", () => {
    for (const v of [null, undefined, ""]) {
      const m = html(createElement(InvestNum, { value: v }));
      expect(text(m)).toBe("확인 불가");
      expect(m).toContain(SIGNAL_SHAPES.unknown);
    }
  });
  test("a formatted figure is shown as given, tabular", () => {
    const m = html(createElement(InvestNum, { value: pct(-1.04) }));
    expect(text(m)).toBe("−1.04%");
    expect(m).toContain('class="tnum ');
  });
  test("rows: word left, value right (a string, a missing value, or a node)", () => {
    const m = html(
      createElement(IvRows, null, [
        createElement(IvRow, { key: "a", label: "오늘", value: "+2.31%" }),
        createElement(IvRow, { key: "b", label: "공매도 잔고", value: null }),
        createElement(IvRow, { key: "c", label: "시장 단계", value: createElement(SignalLabel, { signal: "risk" }) }),
      ]),
    );
    expect(m.startsWith('<div class="ivrows">')).toBe(true);
    const rows = [...m.matchAll(/<span class="ivrow-label">(.*?)<\/span><span class="ivrow-value">(.*?)<\/span><\/div>/g)].map((r) => [r[1], text(r[2]!)]);
    expect(rows).toEqual([
      ["오늘", "+2.31%"],
      ["공매도 잔고", "확인 불가"],
      ["시장 단계", "위험"],
    ]);
  });
  test("foot, hero, mode word", () => {
    expect(text(html(createElement(IvFoot, { children: "관측 11월 27일 00:45(미 동부 10:45) · 토스증권 · A" })))).toBe("관측 11월 27일 00:45(미 동부 10:45) · 토스증권 · A");
    expect(text(html(createElement(IvHero, { value: "$32.57" })))).toBe("$32.57");
    expect(text(html(createElement(IvHero, { value: null })))).toBe("확인 불가");
    expect(html(createElement(ModeWord, { mode: "real" }))).toBe('<span class="ivmode" data-mode="real">실제</span>');
    expect(html(createElement(ModeWord, { mode: "mock" }))).toBe('<span class="ivmode" data-mode="mock">모의</span>');
  });
  test("an estimate: the figure as given, its trailing (추정) in its own --label-2 span (DD 2224)", () => {
    const v = estimate(usd(1204));
    for (const el of [createElement(InvestNum, { value: v }), createElement(IvHero, { value: v })]) {
      const m = html(el);
      expect(text(m)).toBe("약 $1,204.00(추정)");
      expect(m).toContain('<span class="ivest">(추정)</span>');
      expect(m.split("(추정)").length).toBe(2);
    }
    for (const v2 of ["(추정)", "약 (추정) $3", "$32.57"]) expect(html(createElement(InvestNum, { value: v2 }))).not.toContain("ivest");
  });
  test("a foot's bracketed part and the \" ·\" after it are one box; a foot without one has none (DD 2224)", () => {
    const m = html(createElement(IvFoot, { children: "관측 11월 27일 00:45(미 동부 10:45) · 토스증권 · A" }));
    expect(m).toContain('<span class="ivfoot-tie">(미 동부 10:45) ·</span>');
    expect(m.match(/ivfoot-tie/g)?.length).toBe(1);
    expect(text(html(createElement(IvFoot, { children: "관측 11월 27일 00:45(미 동부 10:45)" })))).toBe("관측 11월 27일 00:45(미 동부 10:45)");
    expect(html(createElement(IvFoot, { children: "관측 11월 27일 00:45(미 동부 10:45)" }))).toContain('<span class="ivfoot-tie">(미 동부 10:45)</span>');
    expect(html(createElement(IvFoot, { children: "관측 11월 27일 09:05 · KRX · A" }))).not.toContain("ivfoot-tie");
  });
  test("a foot's box holds the word before a short group, 12 characters to its \")\" as copy() reads one; every bracketed part has its box (DD 1556 1, screens-chat 1600)", () => {
    const tie = (s: string) => [...html(createElement(IvFoot, { children: s })).matchAll(/<span class="ivfoot-tie">(.*?)<\/span>/g)].map((m) => m[1]);
    // "Yahoo / (지연 시세)" in the deck card's foot at 320 (the checker's "paren"): the word in the box
    expect(tie("기준 11월 27일 08:00 · FRED · Yahoo(지연 시세)")).toEqual(["Yahoo(지연 시세)"]);
    expect(tie("기준 11월 27일 08:00 · FRED · Yahoo(지연 시세) 외 2곳")).toEqual(["Yahoo(지연 시세)"]);
    expect(tie("11월 30일 종가 · Yahoo(지연 시세) · B+")).toEqual(["Yahoo(지연 시세) ·"]);
    expect(tie("한국거래소(KRX) 정보데이터 · A")).toEqual(["한국거래소(KRX)"]);
    // longer than 12 to its ")": the box from its "(" (DD 2224); a word starts after a "·" as copy()'s group does
    expect(tie("관측 11월 27일 00:45(미 동부 10:45) · 토스증권 · A")).toEqual(["(미 동부 10:45) ·"]);
    expect(tie("11월 30일 종가·Yahoo(지연 시세)")).toEqual(["Yahoo(지연 시세)"]);
    expect(tie("값은 Yahoo1(지연 시세)")).toEqual(["(지연 시세)"]);
    // the second part too ("Yahoo|(지연 시세)" was glued() text, broken before its "(")
    const two = "관측 11월 27일 00:45(미 동부 10:45) · Yahoo(지연 시세) · B+";
    expect(tie(two)).toEqual(["(미 동부 10:45) ·", "Yahoo(지연 시세) ·"]);
    // a part right after another: its own box, from its "("
    expect(tie("기준 Ya(지연)(B+) · A")).toEqual(["Ya(지연)", "(B+) ·"]);
    for (const s of [two, "기준 Ya(지연)(B+) · A", "기준 11월 27일 08:00 · FRED · Yahoo(지연 시세) 외 2곳", "관측 11월 27일 09:05 · KRX · A"])
      expect(text(html(createElement(IvFoot, { children: s })))).toBe(s);
    // the text after a box is glued() with what came before it: a word it starts inside counts whole ("한국거래소(KRX)
    // 정보데이터" and " ·" are past a glued run's 16, so the " ·" stays plain), between boxes as after the last
    for (const s of ["한국거래소(KRX)정보데이터 · A", "한국거래소(KRX)정보데이터 · Yahoo(지연 시세)"])
      expect(html(createElement(IvFoot, { children: s }))).not.toContain('<span class="t-glue"> ·</span>');
  });
  test("signal colours ride on the mark and the label only: no bare [data-signal] selector (DD 2224)", () => {
    const css = readFileSync(join(import.meta.dir, "../src/ui/Invest.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const sels = css.split("{").slice(0, -1).flatMap((b) => b.slice(b.lastIndexOf("}") + 1).split(",")).map((x) => x.trim());
    const signal = sels.filter((x) => x.includes("[data-signal"));
    expect(signal.length).toBe(8);
    for (const x of signal) expect(x).toMatch(/^\.(ivsig|sigmark)\[data-signal="(risk|caution|normal|unknown)"\]$/);
  });
  test("the closing sentence is quant's, word for word", () => {
    expect(html(createElement(IvDisclaimer))).toBe(`<p class="ivdisclaimer">${DISCLAIMER}</p>`);
  });
});

describe("the top bar's trailing capsule", () => {
  const bar = () => html(createElement(TopBar));
  const slot = (m: string) => m.slice(m.indexOf('class="tb-right-slot"'));
  test("with onPress: a button named by its label; tone rides on the same element", () => {
    topBarStore.patch({ right: { label: "초대", onPress: () => {} } });
    let s = slot(bar());
    expect(s).toMatch(/^class="tb-right-slot"><button[^>]*class="[^"]*tb-capsule/);
    expect(s).toContain('aria-label="초대"');
    topBarStore.patch({ right: { label: "실제 주문", tone: "danger", onPress: () => {} } });
    s = slot(bar());
    expect(s).toMatch(/<button[^>]*data-tone="danger"/);
  });
  test("without onPress: a status — no button, no role, no tabindex; read as its ariaLabel, the words hidden", () => {
    topBarStore.patch({ right: { label: "모의 주문", ariaLabel: "지금은 모의 주문이에요" } });
    const s = slot(bar());
    expect(s).not.toContain("<button");
    expect(s).not.toMatch(/role=|tabindex=/);
    expect(s).toMatch(/^class="tb-right-slot"><div[^>]*class="[^"]*tb-capsule tb-status/);
    expect(s).toContain('<span class="sr-only">지금은 모의 주문이에요</span>');
    expect(s).toContain('<span class="tb-status-face" aria-hidden="true">');
    expect(s).not.toContain("data-tone");
  });
  test("the hidden copy that sizes the capsule is aria-hidden and carries the same words", () => {
    topBarStore.patch({ right: { label: "실제 주문", tone: "danger", ariaLabel: "지금은 실제 주문이에요" } });
    const s = slot(bar());
    expect(s).toContain('<span class="tb-capsule tb-sizer" aria-hidden="true"><span class="tb-capsule-label">실제 주문</span></span>');
    topBarStore.patch({ right: null });
  });
});
