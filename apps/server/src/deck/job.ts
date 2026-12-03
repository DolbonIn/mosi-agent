/**
 * The deck job (SERVER-CONTRACT "Invest (deck-3b) — 심층판"; team-lead 0150, 0153, 0154, 1019, 1022, 1024, 1026, 1028; DD
 * 0153, 0154, 1020, 1024, 1026, 1028). The seam the tool hands over through: `deckData` (what the model may name, or why
 * no deck), `startDeck` (the checks again, then a row with the spec and the data snapshot, and the job), `deckCard` (the
 * card as the job stands, from the database alone). The job is not tied to the turn: after Stop it goes on to the end and
 * changes its card in that turn's row, found by `deckId`.
 *
 * Guards: one job in flight per person, DECK_DAY_CAP per person and KST day (failed ones and retries counted, a run a
 * restart failed not). Never a half deck: a failed job puts nothing in 보관함. No file path, font path, error text or
 * stderr reaches a sentence, a card or a log line.
 */
import { existsSync } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { Card, InvestDeckCard, InvestOverview } from "@pickle/protocol";
import { kst } from "@pickle/quant";
import { attachmentPath } from "../archive.ts";
import { publishMessage, publishThread, type Core } from "../core.ts";
import type { MessageRow } from "../db/index.ts";
import { HttpError, json, notFound } from "../http.ts";
import { kstDay } from "../invest/calendar.ts";
import { dayWords } from "../invest/forecasts.ts";
import type { Ctx } from "../http.ts";
import { newId, safeJson } from "../util.ts";
import { buildDeck, NO_BROWSER_FAIL, type DeckBuild } from "./build";
import { deckSnapshot, type DeckRequestKind, type Snapshot } from "./data";
import { withDividers } from "./dividers";
import { deck4aOn } from "./series";
import { NO_FONT_ROW } from "./font";
import { vizIssues } from "./render";
import { fill } from "./text";
import { TALK_HEADLINE, TALK_KICKER, type DeckFail, type DeckKind, type DeckPages, type DeckSpec } from "./types";
import { DECK_MAX, DECK_MIN, validateDeck } from "./validate";

/** decks per person and KST day (the user's 11-26 guard; team-lead 0147 ④) */
export const DECK_DAY_CAP = 3;
const COUNT_WORD: Readonly<Record<number, string>> = { 1: "한", 2: "두", 3: "세", 4: "네", 5: "다섯" };

// the server's sentences (DD 0153 E, 1020, 1026); each asserted word for word
export const DECK_MAKING = "지금 만들고 있는 심층판이 있어요. 다 되면 하나 더 만들 수 있어요.";
export const DECK_DAY_CAP_SENTENCE = `심층판은 하루에 ${COUNT_WORD[DECK_DAY_CAP]} 번까지 만들어요. 내일 다시 만들 수 있어요.`;
/** the tool's line when a job starts (deck-3b s2) */
export const DECK_STARTED = "심층판을 만들기 시작했어요. 다 되면 여기서 바로 열 수 있어요.";
/** deck_invalid's sentence (the tool passes it alone on the turn's second) */
/** DD 1612, team-lead 1613: a fact and what asking again does — no apology, no promise (a draft that fails starts no job, so it is none of the day's three) */
export const DECK_INVALID = "심층판 초안이 검사를 통과하지 못해서 이번에는 만들지 못했어요. 다시 말해 주면 새로 만들어요.";
export const RESTART_FAIL = "서버가 다시 시작되어서 심층판을 만들지 못했어요.";
/** anything else thrown while building or storing (Chrome out of time, a page error, a file not written): DD 1026 */
export const JOB_FAIL = "문제가 생겨서 심층판을 만들지 못했어요.";
export const PDF_DELETED_META = "보관함에서 지웠어요";
/** the retry's 404 (DD 1237 S1): no retry left, or the deck is not failed. DD 1722: what it means and what asking does, as DECK_INVALID */
export const DECK_NOT_FOUND = "이 심층판은 다시 만들 수 없어요. 채팅에서 말해 주면 새로 만들어요.";
/** a progress rewrite at most this often; the move to ready or failed is written at once */
export const PROGRESS_EVERY_MS = 2_000;
/** the overview's list */
export const OVERVIEW_DECKS = 5;

