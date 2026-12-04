/** The deck generator's JSON checks and F-A HTML (DD 1935 §5, DD 0059 §6, DD 0103-b F): the three samples, synthetic. */
import { describe, expect, test } from "bun:test";
import { DECK_BOARD, DECK_GRID11, DISCLAIMER, DISCLAIMER_PLAYBOOK, kst, textW } from "@pickle/quant";
import { inflateSync } from "node:zlib";
import { chars, deckCss, fill, figureText, FONT_LICENCE, kstStamp, lintModelText, LOCAL_FONT_SRC, methodBars, renderDeck, validateDeck, type DeckFail, type DeckSpec, type Slide } from "../src/deck";
import { ESCAPE_A_RULES, ESCAPE_D_RULES, RECOVERY_RULES, TRI_WORD, type Grid11Item, type Tri } from "@pickle/quant";
import { deckStages, noteIdsFor } from "../src/deck/stages";
import { nextLineHtml, renderSlide, ruleHtml, tieBounds, valuePieces, vizIssues } from "../src/deck/render";
import { GRID_BASIS } from "../src/deck/data";
import { JOSA, josa, narrowDots, particleAt, unknownText } from "../src/deck/text";
import type { TableSlide } from "../src/deck/types";
import { CAPTURE_SRC, DECK_RULES, deckShapeKeys, noteNames, ruleCounts } from "../src/deck/validate";
import { CONDITION_TEXT, conditionFigureText, escapeHead, gaugesOf, nextLines, recoveryHead, stageChanges, type Assessed, type InputKey, type Missing } from "../src/invest/stages";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assessedOf, deckFixture, FIXTURE_AS_OF, synthCapture } from "./deck-fixtures";

const rules = (f: DeckFail[]) => f.map((x) => x.rule);
/** a page's markup without narrowDots' wrappers, as the tests before DD 1704 5 read it (the wrappers have their own test) */
const undot = (h: string) =>
  h
    .replace(/<span class="dot">·<\/span>/g, "·")
    .replace(/<span class="nw">([^<]*)<\/span>/g, "$1")
    .replace(/<tspan class="dot" dx="-0.14em">·<\/tspan>/g, "·")
    .replace(/<tspan dx="-0.14em">([^<]*)<\/tspan>/g, "$1");
const pages = (html: string) => [...html.matchAll(/<section class="page" data-n="(\d+)" data-kind="([a-z0-9+-]+)">([\s\S]*?)<\/section>/g)].map((m) => ({ n: Number(m[1]), kind: m[2]!, html: undot(m[3]!) }));
const textOf = (h: string) => h.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const footLeft = (h: string) => textOf(h.match(/<span class="l" data-role="foot-left">([\s\S]*?)<\/span>/)![1]!);
/** a sample with one slide changed */
const withSlide = (n: number, change: (s: Slide) => Slide, kind: "a" | "b" | "c" = "a") => {
  const { spec, data } = deckFixture(kind);
  spec.slides[n - 1] = change(structuredClone(spec.slides[n - 1]!));
  return { spec, data };
};

describe("the three samples (DD 0059 §6-1)", () => {
  test("each passes every JSON check: 28 slides, 17 kinds, hero first, disclaimer last", () => {
    for (const k of ["a", "b", "c"] as const) {
      const { spec, data } = deckFixture(k);
      expect(validateDeck(spec, data)).toEqual([]);
      expect(spec.slides.length).toBe(28);
      expect(new Set(spec.slides.map((s) => s.kind)).size).toBe(17);
    }
  });
  test("(b) the missing capture is left out of its page, three remain; three indicators are 확인 불가", () => {
    const { spec, data } = deckFixture("b");
    const html = renderDeck(spec, data);
    expect(html.match(/data-viz="capture"/g)!.length).toBe(3);
    const p4 = pages(html)[3]!;
    expect(p4.html.match(/data-capture=/g)!.length).toBe(1);
    expect(data.core11!.items.filter((i) => i.signal === "unknown").length).toBe(3);
    expect(textOf(pages(html)[8]!.html)).toContain("확인 불가");
  });
  test("a capture is drawn only as a data: picture, so the kept page loads nothing from outside (lead 1651 1)", () => {
    expect(["data:image/png;base64,iVBORw0K", "data:image/jpeg;base64,/9j/4AAQ+x==", synthCapture("cap-post").src].map((x) => CAPTURE_SRC.test(x))).toEqual([true, true, true]);
    expect(["https://example.org/x.png", "file:///tmp/x.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,iVBOR\"onerror=x", "//cdn.example/x.png"].map((x) => CAPTURE_SRC.test(x))).toEqual([false, false, false, false, false]);
    for (const src of ["https://example.org/x.png", "data:image/svg+xml;base64,PHN2Zz4="]) {
      const { spec, data } = deckFixture("a");
      data.captures["cap-post"] = { ...data.captures["cap-post"]!, src };
      const f = validateDeck(spec, data).filter((x) => x.rule === "FA4-11");
      expect([src, f.map((x) => x.what)]).toEqual([src, ["캡처 cap-post는 data: 그림이 아니에요"]]);
    }
    expect(validateDeck(deckFixture("a").spec, deckFixture("a").data).filter((x) => x.rule === "FA4-11")).toEqual([]);
  });
  test("a capture's outlet and account are a captured page's own text: drawn escaped wherever they go, never as markup (lead 0308 F3)", () => {
    const { spec, data } = deckFixture("a");
    const outlet = `채널<b>굵게</b>&"'`;
    const account = `@계정</figure><i>"'&`;
    const ids = Object.keys(data.captures);
    for (const id of ids) data.captures[id] = { ...data.captures[id]!, outlet, account };
    const html = renderDeck(spec, data);
    // never the raw text: no element made from it, no figure closed by it
    for (const raw of [outlet, account, "<b>", "</b>", "<i>", "</figure><i>"]) expect([raw, html.includes(raw)]).toEqual([raw, false]);
    // the capture line, the sources slide and the footers all say it, as text
    const cms = [...html.matchAll(/<figure class="cap" data-capture="([^"]+)"[\s\S]*?<div class="cm">([\s\S]*?)<\/div><\/figure>/g)];
    expect(cms.length).toBe(4);
    for (const [, id, cm] of cms) expect([id, textOf(undot(cm!))]).toEqual([id, [outlet, account, kst(data.captures[id!]!.capturedAt), data.captures[id!]!.grade].join(" · ")]);
    const plain = textOf(undot(html));
    expect(plain.split(`${outlet} · ${account} · 캡처`).length - 1).toBe(ids.length);
    expect(textOf(undot([...html.matchAll(/<span class="l" data-role="foot-left">([\s\S]*?)<\/span>/g)].map((m) => m[1]).join("\n"))).includes(outlet)).toBe(true);
  });
  test("a capture's line under its caption keeps the time and the grade together, so a half-width cell never leaves the grade alone (DD 2236 3)", () => {
    const { spec, data } = deckFixture("a");
    const cms = [...renderDeck(spec, data).matchAll(/<figure class="cap" data-capture="([^"]+)"[\s\S]*?<div class="cm">([\s\S]*?)<\/div><\/figure>/g)];
    expect(cms.length).toBe(4);
    for (const [, id, cm] of cms) {
      const a = data.captures[id!]!;
      expect([id, textOf(undot(cm!))]).toEqual([id, [a.outlet, a.account, kst(a.capturedAt), a.grade].filter(Boolean).join(" · ")]);
      expect([id, cm!.endsWith(`<span class="nw">${kst(a.capturedAt)} <span class="dot">·</span> ${a.grade}</span>`)]).toEqual([id, true]);
    }
  });
  test("(c) the stage move is the signal board's one highlighted line", () => {
    const { spec, data } = deckFixture("c");
    const p3 = pages(renderDeck(spec, data))[2]!;
    expect(p3.html.match(/<mark class="hl">/g)!.length).toBe(1);
    expect(p3.html).toContain('<mark class="hl">탈출 2 → 3단계</mark>');
    expect(textOf(p3.html)).toContain("3단계 방어 준비");
  });
  test("the conditions card says each thing once: the server's next, a note about what is not on (DD 1509 5)", () => {
    for (const k of ["a", "b", "c"] as const) {
      const { spec, data } = deckFixture(k);
      const g = spec.slides.find((x) => x.kind === "gauges" && x.focus === "escape") as Extract<Slide, { kind: "gauges" }>;
      const rows = [...data.stages!.conditions.escape, ...data.stages!.conditions.severe];
      // the note names only conditions not met yet, and nothing the next already says; (c)'s next stage hangs on the
      // severe signals, which this slide does not draw, so it names none (team-lead 1456)
      const named = g.note!.match(/[AD]\d/g) ?? [];
      expect([k, named.length > 0]).toEqual([k, k !== "c"]);
      for (const id of named) expect(rows.find((r) => r.id === id)!.status).not.toBe("met");
      expect(data.stages!.next.escape).not.toContain("자료 없음");
      expect(g.note).not.toContain("자료 없음");
      // the kicker is not the headline's opening words
      expect(g.headline.startsWith(g.kicker!.split(" ")[0]!)).toBe(false);
    }
  });
});

describe("what the model may not write (FA4 #6, #9, #10; DD 1935 §0-6)", () => {
  test("a number of its own is refused; dates, times, tenors, names and references are not", () => {
    expect(lintModelText("하이일드가 3.76%로 올랐어요")[0]!.rule).toBe("FA4-9");
    expect(lintModelText("확인 불가 지표가 3개예요")[0]!.rule).toBe("FA4-9");
    expect(lintModelText("11/27에 발표해요")[0]!.rule).toBe("FA4-9");
    for (const ok of ["11월 27일 08:00 발표", "미 10년물과 20거래일", "MA20과 HBM3E", "S&P 500과 나스닥 100", "1차 익절", "3분기 실적", "D-1 알림", "하이일드가 {hy}로 올랐어요", "2026년 전망"])
      expect(lintModelText(ok)).toEqual([]);
  });
  test("emoji, exclamation marks, the adverbs, the hype words and advice are refused", () => {
    expect(rules(lintModelText("오늘은 🚀 올라요").map((f) => ({ ...f })))).toContain("FA4-10");
    expect(rules(lintModelText("올랐어요!"))).toEqual(["FA4-10"]);
    expect(rules(lintModelText("매우 좋아요"))).toEqual(["FA4-10"]);
    expect(rules(lintModelText("혁신적인 변화예요"))).toEqual(["FA4-6"]);
    expect(rules(lintModelText("지금 사세요"))).toEqual(["copy"]);
    // a stage put as a time to act is advice too (A17; DD 1509 6)
    expect(rules(lintModelText("방어를 준비할 때예요"))).toEqual(["copy"]);
    expect(rules(lintModelText("정리할 때입니다"))).toEqual(["copy"]);
    expect(rules(lintModelText("방어 준비 단계예요"))).toEqual([]);
  });
  test("a slide's text over its limit, a missing reference and a number go back with the field named", () => {
    const { spec, data } = withSlide(2, (s) => ({ ...s, headline: "가".repeat(31), kicker: "숫자 {nope}" }));
    const f = validateDeck(spec, data);
    expect(f).toContainEqual({ n: 2, kind: "numbers3", rule: "limit", what: "headline는 30자까지예요(지금 31자, 1자 줄여요)" });
    expect(f).toContainEqual({ n: 2, kind: "numbers3", rule: "schema", what: "kicker: 없는 데이터 id {nope}" });
    const g = validateDeck(...(Object.values(withSlide(3, (s) => ({ ...s, note: "탈출 조건이 3개 켜졌어요" }))) as [DeckSpec, never]));
    expect(g.map((x) => [x.n, x.rule])).toContainEqual([3, "FA4-9"]);
  });
  test("limits count graphemes, not UTF-16 units: decomposed Hangul and joined emoji are one each", () => {
    expect(chars("가".normalize("NFD"))).toBe(1);
    expect("가".normalize("NFD").length).toBe(2);
    expect(chars("👨‍👩‍👧")).toBe(1);
    // a headline of 30 decomposed syllables (60 UTF-16 units) is within its 30; 31 is not
    const at30 = withSlide(2, (s) => ({ ...s, headline: "가".normalize("NFD").repeat(30) }));
    expect(validateDeck(at30.spec, at30.data)).toEqual([]);
    const at31 = withSlide(2, (s) => ({ ...s, headline: "가".normalize("NFD").repeat(31) }));
    expect(validateDeck(at31.spec, at31.data).map((x) => x.what)).toEqual(["headline는 30자까지예요(지금 31자, 1자 줄여요)"]);
  });
  test("a limit fail says the length now, filled, and how many characters come off: a tab name and a summary line too (team-lead 1735 1-3)", () => {
    const { spec, data } = deckFixture("a");
    const old = spec.sections[0]!;
    spec.sections[0] = "결론과핵심정리해요";
    for (const x of spec.slides) if (x.section === old) x.section = spec.sections[0];
    spec.summary[0] = "지금{hy}" + "가".repeat(57);
    const limits = validateDeck(spec, data).filter((x) => x.rule === "limit").map((x) => x.what);
    // team-lead 1031 4 (real-4: a level-chart note of three ids, 41 filled, sent back four times as it was): a text that
    // names ids shows itself filled, with its length; one with none, its length
    expect(limits).toEqual(['sections[0] "결론과핵심정리해요"는 8자까지예요(지금 9자, 1자 줄여요)', `summary[0]는 60자까지예요(채우면 "지금3.76%p${"가".repeat(57)}" 65자, 5자 줄여요)`]);
    // the particle is the name's (DD 1812-b): 은 after a final consonant
    const b = deckFixture("a");
    const was = b.spec.sections[0]!;
    b.spec.sections[0] = "핵심정리와지표점검";
    for (const x of b.spec.slides) if (x.section === was) x.section = b.spec.sections[0];
    expect(validateDeck(b.spec, b.data).filter((x) => x.rule === "limit").map((x) => x.what)).toEqual(['sections[0] "핵심정리와지표점검"은 8자까지예요(지금 9자, 1자 줄여요)']);
  });
  test("limits count what is read: a reference counts as its formatted figure", () => {
    // 2 + "3.76%p" (6) + 22 = 30 characters: at the limit; one more is over
    const { spec, data } = withSlide(2, (s) => ({ ...s, headline: "지금{hy}" + "가".repeat(22) }));
    expect(validateDeck(spec, data)).toEqual([]);
    const over = withSlide(2, (s) => ({ ...s, headline: "지금{hy}" + "가".repeat(23) }));
    expect(validateDeck(over.spec, over.data).map((x) => x.what)).toEqual([`headline는 30자까지예요(채우면 "지금3.76%p${"가".repeat(23)}" 31자, 1자 줄여요)`]);
  });
  test("three sentences over 40 characters on one slide is a text wall (FA4 #1)", () => {
    const long = "하이일드 스프레드가 넓어지는 동안 회사채 발행도 함께 줄어들었다는 보도가 이어졌어요";
    const { spec, data } = withSlide(4, (s) => (s.kind === "issue+capture" ? { ...s, points: s.points.map((p) => ({ ...p, text: long })) } : s));
    expect(rules(validateDeck(spec, data))).toContain("FA4-1");
  });
});

