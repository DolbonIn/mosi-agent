/**
 * deck-4a-2 (agent-runtime 1800 2/5, DD 1734 2-3, DD 1814 B1-B3/C2, DD 1955 1-2, MF 1938 3/5): the checks and the menu
 * for stat-cards, line-threshold, market-table and the takeaway band; the dividers the server puts in; all of it behind
 * DECK4A_DRAWN (off until 4a-3 draws it; deps.deck4a turns it on here).
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { ToolContext, ToolDef } from "@pickle/agent";
import { textW } from "@pickle/quant";
import { deckSnapshot } from "../src/deck/data.ts";
import { withDividers } from "../src/deck/dividers.ts";
import { DIVIDER_ICONS, DIVIDER_ISSUE, DIVIDER_LEVEL_LINE, FIGURE_ICONS } from "../src/deck/icons.ts";
import type { DeckMenu } from "../src/deck/job.ts";
import { deck4aKinds, gapWords } from "../src/deck/series.ts";
import { DECK4A_DRAWN, DECK4A_KINDS, DECK_KINDS, TAKEAWAY_KINDS, type DeckData, type DeckPage, type DeckPages, type DeckSpec, type DividerSlide, type Slide } from "../src/deck/types.ts";
import { BOARD_GAP, BOARD_PX, CARD_LINE_BIG, CARD_LINE_SMALL, modelTexts, PANEL_NOTE_ONE, PANEL_NOTE_TWO, TABS_W, TAKEAWAY_EM, TAKEAWAY_TEXT, validateDeck } from "../src/deck/validate.ts";
import * as idb from "../src/invest/db.ts";
import { DECK_FIRST3_STAT, DECK_MENU_NOTE, DECK_MENU_NOTE_4A, DECK_SHAPES, DECK_SLIDE_BASE, DECK_TAKEAWAY, deckMenuData, investTools } from "../src/invest/tools.ts";
import type { TableSlide } from "../src/deck/types.ts";
import { closeWorlds, dailySpec, deckRow, drawn, EIGHT, isRefusal, judge, s, world, type World } from "./deck-world.ts";

afterEach(closeWorlds);

const tool = (w: World, uid: string): ToolDef => investTools(w.h.app.core, uid, { person: true }).find((t) => t.name === "invest_report")!;
const ctxOf = (w: World, p: { id: string; threadId: string }): ToolContext =>
  ({ userId: p.id, threadId: p.threadId, agentName: "모시", displayName: "앨리스", now: () => new Date(w.h.clock.t), status: () => {}, mode: "text" }) as unknown as ToolContext;

/** the tool's slide kinds */
const enumOf = (t: ToolDef): string[] => (t.parameters as unknown as { properties: { slides: { items: { properties: { kind: { enum: string[] } } } } } }).properties.slides.items.properties.kind.enum;

async function daily(deck4a = true) {
  const w = await world({ deck4a });
  const a = await w.person("alice");
  await judge(w);
  const got = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
  if (!got.ok) throw new Error("no snapshot");
  return { w, a, snap: got.snap, data: got.snap.data };
}

/** the daily deck with deck-4a's three in three tables' places (agent-runtime 1800 2), a takeaway on its first numbers3 */
function spec4a(): DeckSpec {
  const spec = dailySpec();
  spec.slides[1] = { ...spec.slides[1]!, takeaway: { text: "신용 쪽이 오늘 판정을 이끌어요", em: "판정을 이끌어요" } } as Slide;
  spec.slides[3] = s({ kind: "stat-cards", kicker: "큰 수", headline: "세 수로 오늘을 봐요", cards: [{ ref: "kospi", line: "코스피가 판정의 바닥이에요" }, { ref: "unrate", line: "실업률은 더 오를까요?" }, { ref: "spx", line: "S&P500은 추세를 지킬까요?" }] } as never, "지표");
  spec.slides[12] = s({ kind: "line-threshold", kicker: "선과 함께", headline: "신용 쪽을 길게 봐요", panels: [{ ref: "hy", note: "신용 쪽의 흐름을 반년 동안 봐요." }] } as never, "위험");
  spec.slides[17] = s({ kind: "market-table", kicker: "시장 표", headline: "오늘의 시장을 한 장에 봐요" } as never, "대응");
  return spec;
}
const at = (spec: DeckSpec, i: number, x: Record<string, unknown>) => {
  spec.slides[i] = { ...spec.slides[i]!, ...x } as Slide;
  return spec;
};
/** six tab names of 45 characters together: under 1152 px, over the room beside the widest edition */
const WIDE_TABS = ["결론의핵심정리", "지표와선들정리해", "금리쪽정리하기요", "위험신호정리해요", "대응과관찰정리", "부록과출처정리"];
const whats = (fails: { rule: string; what: string }[], rule: string) => fails.filter((f) => f.rule === rule).map((f) => f.what);

describe("deck-4a-2: the three kinds and the band pass as written (DD 1814, DD 1955)", () => {
  test("the daily deck with stat-cards, line-threshold, market-table and a takeaway: no fail; the kinds are DECK_KINDS'", async () => {
    const { data } = await daily();
    expect(validateDeck(spec4a(), data, { board: data.edition })).toEqual([]);
    for (const k of DECK4A_KINDS) expect(DECK_KINDS).toContain(k);
    expect([...TAKEAWAY_KINDS]).toEqual(["stat-cards", "numbers3", "line-threshold", "table"]);
    // DD 1955 1: flows has no band, market-table none either
    expect(TAKEAWAY_KINDS).not.toContain("flows");
    expect(TAKEAWAY_KINDS).not.toContain("market-table");
  });

  test("a takeaway on each of its four kinds passes; on market-table, appendix, flows or hero it is a schema fail", async () => {
    const { data } = await daily();
    const ok = spec4a();
    at(ok, 3, { takeaway: { text: "큰 수 셋이 같은 쪽을 가리켜요" } });
    at(ok, 12, { takeaway: { text: "스프레드는 반년 사이 넓어졌어요", em: "넓어졌어요" } });
    at(ok, 6, { takeaway: { text: "물가와 고용은 아직 조용해요", em: "조용해요" } });
    expect(validateDeck(ok, data, { board: data.edition })).toEqual([]);
    for (const [i, kind] of [[17, "market-table"], [19, "appendix"], [0, "hero"]] as const) {
      const f = validateDeck(at(spec4a(), i, { takeaway: { text: "한 줄로 정리해요" } }), data);
      expect([kind, whats(f, "schema")]).toEqual([kind, ["takeaway는 stat-cards, numbers3, line-threshold, table 장에만 둬요"]]);
    }
  });
});

