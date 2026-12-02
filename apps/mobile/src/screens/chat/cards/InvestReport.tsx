import type { ID, InvestDailyCard, InvestDeckCard } from "@pickle/protocol";
import { Fragment, useState, type ReactNode } from "react";
import { ApiError, apiPost, tokenUrl } from "../../../api/client";
import { messagesStore } from "../../../api/store";
import { getScreen, nav } from "../../../app/nav";
import { createStore, useStore } from "../../../lib/createStore";
import { Button } from "../../../ui/Button";
import { IvDisclaimer, IvFoot, IvRow, IvRows, SignalMark } from "../../../ui/Invest";
import { ProgressBar } from "../../../ui/ProgressBar";
import { copy, glued } from "../../../ui/Text";
import { openMedia, type MediaFile } from "../../more/archive/MediaGrid";
import { attachmentsRes } from "../../more/data";
import { CallLine } from "./InvestCards";
import { whenText } from "./InvestEvent";

/**
 * The 08:00 report card and the deck card (DD 1935 §2-4·2-6, 0059 §2·§3). The server writes every word and count.
 *   invest_daily  (the server's card, B2c-1 at 47dd01d) title + time (the head opens the 보고서 screen once it is in the
 *                 app: DD 0059 §2-4); the holiday line; up to two highlight lines (danger full mark, caution half, a
 *                 recovery line plain; 외 n건); the stage line (two groups, a line breaks only at its "·": 0059 §2-1),
 *                 the pending line right under it (§1-3: said once), the move line with its tone's mark (DD 0828 1a),
 *                 the call line last in that group when the rise placed a call (DD 1111);
 *                 the data-gap line; three summary lines, or the no-summary line; the 11-indicator tally in the server's
 *                 first row's place (each item whole) and the other rows; 일정 (D-1, DD 0109); 심층판 보기 (심층판
 *                 만드는 중 while it is made, none without a deck; the word is 심층판: DD 0153 C); foot + closing sentence
 *   invest_deck   (the server's card, deck-3b: SERVER-CONTRACT › 심층판 › The card) making: name, 만드는 중 · n/m장 and its
 *                 bar over a still 16:9 box, from 0/N; ready: the first slide, the name (two lines), meta, 3–5 summary
 *                 lines, tap → the archive's PDF sheet; the PDF deleted from 보관함: no slide box and nothing to open, the
 *                 server's meta; failed: the name as its title, the server's reason, the summary, 다시 만들기 only with
 *                 `retry` (POST …/retry, no message: DD 0153 B, C), foot and closing sentence
 */

/** the deck card of the same message (it joins the report's message once ready: DD 1935 §2-4 6) */
function deckOf(threadId: ID, messageId: ID, deckId: ID | undefined): InvestDeckCard | null {
  if (!deckId) return null;
  const m = messagesStore.get()[threadId]?.items.find((x) => x.id === messageId);
  const c = m?.cards?.find((x) => x.type === "invest_deck" && x.deckId === deckId);
  return (c as InvestDeckCard | undefined) ?? null;
}

/**
 * The deck's PDF as the archive's preview sheet opens it (DD 0059 §3: no new viewer), at once: no moment after the press
 * where nothing happens, on a slow network too (DD 1722 ①). The card carries the attachment's id alone (SERVER-CONTRACT ›
 * 심층판); the file's size and when it came are the archive list's cached copy. A file the list does not hold (not read
 * yet, made after it was read, past its newest 500, or gone) opens with what the card knows: the name the server gives it
 * (`<name>.pdf`), the kind and the raw url, no size or time (the sheet draws neither line rather than a made-up 0B and
 * 1970: DD 1317 ③), and the list is read behind it (not awaited), so the next open has both. A file truly gone, its
 * preview says so.
 */
