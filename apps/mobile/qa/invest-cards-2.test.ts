/**
 * The chat's other 투자 cards (DD 1935 §2-3·2-4·2-6, 0059 §2·§3, 0109 §1): rule change, the 08:00 report, D-1 and the
 * deck, from qa/invest-fixtures.ts (the server's cards and builders at 4ba7be7; the deck hand-made), drawn by CardView.
 * The level chart card waits for the shared ui/InvestChart (lead 0931).
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Card, InvestDeckCard } from "@pickle/protocol";
import { DISCLAIMER } from "@pickle/quant";
import { ApiError, clearToken, setToken, toApiError } from "../src/api/client";
import { messagesStore } from "../src/api/store";
import { registerScreen } from "../src/app/nav";
import { CardView } from "../src/screens/chat/cards/CardView";
import { answeredCard, askAgain, deckFile, deckPresses, deckSheet, openDailyDeck, openDeck, retryDeck } from "../src/screens/chat/cards/InvestReport";
import { MediaView, type MediaFile } from "../src/screens/more/archive/MediaGrid";
import { attachmentsRes } from "../src/screens/more/data";
// the refusals in the server's own words (its constants: 3c-5 rewords the 404, and these follow)
import { DECK_DAY_CAP_SENTENCE, DECK_MAKING, DECK_NOT_FOUND } from "../../server/src/deck/job.ts";
import { DAILIES, DECKS, EVENTS, RULE_CHANGES } from "./invest-fixtures";

const html = (el: ReactElement) => renderToStaticMarkup(el);
let sent: string[] = [];
const view = (card: Card, interactive = true) =>
  html(createElement(CardView, { card, messageId: "m1", threadId: "t1", tools: [], onSend: (t: string) => sent.push(t), interactive }));
const text = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/\u00a0/g, " ") // copy()'s ties hold their spaces as no-break spaces
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
const count = (s: string, part: string) => s.split(part).length - 1;
/** paragraphs (not <path>) */
const paras = (s: string) => (s.match(/<p[ >]/g) ?? []).length;
/** the outer HTML of the first element with this class (nested same-tag elements counted) */
function element(out: string, cls: string): string {
  const at = out.search(new RegExp(`<([a-z0-9]+)[^>]*class="(?:[^"]*\\s)?${cls}(?:\\s[^"]*)?"`));
  if (at < 0) return "";
  const tag = /^<([a-z0-9]+)/.exec(out.slice(at))![1]!;
  let depth = 0;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
  re.lastIndex = at;
  for (let m = re.exec(out); m; m = re.exec(out)) {
    if (m[0].endsWith("/>")) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return out.slice(at, m.index + m[0].length);
  }
  return out.slice(at);
}

afterEach(() => {
  sent = [];
  messagesStore.set({});
  deckPresses.set({});
});

