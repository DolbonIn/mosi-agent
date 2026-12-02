// The call card down to the island in one place (lowerCallCard, DD 0157): its 접기 (setCallOpen(false)) and a
// notification tap (app/push.ts's openTarget, DD 0134) both go through callState's lowerCallCard, in the entry: one
// change heard, at once, the call going on; nothing with no call or the card down already. callStore.ts is not imported
// here (qa/audio-unlock.test.ts swaps that module for the whole process with mock.module, so what an import gets would
// hang on the file order): setCallOpen runs in a fresh bun, and what setCallOpen and openTarget call is read from their
// text; the tap itself is qa/nav-tabpush.test.ts's (one change heard, the card down before the tab moves).
//   bun test ./qa/call-card.test.ts
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { callStore, IDLE_CALL, lowerCallCard } from "../src/screens/chat/call/callState";

const src = (p: string) => readFileSync(join(import.meta.dir, "../src", p), "utf8");
/** the open flag at every change heard while `run` runs */
const heard = (run: () => void) => {
  const seen: boolean[] = [];
  const off = callStore.subscribe(() => seen.push(callStore.get().open));
  try {
    run();
  } finally {
    off();
  }
  return seen;
};
/** a function's lines in a file's text, from its declaration to the first line that closes it ("" when not there) */
const body = (text: string, decl: string) => {
  const at = text.indexOf(decl);
  return at < 0 ? "" : text.slice(at, text.indexOf("\n}\n", at) + 2);
};

/**
 * setCallOpen in a fresh bun (callStore.ts as it is, not this process's mock): the open flag heard at each step, and
 * the island after a 접기 while the call is still connecting with the island held open (a long-press; the island
 * watcher leaves it then, so only setCallOpen folds it)
 */
const freshSetCallOpen = () => {
  const call = join(import.meta.dir, "../src/screens/chat/call");
  const script = `
    const { callStore, IDLE_CALL } = await import(${JSON.stringify(join(call, "callState.ts"))});
    const { islandStore } = await import(${JSON.stringify(join(import.meta.dir, "../src/app/island.ts"))});
    const { setCallOpen } = await import(${JSON.stringify(join(call, "callStore.ts"))});
    const heard = (run) => { const seen = []; const off = callStore.subscribe(() => seen.push(callStore.get().open)); try { run(); } finally { off(); } return seen; };
    const out = {};
    callStore.set({ ...IDLE_CALL, active: true, open: true, threadId: "t1", phase: "listening", muted: true });
    out.fold = heard(() => setCallOpen(false));
    const s = callStore.get(); out.after = [s.active, s.open, s.threadId, s.phase, s.muted];
    out.foldAgain = heard(() => setCallOpen(false));
    out.open = heard(() => setCallOpen(true));
    callStore.set(IDLE_CALL);
    out.noCall = heard(() => { setCallOpen(false); setCallOpen(true); });
    islandStore.patch({ call: { name: "깽이", startedAt: 0, muted: false, speaker: true, expanded: true, held: true, amplitude: 0 } });
    callStore.set({ ...IDLE_CALL, active: true, open: true, threadId: "t1", phase: "connecting" });
    setCallOpen(false);
    const c = islandStore.get().call; out.connectingHeld = [callStore.get().open, c && c.expanded, c && c.held];
    console.log(JSON.stringify(out));`;
  const r = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
  const last = r.stdout.toString().trim().split("\n").at(-1) ?? "";
  return { code: r.exitCode, out: last.startsWith("{") ? JSON.parse(last) : r.stderr.toString().slice(0, 400) };
};

afterEach(() => callStore.set(IDLE_CALL));

describe("lowerCallCard (callState)", () => {
  test("the card up: down at once, one change heard; the call goes on (active, its thread, what it is doing, mute)", () => {
    callStore.set({ ...IDLE_CALL, active: true, open: true, threadId: "t1", phase: "speaking", muted: true });
    expect(heard(lowerCallCard)).toEqual([false]);
    const s = callStore.get();
    expect([s.active, s.open, s.threadId, s.phase, s.muted]).toEqual([true, false, "t1", "speaking", true]);
  });

  test("the card down already (the island showing): nothing heard, nothing changed", () => {
    callStore.set({ ...IDLE_CALL, active: true, open: false, threadId: "t1", phase: "listening" });
    const before = callStore.get();
    expect(heard(lowerCallCard)).toEqual([]);
    expect(callStore.get()).toBe(before);
  });

  test("no call: nothing heard, nothing changed", () => {
    const before = callStore.get();
    expect(heard(lowerCallCard)).toEqual([]);
    expect(callStore.get()).toBe(before);
  });

  test("in the entry: callState imports nothing of the call's lazy chunk (callStore.ts, voice, speech) nor the island", () => {
    const imports = src("screens/chat/call/callState.ts").match(/^import .*$/gm) ?? [];
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((l) => /callStore|voice|speech|island/.test(l))).toEqual([]);
  });
});

describe("one place for the card going down", () => {
  test("setCallOpen (a fresh bun): 접기 down at once, one change heard, the call going on; again with the card down, or with no call, nothing heard; setCallOpen(true) opens it as before; 접기 while connecting with the island held open folds the island too (DD 0952 Q2b)", () => {
    expect(freshSetCallOpen()).toEqual({
      code: 0,
      out: {
        fold: [false],
        after: [true, false, "t1", "listening", true],
        foldAgain: [],
        open: [true],
        noCall: [],
        connectingHeld: [false, false, false],
      },
    });
  });

  test("setCallOpen(false) (the card's 접기, Escape) goes through lowerCallCard; setCallOpen(true) opens it as before", () => {
    const fn = body(src("screens/chat/call/callStore.ts"), "export function setCallOpen(");
    expect(fn).toContain("else lowerCallCard();");
    expect(fn).toContain("if (open) callStore.patch({ open: true });");
    expect(fn).not.toContain("patch({ open })");
    expect(fn).not.toContain("open: false");
  });

  test("a notification tap: openTarget's first line is lowerCallCard(), and push.ts writes nothing of the call itself", () => {
    const push = src("app/push.ts");
    const fn = body(push, "export function openTarget(");
    expect(fn.split("\n")[1]?.trim()).toBe("lowerCallCard();");
    expect(push).not.toContain("callStore");
  });
});