export function deckFile(deck: InvestDeckCard): MediaFile | null {
  const id = deck.attachmentId;
  if (!id) return null;
  const listed = attachmentsRes.store.get().data.find((a) => a.id === id);
  if (listed) return listed;
  void attachmentsRes.load();
  return { id, filename: `${deck.name}.pdf`, mime: "application/pdf", url: `/api/attachments/${encodeURIComponent(id)}/raw`, threadId: null };
}

/** the sheet a deck's PDF opens in: the archive's (openMedia). An object, so a unit test can see what it was given (SSR has
 *  no sheet host to look at) */
export const deckSheet = { open: openMedia };

export function openDeck(deck: InvestDeckCard, source: HTMLElement | null): void {
  const file = deckFile(deck);
  if (file) deckSheet.open(file, source);
}

/** 심층판 보기 on a daily card: the deck card of the same message (deckOf), its PDF in the sheet; no such card, nothing */
export function openDailyDeck(threadId: ID, messageId: ID, deckId: ID | undefined, source: HTMLElement | null): void {
  const deck = deckOf(threadId, messageId, deckId);
  if (deck) openDeck(deck, source);
}

/** POST /api/invest/decks/:deckId/retry → 202 { card }: the same card back to making (409 deck_making, 429 deck_day_cap
 *  and 404 carry the server's sentence) */
export async function retryDeck(deckId: ID): Promise<InvestDeckCard> {
  return (await apiPost<{ card: InvestDeckCard }>(`/api/invest/decks/${encodeURIComponent(deckId)}/retry`)).card;
}

/**
 * What a press of 다시 만들기 left on a deck's card, by deckId: the server's card (202), or its sentence and, after a 404,
 * no button. It holds for the card it was pressed on (`over`, the message's own object) alone: once the message brings the
 * card again (the job moved, another device retried, the server rewrote it) the press is over and the card is drawn as
 * it comes, its sentence and button state with it (DD 1317).
 */
export interface DeckPress {
  over: InvestDeckCard;
  /** the POST in flight: the button loading, no sentence from an earlier press */
  asking?: true;
  card?: InvestDeckCard;
  error?: string;
  /** a 404: not failed any more or its one retry used, so pressing again cannot help (409 and 429 keep the button) */
  spent?: true;
}
export const deckPresses = createStore<Record<ID, DeckPress>>({});
/** the 202 card as the message will hold it: the closing sentence is the message's (the server's rewrite keeps the row's,
 *  the 202 card has none of its own), so the card does not lose and regain it while the message catches up (DD 0154 3) */
export const answeredCard = (over: InvestDeckCard, back: InvestDeckCard): InvestDeckCard => {
  const { disclaimer: _drop, ...rest } = back;
  return over.disclaimer ? { ...rest, disclaimer: true } : rest;
};
const press = (deckId: ID, p: DeckPress) => deckPresses.set({ ...deckPresses.get(), [deckId]: p });
/**
 * One press of 다시 만들기 on `over` (the card as the message holds it), all of it in `deckPresses`: asking first (an
 * earlier press's sentence goes), then the answer in place of it — the 202 card, or the server's sentence, spent on a 404
 * alone. It never throws. In the store, not the card's state: the answer lands even if the card was unmounted meanwhile.
 */
export async function askAgain(over: InvestDeckCard): Promise<void> {
  press(over.deckId, { over, asking: true });
  try {
    press(over.deckId, { over, card: answeredCard(over, await retryDeck(over.deckId)) });
  } catch (e) {
    // an ApiError is the server's sentence (or the client's, for a network failure); anything else (a 202 without its
    // card) says so in the card's own words, never an engine's English. Each ends with its full stop (DD 1722 ②)
    press(over.deckId, { over, error: e instanceof ApiError ? e.message : "지금은 다시 만들 수 없어요.", ...(e instanceof ApiError && e.status === 404 ? { spent: true as const } : {}) });
  }
}

/** a slide picture the server names by its path (/api/attachments/:id/raw, no cookie session here): the token goes on */
const thumbSrc = (url: string): string => (url.startsWith("/api/") ? tokenUrl(url) : url);

