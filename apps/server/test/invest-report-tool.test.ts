/**
 * deck-3b s2: the model's invest_report tool (SERVER-CONTRACT "Invest (deck-3b) — 심층판"; agent-runtime 0150; team-lead
 * 0150, 1019). Two calls in one turn: the menu, then the deck. Offered in the person's own turns only, refused in a call;
 * the turn's third deck_invalid is the sentence alone (team-lead 1309); an older turn's deck and menu are not sent again. The market is
 * deck-world's synthetic one and the build a fake: nothing real is called.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createRunTurn, DEFAULT_MAX_STEPS, type LlmChunk, type LlmClient, type LlmMessage, type LlmRequest, type ToolContext, type ToolDef, type ToolResult } from "@pickle/agent";
import type { AgentEvent, Card, InvestDeckCard } from "@pickle/protocol";
import { DECK_INVALID, DECK_MAKING, DECK_STARTED, type DeckMenu } from "../src/deck/job.ts";
import { modelTexts } from "../src/deck/validate.ts";
import { DECK4A_KINDS, DECK_KINDS, type DeckKind, type Slide } from "../src/deck/types.ts";
import { compactDeckCalls, DECK_MENU_REPLAY } from "../src/history.ts";
import * as idb from "../src/invest/db.ts";
import { deckFixNote, DECK_FIRST3_STAT, DECK_MENU_NOTE, DECK_MENU_NOTE_4A, DECK_RELAY_NOTE, DECK_SHAPES, DECK_SLIDE_BASE, DECK_STARTED_NOTE, DECK_TAKEAWAY, DECK_VOICE, investTools } from "../src/invest/tools.ts";
import { buildTools, executeTurn } from "../src/turns.ts";
import { deckFixture } from "./deck-fixtures.ts";
import { cardsOf, closeWorlds, dailySpec, EIGHT, FONT_PATH, judge, world, type World } from "./deck-world.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deckSnapshot } from "../src/deck/data.ts";
import { outcome } from "./helpers.ts";

afterEach(closeWorlds);

const tool = (w: World, uid: string, person = true): ToolDef | undefined => investTools(w.h.app.core, uid, { person }).find((t) => t.name === "invest_report");
const ctxOf = (w: World, p: { id: string; threadId: string }, o: Partial<ToolContext> = {}): ToolContext =>
  ({ userId: p.id, threadId: p.threadId, agentName: "모시", displayName: "앨리스", now: () => new Date(w.h.clock.t), status: () => {}, mode: "text", ...o }) as unknown as ToolContext;
const deckArgs = (spec = dailySpec()) => ({ kind: "daily", sections: spec.sections, summary: spec.summary, slides: spec.slides });

describe("which turns get invest_report", () => {
  test("the person's own turns: a line they typed, or a follow-up answering their lines; never a schedule's or a briefing's", async () => {
    const w = await world();
    const a = await w.person("alice");
    const names = (person: boolean) => buildTools(w.h.app.core, "main", undefined, "on", a.id, false, person).map((t) => t.name);
    expect(names(true)).toContain("invest_report");
    expect(names(false)).not.toContain("invest_report");
    expect(names(false)).toContain("invest_snapshot"); // the other invest tools stay
    // with someone else in the thread: none of them
    expect(buildTools(w.h.app.core, "main", undefined, "on", a.id, true, true).map((t) => t.name)).not.toContain("invest_report");
    const lease = await w.h.launcher.acquire(a.id);
    const offered = async (o: { initiatedBy: "user" | "system"; forSteered?: string[] }) => {
      await executeTurn(w.h.app.core, { userId: a.id, threadId: a.threadId, userText: "심층판 만들어 줘", userMessage: null, mode: "text", lease, sink: () => {}, ...o });
      return w.h.turns.inputs.at(-1)!.tools.some((t) => t.name === "invest_report");
    };
    expect(await offered({ initiatedBy: "user" })).toBe(true);
    expect(await offered({ initiatedBy: "system" })).toBe(false);
    expect(await offered({ initiatedBy: "system", forSteered: ["m_line"] })).toBe(true);
    lease.release();
    await w.h.app.core.idle();
  });

  test("its description and parameters: when to use it, the two calls, structure without sample words", async () => {
    const w = await world();
    const a = await w.person("alice");
    const t = tool(w, a.id)!;
    for (const s of ["Only when they ask for one (심층판, a PDF report, a deck) in this turn; never on your own.", "First call with kind (and symbol) alone", "Then write the deck from that menu and call again with sections, summary and slides.", "Not in a call."])
      expect(t.description).toContain(s);
    const props = (t.parameters as { properties: Record<string, { items?: { properties?: Record<string, { enum?: string[] }>; required?: string[] } }> }).properties;
    expect(Object.keys(props)).toEqual(["kind", "symbol", "sections", "summary", "slides"]);
    // deck-4a-2: its kinds only once the deck draws them — on since 4a-3 (DECK4A_DRAWN; deck-4a2.test holds the enum without)
    // snap-x-search: talk only with PICKLE_INVEST_X on (off here; deck-talk.test holds the enum with it)
    expect(props.slides!.items!.properties!.kind!.enum).toEqual(DECK_KINDS.filter((k) => k !== "talk"));
    expect(props.slides!.items!.required).toEqual(["kind", "kicker", "headline"]);
    expect(t.title({ kind: "daily" })).toBe("일일 심층판 자료 확인");
    expect(t.title({ kind: "symbol", symbol: "soxl", slides: [] })).toBe("SOXL 심층판 만들기");
    // deck-3c-4b (DD 0905 5-5, team-lead 0832): no words to the person before the menu
    expect(t.description).toEndWith(" Make the first call before you write anything to the person: no preamble, no plan.");
  });

  test("deck-3c-4b: the menu's new words, as DD 0905 5 wrote them (a figure in one table, a stop on its level-chart, a level-chart's own note)", () => {
    for (const s of ["Each figure goes in at most one table or appendix, and no table repeats a figure a numbers3 slide shows.", "A stop is drawn by its symbol's level-chart. Call it on another slide only when the stop is that slide's point, as an if-then on it."])
      expect([s, DECK_MENU_NOTE.includes(s)]).toEqual([s, true]);
    // DD 1716-b: the menu has no ids for a symbol's own lines (20·50·200일, VWAP), so the note is not asked to place it among them
    expect(DECK_SHAPES["level-chart"]).toEndWith("; the note says where this symbol stands and its distance to the stop, by the menu's ids; two level-charts never share a note");
  });

  test("deck-3c-5: a stop's distance prints with its side (DD 1716-b, 1728-b; real-9 16장 손절까지 25.0% 아래 남았어요), and a risk item's state is told with the summary's", () => {
    expect(DECK_MENU_NOTE).toContain("A stop's distance (_stop_gap) prints with its side (25.0% below the close): use it to say where the stop line sits, never as an amount still left.");
    expect(DECK_MENU_NOTE).toContain("A summary line or a risk item that says a reading is above or below a line says what the menu's values show now.");
  });
});

describe("the menu, then the deck", () => {
  test("the first call gives the menu with each listed kind's fields; the second starts the deck and gives its card and the start sentence", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const t = tool(w, a.id)!;
    const menu = await t.run({ kind: "daily" }, ctxOf(w, a));
    expect(menu.ok).toBe(true);
    expect(menu.summary).toBe("12월 1일 일일 심층판 자료를 받았어요");
    const d = menu.data as { menu: DeckMenu; slide: string; shapes: Record<string, string>; note: string };
    expect(d.menu).toEqual((await w.decks.deckData(a.id, "daily")) as DeckMenu);
    expect(Object.keys(d.shapes)).toEqual(d.menu.kinds);
    for (const k of d.menu.kinds) expect(d.shapes[k]).toBe(DECK_SHAPES[k]!);
    // deck-4a drawn (on since 4a-3): the 4a note (deck-4a2.test holds the one without)
    // the daily world offers stat-cards: the note names it beside numbers3 (DD 2231 2)
    expect(d.menu.kinds).toContain("stat-cards");
    expect([d.slide, d.note]).toEqual([DECK_SLIDE_BASE, DECK_FIRST3_STAT(DECK_MENU_NOTE_4A)]);
    expect(new TextEncoder().encode(JSON.stringify(menu.data)).length).toBeLessThanOrEqual(t.maxResultBytes!);
    // nothing started by the menu
    expect(w.h.db.sql.query("SELECT COUNT(*) AS n FROM invest_decks").get()).toEqual({ n: 0 });

    const made = await t.run(deckArgs(), ctxOf(w, a));
    expect(made.ok).toBe(true);
    expect(made.summary).toBe(DECK_STARTED);
    const card = made.card as InvestDeckCard;
    expect(card).toEqual({ type: "invest_deck", deckId: expect.stringMatching(/^dk_/), state: "making", name: "12월 1일 일일 심층판", progress: { done: 0, total: 24 } });
    expect(made.data).toEqual({ deckId: card.deckId, sentence: DECK_STARTED, note: DECK_STARTED_NOTE });
    await w.decks.idle();
    expect(w.decks.deckCard(a.id, card.deckId)!.state).toBe("ready");
  });

  test("the largest menu (a daily deck with its three charts) as the loop sends it: within the tool's cap, so it reaches the model whole", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    for (const sym of ["SOXL", "TQQQ", "QQQ", "SPY"]) {
      idb.addWatch(w.h.db, { user_id: a.id, symbol: sym, market: "US", name: sym, added_at: EIGHT });
      idb.insertRule(w.h.db, { id: `r_${sym}`, user_id: a.id, symbol: sym, kind: "stop", direction: "below", level: null, price: 5, lo: null, hi: null, action: "notify", once: 0, buffer_pct: null, conditions_json: null, until_day: null, state: "armed", hit_at: null, hit_seq: 0, cleared_at: null, paused_at: null, seen_slot: null, real_confirmed_at: null, rev: 1, created_by: "person", created_at: EIGHT, updated_at: EIGHT } as never);
    }
    const t = tool(w, a.id)!;
    const r = await t.run({ kind: "daily" }, ctxOf(w, a));
    const d = r.data as { menu: DeckMenu; shapes: Record<string, string> };
    expect(d.menu.charts.length).toBe(3);
    expect(Object.keys(d.shapes)).toContain("level-chart");
    // the agent loop's tool message: {ok, summary, data}, cut at maxResultBytes (a cut one is no longer JSON)
    const sent = JSON.stringify({ ok: r.ok, summary: r.summary, data: r.data });
    expect(new TextEncoder().encode(sent).length).toBeLessThanOrEqual(t.maxResultBytes!);
    expect(t.maxResultBytes).toBe(16 * 1024);
  });

  test("a deck before its menu in this turn is refused, and so is one for another kind or symbol; the next turn's tool has seen no menu", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    idb.addWatch(w.h.db, { user_id: a.id, symbol: "SOXL", market: "US", name: "SOXL", added_at: EIGHT });
    const t = tool(w, a.id)!;
    const first = await t.run(deckArgs(), ctxOf(w, a));
    expect([first.ok, (first.data as { error: string }).error]).toEqual([false, "menu_first"]);
    expect((await t.run({ kind: "symbol", symbol: "SOXL" }, ctxOf(w, a))).ok).toBe(true);
    expect(((await t.run(deckArgs(), ctxOf(w, a))).data as { error: string }).error).toBe("menu_first"); // the daily menu was not asked
    expect((await t.run({ kind: "daily" }, ctxOf(w, a))).ok).toBe(true);
    expect((await tool(w, a.id)!.run(deckArgs(), ctxOf(w, a))).data).toMatchObject({ error: "menu_first" }); // a new turn's tool
    expect(w.h.db.sql.query("SELECT COUNT(*) AS n FROM invest_decks").get()).toEqual({ n: 0 });
  });

  test("a deck for another symbol than the turn's menu, or a symbol deck after only the daily menu, is refused as menu_first (team-lead 1752 D5)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    for (const sym of ["SOXL", "TQQQ"]) idb.addWatch(w.h.db, { user_id: a.id, symbol: sym, market: "US", name: sym, added_at: EIGHT });
    const symbolDeck = (symbol: string) => ({ ...deckArgs(), kind: "symbol", symbol });
    const error = (r: ToolResult) => (r.data as { error?: string }).error;
    // the daily menu alone: a symbol deck is menu_first
    const d = tool(w, a.id)!;
    expect((await d.run({ kind: "daily" }, ctxOf(w, a))).ok).toBe(true);
    const sym = await d.run(symbolDeck("SOXL"), ctxOf(w, a));
    expect([sym.ok, error(sym)]).toEqual([false, "menu_first"]);
    // SOXL's menu: a TQQQ deck is menu_first
    const t = tool(w, a.id)!;
    expect((await t.run({ kind: "symbol", symbol: "SOXL" }, ctxOf(w, a))).ok).toBe(true);
    const other = await t.run(symbolDeck("TQQQ"), ctxOf(w, a));
    expect([other.ok, error(other)]).toEqual([false, "menu_first"]);
    expect(w.h.db.sql.query("SELECT COUNT(*) AS n FROM invest_decks").get()).toEqual({ n: 0 });
    // TQQQ's own menu asked, the same deck starts
    expect((await t.run({ kind: "symbol", symbol: "TQQQ" }, ctxOf(w, a))).ok).toBe(true);
    const own = await t.run(symbolDeck("TQQQ"), ctxOf(w, a));
    expect([own.ok, own.summary]).toEqual([true, DECK_STARTED]);
    await w.decks.idle();
    expect(w.h.db.sql.query("SELECT symbol FROM invest_decks").all()).toEqual([{ symbol: "TQQQ" }]);
  });

  test("the turn's first and second deck_invalid each give their fails to fix; the third, the sentence alone; none starts or counts (team-lead 1309)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const t = tool(w, a.id)!;
    await t.run({ kind: "daily" }, ctxOf(w, a));
    const bad = dailySpec();
    bad.slides[2] = { ...bad.slides[2]!, headline: "VIX는 20이에요" };
    const one = await t.run(deckArgs(bad), ctxOf(w, a));
    expect(one).toEqual({ ok: false, summary: "심층판 초안을 고치고 있어요", data: { error: "deck_invalid", fails: [{ slide: 3, rule: "FA4-9", what: 'headline: 숫자는 데이터 id로 써요: "20이에요"' }], note: deckFixNote(2), ifNotMade: DECK_INVALID } });
    // the second draft brings a new fail of its own (real-1's did): its fails come back too
    const worse = dailySpec();
    worse.slides[3] = { ...worse.slides[3]!, kicker: "11개 지표" };
    const two = await t.run(deckArgs(worse), ctxOf(w, a));
    expect(two).toEqual({ ok: false, summary: "심층판 초안을 고치고 있어요", data: { error: "deck_invalid", fails: [{ slide: 4, rule: "FA4-9", what: 'kicker: 숫자는 데이터 id로 써요: "11개"' }], note: deckFixNote(1), ifNotMade: DECK_INVALID } });
    const three = await t.run(deckArgs(bad), ctxOf(w, a));
    expect(three).toEqual({ ok: false, summary: DECK_INVALID, data: { error: "deck_invalid", sentence: DECK_INVALID, note: DECK_RELAY_NOTE } });
    // team-lead 1935: each failed draft leaves one log line, its number and the rule ids counted; no words, name or value
    const lines = w.logs.filter((l) => l.event === "invest report deck refused");
    expect(lines.map((l) => [l.level, l.fields])).toEqual([1, 2, 3].map((n) => ["warn", { kind: "daily", draft: n, rules: "FA4-9×1" }]));
    expect(JSON.stringify(lines)).not.toMatch(/[가-힣]|alice|VIX|\d+\.\d+/);
    expect(w.h.db.sql.query("SELECT COUNT(*) AS n FROM invest_decks").get()).toEqual({ n: 0 });
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(0);
    // a fixed deck in the same turn still starts
    expect((await t.run(deckArgs(), ctxOf(w, a))).ok).toBe(true);
  });

  test("a symbol deck that fails logs its kind and no symbol (team-lead 1935); a deck that starts logs no refusal", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    idb.addWatch(w.h.db, { user_id: a.id, symbol: "SOXL", market: "US", name: "SOXL", added_at: EIGHT });
    const t = tool(w, a.id)!;
    expect((await t.run({ kind: "symbol", symbol: "SOXL" }, ctxOf(w, a))).ok).toBe(true);
    const bad = { ...deckArgs(), kind: "symbol", symbol: "SOXL", summary: ["VIX는 20이에요", ...dailySpec().summary.slice(1)] };
    const got = await t.run(bad, ctxOf(w, a));
    expect((got.data as { error: string }).error).toBe("deck_invalid");
    const lines = w.logs.filter((l) => l.event === "invest report deck refused");
    expect(lines).toHaveLength(1);
    expect((lines[0]!.fields as { kind: string; draft: number }).kind).toBe("symbol");
    expect((lines[0]!.fields as { draft: number }).draft).toBe(1);
    expect(JSON.stringify(lines)).not.toMatch(/SOXL|[가-힣]|alice/);
    const d = tool(w, a.id)!;
    expect((await d.run({ kind: "daily" }, ctxOf(w, a))).ok).toBe(true);
    expect((await d.run(deckArgs(), ctxOf(w, a))).ok).toBe(true);
    expect(w.logs.filter((l) => l.event === "invest report deck refused")).toHaveLength(1);
  });

  test("a person's turn has room for the menu, three drafts and the reply, and no more: the loop's default eight steps (team-lead 1339 D)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    w.h.turns.set(async () => outcome("네"));
    await (await w.h.req("POST", `/api/threads/${a.threadId}/messages`, { token: a.token, body: { text: "오늘 일일 심층판 만들어 줘" } })).text();
    await w.h.app.core.idle();
    const input = w.h.turns.inputs.at(-1)!;
    expect(input.tools.some((t) => t.name === "invest_report")).toBe(true);
    expect(Math.min(32, input.maxSteps ?? DEFAULT_MAX_STEPS)).toBeGreaterThanOrEqual(5);
    // no budget of its own: the loop's default ends a turn of endless broken drafts (packages/agent loop.test)
    expect(input.maxSteps).toBeUndefined();
    expect(DEFAULT_MAX_STEPS).toBe(8);
  });

  test("a draft that is no JSON gets the deck's own chip and is not one of the three: in a real loop, menu, fail, broken, fail, broken, then a fixed deck starts", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    expect(tool(w, a.id)!.badArgsSummary).toBe("심층판 초안을 고치고 있어요");
    const lease = await w.h.launcher.acquire(a.id);
    // no other tool of a person's turn names one: theirs stay 도구 호출 오류
    const all = buildTools(w.h.app.core, "main", undefined, "on", a.id, false, true);
    expect(all.filter((t) => t.badArgsSummary).map((t) => t.name)).toEqual(["invest_report"]);
    lease.release();
    const bad = dailySpec();
    bad.slides[2] = { ...bad.slides[2]!, headline: "VIX는 20이에요" };
    const good = JSON.stringify(deckArgs());
    const broken = good.replace('"kicker":"오늘의 결론"', '"kicker":"오늘의 결론")');
    expect(broken).not.toBe(good);
    const calls = [JSON.stringify({ kind: "daily" }), JSON.stringify(deckArgs(bad)), broken, JSON.stringify(deckArgs(bad)), broken, good];
    const seen: LlmRequest[] = [];
    let n = 0;
    const model = {
      async *stream(req: LlmRequest): AsyncGenerator<LlmChunk> {
        seen.push(JSON.parse(JSON.stringify(req)) as LlmRequest);
        const args = calls[n++];
        if (args !== undefined) {
          yield { type: "tool_calls", calls: [{ id: `call_${n}`, type: "function", function: { name: "invest_report", arguments: args } }] };
          yield { type: "finish", reason: "tool_calls" };
        } else {
          yield { type: "text", delta: DECK_STARTED };
          yield { type: "finish", reason: "stop" };
        }
      },
    } as unknown as LlmClient;
    const events: AgentEvent[] = [];
    w.h.turns.set((input, emit) => createRunTurn(model)(input, (e) => (events.push(e), emit(e))));
    await (await w.h.req("POST", `/api/threads/${a.threadId}/messages`, { token: a.token, body: { text: "오늘 일일 심층판 만들어 줘" } })).text();
    await w.h.app.core.idle();
    await w.decks.idle();
    expect(seen).toHaveLength(calls.length + 1);
    const results = seen.at(-1)!.messages.filter((m) => m.role === "tool").map((m) => JSON.parse(m.content as string) as { ok: boolean; error?: string; data?: { error?: string; fails?: unknown[]; sentence?: string } });
    expect(results.map((r) => (r.ok ? "ok" : (r.data?.error ?? r.error?.slice(0, 22))))).toEqual(["ok", "deck_invalid", "invalid JSON arguments", "deck_invalid", "invalid JSON arguments", "ok"]);
    // the second deck_invalid still gives its fails: the broken drafts were not counted
    expect(results[3]!.data!.fails!.length).toBeGreaterThan(0);
    expect(results[3]!.data!.sentence).toBeUndefined();
    const chips = events.flatMap((e) => (e.type === "tool" && e.tool.state !== "running" ? [`${e.tool.state} ${e.tool.summary}`] : []));
    expect(chips.slice(1, 5)).toEqual(["error 심층판 초안을 고치고 있어요", "error 심층판 초안을 고치고 있어요", "error 심층판 초안을 고치고 있어요", "error 심층판 초안을 고치고 있어요"]);
    expect(w.h.db.sql.query("SELECT COUNT(*) AS n FROM invest_decks").get()).toEqual({ n: 1 });
  });

  test("the server's refusals are passed on as they are: no data, not watched, one making, in a call", async () => {
    const w = await world();
    const a = await w.person("alice");
    const t = tool(w, a.id)!;
    expect(await t.run({ kind: "daily" }, ctxOf(w, a))).toEqual({ ok: false, summary: "시장 단계 판정이 없어서 심층판을 만들 수 없어요.", data: { error: "deck_no_data", sentence: "시장 단계 판정이 없어서 심층판을 만들 수 없어요.", note: DECK_RELAY_NOTE } });
    expect(await t.run({ kind: "symbol", symbol: "nvda" }, ctxOf(w, a))).toMatchObject({ ok: false, data: { error: "not_watched", sentence: "감시 종목에 먼저 추가해 주세요." } });
    expect(await t.run({ kind: "symbol" }, ctxOf(w, a))).toMatchObject({ ok: false, data: { error: "unknown_symbol" } });
    await judge(w);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.build.next = async () => {
      await held;
      return { ok: false, reason: "browser", sentence: "x", retry: false };
    };
    await t.run({ kind: "daily" }, ctxOf(w, a));
    expect((await t.run(deckArgs(), ctxOf(w, a))).ok).toBe(true);
    expect(await t.run({ kind: "daily" }, ctxOf(w, a))).toMatchObject({ ok: false, summary: DECK_MAKING, data: { error: "deck_making", sentence: DECK_MAKING } });
    expect(await t.run(deckArgs(), ctxOf(w, a))).toMatchObject({ ok: false, data: { error: "deck_making", sentence: DECK_MAKING } });
    release();
    // a call: refused before anything is read
    const voice = await t.run({ kind: "daily" }, ctxOf(w, a, { mode: "voice" }));
    expect([voice.ok, voice.summary, (voice.data as { error: string }).error]).toEqual([false, "통화 중에는 심층판을 만들 수 없어요", "voice"]);
  });

  test("no path, font path or data folder reaches what the model reads", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const t = tool(w, a.id)!;
    const seen: ToolResult[] = [await t.run({ kind: "daily" }, ctxOf(w, a))];
    const bad = dailySpec();
    bad.slides[2] = { ...bad.slides[2]!, headline: "VIX는 20이에요" };
    seen.push(await t.run(deckArgs(bad), ctxOf(w, a)), await t.run(deckArgs(), ctxOf(w, a)));
    w.build.next = async () => {
      throw new Error(`${FONT_PATH} ${w.h.dir}`);
    };
    await w.decks.idle();
    const text = JSON.stringify(seen);
    for (const leak of [FONT_PATH, "NotoSansKR", ".ttf", w.h.dir, "file:", "/Users/"]) expect(text).not.toContain(leak);
  });
});

describe("in a real turn", () => {
  test("two calls, the card in the turn's row with A17; a deck that failed within the turn shows failed, never making", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    w.build.next = async () => ({ ok: false, reason: "browser", sentence: "브라우저가 시작되지 않아서 심층판을 만들지 못했어요.", retry: true });
    const results: ToolResult[] = [];
    w.h.turns.set(async (input) => {
      const t = input.tools.find((x) => x.name === "invest_report")!;
      results.push(await t.run({ kind: "daily" }, input.ctx));
      const made = await t.run(deckArgs(), input.ctx);
      results.push(made);
      await w.decks.idle(); // the job fails before the turn ends
      return outcome(DECK_STARTED, { cards: [made.card as Card] });
    });
    const res = await w.h.req("POST", `/api/threads/${a.threadId}/messages`, { token: a.token, body: { text: "오늘 일일 심층판 만들어 줘" } });
    await res.text();
    await w.h.app.core.idle();
    expect(results.map((r) => r.ok)).toEqual([true, true]);
    const row = w.h.db.sql.query("SELECT id FROM messages WHERE thread_id = $t AND role = 'assistant' ORDER BY created_at DESC, rowid DESC LIMIT 1").get({ t: a.threadId }) as { id: string };
    const [card] = cardsOf(w, row.id);
    expect(card).toMatchObject({ type: "invest_deck", state: "failed", retry: true, disclaimer: true });
  });

  test("the thread's next turn gets the first turn's deck as its slide count and its menu as a note (the stored rows, compacted)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const call = (id: string, args: unknown): LlmMessage => ({ role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name: "invest_report", arguments: JSON.stringify(args) } }] });
    const sent = (id: string, r: ToolResult): LlmMessage => ({ role: "tool", tool_call_id: id, content: JSON.stringify({ ok: r.ok, summary: r.summary, data: r.data }) });
    w.h.turns.set(async (input) => {
      const t = input.tools.find((x) => x.name === "invest_report")!;
      const menu = await t.run({ kind: "daily" }, input.ctx);
      const made = await t.run(deckArgs(), input.ctx);
      return outcome(DECK_STARTED, { cards: [made.card as Card], messages: [call("c1", { kind: "daily" }), sent("c1", menu), call("c2", deckArgs()), sent("c2", made), { role: "assistant", content: DECK_STARTED }] });
    });
    await (await w.h.req("POST", `/api/threads/${a.threadId}/messages`, { token: a.token, body: { text: "오늘 일일 심층판 만들어 줘" } })).text();
    await w.h.app.core.idle();
    await w.decks.idle();
    w.h.turns.set(async () => outcome("네"));
    await (await w.h.req("POST", `/api/threads/${a.threadId}/messages`, { token: a.token, body: { text: "고마워" } })).text();
    await w.h.app.core.idle();
    const history = w.h.turns.inputs.at(-1)!.history;
    const calls = history.flatMap((m) => (m.role === "assistant" ? (m.tool_calls ?? []) : []));
    expect(calls.map((c) => JSON.parse(c.function.arguments))).toEqual([{ kind: "daily" }, { kind: "daily", slides: "(심층판 24장 — 여기선 생략)" }]);
    const results = history.filter((m): m is Extract<LlmMessage, { role: "tool" }> => m.role === "tool");
    expect(results[0]!.content).toBe(DECK_MENU_REPLAY);
    expect(JSON.parse(results[1]!.content as string)).toMatchObject({ ok: true, summary: DECK_STARTED });
    expect(JSON.stringify(history)).not.toContain('"figures"');
  });
});

describe("history: a deck and its menu are sent once, in their own turn (agent-runtime 0150)", () => {
  const call = (id: string, args: unknown): LlmMessage => ({ role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name: "invest_report", arguments: JSON.stringify(args) } }] });
  const result = (id: string, content: unknown): LlmMessage => ({ role: "tool", tool_call_id: id, content: JSON.stringify(content) });
  test("every replayed turn (the replay is earlier turns only): the slides become their count, a menu its note; the result keeps the deckId; a refusal and other tools stay", () => {
    const spec = dailySpec();
    const menu = { ok: true, summary: "12월 1일 일일 심층판 자료를 받았어요", data: { menu: { ok: true, figures: [{ id: "vix", text: "20.00" }] } } };
    const started = { ok: true, summary: DECK_STARTED, data: { deckId: "dk_one", sentence: DECK_STARTED } };
    const other: LlmMessage = { role: "assistant", content: "", tool_calls: [{ id: "w1", type: "function", function: { name: "invest_watch_list", arguments: "{}" } }] };
    const msgs: LlmMessage[] = [
      { role: "user", content: "심층판 만들어 줘" },
      call("c1", { kind: "daily" }),
      result("c1", menu),
      call("c2", deckArgs(spec)),
      result("c2", started),
      call("c0", { kind: "symbol", symbol: "NVDA" }),
      result("c0", { ok: false, summary: "감시 종목에 먼저 추가해 주세요." }),
      { role: "assistant", content: DECK_STARTED },
      { role: "user", content: "SOXL도 하나" },
      other,
      result("w1", { ok: true, data: { menu: "not a deck menu" } }),
      call("c3", { kind: "symbol", symbol: "SOXL" }),
      result("c3", menu),
      call("c4", { ...deckArgs(spec), kind: "symbol", symbol: "SOXL" }),
      result("c4", started),
    ];
    const out = compactDeckCalls(msgs);
    const args = (m: LlmMessage) => JSON.parse((m as { tool_calls: { function: { arguments: string } }[] }).tool_calls[0]!.function.arguments);
    expect(args(out[3]!)).toEqual({ kind: "daily", slides: "(심층판 24장 — 여기선 생략)" });
    expect(out[2]).toEqual({ role: "tool", tool_call_id: "c1", content: DECK_MENU_REPLAY });
    expect(out[4]).toEqual(msgs[4]); // the deckId stays
    expect(out[6]).toEqual(msgs[6]); // a refused menu is a sentence: kept
    expect(out[5]).toEqual(msgs[5]);
    // the turn just before this one too
    expect(args(out[13]!)).toEqual({ kind: "symbol", symbol: "SOXL", slides: "(심층판 24장 — 여기선 생략)" });
    expect(out[12]).toEqual({ role: "tool", tool_call_id: "c3", content: DECK_MENU_REPLAY });
    expect([out[9], out[10], out[14]]).toEqual([msgs[9], msgs[10], msgs[14]]);
    expect(JSON.stringify(out).length).toBeLessThan(JSON.stringify(msgs).length / 3);
    // nothing else changes
    const plain: LlmMessage[] = [{ role: "user", content: "안녕" }, { role: "assistant", content: "안녕하세요" }];
    expect(compactDeckCalls(plain)).toEqual(plain);
  });
});

describe("the notes the model reads (real-1, 11-30: 17 slides, digits for a stage and counts, a fix padded after the disclaimer; DD 1309-b, 1315)", () => {
  test("the menu's note and the fix note name the menu's slide limits, hero first and disclaimer last; the menu's note bans values in digits but keeps the menu's names as they are; no person's name; no Korean sample line in any note", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const menu = (await w.decks.deckData(a.id, "daily")) as DeckMenu;
    const count = `${menu.limits.slides[0]} to ${menu.limits.slides[1]} slides`;
    expect(DECK_MENU_NOTE).toContain(`${count} (count them before you call), hero first and disclaimer last`);
    expect(DECK_MENU_NOTE).toContain("Never write a value in digits, in any field: not a reading, a change, a stage, a count or a level.");
    expect(DECK_MENU_NOTE).toContain("a stage is a word from words in braces, and a count with no figure id is left out");
    expect(DECK_MENU_NOTE).toContain("Call a figure by its name in the menu, written exactly as it is there, digits and all, and never by a name of your own; a ticker and a period word (a tenor, a window, a moving average) are written as they are too.");
    expect(DECK_MENU_NOTE).toContain("No person's name anywhere in the deck.");
    expect(DECK_MENU_NOTE).not.toContain("No digit in anything");
    for (const n of [deckFixNote(2), deckFixNote(1)]) {
      // team-lead 1646 1 (real-5 kept its 14, told to drop it, under "every slide in place"): a slide a fail drops goes
      expect(n).toContain(`every slide in place, except a slide a fail tells you to drop: leave that slide out and keep the rest in order. The deck keeps hero first and only once, disclaimer last with playbook false, ${count}, any slide you add before the disclaimer and none a second copy of a drawn slide.`);
      expect(n).not.toContain("every slide in place:");
      expect(n).not.toContain("last check");
      // team-lead 1609: the tries left and the deck sent before any reply; with no deck, the server's sentence and no promise
      expect(n).toContain("left in this turn: send the fixed deck now, before any reply to the person; a deck that fails a third time is not made.");
      expect(n).toContain("If the turn ends with no deck made, say ifNotMade as given, once, and nothing more: no apology, no promise.");
    }
    expect(deckFixNote(2)).toContain("Two tries are left in this turn");
    expect(deckFixNote(1)).toContain("One try is left in this turn");
    expect(DECK_RELAY_NOTE).toContain("promise nothing for later");
    // DD 1612: the third fail's sentence and ifNotMade are the same two sentences — a fact and what asking again does, no
    // apology, no promise
    expect(DECK_INVALID).toBe("심층판 초안이 검사를 통과하지 못해서 이번에는 만들지 못했어요. 다시 말해 주면 새로 만들어요.");
    expect(DECK_INVALID).not.toMatch(/게요|미안|죄송|지금 바로|나중에/);
    // the voice line is the menu's one line in Hangul: the endings themselves (team-lead 1735 1-1, DD 1944)
    expect(DECK_MENU_NOTE.split(DECK_VOICE)).toHaveLength(2);
    expect(DECK_VOICE).toBe("Korean text ends in 해요체 (…해요, …이에요, …있어요), never 합니다체 (…합니다, …입니다, …있습니다) nor any other sentence end in -da");
    for (const note of [DECK_MENU_NOTE.replace(DECK_VOICE, ""), DECK_MENU_NOTE_4A.replace(DECK_VOICE, ""), deckFixNote(2), deckFixNote(1), DECK_RELAY_NOTE, DECK_STARTED_NOTE, DECK_SLIDE_BASE]) expect(note).not.toMatch(/[가-힣]/);
  });
});

describe("the shapes say what B2-repeat and B2-threshold hold (DD 1309-b 2, 4)", () => {
  test("signal-board, grid11 and sources one in the deck, gauges one per focus, level-chart one per symbol; a risk's thresholdRef a figure whose role is threshold", () => {
    for (const k of ["signal-board", "grid11", "sources"] as const) expect(DECK_SHAPES[k]).toStartWith("one in the deck; ");
    expect(DECK_SHAPES.gauges).toContain("focus: escape|recovery, one per focus;");
    // team-lead 1609: the note's ids are the menu's notMetForNextStage, not met yet; the slide draws which rows are
    expect(DECK_SHAPES.gauges).toContain("its note names ids only from the menu's notMetForNextStage for its focus, as ones to watch, never as met: those are not met yet, and which rows are met the slide draws");
    // DD 1612: no text says a condition's state; if-then's if names lines only
    expect(DECK_MENU_NOTE).toContain("No text says whether a condition is met (the gauges slides draw it), and no table or appendix row is a condition's state.");
    expect(DECK_SHAPES["if-then"]).toContain("if names a figure id in braces only if it is a line (role threshold, or a figure with of: a 200-day line, a stop), never a reading: a reading goes in basis");
    // B2-rows (team-lead 1456 s2 1)
    expect(DECK_SHAPES.gauges).toContain("its headline names no condition id, and its kicker and note name only the condition ids it draws (escape A1–A8, recovery R1–R6)");
    expect(DECK_SHAPES["level-chart"]).toContain("symbol: one of charts, one per symbol;");
    expect(DECK_SHAPES.risks).toContain("ref: a figure id some line of the menu is of (none, no risk item), thresholdRef: the id of a line whose of is this ref (a threshold or a 200-day line)");
  });

  test("and what the real-2 checks hold: the numbers3 label is the name or empty, nothing said twice, a trigger a threshold, then 관찰 or 검토, no source in a cell (team-lead 1339 E; DD/team-lead 1345)", () => {
    expect(DECK_SHAPES.numbers3).toContain("ref: a figure id whose name is 15 characters or fewer, in no other numbers3 and none a drawn slide of the deck shows");
    expect(DECK_SHAPES.numbers3).toContain("label: left empty (the deck writes the figure's name) or that name exactly");
    // team-lead 1648: the rules the checks hold, told before the first draft (real-5: numbers3 notes left empty ×15;
    // FA4-7 tables in both of real-4's and real-5's last drafts)
    expect(DECK_SHAPES.numbers3).toContain("note ≤30, never empty}");
    expect(DECK_MENU_NOTE).toContain("No kind is more than a quarter of the slides (6 of 24, 7 of 28), nor are appendix and sources together; no three slides in a row are one kind (appendix aside); the deck uses at least 8 kinds, puts a numbers3 among its first three slides and has a risks slide.");
    expect(DECK_SHAPES.numbers3).not.toContain("label ≤10");
    for (const k of ["signal-board", "gauges"] as const) expect(DECK_SHAPES[k]).toContain("its texts never name a stage or a count it draws");
    expect(DECK_SHAPES.grid11).toContain("its texts never name a count it draws");
    expect(DECK_SHAPES.scenarios).toContain("each a condition: a figure id in braces only if it is a line (role threshold, or a figure with of: a 200-day line, a stop), never a reading or a word");
    expect(DECK_SHAPES["if-then"]).toContain("then ends in 관찰 or 검토, never another verb and never advice");
    expect(DECK_SHAPES.table).toContain("never a source's name (the deck writes the sources)");
    expect(DECK_MENU_NOTE).toContain("Say each thing once: no text names what a drawn slide of the deck draws (a slide whose board, chart or list the deck draws from the data: signal-board, grid11, gauges, level-chart, timeline, sources), no table or appendix cell names a figure a drawn slide of the deck shows, no two slides have the same note, and a figure is a numbers3 number at most once.");
  });
});

/**
 * team-lead 1650: each rule validateDeck can send, with the sentences of the model's text that tell it (the menu note,
 * the slide base, the shapes, the menu's limits) — a rule added later fails this test until the model is told it. Three
 * cannot happen in a 3b deck: no capture kind is offered, a 3b snapshot has no captures and no figure in conflict.
 */