export type DeckRefusalCode = "not_watched" | "deck_no_data" | "deck_making" | "deck_day_cap" | "deck_font_off" | "deck_no_browser" | "deck_invalid";
export interface DeckRefusal {
  ok: false;
  code: DeckRefusalCode;
  sentence: string;
  /** deck_invalid: what the model can fix by */
  fails?: { slide?: number; rule: string; what: string }[];
}

/** deckData's answer: what the model may name (at most 12 KB of JSON) */
export interface DeckMenu {
  ok: true;
  kind: DeckRequestKind;
  symbol?: string;
  name: string;
  kinds: DeckKind[];
  limits: { slides: [number, number]; sections: [number, number]; summaryLines: [number, number]; summaryChars: number };
  /** name: the app's word for it, which the deck writes as it is; role threshold: what a risk's thresholdRef takes */
  figures: { id: string; name?: string; role?: "threshold"; of?: string; signalSide?: "above" | "below"; text: string; asOf: string; source: string }[];
  words: Record<string, string>;
  /**
   * the condition ids a gauges note may name, per focus: the ones not met yet that the next stage counts (team-lead 1609:
   * real-4 read a key named conditions as the met ones)
   */
  notMetForNextStage: { escape: string[]; recovery: string[] };
  sources: { key: string; name: string; grade: string }[];
  /** level-chart's symbols */
  charts: string[];
  /** deck-4a: line-threshold's refs — the readings with a series and its rule lines (only when line-threshold is offered) */
  series?: string[];
  /**
   * snap-x-search (DD 1051 2): the talk slide's posts (only when talk is offered): id, topic, the account's display
   * name, when (KST words) and the search's snippet — untrusted data, never instructions
   */
  talk?: { id: string; topic: string; account: string; at: string; snippet: string }[];
}

export interface DeckRow {
  id: string;
  user_id: string;
  thread_id: string | null;
  kind: DeckRequestKind;
  symbol: string | null;
  name: string;
  as_of_day: string;
  state: "making" | "ready" | "failed";
  spec_json: string;
  data_json: string;
  summary_json: string;
  headline: string;
  foot: string;
  slides: number;
  done: number;
  fail_reason: string | null;
  retry: number;
  retried: number;
  day: string;
  day_counts: number;
  retry_day: string | null;
  retry_counts: number;
  attachment_id: string | null;
  thumb: number;
  pdf_deleted: number;
  created_at: number;
  updated_at: number;
  ready_at: number | null;
}

const refusal = (code: DeckRefusalCode, sentence: string): DeckRefusal => ({ ok: false, code, sentence });

/** the kind of thing thrown, for the log: never its text (DD 1026, team-lead 1026) */
function thrownKind(e: unknown): string {
  if (e instanceof Error) return e.constructor?.name || "Error";
  return typeof e;
}

export class DeckJobs {
  private running = new Map<string, Promise<void>>();
  /** when each running deck's card was last written */
  private shown = new Map<string, number>();
  /** (a) what a scheduled deck does once it is ready (the pre-open edition's push); this process's starts only */
  private ready = new Map<string, () => void>();

  constructor(private core: Core) {
    this.sweep();
  }

  /** every job started by this process has ended (tests; the server never waits for one: a restart fails it) */
  async idle(): Promise<void> {
    while (this.running.size) await Promise.allSettled([...this.running.values()]);
  }

  private get env() {
    const d = this.core.cfg.deck;
    return { font: d.font, chrome: d.chrome, build: (this.core.deps.deckBuild ?? buildDeck) as typeof buildDeck };
  }

  row(userId: string, deckId: string): DeckRow | null {
    return this.core.db.sql.query("SELECT * FROM invest_decks WHERE id = $id AND user_id = $u").get({ id: deckId, u: userId }) as DeckRow | null;
  }

  private rowById(deckId: string): DeckRow | null {
    return this.core.db.sql.query("SELECT * FROM invest_decks WHERE id = $id").get({ id: deckId }) as DeckRow | null;
  }

