/**
 * (a) 정기 심층판 (team-lead 1728 (a), 1949, 2157b; DD 2153; agent-runtime 2146): the morning edition after the 08:00
 * report on a morning after a US session, the pre-open edition an hour before the US open, both on the person's one
 * switch (off by default). The model is a scripted LlmHelpers.chat, the build draws nothing, pushes are recorded, the
 * clock is the harness's. Nothing real is called.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { InvestDeckCard, InvestSettingsView, UserSettings } from "@pickle/protocol";
import { kindWords } from "../src/deck/job.ts";
import { draftKey, editionAt, parseSpec, scheduledName, SCHEDULED_CALLS_MAX, SCHEDULED_FAIL, SCHEDULED_FIX, SCHEDULED_FLAT_MAX, SCHEDULED_NOTE, SCHEDULED_SAME } from "../src/deck/scheduled.ts";
import type { DeckSpec } from "../src/deck/types.ts";
import { ruleCounts } from "../src/deck/validate.ts";
import type { ChatRequest } from "../src/meet.ts";
import { closeWorlds, dailySpec, deckRow, EIGHT, judge, KST, world, type World } from "./deck-world.ts";

afterEach(closeWorlds);

const PREOPEN = KST(2026, 12, 1, 22, 30);
/** the server's one retry after a model step with no deck (team-lead 2157b) */
const MIN15 = 15 * 60_000;
const ANSWER = "You write the person's scheduled";

interface Rig {
  w: World;
  p: { id: string; token: string; threadId: string };
  chats: ChatRequest[];
  /** the model's answers in order; a scheduled call with none left answers "" */
  answers: string[];
  pushes: { userId: string; title: string; tag?: string; threadId?: string; messageId?: string }[];
  run(at: number): Promise<number>;
  investThread(): string;
  cards(): { id: string; card: InvestDeckCard; record: string }[];
  kv(edition: "morning" | "preopen"): Record<string, unknown> | null;
}

/** the world judged at 08:00, alice's switch on (or not), the 08:00 report sent (or not) */
async function rig(o: { on?: boolean; report?: boolean; font?: boolean; sources?: boolean; x?: boolean } = {}): Promise<Rig> {
  const w = await world({ ...(o.font === false ? { font: { ok: false } as never } : {}), ...(o.sources === false ? { sources: false } : {}), ...(o.x ? { x: true } : {}) });
  const p = await w.person("alice");
  if (o.sources !== false) await judge(w);
  const core = w.h.app.core;
  const chats: ChatRequest[] = [];
  const answers: string[] = [];
  core.deps.llm!.chat = async function* (i: ChatRequest) {
    chats.push(i);
    i.onUsage?.(1234);
    // the report's words: none (its sections are code's), so only the deck's calls are scripted
    if (!i.system.startsWith(ANSWER)) return;
    yield answers.shift() ?? "";
  };
  const pushes: Rig["pushes"] = [];
  core.push.send = async (userId, m) => {
    pushes.push({ userId, ...(m as { title: string }) });
    return 0;
  };
  if (o.on ?? true) {
    const res = await w.h.req("PATCH", "/api/invest/settings", { token: p.token, body: { scheduledDecks: true } });
    expect(res.status).toBe(200);
  }
  if (o.report ?? true) {
    w.h.clock.t = EIGHT;
    await core.invest.sendReports(EIGHT);
  }
  const run = async (at: number) => {
    w.h.clock.t = at;
    const n = await core.invest.scheduled.run(at);
    await core.invest.decks.idle();
    return n;
  };
  const investThread = () => idb(w).thread_id as string;
  const cards = () =>
    (w.h.db.sql.query("SELECT id, cards_json, llm_json FROM messages WHERE thread_id = $t AND cards_json LIKE '%invest_deck%' ORDER BY created_at, rowid").all({ t: investThread() }) as { id: string; cards_json: string; llm_json: string }[]).map((r) => ({
      id: r.id,
      card: (JSON.parse(r.cards_json) as InvestDeckCard[])[0]!,
      record: (JSON.parse(r.llm_json) as { content: string }[])[0]!.content,
    }));
  const kv = (e: "morning" | "preopen") => JSON.parse(w.h.db.kvGet(p.id, `invest:deck_edition:${e}`) ?? "null") as Record<string, unknown> | null;
  return { w, p, chats, answers, pushes, run, investThread, cards, kv };
}
const idb = (w: World) => w.h.db.sql.query("SELECT * FROM invest_settings LIMIT 1").get() as Record<string, unknown>;
const deckCalls = (r: Rig) => r.chats.filter((c) => c.system.startsWith(ANSWER));
const good = () => JSON.stringify(dailySpec());
/** the daily spec with too few slides (n and the disclaimer): one fail the model can fix; another n, another draft */
const short = (n = 20) => {
  const s = dailySpec();
  return JSON.stringify({ ...s, slides: [...s.slides.slice(0, n), s.slides.at(-1)!] } as DeckSpec);
};
/** the daily spec with k headlines that write a number (FA4-9, one fail each) from slide from+1 on: another from, another draft */
const digits = (k: number, from = 2) => {
  const s = dailySpec();
  for (let i = from; i < from + k; i++) s.slides[i] = { ...s.slides[i]!, headline: "VIX는 20이에요" } as DeckSpec["slides"][number];
  return JSON.stringify(s);
};
const sentFails = (r: Rig) => deckCalls(r).slice(1).map((c) => (JSON.parse(c.user) as { fails: unknown[] }).fails.length);
const refused = (r: Rig) => r.w.logs.filter((l) => l.event === "invest scheduled deck refused").map((l) => l.fields);
/** a deck of the person's own, as the invest_report tool would have started it */
const ownDeck = (r: Rig, id: string, state: "making" | "ready") =>
  r.w.h.db.sql
    .query("INSERT INTO invest_decks (id, user_id, kind, name, as_of_day, state, spec_json, data_json, summary_json, headline, foot, slides, day, created_at, updated_at) VALUES ($id, $u, 'daily', 'x', '2026-12-01', $s, '{}', '{}', '[]', '', '', 24, '2026-12-01', $n, $n)")
    .run({ id, u: r.p.id, s: state, n: EIGHT });