/** "탈출 2단계 경계 · 회복 1단계 바닥 탐색": two boxes, the " ·" kept on the first, so a line breaks only between them */
function StageLine({ text }: { text: string }) {
  const parts = text.split(" · ");
  return (
    <p className="ivdaily-stage-line">
      {/* the space between the groups outside their boxes: a trailing space inside an inline-block is not drawn
          ("방어 준비 ·회복" on one line) */}
      {parts.map((part, i) => (
        <Fragment key={i}>
          <span className="ivdaily-stage-part">{glued(i < parts.length - 1 ? `${part} ·` : part)}</span>
          {i < parts.length - 1 ? " " : null}
        </Fragment>
      ))}
    </p>
  );
}

/**
 * the move line (DD 0828 1a, 2225 N5): "탈출 최소 1단계 → 탈출 3단계 · 회복 최소 2 → 1단계" in the stage line's two
 * boxes (a line breaks between them, after " ·"), and in a box "→" stays with the new value ("회복 최소 2 →" / "1단계"
 * was drawn at 390). The tone's mark rides in the first box, before its first word.
 */
function MoveLine({ text, mark, tone }: { text: string; mark: ReactNode; tone: InvestDailyCard["stageTone"] }) {
  const parts = text.split(" · ");
  if (parts.length === 1 && !text.includes(" → "))
    return (
      <p className="ivcard-sub ivdaily-sub" data-tone={tone}>
        {mark}
        {copy(text, { sentences: false })}
      </p>
    );
  return (
    <p className="ivcard-sub ivdaily-sub" data-tone={tone}>
      {parts.map((part, i) => {
        const tail = i < parts.length - 1 ? " ·" : "";
        const at = part.lastIndexOf(" → ");
        return (
          <Fragment key={i}>
            <span className="ivdaily-sub-part">
              {i === 0 && mark}
              {at < 0 ? (
                glued(`${part}${tail}`)
              ) : (
                <>
                  {glued(part.slice(0, at))} <span className="t-glue">{`→ ${part.slice(at + 3)}${tail}`}</span>
                </>
              )}
            </span>
            {i < parts.length - 1 ? " " : null}
          </Fragment>
        );
      })}
    </p>
  );
}

