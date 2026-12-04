/**
 * deck-3b s1: the deck job (SERVER-CONTRACT "Invest (deck-3b) — 심층판"). The data comes from a synthetic market (the
 * report's calm FRED series, synthetic Yahoo bars: test/fake-toss.ts) through the server's own judgment; the build is a
 * fake that draws nothing (no Chrome, no font file). Nothing real is called.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CORE11, escapeConditions, recoverySignals, type Point } from "@pickle/quant";
import type { Card, InvestDeckCard, InvestOverview } from "@pickle/protocol";
import { BROWSER_START_FAIL, CHECK_FAIL, NO_BROWSER_FAIL, type DeckBuild } from "../src/deck/build.ts";
import { CHART_BARS_KEPT, DAILY_CHARTS_MAX, deckSnapshot, FIGURE_NAMES, NO_DATA_DAILY, noDataSymbol, symbolLabel, symbolPrefix, THRESHOLDS } from "../src/deck/data.ts";
import { figureText, lintModelText } from "../src/deck/text.ts";
import { renderDeck, renderSlide } from "../src/deck/render.ts";
import { cardOf, stopped } from "../src/deck/job.ts";
import { CONDITION_TEXT } from "../src/invest/stages.ts";
import { deckFixture } from "./deck-fixtures.ts";
import { NO_FONT_FAIL, NO_FONT_ROW } from "../src/deck/font.ts";
import {
  DECK_DAY_CAP,
  DECK_DAY_CAP_SENTENCE,
  DECK_INVALID,
  DECK_MAKING,
  DECK_NOT_FOUND,
  DECK_STARTED,
  DeckJobs,
  JOB_FAIL,
  PDF_DELETED_META,
  PROGRESS_EVERY_MS,
  RESTART_FAIL,
  takeawayPeriod,
  type DeckMenu,
} from "../src/deck/job.ts";
import type { DeckData, DeckFigure, DeckPages, DeckSpec, IfThenSlide, RisksSlide, ScenariosSlide } from "../src/deck/types.ts";
import { lineTail, N3_NAME_MAX, relationFaults, rowTokens, stateFaults, validateDeck, voiceEnd } from "../src/deck/validate.ts";
import { Db } from "../src/db/index.ts";
import { MIGRATIONS } from "../src/db/schema.ts";
import * as idb from "../src/invest/db.ts";
import { settleInvestCards } from "../src/invest/proposals.ts";
import { chartLevels } from "../src/invest/symbol.ts";

import { closeWorlds, cardsOf, dailySpec, deckRow, drawn, EIGHT, FONT, FONT_PATH, isRefusal, judge, KST, PDF, PNG, tbl, turnRow, weekdays, World, world } from "./deck-world.ts";

afterEach(closeWorlds);

describe("v18 (live DB migration): invest_decks on a schema-17 database", () => {
  test("a schema-17 database gains the table and its two indexes; what was there stays", async () => {
    const w = await world();
    const a = await w.person("alice");
    const before = w.h.db.sql.query("SELECT COUNT(*) AS n FROM messages").get() as { n: number };
    // and without v19's tables (snap-x-search), which run again after v18
    w.h.db.sql.exec("DROP TABLE invest_decks; DROP TABLE invest_x_posts; DROP TABLE invest_x_searched; DROP TABLE invest_x_days; PRAGMA user_version = 17;");
    const again = new Db(join(w.h.dir, "pickle.db"));
    expect(MIGRATIONS.length).toBe(19);
    expect(again.schemaVersion).toBe(19);
    const cols = (again.sql.query("PRAGMA table_info(invest_decks)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(["id", "user_id", "thread_id", "kind", "symbol", "name", "as_of_day", "state", "spec_json", "data_json", "summary_json", "headline", "foot", "slides", "done", "fail_reason", "retry", "retried", "day", "day_counts", "retry_day", "retry_counts", "attachment_id", "thumb", "pdf_deleted", "created_at", "updated_at", "ready_at"]);
    const idx = (again.sql.query("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'invest_decks' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
    expect(idx).toEqual(["invest_decks_attachment", "invest_decks_user"]);
    expect(again.sql.query("SELECT COUNT(*) AS n FROM messages").get()).toEqual(before);
    expect(again.sql.query("SELECT COUNT(*) AS n FROM users WHERE id = $u").get({ u: a.id })).toEqual({ n: 1 });
    again.close();
  });
});

describe("the sentences, word for word (DD 0153 E, 1020, 1026)", () => {
  test("each new sentence, and 세 번 is the cap's constant", () => {
    expect(DECK_MAKING).toBe("지금 만들고 있는 심층판이 있어요. 다 되면 하나 더 만들 수 있어요.");
    expect(DECK_DAY_CAP_SENTENCE).toBe("심층판은 하루에 세 번까지 만들어요. 내일 다시 만들 수 있어요.");
    expect(DECK_DAY_CAP).toBe(3);
    expect(DECK_DAY_CAP_SENTENCE).toContain(`${["", "한", "두", "세", "네", "다섯"][DECK_DAY_CAP]} 번`);
    expect(DECK_STARTED).toBe("심층판을 만들기 시작했어요. 다 되면 여기서 바로 열 수 있어요.");
    expect(DECK_INVALID).toBe("심층판 초안이 검사를 통과하지 못해서 이번에는 만들지 못했어요. 다시 말해 주면 새로 만들어요.");
    expect(RESTART_FAIL).toBe("서버가 다시 시작되어서 심층판을 만들지 못했어요.");
    expect(JOB_FAIL).toBe("문제가 생겨서 심층판을 만들지 못했어요.");
    expect(PDF_DELETED_META).toBe("보관함에서 지웠어요");
    expect(DECK_NOT_FOUND).toBe("이 심층판은 다시 만들 수 없어요. 채팅에서 말해 주면 새로 만들어요."); // the retry's 404 (DD 1237 S1, DD 1722)
    expect(NO_DATA_DAILY).toBe("시장 단계 판정이 없어서 심층판을 만들 수 없어요.");
    expect(noDataSymbol("SOXL")).toBe("SOXL 일봉이 없어서 심층판을 만들 수 없어요.");
  });
});

describe("deckData: what the model may name, or why there is no deck", () => {
  test("a daily menu from the day's reading: the kinds with data, figure texts, words, sources; at most 12 KB and no path", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const m = (await w.decks.deckData(a.id, "daily")) as DeckMenu;
    expect(m.ok).toBe(true);
    expect(m.name).toBe("12월 1일 일일 심층판");
    // no capture store, no valuation, no D8 inputs (1022, 1027); no stop to chart; no events; deck-4a's three with the
    // day's reading's data (DECK4A_DRAWN, on since 4a-3)
    expect(m.kinds).toEqual(["hero", "numbers3", "signal-board", "table", "grid11", "gauges", "scenarios", "risks", "if-then", "appendix", "sources", "disclaimer", "stat-cards", "line-threshold", "market-table"]);
    const fig = (id: string) => m.figures.find((f) => f.id === id);
    expect(fig("hy")).toEqual({ id: "hy", name: "하이일드 스프레드", text: "3.60%p", asOf: "2026-11-30", source: "fred" });
    expect(fig("vix")).toEqual({ id: "vix", name: "VIX", text: "20.00", asOf: "2026-11-30", source: "fred" });
    expect(fig("vix_th")).toEqual({ id: "vix_th", name: "VIX 악화 신호 기준", role: "threshold", of: "vix", signalSide: "above", text: "25", asOf: "2026-12-01", source: "rule" });
    // deck-3c (team-lead 1852 I, 1857; DD 1856): every threshold its side, as THRESHOLDS has it; nothing else has one here
    const lines = m.figures.filter((f) => f.role === "threshold");
    expect(lines.length).toBeGreaterThan(8);
    expect(lines.filter((f) => !f.signalSide || f.signalSide !== THRESHOLDS[f.id]!.signalSide).map((f) => f.id)).toEqual([]);
    expect(m.figures.filter((f) => !f.role && f.signalSide).map((f) => f.id)).toEqual([]);
    expect(fig("core_risk")!.text).toMatch(/^\d+개$/);
    expect(m.words.escape_label).toMatch(/^탈출/);
    expect(m.sources).toContainEqual({ key: "fred", name: "FRED", grade: "A" });
    expect(m.sources).toContainEqual({ key: "rule", name: "판정 규칙", grade: "A" });
    expect(m.limits).toEqual({ slides: [24, 30], sections: [4, 8], summaryLines: [3, 5], summaryChars: 60 });
    const text = JSON.stringify(m);
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(12 * 1024);
    for (const leak of [w.h.dir, FONT_PATH, ".ttf", "/Users/", "file:", process.execPath]) expect(text).not.toContain(leak);
    // the boundary is the check's, never the menu's: no strict, and where a reading is now is never said
    expect(text).not.toContain("strict");
    // nothing started, nothing counted
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(0);
    expect(w.build.calls).toEqual([]);
  });

  test("the refusals, each word for word and in the contract's order", async () => {
    const off = await world({ sources: false });
    const o = await off.person("olive");
    expect(await off.decks.deckData(o.id, "daily")).toEqual({ ok: false, code: "deck_no_data", sentence: NO_DATA_DAILY });

    const w = await world();
    const a = await w.person("alice");
    // before the first reading
    expect(await w.decks.deckData(a.id, "daily")).toEqual({ ok: false, code: "deck_no_data", sentence: NO_DATA_DAILY });
    // not watched comes before no data
    expect(await w.decks.deckData(a.id, "symbol", "SOXL")).toEqual({ ok: false, code: "not_watched", sentence: "감시 종목에 먼저 추가해 주세요." });
    idb.addWatch(w.h.db, { user_id: a.id, symbol: "NOBR", market: "US", name: "NOBR", added_at: EIGHT });
    expect(await w.decks.deckData(a.id, "symbol", "NOBR")).toEqual({ ok: false, code: "deck_no_data", sentence: "NOBR 일봉이 없어서 심층판을 만들 수 없어요." });
    await judge(w);
    expect(((await w.decks.deckData(a.id, "daily")) as DeckMenu).ok).toBe(true);

    const nofont = await world({ font: { ok: false, reason: "no_path", detail: "" } });
    const f = await nofont.person("fern");
    await judge(nofont);
    expect(await nofont.decks.deckData(f.id, "daily")).toEqual({ ok: false, code: "deck_font_off", sentence: NO_FONT_ROW });
    // ⑤ says so in its place (DD 0103-b E, screens-more 1938 1); a server with Chrome missing makes none either, but its
    // sentence is the failed card's, not ⑤'s
    expect(((await (await nofont.h.req("GET", "/api/invest", { token: f.token })).json()) as InvestOverview).decksNote).toBe(NO_FONT_ROW);
    const nochrome = await world({ chrome: join("/nowhere", "chrome") });
    const c = await nochrome.person("cass");
    await judge(nochrome);
    expect(await nochrome.decks.deckData(c.id, "daily")).toEqual({ ok: false, code: "deck_no_browser", sentence: NO_BROWSER_FAIL });
    // no data before the guards, the guards before the server's own state
    expect(await nochrome.decks.deckData(c.id, "symbol", "SOXL")).toEqual({ ok: false, code: "not_watched", sentence: "감시 종목에 먼저 추가해 주세요." });
  });
});

describe("a band ends with no period (team-lead 1137 1, DD 1138, DD 1219; real-1: twelve bands refused for a final period)", () => {
  test("takeawayPeriod: one final period off a band's text, spaces after it too; a second period, !, ? and … stay", () => {
    const out = (text: string) => {
      const s = { sections: [], summary: [], slides: [{ kind: "numbers3", takeaway: { text, em: "가리켜요" } }, { kind: "hero" }] } as never as DeckSpec;
      takeawayPeriod(s);
      return (s.slides[0] as { takeaway: { text: string } }).takeaway.text;
    };
    expect(["가리켜요.", "가리켜요. ", "가리켜요..", "가리켜요!", "가리켜요?", "가리켜요…", "가리켜요", "3.5"].map(out)).toEqual(["가리켜요", "가리켜요", "가리켜요.", "가리켜요!", "가리켜요?", "가리켜요…", "가리켜요", "3.5"]);
  });

  test("takeawayPeriod: the em loses its one final period the same way (DD 1219: A–D all end on the em); an em left out stays out", () => {
    const out = (text: string, em?: string) => {
      const s = { sections: [], summary: [], slides: [{ kind: "numbers3", takeaway: em === undefined ? { text } : { text, em } }] } as never as DeckSpec;
      takeawayPeriod(s);
      return (s.slides[0] as { takeaway: unknown }).takeaway;
    };
    const both = { text: "세 숫자가 같은 쪽을 가리켜요", em: "같은 쪽을 가리켜요" };
    // DD 1219's table: A text only, B both, C neither, D em only
    expect(out("세 숫자가 같은 쪽을 가리켜요.", "같은 쪽을 가리켜요")).toEqual(both);
    expect(out("세 숫자가 같은 쪽을 가리켜요.", "같은 쪽을 가리켜요.")).toEqual(both);
    expect(out("세 숫자가 같은 쪽을 가리켜요", "같은 쪽을 가리켜요")).toEqual(both);
    expect(out("세 숫자가 같은 쪽을 가리켜요", "같은 쪽을 가리켜요. ")).toEqual(both);
    // the em's !, ?, …, a second period stay (the checks send them back)
    expect(["가리켜요..", "가리켜요!", "가리켜요?", "가리켜요…"].map((em) => (out("가리켜요", em) as { em: string }).em)).toEqual(["가리켜요.", "가리켜요!", "가리켜요?", "가리켜요…"]);
    expect(out("세 숫자가 같은 쪽을 가리켜요.")).toEqual({ text: "세 숫자가 같은 쪽을 가리켜요" });
  });

  test("the tool's path: startDeck takes the period off before the checks; the kept spec has the band without it, drawn with em at its end; an em's own period too; ! still goes back", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const spec = dailySpec();
    const n3 = spec.slides.findIndex((x) => x.kind === "numbers3");
    (spec.slides[n3] as { takeaway?: unknown }).takeaway = { text: "세 숫자가 같은 쪽을 가리켜요.", em: "같은 쪽을 가리켜요" };
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec });
    if (isRefusal(got)) throw new Error(JSON.stringify(got));
    await w.decks.idle();
    const row = deckRow(w, got.deckId);
    expect(row.state).toBe("ready");
    const kept = JSON.parse(row.spec_json as string) as DeckSpec;
    expect((kept.slides[n3] as { takeaway?: unknown }).takeaway).toEqual({ text: "세 숫자가 같은 쪽을 가리켜요", em: "같은 쪽을 가리켜요" });
    const band = renderDeck(kept, JSON.parse(row.data_json as string) as DeckData).match(/<div class="tk" data-role="takeaway">([\s\S]*?)<\/div>/)?.[1] ?? "";
    expect(band.replace(/<[^>]+>/g, "")).toBe("세 숫자가 같은 쪽을 가리켜요");
    expect(band.endsWith("</em></p>")).toBe(true);
    expect(band.match(/<em>([\s\S]*)<\/em>/)?.[1]?.replace(/<[^>]+>/g, "")).toBe("같은 쪽을 가리켜요");
    // DD 1219 B and D: the em with its own period (B passed before this board; D did not) — both kept as the band above
    for (const [text, em] of [["세 숫자가 같은 쪽을 가리켜요.", "같은 쪽을 가리켜요."], ["세 숫자가 같은 쪽을 가리켜요", "같은 쪽을 가리켜요."]] as const) {
      const e = dailySpec();
      (e.slides[n3] as { takeaway?: unknown }).takeaway = { text, em };
      const g = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: e });
      if (isRefusal(g)) throw new Error(`${em}: ${JSON.stringify(g.fails)}`);
      await w.decks.idle();
      const k = deckRow(w, g.deckId);
      expect(k.state).toBe("ready");
      expect((JSON.parse(k.spec_json as string) as DeckSpec).slides[n3]).toMatchObject({ takeaway: { text: "세 숫자가 같은 쪽을 가리켜요", em: "같은 쪽을 가리켜요" } });
      const b = renderDeck(JSON.parse(k.spec_json as string) as DeckSpec, JSON.parse(k.data_json as string) as DeckData).match(/<div class="tk" data-role="takeaway">([\s\S]*?)<\/div>/)?.[1] ?? "";
      expect(b.match(/<em>([\s\S]*)<\/em>/)?.[1]?.replace(/<[^>]+>/g, "")).toBe("같은 쪽을 가리켜요");
    }
    const bang = dailySpec();
    (bang.slides[n3] as { takeaway?: unknown }).takeaway = { text: "세 숫자가 같은 쪽을 가리켜요!", em: "같은 쪽을 가리켜요" };
    const r = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: bang });
    if (!isRefusal(r)) throw new Error("! passed");
    expect(r.fails!.map((f) => f.rule)).toEqual(expect.arrayContaining(["FA4-10", "B2-takeaway"]));
  });
});

describe("startDeck: the checks again, then the row, the snapshot and the job", () => {
  test("a deck the model wrote from the real snapshot passes and is made: making 0/24, then ready in place", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const spec = dailySpec();
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec });
    if (isRefusal(got)) throw new Error(JSON.stringify(got));
    expect(got.card).toEqual({ type: "invest_deck", deckId: got.deckId, state: "making", name: "12월 1일 일일 심층판", progress: { done: 0, total: 24 } });
    const mid = turnRow(w, a, got.card);
    await w.decks.idle();
    const row = deckRow(w, got.deckId);
    const data = JSON.parse(row.data_json as string) as DeckData;
    // the stored snapshot is the deck the checks passed
    expect(validateDeck(spec, data)).toEqual([]);
    // no scenario word in 3b: no code judges 원문 A4 yet (team-lead 1028, DD 1028; DD 1237 S2)
    expect(data.stages).toBeDefined();
    expect("scenario" in data.stages!).toBe(false);
    expect(row.data_json as string).not.toContain('"scenario"');
    expect(row).toMatchObject({ state: "ready", done: 24, slides: 24, retry: 0, kind: "daily", day: "2026-12-01", day_counts: 1 });
    const [card] = cardsOf(w, mid);
    expect(card).toEqual({
      type: "invest_deck",
      deckId: got.deckId,
      state: "ready",
      name: "12월 1일 일일 심층판",
      thumbUrl: `/api/blobs/${got.deckId}`,
      meta: "24장 · PDF",
      summary: [expect.stringMatching(/^탈출 .+ 판정이 나왔어요\.$/), "하이일드 스프레드는 3.60%p이고 VIX는 20.00예요.", "미 10년물 금리는 4.50%예요."],
      attachmentId: row.attachment_id as string,
      foot: expect.stringMatching(/^기준 12월 1일 08:00 · FRED/),
      disclaimer: true,
    });
    // the build was told to skip the contact sheet; no path in the snapshot, the cards or the build's name
    expect(w.build.calls[0]).toMatchObject({ sheet: false, name: "daily-2026-12-01", font: FONT });
    for (const t of [row.data_json as string, row.spec_json as string, JSON.stringify(card)]) for (const leak of [w.h.dir, FONT_PATH, ".ttf", "file:"]) expect(t).not.toContain(leak);
  });

  test("the PDF goes into 보관함 as the person's attachment; slide 1 is the thumbnail, the owner's alone", async () => {
    const w = await world();
    const a = await w.person("alice");
    const b = await w.person("bob");
    await judge(w);
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    await w.decks.idle();
    const card = w.decks.deckCard(a.id, got.deckId)!;
    const att = w.h.db.getAttachment(a.id, card.attachmentId!)!;
    expect(att).toMatchObject({ filename: "12월 1일 일일 심층판.pdf", mime: "application/pdf", size: PDF.length, thread_id: a.threadId });
    expect(new Uint8Array(readFileSync(join(w.h.dir, "attachments", a.id, att.id)))).toEqual(PDF);
    const list = (await (await w.h.req("GET", "/api/attachments", { token: a.token })).json()) as { id: string }[];
    expect(list.map((x) => x.id)).toEqual([att.id]); // the PDF alone (DD 0153 A-7)
    const mine = await w.h.req("GET", `/api/blobs/${got.deckId}`, { token: a.token });
    expect(mine.status).toBe(200);
    expect(mine.headers.get("content-type")).toBe("image/png");
    expect(mine.headers.get("cache-control")).toContain("private");
    expect(new Uint8Array(await mine.arrayBuffer())).toEqual(PNG);
    expect((await w.h.req("GET", `/api/blobs/${got.deckId}`, { token: b.token })).status).toBe(404);
    expect((await w.h.req("GET", `/api/blobs/${got.deckId}?token=${b.token}`)).status).toBe(404);
    expect(w.decks.deckCard(b.id, got.deckId)).toBeNull();
  });

  test("the turn's thread left or gone while the deck is made: the deck is still made, its PDF in 보관함 with no thread (team-lead 1238 L8)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const away: [string, string][] = [
      ["t_left", "DELETE FROM thread_members WHERE thread_id = $t"],
      ["t_gone", "DELETE FROM threads WHERE id = $t"],
    ];
    for (const [id, sql] of away) {
      w.h.db.createThread({ id, ownerId: a.id, kind: "task", title: "심층판", subtitle: "", icon: "chat", now: w.h.clock.t }, [a.id]);
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      w.build.next = async (spec, data, o) => {
        await held;
        return drawn()(spec, data, o);
      };
      const got = await w.decks.startDeck({ userId: a.id, threadId: id, kind: "daily", spec: dailySpec() });
      if (isRefusal(got)) throw new Error(got.code);
      w.h.db.sql.query(sql).run({ t: id });
      expect(w.h.db.threadFor(id, a.id)).toBeNull();
      release();
      await w.decks.idle();
      const card = w.decks.deckCard(a.id, got.deckId)!;
      expect([id, card.state]).toEqual([id, "ready"]);
      expect(w.h.db.getAttachment(a.id, card.attachmentId!)).toMatchObject({ thread_id: null, filename: "12월 1일 일일 심층판.pdf" });
    }
  });

  test("a thumbnail only for a ready deck: a row with its picture that is not ready is 404 (team-lead 1238 L10)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    await w.decks.idle();
    expect((await w.h.req("GET", `/api/blobs/${got.deckId}`, { token: a.token })).status).toBe(200);
    for (const state of ["failed", "making"]) {
      w.h.db.sql.query("UPDATE invest_decks SET state = $s WHERE id = $id").run({ s: state, id: got.deckId });
      expect(deckRow(w, got.deckId)).toMatchObject({ state, thumb: 1, pdf_deleted: 0 });
      expect(existsSync(join(w.h.dir, "decks", a.id, `${got.deckId}.png`))).toBe(true);
      expect([state, (await w.h.req("GET", `/api/blobs/${got.deckId}`, { token: a.token })).status]).toEqual([state, 404]);
    }
  });

  test("progress is rewritten at most every 2 s; the move to ready is written at once", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    // each slide takes 500 ms of the server's clock: 24 slides, 12 s
    w.build.next = drawn({ step: () => (w.h.clock.t += 500) });
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    const mid = turnRow(w, a, got.card);
    expect(cardsOf(w, mid)[0]!.progress).toEqual({ done: 0, total: 24 });
    w.events.set(a.id, []);
    // the job's first await is the build; the row was written before it
    await w.decks.idle();
    const seen = (w.events.get(a.id) ?? []).filter((e) => e.type === "message" && e.message?.id === mid).map((e) => e.message!.cards[0] as InvestDeckCard);
    const making = seen.filter((c) => c.state === "making");
    expect(making.map((c) => c.progress!.done)).toEqual([4, 8, 12, 16, 20, 24]);
    expect(PROGRESS_EVERY_MS).toBe(2000);
    expect(seen.at(-1)!.state).toBe("ready");
    expect(seen.length).toBe(making.length + 1);
  });

  test("deck_invalid: the fails and the sentence; a number written by the model; a kind this deck has no data for; nothing counted", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const spec = dailySpec();
    spec.slides[2] = { ...spec.slides[2]!, headline: "VIX는 20이에요" };
    spec.slides[3] = { kind: "flows", section: "지표", kicker: "수급", headline: "외국인 수급이에요", symbol: "KOSPI", notes: [] } as never;
    const r = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec });
    if (!isRefusal(r)) throw new Error("made");
    expect(r.code).toBe("deck_invalid");
    expect(r.sentence).toBe(DECK_INVALID);
    expect(r.fails).toContainEqual({ slide: 3, rule: "FA4-9", what: 'headline: 숫자는 데이터 id로 써요: "20이에요"' });
    expect(r.fails).toContainEqual({ slide: 4, rule: "schema", what: "이 심층판에서는 flows 장을 쓸 수 없어요" });
    expect(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: "slides" })).toMatchObject({ ok: false, code: "deck_invalid", sentence: DECK_INVALID });
    expect(w.h.db.sql.query("SELECT COUNT(*) AS n FROM invest_decks").get()).toEqual({ n: 0 });
    expect(w.build.calls).toEqual([]);
  });

  test("one job in flight per person: a second while one is making is deck_making, and no second job", async () => {
    const w = await world();
    const a = await w.person("alice");
    const b = await w.person("bob");
    await judge(w);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.build.next = async (spec, data, o) => {
      await held;
      return drawn()(spec, data, o);
    };
    const one = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    expect(isRefusal(one)).toBe(false);
    expect(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() })).toEqual({ ok: false, code: "deck_making", sentence: DECK_MAKING });
    expect(await w.decks.deckData(a.id, "daily")).toEqual({ ok: false, code: "deck_making", sentence: DECK_MAKING });
    // someone else's deck is theirs: bob may make one
    expect(isRefusal(await w.decks.startDeck({ userId: b.id, threadId: b.threadId, kind: "daily", spec: dailySpec() }))).toBe(false);
    release();
    await w.decks.idle();
    expect(w.build.calls.length).toBe(2);
  });

  test("three per person and KST day, failed ones and retries counted; the next KST day starts again", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    w.build.next = async () => ({ ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true });
    const first = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(first)) throw new Error(first.code);
    await w.decks.idle();
    // its retry counts
    expect((await w.h.req("POST", `/api/invest/decks/${first.deckId}/retry`, { token: a.token })).status).toBe(202);
    await w.decks.idle();
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(2);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.build.next = async () => {
      await held;
      return { ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true };
    };
    expect(isRefusal(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() }))).toBe(false);
    // making and at the cap at once: the contract's order, deck_making first
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(3);
    expect(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() })).toEqual({ ok: false, code: "deck_making", sentence: DECK_MAKING });
    release();
    await w.decks.idle();
    expect(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() })).toEqual({ ok: false, code: "deck_day_cap", sentence: DECK_DAY_CAP_SENTENCE });
    expect(await w.decks.deckData(a.id, "daily")).toEqual({ ok: false, code: "deck_day_cap", sentence: DECK_DAY_CAP_SENTENCE });
    // 00:00 KST: a new day
    w.h.clock.t = KST(2026, 12, 2, 0, 0);
    expect(isRefusal(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() }))).toBe(false);
  });

  test("the day's three are each person's own: someone else's three block none of mine (team-lead 1238 L3)", async () => {
    const w = await world();
    const a = await w.person("alice");
    const b = await w.person("bob");
    await judge(w);
    for (let i = 0; i < DECK_DAY_CAP; i++) {
      const got = await w.decks.startDeck({ userId: b.id, threadId: b.threadId, kind: "daily", spec: dailySpec() });
      if (isRefusal(got)) throw new Error(got.code);
      await w.decks.idle();
    }
    expect(await w.decks.deckData(b.id, "daily")).toEqual({ ok: false, code: "deck_day_cap", sentence: DECK_DAY_CAP_SENTENCE });
    // mine: the menu, a deck, and its retry
    expect(((await w.decks.deckData(a.id, "daily")) as DeckMenu).ok).toBe(true);
    w.build.next = async () => ({ ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true });
    const mine = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(mine)) throw new Error(mine.code);
    await w.decks.idle();
    expect((await w.h.req("POST", `/api/invest/decks/${mine.deckId}/retry`, { token: a.token })).status).toBe(202);
    await w.decks.idle();
    expect([w.decks.dayCount(a.id, "2026-12-01"), w.decks.dayCount(b.id, "2026-12-01")]).toEqual([2, 3]);
  });
});

describe("failed decks and the one retry", () => {
  const failWith = async (w: World, a: { id: string; threadId: string }, out: DeckBuild | (() => never)) => {
    w.build.next = async () => (typeof out === "function" ? out() : out);
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    const mid = turnRow(w, a, got.card);
    // written as making: the job has not drawn yet; what follows is its rewrite
    expect(cardsOf(w, mid)[0]!.state).toBe("making");
    await w.decks.idle();
    return { id: got.deckId, mid };
  };

  test("each failure's sentence and whether it offers a retry; never a half deck", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const cases: [DeckBuild, boolean][] = [
      [{ ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true }, true],
      [{ ok: false, reason: "check", sentence: CHECK_FAIL, retry: false }, false],
      [{ ok: false, reason: "font", sentence: NO_FONT_FAIL, retry: false }, false],
      [{ ok: false, reason: "browser", sentence: NO_BROWSER_FAIL, retry: false }, false],
    ];
    for (const [out, retry] of cases) {
      w.h.db.sql.exec("DELETE FROM invest_decks");
      const f = await failWith(w, a, out);
      const [card] = cardsOf(w, f.mid);
      expect(card).toEqual({
        type: "invest_deck",
        deckId: f.id,
        state: "failed",
        name: "12월 1일 일일 심층판",
        failReason: (out as { sentence: string }).sentence,
        summary: expect.any(Array),
        ...(retry ? { retry: true } : {}),
        foot: expect.stringMatching(/^기준 12월 1일 08:00/),
        disclaimer: true,
      });
    }
    expect(w.h.db.listAttachments(a.id)).toEqual([]);
    expect(existsSync(join(w.h.dir, "decks"))).toBe(false);
  });

  test("anything thrown is failed with DD 1026's sentence and one retry: no making row, no error text in the card or the log", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const f = await failWith(w, a, () => {
      throw new Error(`Chrome did not finish in 90000 ms at ${FONT_PATH} /private/stderr-tail`);
    });
    expect(w.h.db.sql.query("SELECT COUNT(*) AS n FROM invest_decks WHERE state = 'making'").get()).toEqual({ n: 0 });
    const [card] = cardsOf(w, f.mid);
    expect(card).toMatchObject({ state: "failed", failReason: JOB_FAIL, retry: true });
    expect(card.failReason).toBe("문제가 생겨서 심층판을 만들지 못했어요.");
    const logged = JSON.stringify(w.logs);
    expect(w.logs).toContainEqual({ level: "warn", event: "deck job failed", fields: { deckId: f.id, kind: "Error" } });
    // the font path the server was given (config, as PICKLE_DECK_FONT would): not in the row, the log or the card (MF 1126 7)
    const row = JSON.stringify(deckRow(w, f.id));
    for (const leak of ["90000", FONT_PATH, "NotoSansKR", "stderr", "Chrome did not", w.h.dir]) {
      expect(logged).not.toContain(leak);
      expect(JSON.stringify(card)).not.toContain(leak);
      expect(row).not.toContain(leak);
    }
  });

  test("a file not written is failed too, and leaves no file behind", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    // the thumbnail's folder is a file: the write fails after the PDF was written
    writeFileSync(join(w.h.dir, "decks"), "not a folder");
    const f = await failWith(w, a, { ok: true, pdf: PDF, html: "", pngs: [PNG], check: {} as never });
    expect(cardsOf(w, f.mid)[0]).toMatchObject({ state: "failed", failReason: JOB_FAIL, retry: true });
    expect(w.h.db.listAttachments(a.id)).toEqual([]);
    const dir = join(w.h.dir, "attachments", a.id);
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
  });

  test("a row that left making while its job ran stays as it was left: no attachment, PDF or thumbnail over it (team-lead 1238 L6)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.build.next = async (spec, data, o) => {
      await held;
      return drawn()(spec, data, o);
    };
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    expect(w.build.calls.length).toBe(1); // the job has read its row and is drawing
    w.h.db.sql.query("UPDATE invest_decks SET state = 'failed', fail_reason = $s, retry = 0 WHERE id = $id").run({ s: RESTART_FAIL, id: got.deckId });
    release();
    await w.decks.idle();
    expect(deckRow(w, got.deckId)).toMatchObject({ state: "failed", fail_reason: RESTART_FAIL, retry: 0, attachment_id: null, thumb: 0 });
    expect(w.h.db.listAttachments(a.id)).toEqual([]);
    const files = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);
    expect([files(join(w.h.dir, "attachments", a.id)), files(join(w.h.dir, "decks", a.id))]).toEqual([[], []]);
    expect(w.logs).toContainEqual({ level: "warn", event: "deck job failed", fields: { deckId: got.deckId, kind: "Error" } });
  });

  test("retry: 202 and the same card back to making from the stored spec and snapshot; a retried deck that fails again keeps its reason and no retry", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const f = await failWith(w, a, { ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true });
    const before = deckRow(w, f.id);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const seen: { spec: DeckPages; data: DeckData }[] = [];
    w.build.next = async (spec, data) => {
      seen.push({ spec, data });
      await held;
      return { ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true };
    };
    const res = await w.h.req("POST", `/api/invest/decks/${f.id}/retry`, { token: a.token });
    expect(res.status).toBe(202);
    expect(((await res.json()) as { card: InvestDeckCard }).card).toEqual({ type: "invest_deck", deckId: f.id, state: "making", name: "12월 1일 일일 심층판", progress: { done: 0, total: 24 } });
    expect(cardsOf(w, f.mid)[0]).toMatchObject({ state: "making", disclaimer: true });
    release();
    await w.decks.idle();
    expect(JSON.stringify(seen[0]!.data)).toBe(before.data_json as string);
    expect(JSON.stringify(seen[0]!.spec)).toBe(before.spec_json as string);
    const [card] = cardsOf(w, f.mid);
    expect(card).toMatchObject({ state: "failed", failReason: BROWSER_START_FAIL });
    expect("retry" in card).toBe(false);
    // no second retry
    const again = await w.h.req("POST", `/api/invest/decks/${f.id}/retry`, { token: a.token });
    expect(again.status).toBe(404);
    expect(((await again.json()) as { message: string }).message).toBe(DECK_NOT_FOUND);
  });

  test("retry: someone else's deck and a deck without retry are 404; 409 while another is making; 429 at the day's cap", async () => {
    const w = await world();
    const a = await w.person("alice");
    const b = await w.person("bob");
    await judge(w);
    const f = await failWith(w, a, { ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true });
    expect((await w.h.req("POST", `/api/invest/decks/${f.id}/retry`, { token: b.token })).status).toBe(404);
    const noRetry = await failWith(w, a, { ok: false, reason: "check", sentence: CHECK_FAIL, retry: false });
    expect((await w.h.req("POST", `/api/invest/decks/${noRetry.id}/retry`, { token: a.token })).status).toBe(404);
    // another deck making
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.build.next = async (spec, data, o) => {
      await held;
      return drawn()(spec, data, o);
    };
    expect(isRefusal(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() }))).toBe(false);
    const busy = await w.h.req("POST", `/api/invest/decks/${f.id}/retry`, { token: a.token });
    expect(busy.status).toBe(409);
    expect(await busy.json()).toMatchObject({ error: "deck_making", message: DECK_MAKING });
    // a deck without retry is 404 before anything else is asked: not 409 while another is making (team-lead 1238 L5)
    const busyNo = await w.h.req("POST", `/api/invest/decks/${noRetry.id}/retry`, { token: a.token });
    expect(busyNo.status).toBe(404);
    expect(await busyNo.json()).toMatchObject({ message: DECK_NOT_FOUND });
    release();
    await w.decks.idle();
    // three runs today: the cap
    const capped = await w.h.req("POST", `/api/invest/decks/${f.id}/retry`, { token: a.token });
    expect(capped.status).toBe(429);
    expect(await capped.json()).toMatchObject({ error: "deck_day_cap", message: DECK_DAY_CAP_SENTENCE });
    // nor 429 at the cap (L5)
    const cappedNo = await w.h.req("POST", `/api/invest/decks/${noRetry.id}/retry`, { token: a.token });
    expect(cappedNo.status).toBe(404);
    expect(await cappedNo.json()).toMatchObject({ message: DECK_NOT_FOUND });
    expect(deckRow(w, f.id)).toMatchObject({ state: "failed", retry: 1, retried: 0 });
  });

  test("a restart fails a making job with its sentence, not counted, with a retry; the retry counts; a retry a restart failed has none", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    // held: the process "stops" here (released at the end, when the rows are no longer making and nothing changes)
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.build.next = async () => {
      await held;
      return { ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true };
    };
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    const mid = turnRow(w, a, got.card);
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(1);
    // the next start: a new DeckJobs over the same database sweeps
    const next = new DeckJobs(w.h.app.core);
    expect(deckRow(w, got.deckId)).toMatchObject({ state: "failed", fail_reason: RESTART_FAIL, retry: 1, day_counts: 0 });
    expect(cardsOf(w, mid)[0]).toMatchObject({ state: "failed", failReason: RESTART_FAIL, retry: true, disclaimer: true });
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(0);
    // its retry counts, and a restart during the retry leaves no retry and does not count it
    next.retry(a.id, got.deckId);
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(1);
    new DeckJobs(w.h.app.core);
    expect(deckRow(w, got.deckId)).toMatchObject({ state: "failed", fail_reason: RESTART_FAIL, retry: 0, retried: 1, retry_counts: 0 });
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(0);
    expect("retry" in cardsOf(w, mid)[0]!).toBe(false);
    release();
    await next.idle();
    await w.decks.idle();
    expect(deckRow(w, got.deckId)).toMatchObject({ state: "failed", fail_reason: RESTART_FAIL, retry: 0 });
  });

  test("settleInvestCards swaps the card for the job's state: a job that failed within the turn never shows making", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    w.build.next = async () => ({ ok: false, reason: "check", sentence: CHECK_FAIL, retry: false });
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    await w.decks.idle();
    const settled = settleInvestCards(w.h.app.core, a.id, [got.card as Card]);
    expect(settled).toEqual([{ ...w.decks.deckCard(a.id, got.deckId)!, disclaimer: true } as Card]);
    expect((settled[0] as InvestDeckCard).state).toBe("failed");
    // someone else's id stays as it came
    expect(settleInvestCards(w.h.app.core, "u_other", [got.card as Card])).toEqual([{ ...got.card, disclaimer: true } as Card]);
  });
});

describe("the overview and a deleted PDF", () => {
  test("InvestOverview.decks: the last five ready decks with their PDF, newest first; a deleted PDF leaves the list and rewrites the card", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const ids: string[] = [];
    for (let day = 0; day < 6; day++) {
      w.h.clock.t = EIGHT + day * 86_400_000 + 60_000;
      const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
      if (isRefusal(got)) throw new Error(got.code);
      ids.push(got.deckId);
      if (day === 5) turnRow(w, a, got.card, "m_last");
      await w.decks.idle();
    }
    const ov = async () => ((await (await w.h.req("GET", "/api/invest", { token: a.token })).json()) as InvestOverview).decks;
    const list = await ov();
    expect(list.map((d) => d.id)).toEqual(ids.slice(1).reverse());
    // name: the card's, the PDF's file name without .pdf (screens-more 1938 2)
    expect(list[0]).toEqual({ id: ids[5], name: "12월 1일 일일 심층판", headline: "신용 경계가 이어지는 아침이에요", meta: "일일 심층판 · 24장 · 12월 1일", attachmentId: expect.stringMatching(/^f_/), thumbUrl: `/api/blobs/${ids[5]}` });
    // one reading (12월 1일's) under all five
    expect(list.map((d) => d.name)).toEqual(Array(5).fill("12월 1일 일일 심층판"));
    const att = w.h.db.sql.query("SELECT filename FROM attachments WHERE id = $id").get({ id: list[0]!.attachmentId }) as { filename: string };
    expect(att.filename).toBe(`${list[0]!.name}.pdf`);
    // a server with its font: no note under ⑤ (DD 0103-b E)
    expect(((await (await w.h.req("GET", "/api/invest", { token: a.token })).json()) as InvestOverview).decksNote).toBeNull();
    // the PDF deleted from 보관함
    w.events.set(a.id, []);
    const del = await w.h.req("DELETE", `/api/attachments/${list[0]!.attachmentId}`, { token: a.token });
    expect(del.status).toBe(200);
    const shown = (w.events.get(a.id) ?? []).filter((e) => e.type === "message" && e.message?.id === "m_last").map((e) => e.message!.cards[0] as InvestDeckCard);
    expect(shown.map((c) => c.meta)).toEqual(["보관함에서 지웠어요"]);
    expect((await ov()).map((d) => d.id)).toEqual(ids.slice(0, 5).reverse());
    const [card] = cardsOf(w, "m_last");
    expect(card).toEqual({ type: "invest_deck", deckId: ids[5], state: "ready", name: "12월 1일 일일 심층판", meta: "보관함에서 지웠어요", summary: expect.any(Array), foot: expect.any(String), disclaimer: true });
    expect(existsSync(join(w.h.dir, "decks", a.id, `${ids[5]}.png`))).toBe(false);
    expect((await w.h.req("GET", `/api/blobs/${ids[5]}`, { token: a.token })).status).toBe(404);
    expect(w.decks.deckCard(a.id, ids[5]!)).toEqual({ ...card, disclaimer: undefined } as never);
  });

  test("pdfDeleted answers only the PDF's owner: another person naming the attachment changes nothing (team-lead 1238 L7)", async () => {
    const w = await world();
    const a = await w.person("alice");
    const b = await w.person("bob");
    await judge(w);
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    const mid = turnRow(w, a, got.card);
    await w.decks.idle();
    const att = w.decks.deckCard(a.id, got.deckId)!.attachmentId!;
    expect(w.decks.pdfDeleted(b.id, att)).toEqual({ messages: [], thumb: null });
    expect(deckRow(w, got.deckId)).toMatchObject({ state: "ready", attachment_id: att, pdf_deleted: 0, thumb: 1 });
    expect(cardsOf(w, mid)[0]).toMatchObject({ attachmentId: att, thumbUrl: `/api/blobs/${got.deckId}` });
    expect((await w.h.req("GET", `/api/blobs/${got.deckId}`, { token: a.token })).status).toBe(200);
    // the owner's own does
    expect(w.decks.pdfDeleted(a.id, att).messages).toEqual([mid]);
    expect(deckRow(w, got.deckId)).toMatchObject({ pdf_deleted: 1, thumb: 0 });
  });
});

describe("a symbol deck: the symbol screen's chart, nothing added or left out (DD 1024)", () => {
  test("a watched symbol with a stop: its name, the level chart of chartLevels, its figures", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    idb.addWatch(w.h.db, { user_id: a.id, symbol: "SOXL", market: "US", name: "SOXL", added_at: EIGHT });
    const rule = (id: string, kind: string, extra: Record<string, unknown>) =>
      idb.insertRule(w.h.db, { id, user_id: a.id, symbol: "SOXL", kind, direction: kind === "stop" ? "below" : "above", level: null, price: null, lo: null, hi: null, action: "notify", once: 0, buffer_pct: null, conditions_json: null, until_day: null, state: "armed", hit_at: null, hit_seq: 0, cleared_at: null, paused_at: null, seen_slot: null, real_confirmed_at: null, rev: 1, created_by: "person", created_at: EIGHT, updated_at: EIGHT, ...extra } as never);
    rule("r_stop", "stop", { price: 27 });
    rule("r_t1", "target", { level: 1, price: 33 });
    const m = (await w.decks.deckData(a.id, "symbol", "soxl")) as DeckMenu;
    expect(m.ok).toBe(true);
    expect(m).toMatchObject({ kind: "symbol", symbol: "SOXL", name: "11월 30일 SOXL 심층판", charts: ["SOXL"] });
    expect(m.kinds).toContain("level-chart");
    const p = symbolPrefix("SOXL");
    expect(m.figures.find((f) => f.id === `${p}_close`)).toEqual({ id: "soxl_close", name: "SOXL 종가", text: "$30.00", asOf: "2026-11-30", source: "yahoo" });
    expect(m.figures.find((f) => f.id === `${p}_stop`)).toMatchObject({ name: "SOXL 손절", text: "$27.00", source: "mine", of: "soxl_close", signalSide: "below" });
    expect(m.figures.find((f) => f.id === `${p}_target1`)!.signalSide).toBeUndefined();
    expect(m.figures.find((f) => f.id === `${p}_target1`)).toMatchObject({ name: "SOXL 1차 익절", text: "$33.00", source: "mine" });
    // team-lead 1309: the side in a word, never a minus sign
    expect(m.figures.find((f) => f.id === `${p}_stop_gap`)).toMatchObject({ name: "SOXL 손절까지", text: "10.0% 아래" });
    expect(m.figures.filter((f) => !f.name).map((f) => f.id)).toEqual([]);
    expect(m.figures.filter((f) => f.role).map((f) => f.id).sort()).toEqual(Object.keys(THRESHOLDS).sort());
    const spec = dailySpec();
    spec.slides[9] = { kind: "level-chart", section: "금리", kicker: "레벨 차트", headline: "손절선과 익절선이에요", symbol: "SOXL", note: "손절선까지 거리를 봐요." } as never;
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "symbol", symbol: "SOXL", spec });
    if (isRefusal(got)) throw new Error(JSON.stringify(got));
    const data = JSON.parse(deckRow(w, got.deckId).data_json as string) as DeckData;
    const want = chartLevels("US", idb.rules(w.h.db, a.id, "SOXL")).map((l) => ({ kind: l.kind, price: l.price, ...(l.hi != null ? { hi: l.hi } : {}) }));
    expect(data.charts!.SOXL!.input.levels).toEqual(want);
    expect(want.map((l) => l.kind)).toEqual(["stop", "target1"]);
    expect(data.charts!.SOXL!.input.bars.length).toBe(CHART_BARS_KEPT);
    expect(data.charts!.SOXL!.input.bars.at(-1)!.t).toBe("2026-11-30");
    await w.decks.idle();
    expect(w.decks.deckCard(a.id, got.deckId)).toMatchObject({ state: "ready", name: "11월 30일 SOXL 심층판", foot: expect.stringMatching(/^기준 11월 30일 종가 · Yahoo\(지연 시세\)/) });
    // the PDF's pages: the 24 slides and the level chart's divider (deck-4a, DD 2152 4)
    expect((await (await w.h.req("GET", "/api/invest", { token: a.token })).json() as InvestOverview).decks[0]!.meta).toBe("SOXL 심층판 · 25장 · 11월 30일");
  });

  test("no stop, or fewer than 30 bars: no level-chart in the kinds; a daily deck charts at most three stops", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    for (const sym of ["SOXL", "TQQQ", "SHRT"]) idb.addWatch(w.h.db, { user_id: a.id, symbol: sym, market: "US", name: sym, added_at: EIGHT });
    expect(((await w.decks.deckData(a.id, "symbol", "SOXL")) as DeckMenu).kinds).not.toContain("level-chart");
    const stop = (sym: string) => idb.insertRule(w.h.db, { id: `r_${sym}`, user_id: a.id, symbol: sym, kind: "stop", direction: "below", level: null, price: 5, lo: null, hi: null, action: "notify", once: 0, buffer_pct: null, conditions_json: null, until_day: null, state: "armed", hit_at: null, hit_seq: 0, cleared_at: null, paused_at: null, seen_slot: null, real_confirmed_at: null, rev: 1, created_by: "person", created_at: EIGHT, updated_at: EIGHT } as never);
    stop("SHRT");
    expect(((await w.decks.deckData(a.id, "symbol", "SHRT")) as DeckMenu).kinds).not.toContain("level-chart");
    stop("SOXL");
    stop("TQQQ");
    const daily = (await w.decks.deckData(a.id, "daily")) as DeckMenu;
    expect(daily.charts.sort()).toEqual(["SOXL", "TQQQ"]);
    expect(daily.kinds).toContain("level-chart");
    expect(DAILY_CHARTS_MAX).toBe(3);
    // four watched symbols could be charted: three are
    for (const sym of ["QQQ", "SPY"]) {
      idb.addWatch(w.h.db, { user_id: a.id, symbol: sym, market: "US", name: sym, added_at: EIGHT });
      stop(sym);
    }
    const four = (await w.decks.deckData(a.id, "daily")) as DeckMenu;
    expect(four.charts.length).toBe(DAILY_CHARTS_MAX);
    expect(new TextEncoder().encode(JSON.stringify(four)).length).toBeLessThanOrEqual(12 * 1024);
    expect(new TextEncoder().encode(JSON.stringify(daily)).length).toBeLessThanOrEqual(12 * 1024);
  });
});

describe("the thresholds are quant's own (risks' thresholdRef)", () => {
  const pts = (vals: number[], last = "2026-11-30") => {
    const days = weekdays("2024-01-01", last).slice(-vals.length);
    return days.map((t, i): Point => ({ t, v: vals[i]! }));
  };
  const st = (id: string, input: Parameters<typeof escapeConditions>[0]) => [...escapeConditions(input).a, ...escapeConditions(input).d, ...recoverySignals(input)].find((c) => c.id === id)!.status;
  const v = (id: string) => THRESHOLDS[id]!.value as number;
  test("at the threshold the condition is met, just under it is not", () => {
    expect([st("A2", { vix: pts([v("vix_th"), v("vix_th")]) }), st("A2", { vix: pts([v("vix_th"), v("vix_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    expect([st("D2", { vix: pts([v("vix_severe_th"), v("vix_severe_th"), v("vix_severe_th")]) }), st("D2", { vix: pts([30, 30, v("vix_severe_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    const hy = (last: number) => ({ hy: pts([...Array(200).fill(last - 0.2), last]) });
    expect([st("A1", hy(v("hy_th"))), st("A1", hy(v("hy_th") - 0.01))]).toEqual(["met", "unmet"]);
    expect([st("D1", hy(v("hy_severe_th"))), st("D1", { hy: pts([...Array(200).fill(3.9), v("hy_severe_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    expect([st("A1", { hy: pts([...Array(200).fill(2), 2 + v("hy_widen_th")]) }), st("A1", { hy: pts([...Array(200).fill(2), 2 + v("hy_widen_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    expect([st("A4", { coreCpiMoM: pts([v("core_cpi_th")]) }), st("A4", { coreCpiMoM: pts([v("core_cpi_th") - 0.06]) })]).toEqual(["met", "unmet"]);
    expect([st("A5", { dgs10: pts(Array(10).fill(v("ust10y_th") + 0.01)) }), st("A5", { dgs10: pts(Array(10).fill(v("ust10y_th"))) })]).toEqual(["met", "unmet"]);
    expect([st("A7", { sahm: pts([v("sahm_th")]), claims4w: pts([1]) }), st("A7", { sahm: pts([v("sahm_th") - 0.01]), claims4w: pts([1]) })]).toEqual(["met", "unmet"]);
    expect([st("A7", { sahm: pts([0]), claims4w: pts([v("claims_th")]) }), st("A7", { sahm: pts([0]), claims4w: pts([v("claims_th") - 1]) })]).toEqual(["met", "unmet"]);
    expect([st("D4", { sahm: pts([v("sahm_severe_th")]) }), st("D4", { sahm: pts([v("sahm_severe_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    expect([st("D5", { nfci: pts([v("nfci_th")]) }), st("D5", { nfci: pts([v("nfci_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    expect([st("R4", { breadth200: pts([v("breadth_th")]) }), st("R4", { breadth200: pts([v("breadth_th") - 0.01]) })]).toEqual(["met", "unmet"]);
  });
});

describe("names, thresholds and repeats (DD 1309-b 2–4, team-lead 1309)", () => {
  test("every figure of a daily menu has the app's name, each one the model can copy as it is; one name per figure; the role threshold on the rules' numbers alone", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const m = (await w.decks.deckData(a.id, "daily")) as DeckMenu;
    expect(m.figures.length).toBeGreaterThan(40);
    expect(m.figures.filter((f) => !f.name).map((f) => f.id)).toEqual([]);
    for (const f of m.figures) expect([f.id, lintModelText(f.name!)]).toEqual([f.id, []]);
    expect(new Set(m.figures.map((f) => f.name)).size).toBe(m.figures.length);
    expect(m.figures.filter((f) => f.role).map((f) => f.id).sort()).toEqual(Object.keys(THRESHOLDS).sort());
    expect(new Set(m.figures.map((f) => f.role))).toEqual(new Set([undefined, "threshold"]));
    expect(m.figures.find((f) => f.id === "core_unknown")!.name).toBe("11지표 중 확인 불가");
    expect(m.figures.find((f) => f.id === "sahm")!.name).toBe("삼의 법칙");
  });

  test("the names are the app's words: the 11 indicators' cells and the 투자 screen's condition lines", () => {
    const cell = (no: number) => CORE11.find((r) => r.no === no)!.name;
    expect([FIGURE_NAMES.ust10y, FIGURE_NAMES.hy, FIGURE_NAMES.yen_1m, FIGURE_NAMES.unrate, FIGURE_NAMES.breadth]).toEqual([cell(1), cell(3), cell(4), cell(5), cell(7)]);
    const lines = Object.values(CONDITION_TEXT).join(" / ");
    for (const id of ["vix", "hy", "spx", "sahm", "claims4w", "kospi", "nfci", "ust2y", "fed_upper"]) expect([id, lines.includes(FIGURE_NAMES[id]!)]).toEqual([id, true]);
    for (const [id, t] of Object.entries(THRESHOLDS)) expect([id, t.role, lintModelText(t.name!)]).toEqual([id, "threshold", []]);
    // every name, the figures this world has no data for too (capex, foreign flows)
    for (const [id, name] of Object.entries(FIGURE_NAMES)) expect([id, lintModelText(name)]).toEqual([id, []]);
    const names = [...Object.values(FIGURE_NAMES), ...Object.values(THRESHOLDS).map((t) => t.name)];
    expect(new Set(names).size).toBe(names.length);
  });

  test("a symbol goes by its ticker in the US and by its name in Korea (a code reads as a number)", () => {
    expect(symbolLabel({ symbol: "SOXL", market: "US", name: "Direxion Daily Semiconductor Bull 3X" })).toBe("SOXL");
    expect(symbolLabel({ symbol: "005930", market: "KR", name: "삼성전자" })).toBe("삼성전자");
    expect(symbolLabel({ symbol: "005930", market: "KR", name: "" })).toBe("005930");
  });

  test("stop_gap's words: 25.0% 아래 under the close, 3.0% 위 over it, no sign; a gap that rounds to nothing has no side", () => {
    const gap = (value: number) => figureText({ value, format: "gap", digits: 1, asOf: "2026-11-30", source: "mine" });
    expect([gap(-25), gap(3), gap(-0.04), gap(0.04), gap(0), gap(-1234.56)]).toEqual(["25.0% 아래", "3.0% 위", "0.0%", "0.0%", "0.0%", "1,234.6% 아래"]);
  });

  test("B2-threshold: a risk's thresholdRef is a rule's number; a count or a reading is not, the same risk on a threshold passes", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const spec = dailySpec();
    const n = spec.slides.findIndex((x) => x.kind === "risks");
    const risks = spec.slides[n] as Extract<DeckSpec["slides"][number], { kind: "risks" }>;
    const bad = { ...spec, slides: spec.slides.map((x, i) => (i === n ? { ...risks, items: risks.items.map((it, k) => (k === 0 ? { ...it, thresholdRef: "core_risk" } : k === 1 ? { ...it, thresholdRef: "hy" } : it)) } : x)) };
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: bad });
    expect(got).toMatchObject({ ok: false, code: "deck_invalid" });
    expect(isRefusal(got) ? got.fails : []).toEqual([
      { slide: n + 1, rule: "B2-threshold", what: "items[0].thresholdRef {core_risk}는 기준선이 아니에요" },
      { slide: n + 1, rule: "B2-threshold", what: "items[1].thresholdRef {hy}는 기준선이 아니에요" },
    ]);
    expect(w.build.calls).toEqual([]);
    const fine = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    expect(isRefusal(fine)).toBe(false);
    await w.decks.idle();
  });

  test("B2-repeat: signal-board, grid11 and sources once each, gauges once per focus; each repeat names the slide it repeats, and nothing is made", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const spec = dailySpec();
    const at = (k: string, focus?: string) => spec.slides.findIndex((x) => x.kind === k && (!focus || (x as { focus?: string }).focus === focus));
    const tables = spec.slides.map((x, i) => (x.kind === "table" ? i : -1)).filter((i) => i >= 0);
    expect(tables.length).toBeGreaterThanOrEqual(4);
    const copy = (i: number) => ({ ...spec.slides[i]!, headline: "같은 그림을 다시 봐요" });
    const slides = [...spec.slides];
    slides[tables[0]!] = copy(at("signal-board"));
    slides[tables[1]!] = copy(at("grid11"));
    slides[tables[2]!] = copy(at("gauges", "escape"));
    slides[tables[3]!] = { ...copy(at("gauges", "escape")), focus: "severe", note: "" } as never;
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: { ...spec, slides } });
    const repeats = (isRefusal(got) ? got.fails ?? [] : []).filter((f) => f.rule === "B2-repeat");
    expect(repeats).toEqual(
      [
        { slide: tables[0]! + 1, rule: "B2-repeat", what: `signal-board는 한 장만 써요(${at("signal-board") + 1}장과 같은 그림)` },
        { slide: tables[1]! + 1, rule: "B2-repeat", what: `grid11는 한 장만 써요(${at("grid11") + 1}장과 같은 그림)` },
        { slide: tables[2]! + 1, rule: "B2-repeat", what: `gauges(escape)는 한 장만 써요(${at("gauges", "escape") + 1}장과 같은 그림)` },
      ].sort((x, y) => x.slide - y.slide),
    );
    expect(w.build.calls).toEqual([]);
    // the sources at the end, again before the disclaimer
    const tail = [...spec.slides];
    tail[tables[0]!] = copy(at("sources"));
    const got2 = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: { ...spec, slides: tail } });
    expect((isRefusal(got2) ? got2.fails ?? [] : []).filter((f) => f.rule === "B2-repeat")).toEqual([
      { slide: Math.max(tables[0]!, at("sources")) + 1, rule: "B2-repeat", what: `sources는 한 장만 써요(${Math.min(tables[0]!, at("sources")) + 1}장과 같은 그림)` },
    ]);
  });

  test("B2-repeat on a level chart: once per symbol (validateDeck over the fixture's two charts)", () => {
    const { spec, data } = deckFixture("a");
    expect(validateDeck(spec, data).filter((f) => f.rule === "B2-repeat")).toEqual([]);
    const soxl = spec.slides.findIndex((x) => x.kind === "level-chart" && (x as { symbol: string }).symbol === "SOXL");
    const koru = spec.slides.findIndex((x) => x.kind === "level-chart" && (x as { symbol: string }).symbol === "KORU");
    expect([soxl >= 0, koru >= 0]).toEqual([true, true]);
    const slides = [...spec.slides];
    slides[koru] = { ...spec.slides[soxl]!, headline: "SOXL을 한 번 더 봐요" };
    expect(validateDeck({ ...spec, slides }, data).filter((f) => f.rule === "B2-repeat")).toEqual([{ n: koru + 1, kind: "level-chart", rule: "B2-repeat", what: `level-chart(SOXL)는 한 장만 써요(${soxl + 1}장과 같은 그림)` }]);
  });
});

describe("real-2's fixes: the person's name, a stage said twice, the numbers3 label, what a picture already draws (team-lead 1339 A–E; DD 1345 F, team-lead 1345; DD 1352)", () => {
  type Fail = { slide?: number; rule: string; what: string };
  /** a fresh world, a person by the given display name, the day judged; the edited daily deck through startDeck */
  const run = async (edit: (spec: DeckSpec) => void, displayName?: string) => {
    const w = await world();
    const me = await w.h.signup("carol", displayName ? { displayName } : {});
    idb.ensureSettings(w.h.db, me.session.user.id, w.h.clock.t);
    await judge(w);
    const spec = dailySpec();
    edit(spec);
    const got = await w.decks.startDeck({ userId: me.session.user.id, threadId: me.session.mainThreadId, kind: "daily", spec });
    return { w, uid: me.session.user.id, got, fails: (isRefusal(got) ? (got.fails ?? []) : []) as Fail[] };
  };
  const rule = (fails: Fail[], r: string) => fails.filter((f) => f.rule === r).map((f) => `${f.slide ?? 0} ${f.what}`);
  const at = (spec: DeckSpec, i: number) => spec.slides[i] as never as Record<string, any>;

  test("B2-person: the person's display name in what the model wrote — as it is, with 님, spaced as 하늘 님, padded, split — is refused; no fail says the name", async () => {
    const { w, fails } = await run((spec) => {
      spec.summary[1] = "하늘님께 드리는 아침 판이에요.";
      at(spec, 0).lead = "오늘 아침 하늘 님께 드리는 판이에요.";
      at(spec, 3).rows[0].name = " 하늘 ";
      at(spec, 11).rows[0].basis = "하 늘의 규칙";
      at(spec, 23).headline = "판단은 하늘의 몫이에요";
    });
    expect(rule(fails, "B2-person")).toEqual(["0 summary[1]: 사람 이름은 쓰지 않아요", "1 lead: 사람 이름은 쓰지 않아요", "4 rows[0].name: 사람 이름은 쓰지 않아요", "12 rows[0].basis: 사람 이름은 쓰지 않아요", "24 headline: 사람 이름은 쓰지 않아요"]);
    expect(fails.filter((f) => f.rule !== "B2-person")).toEqual([]);
    expect(JSON.stringify(fails)).not.toMatch(/하\s*늘/);
    expect(w.build.calls).toEqual([]);
    // the same deck without the name is made
    const fine = await run(() => {});
    expect(isRefusal(fine.got)).toBe(false);
    await fine.w.decks.idle();
  });

  test("B2-person in sections and numbers3 labels; a padded display name, any letter case; a one-letter name is not looked for, nor a place where the name lies inside the menu's own word (team-lead 1418)", () => {
    const { spec, data } = deckFixture("a");
    const persons = (names: string[], sp = spec) => validateDeck(sp, data, { personNames: names }).filter((f) => f.rule === "B2-person").map((f) => `${f.n ?? 0} ${f.what}`);
    expect(validateDeck(spec, data, { personNames: ["하늘"] })).toEqual([]);
    const named = structuredClone(spec);
    const old = named.sections[1]!;
    named.sections[1] = "하늘 이슈";
    for (const x of named.slides) if (x.section === old) x.section = "하늘 이슈";
    const n3 = named.slides.findIndex((x, i) => x.kind === "numbers3" && i > 2);
    (named.slides[n3] as never as Record<string, any>).items[1].label = "하늘";
    (named.slides[2] as never as Record<string, any>).kicker = "SKY의 판정";
    expect(persons([" 하늘 "], named)).toEqual(["0 sections[1]: 사람 이름은 쓰지 않아요", `${n3 + 1} items[1].label: 사람 이름은 쓰지 않아요`]);
    expect(persons(["Sky"], named)).toEqual(["3 kicker: 사람 이름은 쓰지 않아요"]);
    expect(persons(["솔"], { ...named, slides: named.slides.map((x, i) => (i === 2 ? { ...x, kicker: "솔의 판정" } : x)) })).toEqual([]);
    // the menu's own words: with a figure named 코스피, each 코스피 in the deck is that word, not the person; without one
    // the same deck names them. A name inside a menu word is passed there and found everywhere else (스피 in 코스피)
    expect(spec.slides.some((x) => JSON.stringify(x).includes("코스피에서"))).toBe(true);
    const menuData = { ...data, figures: { ...data.figures, kospi: { ...data.figures.kospi!, name: "코스피" } } };
    const persons2 = (names: string[], sp: DeckSpec) => validateDeck(sp, menuData, { personNames: names }).filter((f) => f.rule === "B2-person").map((f) => `${f.n ?? 0} ${f.what}`);
    expect(persons2(["코스피"], spec)).toEqual([]);
    expect(persons(["코스피"]).length).toBeGreaterThan(0);
    const spi = { ...spec, slides: spec.slides.map((x, i) => (i === 2 ? { ...x, kicker: "스피님의 판정" } : x)) } as DeckSpec;
    expect(persons2(["스피"], spi)).toEqual(["3 kicker: 사람 이름은 쓰지 않아요"]);
    // the same text with the menu word and the name in another place: that place is found
    const both = { ...spec, slides: spec.slides.map((x, i) => (i === 2 ? { ...x, kicker: "코스피와 스피님" } : x)) } as DeckSpec;
    expect(persons2(["스피"], both)).toEqual(["3 kicker: 사람 이름은 쓰지 않아요"]);
  });

  test("B2-word: a stage word right after its own head (탈출 {escape_label}, 회복은 {recovery_label}) says it twice; the same word after other words passes", async () => {
    const { fails } = await run((spec) => {
      spec.summary[0] = "탈출 {escape_label} 판정이에요.";
      at(spec, 0).lead = "회복은 {recovery_label}에 머물러요.";
      at(spec, 15).rows[0].basis = "이탈 {escape_label}";
    });
    expect(rule(fails, "B2-word")).toEqual(['0 summary[0]: {escape_label} 앞의 "탈출": 같은 낱말이 두 번이에요(빼요)', '1 lead: {recovery_label} 앞의 "회복": 같은 낱말이 두 번이에요(빼요)']);
    expect(fails.filter((f) => f.rule !== "B2-word")).toEqual([]);
  });

  test("C: the capex names say 내년, as the 투자 screen's A6 line does", () => {
    expect(FIGURE_NAMES.capex_below20).toBe("내년 설비투자 증가율 기준 미만 빅테크");
    expect((THRESHOLDS as Record<string, { name?: string }>).capex_th!.name).toBe("내년 설비투자 증가율 기준");
    expect(CONDITION_TEXT.A6).toContain("내년 설비투자 증가율");
  });

  test("B2-label: a named figure's label is empty or its name to the letter; a name over 15 characters is no numbers3 figure", async () => {
    expect(N3_NAME_MAX).toBe(15);
    const { fails } = await run((spec) => {
      at(spec, 1).items[0].label = "하이일드";
      at(spec, 13).items[0].ref = "hy_from_low";
    });
    expect(rule(fails, "B2-label")).toEqual(["2 items[0].label은 비우거나 메뉴 이름 그대로 써요", "14 items[0].ref {hy_from_low}는 이름이 15자를 넘어 numbers3에 못 써요(표에 써요)"]);
    expect(fails.filter((f) => f.rule !== "B2-label")).toEqual([]);
    // the world's deck has all three forms (empty, left out, the name itself) and is made
    const spec = dailySpec();
    const labels = spec.slides.flatMap((x) => (x.kind === "numbers3" ? x.items.map((it) => it.label) : []));
    expect(labels).toContain("");
    expect(labels).toContain(undefined);
    expect(labels).toContain("기준금리 상단");
  });

  test("B2-label for a figure without a name (the fixtures'): a label of its own, ≤10; the page draws a name where the label is empty, the label where one is written", () => {
    const { spec, data } = deckFixture("a");
    const n3 = spec.slides.findIndex((x) => x.kind === "numbers3");
    const items = (spec.slides[n3] as Extract<DeckSpec["slides"][number], { kind: "numbers3" }>).items;
    expect(items.map((it) => [it.ref, it.label, data.figures[it.ref]!.name])).toEqual([["hy", "", "하이일드 스프레드"], ["vix", "VIX", undefined], ["ust10y", "미 10년물", undefined]]);
    const withLabel = (label: string | undefined) => ({ ...spec, slides: spec.slides.map((x, i) => (i === n3 ? { ...x, items: items.map((it, k) => (k === 1 ? { ...it, label } : it)) } : x)) }) as DeckSpec;
    expect(validateDeck(withLabel(""), data).map((f) => `${f.rule} ${f.what}`)).toEqual(["schema items[1].label가 비었어요"]);
    expect(validateDeck(withLabel("열한 글자가 넘는 이름표"), data).map((f) => `${f.rule} ${f.what}`)).toEqual(["limit items[1].label는 10자까지예요(지금 13자, 3자 줄여요)"]);
    // a label naming an id shows itself filled (team-lead 1031 4)
    expect(validateDeck(withLabel("VIX {hy} 기준이에요"), data).filter((f) => f.rule === "limit").map((f) => f.what)).toEqual(['items[1].label는 10자까지예요(채우면 "VIX 3.76%p 기준이에요" 16자, 6자 줄여요)']);
    const html = renderSlide(spec, data, spec.slides[n3]!, n3 + 1, spec.slides.length);
    expect(html.match(/<div class="label t-body">[^<]*<\/div>/g)).toEqual(['<div class="label t-body">하이일드 스프레드</div>', '<div class="label t-body">VIX</div>', '<div class="label t-body">미 10년물</div>']);
    // the 15-character name (nearly all Hangul, the widest kind) on the second numbers3: the sample's page check holds it
    const second = spec.slides.findIndex((x, i) => x.kind === "numbers3" && i > n3);
    expect(data.figures.foreign_kospi!.name!.length).toBe(N3_NAME_MAX);
    expect(renderSlide(spec, data, spec.slides[second]!, second + 1, spec.slides.length)).toContain(`<div class="label t-body">${data.figures.foreign_kospi!.name}</div>`);
  });

  test("B2-said and B2-once: a picture's own slide never names what it draws; a numbers3 takes no figure a picture of the deck draws, and a figure once", async () => {
    const { fails } = await run((spec) => {
      at(spec, 2).headline = "{escape_label} 판정이에요";
      at(spec, 4).kicker = "위험 {core_risk}";
      at(spec, 5).note = "{worse_met} 켜졌어요";
      at(spec, 13).items[0].ref = "core_risk";
      at(spec, 13).items[1].ref = "worse_met";
      at(spec, 7).items[0].ref = "hy";
    });
    expect(rule(fails, "B2-said")).toEqual(["3 headline: {escape_label}는 그림이 이미 보여요(빼요)", "5 kicker: {core_risk}는 그림이 이미 보여요(빼요)", "6 note: {worse_met}는 그림이 이미 보여요(빼요)", "14 items[0].ref {core_risk}는 5장 그림이 이미 보여요. 그림에 없는 값으로 바꿔요", "14 items[1].ref {worse_met}는 3장 그림이 이미 보여요. 그림에 없는 값으로 바꿔요"]);
    expect(rule(fails, "B2-once")).toEqual(["8 items[0].ref {hy}는 2장 numbers3에서 이미 썼어요"]);
    expect(fails.filter((f) => f.rule !== "B2-said" && f.rule !== "B2-once")).toEqual([]);
    // no grid11 in the deck: its counts may be a numbers3's (the deck has no picture of them)
    const { fails: none } = await run((spec) => {
      spec.slides[4] = tbl("table", "지표", [["근원 CPI", "{core_cpi_mom}", "{core_cpi_th}"]]);
      at(spec, 13).items[0].ref = "core_risk";
    });
    expect(none).toEqual([]);
  });

  test("B2-trigger: a scenario's trigger names a line only (a threshold, a 200-day line, a stop), never a reading or a stage word", async () => {
    const { fails } = await run((spec) => {
      at(spec, 14).cols[1].triggers = ["스프레드가 {hy}예요", "금리가 {ust10y_th}에 다가가요"];
      at(spec, 14).cols[2].triggers = ["{escape_label}가 풀려요", "{kospi}가 {kospi_ma200} 위"];
    });
    // team-lead 1609: a reading's what names the lines it may be held to; 1717: a line is if-then's — kospi_ma200 (of kospi)
    // passes and is kospi's line; a stage word, as before
    expect(rule(fails, "B2-trigger")).toEqual([
      "15 cols[1].triggers[0] {hy}는 값이라 못 불러요. 이름은 글로 쓰고, 선은 {hy_th}·{hy_severe_th}만 불러요",
      "15 cols[2].triggers[0] {escape_label}: 기준선만 불러요",
      "15 cols[2].triggers[1] {kospi}는 값이라 못 불러요. 이름은 글로 쓰고, 선은 {kospi_ma200}만 불러요",
    ]);
    // a reading with no line at all says the first sentence alone; a threshold with no of (its figure is not in the
    // world: breadth) is still a line
    const { fails: bare, w, uid } = await run((spec) => {
      at(spec, 14).cols[1].triggers = ["{unrate}가 오르면", "시장 폭이 {breadth_th} 아래"];
    });
    const m = (await w.decks.deckData(uid, "daily")) as DeckMenu;
    const breadth = m.figures.find((f) => f.id === "breadth_th");
    expect([breadth?.role, breadth?.of, m.figures.some((f) => f.id === "breadth")]).toEqual(["threshold", undefined, false]);
    expect(rule(bare, "B2-trigger")).toEqual(["15 cols[1].triggers[0] {unrate}는 값이라 못 불러요"]);
    expect(fails.filter((f) => f.rule !== "B2-trigger")).toEqual([]);
  });

  test("B2-then: then ends in 관찰 or 검토 (해요 and a period may follow); 점검 and other verbs are refused", async () => {
    const { fails } = await run((spec) => {
      at(spec, 11).rows[1].then = "레버리지 노출 점검";
      at(spec, 15).rows = [{ if: "금리가 오르면", then: "성장주 비중을 관찰", basis: "금리 기준선" }, { if: "금리가 내리면", then: "성장주 비중을 검토해요.", basis: "금리 기준선" }, { if: "금리가 그대로면", then: "비중을 그대로 둬요", basis: "금리 기준선" }];
    });
    expect(rule(fails, "B2-then")).toEqual(["12 rows[1].then은 관찰이나 검토로 끝나요", "16 rows[2].then은 관찰이나 검토로 끝나요"]);
    expect(fails.filter((f) => f.rule !== "B2-then")).toEqual([]);
  });

  test("B2-source: a table or appendix column whose cell only names a source (its name, the name without its brackets, its key, any case) is refused once", async () => {
    const { fails } = await run((spec) => {
      const col = (i: number, cell: string) => {
        at(spec, i).columns.push({ key: "src", label: "소스" });
        at(spec, i).rows.forEach((r: Record<string, string>) => (r.src = cell));
      };
      col(3, "Yahoo"); // Yahoo(지연 시세) without its brackets
      col(6, "판정 규칙"); // a name
      col(12, "rule"); // a key alone
      col(19, "FRED"); // FRED, and fred's key in another case
      col(20, "FRED 시계열"); // more than a source's name: passes
    });
    expect(rule(fails, "B2-source")).toEqual(["4 src 칸: 출처는 서버가 적어요", "7 src 칸: 출처는 서버가 적어요", "13 src 칸: 출처는 서버가 적어요", "20 src 칸: 출처는 서버가 적어요"]);
    // a ledger source keyed ledger1: only its name without the brackets says 합성 원장
    const { spec, data } = deckFixture("a");
    const withLedger = { ...data, sources: { ...data.sources, ledger1: { ...data.sources.calc!, name: "합성 원장(추정)" } } };
    const t = spec.slides.findIndex((x) => x.kind === "table");
    const table = spec.slides[t] as never as { columns: { key: string; label: string }[]; rows: Record<string, string>[] };
    const cells = (cell: string) => ({ ...spec, slides: spec.slides.map((x, i) => (i === t ? { ...table, columns: [...table.columns, { key: "src", label: "소스" }], rows: table.rows.map((r) => ({ ...r, src: cell })) } : x)) }) as DeckSpec;
    expect(validateDeck(cells("합성 원장"), withLedger).map((f) => `${f.n} ${f.rule} ${f.what}`)).toEqual([`${t + 1} B2-source src 칸: 출처는 서버가 적어요`]);
    expect(validateDeck(cells("합성 원장 값"), withLedger)).toEqual([]);
    expect(fails.filter((f) => f.rule !== "B2-source")).toEqual([]);
  });

  test("DD 1612, team-lead 1613: if-then's if names lines only (a threshold, a 200-day line, a stop); the deck speaks 해요체", async () => {
    const { fails } = await run((spec) => {
      const i = spec.slides.findIndex((x) => x.kind === "if-then");
      at(spec, i).rows = [
        { if: "{ust10y}가 {ust10y_th}를 넘으면", then: "금리 부담을 관찰", basis: "미국 10년물 기준" },
        { if: "코스피가 {kospi_ma200} 위로 오르면", then: "추세 회복을 검토", basis: "{kospi}" },
        { if: "{kospi}가 오르면", then: "추세를 관찰", basis: "코스피" },
        { if: "{escape_label}가 바뀌면", then: "규칙을 검토", basis: "아침 판정" },
        { if: "{core_unknown}가 줄면", then: "판정을 관찰", basis: "확인 불가" },
      ];
      at(spec, 0).headline = "아직 회복은 이르다";
      spec.summary[1] = "신용이 방향을 가른다";
    });
    const r = dailySpec().slides.findIndex((x) => x.kind === "if-then") + 1;
    expect(rule(fails, "B2-trigger")).toEqual([
      `${r} rows[0].if {ust10y}는 값이라 못 불러요. 이름은 글로 쓰고, 선은 {ust10y_th}만 불러요. 값은 basis에 둬요`,
      `${r} rows[2].if {kospi}는 값이라 못 불러요. 이름은 글로 쓰고, 선은 {kospi_ma200}만 불러요. 값은 basis에 둬요`,
      `${r} rows[3].if {escape_label}: 선만 불러요`,
      `${r} rows[4].if {core_unknown}는 값이라 못 불러요. 값은 basis에 둬요`,
    ]);
    expect(rule(fails, "B2-voice")).toEqual(['0 summary[1]: 해요체로 써요("가른다")', '1 headline: 해요체로 써요("이르다")']);
    expect(fails.filter((f) => !["B2-trigger", "B2-voice"].includes(f.rule))).toEqual([]);
    // a noun or a particle ending in 다 is no sentence end; a stop is its symbol's line
    expect([voiceEnd("변동성 과다"), voiceEnd("예상보다"), voiceEnd("매일마다"), voiceEnd("바다"), voiceEnd("낮아요. 높다"), voiceEnd("높다. 낮아요"), voiceEnd("합니다")]).toEqual([null, null, null, null, "높다", "높다", "합니다"]);
    // DD 1810 V12/V14: a closing quote or bracket after the word is no shield, an ellipsis ends a sentence; a quoted word
    // inside a polite sentence is no end
    expect([voiceEnd("아직 이르다”"), voiceEnd("방향을 가른다)"), voiceEnd("높다… 낮아요"), voiceEnd("“이르다”라고 봐요")]).toEqual(["이르다", "가른다", "높다", null]);
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    idb.addWatch(w.h.db, { user_id: a.id, symbol: "SOXL", market: "US", name: "SOXL", added_at: EIGHT });
    idb.insertRule(w.h.db, { id: "r_SOXL", user_id: a.id, symbol: "SOXL", kind: "stop", direction: "below", level: null, price: 5, lo: null, hi: null, action: "notify", once: 0, buffer_pct: null, conditions_json: null, until_day: null, state: "armed", hit_at: null, hit_seq: 0, cleared_at: null, paused_at: null, seen_slot: null, real_confirmed_at: null, rev: 1, created_by: "person", created_at: EIGHT, updated_at: EIGHT } as never);
    const m = (await w.decks.deckData(a.id, "daily")) as DeckMenu;
    const stops = m.figures.filter((f) => f.id.endsWith("_stop")).map((f) => [f.id, f.of]);
    expect(stops).toEqual([["soxl_stop", "soxl_close"]]);
  });

  test("DD 1810, team-lead 1811: a stop is a line in a scenario's trigger and in if-then's if; its close is a reading whose line is the stop", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    idb.addWatch(w.h.db, { user_id: a.id, symbol: "SOXL", market: "US", name: "SOXL", added_at: EIGHT });
    idb.insertRule(w.h.db, { id: "r_SOXL", user_id: a.id, symbol: "SOXL", kind: "stop", direction: "below", level: null, price: 5, lo: null, hi: null, action: "notify", once: 0, buffer_pct: null, conditions_json: null, until_day: null, state: "armed", hit_at: null, hit_seq: 0, cleared_at: null, paused_at: null, seen_slot: null, real_confirmed_at: null, rev: 1, created_by: "person", created_at: EIGHT, updated_at: EIGHT } as never);
    const start = async (trigger: string, cond: string) => {
      const spec = dailySpec();
      const sc = spec.slides.findIndex((x) => x.kind === "scenarios");
      const it = spec.slides.findIndex((x) => x.kind === "if-then");
      at(spec, sc).cols[0].triggers = [trigger];
      at(spec, it).rows[0] = { if: cond, then: "손절 규칙을 검토", basis: "{soxl_close}" };
      const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec });
      return { got, sc: sc + 1, it: it + 1, fails: (isRefusal(got) ? (got.fails ?? []) : []) as Fail[] };
    };
    // real-6 called a stop a value: the stop passes in both and the deck starts
    const ok = await start("SOXL이 {soxl_stop} 아래로 가면", "SOXL이 {soxl_stop} 아래로 가면");
    expect([ok.fails, ok.got.ok]).toEqual([[], true]);
    await w.decks.idle();
    // the close is the reading: its what names the stop as its line
    const bad = await start("SOXL이 {soxl_close}에 머물면", "SOXL이 {soxl_close}에서 밀리면");
    expect(bad.it < bad.sc).toBe(true); // the fails come in slide order
    expect(rule(bad.fails, "B2-trigger")).toEqual([
      `${bad.it} rows[0].if {soxl_close}는 값이라 못 불러요. 이름은 글로 쓰고, 선은 {soxl_stop}만 불러요. 값은 basis에 둬요`,
      `${bad.sc} cols[0].triggers[0] {soxl_close}는 값이라 못 불러요. 이름은 글로 쓰고, 선은 {soxl_stop}만 불러요`,
    ]);
    expect(bad.fails.filter((f) => f.rule !== "B2-trigger")).toEqual([]);
  });

  test("team-lead 1609: the menu's condition ids are named for what they are — not met yet, what the next stage counts", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const m = (await w.decks.deckData(a.id, "daily")) as DeckMenu & Record<string, unknown>;
    expect("conditions" in m).toBe(false);
    expect(Object.keys(m.notMetForNextStage)).toEqual(["escape", "recovery"]);
    expect([m.notMetForNextStage.escape.every((id) => /^A\d$/.test(id)), m.notMetForNextStage.recovery.every((id) => /^R\d$/.test(id))]).toEqual([true, true]);
    expect(m.notMetForNextStage.escape.length + m.notMetForNextStage.recovery.length).toBeGreaterThan(0);
  });

  test("team-lead 1443 (b), 1456: each line names the figure it measures (the menu gives it when that figure is there); a risk is held to its own figure's line or refused", async () => {
    expect(Object.fromEntries(Object.entries(THRESHOLDS).map(([id, t]) => [id, t.of]))).toEqual({
      vix_th: "vix", vix_severe_th: "vix", hy_th: "hy", hy_severe_th: "hy", hy_widen_th: "hy_from_low", ust10y_th: "ust10y",
      core_cpi_th: "core_cpi_mom", sahm_th: "sahm", sahm_severe_th: "sahm", claims_th: "claims4w", nfci_th: "nfci",
      breadth_th: "breadth", spx_dev_th: "spx_dev200", usdkrw_th: "usdkrw_1m", capex_th: "capex_below20",
    });
    for (const [id, t] of Object.entries(THRESHOLDS)) expect([id, t.of! in FIGURE_NAMES]).toEqual([id, true]);
    const { w, uid, got } = await run((spec) => {
      const r = spec.slides.findIndex((x) => x.kind === "risks");
      const items = at(spec, r).items as { text: string; ref: string; thresholdRef: string }[];
      // real-3's two: a KOSPI risk on the S&P500 line, a count with no line at all
      items[0] = { ...items[0]!, ref: "kospi", thresholdRef: "spx_dev_th" };
      items[1] = { ...items[1]!, ref: "core_unknown", thresholdRef: "spx_dev_th" };
      items[2] = { ...items[2]!, ref: "hy", thresholdRef: "hy_widen_th" };
    });
    const fails = (isRefusal(got) ? (got.fails ?? []) : []) as Fail[];
    const r = dailySpec().slides.findIndex((x) => x.kind === "risks") + 1;
    expect(rule(fails, "B2-threshold")).toEqual([`${r} items[0].thresholdRef {spx_dev_th}는 {kospi}의 기준이 아니에요`, `${r} items[1].ref {core_unknown}에는 기준선이 없어요`, `${r} items[2].thresholdRef {hy_widen_th}는 {hy}의 기준이 아니에요`]);
    expect(fails.filter((f) => f.rule !== "B2-threshold")).toEqual([]);
    // each on its own line is made: KOSPI on its 200-day line, the widening on its threshold
    const ok = await run((spec) => {
      const i = spec.slides.findIndex((x) => x.kind === "risks");
      const items = at(spec, i).items as { text: string; ref: string; thresholdRef: string }[];
      items[0] = { ...items[0]!, ref: "kospi", thresholdRef: "kospi_ma200" };
      items[1] = { ...items[1]!, ref: "spx", thresholdRef: "spx_ma200" };
      items[2] = { ...items[2]!, ref: "hy_from_low", thresholdRef: "hy_widen_th" };
    });
    expect(ok.fails).toEqual([]);
    // a ref the menu does not have is the missing-ref fail alone
    const lost = await run((spec) => {
      const i = spec.slides.findIndex((x) => x.kind === "risks");
      const items = at(spec, i).items as { text: string; ref: string; thresholdRef: string }[];
      items[0] = { ...items[0]!, ref: "nope", thresholdRef: "vix_th" };
    });
    expect((lost.fails as Fail[]).filter((f) => f.rule === "B2-threshold")).toEqual([]);
    expect((lost.fails as Fail[]).length).toBeGreaterThan(0);
    // the menu says which figure each line is of, when that figure is in it
    const m = (await w.decks.deckData(uid, "daily")) as DeckMenu;
    const has = new Set(m.figures.map((f) => f.id));
    const ths = m.figures.filter((f) => f.role === "threshold");
    expect(ths.length).toBe(Object.keys(THRESHOLDS).length);
    for (const f of ths) expect([f.id, f.of]).toEqual([f.id, has.has(THRESHOLDS[f.id]!.of!) ? THRESHOLDS[f.id]!.of : undefined]);
    // this world has no breadth and no capex count: those two lines pair with nothing
    expect([has.has("breadth"), has.has("capex_below20")]).toEqual([false, false]);
    expect(ths.filter((f) => !f.of).map((f) => f.id)).toEqual(["breadth_th", "capex_th"]);
    // 3c-4a (agent-runtime 0831 4): the 50-day line is the index's line too
    expect(m.figures.filter((f) => f.of && f.role !== "threshold").map((f) => [f.id, f.of])).toEqual([["spx_ma200", "spx"], ["spx_ma50", "spx"], ["kospi_ma200", "kospi"], ["fed_upper", "ust2y"]]);
  });

  test("DD 1455, team-lead 1456: a gauges slide names only rows it draws (a range spread out); B2-word catches 탈출 단계는 {escape_label}", async () => {
    expect(rowTokens("악화 신호 D1~D5와 A2, R1–R3, MA20, D-1, A17")).toEqual([
      { text: "D1~D5", ids: ["D1", "D2", "D3", "D4", "D5"] },
      { text: "A2", ids: ["A2"] },
      { text: "R1–R3", ids: ["R1", "R2", "R3"] },
      { text: "A17", ids: ["A17"] },
    ]);
    const { fails } = await run((spec) => {
      const e = spec.slides.findIndex((x) => x.kind === "gauges" && (x as { focus?: string }).focus === "escape");
      const r = spec.slides.findIndex((x) => x.kind === "gauges" && (x as { focus?: string }).focus === "recovery");
      at(spec, e).kicker = "A1–A8";
      at(spec, e).headline = "악화 신호 D1~D5";
      at(spec, e).note = "R2와 A9를 봐요";
      at(spec, r).headline = "회복 신호 R1~R6";
      at(spec, r).kicker = "회복 조건과 D3";
      at(spec, 0).lead = "탈출 단계는 {escape_label}이에요.";
    });
    const e = dailySpec().slides.findIndex((x) => x.kind === "gauges" && (x as { focus?: string }).focus === "escape") + 1;
    const rv = dailySpec().slides.findIndex((x) => x.kind === "gauges" && (x as { focus?: string }).focus === "recovery") + 1;
    // a headline names no condition id, a drawn one either: B2-note's alone (DD 1944, team-lead 1735 1-4); B2-rows keeps the kicker and the note
    expect(rule(fails, "B2-rows")).toEqual([`${e} note: 이 장에 없는 줄 R2(이 장은 A1–A8)`, `${e} note: 이 장에 없는 줄 A9(이 장은 A1–A8)`, `${rv} kicker: 이 장에 없는 줄 D3(이 장은 R1–R6)`]);
    expect(rule(fails, "B2-note").filter((x) => x.includes("headline"))).toEqual([`${e} headline에는 조건 id를 쓰지 않아요(D1~D5). 빼요`, `${rv} headline에는 조건 id를 쓰지 않아요(R1~R6). 빼요`]);
    expect(rule(fails, "B2-word")).toEqual(['1 lead: {escape_label} 앞의 "탈출": 같은 낱말이 두 번이에요(빼요)']);
    expect(fails.filter((f) => !["B2-rows", "B2-word", "B2-note"].includes(f.rule))).toEqual([]);
  });

  test("team-lead 1443 (a): a particle after a filled {ref} agrees with the word; the card summary gets it, the stored spec keeps the model's", async () => {
    const line = "판정은 {escape_label}과 {recovery_label}이에요";
    const { w, uid, got } = await run((spec) => {
      spec.summary[0] = line;
    });
    if (isRefusal(got)) throw new Error(JSON.stringify(got.fails));
    await w.decks.idle();
    const row = deckRow(w, got.deckId)!;
    const words = (JSON.parse(row.data_json as string) as DeckData).words!;
    const fin = (s: string) => (s.at(-1)!.charCodeAt(0) - 0xac00) % 28 !== 0;
    const want = `판정은 ${words.escape_label}${fin(words.escape_label!) ? "과" : "와"} ${words.recovery_label}${fin(words.recovery_label!) ? "이에요" : "예요"}`;
    // this world's words end without a final consonant: both particles change
    expect(want).not.toContain("과 ");
    expect(want.endsWith("예요")).toBe(true);
    expect(JSON.parse(row.summary_json as string)[0]).toBe(want);
    expect((w.decks.deckCard(uid, got.deckId)! as InvestDeckCard & { summary: string[] }).summary[0]).toBe(`${want}.`);
    expect((JSON.parse(row.spec_json as string) as DeckSpec).summary[0]).toBe(line);
  });

  test("DD 1352: a card's summary line ends as a sentence; the server adds the period a line left out, and only that", async () => {
    expect(["예요", "예요.", "일까요?", "좋아요!", "예요  ", "", "  "].map(stopped)).toEqual(["예요.", "예요.", "일까요?", "좋아요!", "예요.", "", "  "]);
    const { w, uid, got } = await run((spec) => {
      spec.summary = ["판정은 {escape_label}이에요", "하이일드 스프레드는 {hy}일까요?", "미국 10년물 금리는 {ust10y}예요."];
    });
    if (isRefusal(got)) throw new Error(JSON.stringify(got.fails));
    await w.decks.idle();
    const card = w.decks.deckCard(uid, got.deckId)! as InvestDeckCard & { summary: string[] };
    expect(card.state).toBe("ready");
    expect(card.summary.map((l) => l.slice(-2))).toEqual(["요.", "요?", "요."]);
    expect(card.summary.every((l) => !l.endsWith(".."))).toBe(true);
    // a stored line is kept as the model wrote it; the card adds the period
    expect(JSON.parse(deckRow(w, got.deckId)!.summary_json as string)[0]).not.toMatch(/\.$/);
    expect(cardOf({ ...deckRow(w, got.deckId)!, summary_json: JSON.stringify(["끝"]) } as never).summary).toEqual(["끝."]);
  });
});

