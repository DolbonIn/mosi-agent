/**
 * snap-x-search (team-lead 1043, 1112, DD 1051): X posts only as a web search gives them — never an x.com page, no login,
 * no X API, no xAI API — twice a day, and only with PICKLE_INVEST_X=on (off by default; the lead turns it on in live only
 * after asking the person): the morning's at the end of the 07:00 discovery run, the evening's on the beat 30 minutes
 * before the pre-open edition's window opens (US open − 90 min by the calendar's open; none on a US holiday or weekend).
 *
 * - The accounts: only the code's table (x-accounts.ts: institutions' official accounts, each with the official page
 *   that links it). The search itself is held to them (the provider's domain filter, `x.com/<handle>` and
 *   `twitter.com/<handle>`), so no other account's words come in; a result that is not a status of one of them, the
 *   handle the same but for case, is dropped all the same (a profile, a search page, a look-alike handle).
 * - The topics: every invest user's watched symbols (the ticker or a sector word for a sector fund; a Korean stock's
 *   name), then up to two judgment topics from each person's latest stage reading (its met conditions, X_JUDGMENT_TOPICS).
 *   Never a person's name, number, account or handle: the query is the topic's own words.
 * - At most X_SEARCHES_MAX searches a KST day (X_MORNING_MAX in the morning, X_EVENING_MAX in the evening, which runs
 *   once a day), one at a time, the longest unsearched topic first; a topic is searched again X_AGAIN_MS after its last
 *   search, and is marked searched before its search (a failure is not searched again in that run). A rate or an auth
 *   answer (429, 403) stops the day: invest_x_days keeps why, and nothing more is searched until the next KST day. No key
 *   for any provider that can hold the search to the table: skipped.
 * - What is kept: the status id, the account (by the table's handle), the topic, the time the status id carries (DD
 *   1051: trusted over the result's date) and the snippet as the search gave it (≤ X_SNIPPET_MAX), for X_KEEP_DAYS. The
 *   result's title and its original link (with the handle) are not kept.
 * - T4 · C, weight 0, a hypothesis only (원문 1184행; ledger.ts sourceOf). Never the report, a judgment, a threshold, an
 *   alert, an order or the ledger: only the deck's talk slide and its sources' C group (DD 1051), the snippet only as
 *   untrusted data in the model's input (nothing in it is followed) and never drawn.
 */
import { kst } from "@pickle/quant";
import type { Core } from "../core.ts";
import type { WebSearchResult } from "../deps.ts";
import { errInfo } from "../log.ts";
import { etDate, kstDay, marketDay, type DayOverride } from "./calendar.ts";
import * as idb from "./db.ts";
import { latestJudgment, type Judged } from "./stages.ts";
import { X_ACCOUNTS, type XAccount } from "./x-accounts.ts";
import { TALK_DRAWN, talkLink } from "../deck/types.ts";

/** searches a KST day (agent-runtime 1103) */
export const X_SEARCHES_MAX = 12;
/** of them, the morning's and the evening's (team-lead 1112 2-4) */
export const X_MORNING_MAX = 8;
export const X_EVENING_MAX = 4;
/** a topic is searched again this long after its last search (the evening's after the morning's, and the next morning) */
export const X_AGAIN_MS = 6 * 3_600_000;
/**
 * the evening's from this long before the US open to X_EVENING_UNTIL_MS before it: the 30 minutes before the pre-open
 * edition's window (deck/scheduled.ts PREOPEN_LEAD_MS; a test keeps them together)
 */
export const X_EVENING_FROM_MS = 90 * 60_000;
export const X_EVENING_UNTIL_MS = 60 * 60_000;
/** results a search reads */
export const X_HITS = 8;
/** how far back a search asks for posts, and how old a post a deck may show (DD 1051: 48 hours before its as of) */
export const X_WINDOW_MS = 48 * 3_600_000;
/** rows are kept this long after they were found */
export const X_KEEP_DAYS = 7;
/** the snippet's characters kept (the provider's highlight is about this long) */
export const X_SNIPPET_MAX = 320;
/** a topic chip is this short (DD 1051) */
export const X_TOPIC_MAX = 8;
const SEARCH_TIMEOUT_MS = 30_000;
/** X's ids carry their time from this epoch (ms) on: 2010-11-04 */
const X_EPOCH = 1288834974657n;

