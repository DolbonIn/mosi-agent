// The approval card's call script (screens/chat/cards/ApprovalCard.tsx): the words the agent will say go through
// glued() as a reply's words do, in their quotes, so a time of day never splits ("내일 오후 / 3시에" at 430 in both
// engines, MF 1209), and the paragraph takes t-copy (pretty) so its last line is not one lone word ("될까요?”"), now that
// glued() keeps a number and its unit together as pretty needs (DD 1305, 1603). The layout itself is checked in browsers
// by qa/lines.spec.mjs (QA_ONLY=cards)
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ApprovalCard as Approval, ToolActivity } from "@pickle/protocol";
import { ApprovalCard } from "../src/screens/chat/cards/ApprovalCard";

const CALL = "안녕하세요, 하늘 님 대신 연락드렸어요. 내일 오후 3시에 진료 예약이 가능한지 여쭤봐도 될까요?";
const tools: ToolActivity[] = [{ id: "t1", name: "sys_phone_call", title: "전화 걸기", state: "needs_approval", startedAt: 0 }];
const card = (message: string): Approval => ({
  type: "approval",
  approvalId: "ap1",
  title: "가온치과에 전화할까요?",
  detail: `02-****-1234로 전화해서 이렇게 전할게요: “${message}”`,
  status: "pending",
  call: { target: "가온치과", number: "02-****-1234", message },
});
const markup = (message: string) => renderToStaticMarkup(createElement(ApprovalCard, { card: card(message), threadId: "th1", tools, interactive: true }));
/** the script's inner markup, [x] for a glued span (.t-glue), | for a break box (.t-brk) */
const script = (message: string) => {
  const m = /<p class="appr-script t-copy">([\s\S]*?)<\/p>/.exec(markup(message));
  expect(m).not.toBeNull();
  return m![1]!.replaceAll('<span class="t-brk"></span>', "|").replaceAll('<span class="t-glue">', "[").replaceAll("</span>", "]");
};
const plain = (s: string) => s.replace(/[[\]|]/g, "");

describe("the call script (ApprovalCard)", () => {
  test("a time of day glued whole, the words and their quotes as written", () => {
    const s = script(CALL);
    expect(s).toContain("내일 [오후 3시에] 진료");
    expect(plain(s)).toBe(`“${CALL}”`);
  });

  test("the quotes are glued with the words, not drawn outside them: the opening one with its letter, the closing one with the mark before it", () => {
    const s = script(CALL);
    expect(s.startsWith("[“안]녕하세요,")).toBe(true);
    expect(s.endsWith("될까요[?”]")).toBe(true);
  });

  test("a clock, a bare hour with 반, and the line the model broke stay as written", () => {
    const msg = "안녕하세요. 12월 3일 오전 10:30 예약을 오후 2시 반으로 바꿀 수 있을까요?\n안 되면 문자로 알려 주세요.";
    const s = script(msg);
    expect(s).toContain("[오전 10:30] 예약을 [오후 2시 반으로] 바꿀");
    expect(plain(s)).toBe(`“${msg}”`);
    expect(plain(s).split("\n")).toEqual([`“안녕하세요. 12월 3일 오전 10:30 예약을 오후 2시 반으로 바꿀 수 있을까요?`, "안 되면 문자로 알려 주세요.”"]);
  });

  test("the script paragraph takes t-copy (pretty) itself, and it is the only paragraph of the script", () => {
    const out = markup(CALL);
    const classes = [...out.matchAll(/class="([^"]*\bappr-script\b[^"]*)"/g)].map((m) => m[1]);
    expect(classes).toEqual(["appr-script t-copy"]);
    expect(out).toContain('<p class="appr-script t-copy">');
  });

  test("the script fills its row (flex: 1): shrink-wrapped to its widest line, WebKit's pretty breaks that line though it fits", () => {
    const css = readFileSync(join(import.meta.dir, "../src/screens/chat/cards/cards.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const rule = /(?:^|\n)\.appr-script \{([^}]*)\}/.exec(css);
    expect(rule).not.toBeNull();
    const decl = rule![1]!.split(";").map((d) => d.trim()).filter(Boolean);
    expect(decl).toContain("flex: 1");
    expect(decl).toContain("min-width: 0");
    expect(decl).toContain("white-space: pre-wrap");
  });

  test("what pretty leans on: a number and its unit go glued, so rebalanced lines never split them", () => {
    const s = script("주문하신 케이크(2호, 3만 5천 원)를 찾으러 가도 될까요? 세트 메뉴가 1인 4,500 원 · 2인 8,000 원이 맞나요?");
    expect(s).toContain("[3만 5천 원)를]");
    expect(s).toContain("1인 [4,500 원 ·] 2인 [8,000 원이]");
  });
});
