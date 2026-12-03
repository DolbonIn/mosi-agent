/**
 * snap-x-search (team-lead 1043, 1112; DD 1051): X posts only as a web search gives them. The search is a fake dep (no
 * real search, no x.com); status ids are synthetic, made from the time they carry.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { WebSearchHit, WebSearchQuery, WebSearchResult } from "../src/deps.ts";
import { PREOPEN_LEAD_MS } from "../src/deck/scheduled.ts";
import { investConfigFromEnv } from "../src/invest/config.ts";
import * as idb from "../src/invest/db.ts";
import { X_ACCOUNTS, type XAccount } from "../src/invest/x-accounts.ts";
import {
  accountOf,
  judgmentTopics,
  searchX,
  snippetOf,
  statusLink,
  statusOf,
  statusTime,
  symbolTopic,
  talkFor,
  TALK_MENU_MAX,
  topicsOf,
  X_AGAIN_MS,
  X_EVENING_FROM_MS,
  X_EVENING_MAX,
  X_EVENING_UNTIL_MS,
  X_HITS,
  X_MORNING_MAX,
  X_SEARCHES_MAX,
  X_SNIPPET_MAX,
  X_WINDOW_MS,
  xDomains,
  xEveningDue,
} from "../src/invest/xposts.ts";
import { makeHarness, type Harness } from "./helpers.ts";

const KST = (y: number, mo: number, d: number, hh = 9, mi = 0) => Date.UTC(y, mo - 1, d, hh - 9, mi);
/** 12-01 (Tue) is a US trading day: the open is 09:30 ET = 23:30 KST, the evening's 30 minutes 22:00–22:30 KST */
const SEVEN = KST(2026, 12, 1, 7, 0);
const EVENING = KST(2026, 12, 1, 22, 0);
/** a status id that carries `at` (X's ids: the time since its epoch in the bits above 22) */
const sid = (at: number, seq = 0) => (((BigInt(at) - 1288834974657n) << 22n) | BigInt(seq)).toString();
const hit = (url: string, snippet: string, title = "a result's title", date?: string): WebSearchHit => ({ title, url, snippet, ...(date ? { date } : {}) });

const harnesses: Harness[] = [];
afterEach(async () => {
  while (harnesses.length) await harnesses.pop()!.close();
});

type Answer = WebSearchResult | "throw";
async function world(o: { x?: boolean; search?: boolean; now?: number } = {}) {
  const searches: WebSearchQuery[] = [];
  const hits = new Map<string, WebSearchHit[]>();
  /** what the n-th search (from 1) answers instead of its hits */
  const answers = new Map<number, Answer>();
  const searchWeb = async (q: WebSearchQuery): Promise<WebSearchResult> => {
    searches.push(q);
    const a = answers.get(searches.length);
    if (a === "throw") throw new Error("socket hang up");
    if (a) return a;
    return { ok: true, hits: hits.get(q.query) ?? [] };
  };
  const h = await makeHarness({
    now: o.now ?? SEVEN,
    config: { invest: { sources: false, tossBase: null, outboundIp: null, ...(o.x === false ? {} : { x: true }) } },
    deps: () => ({ skills: { listSkills: () => [], skillTools: () => [], skillCatalogForPrompt: () => "", ...(o.search === false ? {} : { searchWeb }) } }),
  });
  harnesses.push(h);
  const logs: { event: string; fields?: unknown }[] = [];
  const log = h.app.core.log;
  log.info = (event, fields) => void logs.push({ event, fields });
  log.warn = (event, fields) => void logs.push({ event, fields });
  const person = async (handle: string, displayName?: string) => {
    const me = await h.signup(handle, displayName ? { displayName } : {});
    idb.ensureSettings(h.db, me.session.user.id, h.clock.t);
    return me.session.user.id;
  };
  const watch = (u: string, symbol: string, name = symbol, at = h.clock.t) => idb.addWatch(h.db, { user_id: u, symbol, market: /^\d{6}$/.test(symbol) ? "KR" : "US", name, added_at: at });
  const judged = (u: string, met: string[], day = "2026-12-01") =>
    h.db.sql
      .query("INSERT INTO invest_judgments (user_id, day, at, json) VALUES ($u, $d, $at, $j)")
      .run({ u, d: day, at: h.clock.t, j: JSON.stringify({ a: met.filter((x) => x.startsWith("A")).map((id) => ({ id, status: "met" })), d: met.filter((x) => x.startsWith("D")).map((id) => ({ id, status: "met" })), r: [] }) });
  const day = (d: string) => h.db.sql.query("SELECT searches, evening, evening_at, stopped FROM invest_x_days WHERE day = $d").get({ d }) as { searches: number; evening: number; evening_at: number | null; stopped: string | null } | null;
  const posts = () => h.db.sql.query("SELECT status_id, topic, handle, at, snippet, found_at FROM invest_x_posts ORDER BY at DESC, status_id").all() as { status_id: string; topic: string; handle: string; at: number; snippet: string; found_at: number }[];
  const put = (p: { id: string; topic: string; handle: string; at: number; snippet?: string }) =>
    h.db.sql.query("INSERT INTO invest_x_posts (status_id, topic, handle, at, snippet, found_at) VALUES ($i, $t, $h, $a, $s, $f)").run({ i: p.id, t: p.topic, h: p.handle, a: p.at, s: p.snippet ?? `snippet of ${p.id}`, f: h.clock.t });
  const run = (now: number, slot?: "morning" | "evening", table?: readonly XAccount[]) => {
    h.clock.t = now;
    return searchX(h.app.core, now, { ...(slot ? { slot } : {}), ...(table ? { table } : {}) });
  };
  return { h, searches, hits, answers, logs, person, watch, judged, day, posts, put, run };
}

