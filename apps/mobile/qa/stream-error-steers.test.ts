import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ID, Message, ServerEvent } from "@pickle/protocol";

/**
 * A turn sent from this device fails and its stream's `error` names the steered lines it read (`steersDropped`, 1741;
 * SERVER-CONTRACT "Steered lines left unanswered"):
 *  - those lines lose "하던 일에 이어서 전했어요" before the thread's error is set (store.ts onStreamError →
 *    composerStore), and a 202 that lands later brings none back
 *  - the error row goes up when the stream closes, with no wait (errorWaiting stays false), above the lines it did not
 *    read, which keep their receipt (a follow-up turn answers them); the `steers_dropped` on /api/events finds nothing
 *  - an `error` with no `steersDropped` names none: no wait either
 * What still waits ERROR_WAIT_MS for the `steers_dropped` (error-wait.test.ts; here through the real turn stream): a
 * stream that broke here, also on the next send after a named error. A `turn_error` names its lines too (turn-error-ids):
 * a follow-up that failed after the row was up moves it with no wait.
 * Receipts are marked as ThreadView does on a 202 (markReceipt). Drives the real turn stream through a fake fetch whose
 * streams the test writes and the real events.ts dispatch through a fake EventSource (no server). bun runs every test
 * file in one process: the file starts and ends with resetSession (the sign-out reset) and no banner.
 */

class FakeEventSource {
  static last: FakeEventSource | null = null;
  readyState = 1;
  onmessage: ((m: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  close() {
    this.readyState = 2;
  }
}

const realFetch = globalThis.fetch;
const realEventSource = (globalThis as { EventSource?: unknown }).EventSource;
const MSG = "지금 요청이 많아요. 잠시 후 다시 시도해 주세요.";
let at = 1_910_000_000_000;
const row = (threadId: ID, id: ID, role: Message["role"], text: string): Message => ({ id, threadId, role, text, cards: [], tools: [], attachments: [], createdAt: ++at });
const enc = new TextEncoder();
const sse = (e: unknown) => enc.encode(`data: ${JSON.stringify(e)}\n\n`);

/** GET messages answers from `pages` (a broken stream re-reads the page) */
const pages = new Map<string, Message[]>();
/** the next POSTs: a 202 steer (the line's id), one that lands when the test calls `land` (a late 202), or a turn stream */
const answers: ({ steer: ID } | { lateSteer: ID } | { stream: ID })[] = [];
let land: (() => void) | null = null;
type Stream = { write: (e: unknown) => void; end: () => void };
/** the turn streams opened, newest last */
const streams: Stream[] = [];

const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const m = /\/api\/threads\/([^/?]+)\/messages/.exec(url);
  if (m && (init?.method ?? "GET") === "GET") {
    return new Response(JSON.stringify(pages.get(decodeURIComponent(m[1]!)) ?? []), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (m && init?.method === "POST") {
    const threadId = decodeURIComponent(m[1]!);
    const text = JSON.parse(String(init.body)).text as string;
    const a = answers.shift();
    if (a && "steer" in a) return new Response(JSON.stringify({ steered: true, userMessage: row(threadId, a.steer, "user", text) }), { status: 202, headers: { "Content-Type": "application/json" } });
    if (a && "lateSteer" in a) {
      const um = row(threadId, a.lateSteer, "user", text);
      return new Promise<Response>((resolve) => {
        land = () => resolve(new Response(JSON.stringify({ steered: true, userMessage: um }), { status: 202, headers: { "Content-Type": "application/json" } }));
      });
    }
    if (a && "stream" in a) {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(sse({ type: "start", threadId, userMessage: row(threadId, a.stream, "user", text), messageId: `${a.stream}_a` }));
          streams.push({ write: (e) => c.enqueue(sse(e)), end: () => c.close() });
        },
      });
      return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
  }
  return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
}) as unknown as typeof fetch;

const push = (e: ServerEvent) => FakeEventSource.last!.onmessage!({ data: JSON.stringify(e) } as MessageEvent<string>);
const tick = () => new Promise((r) => setTimeout(r, 5));
const store = () => import("../src/api/store");
const chat = () => import("../src/screens/chat/composerStore");
const failed = (steersDropped?: ID[]) => ({ type: "error", error: "upstream_rate_limited", message: MSG, ...(steersDropped ? { steersDropped } : {}) });