/**
 * deck-3c-1 (team-lead 1852 I, 1857; DD 1856): a condition's words against where its reading is now. The figures are
 * THRESHOLDS' own (their signal sides and boundaries), a stop's side is data.ts's below, with each run's values
 */
const relFigures = (vals: Record<string, number>): Record<string, DeckFigure> => {
  const out: Record<string, DeckFigure> = {};
  const base = { asOf: "2026-11-30", source: "rule" };
  for (const [id, value] of Object.entries(vals)) {
    const th = THRESHOLDS[id];
    if (th) out[id] = { ...th, value, ...base };
    else if (id.endsWith("_stop")) out[id] = { value, format: "usd", of: id.replace(/_stop$/, "_close"), signalSide: "below", ...base };
    else if (id.endsWith("_ma200")) out[id] = { value, format: "index", of: id.replace(/_ma200$/, ""), ...base };
    else out[id] = { value, format: "index", ...(id === "claims4w" ? { unit: "건" } : id === "capex_below20" ? { unit: "곳" } : {}), ...base };
  }
  return out;
};
/** real-5's and real-6's 63 places the scan found right (19 texts, the drafts repeat them): [where, text, line, its value, reading, its value] */
const RIGHT_63: readonly [string, string, string, number, string, number][] = [
  ["if", "실업수당이 {claims_th}에 가까워지면", "claims_th", 250000, "claims4w", 220000],
  ["if", "코스피가 {kospi_ma200} 아래에 머물면", "kospi_ma200", 2550.37745, "kospi", 2500],
  ["if", "SOXL이 {soxl_stop}에 닿으면", "soxl_stop", 22, "soxl_close", 28],
  ["if", "S&P500이 {spx_ma200} 아래로 내려가면", "spx_ma200", 5607.5, "spx", 5906],
  ["if", "지수가 {spx_ma200} 아래로 내려가면", "spx_ma200", 5607.5, "spx", 5906],
  ["if", "TQQQ가 {tqqq_stop}에 닿으면", "tqqq_stop", 60, "tqqq_close", 80],
  ["if", "원/달러 1개월 변화가 {usdkrw_th}에 닿으면", "usdkrw_th", 5, "usdkrw_1m", 0],
  ["if", "10년물이 {ust10y_th}에 다가가면", "ust10y_th", 5, "ust10y", 4.5],
  ["if", "미국 10년물 금리가 {ust10y_th}에 닿으면", "ust10y_th", 5, "ust10y", 4.5],
  ["if", "VIX가 {vix_th}를 넘으면", "vix_th", 25, "vix", 20],
  ["if", "변동성이 {vix_th} 위로 올라가면", "vix_th", 25, "vix", 20],
  ["risk", "실업수당 4주 평균이 기준선에 닿으면 주의예요", "claims_th", 250000, "claims4w", 220000],
  ["risk", "코스피는 200일선 아래에 머물러요", "kospi_ma200", 2550.37745, "kospi", 2500],
  ["risk", "금융 여건 지수가 기준선을 넘으면 심각 신호예요", "nfci_th", 0, "nfci", -0.5],
  ["risk", "삼의 법칙이 기준선을 넘으면 고용 우려가 커져요", "sahm_th", 0.3, "sahm", 0.1],
  ["risk", "S&P500이 200일선 아래로 밀리면 심각 신호예요", "spx_dev_th", -5, "spx_dev200", 5.32322782],
  ["risk", "원/달러가 급하게 오르면 악화 신호가 켜져요", "usdkrw_th", 5, "usdkrw_1m", 0],
  ["risk", "변동성 지수가 오르면 악화 신호가 켜져요", "vix_th", 25, "vix", 20],
  ["scen", "S&P500 200일선 대비 {spx_dev_th} 위 유지", "spx_dev_th", -5, "spx_dev200", 5.32322782],
];