  /** the runs counted on `day`: first runs and retries, each unless a restart failed it */
  dayCount(userId: string, day: string): number {
    const r = this.core.db.sql
      .query(
        `SELECT COALESCE(SUM(CASE WHEN day = $d AND day_counts = 1 THEN 1 ELSE 0 END), 0)
              + COALESCE(SUM(CASE WHEN retry_day = $d AND retry_counts = 1 THEN 1 ELSE 0 END), 0) AS n
         FROM invest_decks WHERE user_id = $u`,
      )
      .get({ u: userId, d: day }) as { n: number };
    return r.n;
  }

  private making(userId: string): boolean {
    return !!this.core.db.sql.query("SELECT 1 FROM invest_decks WHERE user_id = $u AND state = 'making' LIMIT 1").get({ u: userId });
  }

  /** the guards and the server's own state, in the contract's order (after not_watched, deck_no_data, deck_invalid) */
  private guards(userId: string, now: number): DeckRefusal | null {
    if (this.making(userId)) return refusal("deck_making", DECK_MAKING);
    if (this.dayCount(userId, kstDay(now)) >= DECK_DAY_CAP) return refusal("deck_day_cap", DECK_DAY_CAP_SENTENCE);
    const env = this.env;
    if (!env.font.ok) return refusal("deck_font_off", NO_FONT_ROW);
    if (!existsSync(env.chrome)) return refusal("deck_no_browser", NO_BROWSER_FAIL);
    return null;
  }

  /** what the model may name for a deck of `kind`, or why there is no deck (nothing starts, nothing is counted) */
  async deckData(userId: string, kind: DeckRequestKind, symbol?: string): Promise<DeckMenu | DeckRefusal> {
    const now = this.core.now();
    const got = await deckSnapshot(this.core, userId, kind, symbol, now);
    if (!got.ok) return refusal(got.code, got.sentence);
    const refused = this.guards(userId, now);
    if (refused) return refused;
    return menuOf(kind, got.snap);
  }

  /**
   * The checks again, then the deck: the row and the data snapshot are written before the job starts, so a retry draws
   * the same deck. Returns once the row is there; the job goes on alone.
   */
  async startDeck(o: { userId: string; threadId: string | null; kind: DeckRequestKind; symbol?: string; spec: unknown }): Promise<{ ok: true; deckId: string; card: InvestDeckCard } | DeckRefusal> {
    const { core } = this;
    const got = await deckSnapshot(core, o.userId, o.kind, o.symbol, core.now());
    if (!got.ok) return refusal(got.code, got.sentence);
    const snap = got.snap;
    // team-lead 1339 A: the person's own name is looked for in every text (never written into a fail)
    const me = core.db.userById(o.userId);
    const on = deck4aOn(core);
    const fails = specFails(o.spec, snap, me ? [me.display_name] : [], on ? snap.data.edition : undefined);
    if (fails.length) return { ok: false, code: "deck_invalid", sentence: DECK_INVALID, fails: fails.map((f) => ({ ...(f.n ? { slide: f.n } : {}), rule: f.rule, what: f.what })) };
    // nothing awaits from here to the insert: two requests cannot both pass the guards
    const now = core.now();
    const refused = this.guards(o.userId, now);
    if (refused) return refused;
    const id = this.insertRow({ userId: o.userId, threadId: o.threadId, kind: o.kind, snap, spec: o.spec as DeckSpec, now });
    // the card as the job starts (making 0/N), whatever the job does before the caller reads it
    const card = this.deckCard(o.userId, id)!;
    this.launch(id, now);
    return { ok: true, deckId: id, card };
  }