describe("the deck's shape (FA4 #7, #12; B-2; FA7)", () => {
  test("24 and 30 slides pass the count, 23 and 31 do not; the what says how many to add or cut (team-lead 1928)", () => {
    const { spec, data } = deckFixture("a");
    const pages = (fs: DeckFail[]) => fs.filter((x) => x.rule === "B2-pages").map((x) => x.what);
    // copies put between the others, never three of a kind in a row
    const grow = (k: number) => {
      const out = [...spec.slides];
      for (let i = 0; i < k; i++) out.splice(4 + i * 5, 0, spec.slides[[7, 1, 12, 20, 15][i]!]!);
      return out;
    };
    expect(pages(validateDeck({ ...spec, slides: grow(2) }, data))).toEqual([]);
    expect(pages(validateDeck({ ...spec, slides: grow(3) }, data))).toEqual(["장 수는 24–30장이에요(지금 31장). 1장 이상 빼요"]);
    const cut = spec.slides.filter((_, i) => ![9, 13, 19, 21].includes(i));
    expect(cut.length).toBe(24);
    expect(pages(validateDeck({ ...spec, slides: cut }, data))).toEqual([]);
    // deck-3c-4b (DD 0905 5-4): with what to add, counted
    expect(pages(validateDeck({ ...spec, slides: cut.filter((_, i) => i !== 6) }, data))).toEqual(["장 수는 24–30장이에요(지금 23장). 1장 이상 더해요. 새 내용으로 더할 수 있는 장: risks 5, scenarios 5, if-then 5. 아직 쓰지 않은 지표 14개는 numbers3나 table로 더해도 돼요. 부록과 출처로 채우지 않아요."]);
    // real-7's first draft had 22: two to add; 33 has three to cut
    expect(pages(validateDeck({ ...spec, slides: cut.filter((_, i) => i !== 6 && i !== 10) }, data))).toEqual(["장 수는 24–30장이에요(지금 22장). 2장 이상 더해요. 새 내용으로 더할 수 있는 장: risks 5, scenarios 5, if-then 5. 아직 쓰지 않은 지표 14개는 numbers3나 table로 더해도 돼요. 부록과 출처로 채우지 않아요."]);
    // two readings left unused: no numbers3 or table sentence
    const few = structuredClone(data);
    for (const id of Object.keys(few.figures)) if (/_sup$|_res$|^ev_/.test(id)) delete few.figures[id];
    // a count grid11 draws is no unused reading (the deck has a grid11)
    few.figures.core_risk = { ...few.figures.unknown11!, name: "11지표 중 위험" };
    expect(pages(validateDeck({ ...spec, slides: cut.filter((_, i) => i !== 6 && i !== 10) }, few))).toEqual(["장 수는 24–30장이에요(지금 22장). 2장 이상 더해요. 새 내용으로 더할 수 있는 장: risks 5, scenarios 5, if-then 5. 부록과 출처로 채우지 않아요."]);
    // a line (of, no role) and a reading with no value are no unused readings either: still two (lead Y9, Y17)
    const fewer = structuredClone(few);
    fewer.figures.lead_line = { ...few.figures.unknown11!, name: "VIX 20일선", of: "vix" };
    fewer.figures.lead_gap = { ...few.figures.unknown11!, name: "빈 지표", value: null };
    // a line whose reading is not in the menu keeps its role and loses its of (data.ts): still no reading (DD 1716-b, lead Y8)
    fewer.figures.lead_th = { ...few.figures.unknown11!, name: "시장 폭 기준", role: "threshold" };
    expect(pages(validateDeck({ ...spec, slides: cut.filter((_, i) => i !== 6 && i !== 10) }, fewer))).toEqual(["장 수는 24–30장이에요(지금 22장). 2장 이상 더해요. 새 내용으로 더할 수 있는 장: risks 5, scenarios 5, if-then 5. 부록과 출처로 채우지 않아요."]);
    // risks and numbers3 at the cap (6 of 24): left out; 38 readings unused, a table may take them
    const at = (k: string) => spec.slides.find((x) => x?.kind === k)!;
    const capped = [at("hero"), ...Array(6).fill(at("numbers3")), ...Array(6).fill(at("risks")), at("scenarios"), at("if-then"), at("disclaimer")];
    expect(pages(validateDeck({ ...spec, slides: capped }, data))).toEqual(["장 수는 24–30장이에요(지금 16장). 8장 이상 더해요. 새 내용으로 더할 수 있는 장: scenarios 5, if-then 5. 아직 쓰지 않은 지표 38개는 table로 더해도 돼요. 부록과 출처로 채우지 않아요."]);
    expect(pages(validateDeck({ ...spec, slides: [...grow(3), spec.slides[7]!, spec.slides[12]!] }, data))).toEqual(["장 수는 24–30장이에요(지금 33장). 3장 이상 빼요"]);
  });
  test("slide count 24–30, hero first, disclaimer last and once, numbers3 in the first three", () => {
    const { spec, data } = deckFixture("a");
    expect(rules(validateDeck({ ...spec, slides: spec.slides.slice(0, 22).concat(spec.slides.slice(-1)) }, data))).toContain("B2-pages");
    expect(rules(validateDeck({ ...spec, slides: [spec.slides[1]!, spec.slides[0]!, ...spec.slides.slice(2)] }, data))).toContain("B2-order");
    expect(rules(validateDeck({ ...spec, slides: spec.slides.slice(0, -1).concat(spec.slides[25]!) }, data))).toContain("B2-disclaimer");
    // once, but not last
    const swapped = [...spec.slides.slice(0, 26), spec.slides[27]!, spec.slides[26]!];
    expect(validateDeck({ ...spec, slides: swapped }, data).filter((x) => x.rule === "B2-disclaimer").map((x) => x.what)).toEqual(["마지막 장은 disclaimer예요"]);
    const moved = [spec.slides[0]!, spec.slides[2]!, spec.slides[3]!, spec.slides[1]!, ...spec.slides.slice(4)];
    expect(rules(validateDeck({ ...spec, slides: moved }, data))).toContain("FA4-12");
  });
  test("the same kind three times running is refused, appendix excepted; one kind over a quarter is refused", () => {
    const { spec, data } = deckFixture("a");
    const three = [...spec.slides];
    three.splice(19, 1, spec.slides[18]!); // level-chart ×3 at 18–20
    const f = validateDeck({ ...spec, slides: three }, data);
    // team-lead 1137 2: one fail a run, at its first slide; team-lead 1949 3 (real-3: told to put slides between, the model
    // left 10–12 a run): the slides to change, every third one (the middle of three), and the content kinds to change them to
    const to = "다른 kind(risks, scenarios, if-then)로 바꿔요";
    expect(f.filter((x) => x.rule === "FA4-7")).toEqual([{ n: 18, kind: "level-chart", rule: "FA4-7", what: `18–20장이 같은 kind(level-chart)로 이어져요. 같은 kind는 2장 연속까지예요. 19장을 ${to}` }]);
    // five in a row (16–20): one fail, the middle one (it was three fails, one for each three)
    const five = spec.slides.map((x, i) => (i === 15 || i === 16 || i === 19 ? spec.slides[17]! : x));
    expect(validateDeck({ ...spec, slides: five }, data).filter((x) => x.rule === "FA4-7")).toEqual([
      { n: 16, kind: "level-chart", rule: "FA4-7", what: `16–20장이 같은 kind(level-chart)로 이어져요. 같은 kind는 2장 연속까지예요. 18장을 ${to}` },
    ]);
    // real-1's third draft: two runs of two joined into four (17–20) is one fail, one slide to change (⌊n/3⌋: four takes
    // one, its third, six takes two, its second and fifth)
    const four = spec.slides.map((x, i) => (i === 16 || i === 19 ? spec.slides[17]! : x));
    expect(validateDeck({ ...spec, slides: four }, data).filter((x) => x.rule === "FA4-7")).toEqual([
      { n: 17, kind: "level-chart", rule: "FA4-7", what: `17–20장이 같은 kind(level-chart)로 이어져요. 같은 kind는 2장 연속까지예요. 19장을 ${to}` },
    ]);
    const six = spec.slides.map((x, i) => (i === 14 || i === 15 || i === 16 || i === 19 ? spec.slides[17]! : x));
    expect(validateDeck({ ...spec, slides: six }, data).filter((x) => x.rule === "FA4-7")).toEqual([
      { n: 15, kind: "level-chart", rule: "FA4-7", what: `15–20장이 같은 kind(level-chart)로 이어져요. 같은 kind는 2장 연속까지예요. 16·19장을 ${to}` },
    ]);
    // the kinds: never the run's own (a run of if-then), and one with no room under the quarter left out (28 slides: 7)
    const ifs = [...spec.slides];
    ifs.splice(18, 3, spec.slides[23]!, spec.slides[23]!, spec.slides[23]!); // 19–21 if-then (21's scenarios gone)
    expect(validateDeck({ ...spec, slides: ifs }, data).filter((x) => x.rule === "FA4-7").map((x) => x.what)).toEqual(["19–21장이 같은 kind(if-then)로 이어져요. 같은 kind는 2장 연속까지예요. 20장을 다른 kind(risks, scenarios)로 바꿔요"]);
    // and only the kinds this deck's menu has
    expect(validateDeck({ ...spec, slides: three }, data, { kinds: ["risks", "if-then"] as never }).filter((x) => x.rule === "FA4-7").map((x) => x.what)).toEqual(["18–20장이 같은 kind(level-chart)로 이어져요. 같은 kind는 2장 연속까지예요. 19장을 다른 kind(risks, if-then)로 바꿔요"]);
    // six scenarios and one more is the cap (7 of 28): still offered
    const six7 = three.map((x, i) => ([1, 3, 5, 7, 9].includes(i) ? spec.slides[20]! : x));
    expect(validateDeck({ ...spec, slides: six7 }, data).filter((x) => x.rule === "FA4-7" && x.n === 18).map((x) => x.what)).toEqual([
      "18–20장이 같은 kind(level-chart)로 이어져요. 같은 kind는 2장 연속까지예요. 19장을 다른 kind(risks, scenarios, if-then)로 바꿔요",
    ]);
    const full = three.map((x, i) => ([1, 3, 5, 7, 9, 13].includes(i) ? spec.slides[20]! : x)); // scenarios ×7 with slide 21
    expect(validateDeck({ ...spec, slides: full }, data).filter((x) => x.rule === "FA4-7" && x.n === 18).map((x) => x.what)).toEqual([
      "18–20장이 같은 kind(level-chart)로 이어져요. 같은 kind는 2장 연속까지예요. 19장을 다른 kind(risks, if-then)로 바꿔요",
    ]);
    const apx = [...spec.slides];
    apx.splice(26, 1, spec.slides[25]!); // appendix ×3 at 25–27, sources gone
    expect(validateDeck({ ...spec, slides: apx }, data).filter((x) => x.rule === "FA4-7")).toEqual([]);
    const tables = spec.slides.map((s, i) => (i >= 3 && i <= 20 && i % 3 === 0 ? spec.slides[7]! : s));
    expect(rules(validateDeck({ ...spec, slides: tables }, data))).toContain("FA4-7");
    // team-lead 1648: the share fail names the cap at the deck's count — 28 slides: 7; 22 slides: 5 (real-5's third draft)
    const n = tables.filter((s) => s.kind === "table").length;
    expect([spec.slides.length, n > 7]).toEqual([28, true]);
    expect(validateDeck({ ...spec, slides: tables }, data).filter((x) => x.rule === "FA4-7" && !x.n).map((x) => x.what)).toEqual([`table 장은 28장 중 7장까지예요(지금 ${n}장). 넘는 ${n - 7}장은 빼지 말고 다른 kind로 바꿔요`]);
    const short = tables.filter((_, i) => ![1, 2, 4, 5, 8, 10].includes(i));
    const m = short.filter((s) => s.kind === "table").length;
    expect(validateDeck({ ...spec, slides: short }, data).filter((x) => x.rule === "FA4-7" && !x.n).map((x) => x.what)).toEqual([`table 장은 22장 중 5장까지예요(지금 ${m}장). 넘는 ${m - 5}장은 빼지 말고 다른 kind로 바꿔요`]);
  });
  test("one kind's share: 8 of 28 is refused with the cap 7, 7 of 28 passes (team-lead 1752 V2)", () => {
    const { spec, data } = deckFixture("a");
    // fixture a has tables at 7, 9, 13, 19; these make 8 (5, 11, 15, 21 more) and 7 (21 left as it is), none three in a row
    const eight = spec.slides.map((s, i) => ([5, 11, 15, 21].includes(i) ? spec.slides[7]! : s));
    const seven = spec.slides.map((s, i) => ([5, 11, 15].includes(i) ? spec.slides[7]! : s));
    const count = (sl: typeof spec.slides) => sl.filter((s) => s.kind === "table").length;
    expect([spec.slides.length, count(eight), count(seven)]).toEqual([28, 8, 7]);
    const fa47 = (sl: typeof spec.slides) => validateDeck({ ...spec, slides: sl }, data).filter((x) => x.rule === "FA4-7").map((x) => x.what);
    expect(fa47(eight)).toEqual(["table 장은 28장 중 7장까지예요(지금 8장). 넘는 1장은 빼지 말고 다른 kind로 바꿔요"]);
    expect(fa47(seven)).toEqual([]);
  });
  test("a deck of seven kinds is refused: FA4-7 'kind가 7종류예요(8종류 이상)'; eight pass (DD 1810 V9)", () => {
    const { spec, data } = deckFixture("a");
    const of = (k: string) => spec.slides.find((s) => s.kind === k)!;
    // hero, then numbers3 · table · risks · if-then · timeline in turn (26: none over 7 of 28, none three in a row), disclaimer
    const cycle = ["numbers3", "table", "risks", "if-then", "timeline"];
    const seven = [of("hero"), ...Array.from({ length: 26 }, (_, i) => of(cycle[i % 5]!)), of("disclaimer")];
    const fa47 = (sl: typeof spec.slides) => validateDeck({ ...spec, slides: sl }, data).filter((x) => x.rule === "FA4-7").map((x) => x.what);
    expect([seven.length, new Set(seven.map((s) => s.kind)).size]).toEqual([28, 7]);
    expect(fa47(seven)).toEqual(["kind가 7종류예요(8종류 이상)"]);
    const eight = seven.map((s, i) => (i === 10 ? of("flows") : s));
    expect(new Set(eight.map((s) => s.kind)).size).toBe(8);
    expect(fa47(eight)).toEqual([]);
  });
  test("a deck with no risks slide is refused: B2-risks 'risks 장이 없어요' (team-lead 1752 V5)", () => {
    const { spec, data } = deckFixture("a");
    const risks = (sl: typeof spec.slides) => validateDeck({ ...spec, slides: sl }, data).filter((x) => x.rule === "B2-risks").map((x) => x.what);
    expect([spec.slides[22]!.kind, risks(spec.slides)]).toEqual(["risks", []]);
    // the risks slide becomes a second timeline: 28 slides still, no kind over its share, none three in a row
    const none = spec.slides.map((s, i) => (i === 22 ? spec.slides[21]! : s));
    expect([none.length, none.some((s) => s.kind === "risks")]).toEqual([28, false]);
    expect(risks(none)).toEqual(["risks 장이 없어요"]);
    expect(validateDeck({ ...spec, slides: none }, data).filter((x) => x.rule === "FA4-7" || x.rule === "B2-pages")).toEqual([]);
  });
  test("appendix and sources over a quarter of the deck are refused (FA4 #12)", () => {
    const { spec, data } = deckFixture("a");
    // 2 appendix + 1 sources + 5 more = 8 of 28
    const back = spec.slides.map((s, i) => ([5, 9, 13, 19, 23].includes(i) ? spec.slides[26]! : s));
    expect(validateDeck({ ...spec, slides: back }, data).some((x) => x.rule === "FA4-12" && x.what.includes("25%"))).toBe(true);
  });
  test("fewer than three captures from a capture store, a level chart without a stop, no risks page", () => {
    const b = deckFixture("b");
    delete b.data.captures["cap-post"];
    expect(rules(validateDeck(b.spec, b.data))).toContain("B2-captures");
    // deck-3b (team-lead 1024, DD 1024): while 3b lasts a level chart needs a stop; the rest is what the person set
    const a = deckFixture("a");
    a.data.charts!.SOXL!.input = { ...a.data.charts!.SOXL!.input, levels: a.data.charts!.SOXL!.input.levels.filter((l) => l.kind !== "stop") };
    expect(validateDeck(a.spec, a.data)).toContainEqual({ n: 18, kind: "level-chart", rule: "B2-levels", what: "레벨 차트에 stop이 없어요" });
    const r = withSlide(23, (s) => (s.kind === "risks" ? { ...s, items: s.items.slice(0, 2) } : s));
    expect(rules(validateDeck(r.spec, r.data))).toContain("B2-risks");
  });
  test("deck-3b: no capture store, no three-capture rule; a store with two still has it (team-lead 1022 1)", () => {
    const none = deckFixture("a");
    none.data.captures = {};
    expect(none.spec.slides.length).toBeGreaterThanOrEqual(24);
    expect(rules(validateDeck(none.spec, none.data))).not.toContain("B2-captures");
    const two = deckFixture("a");
    delete two.data.captures["cap-post"];
    delete two.data.captures["cap-reply"];
    expect(Object.keys(two.data.captures).length).toBe(2);
    expect(rules(validateDeck(two.spec, two.data))).toContain("B2-captures");
  });
  test("deck-3b: a level chart with the person's own levels (stop and a first target) passes; the five-level one too", () => {
    const real = deckFixture("a");
    const lv = real.data.charts!.SOXL!.input.levels;
    real.data.charts!.SOXL!.input = { ...real.data.charts!.SOXL!.input, levels: [lv.find((l) => l.kind === "stop")!, lv.find((l) => l.kind === "target1")!] };
    expect(validateDeck(real.spec, real.data).filter((f) => f.rule === "B2-levels")).toEqual([]);
    const five = deckFixture("a");
    expect(five.data.charts!.SOXL!.input.levels.map((l) => l.kind).sort()).toEqual(["buyZone", "resistance", "stop", "support", "target1"]);
    expect(validateDeck(five.spec, five.data).filter((f) => f.rule === "B2-levels")).toEqual([]);
  });
  test("a table of seven rows goes to the appendix (FA7); an appendix holds ten", () => {
    const t = withSlide(8, (s) => (s.kind === "table" ? { ...s, rows: [...s.rows, s.rows[0]!] } : s));
    expect(validateDeck(t.spec, t.data)).toContainEqual({ n: 8, kind: "table", rule: "FA7", what: "rows는 6행까지예요(지금 7행), 넘으면 appendix로 보내요" });
    const a = withSlide(25, (s) => (s.kind === "appendix" ? { ...s, rows: [...s.rows, s.rows[0]!, s.rows[1]!] } : s));
    expect(rules(validateDeck(a.spec, a.data))).toContain("schema");
  });
  test("sections: four to eight, eight characters, the slide's section among them; timeline events eight at most", () => {
    const { spec, data } = deckFixture("a");
    expect(validateDeck({ ...spec, sections: spec.sections.slice(0, 3) }, data).map((x) => x.what)).toContain("sections는 4–8개예요(지금 3개)");
    expect(validateDeck({ ...spec, sections: [...spec.sections, "기타"] }, data).map((x) => x.what)).toContain("sections는 4–8개예요(지금 9개)");
    // a tab row just over the page (1152 < w < 1300) is refused; eight names of eight characters are far over
    const wide = ["가나다라마바사아", "자차카타파하가나", "다라마바사아자차", "카타파하가나다라", "마바사아자차카타", "파하가나다라마바", "사아자차카타파하", "가다라마바사아자"];
    const near = ["가나다라마바사", "자차카타파하가", "나다라마바사아", "자차카타파하가", "나다라마바사아", "자차카타파하가", "나다라마", "바사아자차"];
    const nearW = near.reduce((x, n) => x + textW(n, 19), 0) + 7 * 28;
    expect(nearW).toBeGreaterThan(1152);
    expect(nearW).toBeLessThan(1300);
    expect(validateDeck({ ...spec, sections: near }, data)).toContainEqual({ rule: "limit", what: "탭 줄이 1152px보다 넓어요(섹션 이름을 줄여요)" });
    const w = validateDeck({ ...spec, sections: wide }, data);
    expect(w).toContainEqual({ rule: "limit", what: "탭 줄이 1152px보다 넓어요(섹션 이름을 줄여요)" });
    expect(validateDeck(spec, data).map((x) => x.what)).not.toContain("탭 줄이 1152px보다 넓어요(섹션 이름을 줄여요)");
    expect(rules(validateDeck({ ...spec, sections: ["아주아주긴섹션이름", ...spec.sections.slice(1)] }, data))).toContain("limit");
    data.events!.list.push(data.events!.list[0]!);
    expect(validateDeck(spec, data).some((x) => x.kind === "timeline" && x.what.includes("9개"))).toBe(true);
  });
  test("a disputed figure named only inside a sentence is refused until a slot shows both values (B-2)", () => {
    const { spec, data } = deckFixture("a");
    expect(data.figures.ust10y!.conflict).toBeDefined();
    const slides = spec.slides.map((s) => {
      if (s.kind === "numbers3") return { ...s, items: s.items.map((it) => (it.ref === "ust10y" ? { ...it, ref: "breadth" } : it)) };
      if (s.kind === "table" || s.kind === "appendix") return { ...s, rows: s.rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === "{ust10y}" ? "{vix}" : v === "{ust_th}" ? "{vix_th}" : v]))) };
      if (s.kind === "risks") return { ...s, items: s.items.map((it) => (it.ref === "ust10y" ? { ...it, ref: "vix", thresholdRef: "vix_th" } : it)) };
      return s;
    });
    slides[1] = { ...slides[1]!, kicker: "금리 {ust10y}" };
    expect(rules(validateDeck({ ...spec, slides }, data))).toEqual(["B2-conflict"]);
  });
});

describe("figures (§0-5) and references", () => {
  test("formats: U+2212, grouping, %p, 확인 불가 for null, 약 …(추정), ±, units", () => {
    const { data } = deckFixture("b");
    const f = data.figures;
    expect(figureText(f.kospi_chg!)).toBe("−0.35%");
    expect(figureText(f.foreign_kospi!)).toBe("−8,130억원");
    expect(figureText(f.us2y_spread!)).toBe("+0.12%p");
    // a spread's level: %p, no sign of its own (DD 1520); a negative one keeps U+2212
    expect(figureText(f.hy!)).toBe("3.76%p");
    expect(figureText(f.hy_th!)).toBe("3.5%p");
    expect(figureText({ ...f.hy!, value: -0.25 })).toBe("−0.25%p");
    // the stage conditions on the spread say its level the same way: A1, D1, R2 (DD 1520; agent-runtime 1534 §2)
    for (const k of ["a", "c"] as const) {
      const d = deckFixture(k).data;
      const hy = figureText(d.figures.hy!);
      const c = d.stages!.conditions;
      const rows = [...c.escape, ...c.severe, ...c.recovery];
      const val = (id: string) => rows.find((r) => r.id === id)!.value;
      expect(val("A1")).toBe(`${hy} · 6개월 최저보다 ${k === "c" ? "+0.77%p" : "+0.41%p"}`);
      expect(val("D1")).toBe(val("A1"));
      expect(val("R2")).toBe(`${hy} · 20거래일 최고보다 0.60%p 좁음`);
      // A1 and D1 hold as their thresholds say: 3.5%p and 4.0%p (the sample's statuses agree with its figure)
      const st = (id: string) => rows.find((r) => r.id === id)!.status;
      const v = d.figures.hy!.value!;
      expect([st("A1"), st("D1")]).toEqual([v >= 3.5 ? "met" : "unmet", v >= 4.0 ? "met" : "unmet"]);
      // nowhere the level with a bare % (the old "3.76% · …")
      expect(rows.filter((r) => r.value.includes(`${hy.slice(0, -2)}% `))).toEqual([]);
    }
    expect(figureText(f.core_cpi!)).toBe("확인 불가");
    expect(figureText(f.asp_decline!)).toBe("약 −14.0%(추정)");
    expect(figureText(f.amp_b!)).toBe("약 ±2.5%(추정)");
    expect(figureText(f.usdkrw!)).toBe("1,398원");
  });
  test("fill: each reference becomes its figure in a span, a server phrase too; an unknown id is kept and named", () => {
    const { data } = deckFixture("a");
    const r = fill("하이일드 {hy}, {escape_label}, {nope} <b>", data.figures, data.words);
    expect(r.plain).toBe("하이일드 3.76%p, 탈출 2단계 경계, {nope} <b>");
    expect(r.html).toContain('<span class="fig" data-ref="hy">3.76%p</span>');
    expect(r.html).toContain("&lt;b&gt;");
    expect(r.missing).toEqual(["nope"]);
    expect(r.refs).toEqual(["hy", "escape_label"]);
    expect(fill("<i>{hy}", data.figures).html).toBe('&lt;i&gt;<span class="fig" data-ref="hy">3.76%p</span>');
  });
});