describe("deck-4a-2: stat-cards (agent-runtime 1800 2, DD 1734 2, DD 1814 B1)", () => {
  test("three cards; each ref a number; a big number once over numbers3 and stat-cards; none a drawn slide shows", async () => {
    const { data } = await daily();
    const two = validateDeck(at(spec4a(), 3, { cards: [{ ref: "kospi", line: "코스피가 바닥이에요" }, { ref: "unrate", line: "실업률은 오를까요?" }] }), data);
    expect(whats(two, "B2-cards")).toEqual(["cards는 꼭 3개예요(큰 카드 하나, 작은 카드 둘)"]);
    const words = { ...data, figures: { ...data.figures, kospi: { ...data.figures.kospi!, value: null } } } as DeckData;
    expect(whats(validateDeck(spec4a(), words), "B2-cards")).toEqual(["cards[0].ref {kospi}는 값이 수가 아니에요. 카드에는 값이 수인 지표만 써요"]);
    // hy is slide 2's numbers3 number (B2-once both ways: a card after a numbers3, a numbers3 after a card)
    const once = validateDeck(at(spec4a(), 3, { cards: [{ ref: "hy", line: "스프레드가 판정의 중심이에요" }, { ref: "unrate", line: "실업률은 오를까요?" }, { ref: "spx", line: "S&P500은 버틸까요?" }] }), data);
    expect(once.filter((f) => f.rule === "B2-once").map((f) => [f.n, f.what])).toEqual([[4, "cards[0].ref {hy}는 2장 numbers3에서 이미 썼어요"]]);
    const later = at(spec4a(), 7, { items: [{ ref: "kospi", label: "", note: "바닥을 받쳐요" }, { ref: "ust2y", label: "", note: "상단과 함께 봐요" }, { ref: "fed_upper", label: "기준금리 상단", note: "연준의 상단이에요" }] });
    expect(validateDeck(later, data).filter((f) => f.rule === "B2-once").map((f) => [f.n, f.what])).toEqual([[8, "items[0].ref {kospi}는 4장 stat-cards에서 이미 썼어요"]]);
    const twice = at(spec4a(), 3, { cards: [{ ref: "kospi", line: "코스피가 바닥이에요" }, { ref: "kospi", line: "코스피는 버틸까요?" }, { ref: "spx", line: "S&P500은 버틸까요?" }] });
    expect(whats(validateDeck(twice, data), "B2-once")).toEqual(["cards[1].ref {kospi}는 4장 stat-cards에서 이미 썼어요"]);
    const said = at(spec4a(), 3, { cards: [{ ref: "worse_met", line: "악화 신호가 켜졌어요" }, { ref: "unrate", line: "실업률은 오를까요?" }, { ref: "spx", line: "S&P500은 버틸까요?" }] });
    expect(whats(validateDeck(said, data), "B2-said")).toEqual(["cards[0].ref {worse_met}는 3장 그림이 이미 보여요. 그림에 없는 값으로 바꿔요"]);
    // team-lead 1031 2 (real-4's 3: the met counts, then the core counts, then the met counts again): every card a drawn
    // slide's value is one fail for the slide — drop it while the deck stays at 24 or more, else make it another
    const all = at(spec4a(), 3, { cards: [{ ref: "worse_met", line: "악화 신호가 켜졌어요" }, { ref: "recover_met", line: "회복 신호는 몇 개일까요" }, { ref: "severe_met", line: "심각 신호는 몇 개일까요" }] });
    // 24 slides: dropping it would leave 23, so it is to be another slide
    expect([all.slides.length, whats(validateDeck(all, data), "B2-said")]).toEqual([24, ["cards: 모든 카드가 3장 그림에 이미 있는 값이에요. 이 장을 그림에 없는 값을 쓰는 장으로 바꿔요"]]);
    // 25 (one more appendix): it may go
    const at25 = structuredClone(all);
    at25.slides.splice(21, 0, structuredClone(all.slides[20]!));
    expect([at25.slides.length, whats(validateDeck(at25, data), "B2-said")]).toEqual([25, ["cards: 모든 카드가 3장 그림에 이미 있는 값이에요. 이 장을 빼요(빼도 24장 이상이에요)"]]);
    // one count over cards, items and tables: 25 slides, the cards first and a whole table after — the cards go, the
    // table is to be another slide
    const both = structuredClone(at25);
    const t = both.slides[9] as TableSlide;
    expect(t.kind).toBe("table");
    t.rows = [Object.fromEntries((t.columns ?? []).map((c) => [c.key, "{core_risk}"]))];
    expect(validateDeck(both, data).filter((f) => f.rule === "B2-said").map((f) => `${f.n} ${f.what}`)).toEqual([
      "4 cards: 모든 카드가 3장 그림에 이미 있는 값이에요. 이 장을 빼요(빼도 24장 이상이에요)",
      "10 rows: 모든 행이 5장 그림에 이미 있는 값이에요. 이 장을 그림에 없는 값을 쓰는 장으로 바꿔요",
    ]);
    // a numbers3 of drawn values only: items, the same one fail (the drawing slides in order: 5 first here, 3·5 said)
    const items = at(spec4a(), 7, { items: [{ ref: "core_risk", label: "", note: "둘이에요" }, { ref: "worse_met", label: "", note: "켜졌어요" }, { ref: "severe_met", label: "", note: "아직이에요" }] });
    expect(whats(validateDeck(items, data), "B2-said")).toEqual(["items: 모든 항목이 3·5장 그림에 이미 있는 값이에요. 이 장을 그림에 없는 값을 쓰는 장으로 바꿔요"]);
  });

  test("the big card's line ≤24, a small card's ≤28 (modelTexts); an unknown ref is schema", async () => {
    const { data } = await daily();
    const big = "가".repeat(CARD_LINE_BIG);
    const small = "나".repeat(CARD_LINE_SMALL);
    const fit = at(spec4a(), 3, { cards: [{ ref: "kospi", line: big }, { ref: "unrate", line: small }, { ref: "spx", line: small }] });
    expect(whats(validateDeck(fit, data), "limit")).toEqual([]);
    const over = at(spec4a(), 3, { cards: [{ ref: "kospi", line: `${big}가` }, { ref: "unrate", line: `${small}나` }, { ref: "spx", line: small }] });
    expect(whats(validateDeck(over, data), "limit")).toEqual([`cards[0].line는 ${CARD_LINE_BIG}자까지예요(지금 ${CARD_LINE_BIG + 1}자, 1자 줄여요)`, `cards[1].line는 ${CARD_LINE_SMALL}자까지예요(지금 ${CARD_LINE_SMALL + 1}자, 1자 줄여요)`]);
    const none = at(spec4a(), 3, { cards: [{ ref: "nope", line: "없는 지표예요" }, { ref: "unrate", line: "실업률은 오를까요?" }, { ref: "spx", line: "S&P500은 버틸까요?" }] });
    expect(whats(validateDeck(none, data), "schema")).toEqual(["cards[0].ref: 없는 데이터 id {nope}"]);
    expect([CARD_LINE_BIG, CARD_LINE_SMALL]).toEqual([24, 28]);
  });
});

