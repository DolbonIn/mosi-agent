// A tapped notification lands its thread on the message it names (screens-chat 1946, DD 1955 3–5): where the list
// stands (landingStop), every row naming its message (data-mid) so the thread can find it, the band's times, when the
// band starts (once its screen has come in: showLandBand, DD 2045-c), a band held while the list glides (DD 2207) and
// when a glide has stopped (whenStill), and what tells that the person takes over a landing (a key that scrolls, a scroll
// of theirs: scrollKey, seenRow, seenMoved). The landing itself (the scroll, the band on screen, the hold while late
// layout moves the row) is the probe's: SSR draws no layout.
//   bun test ./qa/thread-landing.test.ts
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Message, Thread } from "@pickle/protocol";
import { LAND_BAND_MS, LAND_ENTER_WAIT_MS, LAND_GAP, landingStop, scrollKey, seenMoved, seenRow, showLandBand, TOP_CLEAR, whenStill } from "../src/screens/chat/landing";
import { MessageRow, type RowContext } from "../src/screens/chat/Messages";

const CSS = readFileSync(join(import.meta.dir, "../src/screens/chat/chat.css"), "utf8");

describe("where the list stands", () => {
  // the scroller's top padding (120) clears the top bar by TOP_CLEAR: the bar ends at 108, the head goes to 116
  test("the message's head 8 px under the top bar (DD 1955 4): 4 px above the padding line, rounded", () => {
    expect(TOP_CLEAR).toBe(12);
    expect(LAND_GAP).toBe(8);
    expect(landingStop(1000, 120, 5000, 800)).toBe(884);
    expect(landingStop(1000.4, 120.2, 5000, 800)).toBe(884);
    expect(landingStop(1000, 96, 5000, 800)).toBe(908);
  });
  test("a message at the top of the thread: 0, never above it", () => {
    expect(landingStop(50, 120, 5000, 800)).toBe(0);
    expect(landingStop(0, 120, 5000, 800)).toBe(0);
  });
  test("going there would pass the bottom: the end, as opened without one (DD 1955 4)", () => {
    // the furthest the list goes is 5000 − 800 = 4200; a stop a pixel short of it still counts as the end
    expect(landingStop(116 + 4198, 120, 5000, 800)).toBe(4198);
    expect(landingStop(116 + 4199, 120, 5000, 800)).toBe("end");
    expect(landingStop(116 + 4200, 120, 5000, 800)).toBe("end");
    expect(landingStop(6000, 120, 5000, 800)).toBe("end");
  });
  test("a thread shorter than the screen: the end", () => {
    expect(landingStop(200, 120, 700, 800)).toBe("end");
    expect(landingStop(0, 120, 800, 800)).toBe("end");
  });
});

describe("every row names its message (the thread finds the row to land on by data-mid)", () => {
  const ctx = (thread?: Thread): RowContext => ({ threadId: thread?.id ?? "t_main", thread, agentName: "모시", agentSpec: { hue: 200, shape: "round", eyes: "dot" } as RowContext["agentSpec"], onSend: () => {}, onRetry: () => {}, folds: new Map() });
  const row = (m: Partial<Message>, thread?: Thread, extra: object = {}) =>
    renderToStaticMarkup(createElement(MessageRow as never, { m: { id: "m_x1", threadId: thread?.id ?? "t_main", role: "user", text: "안녕", cards: [], tools: [], attachments: [], createdAt: 1, ...m }, ctx: ctx(thread), failed: false, fresh: false, ...extra } as never));
  const friend = { id: "t_f", kind: "friend", title: "서연", peer: { userId: "u_s", displayName: "서연", agentName: "콩이" } } as unknown as Thread;
  const mid = (markup: string) => markup.match(/data-mid="([^"]*)"/g) ?? [];
  test("mine, the agent's, an event, the running answer: the row's root carries the id, once", () => {
    for (const markup of [row({}), row({ role: "assistant", text: "네" }), row({ role: "event", text: "통화를 마쳤어요" }), row({ role: "assistant", text: "쓰는 중" }, undefined, { live: true, streaming: true })]) {
      expect(mid(markup)).toEqual(['data-mid="m_x1"']);
      expect(markup.indexOf('data-mid="m_x1"')).toBeLessThan(markup.indexOf(">"));
    }
  });
  test("a friend thread: their line, their agent's, mine", () => {
    for (const author of [{ kind: "peer", name: "서연 님" }, { kind: "peer-agent", name: "콩이" }, { kind: "me", name: "하늘" }] as Message["author"][]) {
      const markup = row({ role: author!.kind === "me" ? "user" : author!.kind === "peer" ? "user" : "assistant", author }, friend);
      expect(mid(markup)).toEqual(['data-mid="m_x1"']);
    }
  });
  test("a failed line of mine keeps its id beside the failed mark", () => {
    const markup = renderToStaticMarkup(createElement(MessageRow as never, { m: { id: "m_x2", threadId: "t_main", role: "user", text: "안녕", cards: [], tools: [], attachments: [], createdAt: 1 }, ctx: ctx(), failed: true, fresh: false } as never));
    expect(mid(markup)).toEqual(['data-mid="m_x2"']);
    expect(markup).toContain("data-failed");
  });
});