describe("the F-A pages (DD 1935 §5-1, §5-2)", () => {
  const { spec, data } = deckFixture("a");
  const html = renderDeck(spec, data);
  const ps = pages(html);
  test("one 1280 × 720 page per slide in order, each with its number of the total", () => {
    expect(ps.map((p) => p.n)).toEqual(Array.from({ length: 28 }, (_, i) => i + 1));
    expect(ps.map((p) => p.kind)).toEqual(spec.slides.map((s) => s.kind));
    for (const p of ps) expect(p.html).toContain(`<span class="r" data-role="page-no">${p.n} / 28</span>`);
    expect(html).toContain("@page{size:1280px 720px;margin:0}");
    expect(html).toContain(".page{position:relative;width:1280px;height:720px;overflow:hidden;break-after:page");
  });
  test("tabs on every page but the cover and the disclaimer, the slide's section lit", () => {
    for (const [i, p] of ps.entries()) {
      const s = spec.slides[i]!;
      if (s.kind === "hero" || s.kind === "disclaimer") expect(p.html).not.toContain('class="tabs"');
      else {
        expect(p.html.match(/<span class="on">([^<]+)<\/span>/)![1]).toBe(s.section!);
        expect(p.html.match(/<span[^>]*>[^<]+<\/span>/g)!.filter((x) => !x.includes("data-role")).length).toBeGreaterThanOrEqual(spec.sections.length);
      }
    }
  });
  test("each footer names its page's sources and the as of; the last carries the font licence instead, once", () => {
    expect(footLeft(ps[1]!.html)).toBe("출처: FRED, CBOE · 판정 2026-11-27 08:00 KST");
    expect(footLeft(ps[26]!.html)).toBe("판정 2026-11-27 08:00 KST");
    // DD 0103-b F, word for word
    expect(FONT_LICENCE).toBe("글꼴 Noto Sans KR · SIL OFL 1.1");
    expect(footLeft(ps[27]!.html)).toBe(FONT_LICENCE);
    expect(undot(html).split(FONT_LICENCE).length - 1).toBe(1);
    for (const p of ps.slice(0, -1)) expect(footLeft(p.html).endsWith(`판정 ${kstStamp(FIXTURE_AS_OF)}`)).toBe(true);
  });
  test("a footer too wide for its sources keeps the first ones and says how many more: 외 n곳", () => {
    const x = deckFixture("a");
    for (const [id, src] of Object.entries(x.data.sources)) x.data.sources[id] = { ...src, name: `${src.name} 아주 긴 출처 이름이에요` };
    const p3 = footLeft(pages(renderDeck(x.spec, x.data))[2]!.html);
    const m = /^출처: (.+) 외 (\d+)곳 · 판정 2026-11-27 08:00 KST$/.exec(p3);
    expect(m).not.toBeNull();
    // five sources on the page: those named plus those counted
    expect(m![1]!.split(", ").length + Number(m![2])).toBe(5);
    expect(textW(p3, 14)).toBeLessThanOrEqual(1152 - 120);
    // with the short names every source is named
    expect(footLeft(ps[2]!.html)).toBe("출처: FRED, CBOE, BLS, KRX, 판정 규칙 · 판정 2026-11-27 08:00 KST");
  });
  test("the disclaimer word for word on the last page, the playbook sentence only when asked", () => {
    const last = ps[27]!.html;
    expect(last).toContain(`<p data-role="disclaimer">${DISCLAIMER}</p>`);
    expect(last).not.toContain(DISCLAIMER_PLAYBOOK);
    const pb = deckFixture("a");
    pb.spec.slides[27] = { ...pb.spec.slides[27]!, kind: "disclaimer", playbook: true } as Slide;
    expect(pages(renderDeck(pb.spec, pb.data))[27]!.html).toContain(`<p data-role="disclaimer-playbook">${DISCLAIMER_PLAYBOOK}</p>`);
    expect(textOf(last)).toContain("생성 2026-11-27 08:12 KST · 판정 2026-11-27 08:00 KST");
  });
  test("numbers come from the data: big figures, a disputed one with the other source's value beside it", () => {
    const p2 = ps[1]!.html;
    expect(p2).toContain('<div class="num">3.76%p</div>');
    // a figure from another day says its day as M/D, the deck's short date (DD 1509 2)
    expect(textOf(p2)).toContain("FRED · A · 11/25 기준");
    expect(textOf(p2)).toContain("FRED · A · 11/26 기준 · 다른 출처 4.51% · 합성 매체");
    expect(html).not.toMatch(/\d{2}-\d{2} 기준/);
    expect(textOf(ps[22]!.html)).toContain("임계 5.0% · 지금 4.53%다른 출처 4.51% · 합성 매체");
  });
  test("the cover: the highlight inside the hand-drawn ring, the as of once, in the footer; no tabs", () => {
    const p1 = ps[0]!.html;
    expect(p1).toContain('<span class="ring" data-viz="hand-mark"><mark class="hl">경계가 이어지고</mark></span>');
    // DD 1509 4: no second basis line above the footer
    expect(textOf(p1).split("2026-11-27 08:00 KST").length - 1).toBe(1);
    // deck-4a: the cover draws the stage row, so its footer names the stages' sources after the lead's figure's
    expect(footLeft(p1)).toBe("출처: FRED, CBOE, BLS, KRX, 판정 규칙 · 판정 2026-11-27 08:00 KST");
    // the particle after the highlight stays on its line
    const c = deckFixture("c");
    expect(pages(renderDeck(c.spec, c.data))[0]!.html).toContain('<span class="tie"><span class="ring" data-viz="hand-mark"><mark class="hl">방어 준비 단계</mark></span>예요</span>');
  });
  test("charts are the quant renderers with their captions; the appendix names each row's source", () => {
    expect(ps[8]!.html).toContain('aria-label="11지표: 위험 3 · 경계 3 · 정상 4 · 확인 불가 1"');
    expect(ps[15]!.html).toContain("단위 억원 · 11월 26일 기준 · KRX · 합성");
    expect(ps[17]!.html).toContain("단위 달러 · 11월 26일 종가 · 토스증권 · 합성");
    expect(ps[17]!.html).toContain('data-viz="level-chart"');
    expect(ps[21]!.html).toContain("11월 26일 08:00 기준 · 각 기관 일정 · 합성");
    expect(ps[24]!.html).toContain('<td class="t-table src">FRED · A</td>');
    expect(ps[12]!.html).toContain("단위 % · 11월 26일 종가 · 합성 IR · 모시 계산");
  });
  test("the sources page names each source first, so every footer's names are found there (DD 1509 1)", () => {
    const list = [...ps[26]!.html.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]!);
    expect(list).toContain("FRED · 미 국채·하이일드 시계열(합성) · 합성 데이터 · 2026-11-26 · example.invalid/fred");
    // a capture is listed under its grade by the outlet the footer names
    expect(list.some((l) => /^합성 SNS · @sample_analyst · 캡처 11월 26일 \d{2}:\d{2} · example\.invalid\/cap-post$/.test(l))).toBe(true);
    const named = new Set(list.map((l) => l.split(" · ")[0]));
    const inFooters = new Set(ps.flatMap((p) => /^출처: (.+) · 판정 \d/.exec(footLeft(p.html))?.[1]!.split(", ") ?? []));
    expect(inFooters.size).toBeGreaterThan(5);
    for (const n of inFooters) expect(named.has(n)).toBe(true);
    expect(html).not.toContain("quant");
  });
  test("an event's amplitude is a figure, written as the scenarios write theirs (DD 1509 3)", () => {
    const tl = textOf(ps[21]!.html);
    expect(tl).toContain("진폭 약 ±1.5%(추정)");
    expect(tl).not.toMatch(/진폭 ±/);
    expect(textOf(ps[20]!.html)).toContain("진폭 약 ±1.5%(추정)");
    const x = deckFixture("a");
    x.data.events!.list[0] = { ...x.data.events!.list[0]!, amplitudeRef: "nope" };
    expect(validateDeck(x.spec, x.data)).toContainEqual({ n: 22, kind: "timeline", rule: "schema", what: '이벤트 "미국 10월 PCE"의 진폭 nope가 figures에 없어요' });
  });
  test("the grid says what a figure says: same value, same day (DD 1509 7)", () => {
    const grid = data.core11!.items;
    expect(grid[8]!.value).toBe(figureText(data.figures.foreign_kospi!));
    expect(grid[8]!.value).toBe("−8,130억원");
    expect(grid[4]!).toMatchObject({ value: "4.3%", asOf: "11/7 기준" });
    expect(textOf(ps[8]!.html)).toContain("−8,130억원");
    expect(textOf(ps[8]!.html)).not.toContain("−2.1조");
  });
  test("the scenario probability only where a model gives one (E4-3)", () => {
    expect(ps[20]!.html.match(/class="prob"/g)!.length).toBe(3);
    const b = deckFixture("b");
    expect(pages(renderDeck(b.spec, b.data))[20]!.html).not.toContain('class="prob"');
  });
  test("the model's words are escaped; the font is only local() unless the PDF pass gives a file", () => {
    const x = deckFixture("a");
    x.spec.slides[1] = { ...x.spec.slides[1]!, kicker: "<script>x</script>" };
    const h = renderDeck(x.spec, x.data);
    expect(h).not.toContain("<script>");
    expect(h).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).toContain(`src:${LOCAL_FONT_SRC}`);
    expect(html).not.toContain("file://");
    expect(renderDeck(spec, data, { fontSrc: 'url("file:///f.ttf") format("truetype")' })).toContain('src:url("file:///f.ttf") format("truetype")');
  });
  test("methodBars: a bar, a label and a value per method, the zero line, the caption", () => {
    const svg = methodBars(
      [
        { name: "가", value: -3 },
        { name: "나", value: 2 },
      ],
      { width: 600, height: 300, unit: "%", digits: 1, caption: "단위 % · 기준 · 출처" },
    );
    expect(svg.match(/data-role="bar"/g)!.length).toBe(2);
    expect(svg.match(/data-role="value"/g)!.length).toBe(2);
    expect(svg).toContain(">−3.0</text>");
    expect(svg).toContain('data-role="zero"');
    expect(svg).toContain(">단위 % · 기준 · 출처</text>");
  });
});

describe("deck-3b: the signal board's 시나리오 line only with a scenario (team-lead 1028, DD 1028)", () => {
  const boardOf = (spec: DeckSpec) => spec.slides.findIndex((s) => s.kind === "signal-board");
  test("a scenario draws its name and word; none draws neither, and the rest of the slide is the same", () => {
    const { spec, data } = deckFixture("a");
    const i = boardOf(spec);
    expect(i).toBeGreaterThanOrEqual(0);
    const withIt = renderSlide(spec, data, spec.slides[i]!, i + 1, spec.slides.length);
    expect(withIt).toContain('<div class="sb-name t-body">시나리오</div><div class="sb-scen">B 2022 금리 인상형</div>');
    const { scenario: _drop, ...rest } = data.stages!;
    const bare = { ...data, stages: rest };
    const without = renderSlide(spec, bare, spec.slides[i]!, i + 1, spec.slides.length);
    expect(without).not.toContain("시나리오");
    expect(without).not.toContain("sb-scen");
    expect(without).toBe(withIt.replace('<div class="sb-name t-body">시나리오</div><div class="sb-scen">B 2022 금리 인상형</div>', ""));
    expect(validateDeck(spec, bare)).toEqual(validateDeck(spec, data));
  });
  test("deckStages leaves the scenario out when none is given, and keeps one that is", () => {
    const { data } = deckFixture("a");
    const c = data.stages!.conditions;
    const st = (o: { scenario?: string }) => deckStages(assessedOf(data.core11!.items, Object.fromEntries(c.escape.map((x) => [x.id, x.status])), Object.fromEntries(c.severe.map((x) => [x.id, x.status])), Object.fromEntries(c.recovery.map((x) => [x.id, x.status]))), { values: {}, sources: [], ...o });
    expect("scenario" in st({})).toBe(false);
    expect(st({ scenario: "혼합형/보류" }).scenario).toBe("혼합형/보류");
  });
});