describe("deck-4a-2: line-threshold (agent-runtime 1800 2, DD 1814 C2)", () => {
  test("one or two panels, each a series; a series once in the deck; notes ≤60 alone, ≤40 each with two", async () => {
    const { data } = await daily();
    expect(whats(validateDeck(at(spec4a(), 12, { panels: [] }), data), "schema")).toEqual(["panels는 1–2개예요"]);
    const three = [{ ref: "hy", note: "가" }, { ref: "vix", note: "나" }, { ref: "nfci", note: "다" }];
    expect(whats(validateDeck(at(spec4a(), 12, { panels: three }), data), "schema")).toEqual(["panels는 1–2개예요"]);
    // team-lead 2157b V26: an id the data does not have is the same schema fail as a card's
    expect(whats(validateDeck(at(spec4a(), 12, { panels: [{ ref: "nope", note: "없는 지표를 길게 봐요." }] }), data), "schema")).toEqual(["panels[0].ref: 없는 데이터 id {nope}"]);
    const noSeries = validateDeck(at(spec4a(), 12, { panels: [{ ref: "kospi", note: "코스피를 길게 봐요." }] }), data);
    expect(whats(noSeries, "B2-series")).toEqual(["panels[0].ref {kospi}는 그릴 시계열이 없어요(시계열: {vix}·{hy}·{ust10y}·{nfci}·{claims4w}·{sahm}·{core_cpi_mom})"]);
    const same = validateDeck(at(spec4a(), 12, { panels: [{ ref: "hy", note: "신용을 봐요." }, { ref: "hy", note: "다시 봐요." }] }), data);
    expect(whats(same, "B2-repeat")).toEqual(["line-threshold(hy): 두 판이 같은 시계열이에요. 다른 시계열을 그려요"]);
    const again = at(spec4a(), 15, {});
    again.slides[15] = s({ kind: "line-threshold", kicker: "다시 선", headline: "신용을 한 번 더 봐요", panels: [{ ref: "hy", note: "반년의 흐름이에요." }] } as never, "대응");
    expect(validateDeck(again, data).filter((f) => f.rule === "B2-repeat").map((f) => [f.n, f.what])).toEqual([[16, "line-threshold(hy)는 한 장만 써요(13장과 같은 그림)"]]);
    const one = at(spec4a(), 12, { panels: [{ ref: "hy", note: "가".repeat(PANEL_NOTE_ONE + 1) }] });
    expect(whats(validateDeck(one, data), "limit")).toEqual([`panels[0].note는 ${PANEL_NOTE_ONE}자까지예요(지금 ${PANEL_NOTE_ONE + 1}자, 1자 줄여요)`]);
    const two = at(spec4a(), 12, { panels: [{ ref: "hy", note: "가".repeat(PANEL_NOTE_TWO) }, { ref: "vix", note: "나".repeat(PANEL_NOTE_TWO + 1) }] });
    expect(whats(validateDeck(two, data), "limit")).toEqual([`panels[1].note는 ${PANEL_NOTE_TWO}자까지예요(지금 ${PANEL_NOTE_TWO + 1}자, 1자 줄여요)`]);
    expect([PANEL_NOTE_ONE, PANEL_NOTE_TWO]).toEqual([60, 40]);
  });

  test("a note says where a reading is now as the values show (B2-relation), and is a note like any (B2-same)", async () => {
    const { data } = await daily();
    // VIX 20 under its 25 line
    const wrong = validateDeck(at(spec4a(), 12, { panels: [{ ref: "vix", note: "VIX는 {vix_th} 위예요." }] }), data);
    expect(whats(wrong, "B2-relation")).toEqual(['panels[0].note: "위예요"는 맞지 않아요. VIX는 악화 신호 기준 아래예요(20.00 < 25)']);
    const cond = validateDeck(at(spec4a(), 12, { panels: [{ ref: "vix", note: "VIX가 {vix_th} 위에 있으면 경계가 커져요." }] }), data);
    expect(whats(cond, "B2-relation")).toEqual([]);
    const note = (dailySpec().slides[2] as { note: string }).note;
    const same = validateDeck(at(spec4a(), 12, { panels: [{ ref: "hy", note }] }), data);
    expect(whats(same, "B2-same")).toEqual(["panels[0].note: 3장 note와 글자째 같아요. 이 장에서만 볼 것을 써요"]);
  });
});