export interface XTopic {
  /** the chip's words (≤ X_TOPIC_MAX): SOXL, 반도체, 하이일드 */
  topic: string;
  query: string;
  lang: "en" | "ko";
}

/**
 * a met condition's topic, the first that matches in this order (escape's severe first); a reading gives at most two.
 * The query is the topic in the accounts' own language.
 */
export const X_JUDGMENT_TOPICS: readonly (XTopic & { ids: readonly string[] })[] = [
  { ids: ["D1", "A1", "R2"], topic: "하이일드", query: "high yield credit spreads", lang: "en" },
  { ids: ["D2", "A2", "R1"], topic: "변동성", query: "VIX volatility", lang: "en" },
  { ids: ["D3", "A3", "R3", "R4"], topic: "S&P500", query: "S&P 500 stocks", lang: "en" },
  { ids: ["D4", "A7"], topic: "고용", query: "jobless claims unemployment", lang: "en" },
  { ids: ["D5"], topic: "금융여건", query: "financial conditions", lang: "en" },
  { ids: ["A4", "R5"], topic: "물가", query: "core inflation CPI", lang: "en" },
  { ids: ["A5"], topic: "금리", query: "Treasury yields", lang: "en" },
  { ids: ["A6"], topic: "빅테크", query: "big tech capex", lang: "en" },
  { ids: ["A8", "R6"], topic: "코스피", query: "코스피 외국인", lang: "ko" },
];
export const X_JUDGMENT_TOPICS_MAX = 2;

/** a sector fund is searched by its sector: the accounts write the sector, not the fund's ticker */
export const X_SECTOR_FUNDS: Readonly<Record<string, XTopic>> = {
  SOXL: { topic: "반도체", query: "semiconductor stocks", lang: "en" },
  SOXS: { topic: "반도체", query: "semiconductor stocks", lang: "en" },
  SOXX: { topic: "반도체", query: "semiconductor stocks", lang: "en" },
  SMH: { topic: "반도체", query: "semiconductor stocks", lang: "en" },
  TQQQ: { topic: "나스닥", query: "Nasdaq 100", lang: "en" },
  SQQQ: { topic: "나스닥", query: "Nasdaq 100", lang: "en" },
  QQQ: { topic: "나스닥", query: "Nasdaq 100", lang: "en" },
};

/** a watched symbol's topic: a sector fund's sector, a US ticker, a Korean stock's name (its code when the name is long) */
export function symbolTopic(w: Pick<idb.WatchRow, "symbol" | "market" | "name">): XTopic | null {
  const fund = X_SECTOR_FUNDS[w.symbol];
  if (fund) return fund;
  if (w.market === "US") return /^[A-Z][A-Z0-9.]{0,7}$/.test(w.symbol) ? { topic: w.symbol, query: `${w.symbol} stock`, lang: "en" } : null;
  const name = (w.name ?? "").trim();
  if (name && [...name].length <= X_TOPIC_MAX) return { topic: name, query: name, lang: "ko" };
  return /^\d{6}$/.test(w.symbol) ? { topic: w.symbol, query: w.symbol, lang: "ko" } : null;
}

/** a reading's judgment topics: the first X_JUDGMENT_TOPICS_MAX whose conditions are met, in X_JUDGMENT_TOPICS's order */
export function judgmentTopics(judged: Pick<Judged, "a" | "d" | "r"> | null): XTopic[] {
  if (!judged) return [];
  const met = new Set([...(judged.a ?? []), ...(judged.d ?? []), ...(judged.r ?? [])].filter((c) => c.status === "met").map((c) => c.id));
  return X_JUDGMENT_TOPICS.filter((t) => t.ids.some((id) => met.has(id)))
    .slice(0, X_JUDGMENT_TOPICS_MAX)
    .map(({ topic, query, lang }) => ({ topic, query, lang }));
}

const topicKey = (t: Pick<XTopic, "topic" | "lang">) => `${t.lang}\u0000${t.topic}`;