describe("the stage cell is the 투자 screen's (DD 1704 1·2·3)", () => {
  const statuses = (cs: { id: string; status: Tri }[]) => Object.fromEntries(cs.map((c) => [c.id, c.status])) as Record<string, Tri>;
  /** the reading behind a sample, again from its grid and its conditions by quant's rules */
  const readingOf = (k: "a" | "b" | "c") => {
    const { data } = deckFixture(k);
    const c = data.stages!.conditions;
    return { data, s: assessedOf(data.core11!.items, statuses(c.escape), statuses(c.severe), statuses(c.recovery)) };
  };
  const none = () => null;
  /** readings across the rule's corners: every escape floor, a held and an open recovery */
  const corners = (): [string, Assessed][] => {
    const { data } = deckFixture("a");
    const items = data.core11!.items;
    const calm: Grid11Item[] = items.map((it) => (it.signal === "risk" ? { ...it, signal: "caution" as const } : it));
    const all = (rules: Readonly<Record<string, string>>, t: Tri) => Object.fromEntries(Object.keys(rules).map((id) => [id, t])) as Record<string, Tri>;
    const unmetA = all(ESCAPE_A_RULES, "unmet");
    const unmetD = all(ESCAPE_D_RULES, "unmet");
    const r = (o: Record<string, Tri>) => ({ ...all(RECOVERY_RULES, "unmet"), ...o });
    return [
      ["floor 1", assessedOf(calm, unmetA, unmetD, r({ R1: "met" }))],
      ["floor 2", assessedOf(items, { ...unmetA, A1: "met" }, unmetD, r({ R1: "met", R2: "met" }))],
      ["floor 3", assessedOf(items, { ...unmetA, A1: "met", A2: "met" }, { ...unmetD, D3: "met" }, r({ R2: "met", R5: "met", R6: "met" }))],
      ["floor 4", assessedOf(items, { ...unmetA, A1: "met", A2: "met" }, { ...unmetD, D1: "met", D3: "met" }, r({ R1: "met", R2: "met", R4: "met", R6: "met" }))],
      ["recovery held", assessedOf(items, { ...unmetA, A1: "met" }, { ...unmetD, D3: "met" }, r({ R1: "met", R2: "met", R4: "met", R6: "met" }))],
      ["recovery open", assessedOf(items, { ...unmetA, A1: "met" }, { ...unmetD, D5: "unknown" }, r({ R2: "met", R5: "met", R4: "unknown", R6: "unknown" }))],
      ["escape open", assessedOf(items, { ...unmetA, A1: "met", A4: "unknown" }, unmetD, r({ R2: "met", R6: "met" }))],
      ["recovery 2, R3 off", assessedOf(items, { ...unmetA, A1: "met" }, unmetD, r({ R1: "met", R2: "met", R4: "met", R5: "met", R6: "met" }))],
      ["recovery 1, D on", assessedOf(items, { ...unmetA, A1: "met" }, { ...unmetD, D3: "met" }, r({ R1: "met", R2: "met" }))],
      ["recovery 2, R3 unknown", assessedOf(items, { ...unmetA, A1: "met" }, unmetD, r({ R1: "met", R2: "met", R3: "unknown", R4: "met", R5: "met", R6: "met" }))],
    ];
  };

  test("heads, gauges and next lines are escapeHead, recoveryHead, gaugesOf and nextLines, word for word, at every corner", () => {
    const seen = new Set<string>();
    for (const [name, s] of [...corners(), ...(["a", "b", "c"] as const).map((k) => [k, readingOf(k).s] as [string, Assessed])]) {
      const st = deckStages(s, { values: {}, scenario: "B 둔화", sources: [] });
      const [eh, rh] = [escapeHead(s, none), recoveryHead(s, none)];
      expect([name, st.escape.head]).toEqual([name, { text: eh.text, ...(eh.name ? { name: eh.name } : {}), ...(eh.pending ? { pending: eh.pending } : {}) }]);
      expect([name, st.recovery.head]).toEqual([name, { text: rh.text, ...(rh.name ? { name: rh.name } : {}), ...(rh.pending ? { pending: rh.pending } : {}) }]);
      expect([name, st.next]).toEqual([name, nextLines(s)]);
      const g = gaugesOf(s);
      expect([st.escape.gauges.a.met, st.escape.gauges.a.unknown, st.escape.gauges.d.met, st.escape.gauges.d.unknown, st.recovery.gauge.met, st.recovery.gauge.unknown]).toEqual([g[0]!.met, g[0]!.unknown, g[1]!.met, g[1]!.unknown, g[2]!.met, g[2]!.unknown]);
      seen.add(eh.text.replace(/\d/g, "n")).add(rh.text.replace(/\d/g, "n")).add(String(st.next.escape == null)).add(String(st.next.recovery == null));
    }
    // the corners reach every kind of head and both a line and none
    expect([...seen].sort()).toEqual(["false", "true", "탈출 n단계", "탈출 최소 n단계", "회복 n단계", "회복 최소 n단계", "회복 단계 미확정", "회복 판정 보류"].sort());
  });

  test("a note may name what its next line's clauses need: n개 더 → that gauge's unmet, 심각 신호 n개 덜 → the met D's, R3 켜짐 → R3", () => {
    const by = Object.fromEntries(corners());
    const ids = (name: string, which: "escape" | "recovery") => noteIdsFor(nextLines(by[name]!)[which], gaugesOf(by[name]!));
    expect(nextLines(by["floor 1"]!).escape).toContain("핵심 위험 지표");
    expect(ids("floor 1", "escape")).toEqual([]);
    expect(nextLines(by["floor 2"]!).escape).toContain("악화 신호");
    expect(ids("floor 2", "escape")).toEqual(["A2", "A3", "A4", "A5", "A6", "A7", "A8"]);
    expect(nextLines(by["floor 3"]!).escape).toContain("심각 신호");
    expect(ids("floor 3", "escape")).toEqual(["D1", "D2", "D4", "D5"]);
    expect(nextLines(by["floor 4"]!).escape).toBeNull();
    expect(ids("floor 4", "escape")).toEqual([]);
    expect(nextLines(by["floor 2"]!).recovery).toBe("회복 2단계까지: 회복 신호 2개 더");
    expect(ids("floor 2", "recovery")).toEqual(["R3", "R4", "R5", "R6"]);
    // 덜: the met severe signals are the ones that must go off; with 더 beside it, both
    expect(nextLines(by["recovery 1, D on"]!).recovery).toBe("회복 2단계까지: 회복 신호 2개 더, 심각 신호 1개 덜");
    expect(ids("recovery 1, D on", "recovery")).toEqual(["R3", "R4", "R5", "R6", "D3"]);
    expect(nextLines(by["recovery held"]!).recovery).toBe("회복 2단계까지: 심각 신호 1개 덜");
    expect(ids("recovery held", "recovery")).toEqual(["D3"]);
    // R3 켜짐 names R3 alone
    expect(nextLines(by["recovery 2, R3 off"]!).recovery).toBe("회복 3단계까지: R3 켜짐");
    expect(ids("recovery 2, R3 off", "recovery")).toEqual(["R3"]);
    // ... unless R3 is unknown: the line is the same, the note names nothing
    expect(nextLines(by["recovery 2, R3 unknown"]!).recovery).toBe("회복 3단계까지: R3 켜짐");
    expect(ids("recovery 2, R3 unknown", "recovery")).toEqual([]);
    // an unknown condition is never one to name
    expect(ids("escape open", "escape")).toEqual(["A2", "A3", "A5", "A6", "A7", "A8"]);
    // what a note may name is cut to the rows its slide draws (team-lead 1456, B2-rows): no D on either slide
    const drawn = (name: string) => deckStages(by[name]!, { values: {}, sources: [] }).noteIds;
    expect(drawn("floor 2")).toEqual({ escape: ["A2", "A3", "A4", "A5", "A6", "A7", "A8"], recovery: ["R3", "R4", "R5", "R6"] });
    expect(drawn("floor 3").escape).toEqual([]);
    expect(drawn("recovery 1, D on").recovery).toEqual(["R3", "R4", "R5", "R6"]);
    expect(drawn("recovery held").recovery).toEqual([]);
  });

  test("the samples tell the stories the rules allow: (a) 2단계 경계, (b) 최소 2단계 and why, (c) 3단계 방어 준비", () => {
    const st = (k: "a" | "b" | "c") => deckFixture(k).data.stages!;
    expect([st("a").escape.head, st("a").recovery.head, st("a").next]).toEqual([
      { text: "탈출 2단계", name: "경계" },
      { text: "회복 1단계", name: "바닥 탐색" },
      { escape: "탈출 3단계까지: 악화 신호 1개 더", recovery: "회복 2단계까지: 회복 신호 1개 더" },
    ]);
    expect([st("b").escape.head, st("b").recovery.head, st("b").next.escape]).toEqual([
      { text: "탈출 최소 2단계", pending: "오늘 지표 2개를 받지 못해서 3단계 여부는 아직 몰라요." },
      { text: "회복 1단계", name: "바닥 탐색" },
      "탈출 3단계까지: 악화 신호 1개 더",
    ]);
    expect([st("c").escape.head, st("c").next.escape, st("c").moved]).toEqual([{ text: "탈출 3단계", name: "방어 준비" }, "탈출 4단계까지: 심각 신호 1개 더", "탈출 2 → 3단계"]);
    expect([st("a").moved, st("b").moved]).toEqual([undefined, undefined]);
    for (const k of ["a", "b", "c"] as const) {
      const { data, s } = readingOf(k);
      expect(data.stages!.next).toEqual(nextLines(s));
      expect(data.words!.escape_label).toBe([data.stages!.escape.head.text, data.stages!.escape.head.name].filter(Boolean).join(" "));
    }
  });

  test("the moved line is the 투자 screen's: stageChanges between the reading before and this one, word for word (DD 2236)", () => {
    const quiet = () => null;
    const heads = (x: Assessed) => ({ escape: escapeHead(x, quiet), recovery: recoveryHead(x, quiet) });
    const all: [string, Assessed][] = [...corners(), ...(["a", "b", "c"] as const).map((k) => [k, readingOf(k).s] as [string, Assessed])];
    const said = new Set<string>();
    for (const [pn, prev] of all)
      for (const [nn, now] of all) {
        const want = stageChanges(heads(prev), heads(now));
        const got = deckStages(now, { values: {}, scenario: "", sources: [], before: prev }).moved;
        expect([pn, nn, got]).toEqual([pn, nn, want.length ? want.join(" · ") : undefined]);
        if (got) said.add(got);
      }
    // the shapes the rule has: a stage up, a floor, a stage word, both kinds at once
    expect(said).toContain("탈출 2 → 3단계");
    expect([...said].some((x) => x.includes("→ 탈출 최소 2단계"))).toBe(true);
    expect([...said].some((x) => x.includes("회복 판정 보류"))).toBe(true);
    expect([...said].some((x) => x.includes(" · "))).toBe(true);
    // never the deck's old form for a stage up ("탈출 2단계 → 3단계")
    expect([...said].filter((x) => /탈출 \d단계 → \d단계/.test(x))).toEqual([]);
    // no reading before, or the same one: no line
    const { s: c } = readingOf("c");
    expect([deckStages(c, { values: {}, scenario: "", sources: [] }).moved, deckStages(c, { values: {}, scenario: "", sources: [], before: c }).moved]).toEqual([undefined, undefined]);
    // the 투자 screen's judged line takes its words from the same function (stagesView), and moved() has no other caller
    const src = readFileSync(join(import.meta.dir, "../src/invest/stages.ts"), "utf8");
    expect(src.split("const changes = stageChanges(p, { escape, recovery });").length).toBe(2);
    expect(src.match(/\bmoved\(/g)!.length).toBe(3);
  });

  test("a head's pending line is the server's for the same missing inputs, each reason in its own words (DD 1704 2, lead 2246)", () => {
    const { data, s } = readingOf("b");
    const opts = { values: {}, scenario: "B 둔화", sources: [] };
    // (b): the inputs behind A4 and A6 (core CPI, CAPEX) did not come today, as the fixture passes them
    const today = new Set<InputKey>(["coreCpiMoM", "capex"]);
    const fixtureMissing = (k: InputKey): Missing => (today.has(k) ? "today" : null);
    const eh = escapeHead(s, fixtureMissing);
    expect(eh.pending).toBe("오늘 지표 2개를 받지 못해서 3단계 여부는 아직 몰라요.");
    expect(data.stages!.escape.head).toEqual({ text: eh.text, pending: eh.pending });
    // an open condition with no reason given reads as not come today (the server's rule): the words a call without
    // reasons gets, which every other reason must not fall back to
    const bare = deckStages(s, opts).escape.head.pending;
    expect(bare).toBe(escapeHead(s, none).pending!);
    const cases: [string, (k: InputKey) => Missing, string][] = [
      ["nowhere yet", (k) => (today.has(k) ? "none" : null), "지표 2개 값이 없어서 3단계 여부는 아직 몰라요."],
      ["one of each", (k) => (k === "capex" ? "none" : k === "coreCpiMoM" ? "today" : null), "지표 1개 값이 없고 오늘 1개를 받지 못해서 3단계 여부는 아직 몰라요."],
      ["토스증권 not connected", (k) => (today.has(k) ? "connect" : null), "지표 2개 값이 없어서 3단계 여부는 아직 몰라요."],
    ];
    for (const [name, m, want] of cases) {
      const st = deckStages(s, { ...opts, missing: m });
      expect([name, st.escape.head.pending]).toEqual([name, escapeHead(s, m).pending]);
      expect([name, st.escape.head.pending]).toEqual([name, want]);
      expect([name, st.escape.head.pending === bare]).toEqual([name, false]);
    }
    // the recovery head too: an open recovery (R4 and R6 unknown), its inputs nowhere yet → the quiet words
    const open = corners().find(([n]) => n === "recovery open")![1];
    const quiet = (k: InputKey): Missing => (k === "breadth200" || k === "foreignKospi" || k === "kospi" || k === "nfci" ? "none" : null);
    const rh = recoveryHead(open, quiet);
    expect(rh.pending).toMatch(/^지표 \d개 값이 없어서 회복 단계는 아직 몰라요\.$/);
    expect(deckStages(open, { ...opts, missing: quiet }).recovery.head.pending).toBe(rh.pending!);
    expect(deckStages(open, opts).recovery.head.pending).toBe(recoveryHead(open, none).pending!);
    expect(rh.pending).not.toBe(recoveryHead(open, none).pending);
    // nothing open: no pending line, reasons or none
    const { s: a } = readingOf("a");
    for (const m of [undefined, quiet, fixtureMissing]) {
      const st = deckStages(a, { ...opts, ...(m ? { missing: m } : {}) });
      expect([st.escape.head.pending, st.recovery.head.pending]).toEqual([undefined, undefined]);
    }
  });

  test("each sample's values agree with their statuses and figures, and its headlines' counts with the gauges (DD 1704 1)", () => {
    const COUNT: Record<string, number> = { 하나: 1, 둘: 2, 셋: 3, 넷: 4, 다섯: 5 };
    const word = (h: string) => COUNT[Object.keys(COUNT).find((w) => h.includes(w)) ?? ""];
    for (const k of ["a", "b", "c"] as const) {
      const { spec, data } = deckFixture(k);
      const st = data.stages!;
      const all = [...st.conditions.escape, ...st.conditions.severe, ...st.conditions.recovery];
      // DD 2236: a known condition's value never says there is none; an unknown one shows only its known part, else
      // nothing, and never 자료 없음 (its status cell says 확인 불가 once)
      for (const c of all) {
        if (c.status !== "unknown") expect([k, c.id, /확인 불가|자료 없음/.test(c.value)]).toEqual([k, c.id, false]);
        else expect([k, c.id, /^\s*(확인 불가|자료 없음)\s*$/.test(c.value), c.value.includes("자료 없음")]).toEqual([k, c.id, false, false]);
      }
      // every VIX the conditions name is the VIX figure
      for (const c of all.filter((x) => x.value.includes("VIX"))) expect([k, c.id, c.value.startsWith(`VIX ${figureText(data.figures.vix!)}`)]).toEqual([k, c.id, true]);
      // the gauges count the statuses
      const n = (cs: typeof all, t: Tri) => cs.filter((c) => c.status === t).length;
      expect([st.escape.gauges.a.met, st.escape.gauges.a.unknown, st.escape.gauges.d.met, st.escape.gauges.d.unknown, st.recovery.gauge.met, st.recovery.gauge.unknown]).toEqual([
        n(st.conditions.escape, "met"), n(st.conditions.escape, "unknown"), n(st.conditions.severe, "met"), n(st.conditions.severe, "unknown"), n(st.conditions.recovery, "met"), n(st.conditions.recovery, "unknown"),
      ]);
      // a headline that counts signals counts what the gauge shows
      for (const g of spec.slides.filter((x): x is Extract<Slide, { kind: "gauges" }> => x.kind === "gauges")) {
        const met = g.focus === "recovery" ? st.recovery.gauge.met : st.escape.gauges.a.met;
        if (word(g.headline) != null) expect([k, g.headline, word(g.headline)]).toEqual([k, g.headline, met]);
      }
      const grid = spec.slides.find((x) => x.kind === "grid11")!;
      const items = data.core11!.items;
      const cnt = (sig: string) => items.filter((i) => i.signal === sig).length;
      const said = [...grid.headline.matchAll(/(위험|경계|확인 불가) (하나|둘|셋|넷|다섯)/g)].map((m) => [m[1], COUNT[m[2]!]]);
      expect(said.length).toBeGreaterThan(0);
      for (const [what, num] of said) expect([k, what, num]).toEqual([k, what, cnt(what === "위험" ? "risk" : what === "경계" ? "caution" : "unknown")]);
    }
  });

  test("a gauges note naming a met, an unknown or another group's condition goes back (B2-note); the samples' notes pass", () => {
    const note = (k: "a" | "b" | "c", n: number, text: string) => {
      const x = withSlide(n, (s) => ({ ...s, note: text }) as Slide, k);
      return validateDeck(x.spec, x.data).filter((f) => f.rule === "B2-note").map((f) => f.what);
    };
    // slide 11 shows the escape conditions, slide 12 the recovery ones; a row the slide does not draw is B2-rows' alone
    expect(note("c", 11, "다음으로 켜질 수 있는 것은 D1과 D2예요.")).toEqual([]);
    const d12 = withSlide(11, (s) => ({ ...s, note: "다음으로 켜질 수 있는 것은 D1과 D2예요." }) as Slide, "c");
    expect(validateDeck(d12.spec, d12.data).map((f) => `${f.rule} ${f.what}`)).toEqual(["B2-rows note: 이 장에 없는 줄 D1(이 장은 A1–A8)", "B2-rows note: 이 장에 없는 줄 D2(이 장은 A1–A8)"]);
    expect(note("c", 11, "다음으로 켜질 수 있는 것은 A4와 A5예요.")).toEqual([
      // team-lead 1137 3: what to do, and which ids this slide's note may name (none here: the next line counts D rows)
      "note의 A4는 다음 단계가 세는 조건이 아니에요(탈출 4단계까지: 심각 신호 1개 더). 빼요. 이 장의 note는 조건 id 없이 써요",
      "note의 A5는 다음 단계가 세는 조건이 아니에요(탈출 4단계까지: 심각 신호 1개 더). 빼요. 이 장의 note는 조건 id 없이 써요",
    ]);
    expect(note("b", 11, "A4가 켜질 수 있어요.")).toEqual(["note의 A4는 확인 불가라서 부르지 않아요. 빼요. 이 장의 note가 부를 수 있는 조건은 A2·A3·A5·A7·A8이에요"]);
    const metR = deckFixture("a").data.stages!.conditions.recovery.find((c) => c.status === "met")!.id;
    expect(metR).toBe("R2");
    expect(note("a", 12, "R2 켜짐을 봐요.")).toEqual(["note의 R2는 이미 충족이에요. 빼요. 이 장의 note가 부를 수 있는 조건은 R1·R3·R4예요"]);
    // real-1's note word for word (fixture c is its shape): the range's two ends each go back with what to do; the
    // particle after an id reads the digit (A1은, A8은; A4는)
    expect(note("c", 11, "A1부터 A8까지의 조건을 그대로 봐요.")).toEqual([
      "note의 A1은 이미 충족이에요. 빼요. 이 장의 note는 조건 id 없이 써요",
      "note의 A8은 다음 단계가 세는 조건이 아니에요(탈출 4단계까지: 심각 신호 1개 더). 빼요. 이 장의 note는 조건 id 없이 써요",
    ]);
    expect(note("b", 11, "A1부터 A3까지 봐요.")).toEqual(["note의 A1은 이미 충족이에요. 빼요. 이 장의 note가 부를 수 있는 조건은 A2·A3·A5·A7·A8이에요"]);
    // a row the slide does not draw is B2-rows' alone (team-lead 1456): D on either slide, even the D3 (c)'s recovery
    // line asks to go off, and R7
    const rows = (k: "a" | "b" | "c", n: number, text: string) => {
      const x = withSlide(n, (s) => ({ ...s, note: text }) as Slide, k);
      return validateDeck(x.spec, x.data).filter((f) => f.rule === "B2-rows" || f.rule === "B2-note").map((f) => `${f.rule} ${f.what}`);
    };
    expect(rows("c", 11, "D3가 이미 켜졌어요.")).toEqual(["B2-rows note: 이 장에 없는 줄 D3(이 장은 A1–A8)"]);
    expect(rows("a", 12, "D1이 꺼져야 해요.")).toEqual(["B2-rows note: 이 장에 없는 줄 D1(이 장은 R1–R6)"]);
    expect(deckFixture("c").data.stages!.next.recovery).toBe("회복 2단계까지: 회복 신호 1개 더, 심각 신호 1개 덜");
    expect(rows("c", 12, "D3가 꺼져야 2단계가 돼요.")).toEqual(["B2-rows note: 이 장에 없는 줄 D3(이 장은 R1–R6)"]);
    expect(rows("a", 12, "R7이 켜지면 바뀌어요.")).toEqual(["B2-rows note: 이 장에 없는 줄 R7(이 장은 R1–R6)"]);
    // in A12 and DA3 no id stands alone for B2-note; B2-rows reads A12 as a row this slide does not draw
    expect(note("a", 12, "A12, DA3는 조건 id가 아니에요.")).toEqual([]);
    // no next line: no condition to name
    const s4 = deckStages(corners().find(([n]) => n === "floor 4")![1], { values: {}, scenario: "", sources: [] });
    expect(noteNames("A3가 켜지면 바뀌어요.", "escape", s4)).toEqual(["다음 단계 줄이 없어서 note가 조건(A3)을 부르지 않아요. 빼요. 이 장의 note는 조건 id 없이 써요"]);
    // a severe slide draws the D rows while (a)'s next line counts A rows: no id this slide draws may be offered (an A id
    // would be B2-rows' on it), so its note goes without one
    expect(noteNames("D1이 켜질 수 있어요.", "severe", deckFixture("a").data.stages!)).toEqual(["note의 D1은 다음 단계가 세는 조건이 아니에요(탈출 3단계까지: 악화 신호 1개 더). 빼요. 이 장의 note는 조건 id 없이 써요"]);
  });

  test("a gauges headline names no condition id, a drawn one either: one B2-note per headline, not B2-rows too (DD 1944, team-lead 1735 1-4; real-2: A1부터 A8까지의 조건)", () => {
    const head = (kind: "a" | "c", focus: string, headline: string) => {
      const { spec, data } = deckFixture(kind);
      const i = spec.slides.findIndex((x) => x.kind === "gauges" && (x as { focus?: string }).focus === focus);
      (spec.slides[i] as { headline: string }).headline = headline;
      return validateDeck(spec, data).filter((f) => f.rule === "B2-note" || f.rule === "B2-rows").map((f) => `${f.n === i + 1 ? "this" : f.n} ${f.rule} ${f.what}`);
    };
    expect(head("a", "escape", "A1부터 A8까지의 조건")).toEqual(["this B2-note headline에는 조건 id를 쓰지 않아요(A1, A8). 빼요"]);
    expect(head("a", "recovery", "회복 신호 R1–R6 중 둘")).toEqual(["this B2-note headline에는 조건 id를 쓰지 않아요(R1–R6). 빼요"]);
    // a row the slide does not draw: still B2-note's alone
    expect(head("c", "escape", "D3가 켜졌어요")).toEqual(["this B2-note headline에는 조건 id를 쓰지 않아요(D3). 빼요"]);
    expect(head("a", "escape", "악화 신호를 하나씩 봐요")).toEqual([]);
  });
  test("a particle right after a filled {ref} agrees with the text's last syllable when that is Hangul; a number, % or Latin end keeps the model's (team-lead 1443 a)", () => {
    const words = { a: "방어 준비", b: "위험", c: "서울", d: "회복 최소 1단계" };
    const figs = { n: { value: 2, format: "count", unit: "개" }, k: { value: 5906, format: "index", digits: 2 }, p: { value: 3.6, format: "spread", digits: 1 } } as never as Record<string, Parameters<typeof figureText>[0]>;
    const f = (t: string) => fill(t, figs, words).plain;
    expect(f("{a}과 {b}와")).toBe("방어 준비와 위험과");
    expect(f("{a}이 {b}가")).toBe("방어 준비가 위험이");
    expect(f("{a}은 {b}는")).toBe("방어 준비는 위험은");
    expect(f("{a}을 {b}를")).toBe("방어 준비를 위험을");
    expect(f("{a}이에요. {b}예요.")).toBe("방어 준비예요. 위험이에요.");
    expect(f("{a}으로 {b}로 {c}으로")).toBe("방어 준비로 위험으로 서울로");
    expect(f("{d}이에요")).toBe("회복 최소 1단계예요");
    // a count ends in its Hangul unit: 2개
    expect(f("{n}이에요, {n}은")).toBe("2개예요, 2개는");
    // a digit or Latin end is read more than one way: kept
    const k = figureText(figs.k!);
    const p = figureText(figs.p!);
    expect([/\d$/.test(k), /[A-Za-z]$/.test(p)]).toEqual([true, true]);
    expect(f("{k}가 {p}이 {k}로")).toBe(`${k}가 ${p}이 ${k}로`);
    // the copula forms, longest first (DD 1455): 5개라, never 5개가라
    const unk = { ...figs, u: { value: 5, format: "count", unit: "개" } } as never as typeof figs;
    expect(fill("확인 불가가 {u}이라 여지가 커요", unk, words).plain).toBe("확인 불가가 5개라 여지가 커요");
    expect(f("{a}이라서 {a}이고 {b}고 {a}이나 {b}며 {a}이면 {a}이었어요 {b}였어요")).toBe("방어 준비라서 방어 준비고 위험이고 방어 준비나 위험이며 방어 준비면 방어 준비였어요 위험이었어요");
    // a one-letter particle only standing alone: 과의, 이번, 이랑 are kept as written
    expect(f("{a}과의 {a}이번 {a}이랑")).toBe("방어 준비과의 방어 준비이번 방어 준비이랑");
    expect([particleAt("이라서"), particleAt("이번"), particleAt("이 넘어요"), particleAt("으로는"), particleAt("가요"), particleAt("")]).toEqual(["이라", null, "이", "으로", null, null]);
    // the drawn html takes it as the plain text does, outside the figure
    expect(fill("{a}과 {b}", figs, words).html).toBe('<span class="fig" data-ref="a">방어 준비</span>와 <span class="fig" data-ref="b">위험</span>');
    expect(fill("{zz}과", figs, words).plain).toBe("{zz}과");
    // each pair both ways
    for (const [x, y] of JOSA) expect([x, y, josa("위험", y), josa("준비", x)]).toEqual([x, y, x === "으로" ? "으로" : x, y]);
    expect([josa("서울", "으로"), josa("서울", "로"), josa("서울", "와")]).toEqual(["로", "로", "과"]);
  });

  test("whatever validateDeck passes renders: each field of each fixture slide deleted in turn is a fail or still draws; a missing text says so, a bare-number cell is a fail (real-3)", () => {
    const paths = (o: unknown, pre: (string | number)[] = []): (string | number)[][] =>
      o === null || typeof o !== "object" ? [] : Object.keys(o).flatMap((k) => { const key = Array.isArray(o) ? Number(k) : k; return [[...pre, key], ...paths((o as Record<string, unknown>)[k], [...pre, key])]; });
    const without = (o: Slide, p: (string | number)[]): Slide => {
      const c = structuredClone(o) as unknown as Record<string | number, unknown>;
      let t = c;
      for (const k of p.slice(0, -1)) t = t[k] as Record<string | number, unknown>;
      const last = p.at(-1)!;
      if (Array.isArray(t)) t.splice(last as number, 1);
      else delete t[last];
      return c as unknown as Slide;
    };
    let tried = 0;
    let passed = 0;
    const holes: string[] = [];
    for (const k of ["a", "b", "c"] as const) {
      const { spec, data } = deckFixture(k);
      for (const [i, s] of spec.slides.entries()) {
        for (const p of paths(s)) {
          if (p[0] === "kind") continue;
          tried++;
          const s2 = without(s, p);
          const sp = { ...spec, slides: spec.slides.map((x, j) => (j === i ? s2 : x)) };
          let fails: DeckFail[];
          try {
            fails = validateDeck(sp, data);
          } catch (e) {
            holes.push(`${k} ${i + 1} ${p.join(".")}: validateDeck threw ${(e as Error).message}`);
            continue;
          }
          if (fails.length) continue;
          passed++;
          try {
            renderSlide(sp, data, s2, i + 1, sp.slides.length);
          } catch (e) {
            holes.push(`${k} ${i + 1} ${p.join(".")}: ${(e as Error).message}`);
          }
        }
      }
    }
    expect(holes).toEqual([]);
    expect(tried).toBeGreaterThan(1400);
    expect(passed).toBeGreaterThan(50);
    // real-3's case and a cell: the fail names the field
    const { spec, data } = deckFixture("a");
    const at = spec.slides.findIndex((x) => x.kind === "signal-board");
    const { note: _n, ...bare } = spec.slides[at] as Slide & { note: string };
    const noNote = { ...spec, slides: spec.slides.map((x, j) => (j === at ? (bare as Slide) : x)) };
    expect(validateDeck(noNote, data).map((f) => `${f.n} ${f.rule} ${f.what}`)).toEqual([`${at + 1} schema note가 비었어요`]);
    // DD 1810 V15: an empty note and one of spaces alone are each that one fail
    for (const note of ["", "   "]) {
      const blank = { ...spec, slides: spec.slides.map((x, j) => (j === at ? ({ ...x, note } as Slide) : x)) };
      expect(validateDeck(blank, data).map((f) => `${f.n} ${f.rule} ${f.what}`)).toEqual([`${at + 1} schema note가 비었어요`]);
    }
    const ti = spec.slides.findIndex((x) => x.kind === "table");
    const t = spec.slides[ti] as TableSlide;
    const key = t.columns[1]!.key;
    const num = { ...spec, slides: spec.slides.map((x, j) => (j === ti ? ({ ...t, rows: [{ ...t.rows[0]!, [key]: 5 as unknown as string }, ...t.rows.slice(1)] } as Slide) : x)) };
    expect(validateDeck(num, data).map((f) => `${f.n} ${f.rule} ${f.what}`)).toEqual([`${ti + 1} schema rows[0].${key}는 글로 써요`]);
    // every field of every fixture slide, deleted in turn: 4.3 s alone, so the 5 s default timed out once under load (lead 1838)
  }, 30_000);

  test("no direction word on a zero: R2's narrowing that rounds to 0.00 is 같음; the signed lines drop the sign on a zero (DD 1455, team-lead 1456)", () => {
    const r2 = (off: number) => conditionFigureText("R2", { hy: 3.6, offHigh20: off, fromLow: 0.6 });
    expect(r2(0)).toBe("3.60%p · 20거래일 최고와 같음 · 6개월 최저보다 +0.60%p");
    expect([r2(0.004), r2(-0.004)]).toEqual([r2(0), r2(0)]);
    expect(r2(0.005)).toBe("3.60%p · 20거래일 최고보다 0.01%p 좁음 · 6개월 최저보다 +0.60%p");
    expect(r2(0.5)).toBe("3.60%p · 20거래일 최고보다 0.50%p 좁음 · 6개월 최저보다 +0.60%p");
    expect(conditionFigureText("R2", { hy: 3.6, fromLow: 0.6 })).toBe("3.60%p · 6개월 최저보다 +0.60%p");
    // the other lines: a zero has no sign (pct, pp) and no direction word
    expect(conditionFigureText("A1", { hy: 3.6, fromLow: 0 })).toBe("3.60%p · 6개월 최저보다 0.00%p");
    expect(conditionFigureText("D3", { ma50: 5000, ma200: 5000, dev200: 0 })).toBe("50일선 5,000.00 · 200일선 5,000.00 · 200일선보다 0.00%");
    expect(conditionFigureText("A8", { kospi: 2500, ma200: 2500, usdkrw1m: 0 })).toBe("코스피 2,500.00 · 200일선 2,500.00 · 원/달러 1개월 0.0%");
    expect(conditionFigureText("R6", { foreignBuyRun: 0, foreignSellRun: 0, kospi: 2500 })).toBe("코스피 2,500.00");
  });

  test("a number and the 이상|이하|미만|초과 after it stay on one line: the space between them does not break (DD 1606)", () => {
    const nb = (s: string) => s.replace(/ /g, "\u00a0");
    expect(ruleHtml(`R2 ${CONDITION_TEXT.R2}`)).toBe(`<span class="half">R2 하이일드 스프레드가 20거래일 최고보다 ${nb("0.5%p 이상")} 좁아짐,</span> <span class="half">또는 6개월 최저보다 넓어진 폭이 ${nb("0.5%p 미만")}</span>`);
    // every bound in the condition lines is tied, and only those: a number before it, its unit with it
    const tied = Object.values(CONDITION_TEXT).flatMap((t) => tieBounds(t).match(/\S*\u00a0\S*(?:\u00a0\S*)?/g) ?? []);
    expect(tied.map((t) => t.replace(/\u00a0/g, "_"))).toEqual([
      "3.5%p_이상,", "1.0%p_이상", "25_이상", "0.3%_이상", "5%_초과", "2곳_이상", "20%_미만", "0.3_이상,", "25만_건_이상", "5%_이상",
      "4.0%p_이상,", "1.5%p_이상", "30_이상", "5%_이상", "0.5_이상", "0_이상", "25_미만", "0.5%p_이상", "0.5%p_미만", "60%_이상", "0.2%_이하",
    ]);
    // no number, no tie; a bound inside a word is no bound
    expect(tieBounds("기준금리 상단 이하")).toBe("기준금리 상단 이하");
    expect(tieBounds("5 이상하다")).toBe("5 이상하다");
    // a line with no 또는 is tied too
    expect(ruleHtml(`A2 ${CONDITION_TEXT.A2}`)).toBe(`A2 VIX 종가 ${nb("25 이상")} 2거래일 연속`);
  });

  test("a row of two conditions breaks only before 또는: each half its own inline box, a wide half folding inside it; the column wraps pretty (DD 1419, 1455)", () => {
    // (the bounds' no-break spaces shown as spaces here; the test above holds them)
    const sp = (s: string) => s.replace(/\u00a0/g, " ");
    expect(sp(ruleHtml(`A7 ${CONDITION_TEXT.A7}`))).toBe('<span class="half">A7 삼의 법칙 0.3 이상,</span> <span class="half">또는 실업수당 4주 평균 25만 건 이상</span>');
    expect(sp(ruleHtml(`R2 ${CONDITION_TEXT.R2}`))).toBe('<span class="half">R2 하이일드 스프레드가 20거래일 최고보다 0.5%p 이상 좁아짐,</span> <span class="half">또는 6개월 최저보다 넓어진 폭이 0.5%p 미만</span>');
    expect(sp(ruleHtml(`A2 ${CONDITION_TEXT.A2}`))).toBe("A2 VIX 종가 25 이상 2거래일 연속");
    expect(ruleHtml("A9 <b>, 또는 </b>")).toBe('<span class="half">A9 &lt;b&gt;,</span> <span class="half">또는 &lt;/b&gt;</span>');
    const css = deckCss(LOCAL_FONT_SRC);
    expect(css).toContain(".gg-list .cond .rule{text-wrap:pretty}");
    expect(css).toContain(".cond .rule .half{display:inline-block}");
    expect(css).not.toContain("white-space:nowrap}\n.cond .rule .half");
    // the samples' gauges pages: every row with ", 또는 " is in two halves, and only those
    for (const k of ["a", "b", "c"] as const) {
      const { spec, data } = deckFixture(k);
      for (const [i, s] of spec.slides.entries()) {
        if (s.kind !== "gauges") continue;
        const html = renderSlide(spec, data, s, i + 1, spec.slides.length);
        const rows = [...html.matchAll(/<span class="rule t-table">(.*?)<\/span><span class="val/g)].map((m) => m[1]!);
        expect(rows.length).toBeGreaterThan(0);
        for (const r of rows) {
          const text = r.replace(/<[^>]+>/g, "");
          expect([k, i + 1, text.slice(0, 2), r.split('class="half"').length - 1]).toEqual([k, i + 1, text.slice(0, 2), text.includes(", 또는 ") ? 2 : 0]);
        }
      }
    }
  });

  test("a condition as drawn: the 투자 screen's line (DD 1345, team-lead 1345) and the server's value; an unknown one shows its known part or nothing (DD 2236)", () => {
    const { s } = readingOf("b");
    const plain = (r: string) => r.replace(/\*\*|`/g, "");
    const RULES: Record<string, string> = { ...ESCAPE_A_RULES, ...ESCAPE_D_RULES, ...RECOVERY_RULES };
    const bare = deckStages(s, { values: {}, scenario: "", sources: [] });
    const all = [...bare.conditions.escape, ...bare.conditions.severe, ...bare.conditions.recovery];
    expect(all.map((c) => c.id)).toEqual(Object.keys(RULES));
    expect(all.filter((c) => c.status === "unknown").length).toBeGreaterThan(0);
    for (const c of all) {
      // one wording for the app and the deck: the screen's table has every id quant has, and the deck draws it
      expect([c.id, c.rule]).toEqual([c.id, CONDITION_TEXT[c.id]!]);
      expect([c.id, c.rule === plain(RULES[c.id]!)]).toEqual([c.id, false]);
      expect([c.id, /\*\*|`/.test(c.rule)]).toEqual([c.id, false]);
      expect([c.id, c.value]).toEqual([c.id, ""]);
    }
    expect(Object.keys(CONDITION_TEXT).sort()).toEqual(Object.keys(RULES).sort());
    // (b): A4 and A6 are unknown, A1 met. A value that only says there is none is dropped for an unknown condition; its
    // known part stays; a known condition keeps what the server gave
    const ab = (values: Record<string, string>) => {
      const e = deckStages(s, { values, scenario: "", sources: [] }).conditions.escape;
      return [e[0]!, e[3]!, e[5]!].map((c) => [c.id, c.status, c.value]);
    };
    expect(ab({ A1: "3.76%p", A4: "자료 없음", A6: " 확인 불가 " })).toEqual([["A1", "met", "3.76%p"], ["A4", "unknown", ""], ["A6", "unknown", ""]]);
    expect(ab({ A4: "확인 불가", A6: "CAPEX 가이던스 확인 불가" })).toEqual([["A1", "met", ""], ["A4", "unknown", ""], ["A6", "unknown", "CAPEX 가이던스 확인 불가"]]);
    // dropped only where the status cell already says it: a met condition keeps the server's words, contradiction and all
    expect(ab({ A1: "확인 불가" })[0]).toEqual(["A1", "met", "확인 불가"]);
    // the drawn page: (b)'s stage pages show no 자료 없음, and A4's value cell is empty
    const pb = pages(renderDeck(deckFixture("b").spec, deckFixture("b").data)).filter((p) => p.kind === "gauges");
    expect(pb.length).toBeGreaterThan(0);
    for (const p of pb) expect(p.html).not.toContain("자료 없음");
    const a4 = pb.map((p) => p.html.match(/<div class="cond" data-cond="A4">[\s\S]*?<span class="val t-table">([\s\S]*?)<\/span><\/div>/)).find(Boolean);
    expect(a4?.[1]).toBe("");
  });
  test("an unknown grid11 cell or short-cover criterion draws no value or as of that only says there is none (DD 0301 1)", () => {
    // the rule, one copy (the stage conditions above use it too): only an unknown place, only a text that says nothing else
    expect([unknownText(true, "확인 불가"), unknownText(true, " 자료 없음 "), unknownText(true, "근원 CPI 확인 불가"), unknownText(false, "자료 없음"), unknownText(true, "")]).toEqual(["", "", "근원 CPI 확인 불가", "자료 없음", ""]);
    const { spec, data } = deckFixture("b");
    // the input keeps the words (the fixtures are the deck's input, and a producer may send them: DD 0301 1)
    const items = data.core11!.items;
    expect(items.filter((i) => i.signal === "unknown").map((i) => [i.no, i.value, i.asOf])).toEqual([[6, "확인 불가", "자료 없음"], [10, "확인 불가", "자료 없음"], [11, "확인 불가", "자료 없음"]]);
    const ps = pages(renderDeck(spec, data));
    // grid11: each cell's name, value, basis and as of as drawn; an unknown cell keeps its name and basis, its value and as
    // of rows are empty; a known cell draws what it was given
    const grid = ps.find((p) => p.kind === "grid11")!;
    const role = (cell: string, r: string) => textOf(cell.match(new RegExp(`data-role="${r}">([^<]*)</text>`))?.[1] ?? "(none)");
    const cells = grid.html.split('<g data-no="').slice(1, 12).map((x) => [Number(x.slice(0, x.indexOf('"'))), role(x, "name"), role(x, "value"), role(x, "basis"), role(x, "as-of")]);
    expect(cells).toEqual(items.map((i) => (i.signal === "unknown" ? [i.no, i.name, "", i.basis, ""] : [i.no, i.name, i.value, i.basis, i.asOf])));
    expect(textOf(grid.html)).not.toContain("자료 없음");
    // the short-cover criteria on both flows pages: the unknown one's value cell is empty, the others say theirs
    const fl = ps.filter((p) => p.kind === "flows");
    expect(fl.length).toBe(2);
    for (const [k, p] of fl.entries()) {
      const sym = spec.slides.filter((x) => x.kind === "flows")[k]! as Extract<Slide, { kind: "flows" }>;
      const rows = [...p.html.matchAll(/<div class="cond"><div class="r">(<span class="chip[\s\S]*?)<span class="rule t-table">([\s\S]*?)<\/span><\/div><span class="val t-table">([\s\S]*?)<\/span><\/div>/g)].map((m) => [textOf(m[1]!), textOf(m[2]!), textOf(m[3]!)]);
      const crit = data.flows![sym.symbol]!.criteria;
      expect(crit.filter((c) => c.status === "unknown").map((c) => c.value)).toEqual(["자료 없음"]);
      expect(rows).toEqual(crit.map((c) => [TRI_WORD[c.status], c.rule, c.status === "unknown" ? "" : c.value]));
      expect(textOf(p.html)).not.toContain("자료 없음");
    }
    // only an unknown place: a known cell or criterion whose text says 확인 불가 / 자료 없음 keeps it (its status says
    // something else; the deck draws what it was given, as the stage conditions do)
    const odd = deckFixture("b");
    odd.data.core11!.items[0] = { ...odd.data.core11!.items[0]!, value: "확인 불가", asOf: "자료 없음" };
    odd.data.flows!.KOSPI!.criteria[0] = { ...odd.data.flows!.KOSPI!.criteria[0]!, value: "자료 없음" };
    expect([odd.data.core11!.items[0]!.signal, odd.data.flows!.KOSPI!.criteria[0]!.status]).toEqual(["normal", "met"]);
    const op = pages(renderDeck(odd.spec, odd.data));
    const one = op.find((p) => p.kind === "grid11")!.html.split('<g data-no="')[1]!;
    expect([role(one, "value"), role(one, "as-of")]).toEqual(["확인 불가", "자료 없음"]);
    expect(op.filter((p) => p.kind === "flows")[0]!.html).toContain('<span class="val t-table">자료 없음</span>');
    // (a): the one unknown cell (no. 6) too; its neighbours keep their values
    const ga = pages(renderDeck(deckFixture("a").spec, deckFixture("a").data)).find((p) => p.kind === "grid11")!.html;
    const six = ga.split('<g data-no="')[6]!;
    expect([six.slice(0, 2), role(six, "value"), role(six, "as-of"), role(ga.split('<g data-no="')[5]!, "value")]).toEqual(['6"', "", "", deckFixture("a").data.core11!.items[4]!.value]);
  });
  test("a value breaks only between its pieces: split after each \" · \", the dot ending the piece before (DD 1704 4)", () => {
    expect(valuePieces("3.76%p · 6개월 최저보다 +0.41%p")).toEqual(["3.76%p ·", "6개월 최저보다 +0.41%p"]);
    expect(valuePieces("VIX 24.10")).toEqual(["VIX 24.10"]);
    expect(valuePieces("2년물 > 상단 · 근원 CPI 확인 불가 · 3일째")).toEqual(["2년물 > 상단 ·", "근원 CPI 확인 불가 ·", "3일째"]);
    const p11 = pages(renderDeck(deckFixture("a").spec, deckFixture("a").data))[10]!.html;
    expect(p11).toContain('<span class="val t-table"><span class="pc">3.76%p ·</span> <span class="pc">6개월 최저보다 +0.41%p</span></span>');
  });
  test("the conditions card is titled 다음 단계, and a null next line is left out; the board shows each head and its pending line", () => {
    const { spec, data } = deckFixture("b");
    const html = renderDeck(spec, data);
    const ps = pages(html);
    expect(html).not.toContain("다음 단계까지</div>");
    expect(ps[10]!.html).toContain('<div class="t">다음 단계</div><p class="next t-body"><span class="tie">탈출 3단계까지:</span> <span class="tie">악화 신호 1개 더</span></p>');
    // the line breaks only between its clauses, each keeping its comma
    expect(nextLineHtml("회복 2단계까지: 회복 신호 2개 더, 심각 신호 1개 덜")).toBe('<span class="tie">회복 2단계까지:</span> <span class="tie">회복 신호 2개 더,</span> <span class="tie">심각 신호 1개 덜</span>');
    expect(nextLineHtml("회복 3단계까지: 회복 신호 1개 더(R3 포함), 탈출 2단계 이하")).toBe('<span class="tie">회복 3단계까지:</span> <span class="tie">회복 신호 1개 더(R3 포함),</span> <span class="tie">탈출 2단계 이하</span>');
    expect(nextLineHtml("탈출 2단계까지: 핵심 위험 지표 2개 더, 또는 하이일드 스프레드 위험")).toBe('<span class="tie">탈출 2단계까지:</span> <span class="tie">핵심 위험 지표 2개 더,</span> <span class="tie">또는 하이일드 스프레드 위험</span>');
    expect(ps[2]!.html).toContain('<div class="sb-stage" data-stage="escape">탈출 최소 2단계</div><p class="sb-pend t-body">오늘 지표 2개를 받지 못해서 3단계 여부는 아직 몰라요.</p>');
    expect(ps[2]!.html).toContain('<div class="sb-stage" data-stage="recovery">회복 1단계 <span class="sb-sname">바닥 탐색</span></div>');
    data.stages!.next.escape = null;
    const p11 = pages(renderDeck(spec, data))[10]!.html;
    expect(p11).toContain('<div class="t">다음 단계</div><p class="note t-body">');
    expect(p11).not.toContain('class="next');
  });
});

describe("one width for U+00B7 (DD 1704 5)", () => {
  test("HTML: each dot an inline-block, a word's dot inside its nowrap word; attributes and <style> untouched", () => {
    expect(narrowDots('<p aria-label="a · b">FRED · 미 국채, 가 · 나</p>')).toBe('<p aria-label="a · b">FRED <span class="dot">·</span> 미 국채, 가 <span class="dot">·</span> 나</p>');
    expect(narrowDots("<p>탈출·회복은 4.53% · 0일</p>")).toBe('<p><span class="nw">탈출<span class="dot">·</span>회복은</span> 4.53% <span class="dot">·</span> 0일</p>');
    expect(narrowDots("<p>A&amp;B·C (합성)·합성</p>")).toBe('<p><span class="nw">A&amp;B<span class="dot">·</span>C</span> <span class="nw">(합성)<span class="dot">·</span>합성</span></p>');
    expect(narrowDots("<style>.a::after{content:'·'}</style><p>x</p>")).toBe("<style>.a::after{content:'·'}</style><p>x</p>");
  });
  test("SVG: the dot held wide and pulled in 0.14em, the next character too (across a tspan, an entity whole); <title> untouched", () => {
    expect(narrowDots('<svg><title>a · b</title><text x="0">단위 · KRX</text></svg>')).toBe(
      '<svg><title>a · b</title><text x="0">단위 <tspan class="dot" dx="-0.14em">·</tspan><tspan dx="-0.14em"> </tspan>KRX</text></svg>',
    );
    expect(narrowDots("<svg><text><tspan>선물·</tspan><tspan>옵션</tspan> ·&amp;</text><text>B</text></svg>")).toBe(
      '<svg><text><tspan>선물<tspan class="dot" dx="-0.14em">·</tspan></tspan><tspan><tspan dx="-0.14em">옵</tspan>션</tspan> <tspan class="dot" dx="-0.14em">·</tspan><tspan dx="-0.14em">&amp;</tspan></text><text>B</text></svg>',
    );
  });
  test("the wrappers' rules: an HTML dot an inline-block, a word nowrap, an SVG dot held wide (the widths need the font: deck-pdf)", () => {
    const css = deckCss(LOCAL_FONT_SRC);
    for (const r of [".dot{display:inline-block}", ".nw{white-space:nowrap}", 'svg .dot{display:inline;font-feature-settings:"locl" 0}']) expect(css).toContain(r);
  });
  test("every dot a sample draws is wrapped: none is left bare between tags", () => {
    for (const k of ["a", "b", "c"] as const) {
      const { spec, data } = deckFixture(k);
      const html = renderDeck(spec, data);
      const body = html.slice(html.indexOf("</style>"));
      const toks = body.match(/<[^>]*>|[^<]+/g)!;
      let dots = 0;
      toks.forEach((t, i) => {
        if (t.startsWith("<") || !t.includes("·")) return;
        dots += t.split("·").length - 1;
        expect([k, t, toks[i - 1]]).toEqual([k, "·", toks[i - 1]!.startsWith("<tspan") ? '<tspan class="dot" dx="-0.14em">' : '<span class="dot">']);
      });
      expect(dots).toBeGreaterThan(100);
    }
  });
});

describe("the samples' captures at real shapes (DD 1704 6)", () => {
  /** a PNG's chunks, each CRC checked, and its pixels inflated */
  const readPng = (src: string) => {
    const b = Buffer.from(src.slice(src.indexOf(",") + 1), "base64");
    expect([...b.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const chunks: { type: string; data: Buffer }[] = [];
    for (let at = 8; at < b.length; ) {
      const n = b.readUInt32BE(at);
      const type = b.subarray(at + 4, at + 8).toString("latin1");
      const data = b.subarray(at + 8, at + 8 + n);
      expect([type, b.readUInt32BE(at + 8 + n)]).toEqual([type, Bun.hash.crc32(b.subarray(at + 4, at + 8 + n))]);
      chunks.push({ type, data });
      at += 12 + n;
    }
    const ihdr = chunks[0]!.data;
    const [w, h] = [ihdr.readUInt32BE(0), ihdr.readUInt32BE(4)];
    const raw = inflateSync(Buffer.concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.data)));
    return { types: chunks.map((c) => c.type), w, h, depth: ihdr[8], colour: ihdr[9], rawLength: raw.length };
  };
  test("a portrait post 1080 × 1350, a reply 1080 × 1080, a broadcast and a chart 1600 × 900: whole PNGs whose sizes match", () => {
    for (const [id, w, h] of [["cap-post", 1080, 1350], ["cap-reply", 1080, 1080], ["cap-broadcast", 1600, 900], ["cap-chart", 1600, 900]] as const) {
      const c = synthCapture(id);
      expect([id, c.width, c.height]).toEqual([id, w, h]);
      const p = readPng(c.src);
      expect([id, p.types[0], p.types.at(-1), p.w, p.h, p.depth, p.colour, p.rawLength]).toEqual([id, "IHDR", "IEND", w, h, 8, 2, h * (w * 3 + 1)]);
    }
  });
  test("each sample's captures are those pictures when asked for, and a dot otherwise", () => {
    for (const k of ["a", "b", "c"] as const) {
      const real = deckFixture(k, synthCapture).data.captures;
      const dots = deckFixture(k).data.captures;
      expect(Object.keys(real).length).toBeGreaterThan(0);
      for (const [id, c] of Object.entries(real)) {
        expect([k, id, c.width, c.height]).toEqual([k, id, synthCapture(id).width, synthCapture(id).height]);
        expect([k, id, dots[id]!.width, dots[id]!.height]).toEqual([k, id, 1, 1]);
      }
    }
  });
});

describe("deck-3c-1: the tabs in order, grid11's bases, what a picture cuts, 서버 (team-lead 1852, 1857; DD 1856)", () => {
  const sections = (spec: DeckSpec, data: Parameters<typeof validateDeck>[1]) => validateDeck(spec, data).filter((f) => f.rule === "B2-sections").map((f) => f.what);
  test("B2-sections: each section's slides in one run, in the order of sections, none without a slide; the samples pass", () => {
    for (const k of ["a", "b", "c"] as const) {
      const { spec, data } = deckFixture(k);
      expect([k, sections(spec, data)]).toEqual([k, []]);
    }
    // a run again (real-2: 7 runs over 5 tabs): slide 14 of 펀더멘털 put in 지표 splits both
    const run = withSlide(14, (s) => ({ ...s, section: "지표" }));
    expect(sections(run.spec, run.data)).toEqual([
      'section "지표"가 14장에서 다시 나와요(앞 토막 8–12장). 한 섹션의 장은 한데 모아요',
      'section "펀더멘털"이 15장에서 다시 나와요(앞 토막 13장). 한 섹션의 장은 한데 모아요',
    ]);
    // a third run names the run right before it, not the first
    const three = withSlide(14, (s) => ({ ...s, section: "지표" }));
    three.spec.slides[15]!.section = "지표";
    expect(sections(three.spec, three.data)).toEqual([
      'section "지표"가 14장에서 다시 나와요(앞 토막 8–12장). 한 섹션의 장은 한데 모아요',
      'section "펀더멘털"이 15장에서 다시 나와요(앞 토막 13장). 한 섹션의 장은 한데 모아요',
      'section "지표"가 16장에서 다시 나와요(앞 토막 14장). 한 섹션의 장은 한데 모아요',
    ]);
    // the order: sections says 레벨 before 수급, the slides the other way
    const order = deckFixture("a");
    order.spec.sections = ["결론", "이슈", "지표", "펀더멘털", "레벨", "수급", "대응", "부록"];
    expect(sections(order.spec, order.data)).toEqual(['장의 section 순서가 sections와 달라요("수급"이 "레벨"보다 먼저예요). 장을 옮기거나 sections 순서를 바꿔요']);
    // a tab with no slide: 부록's three slides moved to 대응 (still one run)
    const empty = deckFixture("a");
    for (const n of [25, 26, 27]) empty.spec.slides[n - 1]!.section = "대응";
    expect(sections(empty.spec, empty.data)).toEqual(['section "부록"에 장이 없어요. sections에서 빼거나 장을 둬요']);
    // team-lead 1928 (b): real-7's first draft wrote no section on any slide: schema says it on each, and no tab is called
    // empty; one slide without a tab is enough to hold the empty tabs back
    const none = deckFixture("a");
    for (const s of none.spec.slides) delete s.section;
    expect(sections(none.spec, none.data)).toEqual([]);
    expect(validateDeck(none.spec, none.data).filter((f) => f.rule === "schema" && /^section "" ?이 sections에 없어요$/.test(f.what)).length).toBe(26);
    const one = deckFixture("a");
    for (const n of [25, 26, 27]) one.spec.slides[n - 1]!.section = "대응";
    delete one.spec.slides[4]!.section;
    expect(sections(one.spec, one.data)).toEqual([]);
    // a fail is the deck's, not a slide's; hero and disclaimer have no tab
    expect(validateDeck(run.spec, run.data).filter((f) => f.rule === "B2-sections").map((f) => f.n ?? null)).toEqual([null, null]);
  });

  test("every grid11 basis fits beside the widest as-of of the year, so grid11 never cuts one (team-lead 1852 (a), DD 1856)", () => {
    const sz = DECK_BOARD.size;
    const inner = (DECK_GRID11.width - 3 * DECK_GRID11.gap) / 4 - 2 * DECK_GRID11.pad;
    let wide = 0;
    for (let m = 1; m <= 12; m++) for (let d = 1; d <= 31; d++) wide = Math.max(wide, textW(`${String(m).padStart(2, "0")}/${String(d).padStart(2, "0")} 기준`, sz.small));
    const room = inner - wide - 12;
    expect(room).toBeGreaterThan(163);
    expect(Object.keys(GRID_BASIS).map(Number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(Object.entries(GRID_BASIS).filter(([, b]) => textW(b, sz.text) > room)).toEqual([]);
    // DD 1856's six, to the letter (5 is base + risk to one digit, never 4.3999…; 6's minus is U+2212)
    expect([3, 4, 5, 6, 9, 10].map((n) => GRID_BASIS[n])).toEqual(["최저+0.5%p 이상 위험", "1개월 5% 이상 위험", "4.4% 이상 위험", "3개월 −5% 미만 위험", "대규모 순매도 지속 주의", "전월비 0.3% 이상 위험"]);
  });

  test("team-lead 1852 (b): the samples' pictures cut no text (grid11, timeline, charts); a cut one is counted, a level chart as a chart", () => {
    for (const k of ["a", "b", "c"] as const) {
      const { spec, data } = deckFixture(k);
      expect([k, vizIssues(renderDeck(spec, data))]).toEqual([k, { grid11: 0, timeline: 0, chart: 0 }]);
    }
    // the old basis 3 is too wide beside its value and beside the as-of: cut, and counted
    const { spec, data } = deckFixture("a");
    data.core11!.items[2] = { ...data.core11!.items[2]!, basis: "6개월 최저보다 0.5%p 이상 위험" };
    expect(vizIssues(renderDeck(spec, data))).toEqual({ grid11: 1, timeline: 0, chart: 0 });
    const marks = '<div class="viz" data-viz="grid11" data-issues="2"></div><div class="lc viz" data-viz="level-chart" data-plot="1,2" data-issues="1"></div><div class="viz" data-viz="timeline" data-issues="3"></div><div class="fl-l viz" data-viz="chart" data-issues="4"></div>';
    expect(vizIssues(marks)).toEqual({ grid11: 2, timeline: 3, chart: 5 });
  });

  test("B2-server: 서버 in a model text, with what to write instead (real-6: 서버가 그린 보드 ×3, 격자 ×3, 게이지 ×1)", () => {
    const what = '"서버"는 쓰지 않아요. 이 장의 그림을 가리키는 말은 빼고, 그림에 없는 것만 써요. 다른 장을 가리킬 때는 그 장의 kicker로 불러요';
    for (const t of ["두 국면의 판정은 서버가 그린 보드에서 확인해 주세요.", "지표별 판정은 서버가 그린 격자에서 확인해 주세요.", "조건별 충족 여부는 서버가 그린 게이지가 보여 줘요."]) expect(lintModelText(t)).toEqual([{ rule: "B2-server", what }]);
    expect(lintModelText("조건별 충족 여부는 탈출 조건 장이 보여 줘요.")).toEqual([]);
    const { spec, data } = withSlide(2, (s) => ({ ...s, kicker: "서버 판정" }));
    expect(validateDeck(spec, data).filter((f) => f.rule === "B2-server").map((f) => `${f.n} ${f.what}`)).toEqual([`2 kicker: ${what}`]);
    // DD 1924: real-6's three notes — a signal-board's and a gauges slide's each get the what once; grid11 has no note
    // field (not read, not drawn), so none there yet (a later rule on fields outside the shape takes it alone)
    const three = deckFixture("a");
    (three.spec.slides[2] as unknown as { note: string }).note = "두 국면의 판정은 서버가 그린 보드에서 확인해 주세요.";
    (three.spec.slides[10] as unknown as { note: string }).note = "조건별 충족 여부는 서버가 그린 게이지가 보여 줘요.";
    (three.spec.slides[8] as unknown as { note: string }).note = "지표별 판정은 서버가 그린 격자에서 확인해 주세요.";
    expect([three.spec.slides[2]!.kind, three.spec.slides[10]!.kind, three.spec.slides[8]!.kind]).toEqual(["signal-board", "gauges", "grid11"]);
    expect(validateDeck(three.spec, three.data).filter((f) => f.rule === "B2-server").map((f) => `${f.n} ${f.what}`)).toEqual([`3 note: ${what}`, `11 note: ${what}`]);
  });
});

describe("deck-3c-2b: a two-column table takes six of the twelve columns, eight when its widest pair does not fit (DD 2021, 1729 G)", () => {
  const { spec, data } = deckFixture("a");
  const at = spec.slides.findIndex((s) => s?.kind === "table");
  const cols2 = [{ key: "a", label: "항목" }, { key: "b", label: "값", align: "right" as const }];
  const width = (s: Partial<TableSlide>) => {
    const html = renderSlide(spec, data, { ...(spec.slides[at] as TableSlide), ...s } as Slide, at + 1, spec.slides.length);
    return /<table class="tbl[^"]*"(?: style="width:(\d+)px")?>/.exec(html)?.[1] ?? "page";
  };
  /** a pair as drawn: each cell's text at 18 px and 28 px of padding a cell */
  const pair = (a: string, b: string) => textW(a, 18) + textW(b, 18) + 56;

  test("a name and its value: 564 px; a pair past it: 760 px, the value counted as drawn and the padding with it; a head past it too", () => {
    // real-6's 6·7·9·19장 꼴: short names and values
    expect(width({ columns: cols2, rows: [{ a: "코스피", b: "{kospi}" }, { a: "VIX", b: "{vix}" }] })).toBe("564");
    // a name that, beside {amp_a} as drawn (약 ±1.5%(추정)), just passes 564: as written ({amp_a}) or without the padding it would not
    const drawn = figureText(data.figures.amp_a!);
    let name = "하이일드 스프레드";
    while (pair(name, drawn) <= 564) name += "가";
    expect([pair(name, drawn) > 564, pair(name, "{amp_a}") <= 564, pair(name, drawn) - 56 <= 564]).toEqual([true, true, true]);
    expect(width({ columns: cols2, rows: [{ a: "코스피", b: "{kospi}" }, { a: name, b: "{amp_a}" }] })).toBe("760");
    // the heads count as a pair at 15 px
    let label = "지표 이름";
    while (textW(label, 15) + textW("값", 15) + 56 <= 564) label += "가";
    expect(width({ columns: [{ key: "a", label }, cols2[1]!], rows: [{ a: "코스피", b: "{kospi}" }] })).toBe("760");
    // heads are 15 px, not 18: a head that would pass at 18 stays at six
    let at15 = "지표 이름";
    while (textW(at15, 18) + textW("값", 18) + 56 <= 564) at15 += "가";
    expect(textW(at15, 15) + textW("값", 15) + 56 <= 564).toBe(true);
    expect(width({ columns: [{ key: "a", label: at15 }, cols2[1]!], rows: [{ a: "코스피", b: "{kospi}" }] })).toBe("564");
    // a head's unit is part of it: "값 (원)" — the label alone fits, with its unit it does not
    let named = "지표 이름";
    while (textW(named, 15) + textW("값 (원)", 15) + 56 <= 564) named += "가";
    expect([textW(named, 15) + textW("값", 15) + 56 <= 564, textW(named, 15) + textW("값 (원)", 15) + 56 > 564]).toEqual([true, true]);
    expect(width({ columns: [{ key: "a", label: named }, { ...cols2[1]!, unit: "원" }], rows: [{ a: "코스피", b: "{kospi}" }] })).toBe("760");
  });

  test("three columns and a two-column appendix span the page as before", () => {
    expect(width({})).toBe("page");
    expect((spec.slides[at] as TableSlide).columns.length).toBe(3);
    const apx = spec.slides.findIndex((s) => s?.kind === "appendix");
    const html = renderSlide(spec, data, { ...(spec.slides[apx] as TableSlide), columns: cols2, rows: [{ a: "코스피", b: "{kospi}" }] } as Slide, apx + 1, spec.slides.length);
    expect(html).toContain('<table class="tbl apx"><thead>');
  });
});

describe("deck-3c-3a: what the server writes — 건 in 만, the snapshot's own word, one source column only when rows differ, a disputed figure's line in a table's width (DD 1729 E, F, H; team-lead 2157, 2202)", () => {
  const { spec, data } = deckFixture("a");
  const at = spec.slides.findIndex((s) => s?.kind === "table");
  const apxAt = spec.slides.findIndex((s) => s?.kind === "appendix");
  const slide = (n: number, s: Partial<TableSlide>, d = data) => renderSlide(spec, d, { ...(spec.slides[n] as TableSlide), ...s } as Slide, n + 1, spec.slides.length);
  const cols2 = [{ key: "a", label: "항목" }, { key: "b", label: "값", align: "right" as const }];

  test("E: a count of 건 at 10,000 or more in 만, in a table and in the 투자 screen's A7 line; other units as before", () => {
    const d = structuredClone(data);
    d.figures.claims4w = { value: 224_750, format: "count", unit: "건", source: "fred", asOf: "2026-11-26" };
    d.figures.claims_th = { value: 250_000, format: "count", unit: "건", source: "rule", asOf: "2026-11-26" };
    expect([figureText(d.figures.claims4w), figureText(d.figures.claims_th)]).toEqual(["22만 4,750건", "25만 건"]);
    const html = textOf(slide(at, { columns: cols2, rows: [{ a: "실업수당", b: "{claims4w}" }, { a: "기준", b: "{claims_th}" }] }, d));
    expect(html).toContain("22만 4,750건");
    expect(html).toContain("25만 건");
    expect(html).not.toMatch(/\d{3},\d{3}건/);
    // 억원, 개, 조원 stay in full; a 건 with digits of its own too
    expect([figureText(data.figures.foreign_kospi!), figureText({ ...data.figures.claims4w ?? d.figures.claims4w, digits: 0 })]).toEqual([`${"\u2212"}8,130억원`, "224,750건"]);
    // only 건: 억원 at 10,000 or more stays in full
    expect(figureText({ value: 12_345, format: "count", unit: "억원", source: "krx", asOf: "2026-11-26" })).toBe("12,345억원");
    // the 투자 screen's A7 line (the gauges slide draws the same)
    expect(conditionFigureText("A7", { sahm: 0.1, claims4w: 224_750 })).toBe("삼의 법칙 0.10 · 실업수당 4주 평균 22만 4,750건");
    expect(conditionFigureText("A7", { sahm: 0.1, claims4w: 220_000 })).toBe("삼의 법칙 0.10 · 실업수당 4주 평균 22만 건");
  });

  test("F: the snapshot's time is 판정 in every footer and on the last slide; 기준 is a value's day only, and 데이터 기준 is gone", () => {
    const html = renderDeck(spec, data);
    const ps = pages(html);
    for (const p of ps.slice(0, -1)) expect(footLeft(p.html)).toMatch(/(^| · )판정 2026-11-27 08:00 KST$/);
    for (const p of ps.slice(0, -1)) expect(footLeft(p.html)).not.toContain("기준");
    expect(textOf(ps.at(-1)!.html)).toContain("생성 2026-11-27 08:12 KST · 판정 2026-11-27 08:00 KST");
    expect(undot(html)).not.toContain("데이터 기준");
    // a value's own day keeps 기준 (FRED · A · 11/25 기준)
    expect(textOf(ps[1]!.html)).toContain("FRED · A · 11/25 기준");
  });

  test("H: an appendix whose rows (two to nine) name the same source and grade drops its 출처 column and says them once under the table; rows that differ, one row, or ten keep it (DD 1729 H, 2208)", () => {
    const by = (src: string) => Object.keys(data.figures).filter((id) => data.figures[id]!.source === src && !data.figures[id]!.conflict);
    const [f1, f2] = by("fred");
    const [c1] = by("cboe");
    const same = slide(apxAt, { columns: cols2, rows: [{ a: "가", b: `{${f1}}` }, { a: "나", b: `{${f2}}` }] });
    expect(same).not.toContain("<th>출처</th>");
    expect(same).not.toContain('class="t-table src"');
    expect(same.match(/<td /g)!.length).toBe(4);
    // the grade stays: the footer names the source only
    expect(undot(same)).toContain('</table><p class="apx-src">모든 행: FRED · A</p>');
    const differ = slide(apxAt, { columns: cols2, rows: [{ a: "가", b: `{${f1}}` }, { a: "나", b: `{${c1}}` }] });
    expect(differ).toContain("<th>출처</th>");
    expect(differ).not.toContain("apx-src");
    expect(textOf(undot(differ))).toContain("FRED · A");
    const one = slide(apxAt, { columns: cols2, rows: [{ a: "가", b: `{${f1}}` }] });
    expect(one).toContain("<th>출처</th>");
    expect(one).not.toContain("apx-src");
    // the same name with another grade is another source: a grade differs, the column stays
    const d = structuredClone(data);
    d.sources.fred2 = { ...d.sources.fred!, grade: "B" };
    d.figures[f2!] = { ...d.figures[f2!]!, source: "fred2" };
    expect(slide(apxAt, { columns: cols2, rows: [{ a: "가", b: `{${f1}}` }, { a: "나", b: `{${f2}}` }] }, d)).toContain("<th>출처</th>");
    // rows that name no source at all (—) keep the column, as before
    expect(slide(apxAt, { columns: cols2, rows: [{ a: "가", b: "글" }, { a: "나", b: "글" }] })).toContain("<th>출처</th>");
    // nine rows: the line; ten (a full appendix): no room for it, the column stays
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ a: `지표 ${i + 1}`, b: `{${f1}}` }));
    expect([slide(apxAt, { columns: cols2, rows: rows(9) }).includes("apx-src"), slide(apxAt, { columns: cols2, rows: rows(10) }).includes("<th>출처</th>")]).toEqual([true, true]);
    // a table never had the column
    expect(slide(at, { columns: cols2, rows: [{ a: "가", b: `{${f1}}` }, { a: "나", b: `{${c1}}` }] })).not.toContain("<th>출처</th>");
  });

  test("H: an appendix left with two columns takes G's width at its own sizes (cells 17 px, 24 px a cell); with its column, or with three, the page", () => {
    const fred = Object.keys(data.figures).filter((id) => data.figures[id]!.source === "fred" && !data.figures[id]!.conflict);
    const width = (rows: Record<string, string>[], columns = cols2) => /<table class="tbl[^"]*"(?: style="width:(\d+)px")?>/.exec(slide(apxAt, { columns, rows }))?.[1] ?? "page";
    const value = figureText(data.figures[fred[0]!]!);
    const row2 = (name: string) => [{ a: name, b: `{${fred[0]}}` }, { a: "나", b: `{${fred[1]}}` }];
    expect(width(row2("가"))).toBe("564");
    // a name that fits at the appendix's sizes but would not at the table's: 564; past the appendix's: 760
    let name = "지표 이름";
    while (textW(name, 17) + textW(value, 17) + 48 <= 564) name += "가";
    const fit = name.slice(0, -1);
    expect([textW(fit, 17) + textW(value, 17) + 48 <= 564, textW(fit, 18) + textW(value, 18) + 56 > 564]).toEqual([true, true]);
    expect([width(row2(fit)), width(row2(name))]).toEqual(["564", "760"]);
    // rows that differ keep the column and the page's width; three columns left take the page
    const [c1] = Object.keys(data.figures).filter((id) => data.figures[id]!.source === "cboe");
    expect(width([{ a: "가", b: `{${fred[0]}}` }, { a: "나", b: `{${c1}}` }])).toBe("page");
    expect(width(row2("가").map((r) => ({ ...r, c: "메모" })), [...cols2, { key: "c", label: "메모" }])).toBe("page");
  });

  test("the .conf line: a two-column table counts a disputed figure's line (15 px) as part of its cell", () => {
    const width = (rows: Record<string, string>[], d = data) => /<table class="tbl[^"]*"(?: style="width:(\d+)px")?>/.exec(slide(at, { columns: cols2, rows }, d))?.[1] ?? "page";
    const value = figureText(data.figures.ust10y!);
    const line = "다른 출처 4.51% · 합성 매체";
    expect(textOf(undot(slide(at, { columns: cols2, rows: [{ a: "10년물", b: "{ust10y}" }] })))).toContain(`4.53%${line}`);
    // a name that fits beside the value at 18 px but not beside the line at 15 px
    let name = "미국 10년물 국채 금리";
    while (textW(name, 18) + textW(line, 15) + 56 <= 564) name += "가";
    expect([textW(name, 18) + textW(value, 18) + 56 <= 564, textW(name, 18) + textW(line, 15) + 56 > 564]).toEqual([true, true]);
    expect(width([{ a: name, b: "{ust10y}" }])).toBe("760");
    // the line is 15 px: a name that fits beside it at 15 but would not at 18 stays at six
    let at15 = "미국 10년물";
    while (textW(`${at15}가`, 18) + textW(line, 15) + 56 <= 564) at15 += "가";
    expect([textW(at15, 18) + textW(line, 15) + 56 <= 564, textW(at15, 18) + textW(line, 18) + 56 > 564]).toEqual([true, true]);
    expect(width([{ a: at15, b: "{ust10y}" }])).toBe("564");
    // the same name beside the same figure without a dispute (fixture b) stays at six
    const b = deckFixture("b");
    expect(b.data.figures.ust10y!.conflict).toBeUndefined();
    expect(width([{ a: name, b: "{ust10y}" }], b.data)).toBe("564");
  });

  test("G's third step (DD 2320): a two-column table or appendix whose widest pair is wider than 760 spans the page; up to 760, eight columns", () => {
    const fred = Object.keys(data.figures).filter((id) => data.figures[id]!.source === "fred" && !data.figures[id]!.conflict);
    const width = (n: number, rows: Record<string, string>[]) => /<table class="tbl[^"]*"(?: style="width:(\d+)px")?>/.exec(slide(n, { columns: cols2, rows }))?.[1] ?? "page";
    const value = figureText(data.figures[fred[0]!]!);
    for (const [n, px, pad] of [[at, 18, 28], [apxAt, 17, 24]] as const) {
      const pair = (name: string) => textW(name, px) + textW(value, px) + 2 * pad;
      let name = "지표 이름";
      while (pair(name) <= 760) name += "가";
      const fit = name.slice(0, -1);
      expect([pair(fit) <= 760, pair(fit) > 564, pair(name) > 760]).toEqual([true, true, true]);
      const rows = (nm: string) => [{ a: nm, b: `{${fred[0]}}` }, { a: "나", b: `{${fred[1]}}` }];
      expect([width(n, rows(fit)), width(n, rows(name))]).toEqual(["760", "page"]);
    }
  });

  test("H: the shared line says what the 출처 column would have — two sources joined by `, ` (real-6 22장 꼴, DD 2320 X4)", () => {
    const [f1, f2] = Object.keys(data.figures).filter((id) => data.figures[id]!.source === "fred" && !data.figures[id]!.conflict);
    const [c1, c2] = Object.keys(data.figures).filter((id) => data.figures[id]!.source === "toss");
    const rows = [{ a: "가", b: `{${f1}} · {${c1}}` }, { a: "나", b: `{${f2}} · {${c2}}` }];
    const same = textOf(undot(slide(apxAt, { columns: cols2, rows })));
    // the column, for the same rows and one row more that names one source only
    const col = undot(slide(apxAt, { columns: cols2, rows: [...rows, { a: "다", b: `{${f1}}` }] }));
    const first = textOf(/<td class="t-table src">([\s\S]*?)<\/td>/.exec(col)![1]!);
    expect(first).toMatch(/^[^,]+ · [A-C]\+?, [^,]+ · [A-C]\+?$/);
    expect(same).toContain(`모든 행: ${first}`);
  });
});