describe("invest_rule_change (DD 1935 §2-3; the server's card, B2b-1)", () => {
  test("a question, only what changes as 지금 → 바꿀 값, the reason and its basis, the result, then 바꾸기 (tap) and 그대로 두기", () => {
    const card = RULE_CHANGES["rc-mock"]!;
    const out = view(card);
    expect(out).toContain('data-card="invest_rule_change"');
    expect(text(element(out, "ccard-title"))).toBe(card.title);
    const rows = element(out, "ivrows");
    expect(count(rows, 'class="ivrow"')).toBe(1);
    expect(text(rows)).toBe("손절$25.80 → $30.50");
    expect(text(element(out, "ivrc-reason"))).toBe(`${card.reason}${card.reasonFoot}`);
    expect(text(element(out, "ivrc-result"))).toBe(card.result);
    expect(out).not.toContain("ivrc-warning");
    const actions = element(out, "ivrc-actions");
    expect(text(actions)).toContain("바꾸기");
    expect(text(actions)).toContain("그대로 두기");
    expect(text(actions)).not.toContain("길게 눌러");
    // 바꾸기 first in the DOM: on the right side by side (row-reverse), on top when stacked
    expect(text(actions).indexOf("바꾸기")).toBeLessThan(text(actions).indexOf("그대로 두기"));
    expect(count(out, DISCLAIMER)).toBe(1);
  });

  test("a real sell rule: the danger line with its full mark, and 길게 눌러 바꾸기 (the hold button)", () => {
    const card = RULE_CHANGES["rc-real"]!;
    const out = view(card);
    const warn = element(out, "ivrc-warning");
    // a copy slot as every other (t-copy: pretty, no lone "돼요." last line at 320 × 1.3, DD 0735)
    expect(warn).toMatch(/^<p class="ivrc-warning t-copy" data-signal="risk">/);
    expect(warn).toMatch(/<svg class="sigmark[^"]*"[^>]*data-signal="risk"/);
    expect(text(warn)).toBe(card.warning!);
    expect(text(element(out, "ivrc-actions"))).toContain("길게 눌러 바꾸기");
  });

  test("several: one row each (없음 for a rule put or taken away), the result one line per rule (DD 0452 §4)", () => {
    for (const id of ["rc-many", "rc-mixed"]) {
      const card = RULE_CHANGES[id]!;
      const out = view(card);
      const rows = element(out, "ivrows");
      expect(count(rows, 'class="ivrow"')).toBe(card.changes.length);
      for (const c of card.changes) expect(text(rows)).toContain(`${c.label}${c.from} → ${c.to}`);
      const result = element(out, "ivrc-result");
      // the server's lines with their "\n" between them, each its own run (pre-line draws the break)
      expect(text(result)).toBe(card.result);
      expect(count(text(result), "\n")).toBe(card.result.split("\n").length - 1);
    }
  });

  test("a request with no reason in that turn (DD 0717): no reason line, the request foot alone (still the foot: DD 2225 N2)", () => {
    const card = RULE_CHANGES["rc-noreason"]!;
    const reason = element(view(card), "ivrc-reason");
    expect(paras(reason)).toBe(1);
    expect(text(reason)).toBe(card.reasonFoot);
    expect(reason).not.toContain("ivrc-reason-text");
    expect(reason).toContain('<p class="ivfoot">');
    // with a reason, the reason line has its own class (its look is not "the first child")
    expect(element(view(RULE_CHANGES["rc-mock"]!), "ivrc-reason")).toMatch(/^<div class="ivrc-reason"><p class="ivrc-reason-text">/);
  });

  test("a change is two flex items, the old value and → the new one: nothing comes between \"$\" and its number (DD 2225 N1)", () => {
    for (const card of Object.values(RULE_CHANGES)) {
      const out = view(card);
      for (const c of card.changes) {
        const at = out.indexOf(`<span class="ivrow-label">${c.label}</span>`);
        expect(at).toBeGreaterThan(-1);
        const value = element(out.slice(at), "ivrc-change");
        // the direct children: <span>old</span>, a space (not drawn in a flex box), <span>→ new</span>
        const inner = value.replace(/^<span class="tnum ivrc-change">/, "").replace(/<\/span>$/, "");
        const kids: string[] = [];
        let depth = 0;
        let start = 0;
        for (const m of inner.matchAll(/<(\/?)span\b[^>]*>/g)) {
          if (!m[1]) {
            if (depth === 0) start = m.index!;
            depth++;
          } else if (--depth === 0) kids.push(inner.slice(start, m.index! + m[0].length));
        }
        expect(kids.length).toBe(2);
        expect(inner).toBe(`${kids[0]} ${kids[1]}`);
        expect(text(kids[0]!)).toBe(c.from);
        expect(text(kids[1]!)).toBe(`→ ${c.to}`);
      }
    }
  });

  test("decided: the buttons give way to one line (바꿨어요 · time, 그대로 뒀어요, expired, stale)", () => {
    const want: Record<string, RegExp> = {
      "rc-applied": /^바꿨어요 · (\d{2}:\d{2}|\d+월 \d+일 \d{2}:\d{2})$/,
      "rc-kept": /^그대로 뒀어요$/,
      "rc-expired": /^시간이 지나서 그대로 뒀어요$/,
      "rc-stale": /^그사이 규칙이 바뀌어서 적용하지 않았어요$/,
    };
    for (const [id, re] of Object.entries(want)) {
      const out = view(RULE_CHANGES[id]!);
      expect(out).not.toContain("ivrc-actions");
      expect(text(element(out, "ivrc-done"))).toMatch(re);
    }
  });

  test("the danger line only while the card asks (DD 0636, 0638): decided, it goes; the reason and the result stay, the foot line right after the result", () => {
    const base = RULE_CHANGES["rc-real"]!;
    expect(base.warning).toBeTruthy();
    const asking = view(base);
    expect(count(asking, 'class="ivrc-warning t-copy"')).toBe(1);
    expect(text(element(asking, "ivrc-warning"))).toBe(base.warning!);
    for (const status of ["applied", "kept", "expired", "stale"] as const) {
      const out = view({ ...base, status, decidedAt: status === "applied" || status === "kept" ? Date.now() - 60_000 : undefined });
      expect([status, count(out, "ivrc-warning")]).toEqual([status, 0]);
      expect(text(out)).not.toContain(base.warning!);
      expect(text(element(out, "ivrc-reason-text"))).toBe(base.reason!);
      const result = element(out, "ivrc-result");
      expect(text(result)).toBe(base.result);
      expect(out.slice(out.indexOf(result) + result.length)).toMatch(/^<p class="ivrc-done"/);
    }
  });

  test("not interactive (a shared view): the buttons are there but cannot be pressed", () => {
    const out = view(RULE_CHANGES["rc-mock"]!, false);
    const actions = element(out, "ivrc-actions");
    expect(count(actions, "disabled")).toBeGreaterThanOrEqual(2);
  });
});