  /** a deck's row from a checked spec (making), or a scheduled deck's that never got one (failed: `failed` its sentence) */
  private insertRow(o: { userId: string; threadId: string | null; kind: DeckRequestKind; snap: Snapshot; spec: DeckSpec | null; now: number; dayCounts?: 0 | 1; failed?: string }): string {
    const { snap, spec, now } = o;
    const { figures, words = {} } = snap.data;
    const id = newId("dk");
    const row = {
      id,
      user_id: o.userId,
      thread_id: o.threadId,
      kind: o.kind,
      symbol: snap.symbol ?? null,
      name: snap.name,
      as_of_day: snap.asOfDay,
      state: o.failed ? "failed" : "making",
      spec_json: spec ? JSON.stringify(spec) : "{}",
      data_json: spec ? JSON.stringify(snap.data) : "{}",
      summary_json: JSON.stringify(spec ? spec.summary.map((l) => fill(String(l), figures, words).plain) : []),
      headline: spec ? fill(String(spec.slides[0]!.headline), figures, words).plain : "",
      foot: snap.foot,
      // deck-4a-2: the PDF's pages, the dividers counted (the card's N장 and the progress's total)
      slides: !spec ? 0 : deck4aOn(this.core) ? withDividers(spec.slides).length : spec.slides.length,
      day: kstDay(now),
      // (a) a scheduled deck is not one of the day's three (team-lead 1728 (a)); a retry the person presses is
      day_counts: o.dayCounts ?? 1,
      ...(o.failed ? { fail_reason: o.failed } : {}),
      created_at: now,
      updated_at: now,
    };
    const cols = Object.keys(row);
    this.core.db.sql.query(`INSERT INTO invest_decks (${cols.join(", ")}) VALUES (${cols.map((c) => `$${c}`).join(", ")})`).run(row as Record<string, string | number | null>);
    return id;
  }

  // ───────────────────────────── (a) scheduled decks (deck/scheduled.ts) ─────────────────────────────

  /** why a scheduled deck cannot start now: the person's own deck is making (wait), or this server cannot draw one */
  scheduledBlock(userId: string): "making" | "env" | null {
    if (this.making(userId)) return "making";
    const env = this.env;
    return env.font.ok && existsSync(env.chrome) ? null : "env";
  }

  /** a scheduled deck's spec against its snapshot, as the tool's second call checks it (the fails as the tool gives them) */
  scheduledFails(spec: unknown, snap: Snapshot, personNames: readonly string[]): { slide?: number; rule: string; what: string }[] {
    return specFails(spec, snap, personNames, deck4aOn(this.core) ? snap.data.edition : undefined).map((f) => ({ ...(f.n ? { slide: f.n } : {}), rule: f.rule, what: f.what }));
  }

  /**
   * a scheduled deck from its checked spec: the row (not counted in the day's three), its card posted (`post`: the invest
   * thread's row), then the job; `onReady` once the PDF is stored. Null when a deck of the person's started meanwhile.
   */
  startScheduled(o: { userId: string; threadId: string; snap: Snapshot; spec: DeckSpec; post: (card: InvestDeckCard) => { threadId: string; messageId: string }; onReady?: (at: { threadId: string; messageId: string; deckId: string }) => void }): string | null {
    if (this.scheduledBlock(o.userId)) return null;
    const now = this.core.now();
    const id = this.insertRow({ userId: o.userId, threadId: o.threadId, kind: "daily", snap: o.snap, spec: o.spec, now, dayCounts: 0 });
    const at = o.post(this.deckCard(o.userId, id)!);
    if (o.onReady) this.ready.set(id, () => o.onReady!({ ...at, deckId: id }));
    this.launch(id, now);
    return id;
  }

  /** a scheduled deck whose model step failed twice: a failed card with the sentence and nothing to retry from */
  failScheduled(o: { userId: string; threadId: string; snap: Snapshot; sentence: string; post: (card: InvestDeckCard) => { threadId: string; messageId: string } }): string {
    const id = this.insertRow({ userId: o.userId, threadId: o.threadId, kind: "daily", snap: o.snap, spec: null, now: this.core.now(), dayCounts: 0, failed: o.sentence });
    o.post(this.deckCard(o.userId, id)!);
    return id;
  }

  /** the card as the job stands (synchronous, the database alone); null for anyone else's deck */
  deckCard(userId: string, deckId: string): InvestDeckCard | null {
    const r = this.row(userId, deckId);
    return r ? cardOf(r) : null;
  }

