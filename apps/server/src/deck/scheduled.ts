/**
 * (a) 정기 심층판 (team-lead 1728 (a), 1949, 2157b; DD 2153; agent-runtime 2146): for a person who turned on
 * notifications.investDecks, the morning edition after their 08:00 report on a morning after a US session, and the
 * pre-open edition an hour before the US open. The server asks the model itself — no agent turn, no lease, no line in a
 * chat — with the menu the invest_report tool's first call gives, checks the answer as the tool's second call would,
 * and starts the deck in the invest thread. Not one of the day's three, not in the usage quota (the person's 11-26
 * decision; the tokens are logged). A model step that gives no deck is tried once more 15 minutes later, unseen; after
 * that a failed card. A build that fails is the card's, as any deck's (one retry, the person's, counted).
 */
import type { InvestDeckCard } from "@pickle/protocol";
import { settingsOf, type Core } from "../core.ts";
import { etDate, kstDay, kstToEpochDay, marketDay, type DayOverride } from "../invest/calendar.ts";
import { dayWords } from "../invest/forecasts.ts";
import { deckMenuData, deckSpecProperties } from "../invest/tools.ts";
import { errInfo } from "../log.ts";
import { deckSnapshot, type Snapshot } from "./data.ts";
import { menuOf, type DeckJobs } from "./job.ts";
import { deck4aOn, editionLabel } from "./series.ts";
import type { DeckSpec } from "./types.ts";
import { DECK_MAX, DECK_MIN, ruleCounts } from "./validate.ts";

export type Edition = "morning" | "preopen";
/** the name's kind words (DD 2153 4): 12월 2일 아침 심층판, 12월 1일 미장 전 심층판 */
export const EDITION_WORDS: Readonly<Record<Edition, string>> = { morning: "아침", preopen: "미장 전" };
/** the morning edition's window: from the 08:00 report to 10:00 KST */
export const MORNING_UNTIL_KST = 10;
/** the pre-open edition starts this long before the US open and not later than PREOPEN_LAST_MS before it */
export const PREOPEN_LEAD_MS = 60 * 60_000;
export const PREOPEN_LAST_MS = 15 * 60_000;
/** one more try, unseen, this long after a model step that gave no deck */
export const SCHEDULED_RETRY_MS = 15 * 60_000;
/** tries per edition and day: the first and the one retry */
export const SCHEDULED_TRIES = 2;
/**
 * model calls per try: the first and four fixes (team-lead 1949 4, real-3: 23, 11, 10 fails in three calls, still going
 * down); the tool's turn keeps its three drafts
 */
export const SCHEDULED_CALLS_MAX = 5;
/** team-lead 1949 4: fixes in a row that leave the fails no fewer end the try there */
export const SCHEDULED_FLAT_MAX = 2;
/**
 * team-lead 1735 1-2 (real-2: the last fix sent the draft back unchanged): an answer that is the draft it was sent is not
 * one of the calls, once a try; a second one is (so six calls at most)
 */
export const SCHEDULED_SAME_FREE = 1;
/** a spec of 24–30 slides is longer than the report's words */
export const SCHEDULED_MAX_TOKENS = 16_000;
export const SCHEDULED_TIMEOUT_MS = 180_000;

/** the card when neither try gave a deck: nothing to retry from, so the person is pointed to the chat */
export const SCHEDULED_FAIL = "이번 정기 심층판은 만들지 못했어요. 채팅에서 말해 주면 새로 만들어요.";

/** the model's instructions: the tool's second call, answered as JSON (the menu's own note is in the user message) */
export const SCHEDULED_NOTE = `You write the person's scheduled deep-dive deck, a PDF of ${DECK_MIN} to ${DECK_MAX} slides, from the menu in the user message, with no one to ask: the server makes the deck from your answer alone. Answer with one JSON object and nothing else, no code fence and no words around it: {"sections": [...], "summary": [...], "slides": [...]}, the fields the schema below gives, each slide with the fields the menu's shapes give for its kind. Follow the menu's note; where it says to call invest_report again, this answer is that call, and it tells the person nothing. edition is the head's words at the right of the tab row.`;
/**
 * the fix call's line, beside the draft and its fails; team-lead 1646 1 (real-5: told to drop its 14, the model sent the
 * deck back unchanged three times under "every slide in place"): a slide a fail drops goes, in English only (DD 1643)
 */
export const SCHEDULED_FIX = `Your draft (draft) failed the server's checks (fails; slide is 1-based). Fix exactly what each names and send the whole deck again as one JSON object, every slide in place, except a slide a fail tells you to drop: leave that slide out and keep the rest in order. The deck keeps hero first and only once, disclaimer last with playbook false, ${DECK_MIN} to ${DECK_MAX} slides, any slide you add before the disclaimer and none a second copy of a drawn slide.`;