describe("invest_daily (DD 1935 §2-4, 0059 §2; the server's card, B2c-1)", () => {
  test("the first judgment: head and time, one caution line, the stage line in two groups, the pending line, no move line, three lines, the tally in the 11지표 row's place (said once) and 신호, foot and the closing sentence", () => {
    const card = DAILIES["daily-first"]!;
    const out = view(card);
    expect(out).toContain('data-card="invest_daily"');
    expect(text(element(out, "ivcard-head"))).toBe(`${card.title}${card.atText}`);
    const high = element(out, "ivdaily-high");
    expect(paras(high)).toBe(1);
    expect(high).toMatch(/data-tone="caution"><svg class="sigmark[^"]*"[^>]*data-signal="caution"/);
    const stage = element(out, "ivdaily-stage-line");
    expect(count(stage, 'class="ivdaily-stage-part"')).toBe(2);
    expect(text(stage).replace(/\s+/g, " ").trim()).toBe(card.stageLine);
    // the space between the groups is outside their boxes (inside, at an inline-block's end, it is not drawn)
    expect(stage).toMatch(/·(<\/span>)+ <span class="ivdaily-stage-part">/);
    expect(text(element(out, "ivdaily-pending"))).toBe(card.pending!);
    expect(out).not.toContain("ivdaily-sub");
    expect(paras(element(out, "ivcard-notes"))).toBe(3);
    const rows = element(out, "ivrows");
    expect(count(rows, 'class="ivrow"')).toBe(2);
    const tally = element(rows, "ivtally");
    expect(count(tally, 'class="ivtally-item"')).toBe(4);
    for (const sig of ["risk", "caution", "normal", "unknown"]) expect(tally).toMatch(new RegExp(`data-signal="${sig}"`));
    expect(text(tally).replace(/\s+/g, " ")).toBe("위험 2경계 0정상 4확인 불가 5");
    // the server's words for the same tally are not drawn again
    expect(text(out)).not.toContain(card.rows[0]!.value);
    expect(text(rows)).toContain(`11지표`);
    expect(text(rows)).toContain(`신호${card.rows[1]!.value}`);
    expect(out).not.toContain("ivdaily-actions");
    expect(out).not.toContain("ivdaily-events");
    expect(text(element(out, "ivfoot"))).toBe(card.foot);
    expect(count(out, DISCLAIMER)).toBe(1);
  });

  test("a move up: two lines and 외 n건, the move line with the caution mark (DD 0828 1a), 일정 under the rows (three, the head with its count: DD 0109), 덱 만드는 중 (disabled)", () => {
    const card = DAILIES["daily-move"]!;
    const out = view(card);
    const high = element(out, "ivdaily-high");
    expect(paras(high)).toBe(2);
    expect(text(high)).toContain(`${card.highlights[1]!.text} 외 1건`);
    // said once, at the end of the last line (lead 2235b M5)
    expect(count(high, "외 1건")).toBe(1);
    expect(high).toMatch(/<span class="ivdaily-more"> 외 1건<\/span><\/p><\/div>$/);
    const sub = element(out, "ivdaily-sub");
    // two boxes split at " · " (the " ·" on the first), the mark in the first before its first word, and in each box
    // "→" glued to the new value: a line never ends on "→" (DD 2225 N5)
    expect(sub).toMatch(/data-tone="caution"><span class="ivdaily-sub-part"><svg class="sigmark[^"]*"[^>]*data-signal="caution"/);
    expect(count(sub, 'class="ivdaily-sub-part"')).toBe(2);
    expect(sub).toContain('<span class="t-glue">→ 탈출 3단계 ·</span></span> <span class="ivdaily-sub-part">');
    expect(sub).toContain('<span class="t-glue">→ 1단계</span></span></p>');
    expect(text(sub)).toBe(card.stageSub!);
    const stage = element(out, "ivdaily-stage");
    expect(stage.indexOf("ivdaily-pending")).toBeLessThan(stage.indexOf("ivdaily-sub"));
    const ev = element(out, "ivdaily-events");
    expect(text(element(ev, "ivdaily-events-head"))).toBe(card.events!.head);
    // the head names no day (2b77223): 일정 and the count of every event, three drawn
    expect(card.events!.head).toBe("일정 4개");
    expect(count(ev, 'class="ivrow"')).toBe(3);
    for (const r of card.events!.rows) expect(text(ev)).toContain(`${r.title}${r.value}`);
    // the market's time in brackets is one box: a line breaks before "(", never inside it
    // …and past its line it breaks only at its spaces: each word its own span (WebKit broke "16:20" in one text node, DD 2225 N4)
    expect(ev).toContain('<span class="ivfoot-tie"><span class="ivwhen-word">(미</span> <span class="ivwhen-word">동부</span> <span class="ivwhen-word">16:20)</span></span>');
    expect(out.indexOf("ivdaily-events")).toBeGreaterThan(out.indexOf('class="ivrows"'));
    expect(out.indexOf("ivdaily-events")).toBeLessThan(out.indexOf("ivdaily-actions"));
    const actions = element(out, "ivdaily-actions");
    expect(text(actions)).toBe("심층판 만드는 중");
    expect(actions).toContain("disabled");
  });

  test("escape stage 4: the danger line with the full mark, a recovery line plain (no mark), the move line with the full mark, the data-gap line with the half mark, 심층판 보기", () => {
    const card = DAILIES["daily-danger"]!;
    const out = view(card);
    const high = element(out, "ivdaily-high");
    expect(high).toMatch(/data-tone="danger"><svg class="sigmark[^"]*"[^>]*data-signal="risk"/);
    expect(text(high)).toContain(card.highlights[1]!.text);
    expect(high).not.toMatch(/data-tone="plain"><svg/);
    expect(element(out, "ivdaily-sub")).toMatch(/data-tone="danger"><span class="ivdaily-sub-part"><svg class="sigmark[^"]*"[^>]*data-signal="risk"[^>]*>.*<\/svg>탈출 3 <span class="t-glue">→ 4단계<\/span><\/span><\/p>$/);
    const gap = element(out, "ivdaily-gap");
    expect(gap).toMatch(/<svg class="sigmark[^"]*"[^>]*data-signal="caution"/);
    expect(text(gap)).toBe(card.dataGap!);
    // the gap line before the model's lines (the protocol's order)
    expect(out.indexOf("ivdaily-gap")).toBeLessThan(out.indexOf("ivcard-notes"));
    expect(text(element(out, "ivdaily-actions"))).toBe("심층판 보기");
  });

  test("after a US holiday with no summary (DD 0733 3): the holiday line under the head, the no-summary line with the half mark instead of three lines, the move line plain", () => {
    const card = DAILIES["daily-holiday"]!;
    const out = view(card);
    expect(text(element(out, "ivdaily-holiday"))).toBe(card.holidayNote!);
    expect(out.indexOf("ivdaily-holiday")).toBeGreaterThan(out.indexOf("ivcard-head"));
    expect(out.indexOf("ivdaily-holiday")).toBeLessThan(out.indexOf("ivdaily-stage"));
    expect(out).not.toContain("ivdaily-high");
    expect(out).not.toContain("ivcard-notes");
    const none = element(out, "ivdaily-nosummary");
    expect(none).toMatch(/<svg class="sigmark[^"]*"[^>]*data-signal="caution"/);
    expect(text(none)).toBe(card.summaryNote!);
    const sub = element(out, "ivdaily-sub");
    expect(text(sub)).toBe("어제와 같아요");
    expect(sub).not.toContain("sigmark");
  });

  test("the head opens 보고서 only once that screen is in the app", () => {
    const card = DAILIES["daily-first"]!;
    expect(view(card)).not.toContain("ivdaily-headbtn");
    registerScreen("investReport", () => null);
    expect(view(card)).toContain('<button type="button" class="ccard-head ivcard-head ivdaily-headbtn"');
    expect(view(card, false)).not.toContain("ivdaily-headbtn");
  });
});