describe("the band behind a landed message (DD 1955 3, 5)", () => {
  const rule = CSS.slice(CSS.indexOf(".msg-row[data-landed]::before"));
  const body = rule.slice(rule.indexOf("{") + 1, rule.indexOf("}"));
  test("var(--fill), nothing else: no blue, no other colour", () => {
    expect(body).toContain("background: var(--fill);");
    expect(body).not.toMatch(/accent|blue|#[0-9a-f]{3,6}|rgb\(/i);
  });
  test("0.6 s as it is, then gone over 0.6 s, once; the times are DD's, not a --dur token (1 ms under reduced motion)", () => {
    expect(body).toMatch(/animation: msg-land-band 600ms var\(--ease-fade\) 600ms both;/);
    expect(body).not.toContain("--dur-");
    expect(body).not.toContain("infinite");
    expect(LAND_BAND_MS).toBe(1200);
    const kf = CSS.slice(CSS.indexOf("@keyframes msg-land-band"));
    expect(kf.slice(0, kf.indexOf("}\n}") + 3).replace(/\s+/g, " ")).toBe("@keyframes msg-land-band { from { opacity: 1; } to { opacity: 0; } }");
  });
  test("behind the row's content, the scroller's width (showLandBand sets --land-left / --land-width)", () => {
    expect(body).toContain("z-index: -1;");
    expect(body).toContain("left: var(--land-left, 0);");
    expect(body).toContain("width: var(--land-width, 100%);");
    expect(body).toContain("pointer-events: none;");
    const host = CSS.slice(CSS.indexOf(".msg-row[data-landed],"));
    expect(host.slice(0, host.indexOf("}"))).toMatch(/position: relative;\s+isolation: isolate;/);
  });
  test("held while the list glides (DD 2207): no animation, so opacity 1 until it plays", () => {
    const held = CSS.slice(CSS.indexOf('.msg-row[data-landed="hold"]::before'));
    expect(held.slice(0, held.indexOf("}")).replace(/\s+/g, " ")).toBe('.msg-row[data-landed="hold"]::before, .msg-event[data-landed="hold"]::before { animation: none; ');
    // after the playing rule, so it wins (the same specificity)
    expect(CSS.indexOf('.msg-row[data-landed="hold"]::before')).toBeGreaterThan(CSS.indexOf(".msg-row[data-landed]::before"));
  });
});

describe("when the band starts (DD 2045-c 1, 3): once its screen has come in, never during the push", () => {
  // the row and its scroller as showLandBand reads and writes them (no DOM here)
  const fake = () => {
    const props = new Map<string, string>();
    let sets = 0;
    const handlers = new Set<(e: { animationName: string }) => void>();
    const row = {
      isConnected: true,
      dataset: {} as Record<string, string>,
      style: { setProperty: (k: string, v: string) => (sets++, props.set(k, v)), removeProperty: (k: string) => props.delete(k) },
      getBoundingClientRect: () => ({ left: 36 }),
      addEventListener: (_: string, fn: (e: { animationName: string }) => void) => handlers.add(fn),
      removeEventListener: (_: string, fn: (e: { animationName: string }) => void) => handlers.delete(fn),
    };
    const scroller = { getBoundingClientRect: () => ({ left: 16 }), clientLeft: 0, clientWidth: 390 };
    const end = (animationName: string) => [...handlers].forEach((fn) => fn({ animationName }));
    return { row, scroller, props, handlers, end, marked: () => "landed" in row.dataset, sets: () => sets };
  };
  const show = (f: ReturnType<typeof fake>, entered: Promise<unknown> | null, wait?: number, hold?: boolean) => showLandBand(f.scroller as never, f.row as never, entered, { wait, hold });
  const settled = (p: Promise<void>) => Promise.race([p.then(() => true), tick(1).then(() => false)]);
  const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
  let release = () => {};
  const pending = () => new Promise<void>((r) => (release = r));

  test("no word of the screen (null): at once, the scroller's width from its left edge", () => {
    const f = fake();
    show(f, null);
    expect(f.marked()).toBe(true);
    expect(f.props.get("--land-left")).toBe("-20px");
    expect(f.props.get("--land-width")).toBe("390px");
  });
  test("while the screen comes in: nothing drawn (no mark, no geometry); when it is in: drawn", async () => {
    const f = fake();
    show(f, pending());
    await tick(5);
    expect(f.marked()).toBe(false);
    expect(f.props.size).toBe(0);
    release();
    await tick();
    expect(f.marked()).toBe(true);
    expect(f.props.get("--land-width")).toBe("390px");
  });
  test("a screen already in (a resolved word): before the next frame, not a timer later", async () => {
    const f = fake();
    show(f, Promise.resolve());
    await Promise.resolve();
    expect(f.marked()).toBe(true);
  });
  test("a word that fails (a rejected promise; whenEntered never rejects, team-lead 0353 M7): at once, as a screen already in, not the wait later", async () => {
    const f = fake();
    show(f, Promise.reject(new Error("gone")));
    await tick();
    expect(f.marked()).toBe(true);
  });
  test("the word never comes: it starts after the wait (1.0 s), once", async () => {
    expect(LAND_ENTER_WAIT_MS).toBe(1000);
    const f = fake();
    show(f, pending(), 30);
    await tick(10);
    expect(f.marked()).toBe(false);
    await tick(40);
    expect(f.marked()).toBe(true);
    // the word coming after the wait does not start it again
    release();
    await tick();
    expect(f.handlers.size).toBe(1);
    expect(f.sets()).toBe(2); // its geometry written once
  });
  test("the screen went before it came in: nothing drawn", async () => {
    const f = fake();
    show(f, pending());
    f.row.isConnected = false;
    release();
    await tick();
    expect(f.marked()).toBe(false);
    expect(f.handlers.size).toBe(0);
  });
  test("it answers once the band has started, after its mark is on (a later landing's glide waits for it: WebKit drops a smooth scroll the band goes in under)", async () => {
    const f = fake();
    const p = show(f, pending()).started;
    expect(await settled(p)).toBe(false);
    release();
    let markedThen: boolean | null = null;
    await p.then(() => (markedThen = f.marked()));
    expect(markedThen).toBe(true);
    // no word ever: it answers at the wait; the row gone: it answers, nothing drawn
    const g = fake();
    const q = show(g, pending(), 20).started;
    expect(await settled(q)).toBe(false);
    await tick(30);
    expect(await settled(q)).toBe(true);
    const h = fake();
    h.row.isConnected = false;
    expect(await settled(show(h, Promise.resolve()).started)).toBe(true);
    expect(h.marked()).toBe(false);
  });
  test("its mark comes off when the band's own fade ends (not another animation's)", async () => {
    const f = fake();
    show(f, null);
    f.end("msg-enter");
    expect(f.marked()).toBe(true);
    f.end("msg-land-band");
    expect(f.marked()).toBe(false);
    expect(f.props.size).toBe(0);
    expect(f.handlers.size).toBe(0);
  });

  test("held (a glide to the row, DD 2207): drawn at once as held, opacity 1 with no clock; play() starts the 0.6 s + 0.6 s and the fade's end takes it off", () => {
    const f = fake();
    const band = show(f, null, undefined, true);
    expect(f.row.dataset.landed).toBe("hold");
    expect(f.props.get("--land-width")).toBe("390px");
    f.end("msg-land-band"); // a held band runs no animation: an end heard now is not its own
    band.play();
    expect(f.row.dataset.landed).toBe("");
    f.end("msg-land-band");
    expect(f.marked()).toBe(false);
    band.play(); // again: nothing
    expect(f.marked()).toBe(false);
  });
  test("held with no word that the list stopped: it plays by itself after the wait (1.0 s, DD 2207)", async () => {
    const f = fake();
    show(f, null, 25, true);
    await tick(10);
    expect(f.row.dataset.landed).toBe("hold");
    await tick(30);
    expect(f.row.dataset.landed).toBe("");
  });
  test("held, play() before it started (the screen still coming in): it starts playing, not held", async () => {
    const f = fake();
    const band = show(f, pending(), undefined, true);
    band.play();
    expect(f.marked()).toBe(false);
    release();
    await tick();
    expect(f.row.dataset.landed).toBe("");
  });
});

describe("when a glide has stopped (whenStill, DD 2207: the row moved under 0.5 px since the frame before)", () => {
  // frames by hand: each step() runs the next frame with the row's top from `tops`
  const run = (tops: number[], arrivedAt = Infinity, max = 1000, msPerFrame = 16) => {
    let i = 0;
    let t = 0;
    let next: (() => void) | null = null;
    let doneAt: number | null = null;
    whenStill(() => tops[Math.min(i, tops.length - 1)]!, () => i >= arrivedAt, () => (doneAt = i), max, (fn) => ((next = fn), 1), () => (next = null), () => t);
    while (next && i < tops.length + 5) {
      const fn: () => void = next;
      next = null;
      i++;
      t += msPerFrame;
      fn();
    }
    return { doneAt, frames: i };
  };
  test("not before it has moved: the first frames after the scroll was asked for (no move yet) do not count", () => {
    // asked at 400; two frames still at 400; then it glides and stops at 108
    expect(run([400, 400, 400, 380, 300, 200, 130, 110, 108.2, 108, 108]).doneAt).toBe(9);
  });
  test("a step under 0.5 px counts as stopped (as DD 2107's 0.5 px); one of 0.7 px is still moving", () => {
    expect(run([400, 300, 150, 108.6, 108.3, 108]).doneAt).toBe(4);
    expect(run([400, 300, 150, 109, 108.3, 108.1]).doneAt).toBe(5);
  });
  test("already where it was going (nothing to glide): the first frame", () => {
    expect(run([108, 108, 108], 0).doneAt).toBe(1);
  });
  test("still moving at `max`: it gives up without calling (the held band plays by itself)", () => {
    const r = run(Array.from({ length: 80 }, (_, k) => 2000 - k * 10), Infinity, 200);
    expect(r.doneAt).toBe(null);
    expect(r.frames).toBeLessThan(20);
  });
});

describe("when the person takes over a landing (DD 0356 1, DD 0428-d, DD 0429)", () => {
  const div = { tagName: "DIV", isContentEditable: false } as unknown as EventTarget;
  test("a key that scrolls the list: up and down, Page Up and Down, Home and End, space", () => {
    for (const k of ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]) {
      expect([k, scrollKey(k, div)]).toEqual([k, true]);
      expect([k, scrollKey(k, null)]).toEqual([k, true]);
    }
  });
  test("other keys do not: letters, Tab, Enter, left and right, a modifier", () => {
    for (const k of ["a", "ㅎ", "Tab", "Enter", "ArrowLeft", "ArrowRight", "Shift", "Escape"]) expect([k, scrollKey(k, div)]).toEqual([k, false]);
  });
  test("typed in a text field (a card's input, a textarea, contenteditable), not even those: there a key is a word", () => {
    const fields = [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { tagName: "DIV", isContentEditable: true }] as unknown as EventTarget[];
    for (const f of fields) for (const k of [" ", "ArrowDown", "PageDown", "End"]) expect([k, scrollKey(k, f)]).toEqual([k, false]);
  });

  // a row as the browser lays it out: its top and bottom on screen; `isConnected` false once it left the list
  const box = (top: number, bottom = top + 100, isConnected = true) => {
    const r = { top, bottom, isConnected, getBoundingClientRect: () => ({ top: r.top, bottom: r.bottom }) };
    return r;
  };
  const el = (r: ReturnType<typeof box>) => r as unknown as Element;
  test("the row seen: the first row in view from its head, its top from the scroller's (one across the scroller's top is not: anchoring can move it by itself)", () => {
    const sc = box(40, 884);
    const rows = [box(-160), box(-20, 80), box(40), box(140), box(400)];
    expect(seenRow(el(sc), rows.map(el))).toEqual({ row: el(rows[2]!), top: 0 });
    const later = [box(-160), box(-20, 80), box(41), box(140)];
    expect(seenRow(el(sc), later.map(el))).toEqual({ row: el(later[2]!), top: 1 });
  });
  test("none in view from its head (one long row across the view): the last row; no rows, none", () => {
    const sc = box(40, 884);
    const rows = [box(-900, -400), box(-400, 1200)];
    expect(seenRow(el(sc), rows.map(el))).toEqual({ row: el(rows[1]!), top: -440 });
    expect(seenRow(el(sc), [])).toBe(null);
  });
  test("moved by a scroll: over 1 px from where it was seen, either way", () => {
    const sc = box(40, 884);
    const row = box(148);
    const seen = seenRow(el(sc), [el(row)]);
    expect(seenMoved(seen, el(sc))).toBe(false);
    row.top = 149;
    expect(seenMoved(seen, el(sc))).toBe(false);
    row.top = 149.5;
    expect(seenMoved(seen, el(sc))).toBe(true);
    row.top = 146.5;
    expect(seenMoved(seen, el(sc))).toBe(true);
    // the scroller moved with it (the screen, not the list): the row is where it was in the list's view
    sc.top = 41.5;
    row.top = 149.5;
    expect(seenMoved(seen, el(sc))).toBe(false);
  });
  test("a row gone from the list says nothing (its hold lets go by itself); none seen, nothing", () => {
    const sc = box(40, 884);
    const row = box(148);
    const seen = seenRow(el(sc), [el(row)]);
    row.top = 0;
    row.isConnected = false;
    expect(seenMoved(seen, el(sc))).toBe(false);
    expect(seenMoved(null, el(sc))).toBe(false);
  });
});