describe("deck-4a-2: a panel's second line, the distance from its nearest line (DD 2013 1)", () => {
  test("in the daily data: the nearest line's label, 에서, the distance in the figure's own form, no word for up or down", async () => {
    const { data } = await daily();
    const g = Object.fromEntries(Object.entries(data.series!).map(([id, x]) => [id, x.gap]));
    // 하이일드 3.60: 3.5%p(A1) is nearer than 4.0; VIX 20.00 under 25; claims 22만 under 25만
    expect([g.hy, g.vix, g.claims4w]).toEqual(["3.5%p(A1)에서 0.10%p", "25(A2)에서 5.00", "25만 건(A7)에서 3만 건"]);
    for (const [id, x] of Object.entries(g)) expect([id, /위|아래|넘|높|낮|까지/.test(x!)]).toEqual([id, false]);
  });

  test("gapWords: the nearest line; of two as near the lower, of two at one value the first drawn; none at its digits 닿음", () => {
    const f = { value: 25, format: "index", digits: 2, asOf: "2026-11-30", source: "fred" } as const;
    const L = (...v: [number, string][]) => v.map(([value, label]) => ({ value, label }));
    expect(gapWords(f, L([20, "20(X1)"], [30, "30(X2)"]))).toBe("20(X1)에서 5.00");
    expect(gapWords({ ...f, value: 29 }, L([20, "20(X1)"], [30, "30(X2)"]))).toBe("30(X2)에서 1.00");
    expect(gapWords({ ...f, value: 4.4, format: "spread", digits: 2 }, L([3.5, "3.5%p(A1)"], [4, "4.0%p(D1)"], [4, "6개월 최저+1.0%p(A1)"]))).toBe("4.0%p(D1)에서 0.40%p");
    // DD 2152 5: at a line (no distance at the figure's digits) it has reached it
    expect(gapWords({ ...f, value: 30 }, L([20, "20(X1)"], [30, "30(X2)"]))).toBe("30(X2)에 닿음");
    expect(gapWords({ ...f, value: 30.004 }, L([20, "20(X1)"], [30, "30(X2)"]))).toBe("30(X2)에 닿음");
    expect(gapWords({ ...f, value: 30.006 }, L([20, "20(X1)"], [30, "30(X2)"]))).toBe("30(X2)에서 0.01");
    expect(gapWords({ ...f, value: 3.5, format: "spread", digits: 2 }, L([3.5, "3.5%p(A1)"], [5, "5.0%p(A3)"]))).toBe("3.5%p(A1)에 닿음");
    expect(gapWords({ ...f, value: 250_000, format: "count", unit: "건", digits: undefined }, L([250_000, "25만 건(A7)"]))).toBe("25만 건(A7)에 닿음");
  });

  test("gapWords for a rate, a percentage and a change of one: the distance in %p at the figure's digits, never a sign (DD 2152 5)", () => {
    const L = (...v: [number, string][]) => v.map(([value, label]) => ({ value, label }));
    const g = (value: number, format: "rate" | "pct" | "pp", digits: number, lines: { value: number; label: string }[]) => gapWords({ value, format, digits, asOf: "2026-11-30", source: "fred" }, lines);
    expect(g(4.5, "rate", 2, L([5, "5.0%(A5)"]))).toBe("5.0%(A5)에서 0.50%p");
    expect(g(0.2, "rate", 1, L([0.3, "0.3%(A4)"]))).toBe("0.3%(A4)에서 0.1%p");
    expect(g(-6, "pct", 1, L([-5, "−5.0%(D3)"]))).toBe("−5.0%(D3)에서 1.0%p");
    expect(g(0.9, "pp", 2, L([0.5, "+0.50%p(D4)"]))).toBe("+0.50%p(D4)에서 0.40%p");
    expect(g(0.3, "rate", 1, L([0.3, "0.3%(A4)"]))).toBe("0.3%(A4)에 닿음");
    for (const x of [g(-6, "pct", 1, L([-5, "−5.0%(D3)"])), g(0.9, "pp", 2, L([0.5, "+0.50%p(D4)"]))]) expect(x.split("에서 ")[1]).toMatch(/^\d/);
  });
});

describe("deck-4a-2: market-table (DD 1814 B1)", () => {
  test("one in the deck; with no rows in the data it is schema; it is no drawn slide (numbers3 and texts may take its figures)", async () => {
    const { data } = await daily();
    const twice = at(spec4a(), 15, {});
    twice.slides[15] = s({ kind: "market-table", kicker: "다시 표", headline: "시장을 한 번 더 봐요" } as never, "대응");
    expect(validateDeck(twice, data).filter((f) => f.rule === "B2-repeat").map((f) => [f.n, f.what])).toEqual([[18, "market-table는 한 장만 써요(16장과 같은 그림)"]]);
    const { market: _m, ...bare } = data;
    expect(whats(validateDeck(spec4a(), bare as DeckData), "schema")).toEqual(["시장 표 데이터가 없어요"]);
    // vix and hy are rows of the table and numbers3 numbers of slide 2: no B2-said
    expect(validateDeck(spec4a(), data).filter((f) => f.rule === "B2-said")).toEqual([]);
  });
});