describe("invest_event: the D-1 card (DD 0109 §1; the server's eventCard)", () => {
  test("one event: its heading as the title, when (KST, the market's time in brackets), 출처 · 등급, the closing sentence; no button", () => {
    const card = EVENTS["event-one"]!;
    const out = view(card);
    expect(out).toContain('data-card="invest_event"');
    expect(card.title).toBe("NVDA 3분기 실적 발표");
    expect(text(element(out, "ivevent-title"))).toBe(card.title);
    expect(card.rows[0]!.when).toBe("11월 28일 06:20(미 동부 16:20)");
    expect(text(element(out, "ivevent-when"))).toBe(card.rows[0]!.when);
    expect(element(out, "ivevent-when")).toContain('<span class="ivfoot-tie"><span class="ivwhen-word">(미</span> <span class="ivwhen-word">동부</span> <span class="ivwhen-word">16:20)</span></span>');
    expect(text(element(out, "ivfoot"))).toBe("NVIDIA IR · A");
    expect(count(out, DISCLAIMER)).toBe(1);
    expect(out).not.toContain("<button");
    // the one-event card, not a list of one: the heading once, as the title (lead 2235b M13)
    expect(out).toContain('class="ivevent-one"');
    expect(out).not.toContain("ivevent-row");
    expect(card.rows[0]!.title).toBe(card.title);
    expect(count(text(out), card.title)).toBe(1);
  });

  test("several on one day: one card 일정 N개, each event its heading, when and 출처 · 등급 (시각 미정 as the server says it)", () => {
    const card = EVENTS["event-many"]!;
    const out = view(card);
    expect(text(element(out, "ivevent-title"))).toBe("일정 3개");
    expect(count(out, 'class="ivevent-row"')).toBe(3);
    for (const r of card.rows) expect(text(out)).toContain(`${r.title}${r.when}${r.foot}`);
    expect(card.rows.map((r) => r.when)).toContain("미 동부 11월 27일 · 시각 미정");
    // the words after the last " · " are one box (a line breaks after "·", not inside 시각 미정)
    expect(out).toMatch(/·(<\/span>)? <span class="ivfoot-tie"><span class="ivwhen-word">시각<\/span> <span class="ivwhen-word">미정<\/span><\/span>/);
    expect(count(out, DISCLAIMER)).toBe(1);
  });
});