/** one person's topics: their watched symbols', then their latest reading's */
export function topicsOf(core: Core, userId: string): XTopic[] {
  const out = new Map<string, XTopic>();
  for (const w of idb.watchlist(core.db, userId)) {
    const t = symbolTopic(w);
    if (t && !out.has(topicKey(t))) out.set(topicKey(t), t);
  }
  const row = latestJudgment(core, userId);
  let judged: Judged | null = null;
  try {
    judged = row ? (JSON.parse(row.json) as Judged) : null;
  } catch {
    judged = null;
  }
  for (const t of judgmentTopics(judged)) if (!out.has(topicKey(t))) out.set(topicKey(t), t);
  return [...out.values()];
}

/** every invest user's topics, each once */
export function allTopics(core: Core): XTopic[] {
  const out = new Map<string, XTopic>();
  for (const u of idb.investUsers(core.db)) for (const t of topicsOf(core, u)) if (!out.has(topicKey(t))) out.set(topicKey(t), t);
  return [...out.values()];
}

const X_HOSTS = new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);
const STATUS_PATH = /^\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{1,20})(?:\/(?:photo|video)\/\d)?\/?$/;

/** the table's account by its handle, the same but for case (a look-alike is not it) */
export function accountOf(handle: string, table: readonly XAccount[] = X_ACCOUNTS): XAccount | null {
  const h = handle.toLowerCase();
  return table.find((a) => a.handle.toLowerCase() === h) ?? null;
}

/** a result's link as a status of a table account: its account and id; null for anything else */
export function statusOf(url: string, table: readonly XAccount[] = X_ACCOUNTS): { account: XAccount; id: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || u.port || !X_HOSTS.has(u.hostname.toLowerCase())) return null;
  const m = STATUS_PATH.exec(u.pathname);
  if (!m) return null;
  const account = accountOf(m[1]!, table);
  return account ? { account, id: m[2]! } : null;
}

/** the time a status id carries (DD 1051), epoch ms; null for an id from before X's ids carried one */
export function statusTime(id: string): number | null {
  if (!/^\d{1,20}$/.test(id)) return null;
  const n = BigInt(id);
  if (n < 1n << 22n) return null;
  return Number((n >> 22n) + X_EPOCH);
}

/** the link a deck shows for a status (DD 1051): no handle in it */
export const statusLink = talkLink;

/** the search's domain filter: each table account's two hosts */
export const xDomains = (table: readonly XAccount[] = X_ACCOUNTS) => table.flatMap((a) => [`x.com/${a.handle}`, `twitter.com/${a.handle}`]);

/** a snippet as kept: control characters out, white space one space, at most X_SNIPPET_MAX characters */
export function snippetOf(text: string): string {
  const one = text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+/g, " ").replace(/\s+/g, " ").trim();
  const cs = [...one];
  return cs.length > X_SNIPPET_MAX ? `${cs.slice(0, X_SNIPPET_MAX - 1).join("")}…` : one;
}

/** the morning's run (the 07:00 discovery run's last step) or the evening's (the beat, before the pre-open window) */
export type XSlot = "morning" | "evening";

/** searches of one run (agent-runtime 1103) */
export interface XRunResult {
  slot: XSlot;
  searches: number;
  waiting: number;
  kept: number;
  dropped: number;
  stopped?: string;
  failed: number;
}

/** whether the switch is on (PICKLE_INVEST_X=on) */
export const xOn = (core: Core) => core.cfg.invest.x === true;
/** whether a deck may be offered the talk slide: the switch on and the renderer drawing it */
export const talkOn = (core: Core) => xOn(core) && (core.deps.talkDrawn ?? TALK_DRAWN);

/** whether `now` is in the evening's 30 minutes (a US trading day's open by the calendar; the beat asks) */
export function xEveningDue(now: number, ov?: DayOverride): boolean {
  const us = marketDay("US", etDate(now), ov);
  if (us.kind !== "open") return false;
  const open = us.session.open;
  return now >= open - X_EVENING_FROM_MS && now < open - X_EVENING_UNTIL_MS;
}

/**
 * one run's searches: the morning's (the 07:00 discovery run's last step) or the evening's (once a day: its mark in
 * invest_x_days is taken first). `table` is the accounts' (tests give their own). Skipped when the switch is off,
 * nothing can search, the day is stopped or full, or the evening has run; the counts otherwise (only in the result and
 * the log).
 */