const deckRows = (w: World) => w.h.db.sql.query("SELECT * FROM invest_decks ORDER BY created_at, rowid").all() as Record<string, unknown>[];

describe("(a) when: the morning after a US session, an hour before the US open (DD 2153 2)", () => {
  test("the morning edition 08:00–10:00 KST on Tue–Sat after a US session; none after Thanksgiving, a Saturday or a Sunday session", () => {
    expect(editionAt(KST(2026, 12, 1, 8, 0))).toEqual({ edition: "morning", day: "2026-12-01", until: KST(2026, 12, 1, 10, 0) });
    expect(editionAt(KST(2026, 12, 1, 9, 59))?.edition).toBe("morning");
    expect(editionAt(KST(2026, 12, 1, 7, 59))).toBeNull();
    expect(editionAt(KST(2026, 12, 1, 10, 0))).toBeNull();
    // Thursday 26 November ET is Thanksgiving: no morning on Friday 27 KST; Friday 27 ET (early close) gives Saturday 28 one
    expect(editionAt(KST(2026, 11, 27, 8, 30))).toBeNull();
    expect(editionAt(KST(2026, 11, 28, 8, 30))?.edition).toBe("morning");
    expect(editionAt(KST(2026, 11, 29, 8, 30))).toBeNull();
    expect(editionAt(KST(2026, 11, 30, 8, 30))).toBeNull();
  });

  test("the pre-open edition from 60 to 15 minutes before the open: 22:30–23:15 KST in standard time, 21:30–22:15 in daylight time; none on a US holiday or weekend", () => {
    expect(editionAt(PREOPEN)).toEqual({ edition: "preopen", day: "2026-12-01", until: KST(2026, 12, 1, 23, 15) });
    expect(editionAt(KST(2026, 12, 1, 22, 29))).toBeNull();
    expect(editionAt(KST(2026, 12, 1, 23, 14))?.edition).toBe("preopen");
    expect(editionAt(KST(2026, 12, 1, 23, 15))).toBeNull();
    expect(editionAt(KST(2026, 10, 13, 21, 30))).toEqual({ edition: "preopen", day: "2026-10-13", until: KST(2026, 10, 13, 22, 15) });
    expect(editionAt(KST(2026, 10, 13, 21, 29))).toBeNull();
    expect(editionAt(KST(2026, 10, 13, 22, 15))).toBeNull();
    expect(editionAt(KST(2026, 11, 26, 22, 30))).toBeNull();
    expect(editionAt(KST(2026, 11, 28, 22, 30))).toBeNull();
  });

  test("names and kind words (DD 2153 4); the answer read as JSON, a fence tolerated", () => {
    expect(scheduledName("morning", "2026-12-02", EIGHT)).toBe("12월 2일 아침 심층판");
    expect(scheduledName("preopen", "2026-12-01", EIGHT)).toBe("12월 1일 미장 전 심층판");
    expect(["12월 1일 일일 심층판", "12월 2일 아침 심층판", "12월 1일 미장 전 심층판", "2027년 1월 4일 아침 심층판"].map(kindWords)).toEqual(["일일 심층판", "아침 심층판", "미장 전 심층판", "아침 심층판"]);
    expect(parseSpec('```json\n{"sections": []}\n```')).toEqual({ sections: [] });
    // the failed card's sentence (nothing to retry from: the chat makes a new one) and a model note without Hangul
    expect(SCHEDULED_FAIL).toBe("이번 정기 심층판은 만들지 못했어요. 채팅에서 말해 주면 새로 만들어요.");
    expect([SCHEDULED_NOTE, SCHEDULED_FIX, SCHEDULED_SAME].filter((x) => /[가-힣]/.test(x))).toEqual([]);
    // team-lead 1646 1 (real-5: told to drop its 14, the model sent the deck back unchanged three times): the fix line lets
    // a slide a fail drops go, in English (DD 1643)
    expect(SCHEDULED_FIX).toContain("every slide in place, except a slide a fail tells you to drop: leave that slide out and keep the rest in order. The deck keeps hero first and only once, disclaimer last with playbook false, 24 to 30 slides, any slide you add before the disclaimer and none a second copy of a drawn slide.");
    expect(SCHEDULED_FIX).not.toContain("every slide in place:");
    expect(SCHEDULED_SAME).toBe("Your answer was the draft unchanged. Change each place the fails name, and only those.");
    // a draft's key: the same deck whatever its keys' order, another value another key
    expect(draftKey({ b: [{ y: 1, x: 2 }], a: "가" })).toBe(draftKey({ a: "가", b: [{ x: 2, y: 1 }] }));
    expect(draftKey({ a: [1, 2] })).not.toBe(draftKey({ a: [2, 1] }));
    expect([parseSpec("심층판을 만들게요"), parseSpec("[1, 2]"), parseSpec("{not json}")]).toEqual([null, null, null]);
  });
});