describe("invest_deck: the server's card (deck-3b; DD 0153 B–D, 0154 3)", () => {
  test("ready: the first slide box with its hairline, the name, meta, summary lines, foot and the closing sentence; the whole head opens the PDF", () => {
    const card = DECKS["deck-ready"]!;
    const out = view(card);
    expect(out).toContain('data-state="ready"');
    const open = element(out, "ivdeck-open");
    expect(open.startsWith("<button")).toBe(true);
    expect(open).toContain('class="ivdeck-thumb"');
    expect(text(element(out, "ivdeck-name"))).toBe(card.name);
    expect(text(element(open, "ivfoot"))).toBe("24장 · PDF");
    expect(paras(element(out, "ivcard-notes"))).toBe(3);
    expect(text(element(out, "ivcard-foot"))).toContain(card.foot!);
    expect(count(out, DISCLAIMER)).toBe(1);
    expect(out).not.toContain("progressbar");
    // read-only (another person's view, a shared thread): drawn the same, nothing opens
    const readOnly = view(card, false);
    expect(readOnly).not.toContain("<button");
    expect(element(readOnly, "ivdeck-open").startsWith("<div")).toBe(true);
    expect(element(readOnly, "ivdeck-open")).toContain('class="ivdeck-thumb"');
  });

  test("the first slide: the server's /api/blobs/<deckId> gets the session token (no cookie session); any other url is drawn as it came", () => {
    setToken("qa-tok");
    try {
      const out = view(DECKS["deck-ready"]!);
      expect(out).toContain('<img src="/api/blobs/dk_1127?token=qa-tok"');
      const other = view({ ...DECKS["deck-ready"]!, thumbUrl: "https://cdn.example.net/s1.png" } as Card);
      expect(other).toContain('<img src="https://cdn.example.net/s1.png"');
    } finally {
      clearToken();
    }
  });

  test("the PDF deleted from 보관함: no slide box and nothing to open, the server's meta; the name, summary, foot and closing sentence stay", () => {
    const card = DECKS["deck-deleted"]!;
    const out = view(card);
    // an empty box or the slide would look as if it opens (DD 0153 D)
    expect(out).not.toContain("ivdeck-thumb");
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<button");
    const head = element(out, "ivdeck-open");
    expect(head.startsWith("<div")).toBe(true);
    expect(text(element(head, "ivdeck-name"))).toBe(card.name);
    expect(text(element(head, "ivfoot"))).toBe("보관함에서 지웠어요");
    expect(paras(element(out, "ivcard-notes"))).toBe(3);
    expect(text(element(out, "ivcard-foot"))).toContain(card.foot!);
    expect(count(out, DISCLAIMER)).toBe(1);
    // the file alone gone (a card the server has not rewritten yet keeps its slide): drawn, nothing to open
    const stale = view({ ...DECKS["deck-ready"]!, attachmentId: undefined } as Card);
    expect(stale).toContain('class="ivdeck-thumb"');
    expect(element(stale, "ivdeck-open").startsWith("<div")).toBe(true);
  });

  test("making: 만드는 중 · n/m장 with its bar, a still empty box, nothing to open, no foot; the closing sentence the row holds (DD 0154 3)", () => {
    const card = DECKS["deck-making"]!;
    const out = view(card);
    expect(text(out)).toContain("만드는 중 · 12/24장");
    // said once (DD 2225 N3): the name in the title only, the progress line once, and it names the bar
    expect(count(text(out), card.name)).toBe(1);
    expect(count(text(out), "만드는 중")).toBe(1);
    expect(out).toMatch(/role="progressbar" aria-label="만드는 중 · 12\/24장"/);
    expect(element(out, "ivdeck-open").startsWith("<div")).toBe(true);
    expect(out).toContain('class="ivdeck-thumb"');
    expect(out).not.toContain("<img");
    expect(out).not.toContain("ivcard-notes");
    expect(out).not.toContain('class="ivfoot');
    expect(count(out, DISCLAIMER)).toBe(1);
    // whatever else a making card carries, it opens nothing and says nothing more while it is made (DD 1935 §2-6)
    const early: InvestDeckCard = { ...card, attachmentId: "f_deck_early", thumbUrl: "/api/blobs/dk_early", meta: "24장 · PDF", summary: ["아직 만드는 중인 요약"], foot: "기준" };
    const outEarly = view(early);
    expect(element(outEarly, "ivdeck-open").startsWith("<div")).toBe(true);
    expect(outEarly).not.toContain("<button");
    expect(outEarly).not.toContain("<img");
    expect(outEarly).not.toContain("ivcard-notes");
    expect(outEarly).not.toContain("아직 만드는 중인 요약");
    expect(outEarly).not.toContain('class="ivfoot');
  });

  test("making from its first card: 0/N with the bar (no line that turns into a bar: DD 0153 C)", () => {
    const out = view(DECKS["deck-making-0"]!);
    expect(text(out)).toContain("만드는 중 · 0/24장");
    expect(out).toMatch(/role="progressbar" aria-label="만드는 중 · 0\/24장"/);
    expect(out).not.toContain('class="ivcard-sub"');
  });

  test("failed with retry: the name is the title (no second couldn't-make line), the server's reason, the summary, 다시 만들기, foot and the closing sentence, in that order", () => {
    for (const card of [DECKS["deck-failed"]!, DECKS["deck-failed-soxl"]!]) {
      const out = view(card);
      expect(out).toContain('data-state="failed"');
      expect(text(element(out, "ccard-title"))).toBe(card.name);
      expect(count(text(out), "만들지 못했어요")).toBe(1);
      expect(text(element(out, "ivcard-reason"))).toBe(card.failReason!);
      expect(paras(element(out, "ivcard-notes"))).toBe(3);
      expect(text(element(out, "ivdaily-actions"))).toBe("다시 만들기");
      expect(text(element(out, "ivcard-foot"))).toContain(card.foot!);
      const order = ["ccard-title", "ivcard-reason", "ivcard-notes", "ivdaily-actions", "ivcard-foot"].map((c) => out.indexOf(element(out, c)));
      expect(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]!))).toBe(true);
      expect(out.indexOf(DISCLAIMER)).toBeGreaterThan(order[4]!);
      expect(count(out, DISCLAIMER)).toBe(1);
      expect(out).not.toContain("ivdeck-thumb");
      expect(out).not.toContain("<img");
      // read-only (another person's view, a shared thread): no button
      expect(view(card, false)).not.toContain("다시 만들기");
    }
  });

  test("failed without retry (CHECK_FAIL: the same spec fails the same way; a retried deck that failed again): the reason, no button", () => {
    for (const card of [DECKS["deck-failed-check"]!, { ...DECKS["deck-failed"]!, retry: undefined } as InvestDeckCard]) {
      const out = view(card);
      expect(text(element(out, "ccard-title"))).toBe(card.name);
      expect(text(element(out, "ivcard-reason"))).toBe(card.failReason!);
      expect(out).not.toContain("다시 만들기");
      expect(out).not.toContain("ivdaily-actions");
      expect(paras(element(out, "ivcard-notes"))).toBe(3);
      expect(count(out, DISCLAIMER)).toBe(1);
    }
  });

  test("the word is 심층판 in every state (DD 0153 C): the app adds no 덱", () => {
    for (const [name, card] of Object.entries(DECKS)) expect([name, text(view(card))]).not.toContainEqual(expect.stringContaining("덱"));
    expect(Object.keys(DECKS).length).toBe(7);
  });

  test("덱 보기 on the report finds the deck card of the same message", () => {
    const deck = DECKS["deck-ready"]! as InvestDeckCard;
    messagesStore.set({ t1: { items: [{ id: "m1", cards: [DAILIES["daily-danger"]!, deck] }], draft: null, streaming: false, loading: false, loaded: true } as never });
    const out = view(DAILIES["daily-danger"]!);
    expect(element(out, "ivdaily-actions")).not.toContain("disabled");
  });
});