describe("what a result may be: a status of a table account (DD 1051 2, 5)", () => {
  const id = sid(SEVEN - 3_600_000);
  test("statusOf: x.com, twitter.com and their www and mobile hosts, the handle the same but for case; a photo's path too", () => {
    for (const u of [`https://x.com/USTreasury/status/${id}`, `https://twitter.com/ustreasury/status/${id}`, `https://mobile.x.com/USTREASURY/statuses/${id}/photo/1`, `http://www.twitter.com/USTreasury/status/${id}/`])
      expect(statusOf(u)).toEqual({ account: accountOf("USTreasury")!, id });
  });
  test("statusOf: null for a look-alike handle, an account outside the table, a profile, a search, i/web, another host, a login in the link, a port, another scheme", () => {
    for (const u of [
      `https://x.com/USTreasury_/status/${id}`,
      `https://x.com/USTreasuryy/status/${id}`,
      `https://x.com/UST_reasury/status/${id}`,
      `https://x.com/somereporter/status/${id}`,
      "https://x.com/USTreasury",
      "https://x.com/search?q=treasury",
      `https://x.com/i/web/status/${id}`,
      `https://x.com.example.org/USTreasury/status/${id}`,
      `https://nitter.net/USTreasury/status/${id}`,
      `https://user@x.com/USTreasury/status/${id}`,
      `https://x.com:8443/USTreasury/status/${id}`,
      `ftp://x.com/USTreasury/status/${id}`,
      `https://x.com/USTreasury/status/${id}/likes`,
      "not a link",
    ])
      expect(statusOf(u)).toBeNull();
  });
  test("statusTime: the time the id carries (trusted over the result's date); null for an id too small to carry one, or not digits", () => {
    expect(statusTime(sid(SEVEN))).toBe(SEVEN);
    expect(statusTime(sid(SEVEN - 47 * 3_600_000, 4095))).toBe(SEVEN - 47 * 3_600_000);
    expect([statusTime("12345"), statusTime("12a4"), statusTime("")]).toEqual([null, null, null]);
  });
  test("the link a deck shows is the id's alone: x.com/i/web/status/<id>, no handle", () => {
    expect(statusLink(id)).toBe(`x.com/i/web/status/${id}`);
  });
  test("snippetOf: control and direction characters out, white space one space, at most X_SNIPPET_MAX characters", () => {
    const zw = String.fromCharCode(0x200b);
    const rlo = String.fromCharCode(0x202e);
    const nul = String.fromCharCode(0);
    expect(snippetOf(`  Rates${zw} held${nul}\n\n steady ${rlo}today  `)).toBe("Rates held steady today");
    const long = snippetOf("가".repeat(X_SNIPPET_MAX + 40));
    expect([...long].length).toBe(X_SNIPPET_MAX);
    expect(long.endsWith("…")).toBe(true);
    expect(snippetOf("짧은 글")).toBe("짧은 글");
  });
  test("the search is held to the table: x.com/<handle> and twitter.com/<handle> for each account", () => {
    expect(xDomains()).toEqual(X_ACCOUNTS.flatMap((a) => [`x.com/${a.handle}`, `twitter.com/${a.handle}`]));
  });
});