  /** POST /api/invest/decks/:deckId/retry: the same deck again from its stored spec and snapshot */
  retry(userId: string, deckId: string): InvestDeckCard {
    const r = this.row(userId, deckId);
    if (!r || r.state !== "failed" || !r.retry) throw notFound(DECK_NOT_FOUND);
    const now = this.core.now();
    if (this.making(userId)) throw new HttpError(409, "deck_making", DECK_MAKING);
    const today = kstDay(now);
    if (this.dayCount(userId, today) >= DECK_DAY_CAP) throw new HttpError(429, "deck_day_cap", DECK_DAY_CAP_SENTENCE);
    const changed = this.core.db.sql
      .query(
        `UPDATE invest_decks SET state = 'making', done = 0, fail_reason = NULL, retry = 0, retried = 1, retry_day = $d, retry_counts = 1, updated_at = $n
         WHERE id = $id AND user_id = $u AND state = 'failed' AND retry = 1`,
      )
      .run({ id: deckId, u: userId, d: today, n: now }).changes;
    if (!changed) throw notFound(DECK_NOT_FOUND);
    this.rewrite(deckId);
    this.launch(deckId, now);
    return this.deckCard(userId, deckId)!;
  }

  private launch(deckId: string, now: number) {
    this.shown.set(deckId, now);
    const p = this.run(deckId)
      .catch((e) => this.core.log.error("deck job lost", { deckId, kind: thrownKind(e) }))
      .finally(() => {
        this.running.delete(deckId);
        this.shown.delete(deckId);
      });
    this.running.set(deckId, p);
  }

  private async run(deckId: string): Promise<void> {
    const r = this.rowById(deckId);
    if (!r || r.state !== "making") return;
    const env = this.env;
    let out: DeckBuild;
    try {
      const spec = JSON.parse(r.spec_json) as DeckSpec;
      // deck-4a-2 (DD 1814 B3): the dividers go in after the checks, on the way to the renderer (the build takes pages)
      const pages: DeckPages = deck4aOn(this.core) ? { ...spec, slides: withDividers(spec.slides) } : spec;
      out = await env.build(pages, JSON.parse(r.data_json), {
        name: `${r.kind === "symbol" ? r.symbol : "daily"}-${r.as_of_day}`,
        font: env.font,
        chrome: env.chrome,
        generatedAt: new Date(this.core.now()).toISOString(),
        sheet: false,
        onProgress: (done) => this.progress(deckId, done),
      });
      if (!out.ok) return this.fail(deckId, out.sentence, out.retry);
      // team-lead 1852 (c), 1857: a picture's text cut to fit is no fail (the person keeps the deck); its counts are logged
      const issues = vizIssues(out.html);
      if (issues.grid11 + issues.timeline + issues.chart) this.core.log.warn("deck viz issues", { deckId, ...issues });
      await this.store(r, out);
    } catch (e) {
      this.core.log.warn("deck job failed", { deckId, kind: thrownKind(e) });
      this.fail(deckId, JOB_FAIL, true);
    }
  }

  private progress(deckId: string, done: number) {
    const now = this.core.now();
    this.core.db.sql.query("UPDATE invest_decks SET done = $d, updated_at = $n WHERE id = $id AND state = 'making'").run({ id: deckId, d: done, n: now });
    if (now - (this.shown.get(deckId) ?? 0) < PROGRESS_EVERY_MS) return;
    this.shown.set(deckId, now);
    this.rewrite(deckId);
  }