/** the person's own turn on `threadId` (its line `id`, the thread open): the send's promise, still pending, and its stream */
async function ownTurn(threadId: ID, id: ID): Promise<{ sent: Promise<{ status: string }>; s: Stream }> {
  const { loadMessages, sendMessage, messagesStore } = await store();
  if (!messagesStore.get()[threadId]?.loaded) await loadMessages(threadId);
  answers.push({ stream: id });
  const n = streams.length;
  const sent = sendMessage(threadId, "오늘 날씨 알려줘");
  await tick();
  expect(streams.length).toBe(n + 1);
  return { sent, s: streams.at(-1)! };
}
/** a line steered into the running turn (202), its receipt marked as ThreadView does */
async function steer(threadId: ID, id: ID) {
  const { sendMessage } = await store();
  const { markReceipt } = await chat();
  answers.push({ steer: id });
  const r = await sendMessage(threadId, `${id} 덧붙여요`);
  expect(r.status).toBe("steered");
  markReceipt(id, "steered");
}
/** at the commit that sets the thread's error: the receipts of `ids`; at the one that closes its stream: errorWaiting */
async function watch(threadId: ID, ids: ID[]) {
  const { messagesStore } = await store();
  const { receiptOf, errorWaiting } = await chat();
  const seen: { atError?: (string | undefined)[]; atClose?: boolean } = {};
  const off = messagesStore.subscribe(() => {
    const t = messagesStore.get()[threadId];
    if (t?.error && !seen.atError) seen.atError = ids.map((id) => receiptOf(id));
    if (t?.error && !t.streaming && seen.atClose === undefined) seen.atClose = errorWaiting(threadId);
  });
  return { seen, off };
}
/** where ThreadView puts the error row now: the index of the row it follows */
async function rowAfter(threadId: ID) {
  const { messagesStore } = await store();
  const { errorRowAfter, errorAnchorOf, receiptOf } = await chat();
  return errorRowAfter(messagesStore.get()[threadId]!.items, errorAnchorOf(threadId), (id) => receiptOf(id) === "steered");
}
const ids = async (threadId: ID) => (await store()).messagesStore.get()[threadId]!.items.map((m) => m.id);

beforeAll(async () => {
  const { resetSession } = await store();
  const { island } = await import("../src/app/island");
  resetSession();
  island.clearBanners();
  (globalThis as { EventSource?: unknown }).EventSource = FakeEventSource;
  globalThis.fetch = fakeFetch;
  const { setToken } = await import("../src/api/client");
  setToken("qa-token");
  const { connectEvents } = await import("../src/api/events");
  connectEvents();
  expect(FakeEventSource.last?.url).toContain("/api/events?token=");
  await chat();
});
afterAll(async () => {
  const { resetSession } = await store();
  const { island } = await import("../src/app/island");
  resetSession();
  island.clearBanners();
  globalThis.fetch = realFetch;
  (globalThis as { EventSource?: unknown }).EventSource = realEventSource;
});

describe("a failed turn's stream names the lines it read (steersDropped): their receipts go with the error, the row goes up with no wait", () => {
  test("named: the line it read loses its receipt before the error is set; at the stream's close the row goes up at once, above the line it did not read; the steers_dropped after finds nothing", async () => {
    const { messagesStore } = await store();
    const { receiptOf, errorWaiting, errorAnchorOf, steerDropped } = await chat();
    const { sent, s } = await ownTurn("t_a", "a1");
    await steer("t_a", "a_b1");
    await steer("t_a", "a_b2");
    const w = await watch("t_a", ["a_b1", "a_b2"]);
    s.write(failed(["a_b1"]));
    await tick();
    expect(w.seen.atError).toEqual([undefined, "steered"]);
    expect([steerDropped("a_b1"), steerDropped("a_b2")]).toEqual([true, false]);
    expect([messagesStore.get().t_a!.error, messagesStore.get().t_a!.streaming]).toEqual([MSG, true]);
    s.end();
    expect((await sent).status).toBe("failed");
    w.off();
    expect(w.seen.atClose).toBe(false);
    expect(errorWaiting("t_a")).toBe(false);
    expect(await ids("t_a")).toEqual(["a1", "a_b1", "a_b2"]);
    expect(errorAnchorOf("t_a")).toBe("a_b2");
    expect(await rowAfter("t_a")).toBe(1); // after a_b1, above a_b2
    push({ type: "steers_dropped", threadId: "t_a", messageIds: ["a_b1"] } as ServerEvent);
    expect([receiptOf("a_b1"), receiptOf("a_b2"), errorWaiting("t_a")]).toEqual([undefined, "steered", false]);
    expect(await rowAfter("t_a")).toBe(1);
  });

  test("two named lines (lead 0929 L2): both lose their receipt before the error is set, the third (not read) keeps its own; at the stream's close no wait, the row goes after the second", async () => {
    const { receiptOf, errorWaiting, steerDropped } = await chat();
    const { sent, s } = await ownTurn("t_2", "w1");
    await steer("t_2", "w_b1");
    await steer("t_2", "w_b2");
    await steer("t_2", "w_b3");
    const w = await watch("t_2", ["w_b1", "w_b2", "w_b3"]);
    s.write(failed(["w_b1", "w_b2"]));
    await tick();
    expect(w.seen.atError).toEqual([undefined, undefined, "steered"]);
    expect([steerDropped("w_b1"), steerDropped("w_b2"), steerDropped("w_b3")]).toEqual([true, true, false]);
    s.end();
    expect((await sent).status).toBe("failed");
    w.off();
    expect(w.seen.atClose).toBe(false);
    expect(errorWaiting("t_2")).toBe(false);
    expect(await ids("t_2")).toEqual(["w1", "w_b1", "w_b2", "w_b3"]);
    expect(await rowAfter("t_2")).toBe(2); // after w_b2, above w_b3
    push({ type: "steers_dropped", threadId: "t_2", messageIds: ["w_b1", "w_b2"] } as ServerEvent);
    expect([receiptOf("w_b1"), receiptOf("w_b2"), receiptOf("w_b3"), errorWaiting("t_2")]).toEqual([undefined, undefined, "steered", false]);
  });

  test("a 202 that lands after the error named its line brings no receipt back", async () => {
    const { sendMessage } = await store();
    const { markReceipt, receiptOf, errorWaiting } = await chat();
    const { sent, s } = await ownTurn("t_l", "l1");
    answers.push({ lateSteer: "l_b1" });
    const p = sendMessage("t_l", "우산도 챙겨야 해?");
    await tick();
    s.write(failed(["l_b1"]));
    await tick();
    land!();
    const r = await p;
    expect(r.status).toBe("steered");
    markReceipt(r.message!.id, "steered");
    expect(receiptOf("l_b1")).toBeUndefined();
    s.end();
    expect((await sent).status).toBe("failed");
    expect(errorWaiting("t_l")).toBe(false);
  });

  test("no steersDropped: it read none; no wait, the line keeps its receipt and the row goes above it at once", async () => {
    const { receiptOf, errorWaiting } = await chat();
    const { sent, s } = await ownTurn("t_b", "b1");
    await steer("t_b", "b_b1");
    const w = await watch("t_b", ["b_b1"]);
    s.write(failed());
    await tick();
    expect(w.seen.atError).toEqual(["steered"]);
    s.end();
    expect((await sent).status).toBe("failed");
    w.off();
    expect(w.seen.atClose).toBe(false);
    expect(errorWaiting("t_b")).toBe(false);
    expect(receiptOf("b_b1")).toBe("steered");
    expect(await rowAfter("t_b")).toBe(0); // after b1, above b_b1
  });
});