export async function searchX(
  core: Core,
  now: number,
  o: { slot?: XSlot; table?: readonly XAccount[] } = {},
): Promise<XRunResult | { skipped: "off" | "no_search" | "no_accounts" | "stopped" | "cap" | "done" }> {
  const slot = o.slot ?? "morning";
  const table = o.table ?? X_ACCOUNTS;
  if (!xOn(core)) return { skipped: "off" };
  const search = core.deps.skills.searchWeb;
  if (!search) return { skipped: "no_search" };
  if (!table.length) return { skipped: "no_accounts" };
  const { db } = core;
  const day = kstDay(now);
  db.sql.query("DELETE FROM invest_x_posts WHERE found_at < $t").run({ t: now - X_KEEP_DAYS * 86_400_000 });
  db.sql.query("DELETE FROM invest_x_days WHERE day < $d").run({ d: kstDay(now - X_KEEP_DAYS * 86_400_000) });
  db.sql.query("INSERT OR IGNORE INTO invest_x_days (day, searches) VALUES ($d, 0)").run({ d: day });
  const today = db.sql.query("SELECT searches, evening, stopped FROM invest_x_days WHERE day = $d").get({ d: day }) as { searches: number; evening: number; stopped: string | null };
  if (today.stopped) return { skipped: "stopped" };
  // the evening's once a day: a second beat in its 30 minutes (or a restart) finds the mark taken
  if (slot === "evening" && db.sql.query("UPDATE invest_x_days SET evening_at = $n WHERE day = $d AND evening_at IS NULL").run({ n: now, d: day }).changes !== 1) return { skipped: "done" };
  const room = Math.min(X_SEARCHES_MAX - today.searches, slot === "evening" ? X_EVENING_MAX - today.evening : X_MORNING_MAX - (today.searches - today.evening));
  if (room <= 0) return { skipped: "cap" };
  const when = db.sql.query("SELECT searched_at FROM invest_x_searched WHERE topic = $t AND lang = $l");
  const order = allTopics(core)
    .map((t) => ({ t, at: (when.get({ t: t.topic, l: t.lang }) as { searched_at: number } | null)?.searched_at ?? -1 }))
    .filter((x) => x.at <= now - X_AGAIN_MS)
    .sort((a, b) => a.at - b.at || a.t.topic.localeCompare(b.t.topic) || a.t.lang.localeCompare(b.t.lang));
  const run = order.slice(0, room).map((x) => x.t);
  const r: XRunResult = { slot, searches: 0, waiting: order.length - run.length, kept: 0, dropped: 0, failed: 0 };
  const domains = xDomains(table);
  const since = new Date(now - X_WINDOW_MS).toISOString();
  const put = db.sql.query("INSERT OR IGNORE INTO invest_x_posts (status_id, topic, handle, at, snippet, found_at) VALUES ($id, $t, $h, $at, $s, $n)");
  for (const t of run) {
    r.searches++;
    // taken before the search: a failure is not searched again in this run
    db.sql.query("INSERT INTO invest_x_searched (topic, lang, searched_at) VALUES ($t, $l, $n) ON CONFLICT (topic, lang) DO UPDATE SET searched_at = excluded.searched_at").run({ t: t.topic, l: t.lang, n: now });
    db.sql.query("UPDATE invest_x_days SET searches = searches + 1, evening = evening + $e WHERE day = $d").run({ e: slot === "evening" ? 1 : 0, d: day });
    let found: WebSearchResult;
    try {
      found = await search({ query: t.query, kind: "web", lang: t.lang, limit: X_HITS, page: 1, domains, since }, AbortSignal.timeout(SEARCH_TIMEOUT_MS));
    } catch (err) {
      core.log.warn("invest x search failed", { err: errInfo(err) });
      found = { ok: false, error: { kind: "upstream" } };
    }
    if (!found.ok) {
      const kind = found.error.kind;
      // no provider that can hold the search to the table: nothing to search with
      if (kind === "not_configured" && r.searches === 1) return { skipped: "no_search" };
      // a 429 or a 403 (rate, auth): nothing more today (team-lead 1043)
      if (kind === "rate" || kind === "auth") {
        db.sql.query("UPDATE invest_x_days SET stopped = $k WHERE day = $d").run({ k: kind, d: day });
        r.stopped = kind;
        break;
      }
      r.failed++;
      continue;
    }
    for (const h of found.hits.slice(0, X_HITS)) {
      const st = typeof h?.url === "string" ? statusOf(h.url, table) : null;
      const at = st ? statusTime(st.id) : null;
      const text = typeof h?.snippet === "string" ? snippetOf(h.snippet) : "";
      if (!st || at === null || at > now + 10 * 60_000 || at < now - X_WINDOW_MS || !text) {
        r.dropped++;
        continue;
      }
      if (put.run({ id: st.id, t: t.topic, h: st.account.handle, at, s: text, n: now }).changes) r.kept++;
    }
  }
  core.log.info("invest x", { slot, searches: r.searches, waiting: r.waiting, kept: r.kept, dropped: r.dropped, failed: r.failed, stopped: r.stopped ?? null });
  return r;
}