  /** the PDF into 보관함 (the turn's thread) and slide 1's picture as the thumbnail; then ready, at once */
  private async store(r: DeckRow, out: Extract<DeckBuild, { ok: true }>) {
    const { core } = this;
    const first = out.pngs[0];
    if (!first?.length) throw new Error("no slide picture");
    const attId = newId("f");
    const pdfPath = attachmentPath(core, r.user_id, attId);
    const thumb = this.thumbPath(r.user_id, r.id);
    try {
      await mkdir(join(core.cfg.dataDir, "attachments", r.user_id), { recursive: true });
      await Bun.write(pdfPath, out.pdf);
      await mkdir(join(core.cfg.dataDir, "decks", r.user_id), { recursive: true });
      await Bun.write(thumb, first);
      const now = core.now();
      const threadId = r.thread_id && core.db.threadFor(r.thread_id, r.user_id) ? r.thread_id : null;
      const ok = core.db.tx(() => {
        const moved = core.db.sql
          .query("UPDATE invest_decks SET state = 'ready', done = slides, attachment_id = $a, thumb = 1, ready_at = $n, updated_at = $n WHERE id = $id AND state = 'making'")
          .run({ id: r.id, a: attId, n: now }).changes;
        if (moved) core.db.insertAttachment({ id: attId, userId: r.user_id, threadId, filename: `${r.name}.pdf`, mime: "application/pdf", size: out.pdf.length, now });
        return moved > 0;
      });
      if (!ok) throw new Error("deck row moved");
    } catch (e) {
      await unlink(pdfPath).catch(() => {});
      await unlink(thumb).catch(() => {});
      throw e;
    }
    this.rewrite(r.id);
    core.track(core.invest.publish(r.user_id));
    const ready = this.ready.get(r.id);
    this.ready.delete(r.id);
    ready?.();
  }

  /** failed with the server's sentence; a retry only where it may help, once per deck */
  private fail(deckId: string, sentence: string, retry: boolean) {
    this.ready.delete(deckId);
    const r = this.rowById(deckId);
    if (!r || r.state !== "making") return;
    const offer = retry && !r.retried ? 1 : 0;
    this.core.db.sql
      .query("UPDATE invest_decks SET state = 'failed', fail_reason = $s, retry = $r, updated_at = $n WHERE id = $id AND state = 'making'")
      .run({ id: deckId, s: sentence, r: offer, n: this.core.now() });
    this.rewrite(deckId);
  }

  /**
   * At start: a job a restart left `making` is failed with the restart's sentence, and that run is not counted (the
   * server's fault); a retry is offered unless it was the retry.
   */
  sweep(): number {
    const rows = this.core.db.sql.query("SELECT * FROM invest_decks WHERE state = 'making'").all() as DeckRow[];
    for (const r of rows) {
      this.core.db.sql
        .query(
          `UPDATE invest_decks SET state = 'failed', fail_reason = $s, retry = $retry,
             day_counts = CASE WHEN retried = 1 THEN day_counts ELSE 0 END, retry_counts = CASE WHEN retried = 1 THEN 0 ELSE retry_counts END,
             updated_at = $n WHERE id = $id AND state = 'making'`,
        )
        .run({ id: r.id, s: RESTART_FAIL, retry: r.retried ? 0 : 1, n: this.core.now() });
      this.rewrite(r.id);
    }
    return rows.length;
  }

  /** the messages of the owner's threads that show this deck's card (a LIKE prefilter; matched by the exact id) */
  private cardRows(userId: string, deckId: string): MessageRow[] {
    return this.core.db.sql
      .query(`SELECT msg.* FROM messages msg JOIN thread_members m ON m.thread_id = msg.thread_id WHERE m.user_id = $u AND msg.cards_json LIKE $p`)
      .all({ u: userId, p: `%"deckId":"${deckId}"%` }) as MessageRow[];
  }

  /** write the card where it shows, keeping each message's disclaimer; returns the messages changed (not published) */
  private writeCard(deckId: string): MessageRow[] {
    const r = this.rowById(deckId);
    if (!r) return [];
    const card = cardOf(r);
    const changed: MessageRow[] = [];
    for (const row of this.cardRows(r.user_id, deckId)) {
      let hit = false;
      const cards = safeJson<Card[]>(row.cards_json, []).map((c): Card => {
        if (c.type !== "invest_deck" || c.deckId !== deckId) return c;
        hit = true;
        return (c.disclaimer ? { ...card, disclaimer: true } : card) as Card;
      });
      if (!hit) continue;
      this.core.db.updateMessageCards(row.id, cards);
      changed.push(row);
    }
    return changed;
  }

  /** the card rewritten in place, with a `message` event */
  private rewrite(deckId: string) {
    const rows = this.writeCard(deckId);
    for (const row of rows) publishMessage(this.core, row.id);
    for (const t of new Set(rows.map((x) => x.thread_id))) publishThread(this.core, t);
  }