const RULES_TOLD: Readonly<Record<string, readonly string[]>> = {
  schema: [
    "only the kinds listed with their fields",
    "every field its shape names is required and none is empty",
    "section (one of sections; hero and disclaimer have none)",
    "A value is a figure id in braces",
    "highlight? (a part of the headline or the lead)",
    "mark? (boolean, only with highlight)",
    "items: exactly 3 of",
    "focus: escape|recovery",
    "columns: 2 to 6 of",
    "every column's key in every row",
    "highlightRow? (an index into rows)",
    "as table, but columns 2 to 5 and rows 1 to 10",
    "cols: exactly 3 of",
    "triggers: 1 to 3 of",
    "symbol: one of charts",
    "Tab names are distinct",
    '"sections":[4,8]',
    '"summaryLines":[3,5]',
  ],
  limit: ["kicker ≤16; headline ≤30", "each at most 8 characters and all of them at most 45 together", '"summaryChars":60', "lead ≤80", "note ≤30, never empty", "label ≤10", "a cell ≤24", "name ≤12", "text ≤40", "if ≤30, then ≤30, basis ≤30", "note ≤40"],
  "B2-pages": ["24 to 30 slides (count them before you call)", '"slides":[24,30]'],
  "B2-order": ["hero first and disclaimer last", "the first slide, no section"],
  "B2-disclaimer": ["hero first and disclaimer last", "the last slide, no section: playbook: false"],
  "B2-person": ["No person's name anywhere in the deck."],
  "B2-repeat": ["one in the deck", "one per focus", "one per symbol"],
  "B2-said": ["no text names what a drawn slide of the deck draws", "none a drawn slide of the deck shows", "no table or appendix cell names a figure a drawn slide of the deck shows"],
  "B2-once": ["in no other numbers3", "a figure is a numbers3 number at most once"],
  "B2-label": ["a figure id whose name is 15 characters or fewer", "label: left empty (the deck writes the figure's name) or that name exactly"],
  "B2-levels": ["symbol: one of charts"],
  "B2-note": ["its note names ids only from the menu's notMetForNextStage for its focus", "its headline names no condition id"],
  "B2-rows": ["its kicker and note name only the condition ids it draws"],
  "B2-risks": ["items: 3 to 5 of", "has a risks slide"],
  "B2-source": ["never a source's name (the deck writes the sources)"],
  // deck-3c-1 (team-lead 1852, 1857; DD 1856)
  "B2-sections": ["Each section's slides come together, in the order of sections, and every section has a slide."],
  "B2-relation": ["signalSide: the side of a line where its signal turns on", "A condition's words fit where its reading is now", "A summary line or a risk item that says a reading is above or below a line says what the menu's values show now"],
  "B2-server": ["No text mentions the server: to point to another slide, name it by its kicker."],
  "B2-then": ["then ends in 관찰 or 검토"],
  "B2-threshold": ["ref: a figure id some line of the menu is of", "thresholdRef: the id of a line whose of is this ref"],
  "B2-trigger": ["each a condition: a figure id in braces only if it is a line", "if names a figure id in braces only if it is a line"],
  "B2-voice": ["Every text is in the polite style: Korean text ends in 해요체 (…해요, …이에요, …있어요), never 합니다체 (…합니다, …입니다, …있습니다) nor any other sentence end in -da;"],
  "B2-word": ["A word in braces begins with its own first word: never write that word just before it."],
  "FA4-1": ["a slide has at most two sentences over 40 characters"],
  "FA4-6": ["no intensifying adverb or hype word"],
  "FA4-7": ["No kind is more than a quarter of the slides (6 of 24, 7 of 28)", "no three slides in a row are one kind (appendix aside)", "the deck uses at least 8 kinds"],
  "FA4-9": ["Never write a value in digits, in any field"],
  "FA4-10": ["no emoji, no exclamation mark, no intensifying adverb"],
  "FA4-12": ["nor are appendix and sources together", "puts a numbers3 among its first three slides"],
  FA7: ["rows: ≤6 of {if", "rows: 1 to 6 of"],
  copy: ["no advice to buy or sell", "never another verb and never advice"],
  // deck-3c-3b (DD 2208; DD 1455)
  "B2-same": ["no two slides have the same note"],
  "B2-name": ["The first column names its row in words", "never a group's name"],
  "B2-pair": ["A row's lines are lines of its reading, or the line its reading is measured from", "a row of lines only has lines of one figure, or one kind of line of several figures"],
  "B2-mixed": ["A cell holds readings or lines, never both."],
  // deck-3c-4a (DD 0905 3)
  "B2-column": ["A column holds readings or lines with role threshold, never both; a line with of and no role may sit in any column."],
  // deck-4a-2 (agent-runtime 1800 5, DD 1734 2-3, DD 1814): the menu tells them once the deck draws deck-4a
  "B2-cards": ["cards: exactly 3 of", "a figure id whose value is a number"],
  "B2-series": ["ref: one of series"],
  "B2-takeaway": ["the end of text, letter for letter", "with no digits and no figure id", "ending with no period"],
  // snap-x-search (DD 1051 2-3): the talk shape, sent only to a deck offered talk (PICKLE_INVEST_X on, two posts or more)
  "B2-talk": [
    "at most one in the deck, not among the first three slides and before sources",
    "rows: 2 to 4 of {id: one of talk, each once",
    "told as its account's words in the polite past",
    "no number with a unit, no percent sign, no currency sign, no figure id, no @, no link",
    "kicker and headline are the deck's own",
    "No other slide and no summary line names a talk id or says X posts, tweets or",
  ],
};
const RULES_NOT_IN_3B = ["B2-captures", "B2-conflict", "FA4-11"];