describe("다시 만들기: POST /api/invest/decks/:deckId/retry, no message (DD 0153 B; SERVER-CONTRACT › 심층판 › Again)", () => {
  const realFetch = globalThis.fetch;
  const calls: { method: string; url: string; body: unknown }[] = [];
  let next: () => Response | Promise<Response> = () => new Response("{}", { status: 500 });
  const json = (v: unknown, status: number) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
  beforeAll(() => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ method: init?.method ?? "GET", url: String(input), body: init?.body });
      return next();
    }) as unknown as typeof fetch;
    setToken("qa-tok");
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
    clearToken();
  });

  test("202: the server's card, back to making 0/N; one POST to the deck's route with no body, nothing sent to the thread", async () => {
    calls.length = 0;
    const making = DECKS["deck-making-0"]!;
    next = () => json({ card: { ...making, deckId: "dk_1127c" } }, 202);
    const card = await retryDeck("dk_1127c");
    expect(card).toEqual({ ...making, deckId: "dk_1127c" });
    expect(calls.length).toBe(1);
    expect(calls[0]!.method).toBe("POST");
    expect(new URL(calls[0]!.url, "http://x").pathname).toBe("/api/invest/decks/dk_1127c/retry");
    expect(calls[0]!.body).toBeUndefined();
    expect(sent).toEqual([]);
  });

  test("409 deck_making, 429 deck_day_cap and 404 come back with the server's sentence (what the card shows under its button)", async () => {
    for (const [status, code, message] of [
      [409, "deck_making", DECK_MAKING],
      [429, "deck_day_cap", DECK_DAY_CAP_SENTENCE],
      [404, "not_found", DECK_NOT_FOUND],
    ] as const) {
      next = () => json({ error: code, message }, status);
      const e = await retryDeck("dk_1127c").then(
        () => null,
        (x: unknown) => x,
      );
      expect(e).toBeInstanceOf(ApiError);
      expect([(e as ApiError).status, (e as ApiError).message]).toEqual([status, message]);
    }
  });
  test("askAgain: the press goes to the store — asking while the POST is out (an earlier sentence gone, the button loading), then the answer with asking off; 409 and 429 keep the button, 404 spends it", async () => {
    const card = DECKS["deck-failed"]!;
    const [M409, M429, M404] = [DECK_MAKING, DECK_DAY_CAP_SENTENCE, DECK_NOT_FOUND];
    // an earlier refusal on the card, then a press whose answer waits
    deckPresses.set({ [card.deckId]: { over: card, error: M409 } });
    let answer!: (r: Response) => void;
    next = () => new Promise<Response>((r) => (answer = r));
    const pressing = askAgain(card);
    expect(deckPresses.get()[card.deckId]).toEqual({ over: card, asking: true });
    const asking = view(card);
    expect(count(asking, "ccard-error")).toBe(0);
    expect(element(asking, "ivdaily-actions")).toContain('data-state="loading"');
    expect(element(asking, "ivdaily-actions")).toContain('aria-busy="true"');
    // the message brings the card again meanwhile (a new object): still busy, the POST is out for this deck
    expect(element(view({ ...card } as InvestDeckCard), "ivdaily-actions")).toContain('data-state="loading"');
    answer(json({ error: "deck_making", message: M409 }, 409));
    await pressing;
    expect(deckPresses.get()[card.deckId]).toEqual({ over: card, error: M409 });
    const refused = view(card);
    expect(text(element(refused, "ccard-error"))).toBe(M409);
    expect(element(refused, "ivdaily-actions")).toContain('data-state="idle"');
    const rewritten = view({ ...card } as InvestDeckCard);
    expect([count(rewritten, "ccard-error"), element(rewritten, "ivdaily-actions").includes('data-state="idle"')]).toEqual([0, true]);
    // 429 the same; 404 spends the one retry (the button goes)
    next = () => json({ error: "deck_day_cap", message: M429 }, 429);
    await askAgain(card);
    expect(deckPresses.get()[card.deckId]).toEqual({ over: card, error: M429 });
    next = () => json({ error: "not_found", message: M404 }, 404);
    await askAgain(card);
    expect(deckPresses.get()[card.deckId]).toEqual({ over: card, error: M404, spent: true });
    expect(view(card)).not.toContain("다시 만들기");
    // 202: the server's card with the message's closing sentence, nothing asking
    const making = { ...DECKS["deck-making-0"]!, disclaimer: undefined, deckId: card.deckId } as InvestDeckCard;
    next = () => json({ card: making }, 202);
    await askAgain(card);
    expect(deckPresses.get()[card.deckId]).toEqual({ over: card, card: answeredCard(card, making) });
    expect(view(card)).toContain('data-state="making"');
    // a network failure: the client's sentence, the button kept
    next = () => {
      throw new TypeError("Failed to fetch");
    };
    await askAgain(card);
    expect(deckPresses.get()[card.deckId]).toEqual({ over: card, error: toApiError(new TypeError("Failed to fetch")).message });
    expect(view(card)).toContain("다시 만들기");
    // a 202 without its card: the card's own sentence with its full stop, never the engine's English (DD 1722 ②)
    next = () => json({}, 202);
    await askAgain(card);
    expect(deckPresses.get()[card.deckId]).toEqual({ over: card, error: "지금은 다시 만들 수 없어요." });
    expect(text(element(view(card), "ccard-error"))).toBe("지금은 다시 만들 수 없어요.");
  });

  test("a press holds for the card it was pressed on: 202 draws the server's card; 409 and 429 the sentence under a kept button; 404 the sentence and no button", () => {
    const card = DECKS["deck-failed"]!;
    const making = { ...DECKS["deck-making-0"]!, deckId: card.deckId };
    deckPresses.set({ [card.deckId]: { over: card, card: making } });
    const after202 = view(card);
    expect(after202).toContain('data-state="making"');
    expect(after202).toMatch(/aria-label="만드는 중 · 0\/24장"/);
    expect(after202).not.toContain("다시 만들기");
    for (const [error, button] of [
      [DECK_MAKING, true],
      [DECK_DAY_CAP_SENTENCE, true],
      [DECK_NOT_FOUND, false],
    ] as const) {
      deckPresses.set({ [card.deckId]: { over: card, error, ...(button ? {} : { spent: true as const }) } });
      const out = view(card);
      expect(text(element(out, "ccard-error"))).toBe(error);
      // one flex item: .ccard-error is a flex row, and copy()'s sentences would each be an item of their own (side by side)
      expect(element(out, "ccard-error").startsWith('<p class="ccard-error" role="alert"><span>')).toBe(true);
      // through copy(): a two-sentence refusal is two sentence runs, so no line breaks inside a sentence's end
      expect(count(element(out, "ccard-error"), 'class="t-s"')).toBe(error.includes(". ") ? 2 : 0);
      expect(out.includes("다시 만들기")).toBe(button);
      // after a refusal the button keeps its own name, no ↻ 다시 시도하기 (the Button's error state) over "not now" (DD 1352)
      if (button) expect([text(element(out, "ivdaily-actions")), element(out, "ivdaily-actions").includes("<svg")]).toEqual(["다시 만들기", false]);
      expect(out).not.toContain("다시 시도하기");
      // under the button, above the foot
      expect(out.indexOf("ccard-error")).toBeGreaterThan(out.indexOf("ivcard-notes"));
      expect(out.indexOf("ccard-error")).toBeLessThan(out.indexOf("ivcard-foot"));
    }
  });

  test("the 202 card keeps the message's closing sentence, as the server's rewrite does (no A17 dropped and drawn again)", () => {
    const making = { ...DECKS["deck-making-0"]!, disclaimer: undefined, deckId: "dk_1127c" } as InvestDeckCard;
    const failed = DECKS["deck-failed"]!;
    expect(answeredCard(failed, making)).toEqual({ ...making, disclaimer: true });
    expect("disclaimer" in answeredCard({ ...failed, disclaimer: undefined }, { ...making, disclaimer: true })).toBe(false);
    deckPresses.set({ [failed.deckId]: { over: failed, card: answeredCard(failed, making) } });
    expect(count(view(failed), DISCLAIMER)).toBe(1);
  });

  test("the message brings the card again (another device retried, the retry failed too): the sentence and the hidden button go with the old card (DD 1317)", () => {
    const card = DECKS["deck-failed"]!;
    deckPresses.set({ [card.deckId]: { over: card, error: DECK_NOT_FOUND, spent: true } });
    // the server's rewrite: the same deck failed again, no retry (a new object in the message)
    const again = { ...card, retry: undefined } as InvestDeckCard;
    const out = view(again);
    expect(count(out, "ccard-error")).toBe(0);
    expect(out).not.toContain("다시 만들기");
    expect(text(element(out, "ivcard-reason"))).toBe(card.failReason!);
    // a 202 answer gives way to the message's own card as the job moves
    deckPresses.set({ [card.deckId]: { over: card, card: { ...DECKS["deck-making-0"]!, deckId: card.deckId } } });
    expect(view({ ...DECKS["deck-making"]!, deckId: card.deckId })).toMatch(/aria-label="만드는 중 · 12\/24장"/);
    // another deck's press is not this card's
    deckPresses.set({ dk_other: { over: card, error: DECK_NOT_FOUND, spent: true } });
    expect(count(view(card), "ccard-error")).toBe(0);
    expect(view(card)).toContain("다시 만들기");
  });

});