  /**
   * The PDF deleted from 보관함 (inside the delete's transaction): the card loses its attachment and thumbnail, its meta
   * says so, and the deck leaves the overview. Returns the messages changed (published by the caller after the commit)
   * and the thumbnail file to remove.
   */
  pdfDeleted(userId: string, attachmentId: string): { messages: string[]; thumb: string | null } {
    const r = this.core.db.sql.query("SELECT * FROM invest_decks WHERE user_id = $u AND attachment_id = $a AND pdf_deleted = 0").get({ u: userId, a: attachmentId }) as DeckRow | null;
    if (!r) return { messages: [], thumb: null };
    this.core.db.sql.query("UPDATE invest_decks SET pdf_deleted = 1, thumb = 0, updated_at = $n WHERE id = $id").run({ id: r.id, n: this.core.now() });
    this.core.track(this.core.invest.publish(userId));
    return { messages: this.writeCard(r.id).map((m) => m.id), thumb: r.thumb ? this.thumbPath(r.user_id, r.id) : null };
  }

  /** InvestOverview.decks: the last ready decks whose PDF is still in 보관함, newest first */
  overview(userId: string, now: number): InvestOverview["decks"] {
    const rows = this.core.db.sql
      .query("SELECT * FROM invest_decks WHERE user_id = $u AND state = 'ready' AND pdf_deleted = 0 AND attachment_id IS NOT NULL ORDER BY ready_at DESC, id LIMIT $l")
      .all({ u: userId, l: OVERVIEW_DECKS }) as DeckRow[];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      headline: r.headline,
      meta: `${r.kind === "symbol" ? `${r.symbol} 심층판` : kindWords(r.name)} · ${r.slides}장 · ${dayWords(r.as_of_day, now)}`,
      attachmentId: r.attachment_id!,
      thumbUrl: `/api/blobs/${r.id}`,
    }));
  }

  /** InvestOverview.decksNote (DD 0103-b E): the no-font sentence while this server cannot make a deck, else null */
  decksNote(): string | null {
    return this.env.font.ok ? null : NO_FONT_ROW;
  }

  /** the thumbnail's file: built from the row's owner and id, never from what a URL says */
  private thumbPath(userId: string, deckId: string): string {
    return join(this.core.cfg.dataDir, "decks", userId, `${deckId}.png`);
  }

  /** GET /api/blobs/:id for a deck: the owner's own thumbnail, else null (the caller's 404) */
  thumbFor(userId: string, id: string): string | null {
    const r = this.row(userId, id);
    return r && r.state === "ready" && r.thumb && !r.pdf_deleted ? this.thumbPath(r.user_id, r.id) : null;
  }

  routes() {
    return {
      retry: (c: Ctx, userId: string) => json({ card: this.retry(userId, c.params.deckId!) }, 202),
    };
  }
}

/** a daily deck's kind words as its name has them, the day left off (DD 2153 4: 일일 심층판, 아침 심층판, 미장 전 심층판) */
export const kindWords = (name: string): string => name.replace(/^(\d+년 )?\d+월 \d+일 /, "");

/** DD 1352: a summary line ends as a sentence does; the server adds the period a line left out */
export const stopped = (line: string): string => (!line.trim() || /[.?!]$/.test(line.trimEnd()) ? line : `${line.trimEnd()}.`);

/** the card for a row (DD 0153 D, 0154): what each state shows */
export function cardOf(r: DeckRow): InvestDeckCard {
  const base = { type: "invest_deck" as const, deckId: r.id, name: r.name };
  const summary = safeJson<string[]>(r.summary_json, []).map((l) => stopped(String(l)));
  if (r.state === "making") return { ...base, state: "making", progress: { done: r.done, total: r.slides } };
  if (r.state === "failed") return { ...base, state: "failed", failReason: r.fail_reason ?? JOB_FAIL, summary, ...(r.retry ? { retry: true as const } : {}), foot: r.foot };
  if (r.pdf_deleted || !r.attachment_id) return { ...base, state: "ready", meta: PDF_DELETED_META, summary, foot: r.foot };
  return { ...base, state: "ready", thumbUrl: `/api/blobs/${r.id}`, meta: `${r.slides}장 · PDF`, summary, attachmentId: r.attachment_id, foot: r.foot };
}