export function InvestDailyCardView({ card, threadId, messageId, interactive = true }: { card: InvestDailyCard; threadId: ID; messageId: ID; interactive?: boolean }) {
  // the server sends two lines at most and counts the rest in moreCount (report.ts HIGHLIGHTS_SHOWN: lead 2235b M4)
  const lines = card.highlights;
  // the server's first row says the 11 indicators' tally in words; the card draws it as the tally's marks and counts in
  // that row's place, said once (DD 0828 화면 팀, DD 1935 §2-4)
  const tallyRow = card.rows[0]?.label === "11지표" ? card.rows[0] : null;
  const rows = tallyRow ? card.rows.slice(1) : card.rows;
  const tally = (
    <span className="ivtally">
      {card.tally.map((t) => (
        <span key={t.signal} className="ivtally-item" data-signal={t.signal}>
          <SignalMark signal={t.signal} />
          <span className="ivtally-word">{t.label}</span> <span className="tnum">{t.count}</span>
        </span>
      ))}
    </span>
  );
  const head = (
    <>
      <h3 className="ccard-title ivcard-title">{card.title}</h3>
      <span className="ccard-source tnum">{glued(card.atText)}</span>
    </>
  );
  const report = interactive && getScreen("investReport");
  return (
    <section className="ccard ivcard" aria-label={card.title} data-card="invest_daily">
      {report ? (
        <button type="button" className="ccard-head ivcard-head ivdaily-headbtn" onClick={() => nav.push("investReport", { reportId: card.reportId }, { title: "보고서" })}>
          {head}
        </button>
      ) : (
        <div className="ccard-head ivcard-head">{head}</div>
      )}
      {card.holidayNote && <p className="ivdaily-holiday">{copy(card.holidayNote)}</p>}
      {lines.length > 0 && (
        <div className="ivdaily-high">
          {lines.map((h, i) => (
            <p key={i} data-tone={h.tone}>
              {/* a recovery line is plain: no mark (DD 0733 B) */}
              {h.tone !== "plain" && <SignalMark signal={h.tone === "danger" ? "risk" : "caution"} />}
              {copy(h.text, { sentences: false })}
              {i === lines.length - 1 && card.moreCount ? <span className="ivdaily-more">{` 외 ${card.moreCount}건`}</span> : null}
            </p>
          ))}
        </div>
      )}
      <div className="ivdaily-stage">
        <StageLine text={card.stageLine} />
        {card.pending && (
          <p className="ivcall ivdaily-pending">
            <SignalMark signal="caution" />
            {copy(card.pending, { sentences: false })}
          </p>
        )}
        {card.stageSub && (
          <MoveLine text={card.stageSub} mark={card.stageTone && <SignalMark signal={card.stageTone === "danger" ? "risk" : "caution"} />} tone={card.stageTone} />
        )}
        {/* the call this reading's rise placed (calls.stage, DD 2016 §5), right after what it was placed for: the
            group's last line, the alert card's line (DD 1111); it comes a few seconds later, when the call is over and
            the message is written again, with no motion */}
        {card.call && <CallLine call={card.call} />}
      </div>
      {/* sources that did not answer today (code's line; the summary does not repeat it: DD 0828 1b, 2) */}
      {card.dataGap && (
        <p className="ivcall ivdaily-gap">
          <SignalMark signal="caution" />
          {copy(card.dataGap, { sentences: false })}
        </p>
      )}
      {card.summary.length > 0 ? (
        <div className="ivcard-notes">
          {card.summary.map((s, i) => (
            <p key={i}>{copy(s)}</p>
          ))}
        </div>
      ) : (
        card.summaryNote && (
          <p className="ivcall ivdaily-nosummary">
            <SignalMark signal="caution" />
            {copy(card.summaryNote, { sentences: false })}
          </p>
        )
      )}
      <IvRows>
        <IvRow label={tallyRow?.label ?? "11지표"} value={tally} />
        {rows.map((r) => (
          <IvRow key={r.label} label={r.label} value={r.value} />
        ))}
      </IvRows>
      {/* D-1 (DD 0109 §1): under the rows, above the foot; the server sends three rows at most (CARD_EVENTS_MAX: lead
          2235b M7) */}
      {card.events && card.events.rows.length > 0 && (
        <div className="ivdaily-events">
          <p className="ivdaily-events-head">{glued(card.events.head)}</p>
          <IvRows>
            {card.events.rows.map((r, i) => (
              <IvRow key={i} label={r.title} value={<span className="tnum">{whenText(r.value)}</span>} />
            ))}
          </IvRows>
        </div>
      )}
      {card.deck.state !== "none" && (
        <div className="ivdaily-actions">
          <Button
            variant="capsule"
            tone="neutral"
            size="md"
            disabled={!interactive || card.deck.state === "making"}
            onClick={(e) => openDailyDeck(threadId, messageId, card.deck.deckId, e.currentTarget)}
          >
            {card.deck.state === "making" ? "심층판 만드는 중" : "심층판 보기"}
          </Button>
        </div>
      )}
      <div className="ivcard-foot">
        <IvFoot>{card.foot}</IvFoot>
        {card.disclaimer && <IvDisclaimer />}
      </div>
    </section>
  );
}