describe("deck-3c-1: signalSide and the relation words (team-lead 1852 I, 1857; DD 1856)", () => {
  test("each threshold's signal side and boundary are its rule's (A1–A8, D1–D5, core 7; > and < strict)", () => {
    expect(Object.fromEntries(Object.entries(THRESHOLDS).map(([id, f]) => [id, `${f.signalSide}${f.strict ? " strict" : ""}`]))).toEqual({
      vix_th: "above", vix_severe_th: "above", hy_th: "above", hy_severe_th: "above", hy_widen_th: "above", ust10y_th: "above strict",
      core_cpi_th: "above", sahm_th: "above", sahm_severe_th: "above", claims_th: "above", nfci_th: "above", breadth_th: "below strict",
      spx_dev_th: "below", usdkrw_th: "above", capex_th: "below strict",
    });
  });

  test("real-6's five go back, each in DD 1856's form, with the lines not passed yet when there are some", () => {
    const F = relFigures({ hy: 3.6, hy_th: 3.5, hy_severe_th: 4, core_cpi_mom: 0.3, core_cpi_th: 0.3 });
    expect(relationFaults("items[0].text", "하이일드 스프레드가 기준선에 가까워지고 있어요", "hy", "hy_th", F, true)).toEqual(['items[0].text: {hy}는 이미 {hy_th}를 지나서 "가까워지"는 맞지 않아요. 아직 지나지 않은 선({hy_severe_th})을 부르거나, 되돌아오는 쪽으로 써요']);
    expect(relationFaults("items[2].text", "근원 CPI가 다시 오르면 악화 신호가 켜져요", "core_cpi_mom", "core_cpi_th", F, true)).toEqual(['items[2].text: {core_cpi_th} 신호는 이미 켜져 있어서 "켜져"는 맞지 않아요. 꺼지는 쪽으로 써요']);
    expect(relationFaults("cols[0].triggers[0]", "하이일드 스프레드가 {hy_th} 미만 유지", "hy", "hy_th", F, false)).toEqual(['cols[0].triggers[0]: {hy}는 지금 {hy_th} 아래가 아니라서 "미만 유지"는 맞지 않아요. 내려오는 쪽으로 써요']);
    expect(relationFaults("rows[1].if", "하이일드 스프레드가 {hy_th}를 넘으면", "hy", "hy_th", F, false)).toEqual(['rows[1].if: {hy}는 이미 {hy_th} 위라서 "넘으면"은 맞지 않아요. 아직 넘지 않은 선({hy_severe_th})을 부르거나, 내려오는 쪽으로 써요']);
    expect(relationFaults("rows[2].if", "근원 CPI가 {core_cpi_th}에 닿으면", "core_cpi_mom", "core_cpi_th", F, false)).toEqual(['rows[2].if: {core_cpi_mom}는 이미 {core_cpi_th}를 지나서 "닿으면"은 맞지 않아요. 되돌아오는 쪽으로 써요']);
    // 켜지 is a risk's alone; past the severe line too, no line is left to name
    expect(relationFaults("rows[0].if", "근원 CPI 신호가 켜지면", "core_cpi_mom", "core_cpi_th", F, false)).toEqual([]);
    const past = relFigures({ hy: 4.2, hy_th: 3.5, hy_severe_th: 4 });
    expect(relationFaults("rows[0].if", "하이일드 스프레드가 {hy_th}를 넘으면", "hy", "hy_th", past, false)).toEqual(['rows[0].if: {hy}는 이미 {hy_th} 위라서 "넘으면"은 맞지 않아요. 내려오는 쪽으로 써요']);
  });

  test("the two classes real-6 never broke, wrong and right: down past a line, holding above one it is below", () => {
    const below = relFigures({ spx: 5500, spx_ma200: 5607.5, spx_dev200: -6, spx_dev_th: -5 });
    expect(relationFaults("rows[0].if", "S&P500이 {spx_ma200} 아래로 내려가면", "spx", "spx_ma200", below, false)).toEqual(['rows[0].if: {spx}는 이미 {spx_ma200} 아래라서 "아래로 내려가면"은 맞지 않아요. 올라오는 쪽으로 써요']);
    expect(relationFaults("cols[0].triggers[0]", "S&P500 200일선 대비 {spx_dev_th} 위 유지", "spx_dev200", "spx_dev_th", below, false)).toEqual(['cols[0].triggers[0]: {spx_dev200}는 지금 {spx_dev_th} 아래라서 "위 유지"는 맞지 않아요. 올라오는 쪽으로 써요']);
    // a stop the close is under: the other lines of the close are named when not passed
    const stop = relFigures({ soxl_close: 25, soxl_stop: 27 });
    expect(relationFaults("rows[0].if", "SOXL이 {soxl_stop}을 밑돌면", "soxl_close", "soxl_stop", stop, false)).toEqual(['rows[0].if: {soxl_close}는 이미 {soxl_stop} 아래라서 "밑돌면"은 맞지 않아요. 올라오는 쪽으로 써요']);
  });

  test("real-5's and real-6's 63 right places stay right; at the line the rule decides (> is not yet on, ≥ is); no unit, no judgment", () => {
    for (const [where, text, line, lv, reading, rv] of RIGHT_63) expect([text, relationFaults("f", text, reading, line, relFigures({ [line]: lv, [reading]: rv }), where === "risk")]).toEqual([text, []]);
    // 10-year at 5%: A5 is > 5%, so 닿으면 and 넘으면 still fit; CPI at 0.3: A4 is ≥ 0.3, so 닿으면 does not (above)
    const at = relFigures({ ust10y: 5, ust10y_th: 5 });
    expect(relationFaults("f", "미국 10년물 금리가 {ust10y_th}에 닿으면", "ust10y", "ust10y_th", at, false)).toEqual([]);
    expect(relationFaults("f", "미국 10년물 금리가 {ust10y_th}를 넘으면", "ust10y", "ust10y_th", at, false)).toEqual([]);
    // a 200-day line has no side: at it, nothing is said
    expect(relationFaults("f", "S&P500이 {spx_ma200}를 넘으면", "spx", "spx_ma200", relFigures({ spx: 5600, spx_ma200: 5600 }), false)).toEqual([]);
    // a line not passed yet is one with the same signal side: a 200-day line (no signal) is never named (synthetic line)
    const mixed = { ...relFigures({ spx: 5500, spx_ma200: 5607.5 }), spx_x_th: { value: 5550, format: "index", of: "spx", signalSide: "below", asOf: "2026-11-30", source: "rule" } as DeckFigure };
    expect(relationFaults("f", "S&P500이 {spx_x_th}에 다가가면", "spx", "spx_x_th", mixed, false)).toEqual(['f: {spx}는 이미 {spx_x_th}를 지나서 "다가가"는 맞지 않아요. 되돌아오는 쪽으로 써요']);
    // capex_th is a rate, its reading a count of companies: never held to each other
    expect(relationFaults("f", "설비투자가 {capex_th}를 밑돌면", "capex_below20", "capex_th", relFigures({ capex_below20: 2, capex_th: 20 }), false)).toEqual([]);
  });

  test("in a deck: a risk against its thresholdRef, a trigger and an if with one line id; each fail at its slide", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const snap = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!snap.ok) throw new Error("no snapshot");
    const data = snap.snap.data;
    data.figures.hy!.value = 3.6;
    data.figures.core_cpi_mom!.value = 0.3;
    const spec = dailySpec();
    const risks = spec.slides[8] as RisksSlide;
    risks.items[0] = { text: "하이일드 스프레드가 기준선에 가까워지고 있어요", ref: "hy", thresholdRef: "hy_th" };
    risks.items[1] = { text: "근원 CPI가 다시 오르면 악화 신호가 켜져요", ref: "core_cpi_mom", thresholdRef: "core_cpi_th" };
    const ifs = spec.slides[11] as IfThenSlide;
    ifs.rows[0]!.if = "하이일드 스프레드가 {hy_th}를 넘으면";
    ifs.rows[1]!.if = "근원 CPI가 {core_cpi_th}에 닿으면";
    (spec.slides[14] as ScenariosSlide).cols[0]!.triggers[0] = "하이일드 스프레드가 {hy_th} 미만 유지";
    // two line ids in one if: not judged
    (spec.slides[15] as IfThenSlide).rows[0]!.if = "{hy_th}와 {hy_severe_th} 사이를 넘으면";
    expect(validateDeck(spec, data).filter((f) => f.rule === "B2-relation").map((f) => `${f.n} ${f.what}`)).toEqual([
      '9 items[0].text: {hy}는 이미 {hy_th}를 지나서 "가까워지"는 맞지 않아요. 아직 지나지 않은 선({hy_severe_th})을 부르거나, 되돌아오는 쪽으로 써요',
      '9 items[1].text: {core_cpi_th} 신호는 이미 켜져 있어서 "켜져"는 맞지 않아요. 꺼지는 쪽으로 써요',
      '12 rows[0].if: {hy}는 이미 {hy_th} 위라서 "넘으면"은 맞지 않아요. 아직 넘지 않은 선({hy_severe_th})을 부르거나, 내려오는 쪽으로 써요',
      '12 rows[1].if: {core_cpi_mom}는 이미 {core_cpi_th}를 지나서 "닿으면"은 맞지 않아요. 되돌아오는 쪽으로 써요',
      '15 cols[0].triggers[0]: {hy}는 지금 {hy_th} 아래가 아니라서 "미만 유지"는 맞지 않아요. 내려오는 쪽으로 써요',
    ]);
  });

  test("team-lead 1852 (c): a picture's text cut to fit is no fail: the deck is made and the job logs the counts by kind, never the text; nothing when all are 0", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const first = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(first)) throw new Error(first.code);
    await w.decks.idle();
    expect(w.logs.filter((l) => l.event === "deck viz issues")).toEqual([]);
    const cut = '<div class="viz" data-viz="grid11" data-issues="2"><text>최저보다 0.5…</text></div><div class="lc viz" data-viz="level-chart" data-plot="1,2" data-issues="1"></div><div class="viz" data-viz="timeline" data-issues="0"></div>';
    w.build.next = async () => ({ ok: true, pdf: PDF, html: `<!doctype html>${cut}`, pngs: [PNG, PNG], check: { accepted: true } as never });
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    await w.decks.idle();
    expect(w.decks.deckCard(a.id, got.deckId)!.state).toBe("ready");
    expect(w.logs.filter((l) => l.event === "deck viz issues")).toEqual([{ level: "warn", event: "deck viz issues", fields: { deckId: got.deckId, grid11: 2, timeline: 0, chart: 1 } }]);
  });
});