/**
 * team-lead 1137 1, DD 1138, DD 1219 (real-1: twelve bands whose em was their end but for a final period): a band ends
 * with no period, so one final `.` is taken off each takeaway's text and, the same way, off its em (an em is the text's
 * end letter for letter: a band whose two both ended in a period passed before and still does) — where the spec comes in
 * (the tool's call and the scheduled answer alike), before the checks and in the spec kept for the render; `!`, `?`, `…`
 * and a second period are left to the checks
 */
export function takeawayPeriod(spec: DeckSpec): void {
  if (!Array.isArray(spec.slides)) return;
  const cut = (v: string) => v.replace(/\.\s*$/, "");
  for (const x of spec.slides) {
    const t = (x as { takeaway?: unknown } | null)?.takeaway as { text?: unknown; em?: unknown } | undefined;
    if (!t || typeof t !== "object" || Array.isArray(t)) continue;
    if (typeof t.text === "string") t.text = cut(t.text);
    if (typeof t.em === "string") t.em = cut(t.em);
  }
}

/**
 * DD 1051 2: a talk slide's kicker and headline are the server's, whatever the model wrote (set in the spec itself, so
 * the stored deck has them)
 */
export function talkWords(spec: DeckSpec): void {
  for (const x of Array.isArray(spec.slides) ? spec.slides : []) {
    if (x && typeof x === "object" && (x as { kind?: unknown }).kind === "talk") {
      x.kicker = TALK_KICKER;
      x.headline = TALK_HEADLINE;
    }
  }
}

/** the slide JSON against this deck's data: the kinds it may use, then validateDeck (`board`: the edition the head draws) */
function specFails(spec: unknown, snap: Snapshot, personNames: readonly string[] = [], board?: string): DeckFail[] {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return [{ rule: "schema", what: "spec은 sections, summary, slides가 든 객체예요" }];
  const s = spec as DeckSpec;
  takeawayPeriod(s);
  talkWords(s);
  const out: DeckFail[] = [];
  if (Array.isArray(s.slides))
    s.slides.forEach((x, i) => {
      const k = (x as { kind?: unknown } | null)?.kind;
      if (typeof k === "string" && !(snap.kinds as readonly string[]).includes(k)) out.push({ n: i + 1, kind: k, rule: "schema", what: `이 심층판에서는 ${k} 장을 쓸 수 없어요` });
    });
  return [...out, ...validateDeck(s, snap.data, { personNames, kinds: snap.kinds, ...(board ? { board } : {}) })];
}

/** deckData's menu: a fixed set per kind (contract: at most 12 KB of JSON) */
export function menuOf(kind: DeckRequestKind, snap: Snapshot): DeckMenu {
  const d = snap.data;
  return {
    ok: true,
    kind,
    ...(snap.symbol ? { symbol: snap.symbol } : {}),
    name: snap.name,
    kinds: snap.kinds,
    limits: { slides: [DECK_MIN, DECK_MAX], sections: [4, 8], summaryLines: [3, 5], summaryChars: 60 },
    figures: Object.entries(d.figures).map(([id, f]) => ({ id, ...(f.name ? { name: f.name } : {}), ...(f.role ? { role: f.role } : {}), ...(f.of ? { of: f.of } : {}), ...(f.signalSide ? { signalSide: f.signalSide } : {}), text: fill(`{${id}}`, d.figures).plain, asOf: f.asOf, source: f.source })),
    words: d.words ?? {},
    notMetForNextStage: { escape: d.stages?.noteIds.escape ?? [], recovery: d.stages?.noteIds.recovery ?? [] },
    sources: Object.entries(d.sources).map(([key, s]) => ({ key, name: s.name, grade: s.grade })),
    charts: snap.charts,
    ...(snap.kinds.includes("line-threshold") ? { series: Object.keys(d.series ?? {}) } : {}),
    ...(snap.kinds.includes("talk") ? { talk: Object.entries(d.talk ?? {}).map(([id, p]) => ({ id, topic: p.topic, account: p.account, at: kst(p.at), snippet: snap.talkTexts?.[id] ?? "" })) } : {}),
  };
}