describe("a scheduled deck may have a talk slide (snap-x-search, DD 1051 2)", () => {
  test("PICKLE_INVEST_X on and two posts of the person's topics: the schema's enum and the menu offer talk; the deck is made with it", async () => {
    const r = await rig({ x: true });
    const core = r.w.h.app.core;
    core.db.sql.query("INSERT INTO invest_watchlist (user_id, symbol, market, name, added_at) VALUES ($u, 'SOXL', 'US', 'SOXL', $t)").run({ u: r.p.id, t: EIGHT - 86_400_000 });
    const sid = (at: number, seq: number) => (((BigInt(at) - 1288834974657n) << 22n) | BigInt(seq)).toString();
    for (const [i, h] of ["morganstanley", "federalreserve"].entries())
      core.db.sql.query("INSERT INTO invest_x_posts (status_id, topic, handle, at, snippet, found_at) VALUES ($i, '반도체', $h, $a, 'Chip demand stays firm.', $a)").run({ i: sid(EIGHT - (i + 1) * 600_000, i), h, a: EIGHT - (i + 1) * 600_000 });
    const spec = dailySpec();
    const at = spec.slides.findIndex((s) => s.kind === "scenarios");
    spec.slides.splice(at, 0, { kind: "talk", section: spec.slides[at]!.section, kicker: "x", headline: "y", rows: [{ id: "talk_1", line: "메모리 수요가 이어진다고 썼어요" }, { id: "talk_2", line: "금리를 지켜볼 것이라고 밝혔어요" }] } as never);
    r.answers.push(JSON.stringify(spec));
    expect(await r.run(PREOPEN)).toBe(1);
    const call = deckCalls(r)[0]!;
    const schema = JSON.parse(call.system.slice(call.system.indexOf("Schema: ") + 8)) as { properties: { slides: { items: { properties: { kind: { enum: string[] } } } } } };
    expect(schema.properties.slides.items.properties.kind.enum).toContain("talk");
    expect((JSON.parse(call.user) as { menu?: { talk?: { id: string }[] }; talk?: { id: string }[] }).menu?.talk ?? (JSON.parse(call.user) as { talk?: { id: string }[] }).talk).toEqual([expect.objectContaining({ id: "talk_1" }), expect.objectContaining({ id: "talk_2" })]);
    const row = deckRows(r.w)[0]!;
    expect(row.state).toBe("ready");
    expect((JSON.parse(row.spec_json as string) as DeckSpec).slides[at]).toMatchObject({ kind: "talk", kicker: "X 검색 · 등급 C", headline: "시장에서 도는 말" });
  });

  test("PICKLE_INVEST_X off (posts kept or not): the schema's enum has no talk, the menu no posts", async () => {
    const r = await rig();
    const core = r.w.h.app.core;
    core.db.sql.query("INSERT INTO invest_watchlist (user_id, symbol, market, name, added_at) VALUES ($u, 'SOXL', 'US', 'SOXL', $t)").run({ u: r.p.id, t: EIGHT - 86_400_000 });
    const sid = (at: number, seq: number) => (((BigInt(at) - 1288834974657n) << 22n) | BigInt(seq)).toString();
    for (const [i, h] of ["morganstanley", "federalreserve"].entries())
      core.db.sql.query("INSERT INTO invest_x_posts (status_id, topic, handle, at, snippet, found_at) VALUES ($i, '반도체', $h, $a, 'Chip demand stays firm.', $a)").run({ i: sid(EIGHT - (i + 1) * 600_000, i), h, a: EIGHT - (i + 1) * 600_000 });
    r.answers.push(JSON.stringify(dailySpec()));
    expect(await r.run(PREOPEN)).toBe(1);
    const call = deckCalls(r)[0]!;
    const schema = JSON.parse(call.system.slice(call.system.indexOf("Schema: ") + 8)) as { properties: { slides: { items: { properties: { kind: { enum: string[] } } } } } };
    expect(schema.properties.slides.items.properties.kind.enum).not.toContain("talk");
    expect(call.user).not.toContain("talk_1");
    expect(call.user).not.toContain("Chip demand");
  });
});

describe("(a) the switch (team-lead 2157b: notifications.investDecks, one for both, off by default)", () => {
  test("off by default: nothing is asked or made; PATCH scheduledDecks turns it on in the person's settings, a bad value changes nothing", async () => {
    const r = await rig({ on: false });
    const get = async () => ((await (await r.w.h.req("GET", "/api/invest", { token: r.p.token })).json()) as { settings: InvestSettingsView }).settings;
    const settings = async () => ((await (await r.w.h.req("GET", "/api/profile", { token: r.p.token })).json()) as { settings: UserSettings }).settings.notifications;
    expect((await get()).scheduledDecks).toBe(false);
    expect((await settings()).investDecks).toBe(false);
    expect(await r.run(EIGHT + 60_000)).toBe(0);
    expect(await r.run(PREOPEN)).toBe(0);
    expect(deckCalls(r)).toEqual([]);
    expect(deckRows(r.w)).toEqual([]);
    // a bad value is a 400 and nothing is written, the calls beside it included
    const bad = await r.w.h.req("PATCH", "/api/invest/settings", { token: r.p.token, body: { scheduledDecks: "yes", calls: { stage: true } } });
    expect(bad.status).toBe(400);
    expect([(await get()).scheduledDecks, (await get()).calls.stage]).toEqual([false, false]);
    const on = (await (await r.w.h.req("PATCH", "/api/invest/settings", { token: r.p.token, body: { scheduledDecks: true } })).json()) as InvestSettingsView;
    expect(on.scheduledDecks).toBe(true);
    expect((await settings()).investDecks).toBe(true);
    // the settings event went to the person's devices with the new revision
    const ev = (r.w.events.get(r.p.id) ?? []).filter((e) => e.type === "settings") as unknown as { settings: UserSettings & { rev: number } }[];
    expect(ev.at(-1)!.settings.notifications.investDecks).toBe(true);
    // PATCH /api/settings takes it too
    expect((await r.w.h.req("PATCH", "/api/settings", { token: r.p.token, body: { notifications: { investDecks: false } } })).status).toBe(200);
    expect((await get()).scheduledDecks).toBe(false);
  });
});