describe("deck-4a-2: the takeaway band (DD 1734 3)", () => {
  test("text ≤40 and its checks; em ≤16, the text's end letter for letter, no digit and no id; the shape is an object", async () => {
    const { data } = await daily();
    const tk = (takeaway: unknown) => validateDeck(at(spec4a(), 1, { takeaway }), data);
    expect(whats(tk({ text: "가".repeat(TAKEAWAY_TEXT + 1) }), "limit")).toEqual([`takeaway.text는 ${TAKEAWAY_TEXT}자까지예요(지금 ${TAKEAWAY_TEXT + 1}자, 1자 줄여요)`]);
    expect(whats(tk({ text: "" }), "schema")).toEqual(["takeaway.text가 비었어요"]);
    expect(whats(tk({ text: "신용 쪽을 먼저 봐요", em: "가".repeat(TAKEAWAY_EM + 1) }), "limit")).toEqual([`takeaway.em은 ${TAKEAWAY_EM}자까지예요(지금 ${TAKEAWAY_EM + 1}자, 1자 줄여요)`]);
    // team-lead 1949 2 (real-3: 기준선 아래에서, the middle of its text, sent back twice): the fail shows the text's end
    expect(whats(tk({ text: "신용 쪽을 먼저 봐요", em: "먼저" }), "B2-takeaway")).toEqual(['takeaway.em "먼저"는 text의 끝이 아니에요. "…봐요"로 끝나는 조각으로 써요']);
    expect(whats(tk({ text: "신용 쪽을 먼저 봐요.", em: "먼저 봐요" }), "B2-takeaway")).toEqual(['takeaway.em "먼저 봐요"는 text의 끝이 아니에요. "…봐요."로 끝나는 조각으로 써요']);
    // the particles: 은 and 으로 after a final consonant, 로 after ㄹ
    expect(whats(tk({ text: "신용은 넓어지는 쪽", em: "신용" }), "B2-takeaway")).toEqual(['takeaway.em "신용"은 text의 끝이 아니에요. "…쪽"으로 끝나는 조각으로 써요']);
    expect(whats(tk({ text: "신용 쪽을 먼저 볼 길", em: "먼저 볼" }), "B2-takeaway")).toEqual(['takeaway.em "먼저 볼"은 text의 끝이 아니에요. "…길"로 끝나는 조각으로 써요']);
    // a name's reading: S&P500 (오백) 으로, SOXL (엘) 로
    expect(whats(tk({ text: "먼저 볼 지수는 S&P500", em: "먼저" }), "B2-takeaway")).toEqual(['takeaway.em "먼저"는 text의 끝이 아니에요. "…S&P500"으로 끝나는 조각으로 써요']);
    expect(whats(tk({ text: "먼저 볼 것은 SOXL", em: "먼저" }), "B2-takeaway")).toEqual(['takeaway.em "먼저"는 text의 끝이 아니에요. "…SOXL"로 끝나는 조각으로 써요']);
    // DD 1014 D2: a digit's reading — 1 일, 7 칠, 8 팔 end in ㄹ (로); 3 삼, 6 육 in another final consonant (으로)
    for (const [d, ro] of [["1", "로"], ["7", "로"], ["8", "로"], ["3", "으로"], ["6", "으로"]] as const)
      expect(whats(tk({ text: `먼저 볼 것은 지수 ${d}`, em: "먼저" }), "B2-takeaway")).toEqual([`takeaway.em "먼저"는 text의 끝이 아니에요. "…${d}"${ro} 끝나는 조각으로 써요`]);
    // team-lead 1031 1 (real-4: "200일선 위예요", sent back four times as it was): the text's end with no digit and no id,
    // as many last words as fit 16; none: em goes. DD 1124: the end is shown as the words to write (no "…"), 로/으로 by ro()
    expect(whats(tk({ text: "스프레드는 {hy}예요", em: "{hy}예요" }), "B2-takeaway")).toEqual(['takeaway.em "{hy}예요"에 {id}가 있어요. text의 끝에 {id} 없는 조각이 없어요. em을 빼요']);
    expect(whats(tk({ text: "스프레드는 3번째예요", em: "3번째예요" }), "B2-takeaway")).toEqual(['takeaway.em "3번째예요"에 숫자가 있어요. text의 끝에 숫자 없는 조각이 없어요. em을 빼요']);
    expect(whats(tk({ text: "위험 신호는 있지만 지수는 200일선 위예요", em: "200일선 위예요" }), "B2-takeaway")).toEqual(['takeaway.em "200일선 위예요"에 숫자가 있어요. em을 숫자 없는 끝 조각 "위예요"로 바꾸거나 빼요']);
    expect(whats(tk({ text: "지표는 200일선 아래 신용 쪽", em: "200일선 아래 신용 쪽" }), "B2-takeaway")).toEqual(['takeaway.em "200일선 아래 신용 쪽"에 숫자가 있어요. em을 숫자 없는 끝 조각 "아래 신용 쪽"으로 바꾸거나 빼요']);
    expect(whats(tk({ text: "{hy} 뒤로 넓어지는 쪽으로 천천히 움직여요", em: "{hy} 뒤 3번" }), "B2-takeaway")).toEqual([
      'takeaway.em "{hy} 뒤 3번"에 숫자와 {id}가 있어요. em을 숫자와 {id} 없는 끝 조각 "쪽으로 천천히 움직여요"로 바꾸거나 빼요',
      'takeaway.em "{hy} 뒤 3번"은 text의 끝이 아니에요. "…움직여요"로 끝나는 조각으로 써요',
    ]);
    expect(whats(tk({ text: "신용 쪽을 먼저 봐요", em: "" }), "schema")).toEqual(["takeaway.em은 글로 써요(없으면 빼요)"]);
    expect(whats(tk("신용 쪽을 먼저 봐요"), "schema")).toEqual(["takeaway는 {text, em?}이에요"]);
    expect(whats(tk(["신용"]), "schema")).toEqual(["takeaway는 {text, em?}이에요"]);
    // the text is a text of the slide's: 해요체, lint, where a reading is now
    expect(whats(tk({ text: "신용 쪽이 판정을 이끈다" }), "B2-voice")).toEqual(['takeaway.text: 해요체로 써요("이끈다")']);
    expect(whats(tk({ text: "VIX는 {vix_th} 위예요" }), "B2-relation")).toEqual(['takeaway.text: "위예요"는 맞지 않아요. VIX는 악화 신호 기준 아래예요(20.00 < 25)']);
    expect([TAKEAWAY_TEXT, TAKEAWAY_EM]).toEqual([40, 16]);
  });
});