// ---- deck-3c-3b: the model's table rules and the same note (DD 2208 K1, K5, 이름 칸, 한 줄의 짝; DD 1455 값 칸)

describe("deck-3c-3b: what a table's rows may hold, and a note said once (DD 2208; DD 1455)", () => {
  const NEW = ["B2-same", "B2-said", "B2-name", "B2-pair", "B2-mixed", "B2-column"];
  /** sample a with named figures as the real menu names them (the samples' figures mostly have none) and a few more */
  const named = () => {
    const { spec, data } = deckFixture("a");
    const d = structuredClone(data);
    const base = { ...d.figures.vix! };
    const put = (id: string, name: string, more: Record<string, unknown> = {}) => (d.figures[id] = { ...base, name, ...more } as never);
    put("vix", "VIX");
    put("vix_th", "VIX 악화 기준", { role: "threshold", of: "vix" });
    put("vix_severe_th", "VIX 심각 기준", { role: "threshold", of: "vix" });
    d.figures.hy_th = { ...d.figures.hy_th!, name: "하이일드 스프레드 악화 기준" };
    put("ust10y", "미국 10년물 금리");
    put("core_cpi_mom", "근원 CPI 전월 대비");
    put("core_cpi_th", "근원 CPI 악화 신호 기준", { role: "threshold", of: "core_cpi_mom" });
    put("tqqq_close", "TQQQ 종가");
    put("tqqq_stop", "TQQQ 손절", { of: "tqqq_close" });
    put("tqqq_stop_gap", "TQQQ 손절까지");
    put("spx", "S&P500");
    put("spx_ma200", "S&P500 200일선", { of: "spx" });
    put("spx_dev200", "S&P500 200일선 대비");
    put("spx_dev_th", "S&P500 200일선 대비 심각 기준", { role: "threshold", of: "spx_dev200" });
    put("capex_th", "내년 설비투자 증가율 기준", { role: "threshold" });
    // a line with no name (DD 0041 Y4): an empty name begins every reading's and is none's
    put("ust10y_line", "", { role: "threshold", of: "ust10y" });
    put("kospi", "코스피");
    put("kospi_ma200", "코스피 200일선", { of: "kospi" });
    put("soxl_close", "SOXL 종가");
    put("soxl_stop", "SOXL 손절", { of: "soxl_close" });
    put("breadth_th", "S&P500 시장 폭 기준", { role: "threshold" });
    put("hy_from_low", "하이일드 스프레드 6개월 최저 대비");
    put("hy_widen_th", "6개월 최저 대비 악화 신호 기준", { role: "threshold", of: "hy_from_low" });
    put("kospi_ma50", "코스피 50일선", { of: "kospi" });
    put("spx_ma20", "S&P500 20일선", { of: "spx" });
    put("kospi_ma120", "코스피 120일선", { of: "kospi" });
    put("yen_1m", "엔화 절상률(엔캐리)");
    put("ust2y", "2년물 금리");
    put("fed_upper", "기준금리 상단", { of: "ust2y" });
    const at = spec.slides.findIndex((x) => x?.kind === "table");
    return { spec, data: d, at };
  };
  const cols3 = [{ key: "a", label: "지표" }, { key: "b", label: "값" }, { key: "c", label: "기준" }];
  /** the new rules' fails on sample a's first table, holding these rows (named() names figures the other tables use too) */
  const got = (rows: Record<string, string>[], columns = cols3, edit?: (spec: DeckSpec) => void) => {
    const { spec, data, at } = named();
    spec.slides[at] = { ...(spec.slides[at] as TableSlide), columns, rows };
    edit?.(spec);
    return validateDeck(spec, data).filter((f) => NEW.includes(f.rule) && f.n === at + 1).map((f) => `${f.n} ${f.rule} ${f.what}`);
  };
  const n = () => named().at + 1;

  test("the samples and the test world's deck pass every new rule", () => {
    for (const k of ["a", "b", "c"] as const) {
      const { spec, data } = deckFixture(k);
      expect(validateDeck(spec, data).filter((f) => NEW.includes(f.rule))).toEqual([]);
    }
    expect(got([{ a: "VIX", b: "{vix}", c: "{vix_th}" }])).toEqual([]);
  });

  test("K1: a note the same as an earlier slide's, spaces folded, goes back on the later slide; one character off passes", () => {
    const { spec, data } = deckFixture("a");
    const noted = spec.slides.flatMap((x, i) => (typeof (x as { note?: unknown }).note === "string" ? [i] : []));
    expect(noted.length).toBeGreaterThanOrEqual(2);
    const [i, j] = [noted[0]!, noted.at(-1)!];
    const first = (spec.slides[i] as { note: string }).note;
    const k1 = (note: string) => {
      const sp = structuredClone(spec);
      (sp.slides[j] as { note: string }).note = note;
      return validateDeck(sp, data).filter((f) => f.rule === "B2-same").map((f) => `${f.n} ${f.what}`);
    };
    expect(k1(`  ${first.replace(/ /g, "   ")} `)).toEqual([`${j + 1} note: ${i + 1}장 note와 글자째 같아요. 이 장에서만 볼 것을 써요`]);
    // a third slide with the note names the first, as the second does
    expect(noted.length).toBeGreaterThanOrEqual(3);
    {
      const sp = structuredClone(spec);
      const mid = noted[1]!;
      (sp.slides[mid] as { note: string }).note = first;
      (sp.slides[j] as { note: string }).note = first;
      expect(validateDeck(sp, data).filter((f) => f.rule === "B2-same").map((f) => `${f.n} ${f.what}`)).toEqual([mid, j].map((x) => `${x + 1} note: ${i + 1}장 note와 글자째 같아요. 이 장에서만 볼 것을 써요`));
    }
    // one character more is another note
    expect(k1(`${first} 꼭`)).toEqual([]);
    // a slide's notes too, against an earlier slide's note
    const listed = spec.slides.findIndex((x, k) => k > i && Array.isArray((x as { notes?: unknown }).notes) && (x as { notes: string[] }).notes.length);
    expect(listed).toBeGreaterThan(i);
    const sp = structuredClone(spec);
    (sp.slides[listed] as { notes: string[] }).notes[0] = first;
    expect(validateDeck(sp, data).filter((f) => f.rule === "B2-same").map((f) => `${f.n} ${f.what}`)).toEqual([`${listed + 1} notes[0]: ${i + 1}장 note와 글자째 같아요. 이 장에서만 볼 것을 써요`]);
  });

  test("two symbols' level-charts with one note (DD 0905 5-3): the what names both symbols and what only this one's may say; against another kind's note, as before", () => {
    const { spec, data } = deckFixture("a");
    const lc = spec.slides.flatMap((x, i) => (x?.kind === "level-chart" ? [i] : []));
    expect(lc.length).toBe(2);
    const [i, j] = [lc[0]!, lc[1]!];
    const same = (edit: (sp: DeckSpec) => void) => {
      const sp = structuredClone(spec);
      edit(sp);
      return validateDeck(sp, data).filter((f) => f.rule === "B2-same").map((f) => `${f.n} ${f.what}`);
    };
    const lcs = (sp: DeckSpec, k: number) => sp.slides[k] as { note: string; symbol: string };
    expect(same((sp) => (lcs(sp, j).note = lcs(sp, i).note))).toEqual([`${j + 1} note: ${i + 1}장(SOXL) note와 글자째 같아요. 이 장은 KORU예요. KORU에서만 볼 것을 써요(손절까지 거리).`]);
    // 이에요 after a name that ends in a final sound (SOXL 엘)
    expect(same((sp) => {
      [lcs(sp, i).symbol, lcs(sp, j).symbol] = ["KORU", "SOXL"];
      lcs(sp, j).note = lcs(sp, i).note;
    })).toEqual([`${j + 1} note: ${i + 1}장(KORU) note와 글자째 같아요. 이 장은 SOXL이에요. SOXL에서만 볼 것을 써요(손절까지 거리).`]);
    // 예요 after a letter whose name ends in a vowel (TQQQ 큐; lead Y2)
    expect(same((sp) => {
      lcs(sp, j).symbol = "TQQQ";
      lcs(sp, j).note = lcs(sp, i).note;
    })).toEqual([`${j + 1} note: ${i + 1}장(SOXL) note와 글자째 같아요. 이 장은 TQQQ예요. TQQQ에서만 볼 것을 써요(손절까지 거리).`]);
    // 이에요 after M (엠) as after L (DD 1716-b C4)
    expect(same((sp) => {
      lcs(sp, j).symbol = "QQQM";
      lcs(sp, j).note = lcs(sp, i).note;
    })).toEqual([`${j + 1} note: ${i + 1}장(SOXL) note와 글자째 같아요. 이 장은 QQQM이에요. QQQM에서만 볼 것을 써요(손절까지 거리).`]);
    const other = spec.slides.findIndex((x) => x?.kind !== "level-chart" && typeof (x as { note?: unknown }).note === "string");
    expect(other).toBeGreaterThanOrEqual(0);
    expect(same((sp) => (lcs(sp, j).note = (sp.slides[other] as { note: string }).note))).toEqual([`${j + 1} note: ${other + 1}장 note와 글자째 같아요. 이 장에서만 볼 것을 써요`]);
    // a flows slide has a symbol too, and is no level-chart
    const flows = spec.slides.findIndex((x) => x?.kind === "flows");
    expect(flows).toBeGreaterThanOrEqual(0);
    expect(same((sp) => (lcs(sp, j).note = (sp.slides[flows] as { notes: string[] }).notes[0]!))).toEqual([`${j + 1} note: ${flows + 1}장 note와 글자째 같아요. 이 장에서만 볼 것을 써요`]);
  });

  test("K5: a table or appendix cell naming what a drawn slide of the deck draws goes back, with that slide's number; with no such slide it passes", () => {
    const { spec } = named();
    const grid = spec.slides.findIndex((x) => x?.kind === "grid11") + 1;
    const board = spec.slides.findIndex((x) => x?.kind === "signal-board") + 1;
    expect([grid > 0, board > 0]).toEqual([true, true]);
    expect(got([{ a: "위험 지표", b: "{core_risk}", c: "" }, { a: "단계", b: "{escape_label}", c: "" }, { a: "VIX", b: "{vix}", c: "" }]).filter((x) => x.includes("B2-said"))).toEqual([
      `${n()} B2-said rows[0].b: {core_risk}는 ${grid}장 그림에 이미 있어요. 이 행을 빼거나, 그림에 없는 값을 써요`,
      `${n()} B2-said rows[1].b: {escape_label}는 ${board}장 그림에 이미 있어요. 이 행을 빼거나, 그림에 없는 값을 써요`,
    ]);
    // the first column too
    expect(got([{ a: "{core_risk}", b: "{vix}", c: "" }]).filter((x) => x.includes("B2-said"))).toEqual([`${n()} B2-said rows[0].a: {core_risk}는 ${grid}장 그림에 이미 있어요. 이 행을 빼거나, 그림에 없는 값을 써요`]);
    // team-lead 1949 1 (real-3: 22 and 23, every row a drawn slide's count, sent back row by row twice and left): taking
    // each row out empties the table, so one fail for the slide — drop it, the deck being over DECK_MIN (28 here)
    const both = [board, grid].sort((a, b) => a - b).join("·");
    expect(got([{ a: "위험 지표", b: "{core_risk}", c: "" }, { a: "단계", b: "{escape_label}", c: "" }]).filter((x) => x.includes("B2-said"))).toEqual([`${n()} B2-said rows: 모든 행이 ${both}장 그림에 이미 있는 값이에요. 이 장을 빼요(빼도 24장 이상이에요)`]);
    // real-3's 23: a name and a count a row
    expect(got([{ a: "위험", b: "{core_risk}", c: "" }, { a: "주의", b: "{core_caution}", c: "" }]).filter((x) => x.includes("B2-said"))).toEqual([`${n()} B2-said rows: 모든 행이 ${grid}장 그림에 이미 있는 값이에요. 이 장을 빼요(빼도 24장 이상이에요)`]);
    // a row with no figure (words only) keeps the table: row by row
    expect(got([{ a: "위험", b: "{core_risk}", c: "" }, { a: "메모", b: "자료 없음", c: "" }]).filter((x) => x.includes("B2-said"))).toEqual([`${n()} B2-said rows[0].b: {core_risk}는 ${grid}장 그림에 이미 있어요. 이 행을 빼거나, 그림에 없는 값을 써요`]);
    // a row with a value no picture shows beside one ({vix} with {core_risk}): row by row, the table keeps that row
    expect(got([{ a: "위험", b: "{core_risk}", c: "" }, { a: "VIX", b: "{vix}", c: "{core_caution}" }]).filter((x) => x.includes("B2-said"))).toEqual([
      `${n()} B2-said rows[0].b: {core_risk}는 ${grid}장 그림에 이미 있어요. 이 행을 빼거나, 그림에 없는 값을 써요`,
      `${n()} B2-said rows[1].c: {core_caution}는 ${grid}장 그림에 이미 있어요. 이 행을 빼거나, 그림에 없는 값을 써요`,
    ]);
    // no grid in the deck: its counts are no picture's
    const noGrid = got([{ a: "위험 지표", b: "{core_risk}", c: "" }], cols3, (sp) => {
      const g = sp.slides.findIndex((x) => x?.kind === "grid11");
      sp.slides[g] = { ...(sp.slides[named().at] as TableSlide) };
    });
    expect(noGrid.filter((x) => x.includes("B2-said"))).toEqual([]);
  });

  test("tables whose every row a drawn slide shows: one fail each, the first ones as many as the deck has over 24 to drop, the rest to replace (team-lead 1949 1)", () => {
    const { spec, data } = deckFixture("a");
    const grid = spec.slides.findIndex((x) => x.kind === "grid11") + 1;
    const at = spec.slides.flatMap((x, i) => (x.kind === "table" || x.kind === "appendix" ? [i + 1] : []));
    for (const n of at) {
      const t = spec.slides[n - 1] as TableSlide;
      t.rows = [Object.fromEntries((t.columns ?? []).map((c) => [c.key, "{core_risk}"]))];
    }
    expect([spec.slides.length, at.length]).toEqual([28, 6]);
    const said = validateDeck(spec, data).filter((f) => f.rule === "B2-said").map((f) => `${f.n} ${f.what}`);
    expect(said).toEqual(at.map((n, k) => `${n} rows: 모든 행이 ${grid}장 그림에 이미 있는 값이에요. ${k < 4 ? "이 장을 빼요(빼도 24장 이상이에요)" : "이 장을 그림에 없는 값을 쓰는 장으로 바꿔요"}`));
    // a table with no rows is the rows check's (schema), no said fail
    (spec.slides[at[0]! - 1] as TableSlide).rows = [];
    expect(validateDeck(spec, data).filter((f) => f.rule === "B2-said" && f.n === at[0]).length).toBe(0);
  });

  test("the deck rules a dropped slide can break, one key each (team-lead 1646 2, DD 1643)", () => {
    const keys = (kinds: readonly string[], sections = ["a"], secs: Record<number, string> = {}) =>
      [...deckShapeKeys(kinds.map((kind, i) => ({ kind, section: secs[i] ?? "a" })) as unknown as Slide[], sections)].sort();
    const B = "hero numbers3 signal-board table grid11 gauges table risks if-then scenarios table level-chart table risks if-then line-threshold table stat-cards appendix if-then appendix scenarios sources disclaimer".split(" ");
    const w = (d: readonly string[], at: Record<number, string>) => d.map((x, j) => at[j] ?? x);
    expect([B.length, keys(B)]).toEqual([24, []]);
    // numbers3 or stat-cards in the first three; no talk slide there
    expect(keys(w(B, { 1: "table" }))).toEqual(["first3"]);
    expect(keys(w(B, { 1: "stat-cards" }))).toEqual([]);
    expect(keys(w(B, { 2: "talk" }))).toEqual(["talk"]);
    expect(keys(w(B, { 3: "talk" }))).toEqual([]);
    // a key each run of three or more of a kind, counted by kind; appendix aside
    expect(keys(w(B, { 8: "risks", 9: "risks" }))).toEqual(["run risks 1"]);
    expect(keys(w(B, { 8: "risks", 9: "risks", 14: "risks", 15: "risks" }))).toEqual(["run risks 1", "run risks 2"]);
    expect(keys(w(B, { 19: "appendix" }))).toEqual([]);
    // eight kinds
    const K7 = ["hero", ...Array.from({ length: 22 }, (_, i) => ["numbers3", "table", "grid11", "risks", "appendix"][i % 5]!), "disclaimer"];
    expect([K7.length, new Set(K7).size, keys(K7)]).toEqual([24, 7, ["kinds"]]);
    expect(keys(w(K7, { 2: "sources" }))).toEqual([]);
    // a quarter a kind: six tables of 24 keep it, of 23 (a slide gone) do not
    const T6 = w(B, { 9: "table" });
    expect(keys(T6)).toEqual([]);
    expect(keys(T6.filter((_, i) => i !== 15))).toEqual(["quarter table"]);
    // appendix and sources together
    expect(keys(w(B, { 5: "appendix", 9: "appendix", 15: "appendix", 21: "appendix" }))).toEqual(["back"]);
    // a slide in every section; hero and disclaimer light none
    expect(keys(B, ["a", "b"])).toEqual(["section b"]);
    expect(keys(B, ["a", "b"], { 5: "b" })).toEqual([]);
    expect(keys(B, ["a", "b"], { 0: "b", 23: "b" })).toEqual(["section b"]);
    // the sections' first runs in the order of sections (DD 1736); hero and disclaimer light none
    expect(keys(B, ["a", "b"], { 1: "b" })).toEqual(["order"]);
    expect(keys(B, ["a", "b"], { 0: "b", 5: "b" })).toEqual([]);
  });

  test("a slide is said to drop only when the deck without it, and without the ones said before it, keeps the deck's rules; else it is to be replaced (team-lead 1646 2, real-5's 14)", () => {
    const allCore = (t: TableSlide) => (t.rows = [Object.fromEntries((t.columns ?? []).map((c) => [c.key, "{core_risk}"]))]);
    const said = (spec: DeckSpec) => validateDeck(spec, deckFixture("a").data).filter((f) => f.rule === "B2-said").map((f) => `${f.n} ${f.what}`);
    const drop = "이 장을 빼요(빼도 24장 이상이에요)";
    const swap = "이 장을 그림에 없는 값을 쓰는 장으로 바꿔요";
    // 레벨 holds 19 and 20, both every row a drawn slide's: 19 goes, and 20 without 19 would empty 레벨
    const a = deckFixture("a").spec;
    const grid = a.slides.findIndex((x) => x.kind === "grid11") + 1;
    (a.slides[17] as { section?: string }).section = "수급";
    a.slides[18] = structuredClone(a.slides[19]!);
    allCore(a.slides[18] as TableSlide);
    allCore(a.slides[19] as TableSlide);
    expect([a.slides.length, said(a)]).toEqual([28, [`19 rows: 모든 행이 ${grid}장 그림에 이미 있는 값이에요. ${drop}`, `20 rows: 모든 행이 ${grid}장 그림에 이미 있는 값이에요. ${swap}`]]);
    // a numbers3 of the grid's counts between flows: without it 14, 16 and 17 are three flows in a row
    const b = deckFixture("a").spec;
    const n3 = b.slides[14] as { items: { ref: string; label?: string; note: string }[] };
    n3.items = ["core_risk", "core_caution", "core_normal"].map((ref) => ({ ref, label: "", note: "판정 수를 봐요" }));
    expect(said(b)).toEqual([`15 items: 모든 항목이 ${grid}장 그림에 이미 있는 값이에요. ${drop}`]);
    b.slides[13] = { ...structuredClone(b.slides[15]!), section: "펀더멘털" } as Slide;
    expect([b.slides.slice(13, 17).map((x) => x.kind), said(b)]).toEqual([["flows", "numbers3", "flows", "flows"], [`15 items: 모든 항목이 ${grid}장 그림에 이미 있는 값이에요. ${swap}`]]);
    // team-lead 1733 (D4 lived: the keys the deck has already taken as none): a deck that breaks a rule already, FA4-7 in the
    // same answer as B2-said as real-4 had (16–18 three flows here), still drops a slide whose leaving breaks nothing more
    const c = deckFixture("a").spec;
    c.slides[17] = structuredClone(c.slides[15]!);
    allCore(c.slides[7] as TableSlide);
    expect(validateDeck(c, deckFixture("a").data).filter((f) => f.rule === "FA4-7").map((f) => f.what.split(". ")[0])).toEqual(["16–18장이 같은 kind(flows)로 이어져요"]);
    expect(said(c)).toEqual([`8 rows: 모든 행이 ${grid}장 그림에 이미 있는 값이에요. ${drop}`]);
    // DD 1736: 지표 / 펀더멘털 / 지표 — 8 is the first 지표 run alone; without it 펀더멘털 (9) comes before 지표 (10)
    const e = deckFixture("a").spec;
    (e.slides[8] as { section?: string }).section = "펀더멘털";
    allCore(e.slides[7] as TableSlide);
    const ef = validateDeck(e, deckFixture("a").data).filter((f) => f.rule === "B2-sections").map((f) => f.what);
    expect([ef.some((w) => w.includes("다시 나와요")), ef.some((w) => w.includes("순서"))]).toEqual([true, false]);
    expect(said(e)).toEqual([`8 rows: 모든 행이 ${grid}장 그림에 이미 있는 값이에요. ${swap}`]);
  });

  test("the name cell: a part of the row's figure name, spaces aside; for a line, its reading's name will do; a group's name goes back with the name to write", () => {
    // passes: the name, a part of it, spaced otherwise; a line's own name or its reading's
    expect(got([
      { a: "VIX", b: "{vix}", c: "{vix_th}" },
      { a: "하이일드", b: "{hy}", c: "{hy_th}" },
      { a: "미국10년물", b: "{ust10y}", c: "" },
      // a part not at the name's head (DD 0041 Y1; DD 2208: in the name)
      { a: "10년물 금리", b: "{ust10y}", c: "" },
      { a: "근원 CPI 전월 대비", b: "", c: "{core_cpi_th}" },
      { a: "근원 CPI 악화 신호", b: "", c: "{core_cpi_th}" },
      { a: "", b: "{vix}", c: "" },
      { a: "{vix}", b: "{vix}", c: "" },
      { a: "주석", b: "글만 써요", c: "" },
    ])).toEqual([]);
    // a group's name, a name of its own
    expect(got([
      { a: "변동성", b: "{vix}", c: "{vix_th}" },
      { a: "신용 스프레드", b: "{hy}", c: "" },
      { a: "물가", b: "", c: "{core_cpi_th}" },
      { a: "미 10년물", b: "{ust10y}", c: "" },
    ])).toEqual([
      `${n()} B2-name rows[0].a: "변동성"은 이 행 값의 이름이 아니에요. 이름을 그대로 써요(VIX)`,
      `${n()} B2-name rows[1].a: "신용 스프레드"는 이 행 값의 이름이 아니에요. 이름을 그대로 써요(하이일드 스프레드)`,
      `${n()} B2-name rows[2].a: "물가"는 이 행 값의 이름이 아니에요. 이름을 그대로 써요(근원 CPI 전월 대비)`,
      `${n()} B2-name rows[3].a: "미 10년물"은 이 행 값의 이름이 아니에요. 이름을 그대로 써요(미국 10년물 금리)`,
    ]);
    // a row of figures with no name (the samples') is not looked at
    expect(got([{ a: "아무 이름", b: "{sp500}", c: "" }])).toEqual([]);
  });

  test("the row's pair: a line beside a reading is its line, or the line it is measured from (TQQQ 손절 | 손절까지, 200일선 | 200일선 대비); lines alone are one figure's", () => {
    expect(got([
      { a: "TQQQ", b: "{tqqq_stop_gap}", c: "{tqqq_stop}" },
      { a: "S&P500 200일선 대비", b: "{spx_dev200}", c: "{spx_ma200}" },
      { a: "하이일드 스프레드", b: "{hy}", c: "{hy_th}" },
      { a: "VIX", b: "", c: "{vix_th}" },
      { a: "VIX", b: "{tqqq_close} · {vix}", c: "{vix_th}" },
    ])).toEqual([]);
    // one figure's two lines, alone in their table (beside readings in b they would be B2-column's)
    expect(got([{ a: "VIX", b: "{vix_th}", c: "{vix_severe_th}" }])).toEqual([]);
    expect(got([
      { a: "미국 10년물", b: "{ust10y}", c: "{hy_th}" },
      { a: "S&P500", b: "{spx_ma200}", c: "{spx_dev_th}" },
      { a: "TQQQ", b: "{tqqq_close}", c: "{spx_ma200}" },
      { a: "VIX", b: "{capex_th}", c: "{vix_th}" },
      { a: "S&P500", b: "{spx}", c: "{spx_dev_th}" },
      // capex_th among b's readings is B2-column's (its own test); the pair rule alone here
    ]).filter((x) => !x.includes("B2-column"))).toEqual([
      // team-lead 1031 3: the reading's own lines named
      `${n()} B2-pair rows[0]: {hy_th}는 {hy}의 선인데 이 행 값은 {ust10y}예요. 같은 지표의 선({ust_th}, {ust10y_line})을 써요`,
      `${n()} B2-pair rows[1]: {spx_ma200}는 {spx}의 선인데 {spx_dev_th}는 {spx_dev200}의 선이에요. 한 행에는 한 지표의 선이나, 이름 끝이 같은 선(200일선끼리)만 써요`,
      `${n()} B2-pair rows[2]: {spx_ma200}는 {spx}의 선인데 이 행 값은 {tqqq_close}예요. 같은 지표의 선({tqqq_stop})을 써요`,
      `${n()} B2-pair rows[3]: {capex_th}는 짝 지표가 없는 선인데 {vix_th}는 {vix}의 선이에요. 한 행에는 한 지표의 선이나, 이름 끝이 같은 선(200일선끼리)만 써요`,
      // the line's name holds the reading's, but does not begin it: another figure's line
      `${n()} B2-pair rows[4]: {spx_dev_th}는 {spx_dev200}의 선인데 이 행 값은 {spx}예요. 같은 지표의 선({spx_ma200}, {spx_ma20})을 써요`,
    ]);
    // a line with no reading alone in its row is its own
    expect(got([{ a: "내년 설비투자 증가율", b: "", c: "{capex_th}" }])).toEqual([]);
    // lines of several figures, one kind (DD 0041 2): each line's own words after its reading's name the same, a stop's
    // 손절 too (TQQQ 손절 of TQQQ 종가); other words, or a line with no reading, go back as before
    expect(got([
      { a: "200일선", b: "{spx_ma200}", c: "{kospi_ma200}" },
      { a: "악화 기준", b: "{vix_th}", c: "{hy_th}" },
      { a: "손절", b: "{tqqq_stop}", c: "{soxl_stop}" },
      // one line's words end the other's at a word's boundary (DD 0905 2)
      { a: "악화 신호 기준", b: "{core_cpi_th}", c: "{hy_widen_th}" },
    ])).toEqual([]);
    // 200일선 and 50일선 (DD 0905 2); 120일선 ends in the letters of 20일선, not in a word of it
    expect(got([{ a: "S&P500", b: "{spx_ma200}", c: "{kospi_ma50}" }, { a: "S&P500", b: "{spx_ma20}", c: "{kospi_ma120}" }])).toEqual([
      `${n()} B2-pair rows[0]: {spx_ma200}는 {spx}의 선인데 {kospi_ma50}는 {kospi}의 선이에요. 한 행에는 한 지표의 선이나, 이름 끝이 같은 선(200일선끼리)만 써요`,
      `${n()} B2-pair rows[1]: {spx_ma20}는 {spx}의 선인데 {kospi_ma120}는 {kospi}의 선이에요. 한 행에는 한 지표의 선이나, 이름 끝이 같은 선(200일선끼리)만 써요`,
    ]);
    expect(got([
      { a: "기준", b: "{vix_th}", c: "{tqqq_stop}" },
      { a: "기준", b: "{capex_th}", c: "{breadth_th}" },
    ])).toEqual([
      `${n()} B2-pair rows[0]: {vix_th}는 {vix}의 선인데 {tqqq_stop}는 {tqqq_close}의 선이에요. 한 행에는 한 지표의 선이나, 이름 끝이 같은 선(200일선끼리)만 써요`,
      `${n()} B2-pair rows[1]: {capex_th}는 짝 지표가 없는 선인데 {breadth_th}는 짝 지표가 없는 선이에요. 한 행에는 한 지표의 선이나, 이름 끝이 같은 선(200일선끼리)만 써요`,
    ]);
    // a line with no name is no reading's by the name (DD 0041 Y4)
    expect(got([{ a: "VIX", b: "{vix}", c: "{ust10y_line}" }])).toEqual([`${n()} B2-pair rows[0]: {ust10y_line}는 {ust10y}의 선인데 이 행 값은 {vix}예요. 같은 지표의 선({vix_th}, {vix_severe_th})을 써요`]);
    // team-lead 1031 3 (real-4's 12: {yen_1m} has no line in the menu, so "the same reading's line" could not be written):
    // the row goes; a table of that one row, a row of a reading that has one
    expect(got([{ a: "엔화 절상률(엔캐리)", b: "{yen_1m}", c: "{usdkrw_th}" }, { a: "VIX", b: "{vix}", c: "{vix_th}" }])).toEqual([
      `${n()} B2-pair rows[0]: {yen_1m}에는 메뉴에 선이 없어요({usdkrw_th}는 {usdkrw}의 선이에요). 이 행을 빼요`,
    ]);
    expect(got([{ a: "엔화 절상률(엔캐리)", b: "{yen_1m}", c: "{usdkrw_th}" }])).toEqual([
      `${n()} B2-pair rows[0]: {yen_1m}에는 메뉴에 선이 없어요({usdkrw_th}는 {usdkrw}의 선이에요). 이 행을 선이 있는 지표의 행으로 바꿔요`,
    ]);
  });

  test("an appendix's rows are held as a table's: the same rows give the same fails (DD 0041 Y2)", () => {
    const rows = [
      { a: "미국 10년물", b: "{ust10y}", c: "{hy_th}" },
      { a: "변동성", b: "{vix}", c: "{vix_th}" },
      { a: "S&P500", b: "{spx} · {spx_ma200}", c: "" },
    ];
    const asTable = got(rows);
    expect(asTable.map((x) => x.split(" ")[1])).toEqual(["B2-pair", "B2-name", "B2-mixed"]);
    const toAppendix = (sp: DeckSpec) => {
      const i = sp.slides.findIndex((x) => x?.kind === "table");
      sp.slides[i] = { ...(sp.slides[i] as TableSlide), kind: "appendix" } as never;
    };
    expect(got(rows, cols3, toAppendix)).toEqual(asTable);
  });

  test("a cell holds readings or lines, never both, the name column's too (DD 0041 3); one column may hold both in different rows (agent-runtime 2300)", () => {
    expect(got([{ a: "S&P500", b: "{spx} · {spx_ma200}", c: "" }])).toEqual([`${n()} B2-mixed rows[0].b: 한 칸에 값({spx})과 선({spx_ma200})이 함께 있어요. 값과 선은 다른 칸에 써요`]);
    expect(got([{ a: "{spx} · {spx_ma200}", b: "", c: "" }])).toEqual([`${n()} B2-mixed rows[0].a: 한 칸에 값({spx})과 선({spx_ma200})이 함께 있어요. 값과 선은 다른 칸에 써요`]);
    expect(got([{ a: "S&P500", b: "{spx}", c: "" }, { a: "S&P500 200일선", b: "{spx_ma200}", c: "" }])).toEqual([]);
  });

  test("a column holds thresholds or readings, never both; a figure's line (of, no role) sits in any column (DD 2320-b, 2336, 0041, 0905 3)", () => {
    const cols2 = [{ key: "a", label: "항목" }, { key: "b", label: "기준" }];
    // real-6 25장: a reading among thresholds goes back
    expect(got([
      { a: "S&P500 시장 폭", b: "{breadth_th}" },
      { a: "내년 설비투자 증가율", b: "{capex_th}" },
      { a: "엔화 절상률", b: "{yen_1m}" },
    ], cols2)).toEqual([`${n()} B2-column rows[2].b: {yen_1m}는 잰 값인데, 이 열의 다른 칸은 기준이에요. 한 열에는 한 갈래만 써요`]);
    // one each: the reading goes back; a threshold among readings goes back
    expect(got([{ a: "VIX", b: "{vix}", c: "{vix_th}" }, { a: "엔화", b: "", c: "{yen_1m}" }])).toEqual([`${n()} B2-column rows[1].c: {yen_1m}는 잰 값인데, 이 열의 다른 칸은 기준이에요. 한 열에는 한 갈래만 써요`]);
    expect(got([{ a: "VIX", b: "{vix}", c: "" }, { a: "하이일드", b: "{hy}", c: "" }, { a: "VIX", b: "{vix_th}", c: "" }])).toEqual([`${n()} B2-column rows[2].b: {vix_th}는 기준인데, 이 열의 다른 칸은 잰 값이에요. 한 열에는 한 갈래만 써요`]);
    // a figure's line beside thresholds, and beside readings: 200일선, 손절, 기준금리 상단 (real-5, real-8)
    expect(got([
      { a: "S&P500", b: "{spx}", c: "{spx_ma200}" },
      { a: "VIX", b: "{vix}", c: "{vix_th}" },
      { a: "2년물 금리", b: "{ust2y}", c: "기준금리 상단 {fed_upper}" },
      { a: "TQQQ", b: "{tqqq_stop}", c: "{hy_th}" },
    ]).filter((x) => x.includes("B2-column"))).toEqual([]);
    // a threshold beside a figure's line in one cell (lines both, no mixed cell) still counts in its column
    expect(got([{ a: "VIX", b: "{vix}", c: "" }, { a: "VIX", b: "{vix_th} · {spx_ma200}", c: "" }]).filter((x) => x.includes("B2-column"))).toEqual([`${n()} B2-column rows[0].b: {vix}는 잰 값인데, 이 열의 다른 칸은 기준이에요. 한 열에는 한 갈래만 써요`]);
    // a mixed cell is B2-mixed's alone; the name column is not read
    expect(got([{ a: "VIX", b: "{vix} · {vix_th}", c: "" }, { a: "하이일드", b: "{hy}", c: "" }])).toEqual([`${n()} B2-mixed rows[0].b: 한 칸에 값({vix})과 선({vix_th})이 함께 있어요. 값과 선은 다른 칸에 써요`]);
    expect(got([{ a: "{vix_th}", b: "{vix}", c: "" }, { a: "{hy}", b: "{hy}", c: "" }])).toEqual([]);
  });
});

describe("a failed scheduled try's rule ids, counted (team-lead 1137 4)", () => {
  test("DECK_RULES is every rule id deck/ can give, and only those (a new rule is added there or this fails)", () => {
    const dir = join(import.meta.dir, "../src/deck");
    const ids = new Set<string>();
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
      const src = readFileSync(join(dir, f), "utf8");
      for (const m of src.matchAll(/(?:\bfail|\bat)\("([A-Za-z0-9-]+)"/g)) ids.add(m[1]!);
      for (const m of src.matchAll(/rule: "([A-Za-z0-9-]+)"/g)) ids.add(m[1]!);
    }
    expect([...ids].sort()).toEqual([...DECK_RULES].sort());
  });
  test("ruleCounts: each id with its count, most first, then by id; an id not in DECK_RULES is other; none for no fails", () => {
    const f = (...rules: string[]) => rules.map((rule) => ({ rule, what: "모델 글 하늘 3.60%p" }));
    expect(ruleCounts(f("FA4-7", "B2-takeaway", "B2-note", "B2-takeaway", "B2-note", "B2-takeaway", "하늘", "made-up"))).toBe("B2-takeaway×3 B2-note×2 other×2 FA4-7×1");
    expect(ruleCounts([])).toBe("none");
  });
});