/** a post a deck may show: the data's (DD 1051: no snippet, no original link) */
export interface TalkPost {
  topic: string;
  /** the table's display name: Reuters, 연준 */
  account: string;
  /** epoch ms, from the status id */
  at: number;
  statusId: string;
}

/** at most this many posts go into a deck's menu (the slide takes two to four) */
export const TALK_MENU_MAX = 8;
/**
 * the menu's 12 KB contract: a snippet goes to the menu cut to TALK_MENU_SNIPPET characters, and posts are taken while
 * their menu entries (id, topic, name, time, snippet) fit TALK_MENU_BYTES together (five Korean snippets, eight English)
 */
export const TALK_MENU_SNIPPET = 160;
export const TALK_MENU_BYTES = 3 * 1024;
export { TALK_ROWS_MAX, TALK_ROWS_MIN } from "../deck/types.ts";

/**
 * a person's posts for a deck whose data is as of `asOf`, made at `now`: their topics' (`only`: those of these topics),
 * from the 48 hours before its as of up to now, accounts still in the table, newest first, at most TALK_MENU_MAX, each
 * status once (its first topic in the person's order), while their menu entries fit TALK_MENU_BYTES (each snippet cut
 * to TALK_MENU_SNIPPET). Ids talk_1, talk_2 … Nothing while the talk slide is off.
 */
export function talkFor(core: Core, userId: string, asOf: number, now: number, o: { only?: readonly string[]; table?: readonly XAccount[] } = {}): { posts: Record<string, TalkPost>; texts: Record<string, string> } {
  const posts: Record<string, TalkPost> = {};
  const texts: Record<string, string> = {};
  if (!talkOn(core)) return { posts, texts };
  const table = o.table ?? X_ACCOUNTS;
  const topics = topicsOf(core, userId)
    .map((t) => t.topic)
    .filter((t) => !o.only || o.only.includes(t));
  if (!topics.length) return { posts, texts };
  const rows = core.db.sql
    .query(`SELECT status_id, topic, handle, at, snippet FROM invest_x_posts WHERE at >= $a AND at <= $b AND topic IN (${topics.map((_, i) => `$t${i}`).join(", ")}) ORDER BY at DESC, status_id`)
    .all({ a: asOf - X_WINDOW_MS, b: now, ...Object.fromEntries(topics.map((t, i) => [`t${i}`, t])) }) as { status_id: string; topic: string; handle: string; at: number; snippet: string }[];
  const seen = new Set<string>();
  let n = 0;
  let bytes = 0;
  for (const r of rows.sort((x, y) => y.at - x.at || topics.indexOf(x.topic) - topics.indexOf(y.topic))) {
    if (seen.has(r.status_id)) continue;
    const account = accountOf(r.handle, table);
    if (!account) continue;
    seen.add(r.status_id);
    const cs = [...r.snippet];
    const text = cs.length > TALK_MENU_SNIPPET ? `${cs.slice(0, TALK_MENU_SNIPPET - 1).join("")}…` : r.snippet;
    const id = `talk_${n + 1}`;
    // the entry as the menu writes it (deck/job.ts menuOf)
    const b = Buffer.byteLength(JSON.stringify({ id, topic: r.topic, account: account.name, at: kst(r.at), snippet: text }));
    if (bytes + b > TALK_MENU_BYTES) break;
    bytes += b;
    n++;
    posts[id] = { topic: r.topic, account: account.name, at: r.at, statusId: r.status_id };
    texts[id] = text;
    if (n >= TALK_MENU_MAX) break;
  }
  return { posts, texts };
}