describe("deck-4a-2: the tab row leaves the edition its room (MF 1938 3)", () => {
  test("with the board, 1152 less the edition at 15 px and 48 (DD 2152 2); forty characters over seven tabs fit beside the widest edition, over eight 2 px past it", async () => {
    const { data } = await daily();
    const widest = "12월 31일 23:59 기준";
    const room = Math.floor(TABS_W - textW(widest, BOARD_PX) - BOARD_GAP);
    const spec = spec4a();
    // six tabs of 45 characters (the 45 DECK_MENU_NOTE allows): under 1152, not beside the board
    const tabs = WIDE_TABS;
    expect(tabs.join("").length).toBe(45);
    const w = tabs.reduce((x, t) => x + textW(t, 19), 0) + 28 * 5;
    expect(w > room && w <= TABS_W).toBe(true);
    const renamed = (sp: DeckSpec) => {
      const map = new Map(sp.sections.map((x, i) => [x, tabs[i]!]));
      return { ...sp, sections: tabs, slides: sp.slides.map((x) => (x.section ? ({ ...x, section: map.get(x.section) } as Slide) : x)) };
    };
    expect(whats(validateDeck(renamed(spec), data), "limit")).toEqual([]);
    expect(whats(validateDeck(renamed(spec), data, { board: widest }), "limit")).toEqual([`탭 줄이 ${room}px보다 넓어요(오른쪽에 판 이름이 있어요. 섹션 이름을 줄여요)`]);
    // forty characters: seven tabs beside the widest edition (928 px); eight tabs of five syllables are 956 px, 2 px past
    // the widest edition's 954, and the check says so (beside 18:10 기준, 964, they fit). DECK_MENU_NOTE_4A's 39 (DD 2231
    // 1): eight tabs are 937 px, beside every edition
    const tabW = (t: string[]) => t.reduce((x, y) => x + textW(y, 19), 0) + 28 * (t.length - 1);
    const seven = ["가나다라마바", "가나다라마사", "가나다라마아", "가나다라마자", "가나다라마차", "가나다라마", "가나다라바"];
    const eight = Array.from({ length: 8 }, (_, i) => `가나다라${"마바사아자차카타"[i]}`);
    expect([seven.join("").length, eight.join("").length]).toEqual([40, 40]);
    expect([tabW(seven), tabW(eight)]).toEqual([928, 956]);
    const withTabs = (sp: DeckSpec, t: string[]) => {
      const map = new Map(sp.sections.map((x, i) => [x, t[i] ?? t.at(-1)!]));
      return { ...sp, sections: t, slides: sp.slides.map((x) => (x.section ? ({ ...x, section: map.get(x.section) } as Slide) : x)) };
    };
    const tabFails = (t: string[], board: string) => whats(validateDeck(withTabs(spec, t), data, { board }), "limit").filter((x) => x.startsWith("탭 줄"));
    expect(tabFails(seven, widest)).toEqual([]);
    expect(tabFails(eight, widest)).toEqual(["탭 줄이 954px보다 넓어요(오른쪽에 판 이름이 있어요. 섹션 이름을 줄여요)"]);
    expect(tabFails(eight, "12월 1일 18:10 기준")).toEqual([]);
    const eight39 = [...eight.slice(0, 7), "가나다라"];
    expect([eight39.join("").length, tabW(eight39)]).toEqual([39, 937]);
    expect(tabFails(eight39, widest)).toEqual([]);
    expect([TABS_W, BOARD_PX, BOARD_GAP, room]).toEqual([1152, 15, 48, 954]);
  });
});

describe("deck-4a-2: FA4-12 takes stat-cards too (DD 2152 3)", () => {
  /** the spec with slide i's content at slide j and j's at i, each keeping its section */
  const swap = (spec: DeckSpec, i: number, j: number) => {
    const [a, b] = [spec.slides[i]!, spec.slides[j]!];
    spec.slides[i] = { ...b, section: a.section } as Slide;
    spec.slides[j] = { ...a, section: b.section } as Slide;
    return spec;
  };

  test("stat-cards alone in the first three passes; neither: the words name stat-cards only to a deck that may use it", async () => {
    const { w, a, data, snap } = await daily();
    const first = swap(spec4a(), 1, 3);
    expect(first.slides.slice(0, 3).map((x) => x.kind)).toEqual(["hero", "stat-cards", "signal-board"]);
    expect(validateDeck(first, data, { board: data.edition, kinds: snap.kinds })).toEqual([]);
    const neither = swap(spec4a(), 1, 4);
    expect(neither.slides.slice(0, 3).map((x) => x.kind)).not.toContain("numbers3");
    expect(neither.slides.slice(0, 3).map((x) => x.kind)).not.toContain("stat-cards");
    expect(snap.kinds).toContain("stat-cards");
    expect(whats(validateDeck(neither, data, { kinds: snap.kinds }), "FA4-12")).toEqual(["numbers3나 stat-cards가 첫 3장 안에 있어야 해요"]);
    expect(whats(validateDeck(neither, data), "FA4-12")).toEqual(["numbers3가 첫 3장 안에 있어야 해요"]);
    // the model is told it as the tool says it
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: neither });
    expect(isRefusal(got) && got.fails!.filter((f) => f.rule === "FA4-12").map((f) => f.what)).toEqual(["numbers3나 stat-cards가 첫 3장 안에 있어야 해요"]);
  });

  test("off (HEAD's menu): the words are numbers3's as before", async () => {
    const { w, a, snap } = await daily(false);
    expect(snap.kinds).not.toContain("stat-cards");
    const spec = dailySpec();
    const moved = [spec.slides[0]!, spec.slides[2]!, spec.slides[3]!, spec.slides[1]!, ...spec.slides.slice(4)];
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: { ...spec, slides: moved } });
    expect(isRefusal(got) && got.fails!.filter((f) => f.rule === "FA4-12").map((f) => f.what)).toEqual(["numbers3가 첫 3장 안에 있어야 해요"]);
  });
});