describe("the deck's PDF in the archive's sheet: its size and time from 보관함, none made up (DD 1317 ③)", () => {
  const realFetch = globalThis.fetch;
  let list: unknown[] = [];
  let reads = 0;
  // a slow list: the answer waits until the test lets it go
  let hold: Promise<void> | null = null;
  const PDF_FILE = { id: "f_deck_1127", filename: "11월 27일 일일 심층판.pdf", mime: "application/pdf", size: 3_312_527, url: "/api/attachments/f_deck_1127/raw", threadId: "t1", createdAt: Date.now() - 46 * 60_000 };
  const sheet = (a: MediaFile) => text(html(createElement(MediaView, { a, api: { close() {}, setBusy() {} } })));
  beforeAll(() => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (new URL(String(input), "http://x").pathname === "/api/attachments") {
        reads++;
        if (hold) await hold;
        return new Response(JSON.stringify(list), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response("{}", { status: 404, headers: { "Content-Type": "application/json" } });
    }) as unknown as typeof fetch;
    setToken("qa-tok");
  });
  afterEach(() => {
    attachmentsRes.reset();
    list = [];
    reads = 0;
    hold = null;
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
    clearToken();
  });

  test("a file whose size and time are unknown: the kind, the preview, 새 창에서 열기 and 지우기; no 크기 / 올린 때 line, no 0B, no 1970", () => {
    const out = sheet({ id: "f_old", filename: "11월 27일 일일 심층판.pdf", mime: "application/pdf", url: "/api/attachments/f_old/raw", threadId: null });
    expect(out).toContain("종류PDF");
    expect(out).toContain("새 창에서 열기");
    expect(out).toContain("보관함에서 지우기");
    for (const gone of ["크기", "올린 때", "0B", "1970"]) expect([gone, out.includes(gone)]).toEqual([gone, false]);
  });

  test("the archive's own file: both lines as before", () => {
    const out = sheet(PDF_FILE);
    expect(out).toContain("크기3.2MB");
    expect(out).toContain("올린 때46분 전");
  });

  test("deckFile, at once (DD 1722 ①): the cached list's file as it is; not in it, what the card knows (name, kind, raw url, no size or time) while the list is read behind it, once; the next open has the list's file; no file, nothing", async () => {
    const card = DECKS["deck-ready"]!;
    const known = { id: "f_deck_1127", filename: "11월 27일 일일 심층판.pdf", mime: "application/pdf", url: "/api/attachments/f_deck_1127/raw", threadId: null };
    attachmentsRes.set(() => [PDF_FILE as never]);
    expect(deckFile(card)).toEqual(PDF_FILE as never);
    expect(reads).toBe(0);
    // not read yet, and the list's answer is slow: the card's file at once (not a promise), one read started
    attachmentsRes.reset();
    list = [PDF_FILE];
    let release!: () => void;
    hold = new Promise<void>((r) => (release = r));
    const first = deckFile(card);
    expect(first).not.toBeInstanceOf(Promise);
    expect(first).toEqual(known);
    expect(sheet(first!)).not.toMatch(/크기|올린 때|0B|1970/);
    expect(reads).toBe(1);
    // the sheet's own call: it opens the card's file at once and returns nothing to wait on; the read in flight is not
    // asked twice
    const opened: unknown[][] = [];
    const sheetOpen = deckSheet.open;
    deckSheet.open = (...args) => void opened.push(args);
    try {
      expect(openDeck(card, null) as unknown).toBeUndefined();
    } finally {
      deckSheet.open = sheetOpen;
    }
    expect(opened).toEqual([[known, null]]);
    expect(reads).toBe(1);
    release();
    await attachmentsRes.load();
    hold = null;
    expect(deckFile(card)).toEqual(PDF_FILE as never);
    expect(reads).toBe(1);
    // a list read before the deck was made: not in it, so the card's file again, and the list read again for next time
    attachmentsRes.set(() => [{ ...PDF_FILE, id: "f_other" } as never]);
    expect(deckFile(card)).toEqual(known);
    expect(reads).toBe(2);
    await attachmentsRes.load();
    expect(deckFile(card)).toEqual(PDF_FILE as never);
    expect(deckFile(DECKS["deck-deleted"]!)).toBeNull();
    expect(reads).toBe(2);
  });

  test("심층판 보기 on a daily card: the deck card of the same message, its PDF in the sheet, once; another message or deck, nothing", () => {
    const daily = DAILIES["daily-danger"]!;
    const deckId = daily.deck.deckId!;
    const deck = { ...DECKS["deck-ready"]!, deckId } as InvestDeckCard;
    messagesStore.set({ t9: { items: [{ id: "m9", cards: [daily, deck] }, { id: "m8", cards: [daily] }], draft: null, streaming: false, loading: false, loaded: true } as never });
    attachmentsRes.set(() => [PDF_FILE as never]);
    const opened: unknown[][] = [];
    const sheetOpen = deckSheet.open;
    deckSheet.open = (...args) => void opened.push(args);
    try {
      const source = { tagName: "BUTTON" } as unknown as HTMLElement;
      openDailyDeck("t9", "m9", deckId, source);
      expect(opened).toEqual([[PDF_FILE, source]]);
      // its deck card is not in this message, or the id is another deck's, or there is none: nothing opens
      openDailyDeck("t9", "m8", deckId, null);
      openDailyDeck("t9", "m9", "dk_other", null);
      openDailyDeck("t9", "m9", undefined, null);
      openDailyDeck("t_other", "m9", deckId, null);
      expect(opened.length).toBe(1);
    } finally {
      deckSheet.open = sheetOpen;
      messagesStore.set({});
    }
    expect(reads).toBe(0);
  });
});