describe("(a) the morning edition: after the report, a card, no push (DD 2153 3)", () => {
  test("waits for the report; then one call, the deck in the invest thread with its record, not one of the day's three; done for the day", async () => {
    const r = await rig({ report: false });
    r.answers.push(good());
    expect(await r.run(EIGHT + 60_000)).toBe(0);
    expect(deckCalls(r)).toEqual([]);
    await r.w.h.app.core.invest.sendReports(EIGHT + 60_000);
    const before = r.pushes.length;
    expect(await r.run(EIGHT + 90_000)).toBe(1);
    // no push and no banner of any kind for the morning edition
    expect(r.pushes.length).toBe(before);
    const calls = deckCalls(r);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.system.startsWith(SCHEDULED_NOTE)).toBe(true);
    expect(calls[0]!.system).toContain('"enum":["hero"');
    expect(calls[0]!.maxTokens).toBe(16_000);
    const user = JSON.parse(calls[0]!.user) as { menu: { name: string; kinds: string[] }; edition: string; note: string; fails?: unknown };
    expect([user.menu.name, user.edition, user.fails]).toEqual(["12월 1일 아침 심층판", "12월 1일 아침판", undefined]);
    expect(user.note).toContain("at most 39 together");
    const [row] = deckRows(r.w);
    expect(row).toMatchObject({ name: "12월 1일 아침 심층판", kind: "daily", day_counts: 0, thread_id: r.investThread(), state: "ready" });
    expect(JSON.parse(row!.data_json as string).edition).toBe("12월 1일 아침판");
    const [c] = r.cards();
    // the A17 line on the card, kept when the job rewrites it ready (DD 1019 1-2)
    expect(c!.card).toMatchObject({ type: "invest_deck", deckId: row!.id, name: "12월 1일 아침 심층판", state: "ready", disclaimer: true });
    expect(c!.record).toBe(`[투자 기록] 12월 1일 아침 심층판을 만들었어요(${row!.id})`);
    // no push for the morning edition: the report's is the morning's one
    expect(r.pushes.filter((x) => x.tag?.startsWith("deck:"))).toEqual([]);
    // the thread is unread and on top
    expect((r.w.h.db.sql.query("SELECT unread FROM thread_members WHERE thread_id = $t AND user_id = $u").get({ t: r.investThread(), u: r.p.id }) as { unread: number }).unread).toBe(1);
    // not counted: the person's three are all left; ⑤'s row says what it is
    expect(r.w.decks.dayCount(r.p.id, "2026-12-01")).toBe(0);
    const ov = (await (await r.w.h.req("GET", "/api/invest", { token: r.p.token })).json()) as { decks: { name: string; meta: string }[] };
    expect(ov.decks[0]).toMatchObject({ name: "12월 1일 아침 심층판", meta: "아침 심층판 · 24장 · 12월 1일" });
    // done for the day: another beat asks nothing
    expect(await r.run(EIGHT + 30 * 60_000)).toBe(0);
    expect(deckCalls(r)).toHaveLength(1);
    expect(r.kv("morning")).toMatchObject({ day: "2026-12-01", n: 1, state: "done", end: "started", calls: 1, deckId: row!.id });
  });

  test("the model input names no person; the log has the tokens and no text", async () => {
    const r = await rig();
    r.answers.push(good());
    await r.run(EIGHT + 60_000);
    const sent = deckCalls(r).map((c) => `${c.system}\n${c.user}`).join("\n");
    expect(sent).not.toMatch(/alice|하늘|깽이|010-|\+82/);
    const lines = r.w.logs.filter((l) => l.event.startsWith("invest scheduled"));
    expect(lines).toEqual([{ level: "info", event: "invest scheduled deck words", fields: { edition: "morning", tokens: 1234 } }]);
  });
});

describe("(a) the pre-open edition: one push once ready (team-lead 1949)", () => {
  test("22:30 KST: the deck, then one push on its card's row with the title alone; a notification event too", async () => {
    const r = await rig();
    r.answers.push(good());
    expect(await r.run(KST(2026, 12, 1, 22, 29))).toBe(0);
    const before = r.pushes.length;
    expect(await r.run(PREOPEN)).toBe(1);
    expect(r.pushes.length).toBe(before + 1);
    const [row] = deckRows(r.w);
    expect(row).toMatchObject({ name: "12월 1일 미장 전 심층판", day_counts: 0, state: "ready" });
    expect(JSON.parse(row!.data_json as string).edition).toBe("12월 1일 미장 전판");
    const [c] = r.cards();
    const decks = r.pushes.filter((x) => x.tag?.startsWith("deck:"));
    expect(decks).toEqual([{ userId: r.p.id, title: "12월 1일 미장 전 심층판이 나왔어요", tag: `deck:${row!.id}`, threadId: r.investThread(), messageId: c!.id }]);
    const note = (r.w.events.get(r.p.id) ?? []).filter((e) => e.type === "notification" && (e as { title?: string }).title?.includes("미장 전"));
    expect(note).toEqual([{ type: "notification", title: "12월 1일 미장 전 심층판이 나왔어요", body: "", threadId: r.investThread(), messageId: c!.id, icon: "chart" } as never]);
    expect(c!.record).toBe(`[투자 기록] 12월 1일 미장 전 심층판을 만들었어요(${row!.id})`);
  });

  test("read while it was making: the ready deck brings the thread up unread again with its push", async () => {
    const r = await rig();
    const core = r.w.h.app.core;
    r.answers.push(good());
    let open!: () => void;
    const gate = new Promise<void>((y) => (open = y));
    const { drawn } = await import("./deck-world.ts");
    r.w.build.next = async (spec, data, b) => {
      await gate;
      return drawn()(spec, data, b);
    };
    r.w.h.clock.t = PREOPEN;
    expect(await core.invest.scheduled.run(PREOPEN)).toBe(1);
    const unread = () => (r.w.h.db.sql.query("SELECT unread FROM thread_members WHERE thread_id = $t AND user_id = $u").get({ t: r.investThread(), u: r.p.id }) as { unread: number }).unread;
    expect([r.cards()[0]!.card.state, unread()]).toEqual(["making", 1]);
    expect(r.pushes.filter((x) => x.tag?.startsWith("deck:"))).toEqual([]);
    r.w.h.db.setUnread(r.investThread(), r.p.id, false);
    open();
    await r.w.decks.idle();
    expect([r.cards()[0]!.card.state, unread()]).toEqual(["ready", 1]);
    expect(r.pushes.filter((x) => x.tag?.startsWith("deck:"))).toHaveLength(1);
  });

  test("a build that fails: the card fails with its one retry, no push; the retry the person presses counts toward the three", async () => {
    const r = await rig();
    r.answers.push(good());
    r.w.build.next = async () => ({ ok: false, sentence: "문제가 생겨서 심층판을 만들지 못했어요.", retry: true }) as never;
    await r.run(PREOPEN);
    const [c] = r.cards();
    expect(c!.card).toMatchObject({ state: "failed", retry: true });
    expect(r.pushes.filter((x) => x.tag?.startsWith("deck:"))).toEqual([]);
    r.w.build.next = (await import("./deck-world.ts")).drawn();
    const res = await r.w.h.req("POST", `/api/invest/decks/${c!.card.deckId}/retry`, { token: r.p.token });
    expect(res.status).toBe(202);
    await r.w.decks.idle();
    expect(r.cards()[0]!.card.state).toBe("ready");
    expect(r.w.decks.dayCount(r.p.id, "2026-12-01")).toBe(1);
    // a retry is the person's: no push either
    expect(r.pushes.filter((x) => x.tag?.startsWith("deck:"))).toEqual([]);
  });
});