describe("deck-4a-2: the dividers (DD 1814 B3, MF 1938 5)", () => {
  const sl = (kind: string, section?: string, x: Record<string, unknown> = {}) => ({ kind, kicker: "k", headline: "h", ...(section ? { section } : {}), ...x }) as unknown as Slide;
  const divs = (pages: DeckPage[]) => pages.flatMap((p, i) => (p.kind === "divider" ? [{ at: i, ...(p as DividerSlide) }] : []));

  test("before the first issue+capture and the first level-chart, 01 and 02 in the deck's order, the next slide's tab", () => {
    const slides = [sl("hero"), sl("numbers3", "결론"), sl("issue+capture", "이슈"), sl("issue+capture", "이슈"), sl("level-chart", "레벨", { symbol: "SOXL" }), sl("risks", "레벨"), sl("level-chart", "레벨", { symbol: "TQQQ" }), sl("disclaimer")];
    const pages = withDividers(slides);
    expect(pages.length).toBe(slides.length + 2);
    expect(pages.filter((p) => p.kind !== "divider")).toEqual(slides);
    expect(divs(pages)).toEqual([
      { at: 2, kind: "divider", no: "01", section: "이슈", title: DIVIDER_ISSUE.title, line: DIVIDER_ISSUE.line, icon: DIVIDER_ICONS.issue },
      { at: 5, kind: "divider", no: "02", section: "레벨", title: "SOXL · TQQQ", line: DIVIDER_LEVEL_LINE, icon: DIVIDER_ICONS.level },
    ]);
    expect([DIVIDER_ICONS.issue, DIVIDER_ICONS.level]).toEqual(["newspaper", "candles"]);
  });

  test("levels first: 01 is the levels'; four symbols: three and 외 1; one kind only: one divider; neither: none", () => {
    const lv = (sym: string) => sl("level-chart", "레벨", { symbol: sym });
    const first = withDividers([sl("hero"), lv("A"), lv("B"), sl("issue+capture", "이슈"), lv("C"), lv("D"), sl("disclaimer")]);
    expect(divs(first).map((d) => [d.at, d.no, d.title])).toEqual([[1, "01", "A · B · C 외 1"], [4, "02", "오늘의 이슈"]]);
    expect(divs(withDividers([sl("hero"), lv("A"), sl("disclaimer")])).map((d) => [d.at, d.no, d.title])).toEqual([[1, "01", "A"]]);
    expect(divs(withDividers([sl("hero"), sl("issue+capture", "이슈"), sl("disclaimer")])).map((d) => [d.at, d.no])).toEqual([[1, "01"]]);
    expect(withDividers(dailySpec().slides)).toEqual(dailySpec().slides);
    // a symbol drawn twice is named once
    expect(divs(withDividers([lv("A"), lv("A"), lv("B")]))[0]!.title).toBe("A · B");
  });
});

describe("deck-4a-2: behind DECK4A_DRAWN (on since 4a-3 draws deck-4a; deps.deck4a sets it in tests)", () => {
  test("off: no deck-4a kind offered, no series, no takeaway line, the 45-character note, the tool's kinds without them", async () => {
    expect(DECK4A_DRAWN).toBe(true);
    const { w, a, snap } = await daily(false);
    for (const k of DECK4A_KINDS) expect(snap.kinds).not.toContain(k);
    // a symbol deck's too
    idb.addWatch(w.h.db, { user_id: a.id, symbol: "SOXL", market: "US", name: "SOXL", added_at: EIGHT });
    const sym = await deckSnapshot(w.h.app.core, a.id, "symbol", "SOXL", w.h.app.core.now());
    expect(sym.ok && DECK4A_KINDS.filter((k) => sym.snap.kinds.includes(k))).toEqual([]);
    const t = tool(w, a.id);
    const menu = await t.run({ kind: "daily" }, ctxOf(w, a));
    const d = menu.data as { menu: DeckMenu; shapes: Record<string, string>; takeaway?: string; note: string };
    expect([d.menu.series, d.takeaway, d.note]).toEqual([undefined, undefined, DECK_MENU_NOTE]);
    const kinds = enumOf(t);
    // talk: only with PICKLE_INVEST_X on (snap-x-search; deck-talk.test holds it)
    expect(kinds).toEqual(DECK_KINDS.filter((k) => !DECK4A_KINDS.includes(k) && k !== "talk"));
    // a deck that writes one anyway is told the kind is not this deck's
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: spec4a() });
    expect(isRefusal(got) && got.fails!.filter((f) => f.rule === "schema").map((f) => [f.slide, f.what])).toEqual([
      [4, "이 심층판에서는 stat-cards 장을 쓸 수 없어요"],
      [13, "이 심층판에서는 line-threshold 장을 쓸 수 없어요"],
      [18, "이 심층판에서는 market-table 장을 쓸 수 없어요"],
    ]);
  });

  test("on: the three offered with their data, the menu's series, the takeaway line and the 39-character note naming stat-cards for the first three, the tool's kinds all", async () => {
    const { w, a, snap, data } = await daily(true);
    expect(snap.kinds.slice(-3)).toEqual(["stat-cards", "line-threshold", "market-table"]);
    const t = tool(w, a.id);
    const menu = await t.run({ kind: "daily" }, ctxOf(w, a));
    const d = menu.data as { menu: DeckMenu; shapes: Record<string, string>; takeaway?: string; note: string };
    expect(d.menu.series).toEqual(Object.keys(data.series!));
    // DD 2231: 39 characters (eight tabs fit beside every edition), and stat-cards beside numbers3 to a deck that may use it
    expect([d.takeaway, d.note]).toEqual([DECK_TAKEAWAY, DECK_FIRST3_STAT(DECK_MENU_NOTE_4A)]);
    expect(DECK_MENU_NOTE_4A).toContain("all of them at most 39 together");
    expect(DECK_MENU_NOTE_4A.replace("at most 39 together", "at most 45 together")).toBe(DECK_MENU_NOTE);
    expect(d.note).toContain("puts a numbers3 or a stat-cards among its first three slides");
    expect(DECK_FIRST3_STAT(DECK_MENU_NOTE_4A)).not.toBe(DECK_MENU_NOTE_4A);
    // a deck without stat-cards among its kinds keeps numbers3 alone
    expect(deckMenuData({ ...d.menu, kinds: d.menu.kinds.filter((k) => k !== "stat-cards") }, true).note).toBe(DECK_MENU_NOTE_4A);
    for (const k of DECK4A_KINDS) expect(d.shapes[k]).toBe(DECK_SHAPES[k]!);
    // the contract's 12 KB menu, the tool's 16 KB result
    expect(Buffer.byteLength(JSON.stringify(d.menu))).toBeLessThanOrEqual(12 * 1024);
    expect(Buffer.byteLength(JSON.stringify(menu))).toBeLessThanOrEqual(16 * 1024);
    const kinds = enumOf(t);
    expect(kinds).toEqual(DECK_KINDS.filter((k) => k !== "talk"));
    // the deck starts; the tab row is held beside the edition
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: spec4a() });
    if (isRefusal(got)) throw new Error(JSON.stringify(got.fails));
    await w.decks.idle();
    expect(w.decks.deckCard(a.id, got.deckId)).toMatchObject({ state: "ready", meta: "24장 · PDF" });
    const wide = spec4a();
    const tabs = WIDE_TABS;
    const map = new Map(wide.sections.map((x, i) => [x, tabs[i]!]));
    const renamed = { ...wide, sections: tabs, slides: wide.slides.map((x) => (x.section ? ({ ...x, section: map.get(x.section) } as Slide) : x)) };
    w.h.clock.t += 3_600_000;
    const refused = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: renamed });
    expect(isRefusal(refused) && refused.fails!.filter((f) => f.rule === "limit").map((f) => f.what)).toEqual([expect.stringMatching(/^탭 줄이 \d+px보다 넓어요\(오른쪽에 판 이름이 있어요/)]);
  });

  test("on: a deck with a level-chart goes to the build with its divider, and the card counts the PDF's pages", async () => {
    const w = await world({ deck4a: true });
    const a = await w.person("alice");
    await judge(w);
    idb.addWatch(w.h.db, { user_id: a.id, symbol: "SOXL", market: "US", name: "SOXL", added_at: EIGHT });
    idb.insertRule(w.h.db, { id: "r_stop", user_id: a.id, symbol: "SOXL", kind: "stop", direction: "below", level: null, price: 27, lo: null, hi: null, action: "notify", once: 0, buffer_pct: null, conditions_json: null, until_day: null, state: "armed", hit_at: null, hit_seq: 0, cleared_at: null, paused_at: null, seen_slot: null, real_confirmed_at: null, rev: 1, created_by: "person", created_at: EIGHT, updated_at: EIGHT } as never);
    const seen: DeckPages[] = [];
    const base = drawn();
    w.build.next = (spec, data, b) => {
      seen.push(spec);
      return base(spec, data, b);
    };
    const spec = dailySpec();
    spec.slides[9] = { kind: "level-chart", section: "금리", kicker: "레벨 차트", headline: "손절선과 익절선이에요", symbol: "SOXL", note: "손절선까지 거리를 봐요." } as never;
    // a symbol deck offers deck-4a's kinds with the day's reading's data
    const sym = await deckSnapshot(w.h.app.core, a.id, "symbol", "SOXL", w.h.app.core.now());
    expect(sym.ok && sym.snap.kinds.slice(-3)).toEqual(["stat-cards", "line-threshold", "market-table"]);
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "symbol", symbol: "SOXL", spec });
    if (isRefusal(got)) throw new Error(JSON.stringify(got.fails));
    expect(w.decks.deckCard(a.id, got.deckId)).toMatchObject({ state: "making", progress: { done: 0, total: 25 } });
    await w.decks.idle();
    const pages: DeckPage[] = seen[0]!.slides;
    expect(pages.length).toBe(25);
    expect(pages[9]).toEqual({ kind: "divider", no: "01", section: "금리", title: "SOXL", line: DIVIDER_LEVEL_LINE, icon: "candles" });
    expect(pages.filter((p) => p.kind !== "divider")).toEqual(spec.slides);
    // the stored spec is the model's: a retry puts the same divider in again
    expect((JSON.parse(deckRow(w, got.deckId).spec_json as string) as DeckSpec).slides.length).toBe(24);
    expect(w.decks.deckCard(a.id, got.deckId)).toMatchObject({ state: "ready", meta: "25장 · PDF" });
  });

  test("deck4aKinds: stat-cards with three readings of their own (lines do not count), line-threshold with a series, market-table with rows", async () => {
    const { data } = await daily();
    expect(deck4aKinds(data.figures, data)).toEqual(["stat-cards", "line-threshold", "market-table"]);
    const lines = Object.fromEntries(Object.entries(data.figures).filter(([, f]) => f.role === "threshold" || f.of));
    const two = { ...lines, vix: data.figures.vix!, hy: data.figures.hy! };
    expect(deck4aKinds(two, {})).toEqual([]);
    expect(deck4aKinds({ ...two, unrate: data.figures.unrate! }, { series: {}, market: { rows: [] } })).toEqual(["stat-cards"]);
  });
});