describe("the switch (team-lead 1043: off by default; the lead turns it on in live only after asking the person)", () => {
  test("PICKLE_INVEST_X: on only for \"on\"", () => {
    expect([{}, { PICKLE_INVEST_X: "" }, { PICKLE_INVEST_X: "1" }, { PICKLE_INVEST_X: "true" }, { PICKLE_INVEST_X: "off" }, { PICKLE_INVEST_X: " on " }].map((e) => investConfigFromEnv(e).x)).toEqual([false, false, false, false, false, true]);
  });
});

describe("the table (x-accounts.ts; agent-runtime 1103 4, team-lead 1112 2-3)", () => {
  test("institutions' accounts, each handle once (case aside), its group E2's ①③④⑤, its evidence the institution's own https page — never x.com", () => {
    expect(X_ACCOUNTS.length).toBeGreaterThan(0);
    expect(new Set(X_ACCOUNTS.map((a) => a.handle.toLowerCase())).size).toBe(X_ACCOUNTS.length);
    for (const a of X_ACCOUNTS) {
      expect(a.handle).toMatch(/^[A-Za-z0-9_]{1,15}$/);
      expect([1, 3, 4, 5]).toContain(a.group);
      expect(a.name.trim().length).toBeGreaterThan(0);
      const u = new URL(a.evidence);
      expect(u.protocol).toBe("https:");
      expect(/(^|\.)(x|twitter)\.com$/.test(u.hostname)).toBe(false);
    }
  });
});

describe("the topics: the symbols' and the reading's words, never a person's (team-lead 1043)", () => {
  test("symbolTopic: a sector fund's sector, a US ticker, a Korean stock's name or its code when the name is long", () => {
    expect(symbolTopic({ symbol: "SOXL", market: "US", name: "SOXL" })).toEqual({ topic: "반도체", query: "semiconductor stocks", lang: "en" });
    expect(symbolTopic({ symbol: "NVDA", market: "US", name: "NVIDIA" })).toEqual({ topic: "NVDA", query: "NVDA stock", lang: "en" });
    expect(symbolTopic({ symbol: "005930", market: "KR", name: "삼성전자" })).toEqual({ topic: "삼성전자", query: "삼성전자", lang: "ko" });
    expect(symbolTopic({ symbol: "373220", market: "KR", name: "엘지에너지솔루션주식" })).toEqual({ topic: "373220", query: "373220", lang: "ko" });
    expect(symbolTopic({ symbol: "BRK-B", market: "US", name: "Berkshire" })).toBeNull();
  });
  test("judgmentTopics: the first two whose conditions are met, in the table's order", () => {
    const met = (ids: string[]) => ({ a: ids.filter((x) => x.startsWith("A")).map((id) => ({ id, status: "met" })), d: ids.filter((x) => x.startsWith("D")).map((id) => ({ id, status: "met" })), r: [] }) as never;
    expect(judgmentTopics(met(["A8", "A2", "D1"])).map((t) => t.topic)).toEqual(["하이일드", "변동성"]);
    expect(judgmentTopics(met([]))).toEqual([]);
    expect(judgmentTopics(null)).toEqual([]);
  });
  test("topicsOf: the watched symbols' then the reading's, each once; the queries hold no name, handle or number of the person", async () => {
    const w = await world();
    const u = await w.person("alice", "김하늘");
    w.watch(u, "SOXL", "SOXL", 1);
    w.watch(u, "SOXS", "SOXS", 2);
    w.watch(u, "005930", "삼성전자", 3);
    w.judged(u, ["A1", "A5", "A2"]);
    const t = topicsOf(w.h.app.core, u);
    expect(t.map((x) => x.topic)).toEqual(["삼성전자", "반도체", "하이일드", "변동성"]);
    await w.run(SEVEN);
    expect(w.searches.length).toBe(4);
    for (const q of w.searches) for (const x of ["alice", "김하늘", "010-1234-5678"]) expect(q.query).not.toContain(x);
    expect(w.searches.map((q) => q.query).sort()).toEqual(t.map((x) => x.query).sort());
  });
});