describe("(a) the model step: fixes, the cap, the unseen retry, the failed card", () => {
  test("a draft that fails is sent back with its fails and the draft; the fixed one starts the deck", async () => {
    const r = await rig();
    r.answers.push(short(), good());
    expect(await r.run(PREOPEN)).toBe(1);
    const calls = deckCalls(r);
    expect(calls).toHaveLength(2);
    const second = JSON.parse(calls[1]!.user) as { draft: { slides: unknown[] }; fails: { rule: string; what: string }[]; fix: string };
    expect(second.draft.slides).toHaveLength(21);
    expect(second.fails.map((f) => f.rule)).toContain("B2-pages");
    expect(second.fix).toBe(SCHEDULED_FIX);
    expect(r.kv("preopen")).toMatchObject({ n: 1, calls: 2, state: "done", end: "started" });
  });

  test("the edition is the board the tab row is measured against: tabs that fit 1152 but not beside 미장 전판 are a fail to fix", async () => {
    const r = await rig();
    const wide = dailySpec();
    const tabs = ["결론과핵심정리해", "지표와선들정리해", "금리쪽을정리해요", "위험신호정리해요", "대응과관찰정리해", "부록과출처정리해"];
    const map = new Map(wide.sections.map((x, i) => [x, tabs[i]!]));
    const spec = { ...wide, sections: tabs, slides: wide.slides.map((x) => (x.section ? { ...x, section: map.get(x.section) } : x)) };
    r.answers.push(JSON.stringify(spec), good());
    expect(await r.run(PREOPEN)).toBe(1);
    const fails = (JSON.parse(deckCalls(r)[1]!.user) as { fails: { rule: string; what: string }[] }).fails;
    expect(fails.filter((f) => f.what.startsWith("탭 줄"))).toEqual([{ rule: "limit", what: "탭 줄이 975px보다 넓어요(오른쪽에 판 이름이 있어요. 섹션 이름을 줄여요)" }]);
  });

  test("the server's beat runs it (after the report, in the same chain)", async () => {
    const r = await rig();
    r.answers.push(good());
    r.w.h.clock.t = PREOPEN;
    await r.w.h.app.core.invest.beat(PREOPEN);
    await r.w.decks.idle();
    expect(deckRows(r.w).map((x) => [x.name, x.state])).toEqual([["12월 1일 미장 전 심층판", "ready"]]);
  });

  test("the person's name in the answer is a fail to fix (the checks are the tool's, with the person's name)", async () => {
    const r = await rig();
    const named = dailySpec();
    r.answers.push(JSON.stringify({ ...named, summary: ["하늘 님의 판정이 나왔어요.", ...named.summary.slice(1)] }), good());
    expect(await r.run(PREOPEN)).toBe(1);
    const fails = (JSON.parse(deckCalls(r)[1]!.user) as { fails: { rule: string }[] }).fails;
    expect(fails.map((f) => f.rule)).toContain("B2-person");
  });

  test("not JSON: a schema fail to fix", async () => {
    const r = await rig();
    r.answers.push("심층판을 만들게요.", good());
    expect(await r.run(PREOPEN)).toBe(1);
    expect((JSON.parse(deckCalls(r)[1]!.user) as { fails: unknown; draft: unknown })).toMatchObject({ draft: null, fails: [{ rule: "schema", what: "답이 JSON 객체 하나가 아니에요" }], fix: SCHEDULED_FIX });
  });

  test("drafts whose fixes cut no fail twice in a row: no card yet, once more 15 minutes later (unseen); that failing too, the failed card with nothing to retry and no push", async () => {
    const r = await rig();
    r.answers.push(short(), short(19), short(18));
    expect(await r.run(PREOPEN)).toBe(0);
    expect(deckCalls(r)).toHaveLength(3);
    // 18 slides lose a section and make a run: more fails, not fewer
    expect(refused(r)).toEqual([{ edition: "preopen", rules: "B2-pages×1 B2-sections×1 FA4-7×1", stop: "flat" }]);
    expect(r.cards()).toEqual([]);
    expect(deckRows(r.w)).toEqual([]);
    expect(r.kv("preopen")).toMatchObject({ n: 1, state: "failed", calls: 3, next: PREOPEN + MIN15 });
    expect(await r.run(PREOPEN + MIN15 - 60_000)).toBe(0);
    expect(deckCalls(r)).toHaveLength(3);
    r.answers.push(short(), short(19), short(18));
    expect(await r.run(PREOPEN + MIN15)).toBe(0);
    expect(deckCalls(r)).toHaveLength(6);
    const [c] = r.cards();
    expect(c!.card).toMatchObject({ type: "invest_deck", name: "12월 1일 미장 전 심층판", state: "failed", failReason: SCHEDULED_FAIL, summary: [], disclaimer: true });
    expect(c!.card.retry).toBeUndefined();
    expect(c!.record).toBe(`[투자 기록] 12월 1일 미장 전 심층판을 만들지 못했어요(${c!.card.deckId})`);
    expect(deckRow(r.w, c!.card.deckId)).toMatchObject({ day_counts: 0, retry: 0, state: "failed" });
    expect(r.pushes.filter((x) => x.tag?.startsWith("deck:"))).toEqual([]);
    expect(r.kv("preopen")).toMatchObject({ n: 2, state: "done", end: "failed" });
    expect(await r.run(PREOPEN + 2 * MIN15)).toBe(0);
    expect(deckCalls(r)).toHaveLength(6);
  });

  test("five calls when each fix cuts the fails (team-lead 1949 4: the first and four fixes); the line says the calls ran out", async () => {
    expect([SCHEDULED_CALLS_MAX, SCHEDULED_FLAT_MAX]).toEqual([5, 2]);
    const r = await rig();
    r.answers.push(digits(5), digits(4), digits(3), digits(2), digits(1), good());
    expect(await r.run(PREOPEN)).toBe(0);
    expect(deckCalls(r)).toHaveLength(5);
    expect(sentFails(r)).toEqual([5, 4, 3, 2]);
    expect(r.kv("preopen")).toMatchObject({ n: 1, state: "failed", calls: 5 });
    expect(refused(r)).toEqual([{ edition: "preopen", rules: "FA4-9×1", stop: "calls" }]);
    // the same with the last one fixed: the deck
    const ok = await rig();
    ok.answers.push(digits(5), digits(4), digits(3), digits(2), good());
    expect(await ok.run(PREOPEN)).toBe(1);
    expect(ok.kv("preopen")).toMatchObject({ calls: 5, end: "started" });
  });

  test("two fixes in a row that cut no fail end the try there; a fix that cuts some starts the count again", async () => {
    // 5, 3, then 3 and 4: two that cut none, four calls
    const r = await rig();
    r.answers.push(digits(5), digits(3), digits(3, 3), digits(4), good());
    expect(await r.run(PREOPEN)).toBe(0);
    expect(deckCalls(r)).toHaveLength(4);
    expect(sentFails(r)).toEqual([5, 3, 3]);
    expect(refused(r)).toEqual([{ edition: "preopen", rules: "FA4-9×4", stop: "flat" }]);
    // 5, 3, 3, 2, 2: the cut to 2 starts it again, so the calls run out first
    const q = await rig();
    q.answers.push(digits(5), digits(3), digits(3, 3), digits(2), digits(2, 3), good());
    expect(await q.run(PREOPEN)).toBe(0);
    expect(deckCalls(q)).toHaveLength(5);
    expect(refused(q)).toEqual([{ edition: "preopen", rules: "FA4-9×2", stop: "calls" }]);
    // an answer that is no JSON cuts nothing: two of them after a draft end the try
    const j = await rig();
    j.answers.push(digits(5), "심층판이에요", "다시 써요", good());
    expect(await j.run(PREOPEN)).toBe(0);
    expect(deckCalls(j)).toHaveLength(3);
    expect(refused(j)).toEqual([{ edition: "preopen", rules: "schema×1", stop: "flat" }]);
    // the first answer is no fix: no JSON twice from the start is one fix that cut nothing, so a third call
    const k = await rig();
    k.answers.push("", "심층판이에요", good());
    expect(await k.run(PREOPEN)).toBe(1);
    expect(deckCalls(k)).toHaveLength(3);
  });

  test("six calls at most: the five and one unchanged answer", async () => {
    const r = await rig();
    r.answers.push(digits(5), digits(5), digits(4), digits(3), digits(2), digits(1), good());
    expect(await r.run(PREOPEN)).toBe(0);
    expect(deckCalls(r)).toHaveLength(6);
    expect(deckCalls(r).slice(1).map((c) => (JSON.parse(c.user) as { fix: string }).fix)).toEqual([SCHEDULED_FIX, `${SCHEDULED_SAME} ${SCHEDULED_FIX}`, SCHEDULED_FIX, SCHEDULED_FIX, SCHEDULED_FIX]);
    expect(r.kv("preopen")).toMatchObject({ state: "failed", calls: 6 });
    expect(refused(r)).toEqual([{ edition: "preopen", rules: "FA4-9×1", stop: "calls" }]);
  });

  test("an answer that is the draft it was sent is not one of the three, once a try: the next fix says so; a second one counts (team-lead 1735 1-2, DD 1944)", async () => {
    const r = await rig();
    // the same deck with its keys in another order is the same draft
    const s = JSON.parse(short()) as DeckSpec;
    const reordered = JSON.stringify({ slides: s.slides, summary: s.summary, sections: s.sections });
    r.answers.push(short(), reordered, short(), good());
    expect(await r.run(PREOPEN)).toBe(1);
    const calls = deckCalls(r);
    expect(calls).toHaveLength(4);
    expect(calls.slice(1).map((c) => (JSON.parse(c.user) as { fix: string }).fix)).toEqual([SCHEDULED_FIX, `${SCHEDULED_SAME} ${SCHEDULED_FIX}`, `${SCHEDULED_SAME} ${SCHEDULED_FIX}`]);
    expect(r.kv("preopen")).toMatchObject({ n: 1, calls: 4, state: "done", end: "started" });
  });

  test("the same draft again and again: one is free, then two that cut no fail end the try (four calls), and its retry 15 minutes later", async () => {
    const r = await rig();
    r.answers.push(short(), short(), short(), short(), good());
    expect(await r.run(PREOPEN)).toBe(0);
    expect(deckCalls(r)).toHaveLength(4);
    expect(r.kv("preopen")).toMatchObject({ n: 1, state: "failed", calls: 4, next: PREOPEN + MIN15 });
    expect(refused(r)).toEqual([{ edition: "preopen", rules: "B2-pages×1", stop: "flat" }]);
  });

  test("an unchanged answer is the draft as the model wrote it or as it was sent (a takeaway's period comes off in the checks)", async () => {
    const r = await rig();
    const dot = JSON.parse(short()) as DeckSpec;
    const n3 = dot.slides.findIndex((x) => x.kind === "numbers3");
    expect(n3).toBeGreaterThan(0);
    (dot.slides[n3] as { takeaway?: unknown }).takeaway = { text: "세 숫자가 같은 쪽을 가리켜요.", em: "같은 쪽을 가리켜요" };
    const sent = JSON.parse(JSON.stringify(dot)) as DeckSpec;
    (sent.slides[n3] as { takeaway?: unknown }).takeaway = { text: "세 숫자가 같은 쪽을 가리켜요", em: "같은 쪽을 가리켜요" };
    r.answers.push(JSON.stringify(dot), JSON.stringify(sent), short(19), good());
    expect(await r.run(PREOPEN)).toBe(1);
    const calls = deckCalls(r);
    expect((JSON.parse(calls[1]!.user) as { draft: unknown }).draft).toEqual(sent);
    // the sent one back is unchanged (not counted); a changed one after it is a fix again, its next line the plain one
    expect(calls.slice(1).map((c) => (JSON.parse(c.user) as { fix: string }).fix)).toEqual([SCHEDULED_FIX, `${SCHEDULED_SAME} ${SCHEDULED_FIX}`, SCHEDULED_FIX]);
    expect(r.kv("preopen")).toMatchObject({ calls: 4, end: "started" });
    // the draft back as the model wrote it, its period in place: unchanged too
    const again = await rig();
    again.answers.push(JSON.stringify(dot), JSON.stringify(dot), short(19), good());
    expect(await again.run(PREOPEN)).toBe(1);
    expect(deckCalls(again).slice(1).map((c) => (JSON.parse(c.user) as { fix: string }).fix)).toEqual([SCHEDULED_FIX, `${SCHEDULED_SAME} ${SCHEDULED_FIX}`, SCHEDULED_FIX]);
    expect(again.kv("preopen")).toMatchObject({ calls: 4, end: "started" });
  });

  test("a band whose text ends with a period passes at once: one period off before the checks, the deck keeps it without (team-lead 1137 1, DD 1138)", async () => {
    const r = await rig();
    const spec = dailySpec();
    const n3 = spec.slides.findIndex((x) => x.kind === "numbers3");
    (spec.slides[n3] as { takeaway?: unknown }).takeaway = { text: "세 숫자가 같은 쪽을 가리켜요.", em: "같은 쪽을 가리켜요" };
    r.answers.push(JSON.stringify(spec));
    expect(await r.run(PREOPEN)).toBe(1);
    expect(deckCalls(r)).toHaveLength(1);
    const rows = deckRows(r.w);
    expect(rows.map((x) => x.state)).toEqual(["ready"]);
    expect((JSON.parse(rows[0]!.spec_json as string) as DeckSpec).slides[n3]).toMatchObject({ takeaway: { text: "세 숫자가 같은 쪽을 가리켜요", em: "같은 쪽을 가리켜요" } });
  });

  test("a try that ends with no deck says why in one log line: the last fails' rule ids counted — no words of the model's, no name, no value (team-lead 1137 4)", async () => {
    const r = await rig();
    const named = JSON.parse(short()) as DeckSpec;
    const last = JSON.stringify({ ...named, summary: ["하늘 님의 판정이 나왔어요.", ...named.summary.slice(1)] });
    r.answers.push(short(), short(19), last);
    expect(await r.run(PREOPEN)).toBe(0);
    const lines = r.w.logs.filter((l) => l.event === "invest scheduled deck refused");
    // the third draft's own fails (the server never sends them back): the second call was sent the first's
    const sent = (JSON.parse(deckCalls(r)[2]!.user) as { fails: { rule: string }[] }).fails;
    expect(lines).toHaveLength(1);
    expect(lines[0]!.level).toBe("warn");
    expect(lines[0]!.fields).toEqual({ edition: "preopen", rules: expect.stringMatching(/^[A-Za-z0-9-]+×\d+( [A-Za-z0-9-]+×\d+)*$/), stop: "flat" });
    const rules = (lines[0]!.fields as { rules: string }).rules;
    expect(rules).toContain("B2-person×1");
    expect(rules).not.toBe(ruleCounts(sent));
    expect(JSON.stringify(lines)).not.toMatch(/[가-힣]|alice|%|\d+\.\d+/);
  });

  test("calls that throw: five, and the line says none and that the calls ran out", async () => {
    const r = await rig();
    r.w.h.app.core.deps.llm!.chat = async function* (i: ChatRequest) {
      r.chats.push(i);
      throw new Error("upstream 500");
    };
    expect(await r.run(PREOPEN)).toBe(0);
    expect(deckCalls(r)).toHaveLength(5);
    expect(refused(r)).toEqual([{ edition: "preopen", rules: "none", stop: "calls" }]);
  });

  test("a retry that would fall past the window: the failed card at once", async () => {
    const r = await rig();
    r.answers.push(short(), short(19), short(18));
    await r.run(KST(2026, 12, 1, 23, 5));
    expect(r.cards().map((c) => c.card.state)).toEqual(["failed"]);
    expect(r.kv("preopen")).toMatchObject({ n: 1, state: "done", end: "failed" });
  });

  test("a model that throws counts its calls; a restart mid-try is a failed try (its retry 15 minutes after it started, the second one ends in the card)", async () => {
    const r = await rig();
    const core = r.w.h.app.core;
    core.deps.llm!.chat = async function* (i: ChatRequest) {
      r.chats.push(i);
      throw new Error("upstream 500");
    };
    expect(await r.run(PREOPEN)).toBe(0);
    expect(deckCalls(r)).toHaveLength(5);
    expect(r.w.logs.filter((l) => l.event === "invest scheduled deck words failed")).toHaveLength(5);
    // a try a restart left running: failed; the next starts 15 minutes after the one that died
    const t0 = PREOPEN + 20 * 60_000 - MIN15;
    r.w.h.db.kvSet(r.p.id, "invest:deck_edition:preopen", JSON.stringify({ day: "2026-12-01", n: 1, state: "running", at: t0, calls: 1, next: null }), t0);
    r.chats.length = 0;
    core.deps.llm!.chat = async function* (i: ChatRequest) {
      r.chats.push(i);
      yield r.answers.shift() ?? "";
    };
    expect(await r.run(t0 + 60_000)).toBe(0);
    expect(r.kv("preopen")).toMatchObject({ n: 1, state: "failed", next: t0 + MIN15 });
    r.answers.push(good());
    expect(await r.run(t0 + MIN15)).toBe(1);
    expect(r.kv("preopen")).toMatchObject({ n: 2, state: "done", end: "started" });
  });

  test("a first try a restart left running at 09:50: its retry would be past 10:00, so the failed card at once (team-lead A6)", async () => {
    const r = await rig();
    const t0 = KST(2026, 12, 1, 9, 50);
    r.w.h.db.kvSet(r.p.id, "invest:deck_edition:morning", JSON.stringify({ day: "2026-12-01", n: 1, state: "running", at: t0, calls: 1, next: null }), t0);
    const before = r.pushes.length;
    expect(await r.run(KST(2026, 12, 1, 9, 52))).toBe(0);
    expect(deckCalls(r)).toEqual([]);
    expect(r.cards().map((c) => [c.card.name, c.card.state, c.card.failReason])).toEqual([["12월 1일 아침 심층판", "failed", SCHEDULED_FAIL]]);
    expect(r.kv("morning")).toMatchObject({ n: 1, state: "done", end: "failed" });
    expect(r.pushes.length).toBe(before);
    // the same mark at 09:40 (its retry 09:55, inside the window): no card, the retry waits
    const q = await rig();
    const t1 = KST(2026, 12, 1, 9, 40);
    q.w.h.db.kvSet(q.p.id, "invest:deck_edition:morning", JSON.stringify({ day: "2026-12-01", n: 1, state: "running", at: t1, calls: 1, next: null }), t1);
    expect(await q.run(KST(2026, 12, 1, 9, 42))).toBe(0);
    expect(q.cards()).toEqual([]);
    expect(q.kv("morning")).toMatchObject({ n: 1, state: "failed", next: t1 + MIN15 });
  });

  test("the retry a restart left running: the failed card at once, with the day's foot; no model call", async () => {
    const r = await rig();
    const t0 = PREOPEN + 20 * 60_000;
    r.w.h.db.kvSet(r.p.id, "invest:deck_edition:preopen", JSON.stringify({ day: "2026-12-01", n: 2, state: "running", at: t0, calls: 1, next: null }), t0);
    expect(await r.run(t0 + 60_000)).toBe(0);
    expect(deckCalls(r)).toEqual([]);
    const [c] = r.cards();
    expect(c!.card).toMatchObject({ state: "failed", failReason: SCHEDULED_FAIL });
    expect((c!.card as { foot: string }).foot).toMatch(/^기준 /);
    expect(r.kv("preopen")).toMatchObject({ n: 2, state: "done", end: "failed" });
  });
});