/**
 * deck-3c-2a (DD 2010-b, team-lead 2011): real-7 wrote no -면 (its ifs end 는 경우, its triggers 넘음, 머묾), so every
 * condition form counts; a past form says what is so and never counts; a side word counts only at a word's head, with one
 * particle at most. The quoted word of each what, or nothing
 */
const quoted = (text: string, reading: string, line: string, F: Record<string, DeckFigure>, risk = false) =>
  relationFaults("f", text, reading, line, F, risk).map((w) => /"([^"]+)"/.exec(w)?.[1] ?? w);

describe("deck-3c-2a: the relation words in every condition form, never a past one; a side word only at a word's head (DD 2010-b, team-lead 2011)", () => {
  test("DD 2010-b's eight, word for word: the three it finds, the past form and the four look-alikes it leaves", () => {
    const F = relFigures({ hy: 3.6, hy_th: 3.5, hy_severe_th: 4, core_cpi_mom: 0.3, core_cpi_th: 0.3 });
    expect(relationFaults("rows[0].if", "하이일드 스프레드가 {hy_th}를 넘는 경우", "hy", "hy_th", F, false)).toEqual(['rows[0].if: {hy}는 이미 {hy_th} 위라서 "넘는"은 맞지 않아요. 아직 넘지 않은 선({hy_severe_th})을 부르거나, 내려오는 쪽으로 써요']);
    expect(relationFaults("cols[0].triggers[0]", "{hy_th} 넘는 신용 스프레드", "hy", "hy_th", F, false)).toEqual(['cols[0].triggers[0]: {hy}는 이미 {hy_th} 위라서 "넘는"은 맞지 않아요. 아직 넘지 않은 선({hy_severe_th})을 부르거나, 내려오는 쪽으로 써요']);
    expect(relationFaults("cols[1].triggers[0]", "근원 CPI 전월 대비가 {core_cpi_th} 도달", "core_cpi_mom", "core_cpi_th", F, false)).toEqual(['cols[1].triggers[0]: {core_cpi_mom}는 이미 {core_cpi_th}를 지나서 "도달"은 맞지 않아요. 되돌아오는 쪽으로 써요']);
    // real-5's risk says what is so already
    expect(relationFaults("items[0].text", "신용 스프레드가 기준선 위로 올라섰어요", "hy", "hy_th", F, true)).toEqual([]);
    // DD's probe texts, each reading under its line: 위험, 범위, 우위, 순위 hold no side
    const under = relFigures({ vix: 15, vix_th: 25, usdkrw_1m: 1, usdkrw_th: 5 });
    for (const [text, r, l] of [["변동성 위험이 유지되면", "vix", "vix_th"], ["아래 범위에 머물면", "vix", "vix_th"], ["달러 우위 유지 시", "usdkrw_1m", "usdkrw_th"], ["아래 순위가 유지되면", "vix", "vix_th"]] as const)
      expect([text, relationFaults("items[0].text", text, r, l, under, true)]).toEqual([text, []]);
    // 위쪽 is a side word still (real-4: {spx_dev200}가 위쪽 유지)
    const below = relFigures({ spx_dev200: -6, spx_dev_th: -5 });
    expect(relationFaults("cols[0].triggers[1]", "{spx_dev200}가 위쪽 유지", "spx_dev200", "spx_dev_th", below, false)).toEqual(['cols[0].triggers[1]: {spx_dev200}는 지금 {spx_dev_th} 아래라서 "위쪽 유지"는 맞지 않아요. 올라오는 쪽으로 써요']);
  });

  test("each class in its condition forms (-면, -는, -는 경우, -음, -을, a 하다 noun bare or with 시), never in a past form nor a 하다 noun's present one (a hold's is read)", () => {
    const hy = relFigures({ hy: 3.6, hy_th: 3.5 });
    const spx = relFigures({ spx: 5500, spx_ma200: 5607.5 });
    const cpi = relFigures({ core_cpi_mom: 0.3, core_cpi_th: 0.3 });
    const kospi = relFigures({ kospi: 2600, kospi_ma200: 2550 });
    const cases: [string, string, string, Record<string, DeckFigure>, string[], boolean?][] = [
      // up, hy over its line
      ["{hy_th}를 넘는 경우", "hy", "hy_th", hy, ["넘는"]],
      ["{hy_th}를 넘음", "hy", "hy_th", hy, ["넘음"]],
      ["{hy_th}를 넘을 때", "hy", "hy_th", hy, ["넘을"]],
      ["{hy_th} 넘어섬", "hy", "hy_th", hy, ["넘어섬"]],
      ["{hy_th}를 넘어서는 경우", "hy", "hy_th", hy, ["넘어서는"]],
      ["{hy_th}를 웃도는 경우", "hy", "hy_th", hy, ["웃도는"]],
      ["{hy_th} 돌파", "hy", "hy_th", hy, ["돌파"]],
      ["{hy_th} 상회 시", "hy", "hy_th", hy, ["상회 시"]],
      ["{hy_th} 위로 올라서는 경우", "hy", "hy_th", hy, ["위로 올라서는"]],
      ["{kospi_ma200}을 회복하는 경우", "kospi", "kospi_ma200", kospi, ["회복하는"]],
      // DD 2110 H7: 회복 중, 회복해요 say what is so (kospi above its line: both true), never read
      ["{kospi_ma200}을 회복 중이에요", "kospi", "kospi_ma200", kospi, []],
      ["{kospi_ma200}을 회복해요", "kospi", "kospi_ma200", kospi, []],
      ["{hy_th}를 넘었어요", "hy", "hy_th", hy, []],
      ["{hy_th}를 넘어선 뒤", "hy", "hy_th", hy, []],
      ["{hy_th} 돌파했어요", "hy", "hy_th", hy, []],
      ["{hy_th}를 상회한 상태", "hy", "hy_th", hy, []],
      ["{hy_th} 위로 올라섰어요", "hy", "hy_th", hy, []],
      // a 하다 noun's present form says what is so (DD 2044-b): each true where its reading is
      ["{hy_th}를 상회해요", "hy", "hy_th", hy, []],
      ["{hy_th} 상회 중이에요", "hy", "hy_th", hy, []],
      // 하향 돌파 is a fall: never read as a rise (team-lead 2044)
      ["{hy_th}를 하향 돌파하면", "hy", "hy_th", hy, []],
      // 회복 is the line's only right after it
      ["지수가 회복하는 경우 {kospi_ma200}", "kospi", "kospi_ma200", kospi, []],
      // down, spx under its 200-day line
      ["{spx_ma200} 아래로 내려가는 경우", "spx", "spx_ma200", spx, ["아래로 내려가는"]],
      ["{spx_ma200} 아래로 내려감", "spx", "spx_ma200", spx, ["아래로 내려감"]],
      ["{spx_ma200} 밑으로 떨어지면", "spx", "spx_ma200", spx, ["밑으로 떨어지면"]],
      ["{spx_ma200}를 밑도는 경우", "spx", "spx_ma200", spx, ["밑도는"]],
      ["{spx_ma200} 이탈", "spx", "spx_ma200", spx, ["이탈"]],
      ["{spx_ma200} 이탈 시", "spx", "spx_ma200", spx, ["이탈 시"]],
      ["{spx_ma200} 아래로 내려갔어요", "spx", "spx_ma200", spx, []],
      ["{spx_ma200} 이탈했어요", "spx", "spx_ma200", spx, []],
      ["{spx_ma200}를 하회한 뒤", "spx", "spx_ma200", spx, []],
      ["{spx_ma200}를 하회해요", "spx", "spx_ma200", spx, []],
      ["{spx_ma200} 이탈 중이에요", "spx", "spx_ma200", spx, []],
      ["{spx_ma200}를 하향 돌파하면", "spx", "spx_ma200", spx, ["하향 돌파하면"]],
      // a fall with no side word is no fall past the line (DD F6)
      ["{spx_ma200} 근처로 내려가는 경우", "spx", "spx_ma200", spx, []],
      // hold above, spx under its line
      ["{spx_ma200} 위를 유지함", "spx", "spx_ma200", spx, ["위를 유지함"]],
      ["{spx_ma200} 위에 머묾", "spx", "spx_ma200", spx, ["위에 머묾"]],
      ["{spx_ma200} 위에 머무는 경우", "spx", "spx_ma200", spx, ["위에 머무는"]],
      ["{spx_ma200} 이상 유지 시", "spx", "spx_ma200", spx, ["이상 유지 시"]],
      ["{spx_ma200} 위에서 유지되는 경우", "spx", "spx_ma200", spx, ["위에서 유지되는"]],
      ["{spx_ma200} 위를 유지했어요", "spx", "spx_ma200", spx, []],
      ["{spx_ma200} 위에 머물렀어요", "spx", "spx_ma200", spx, []],
      // a hold's present form can be wrong now, and is read (DD 2044-b 1)
      ["{spx_ma200} 위를 유지해요", "spx", "spx_ma200", spx, ["위를 유지해요"]],
      ["{spx_ma200} 위를 유지 중이에요", "spx", "spx_ma200", spx, ["위를 유지 중"]],
      // one particle at most, a word's head only
      ["{spx_ma200} 위에서는 유지", "spx", "spx_ma200", spx, []],
      ["{spx_ma200} 대비 우위 유지", "spx", "spx_ma200", spx, []],
      // hold below, hy over its line
      ["{hy_th} 아래에 머묾", "hy", "hy_th", hy, ["아래에 머묾"]],
      ["{hy_th} 미만을 유지하는 경우", "hy", "hy_th", hy, ["미만을 유지하는"]],
      ["{hy_th} 아래쪽 유지", "hy", "hy_th", hy, ["아래쪽 유지"]],
      ["{hy_th} 아래에 머물렀어요", "hy", "hy_th", hy, []],
      // near, CPI at its ≥ line
      ["{core_cpi_th} 도달", "core_cpi_mom", "core_cpi_th", cpi, ["도달"]],
      ["{core_cpi_th} 도달 시", "core_cpi_mom", "core_cpi_th", cpi, ["도달 시"]],
      ["{core_cpi_th}에 닿음", "core_cpi_mom", "core_cpi_th", cpi, ["닿음"]],
      ["{core_cpi_th}에 닿는 경우", "core_cpi_mom", "core_cpi_th", cpi, ["닿는"]],
      ["{core_cpi_th}에 근접하는 경우", "core_cpi_mom", "core_cpi_th", cpi, ["근접하는"]],
      ["{core_cpi_th}에 도달했어요", "core_cpi_mom", "core_cpi_th", cpi, []],
      ["{core_cpi_th}에 도달한 뒤", "core_cpi_mom", "core_cpi_th", cpi, []],
      ["{core_cpi_th}에 근접한 상태", "core_cpi_mom", "core_cpi_th", cpi, []],
      ["{core_cpi_th}에 도달해요", "core_cpi_mom", "core_cpi_th", cpi, []],
      ["{core_cpi_th}에 근접해요", "core_cpi_mom", "core_cpi_th", cpi, []],
      // on, a risk's alone
      ["근원 CPI 신호가 켜짐", "core_cpi_mom", "core_cpi_th", cpi, ["켜짐"], true],
      ["근원 CPI 신호가 켜졌어요", "core_cpi_mom", "core_cpi_th", cpi, [], true],
    ];
    for (const [text, r, l, F, want, risk] of cases) expect([text, quoted(text, r, l, F, risk ?? false)]).toEqual([text, want]);
  });

  test("in a deck: a condition naming a 200-day line (a figure with of, no threshold) is judged too (DD D1)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const snap = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!snap.ok) throw new Error("no snapshot");
    const data = snap.snap.data;
    data.figures.spx!.value = 5500;
    data.figures.spx_ma200!.value = 5607.5;
    const spec = dailySpec();
    (spec.slides[14] as ScenariosSlide).cols[0]!.triggers[0] = "S&P500이 {spx_ma200} 위를 유지";
    expect(validateDeck(spec, data).filter((f) => f.rule === "B2-relation").map((f) => `${f.n} ${f.what}`)).toEqual([
      '15 cols[0].triggers[0]: {spx}는 지금 {spx_ma200} 아래라서 "위를 유지"는 맞지 않아요. 올라오는 쪽으로 써요',
    ]);
  });
});