describe("searchX: a day's searches (team-lead 1043, 1112 2-4)", () => {
  const TEN = ["NVDA", "AAPL", "MSFT", "TSLA", "AMZN", "META", "GOOGL", "AMD", "SOXL", "005930"];
  const tenOf = async (w: Awaited<ReturnType<typeof world>>) => {
    const u = await w.person("alice");
    for (const [i, s] of TEN.entries()) w.watch(u, s, s === "005930" ? "삼성전자" : s, i);
    return u;
  };

  test("the morning: eight, the longest unsearched first, one at a time, held to the table from 48 hours back; the evening: four more; twelve a day", async () => {
    const w = await world();
    await tenOf(w);
    const m = await w.run(SEVEN);
    expect(m).toEqual({ slot: "morning", searches: X_MORNING_MAX, waiting: 2, kept: 0, dropped: 0, failed: 0 });
    expect(w.searches.map((q) => q.query)).toEqual(["AAPL stock", "AMD stock", "AMZN stock", "GOOGL stock", "META stock", "MSFT stock", "NVDA stock", "TSLA stock"]);
    for (const q of w.searches) expect(q).toEqual({ query: q.query, kind: "web", lang: "en", limit: X_HITS, page: 1, domains: xDomains(), since: new Date(SEVEN - X_WINDOW_MS).toISOString() });
    expect(w.day("2026-12-01")).toEqual({ searches: 8, evening: 0, evening_at: null, stopped: null });
    // the evening: the two never searched first, then the oldest (a tie by topic)
    const e = await w.run(EVENING, "evening");
    expect(e).toEqual({ slot: "evening", searches: X_EVENING_MAX, waiting: 6, kept: 0, dropped: 0, failed: 0 });
    expect(w.searches.slice(8).map((q) => [q.query, q.lang])).toEqual([["semiconductor stocks", "en"], ["삼성전자", "ko"], ["AAPL stock", "en"], ["AMD stock", "en"]]);
    expect(w.day("2026-12-01")).toEqual({ searches: X_SEARCHES_MAX, evening: 4, evening_at: EVENING, stopped: null });
    // the evening once a day; the day full
    expect(await w.run(EVENING + 10 * 60_000, "evening")).toEqual({ skipped: "done" });
    expect(await w.run(EVENING + 20 * 60_000)).toEqual({ skipped: "cap" });
    expect(w.searches.length).toBe(12);
    // the next morning: the oldest first again
    await w.run(KST(2026, 12, 2, 7, 0));
    expect(w.searches.slice(12).map((q) => q.query)).toEqual(["AMZN stock", "GOOGL stock", "META stock", "MSFT stock", "NVDA stock", "TSLA stock", "AAPL stock", "AMD stock"]);
    expect(w.day("2026-12-02")).toEqual({ searches: 8, evening: 0, evening_at: null, stopped: null });
  });

  test("the evening alone (no morning that day) takes X_EVENING_MAX", async () => {
    const w = await world({ now: EVENING });
    await tenOf(w);
    expect(await w.run(EVENING, "evening")).toEqual({ slot: "evening", searches: X_EVENING_MAX, waiting: 6, kept: 0, dropped: 0, failed: 0 });
    expect(w.day("2026-12-01")).toEqual({ searches: 4, evening: 4, evening_at: EVENING, stopped: null });
  });

  test("a topic is searched again only X_AGAIN_MS after its last search", async () => {
    const w = await world();
    const u = await w.person("alice");
    w.watch(u, "NVDA", "NVDA", 1);
    w.watch(u, "AAPL", "AAPL", 2);
    w.h.db.sql.query("INSERT INTO invest_x_searched (topic, lang, searched_at) VALUES ('NVDA', 'en', $a), ('AAPL', 'en', $b)").run({ a: SEVEN - X_AGAIN_MS, b: SEVEN - X_AGAIN_MS + 60_000 });
    expect(await w.run(SEVEN)).toEqual({ slot: "morning", searches: 1, waiting: 0, kept: 0, dropped: 0, failed: 0 });
    expect(w.searches.map((q) => q.query)).toEqual(["NVDA stock"]);
  });

  test("what is kept: a table account's status from the 48 hours before, its handle as the table writes it, the time its id carries, the snippet; the rest dropped; the first X_HITS read", async () => {
    const w = await world();
    const u = await w.person("alice");
    w.watch(u, "NVDA");
    const a1 = SEVEN - 3 * 3_600_000;
    const a2 = SEVEN - 5 * 3_600_000;
    w.hits.set("NVDA stock", [
      hit(`https://x.com/nvidia/status/${sid(a1)}`, "  NVIDIA said data center demand stays strong.  ", "NVIDIA on X", "2020-01-01"),
      hit(`https://twitter.com/NVIDIA/status/${sid(a2, 1)}`, "New GPUs ship next quarter."),
      hit("https://x.com/nvidia", "the profile"),
      hit(`https://x.com/nvidia_/status/${sid(a1, 2)}`, "a look-alike"),
      hit(`https://x.com/somereporter/status/${sid(a1, 3)}`, "a reporter"),
      hit(`https://x.com/nvidia/status/${sid(SEVEN - X_WINDOW_MS - 60_000)}`, "too old"),
      hit(`https://x.com/nvidia/status/${sid(SEVEN + 11 * 60_000)}`, "from the future"),
      hit(`https://x.com/nvidia/status/${sid(a1, 4)}`, "   "),
      hit(`https://x.com/nvidia/status/${sid(a1, 5)}`, "the ninth: never read"),
    ]);
    expect(await w.run(SEVEN)).toEqual({ slot: "morning", searches: 1, waiting: 0, kept: 2, dropped: 6, failed: 0 });
    expect(w.posts()).toEqual([
      { status_id: sid(a1), topic: "NVDA", handle: "nvidia", at: a1, snippet: "NVIDIA said data center demand stays strong.", found_at: SEVEN },
      { status_id: sid(a2, 1), topic: "NVDA", handle: "nvidia", at: a2, snippet: "New GPUs ship next quarter.", found_at: SEVEN },
    ]);
    // no title, no link is kept
    const cols = (w.h.db.sql.query("PRAGMA table_info(invest_x_posts)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(["status_id", "topic", "handle", "at", "snippet", "found_at"]);
    // the log has counts only
    const line = w.logs.find((l) => l.event === "invest x");
    expect(line?.fields).toEqual({ slot: "morning", searches: 1, waiting: 0, kept: 2, dropped: 6, failed: 0, stopped: null });
    expect(JSON.stringify(w.logs)).not.toContain("NVIDIA said");
  });

  for (const kind of ["rate", "auth"] as const)
    test(`a ${kind === "rate" ? "429" : "403"} (${kind}) stops the day: nothing more until the next KST day`, async () => {
      const w = await world();
      await tenOf(w);
      w.answers.set(3, { ok: false, error: { kind } });
      expect(await w.run(SEVEN)).toEqual({ slot: "morning", searches: 3, waiting: 2, kept: 0, dropped: 0, failed: 0, stopped: kind });
      expect(w.day("2026-12-01")?.stopped).toBe(kind);
      expect(await w.run(EVENING, "evening")).toEqual({ skipped: "stopped" });
      expect(await w.run(EVENING + 60_000)).toEqual({ skipped: "stopped" });
      expect(w.searches.length).toBe(3);
      const next = await w.run(KST(2026, 12, 2, 7, 0));
      expect("searches" in next && next.searches).toBe(8);
    });

  test("a failed or throwing search is counted and the run goes on; no provider that can hold the search to the table: skipped", async () => {
    const w = await world();
    await tenOf(w);
    w.answers.set(1, { ok: false, error: { kind: "upstream" } });
    w.answers.set(2, "throw");
    expect(await w.run(SEVEN)).toEqual({ slot: "morning", searches: 8, waiting: 2, kept: 0, dropped: 0, failed: 2 });
    const v = await world();
    await tenOf(v);
    v.answers.set(1, { ok: false, error: { kind: "not_configured" } });
    expect(await v.run(SEVEN)).toEqual({ skipped: "no_search" });
    expect(v.searches.length).toBe(1);
  });

  test("off (PICKLE_INVEST_X not on), no search dep, no account: skipped, nothing searched or written", async () => {
    const off = await world({ x: false });
    await tenOf(off);
    expect(await off.run(SEVEN)).toEqual({ skipped: "off" });
    expect([off.searches.length, off.day("2026-12-01")]).toEqual([0, null]);
    const none = await world({ search: false });
    await tenOf(none);
    expect(await none.run(SEVEN)).toEqual({ skipped: "no_search" });
    const empty = await world();
    await tenOf(empty);
    expect(await empty.run(SEVEN, undefined, [])).toEqual({ skipped: "no_accounts" });
    expect(empty.searches.length).toBe(0);
  });

  test("rows are kept seven days", async () => {
    const w = await world();
    const u = await w.person("alice");
    w.watch(u, "NVDA");
    w.put({ id: sid(SEVEN - 9 * 86_400_000), topic: "NVDA", handle: "nvidia", at: SEVEN - 9 * 86_400_000 });
    w.h.db.sql.query("UPDATE invest_x_posts SET found_at = $f").run({ f: SEVEN - 8 * 86_400_000 });
    w.put({ id: sid(SEVEN - 3_600_000), topic: "NVDA", handle: "nvidia", at: SEVEN - 3_600_000 });
    await w.run(SEVEN);
    expect(w.posts().map((p) => p.status_id)).toEqual([sid(SEVEN - 3_600_000)]);
  });
});

describe("the evening's 30 minutes (team-lead 1112 4)", () => {
  test("from US open − 90 min to US open − 60 min on a US trading day: the pre-open edition's window opens as it ends", () => {
    expect(X_EVENING_UNTIL_MS).toBe(PREOPEN_LEAD_MS);
    expect(X_EVENING_FROM_MS - X_EVENING_UNTIL_MS).toBe(30 * 60_000);
    expect([KST(2026, 12, 1, 21, 59), EVENING, KST(2026, 12, 1, 22, 29), KST(2026, 12, 1, 22, 30)].map((t) => xEveningDue(t))).toEqual([false, true, true, false]);
    // summer time (ET −4): the open is 22:30 KST
    expect([KST(2026, 6, 2, 20, 59), KST(2026, 6, 2, 21, 0), KST(2026, 6, 2, 21, 30)].map((t) => xEveningDue(t))).toEqual([false, true, false]);
    // a Saturday in New York, Christmas
    expect([KST(2026, 12, 5, 22, 10), KST(2026, 12, 25, 22, 10)].map((t) => xEveningDue(t))).toEqual([false, false]);
  });
  test("the hub runs it in those minutes only, with the switch on, one at a time", async () => {
    const w = await world({ now: EVENING });
    const u = await w.person("alice");
    w.watch(u, "NVDA");
    expect(await w.h.app.core.invest.searchXEvening(EVENING - 60_000)).toBeNull();
    const [a, b] = [w.h.app.core.invest.searchXEvening(EVENING), w.h.app.core.invest.searchXEvening(EVENING)];
    expect(a).toBe(b);
    expect(await a).toEqual({ slot: "evening", searches: 1, waiting: 0, kept: 0, dropped: 0, failed: 0 });
    expect(w.day("2026-12-01")).toEqual({ searches: 1, evening: 1, evening_at: EVENING, stopped: null });
    const off = await world({ x: false, now: EVENING });
    const v = await off.person("alice");
    off.watch(v, "NVDA");
    expect(await off.h.app.core.invest.searchXEvening(EVENING)).toBeNull();
    expect(off.searches.length).toBe(0);
  });
});

describe("talkFor: a deck's posts (DD 1051 2)", () => {
  const AS_OF = KST(2026, 12, 1, 6, 0);
  const NOW = KST(2026, 12, 1, 8, 0);
  test("the person's topics', from 48 hours before the as of up to now, table accounts only, newest first, each status once; talk_1 …", async () => {
    const w = await world({ now: NOW });
    const u = await w.person("alice");
    w.watch(u, "SOXL", "SOXL", 1);
    w.watch(u, "NVDA", "NVDA", 2);
    const p1 = sid(AS_OF - 3_600_000);
    const p2 = sid(AS_OF + 3_600_000, 1);
    const p3 = sid(AS_OF - X_WINDOW_MS + 60_000, 2);
    w.put({ id: p1, topic: "반도체", handle: "morganstanley", at: AS_OF - 3_600_000 });
    w.put({ id: p1, topic: "NVDA", handle: "morganstanley", at: AS_OF - 3_600_000 });
    w.put({ id: p2, topic: "NVDA", handle: "nvidia", at: AS_OF + 3_600_000 });
    w.put({ id: p3, topic: "반도체", handle: "federalreserve", at: AS_OF - X_WINDOW_MS + 60_000 });
    w.put({ id: sid(AS_OF - X_WINDOW_MS - 60_000, 3), topic: "반도체", handle: "goldmansachs", at: AS_OF - X_WINDOW_MS - 60_000 });
    w.put({ id: sid(NOW + 60_000, 4), topic: "반도체", handle: "nyse", at: NOW + 60_000 });
    w.put({ id: sid(AS_OF, 5), topic: "금리", handle: "federalreserve", at: AS_OF });
    w.put({ id: sid(AS_OF, 6), topic: "반도체", handle: "somereporter", at: AS_OF });
    const t = talkFor(w.h.app.core, u, AS_OF, NOW);
    expect(t.posts).toEqual({
      talk_1: { topic: "NVDA", account: "NVIDIA", at: AS_OF + 3_600_000, statusId: p2 },
      talk_2: { topic: "NVDA", account: "Morgan Stanley", at: AS_OF - 3_600_000, statusId: p1 },
      talk_3: { topic: "반도체", account: "연준", at: AS_OF - X_WINDOW_MS + 60_000, statusId: p3 },
    });
    expect(t.texts).toEqual({ talk_1: `snippet of ${p2}`, talk_2: `snippet of ${p1}`, talk_3: `snippet of ${p3}` });
    // a symbol deck: its own topic's
    expect(Object.values(talkFor(w.h.app.core, u, AS_OF, NOW, { only: ["반도체"] }).posts).map((p) => p.statusId)).toEqual([p1, p3]);
    // an account no longer in the table
    expect(Object.values(talkFor(w.h.app.core, u, AS_OF, NOW, { table: X_ACCOUNTS.filter((a) => a.handle !== "morganstanley") }).posts).map((p) => p.statusId)).toEqual([p2, p3]);
  });
  test("at most TALK_MENU_MAX; nothing with the switch off", async () => {
    const w = await world({ now: NOW });
    const u = await w.person("alice");
    w.watch(u, "NVDA");
    for (let i = 0; i < 10; i++) w.put({ id: sid(AS_OF - i * 60_000, i), topic: "NVDA", handle: "nvidia", at: AS_OF - i * 60_000 });
    expect(Object.keys(talkFor(w.h.app.core, u, AS_OF, NOW).posts)).toEqual(Array.from({ length: TALK_MENU_MAX }, (_, i) => `talk_${i + 1}`));
    const off = await world({ x: false, now: NOW });
    const v = await off.person("alice");
    off.watch(v, "NVDA");
    off.put({ id: sid(AS_OF), topic: "NVDA", handle: "nvidia", at: AS_OF });
    off.put({ id: sid(AS_OF, 1), topic: "NVDA", handle: "nvidia", at: AS_OF });
    expect(talkFor(off.h.app.core, v, AS_OF, NOW)).toEqual({ posts: {}, texts: {} });
  });
});