describe("what still waits for the steers_dropped (ERROR_WAIT_MS), and a turn_error after", () => {
  test("a stream that broke here (no error event): the row waits until the steers_dropped takes the line's receipt", async () => {
    const { receiptOf, errorWaiting } = await chat();
    const { sent, s } = await ownTurn("t_c", "c1");
    await steer("t_c", "c_b1");
    pages.set("t_c", [row("t_c", "c1", "user", "오늘 날씨 알려줘"), row("t_c", "c_b1", "user", "c_b1 덧붙여요")]);
    const w = await watch("t_c", ["c_b1"]);
    s.end();
    expect((await sent).status).toBe("failed");
    w.off();
    expect(w.seen.atClose).toBe(true);
    expect(errorWaiting("t_c")).toBe(true);
    push({ type: "steers_dropped", threadId: "t_c", messageIds: ["c_b1"] } as ServerEvent);
    expect([receiptOf("c_b1"), errorWaiting("t_c")]).toEqual([undefined, false]);
    await tick();
  });

  test("the next send after a named error: its stream breaking waits again (the mark went with that error)", async () => {
    const { errorWaiting } = await chat();
    const { messagesStore } = await store();
    const first = await ownTurn("t_e", "e1");
    await steer("t_e", "e_b1");
    first.s.write(failed(["e_b1"]));
    await tick();
    first.s.end();
    expect((await first.sent).status).toBe("failed");
    expect(errorWaiting("t_e")).toBe(false);
    const again = await ownTurn("t_e", "e2"); // 다시 보내기
    expect(messagesStore.get().t_e!.error).toBeUndefined();
    await steer("t_e", "e_b2");
    pages.set("t_e", messagesStore.get().t_e!.items.slice());
    again.s.end();
    expect((await again.sent).status).toBe("failed");
    expect(errorWaiting("t_e")).toBe(true);
    push({ type: "steers_dropped", threadId: "t_e", messageIds: ["e_b2"] } as ServerEvent);
    expect(errorWaiting("t_e")).toBe(false);
    await tick();
  });

  test("a turn_error after a named error's row is up (the follow-up failed too) names the follow-up's line: the row moves to that turn's end with no wait", async () => {
    const { receiptOf, errorWaiting, errorAnchorOf } = await chat();
    const { sent, s } = await ownTurn("t_d", "d1");
    await steer("t_d", "d_b1");
    await steer("t_d", "d_b2");
    s.write(failed(["d_b1"]));
    await tick();
    s.end();
    expect((await sent).status).toBe("failed");
    expect(errorWaiting("t_d")).toBe(false);
    push({ type: "turn_error", threadId: "t_d", error: "upstream_rate_limited", message: MSG, steersDropped: ["d_b2"] } as ServerEvent);
    expect(errorAnchorOf("t_d")).toBe("d_b2");
    expect([receiptOf("d_b2"), errorWaiting("t_d")]).toEqual([undefined, false]);
    expect(await rowAfter("t_d")).toBe(2);
    push({ type: "steers_dropped", threadId: "t_d", messageIds: ["d_b2"] } as ServerEvent);
    expect(errorWaiting("t_d")).toBe(false);
  });
});
