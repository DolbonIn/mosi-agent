/**
 * The 08:00 report card's call line (DD 1111; snap-alert-1-b's InvestDailyCard.call, calls.stage DD 2016 §5): the
 * server's own line (invest/cards.ts callText) drawn as the alert card draws it, last in the stage group, right after
 * what the call was placed for. CallLine boxes each " · " part (the " ·" on the part before, the mark in the first), so
 * a line breaks after " · " first: the alert and stop cards' line too.
 */
import { describe, expect, test } from "bun:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Card, InvestDailyCard } from "@pickle/protocol";
import { callText } from "../../server/src/invest/cards.ts";
import { CardView } from "../src/screens/chat/cards/CardView";
import { copy } from "../src/ui/Text";
import { DAILIES } from "./invest-fixtures";

const view = (card: Card) => renderToStaticMarkup(createElement(CardView, { card, messageId: "m1", threadId: "t1", tools: [], onSend: () => {}, interactive: true }));
const text = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\u00a0/g, " ");
/** the stage group's lines in order: stage, pending, move, call */
function group(html: string): string[] {
  const at = html.indexOf('<div class="ivdaily-stage">');
  const g = html.slice(at, html.indexOf("</div>", at));
  return [...g.matchAll(/<p class="([^"]+)"( data-ok="[a-z]+")?/g)].map((m) => (m[2] ? "call" : m[1]!.includes("ivdaily-pending") ? "pending" : m[1]!.includes("ivdaily-sub") ? "move" : m[1]!.includes("ivdaily-stage-line") ? "stage" : m[1]!));
}
const callOf = (html: string) => {
  const at = html.indexOf('<p class="ivcall" data-ok=');
  return at < 0 ? null : html.slice(at, html.indexOf("</p>", at) + 4);
};
/** 11-27 08:01 KST */
const AT = Date.UTC(2026, 10, 26, 23, 1);
const withCall = (name: string, call: InvestDailyCard["call"]) => ({ ...DAILIES[name]!, call }) as Card;

describe("the report card's call line (DD 1111)", () => {
  test("last in the stage group, right after the move line: 전화로 알렸어요 · 08:01, no mark", () => {
    const html = view(withCall("daily-move", callText({ ok: true, at: AT })));
    expect(group(html)).toEqual(["stage", "pending", "move", "call"]);
    const line = callOf(html)!;
    expect(line).toContain('data-ok="true"');
    expect(line).not.toContain("sigmark");
    expect(text(line)).toBe("전화로 알렸어요 · 08:01");
  });

  test("a day with no move line: still the group's last, after the pending line", () => {
    const html = view(withCall("daily-first", callText({ ok: false, at: AT, reason: "daily_limit" })));
    expect(DAILIES["daily-first"]!.stageSub).toBeUndefined();
    expect(group(html)).toEqual(["stage", "pending", "call"]);
  });

  test("no call, no line: the group ends on the move line", () => {
    const html = view(DAILIES["daily-move"]! as Card);
    expect(group(html)).toEqual(["stage", "pending", "move"]);
    expect(callOf(html)).toBeNull();
  });

  test("a call that did not go: the half mark first, in the first part's box; the parts split at ' · ', the dot kept before", () => {
    for (const reason of ["not_verified", "not_configured", "daily_limit", "failed"] as const) {
      const call = callText({ ok: false, at: AT, reason });
      const line = callOf(view(withCall("daily-danger", call)))!;
      expect(line).toMatch(/^<p class="ivcall" data-ok="false"><span class="ivcall-part"><svg class="sigmark[^"]*"[^>]*data-signal="caution"/);
      expect(line.split('class="sigmark').length - 1).toBe(1);
      // the space between the parts outside their boxes (a trailing space inside an inline-block is not drawn)
      expect(line).toContain('</span> <span class="ivcall-part">');
      const parts = [...line.matchAll(/<span class="ivcall-part">(.*?)<\/span>(?= |<\/p>)/g)].map((m) => text(m[1]!));
      const [head, why] = call.text.split(" · ");
      expect([reason, parts]).toEqual([reason, [`${head} ·`, why]]);
      // inside each part the words as copy() ties them (the whole line went through copy() before the parts)
      for (const p of [`${head} ·`, why!]) expect(line).toContain(renderToStaticMarkup(createElement(Fragment, null, copy(p, { sentences: false }))));
      expect(text(line)).toBe(call.text);
    }
  });
});