describe("deck-4a-2: the menu's shapes are the checks' (DECK_SHAPES, DECK_TAKEAWAY)", () => {
  test("each new field's limit is in its shape; the takeaway's in DECK_TAKEAWAY", async () => {
    const spec = spec4a();
    const two = s({ kind: "line-threshold", kicker: "선", headline: "두 판", panels: [{ ref: "hy", note: "가" }, { ref: "vix", note: "나" }], takeaway: { text: "다" } } as never, "위험");
    const want: [Slide, string][] = [
      [spec.slides[3]!, DECK_SHAPES["stat-cards"]!],
      [spec.slides[12]!, DECK_SHAPES["line-threshold"]!],
      [two, DECK_SHAPES["line-threshold"]!],
      [spec.slides[17]!, DECK_SHAPES["market-table"]!],
      [spec.slides[1]!, DECK_TAKEAWAY],
    ];
    for (const [slide, shape] of want)
      for (const t of modelTexts(slide)) {
        if (t.field === "kicker" || t.field === "headline") {
          expect(DECK_SLIDE_BASE).toContain(`${t.field} ≤${t.max}`);
          continue;
        }
        // numbers3's own fields are invest-report-tool's shapes test's; its takeaway is here
        if (slide.kind === "numbers3" && !t.field.startsWith("takeaway")) continue;
        const field = t.field.split(".").at(-1)!.replace(/\[\d+\]/g, "");
        const told = field === "text" ? DECK_TAKEAWAY : shape;
        // two panels: "≤40 each with two"
        expect([slide.kind, t.field, told.includes(`${field} ≤${t.max}`) || told.includes(`${field} ≤${PANEL_NOTE_ONE} with one panel, ≤${t.max} each with two`)]).toEqual([slide.kind, t.field, true]);
      }
    expect(DECK_TAKEAWAY).toContain(`em? ≤${TAKEAWAY_EM}`);
    expect(DECK_SHAPES["line-threshold"]).toContain(`note ≤${PANEL_NOTE_ONE} with one panel, ≤${PANEL_NOTE_TWO} each with two`);
    expect(DECK_TAKEAWAY).toContain("only on stat-cards, numbers3, line-threshold and table, never another kind");
  });

  test("DD 1955 2: hy and hy_from_low draw gauge; no figure draws shield", () => {
    expect([FIGURE_ICONS.hy, FIGURE_ICONS.hy_from_low]).toEqual(["gauge", "gauge"]);
    expect(Object.values(FIGURE_ICONS)).not.toContain("shield");
  });
});