describe("every rule a deck can fail is told before the first draft (team-lead 1650)", () => {
  test("each rule id validateDeck, its text checks and startDeck can send has its sentences in the model's text", async () => {
    const src = (f: string) => readFileSync(join(import.meta.dir, "../src/deck", f), "utf8");
    const ids = new Set<string>();
    for (const m of src("validate.ts").matchAll(/(?:fail|at)\("([A-Za-z0-9-]+)"/g)) ids.add(m[1]!);
    for (const f of ["text.ts", "job.ts"]) for (const m of src(f).matchAll(/rule: "([A-Za-z0-9-]+)"/g)) ids.add(m[1]!);
    expect([...ids].sort()).toEqual([...Object.keys(RULES_TOLD), ...RULES_NOT_IN_3B].sort());
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const menu = (await w.decks.deckData(a.id, "daily")) as DeckMenu;
    const told = [DECK_MENU_NOTE, DECK_SLIDE_BASE, ...Object.values(DECK_SHAPES), DECK_TAKEAWAY, JSON.stringify(menu.limits)].join("\n");
    const missing = Object.entries(RULES_TOLD).flatMap(([id, lines]) => lines.filter((l) => !told.includes(l)).map((l) => `${id}: ${l}`));
    expect(missing).toEqual([]);
    // the three a 3b deck cannot reach
    expect(["issue+capture" in DECK_SHAPES, menu.kinds.includes("issue+capture" as never)]).toEqual([false, false]);
    const snap = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    expect(snap.ok).toBe(true);
    if (snap.ok) expect([Object.keys(snap.snap.data.captures ?? {}).length, Object.values(snap.snap.data.figures).filter((f) => f.conflict).length]).toEqual([0, 0]);
  });
});

describe("the shapes are types.ts's and validate.ts's (DECK_SHAPES)", () => {
  test("every kind 3b can offer has one; each field's limit in it is modelTexts' limit", () => {
    const offered: DeckKind[] = ["hero", "numbers3", "signal-board", "table", "grid11", "gauges", "level-chart", "scenarios", "timeline", "risks", "if-then", "appendix", "sources", "disclaimer"];
    // deck-4a's three: their limits are held in deck-4a2.test
    // talk: its limits are held in deck-talk.test (snap-x-search)
    expect(Object.keys(DECK_SHAPES).sort()).toEqual([...offered, ...DECK4A_KINDS, "talk"].sort());
    const { spec } = deckFixture("a");
    const seen = new Set<string>();
    for (const s of spec.slides as Slide[]) {
      if (!offered.includes(s.kind) || seen.has(s.kind)) continue;
      seen.add(s.kind);
      const shape = `${DECK_SLIDE_BASE}; ${s.kind === "appendix" ? DECK_SHAPES.table : ""} ${DECK_SHAPES[s.kind]}`;
      for (const t of modelTexts(s)) {
        // items[0].label → label; rows[1].if → if; cols[0].triggers[2] → triggers; a table cell → cell
        const field = s.kind === "table" || s.kind === "appendix" ? (t.field.startsWith("rows[") ? "cell" : t.field.split(".").at(-1)!.replace(/\[\d+\]/g, "")) : t.field.split(".").at(-1)!.replace(/\[\d+\]/g, "");
        const pattern = field === "triggers" ? `of ≤${t.max}` : `${field} ≤${t.max}`;
        expect([s.kind, t.field, shape.includes(pattern)]).toEqual([s.kind, t.field, true]);
      }
    }
    expect([...seen].sort()).toEqual([...offered].sort());
  });
});

describe("deck-3c-1: the model's deck text says the deck draws, never the server (team-lead 1852, DD 1856)", () => {
  test("server is said once, in the rule against it; the sections, signalSide and the relation words are told", () => {
    const told = [DECK_MENU_NOTE, DECK_SLIDE_BASE, ...Object.values(DECK_SHAPES), deckFixNote(1), deckFixNote(2)].join("\n");
    expect(told.match(/server/gi)).toEqual(["server"]);
    expect(DECK_MENU_NOTE).toContain("No text mentions the server: to point to another slide, name it by its kicker.");
    expect(DECK_MENU_NOTE).toContain("Each section's slides come together, in the order of sections, and every section has a slide.");
    expect(DECK_MENU_NOTE).toContain("signalSide: the side of a line where its signal turns on.");
    expect(DECK_MENU_NOTE).toContain("never 'crosses', 'nears', 'reaches' or 'turns on' for a line its reading is already past, never 'stays below' a line it is above, nor 'stays above' one it is below.");
  });
});