/** deck-3c-4a: relFigures with the menu's names, and the 50-day line as the index's (3c-4a 4) */
const stateFigures = (vals: Record<string, number>): Record<string, DeckFigure> => {
  const F = relFigures(vals);
  for (const [id, f] of Object.entries(F)) {
    if (!f.name && FIGURE_NAMES[id]) f.name = FIGURE_NAMES[id];
    if (id === "spx_ma50") f.of = "spx";
    // DD 0905 3: the upper bound is 2년물's line; both are rates, as the menu writes them
    if (id === "fed_upper") f.of = "ust2y";
    if (id === "fed_upper" || id === "ust2y") Object.assign(f, { format: "rate", digits: 2 });
  }
  return F;
};
/** real-8's values (the synthetic world's, 2026-11-27) */
const REAL8 = { spx: 5906, spx_ma200: 5607.5, spx_ma50: 5832.5, spx_dev200: 5.32, kospi: 2500, kospi_ma200: 2550.38, vix: 20, vix_th: 25, vix_severe_th: 30, hy: 3.6, hy_th: 3.5, hy_severe_th: 4 };

describe("deck-3c-4a: the summary's states against the values (team-lead 1928, 0832 4)", () => {
  test("real-8's 50일선 아래 goes back with the side it is on and both values as the menu writes them; real-5..8's right states pass", () => {
    const F = stateFigures(REAL8);
    expect(stateFaults("summary[1]", "S&P500은 200일선 위 {spx_dev200}지만 50일선 아래예요", F)).toEqual([
      'summary[1]: "아래예요"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)',
    ]);
    for (const line of [
      "S&P500은 {spx_ma200} 위에 있어 추세는 유지되고 있어요",
      "S&P500은 {spx}로 200일선을 웃돌아요",
      "하이일드 스프레드는 {hy}로 악화 신호 기준을 넘겼어요",
      "{escape_label} 국면이에요. VIX는 {vix}로 기준 아래예요",
      "코스피는 {kospi}로 200일선 아래예요",
      // 기준 is either hy line's: right against one, it passes
      "하이일드 스프레드는 {hy}로 기준을 넘어섰어요",
      "신용 스프레드는 {hy}로 기준선을 살짝 넘었어요",
    ])
      expect([line, stateFaults("summary[0]", line, F)]).toEqual([line, []]);
  });

  test("a state goes with the nearest line named before it, the line by its id or its own words after its reading; wrong against every line its words may mean, it goes back", () => {
    const F = stateFigures(REAL8);
    expect(stateFaults("summary[0]", "{spx}가 {spx_ma50} 아래예요", F)).toEqual(['summary[0]: "아래예요"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)']);
    expect(stateFaults("summary[0]", "코스피는 200일선 위예요", F)).toEqual(['summary[0]: "위예요"는 맞지 않아요. 코스피는 200일선 아래예요(2,500.00 < 2,550.38)']);
    // two readings' 200일선: each the reading named nearest before it
    expect(stateFaults("summary[0]", "S&P500은 200일선 위, 코스피는 200일선 위예요", F)).toEqual(['summary[0]: "위예요"는 맞지 않아요. 코스피는 200일선 아래예요(2,500.00 < 2,550.38)']);
    expect(stateFaults("summary[0]", "S&P500은 200일선 위, 코스피는 200일선 아래예요", F)).toEqual([]);
    // 기준 wrong against both VIX lines: the nearer one is said
    expect(stateFaults("summary[0]", "VIX는 {vix}로 기준 위예요", F)).toEqual(['summary[0]: "위예요"는 맞지 않아요. VIX는 악화 신호 기준 아래예요(20.00 < 25)']);
    expect(stateFaults("summary[0]", "VIX는 {vix}로 기준선을 넘었어요", F)).toEqual(['summary[0]: "넘었어요"는 맞지 않아요. VIX는 악화 신호 기준 아래예요(20.00 < 25)']);
    // past both: the nearer, the 심각 line
    expect(stateFaults("summary[0]", "VIX는 {vix}로 기준 아래예요", stateFigures({ ...REAL8, vix: 35 }))).toEqual(['summary[0]: "아래예요"는 맞지 않아요. VIX는 심각 신호 기준 위예요(35.00 > 30)']);
    // a Hangul name with a final sound: 은 (deck-3c-4b's hasJong reads the syllable)
    expect(stateFaults("summary[0]", "삼의 법칙은 {sahm}로 악화 신호 기준 아래예요", stateFigures({ sahm: 0.4, sahm_th: 0.3 }))).toEqual(['summary[0]: "아래예요"는 맞지 않아요. 삼의 법칙은 악화 신호 기준 위예요(0.40 > 0.3)']);
    // two lines before a state: the last named
    expect(stateFaults("summary[0]", "S&P500은 200일선을 지나 50일선 아래예요", F)).toEqual(['summary[0]: "아래예요"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)']);
    // one line, an above word and a below word: where it moved, not where it is (DD 1030-b F2)
    expect(stateFaults("summary[0]", "S&P500은 50일선 위에서 내려왔어요", F)).toEqual([]);
    // one below word alone is read (lead 1036 W19)
    expect(stateFaults("summary[0]", "S&P500은 50일선 밑으로 내려왔어요", F)).toEqual(['summary[0]: "내려왔어요"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)']);
    // a line's own word with 선 and 이/은 is no other subject (lead X6); an id is its line whoever is named before (lead X14)
    expect(stateFaults("summary[0]", "VIX는 기준선이 25인데 악화 신호 기준 위예요", F)).toEqual(['summary[0]: "위예요"는 맞지 않아요. VIX는 악화 신호 기준 아래예요(20.00 < 25)']);
    expect(stateFaults("summary[0]", "지금은 {spx_ma50} 아래예요", F)).toEqual(['summary[0]: "아래예요"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)']);
    // a line's words with no reading of theirs named are no line's; a state with no line before it is not judged
    expect(stateFaults("summary[0]", "50일선 아래예요", F)).toEqual([]);
    expect(stateFaults("summary[0]", "아래예요, S&P500 50일선", F)).toEqual([]);
  });

  test("conditions are relationFaults' (넘으면, 아래로 내려가면), a side word only at a word's head, and with ids only the words go unread", () => {
    const F = stateFigures(REAL8);
    for (const line of ["S&P500이 50일선 아래로 내려가면 줄여요", "VIX가 {vix_th}를 넘으면 조심해요", "코스피가 200일선 위로 오르면 다시 봐요", "S&P500은 50일선 근처지만 위험은 낮아요", "코스피는 200일선 부근이고 거래 순위는 상위예요"])
      expect([line, stateFaults("summary[0]", line, F)]).toEqual([line, []]);
    // deck-3c-5 F5: a state in a condition — 면 or 야 in its words or its clause's, or 때, 경우, 동안, 한 in its clause
    for (const line of [
      "S&P500이 50일선 아래에 있으면 줄여요",
      "코스피가 200일선 위에 있다면 다시 봐요",
      "코스피가 200일선 위에서 버티지 못하면 줄여요",
      "VIX가 기준 위에 있을 때는 줄여요",
      "코스피가 200일선 위에 있는 경우 다시 봐요",
      "코스피가 200일선 위에 있는 동안 조심해요",
      "코스피가 200일선 위에 있는 한 버텨요",
      // deck-3c-5b (DD 1811-b): past two words, after a verb, joined by 고, or with 야
      "S&P500이 50일선 아래에서 이틀 연속 마감하면 줄여요",
      "S&P500이 50일선 아래에서 사흘 넘게 머물면 줄여요",
      "S&P500이 50일선 아래에서 거래될 때 줄여요",
      "코스피가 200일선 위에서 마감할 경우 늘려요",
      "코스피가 200일선 위에서 머무는 한 버텨요",
      "S&P500이 50일선 아래에서 움직이는 동안 조심해요",
      "S&P500이 50일선 아래에 있고 VIX가 기준 위면 줄여요",
      "코스피가 200일선 위에 있어야 비중을 늘려요",
      "코스피가 200일선을 넘어서 있어야 늘려요",
      // a number's point or comma does not cut the clause (agent-runtime 1840)
      "코스피가 200일선 위에서 1.5% 밀리면 줄여요",
      "S&P500이 50일선 아래에서 2.5% 넘게 빠지면 줄여요",
      "코스피가 200일선 위에서 2,600선을 넘으면 늘려요",
      // asked, granted, or may be
      "코스피가 200일선 위에 있는지 봐야 해요",
      "코스피가 200일선 위에 있는지 봐요",
      "코스피가 200일선 위에서 버틸 수가 있어요",
      "S&P500이 50일선 아래에 있어도 괜찮아요",
      "코스피가 200일선을 넘었더라도 다시 봐요",
      "S&P500이 50일선 아래에 있을지 봐요",
      "S&P500이 50일선 아래에 있을 수도 있어요",
    ])
      expect([line, stateFaults("items[0].text", line, F)]).toEqual([line, []]);
    // a word that ends a said state ends its clause (아래에 있어, 아래인데: read whatever follows), so does a comma or a
    // point (in the state's word, after the next); 때문 is no 때, 반면 no 면
    const kospi = "코스피는 200일선 아래예요(2,500.00 < 2,550.38)";
    for (const [line, what] of [
      ["S&P500은 50일선 아래에 있어, 반등하면 다시 봐요", '"아래에 있어"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)'],
      ["코스피는 200일선 위예요. 반등하면 늘려요", `"위예요"는 맞지 않아요. ${kospi}`],
      ["코스피는 200일선 위에 있어 당분간, 오르면 다시 봐요", `"위에 있어"는 맞지 않아요. ${kospi}`],
      ["코스피는 200일선 위에 있어 1.5% 오르면 늘려요", `"위에 있어"는 맞지 않아요. ${kospi}`],
      ["코스피는 200일선 위에 있기 때문에 버텨요", `"위에 있기"는 맞지 않아요. ${kospi}`],
      ["코스피는 200일선 위에 있는 반면 S&P500은 50일선 위예요", `"위에 있는"은 맞지 않아요. ${kospi}`],
      ["S&P500이 50일선 아래에 있어 흐름이 약해지면 줄여요", '"아래에 있어"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)'],
      ["S&P500은 50일선 아래인데 반등하면 늘려요", '"아래인데"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)'],
      ["코스피는 200일선 위에 있지만 밀리면 줄여요", `"위에 있지만"은 맞지 않아요. ${kospi}`],
      ["S&P500은 50일선 아래에 있어서 반등하면 늘려요", '"아래에 있어서"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)'],
      ["코스피는 200일선 위이고, 반등하면 늘려요", `"위이고"는 맞지 않아요. ${kospi}`],
      ["코스피는 200일선 위로 올라섰음. 반등하면 늘려요", `"올라섰음"은 맞지 않아요. ${kospi}`],
      ["코스피는 200일선 위에서 거래되는 중, 밀리면 줄여요", `"위에서"는 맞지 않아요. ${kospi}`],
      // a sentence's point cuts it, a number's does not (DD 1838)
      ["S&P500은 50일선 아래예요. 1.5% 오르면 늘려요", '"아래예요"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)'],
      ["S&P500은 50일선 아래에서 거래됨. 1.5% 오르면 늘려요", '"아래에서"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)'],
      // a said end inside the clause stops it (team-lead 1933): 반등하면 is past 거래되지만
      ["S&P500은 50일선 아래에서 거래되지만 반등하면 늘려요", '"아래에서"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)'],
      // asked or granted is the state's own word only (DD 1811-b): VIX도 in the clause is no 도
      ["S&P500은 50일선 아래에서 거래되고 VIX도 높아요", '"아래에서"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)'],
      // 한 is read as a word, whole (lead Z11): 한동안 is no condition
      ["코스피는 200일선 위에서 한동안 버텨요", `"위에서"는 맞지 않아요. ${kospi}`],
    ] as const)
      expect([line, stateFaults("items[0].text", line, F)]).toEqual([line, [`items[0].text: ${what}`]]);
    // a miss DD takes (DD 1811-b): 버텨야 says the reading is above now, but 위에 있어야 늘려요 is a condition, and 야 is one
    expect(stateFaults("items[0].text", "코스피가 200일선 위에서 버텨야 해요", F)).toEqual([]);
    expect(stateFaults("summary[0]", "S&P500은 200일선 위 {spx_dev200}지만 50일선 아래예요", F, false)).toEqual([]);
    expect(stateFaults("summary[0]", "{spx}가 {spx_ma50} 아래예요", F, false)).toEqual(['summary[0]: "아래예요"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)']);
    // a line in another unit than its reading is not judged (as relationFaults)
    expect(stateFaults("summary[0]", "{spx}가 {spx_ma50} 아래예요", { ...F, spx_ma50: { ...F.spx_ma50!, unit: "%" } })).toEqual([]);
  });

  test("2년물 against 기준금리 상단 (DD 0905 3-3): its condition and its summary state, with 2년물 under the line and over it", () => {
    const under = stateFigures({ ust2y: 3.96, fed_upper: 4.25 });
    const over = stateFigures({ ust2y: 4.5, fed_upper: 4.25 });
    const up = "2년물 금리가 {fed_upper} 위로 올라서면";
    const down = "2년물 금리가 {fed_upper} 아래로 내려가면";
    const state = "2년물 금리는 {ust2y}로 기준금리 상단 아래예요";
    expect([relationFaults("rows[0].if", up, "ust2y", "fed_upper", under, false), relationFaults("rows[0].if", down, "ust2y", "fed_upper", over, false), stateFaults("summary[0]", state, under)]).toEqual([[], [], []]);
    expect(relationFaults("rows[0].if", down, "ust2y", "fed_upper", under, false)).toEqual(['rows[0].if: {ust2y}는 이미 {fed_upper} 아래라서 "아래로 내려가면"은 맞지 않아요. 올라오는 쪽으로 써요']);
    expect(relationFaults("rows[0].if", up, "ust2y", "fed_upper", over, false)).toEqual(['rows[0].if: {ust2y}는 이미 {fed_upper} 위라서 "위로 올라서면"은 맞지 않아요. 내려오는 쪽으로 써요']);
    expect(stateFaults("summary[0]", state, over)).toEqual(['summary[0]: "아래예요"는 맞지 않아요. 2년물 금리는 기준금리 상단 위예요(4.50% > 4.25%)']);
  });

  test("DD 1030-b: another subject between (F1), a move (F2) and a state said not to be (F3) go unread; the what quotes the state's words whole (F4)", () => {
    const F = stateFigures({ ...REAL8, ust2y: 3.96, fed_upper: 4.25, tqqq_close: 80, tqqq_stop: 60 });
    Object.assign(F.tqqq_close!, { name: "TQQQ 종가", format: "usd" });
    Object.assign(F.tqqq_stop!, { name: "TQQQ 손절" });
    for (const line of [
      // F1: another figure's name with 은/는/이/가, or a sentence's end, between the reading and the line's words
      "S&P500과 달리 코스피는 50일선 아래예요",
      // a comma after the subject's word leaves it a subject (DD 1612-b F1b)
      "S&P500과 달리 코스피는, 50일선 아래예요",
      "S&P500은 200일선 위예요. SOXL은 50일선 아래예요",
      "S&P500은 200일선 위예요. 반도체 ETF 쪽만 50일선 아래예요",
      "S&P500은 강하지만 TQQQ는 50일선 아래예요",
      // F2: where it moved from and to
      "코스피는 200일선 위에서 내려왔어요",
      "S&P500은 50일선 아래에서 반등해 올라섰어요",
      "코스피는 200일선 위로 올라섰다가 내려왔어요",
      // F3: in the state's words or the word after; 못 or 안 just before
      "코스피는 200일선 위에 있지 않아요",
      "코스피는 200일선을 아직 못 넘었어요",
      // 위아래 is no side (a side word at a word's head), 기준금리 no 기준 (a line's words end where a word does)
      "S&P500은 50일선 위아래에서 오가요",
      "S&P500은 50일선 위아래예요",
      "VIX는 기준금리 위예요",
      // 기준 with no reading of its said is no line, so 50일선's words run to the end: both sides
      "S&P500은 50일선 아래에서 기준 위로 올라섰어요",
    ])
      expect([line, stateFaults("summary[0]", line, F)]).toEqual([line, []]);
    const spx50 = '"아래예요"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)';
    const kospi200 = "코스피는 200일선 아래예요(2,500.00 < 2,550.38)";
    for (const [line, what] of [
      ["S&P500과 코스피는 200일선 위예요", `"위예요"는 맞지 않아요. ${kospi200}`],
      // two readings with no other subject between: the one named nearest before
      ["S&P500과 코스피 모두 200일선 위예요", `"위예요"는 맞지 않아요. ${kospi200}`],
      // one line, two states on one side: the first is read, once
      ["코스피는 200일선을 넘었고 그 위에 있어요", `"넘었고"는 맞지 않아요. ${kospi200}`],
      // the word glued to the reading's name is its own, not another subject
      ["코스피지수는 200일선 위예요", `"위예요"는 맞지 않아요. ${kospi200}`],
      ["코스피는 200일선을 넘겼어요", `"넘겼어요"는 맞지 않아요. ${kospi200}`],
      ["2년물 금리는 기준금리 상단을 웃돌아요", '"웃돌아요"는 맞지 않아요. 2년물 금리는 기준금리 상단 아래예요(3.96% < 4.25%)'],
      ["VIX는 악화 신호 기준 위예요", '"위예요"는 맞지 않아요. VIX는 악화 신호 기준 아래예요(20.00 < 25)'],
      ["TQQQ 종가는 손절 아래예요", '"아래예요"는 맞지 않아요. TQQQ 종가는 손절 위예요($80.00 > $60.00)'],
      // a line's words with 이 are no other subject; a decimal's point is no sentence's end
      ["S&P500은 200일선이 {spx_ma200}이고 50일선 아래예요", spx50],
      ["S&P500은 1.3% 올라 50일선 아래예요", spx50],
      // F4: the state's words whole
      ["코스피는 200일선 위에 있어요", `"위에 있어요"는 맞지 않아요. ${kospi200}`],
      ["코스피는 200일선 위로 올라섰어요", `"올라섰어요"는 맞지 않아요. ${kospi200}`],
    ] as const)
      expect([line, stateFaults("summary[0]", line, F)]).toEqual([line, [`summary[0]: ${what}`]]);
    // F2 runs to the next line's words: each line its own side, both wrong here
    expect(stateFaults("summary[0]", "S&P500은 50일선 아래, 코스피는 200일선 위예요", F)).toEqual([
      'summary[0]: "아래"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)',
      `summary[0]: "위예요"는 맞지 않아요. ${kospi200}`,
    ]);
  });

  test("deck-3c-5 (agent-runtime 1653, team-lead 1658): a risk item that says where its reading is now is held to the values as a summary line is (real-9 20장); its relation sent back, its state is not said again", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const snap = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!snap.ok) throw new Error("no snapshot");
    const data = snap.snap.data;
    for (const [id, v] of Object.entries(REAL8)) if (data.figures[id]) data.figures[id]!.value = v;
    const spec = dailySpec();
    const r = spec.slides.findIndex((x) => x.kind === "risks");
    (spec.slides[r] as RisksSlide).items = [
      { text: "S&P500이 200일선 위에서 버텨야 해요", ref: "spx", thresholdRef: "spx_ma200" },
      { text: "S&P500이 50일선 아래에 있어 단기 흐름이 약해요", ref: "spx", thresholdRef: "spx_ma50" },
      { text: "코스피가 200일선 아래에 있어 국내 흐름이 약해요", ref: "kospi", thresholdRef: "kospi_ma200" },
      { text: "S&P500이 50일선 아래를 유지하고 있어요", ref: "spx", thresholdRef: "spx_ma50" },
    ];
    expect(validateDeck(spec, data).filter((f) => f.rule === "B2-relation").map((f) => `${f.n} ${f.what}`)).toEqual([
      `${r + 1} items[1].text: "아래에 있어"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)`,
      `${r + 1} items[3].text: {spx}는 지금 {spx_ma50} 아래가 아니라서 "아래를 유지"는 맞지 않아요. 내려오는 쪽으로 써요`,
    ]);
  });

  test("a line's own words (DD 0041 2 B): its name less the words it shares at the head with its reading's", () => {
    const F: Record<string, DeckFigure> = {
      tqqq_close: { value: 50, format: "usd", name: "TQQQ 종가", asOf: "", source: "" },
      tqqq_stop: { value: 40, format: "usd", name: "TQQQ 손절", of: "tqqq_close", asOf: "", source: "" },
      core_cpi_mom: { value: 0.3, format: "rate", name: "근원 CPI 전월 대비", asOf: "", source: "" },
      core_cpi_th: { value: 0.3, format: "rate", name: "근원 CPI 악화 신호 기준", role: "threshold", of: "core_cpi_mom", asOf: "", source: "" },
      hy_from_low: { value: 1, format: "pp", name: "하이일드 스프레드 6개월 최저 대비", asOf: "", source: "" },
      hy_widen_th: { value: 1, format: "pp", name: "6개월 최저 대비 악화 신호 기준", role: "threshold", of: "hy_from_low", asOf: "", source: "" },
      capex_th: { value: 1, format: "rate", name: "내년 설비투자 증가율 기준", role: "threshold", asOf: "", source: "" },
      spx: { value: 1, format: "index", name: "S&P500", asOf: "", source: "" },
      spx_all: { value: 1, format: "index", name: "S&P500", of: "spx", asOf: "", source: "" },
    };
    expect(["tqqq_stop", "core_cpi_th", "hy_widen_th", "capex_th", "spx_all", "tqqq_close"].map((id) => lineTail(id, F))).toEqual(["손절", "악화 신호 기준", "6개월 최저 대비 악화 신호 기준", "", "", ""]);
  });

  test("in a deck: a summary line's wrong state is B2-relation's, at the summary (no slide)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const snap = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!snap.ok) throw new Error("no snapshot");
    const data = snap.snap.data;
    data.figures.spx!.value = 5906;
    data.figures.spx_ma50!.value = 5832.5;
    expect(data.figures.spx_ma50!.of).toBe("spx");
    const spec = dailySpec();
    spec.summary[1] = "S&P500은 {spx}로 50일선 아래예요";
    expect(validateDeck(spec, data).filter((f) => f.rule === "B2-relation").map((f) => [f.n ?? null, f.what])).toEqual([
      [null, 'summary[1]: "아래예요"는 맞지 않아요. S&P500은 50일선 위예요(5,906.00 > 5,832.50)'],
    ]);
  });
});
