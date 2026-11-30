// 투자's lock-screen question (screens/more/invest/pushAsk.tsx; DD 2330 §2 as DD 0344 §1–§3 put it, lead 2331b): when
// the paper is there, and what 알림 허용하기 leaves, in DD's words. The browser stands behind fake deps.
//   bun test ./qa/invest-push.test.ts
import { describe, expect, test } from "bun:test";
import type { PushState } from "../src/app/push";
import {
  allowPush,
  paperAfterAllow,
  paperOf,
  PUSH_ASK_ALLOW,
  PUSH_ASK_BODY,
  PUSH_ASK_ERROR,
  PUSH_ASK_INVALID,
  PUSH_ASK_LATER,
  PUSH_ASK_TITLE,
  type PushAskDeps,
} from "../src/screens/more/invest/pushAsk";

describe("the paper's words (DD 2330 §2, DD 0344 §3)", () => {
  test("title, body, the two buttons, and the two lines in their place", () => {
    expect(PUSH_ASK_TITLE).toBe("앱을 닫아 두어도 알릴까요?");
    expect(PUSH_ASK_BODY).toBe("규칙에 닿으면 잠금 화면에 알려요. 종목과 무슨 일인지만 보이고 금액은 보이지 않아요.");
    expect(PUSH_ASK_ALLOW).toBe("알림 허용하기");
    expect(PUSH_ASK_LATER).toBe("나중에");
    expect(PUSH_ASK_INVALID).toBe("이 기기로는 알림을 보낼 수 없어요.");
    expect(PUSH_ASK_ERROR).toBe("지금은 켤 수 없어요. 다음에 앱을 열 때 다시 해 볼게요.");
  });
});

describe("paperOf: a rule, push askable, no 나중에 (DD 0344 §1)", () => {
  const base = { rules: 1, askable: true as boolean | null, later: false, result: null };
  test("all three: the question (the first rule's save, or rules made in the chat)", () => {
    expect(paperOf(base)).toBe("ask");
    expect(paperOf({ ...base, rules: 4 })).toBe("ask");
  });
  test("no rule (all deleted, or none yet): none", () => {
    expect(paperOf({ ...base, rules: 0 })).toBe("hidden");
  });
  test("not askable (push_off, unsupported, answered), or still asking the key: none", () => {
    expect(paperOf({ ...base, askable: false })).toBe("hidden");
    expect(paperOf({ ...base, askable: null })).toBe("hidden");
  });
  test("나중에 said on this device: none", () => {
    expect(paperOf({ ...base, later: true })).toBe("hidden");
  });
  test("a press's result stands for the visit, whatever the conditions", () => {
    expect(paperOf({ ...base, result: "hidden" })).toBe("hidden");
    expect(paperOf({ ...base, askable: false, result: "invalid" })).toBe("invalid");
    expect(paperOf({ ...base, rules: 0, result: "error" })).toBe("error");
  });
});

describe("paperAfterAllow: DD 0344 §3's table", () => {
  test("the prompt closed unanswered: the question again (null)", () => {
    expect(paperAfterAllow("default", null)).toBeNull();
  });
  test("denied: gone", () => {
    expect(paperAfterAllow("denied", null)).toBe("hidden");
  });
  test("granted: subscribed and off go quietly, invalid and any other answer say so", () => {
    expect(paperAfterAllow("granted", "subscribed")).toBe("hidden");
    expect(paperAfterAllow("granted", "off")).toBe("hidden");
    expect(paperAfterAllow("granted", "invalid")).toBe("invalid");
    for (const s of ["error", "unsupported", "no_permission"] as const) expect(paperAfterAllow("granted", s)).toBe("error");
  });
});

function fake(o: { perm?: NotificationPermission | "throw" | "none"; current?: NotificationPermission; state?: PushState } = {}) {
  const calls = { request: 0, sync: 0 };
  const deps: PushAskDeps = {
    askable: async () => true,
    request: async () => {
      calls.request++;
      if (o.perm === "throw") throw new Error("no promise form");
      return (o.perm === "none" ? undefined : (o.perm ?? "granted")) as NotificationPermission;
    },
    current: () => o.current ?? "default",
    sync: async () => (calls.sync++, o.state ?? "subscribed"),
    laterSaid: () => false,
    sayLater: () => {},
  };
  return { deps, calls };
}

describe("allowPush: the prompt, then the subscription", () => {
  test("granted and subscribed: gone, one prompt, one subscription", async () => {
    const f = fake();
    expect(await allowPush(f.deps)).toBe("hidden");
    expect(f.calls).toEqual({ request: 1, sync: 1 });
  });
  test("granted, refused or failed: the line", async () => {
    expect(await allowPush(fake({ state: "invalid" }).deps)).toBe("invalid");
    expect(await allowPush(fake({ state: "error" }).deps)).toBe("error");
    expect(await allowPush(fake({ state: "off" }).deps)).toBe("hidden");
  });
  test("denied: gone, no subscription; unanswered: the question again, no subscription", async () => {
    const d = fake({ perm: "denied" });
    expect(await allowPush(d.deps)).toBe("hidden");
    expect(d.calls.sync).toBe(0);
    const u = fake({ perm: "default" });
    expect(await allowPush(u.deps)).toBeNull();
    expect(u.calls.sync).toBe(0);
  });
  test("an older browser (throws, or returns nothing): the permission as it reads after", async () => {
    expect(await allowPush(fake({ perm: "throw", current: "denied" }).deps)).toBe("hidden");
    expect(await allowPush(fake({ perm: "throw", current: "default" }).deps)).toBeNull();
    const n = fake({ perm: "none", current: "granted", state: "invalid" });
    expect(await allowPush(n.deps)).toBe("invalid");
    expect(n.calls.sync).toBe(1);
  });
});