describe("(a) what holds it back", () => {
  test("the person's own deck making: wait, then go; the day's three used up: still made", async () => {
    const r = await rig();
    r.answers.push(good());
    // three decks of the person's today, one still making
    for (let i = 0; i < 3; i++) ownDeck(r, `dk_own${i}`, i === 2 ? "making" : "ready");
    expect(await r.run(PREOPEN)).toBe(0);
    expect(deckCalls(r)).toEqual([]);
    r.w.h.db.sql.query("UPDATE invest_decks SET state = 'ready' WHERE id = 'dk_own2'").run();
    expect(await r.run(PREOPEN + 60_000)).toBe(1);
    expect(r.w.decks.dayCount(r.p.id, "2026-12-01")).toBe(3);
  });

  test("the person's own deck started while the model answered: no second deck beside it; the try failed and comes back in 15 minutes", async () => {
    const r = await rig();
    r.w.h.app.core.deps.llm!.chat = async function* (i: ChatRequest) {
      r.chats.push(i);
      if (!i.system.startsWith(ANSWER)) return;
      ownDeck(r, "dk_mine", "making");
      yield good();
    };
    expect(await r.run(PREOPEN)).toBe(0);
    expect(deckRows(r.w).map((x) => x.id)).toEqual(["dk_mine"]);
    expect(r.cards()).toEqual([]);
    expect(r.kv("preopen")).toMatchObject({ n: 1, state: "failed", next: PREOPEN + MIN15 });
  });

  test("a server without the font or a model: no model call, no card, done for the day; sources off: nothing", async () => {
    const r = await rig({ font: false });
    r.answers.push(good());
    expect(await r.run(PREOPEN)).toBe(0);
    expect([deckCalls(r).length, deckRows(r.w).length]).toEqual([0, 0]);
    expect(r.kv("preopen")).toMatchObject({ state: "done", end: "no_env" });
    const off = await rig({ sources: false, report: false });
    expect(await off.run(PREOPEN)).toBe(0);
    expect(off.kv("preopen")).toBeNull();
    // a server without a model: the same as one without the font
    const bare = await rig();
    bare.w.h.app.core.deps.llm = undefined as never;
    expect(await bare.run(PREOPEN)).toBe(0);
    expect([bare.cards().length, deckRows(bare.w).length]).toEqual([0, 0]);
    expect(bare.kv("preopen")).toMatchObject({ state: "done", end: "no_env" });
  });

  test("two people: the one with the switch off gets none", async () => {
    const r = await rig();
    const b = await r.w.person("bob");
    await judge(r.w).catch(() => undefined);
    r.answers.push(good(), good());
    await r.run(PREOPEN);
    expect(deckRows(r.w).map((x) => x.user_id)).toEqual([r.p.id]);
    expect(r.w.h.db.kvGet(b.id, "invest:deck_edition:preopen")).toBeNull();
  });
});