export function InvestDeckCardView({ card: given, interactive = true }: { card: InvestDeckCard; interactive?: boolean }) {
  const held = useStore(deckPresses, (s) => s[given.deckId]);
  const pressed = held && held.over === given ? held : undefined;
  // the slide that cannot be read (the PDF deleted before its card is rewritten): the box stays empty, no broken picture
  const [broken, setBroken] = useState(false);
  const card = pressed?.card ?? given;
  // the button's state is the card's to drive: loading while the POST is in flight (askAgain's press), then 다시 만들기
  // again. A refusal is not the Button's error state, which draws ↻ 다시 시도하기 (with any errorLabel, ui/Button.tsx)
  // over a sentence that says "not now": the sentence under it says why (DD 1352). A second press while it asks: the
  // Button's own guard, busy while loading. Asking is the deck's, not the card object's: the message may bring the card
  // again while the POST is out, and the button stays busy until the answer comes (then that answer is the old card's)
  const asking = !!held?.asking;
  // no foot while it is made: no picture yet to name a source for (DD 0154 3); the closing sentence as the row holds it
  const source = card.state !== "making" && card.foot;
  const foot = (source || card.disclaimer) && (
    <div className="ivcard-foot">
      {source && <IvFoot>{source}</IvFoot>}
      {card.disclaimer && <IvDisclaimer />}
    </div>
  );
  // the summary lines (the server's text: DD 0153 C), when ready or failed
  const notes = card.state !== "making" && card.summary && card.summary.length > 0 && (
    <div className="ivcard-notes">
      {card.summary.map((s, i) => (
        <p key={i}>{copy(s)}</p>
      ))}
    </div>
  );
  if (card.state === "failed")
    return (
      // the name is the title: the server's reasons say …심층판을 만들지 못했어요. already, a second line would say it twice (DD 0153 C)
      <section className="ccard ivcard" aria-label={card.name} data-card="invest_deck" data-state="failed">
        <h3 className="ccard-title ivcard-title">{card.name}</h3>
        {card.failReason && <p className="ivcard-reason">{copy(card.failReason)}</p>}
        {notes}
        {interactive && card.retry && !pressed?.spent && (
          <div className="ivdaily-actions">
            <Button variant="capsule" tone="neutral" size="md" state={asking ? "loading" : "idle"} onClick={() => void askAgain(given)}>
              다시 만들기
            </Button>
          </div>
        )}
        {/* the server's sentence through copy() as every sentence here (two sentences: lines.mjs sentence-split at 320 and
            430 × 1.3 without it), in one span: .ccard-error is a flex row, and each sentence would be an item of its own */}
        {pressed?.error && (
          <p className="ccard-error" role="alert">
            <span>{copy(pressed.error)}</span>
          </p>
        )}
        {foot}
      </section>
    );
  const making = card.state === "making";
  const body = (
    <>
      {/* the hairline goes over the slide (an <img>'s own inset shadow is drawn under its picture); the PDF deleted from
          보관함, no box at all: an empty box or the slide would look as if it opens (DD 0153 D) */}
      {(making || card.thumbUrl) && (
        <span className="ivdeck-thumb" aria-hidden="true">
          {!making && card.thumbUrl && !broken && <img src={thumbSrc(card.thumbUrl)} alt="" onError={() => setBroken(true)} />}
        </span>
      )}
      <span className="ccard-title ivdeck-name">{card.name}</span>
      {/* the progress said once (DD 2225 N3): the bar's label is the line you see, and the bar's name */}
      {making ? (
        card.progress ? (
          <ProgressBar className="ivdeck-progress" value={card.progress.total ? card.progress.done / card.progress.total : 0} label={`만드는 중 · ${card.progress.done}/${card.progress.total}장`} />
        ) : (
          <span className="ivcard-sub">만드는 중</span>
        )
      ) : (
        card.meta && <span className="ivfoot tnum">{glued(card.meta)}</span>
      )}
    </>
  );
  return (
    <section className="ccard ivcard" aria-label={card.name} data-card="invest_deck" data-state={card.state}>
      {interactive && !making && card.attachmentId ? (
        <button type="button" className="ivdeck-open" onClick={(e) => openDeck(card, e.currentTarget)}>
          {body}
        </button>
      ) : (
        <div className="ivdeck-open">{body}</div>
      )}
      {notes}
      {foot}
    </section>
  );
}