/** the next fix's first line when the answer was the draft it was sent (DD 1944's words) */
export const SCHEDULED_SAME = "Your answer was the draft unchanged. Change each place the fails name, and only those.";

/** a draft's key: the same deck whatever its keys' order */
export function draftKey(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
}

/** kv `invest:deck_edition:<edition>` (per person, as schedules.ts's sys:briefing_try): the day's tries */
interface EditionTry {
  day: string;
  /** tries started that day */
  n: number;
  state: "running" | "failed" | "done";
  /** when the latest try started */
  at: number;
  /**
   * the latest try's model calls, a record (ask's loop makes five at most, six with an unchanged answer; a restart starts
   * a new try, two a day)
   */
  calls: number;
  /** when the next try may start */
  next: number | null;
  deckId?: string;
  /** how it ended: a deck started, a failed card, no data for a deck, a server that cannot draw one */
  end?: "started" | "failed" | "no_data" | "no_env";
}

const tryKey = (e: Edition) => `invest:deck_edition:${e}`;

/** the edition whose window holds `now`, its day (KST) and when the window closes; null between windows */
export function editionAt(now: number, ov?: DayOverride): { edition: Edition; day: string; until: number } | null {
  const day = kstDay(now);
  const from = kstToEpochDay(day, 8, 0);
  const until = kstToEpochDay(day, MORNING_UNTIL_KST, 0);
  if (now >= from && now < until) {
    // DD 2153 2 (가): a morning after a US session (KST Tue–Sat); none after a US holiday
    const night = marketDay("US", etDate(from), ov);
    return night.kind === "open" ? { edition: "morning", day, until } : null;
  }
  // an hour before the US open (21:30 KST in daylight time, 22:30 otherwise); none on a US holiday or weekend
  const us = marketDay("US", etDate(now), ov);
  if (us.kind !== "open") return null;
  const open = us.session.open;
  return now >= open - PREOPEN_LEAD_MS && now < open - PREOPEN_LAST_MS ? { edition: "preopen", day, until: open - PREOPEN_LAST_MS } : null;
}

/** the name (DD 2153 4): `<날> <종류> 심층판` */
export const scheduledName = (edition: Edition, day: string, now: number) => `${dayWords(day, now)} ${EDITION_WORDS[edition]} 심층판`;

/** the model's answer as an object: the JSON alone, a fence around it tolerated; null when there is none */
export function parseSpec(text: string): Record<string, unknown> | null {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    const v = JSON.parse(text.slice(a, b + 1)) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export interface ScheduledDeps {
  decks: DeckJobs;
  /** the person's invest thread (made when there is none) */
  thread(userId: string): string;
  /** the card's row in the invest thread: unread and on top, no banner, no push */
  post(userId: string, card: InvestDeckCard, record: string, title: string): { threadId: string; messageId: string };
  /** the pre-open edition's push once it is ready (team-lead 1949: the card row's thread and message) */
  ready(userId: string, title: string, at: { threadId: string; messageId: string; deckId: string }): void;
  dayOverride(userId: string): DayOverride;
}

export class ScheduledDecks {
  private running: Promise<number> | null = null;

  constructor(
    private core: Core,
    private o: ScheduledDeps,
  ) {}

  /** one beat: each person whose edition is due (one run at a time; a try's model calls take minutes) */
  run(now = this.core.now()): Promise<number> {
    if (this.running) return this.running;
    this.running = this.due(now).finally(() => (this.running = null));
    return this.running;
  }

  /** the run in progress, for the hub's stop */
  idle(): Promise<unknown> {
    return this.running?.catch(() => undefined) ?? Promise.resolve();
  }

  /** the people with the switch on and invest settings */
  private people(): string[] {
    const rows = this.core.db.sql
      .query(`SELECT u.id FROM users u JOIN invest_settings s ON s.user_id = u.id WHERE u.settings_json LIKE '%"investDecks":true%' ORDER BY u.id`)
      .all() as { id: string }[];
    return rows.map((r) => r.id).filter((id) => {
      const u = this.core.db.userById(id);
      return !!u && settingsOf(u).notifications.investDecks;
    });
  }

  private async due(now: number): Promise<number> {
    const { core } = this;
    if (!core.cfg.invest.sources) return 0;
    let n = 0;
    for (const userId of this.people()) {
      // a person after another's model calls is looked at on the clock's time, not the beat's
      const t = Math.max(now, core.now());
      const at = editionAt(t, this.o.dayOverride(userId));
      if (!at) continue;
      // the morning edition comes after the person's 08:00 report (its push is the morning's one: DD 2016 §4)
      if (at.edition === "morning" && !reportSent(core, userId, at.day)) continue;
      try {
        if (await this.one(userId, at, t)) n++;
      } catch (err) {
        core.log.error("invest scheduled deck failed", { user: userId, edition: at.edition, err: errInfo(err) });
      }
    }
    return n;
  }

  private read(userId: string, e: Edition): EditionTry | null {
    try {
      const v = JSON.parse(this.core.db.kvGet(userId, tryKey(e)) ?? "null") as EditionTry | null;
      return v && typeof v === "object" && typeof v.day === "string" ? v : null;
    } catch {
      return null;
    }
  }

  private write(userId: string, e: Edition, t: EditionTry): void {
    this.core.db.kvSet(userId, tryKey(e), JSON.stringify(t), this.core.now());
  }

  /** one person's edition: a try when one is due; true when a deck started */
  private async one(userId: string, at: { edition: Edition; day: string; until: number }, now: number): Promise<boolean> {
    const { core } = this;
    let t = this.read(userId, at.edition);
    if (!t || t.day !== at.day) t = { day: at.day, n: 0, state: "failed", at: 0, calls: 0, next: null };
    if (t.state === "done") return false;
    // a `running` mark is never this process's own try: run() hands a beat the run in progress, so one() never overlaps
    // itself. A restart (or a try that threw) ended that try: it failed, and the retry is 15 minutes after it started
    if (t.state === "running") {
      t = { ...t, state: "failed", next: t.at + SCHEDULED_RETRY_MS };
      this.write(userId, at.edition, t);
      // that was the retry, or the retry would fall past the window: the failed card now
      if (t.n >= SCHEDULED_TRIES || t.next! >= at.until) return this.failCard(userId, at, t, null);
    }
    if (t.next !== null && now < t.next) return false;
    const block = core.deps.llm?.chat ? this.o.decks.scheduledBlock(userId) : "env";
    // the person's own deck first: the next beat looks again
    if (block === "making") return false;
    // a server that cannot draw a deck (no font, no Chrome) or ask for one (no model): no card, nothing to retry
    if (block === "env") {
      this.write(userId, at.edition, { ...t, state: "done", end: "no_env" });
      return false;
    }
    const n = t.n + 1;
    t = { day: at.day, n, state: "running", at: now, calls: 0, next: null };
    this.write(userId, at.edition, t);
    const got = await deckSnapshot(core, userId, "daily", undefined, now);
    if (!got.ok) {
      this.write(userId, at.edition, { ...t, state: "done", end: "no_data" });
      return false;
    }
    const name = scheduledName(at.edition, at.day, now);
    const snap: Snapshot = { ...got.snap, name, data: { ...got.snap.data, title: name, edition: editionLabel(now, now, at.edition) } };
    const spec = await this.ask(userId, at.edition, t, snap);
    if (spec) {
      const threadId = this.o.thread(userId);
      const ready = at.edition === "preopen" ? (where: { threadId: string; messageId: string; deckId: string }) => this.o.ready(userId, `${name}이 나왔어요`, where) : undefined;
      const deckId = this.o.decks.startScheduled({ userId, threadId, snap, spec, post: (card) => this.o.post(userId, card, record(name, card.deckId), name), ...(ready ? { onReady: ready } : {}) });
      if (deckId) {
        this.write(userId, at.edition, { ...this.read(userId, at.edition)!, state: "done", end: "started", deckId });
        return true;
      }
    }
    // no deck from this try: once more in 15 minutes inside the window, else the failed card
    const next = core.now() + SCHEDULED_RETRY_MS;
    const last = this.read(userId, at.edition) ?? t;
    if (n >= SCHEDULED_TRIES || next >= at.until) return this.failCard(userId, at, last, snap);
    this.write(userId, at.edition, { ...last, state: "failed", next });
    return false;
  }

  /** neither try gave a deck: the failed card (DD 2153 4), no push (DD 2153 3); its foot is the day's data's */
  private async failCard(userId: string, at: { edition: Edition; day: string }, t: EditionTry, snap: Snapshot | null): Promise<boolean> {
    const now = this.core.now();
    const name = scheduledName(at.edition, at.day, now);
    const got = snap ? null : await deckSnapshot(this.core, userId, "daily", undefined, now);
    const base: Snapshot = snap ?? (got?.ok ? got.snap : { data: { title: name, asOf: now, generatedAt: now, figures: {}, sources: {}, captures: {} }, kinds: [], name, asOfDay: at.day, foot: "", charts: [] });
    const deckId = this.o.decks.failScheduled({ userId, threadId: this.o.thread(userId), snap: { ...base, name }, sentence: SCHEDULED_FAIL, post: (card) => this.o.post(userId, card, record(name, card.deckId, false), name) });
    this.write(userId, at.edition, { ...t, state: "done", end: "failed", deckId });
    return false;
  }

  /**
   * the model step: SCHEDULED_CALLS_MAX calls at most (SCHEDULED_SAME_FREE more for an answer that was its draft unchanged),
   * each recorded on the try's mark first, ending early after SCHEDULED_FLAT_MAX fixes in a row with no fewer fails (an
   * answer that is no JSON is one); a spec that passes, or null
   */
  private async ask(userId: string, e: Edition, t: EditionTry, snap: Snapshot): Promise<DeckSpec | null> {
    const { core } = this;
    const chat = core.deps.llm?.chat;
    if (!chat) return null;
    const four = deck4aOn(core);
    const system = `${SCHEDULED_NOTE}\nSchema: ${JSON.stringify({ type: "object", properties: deckSpecProperties(four, snap.kinds.includes("talk")), required: ["sections", "summary", "slides"] })}`;
    const base = { ...deckMenuData(menuOf("daily", snap), four), edition: snap.data.edition };
    const me = core.db.userById(userId);
    // keys: the draft as the model wrote it and as it was sent (the checks take a takeaway's period off in place)
    let fix: { draft: unknown; fails: { slide?: number; rule: string; what: string }[]; keys: string[]; same: boolean } | null = null;
    let free = SCHEDULED_SAME_FREE;
    // the fails of the last draft the checks read, and the fixes in a row since that cut none
    let last: number | null = null;
    let flat = 0;
    let stop: "calls" | "flat" = "calls";
    for (let left = SCHEDULED_CALLS_MAX; left > 0; ) {
      left--;
      const cur = this.read(userId, e) ?? t;
      this.write(userId, e, { ...cur, calls: cur.calls + 1 });
      let text = "";
      let tokens = 0;
      try {
        const user = JSON.stringify(fix ? { ...base, draft: fix.draft, fails: fix.fails, fix: fix.same ? `${SCHEDULED_SAME} ${SCHEDULED_FIX}` : SCHEDULED_FIX } : base);
        for await (const d of chat({ system, user, maxTokens: SCHEDULED_MAX_TOKENS, temperature: 0.3, signal: AbortSignal.timeout(SCHEDULED_TIMEOUT_MS), onUsage: (n) => (tokens = n) })) text += d;
      } catch (err) {
        core.log.warn("invest scheduled deck words failed", { edition: e, err: errInfo(err) });
        continue;
      } finally {
        // not counted against the daily quota (the person's decision 11-26); logged for the record, no text
        if (tokens) core.log.info("invest scheduled deck words", { edition: e, tokens });
      }
      const spec = parseSpec(text);
      if (!spec) {
        if (fix) flat++;
        fix = { draft: null, fails: [{ rule: "schema", what: "답이 JSON 객체 하나가 아니에요" }], keys: [], same: false };
        if (flat >= SCHEDULED_FLAT_MAX) {
          stop = "flat";
          break;
        }
        continue;
      }
      const key = draftKey(spec);
      const fails = this.o.decks.scheduledFails(spec, snap, me ? [me.display_name] : []);
      if (!fails.length) return spec as unknown as DeckSpec;
      const same: boolean = fix !== null && fix.keys.includes(key);
      if (same && free > 0) {
        free--;
        left++;
      } else if (last !== null) flat = fails.length < last ? 0 : flat + 1;
      last = fails.length;
      fix = { draft: spec, fails, keys: [key, draftKey(spec)], same };
      if (flat >= SCHEDULED_FLAT_MAX) {
        stop = "flat";
        break;
      }
    }
    // team-lead 1137 4 (real-1: the last try's fails were nowhere): why the try ends with no deck, in one line — the rule
    // ids of the last fails it got, counted (ruleCounts: the code's ids only), never the model's words, a name or a value;
    // and why it stopped: the calls ran out, or the fixes stopped cutting the fails (team-lead 1949 4)
    core.log.warn("invest scheduled deck refused", { edition: e, rules: fix ? ruleCounts(fix.fails) : "none", stop });
    return null;
  }
}

/** the person's 08:00 report of `day` is in their thread */
function reportSent(core: Core, userId: string, day: string): boolean {
  return !!core.db.sql.query("SELECT 1 FROM invest_reports WHERE user_id = $u AND day = $d AND state = 'sent'").get({ u: userId, d: day });
}

/** the model's line for the card's row (DD 2153 4): what the server made, with its id */
const record = (name: string, deckId: string, made = true) => (made ? `[투자 기록] ${name}을 만들었어요(${deckId})` : `[투자 기록] ${name}을 만들지 못했어요(${deckId})`);
