/**
 * A tapped notification's message (screens-chat 1946, DD 1955 3–5): public/sw.js and app/push.ts openTarget push its
 * thread with `messageId` (ThreadScreen: route.params.messageId → ThreadView landOn), and the thread opens with that
 * message's head under the top bar from its first frame, a band behind it for a moment once the screen has come in.
 * Where the list stands is worked out here (landingStop); the band is drawn here (showLandBand, chat.css); ThreadView
 * finds the row, holds it in place, and asks the nav layer when its screen has come in (app/navLayers whenEntered).
 * When the person takes over (a key: scrollKey; a scroll of theirs: seenRow, seenMoved) is told here too.
 */

/** the scroller's top padding clears the top bar by this much (Screen.css --top-clear: the bar's bottom + 12 px) */
export const TOP_CLEAR = 12;
/** a landed message's head rests this far under the top bar (DD 1955 4) */
export const LAND_GAP = 8;

/**
 * Where the list stands with a message's head LAND_GAP under the top bar (`rowY`: the row's top in the scrolled
 * content, `padTop`: the scroller's top padding). "end" when going there would pass the bottom, the thread from that
 * message down fitting on the screen: the list stays at the end and follows it, as when opened without one (DD 1955 4).
 */
export function landingStop(rowY: number, padTop: number, scrollHeight: number, clientHeight: number): number | "end" {
  const stop = Math.max(0, Math.round(rowY - (padTop - TOP_CLEAR + LAND_GAP)));
  return stop < scrollHeight - clientHeight - 1 ? stop : "end";
}

/** how long the band stays and then fades (chat.css .msg-row[data-landed]): gone after both, plus a frame or two */
export const LAND_BAND_MS = 1200;
/** the band waits for its screen to come in (DD 2045-c 1); no word of it in this long, it starts anyway */
export const LAND_ENTER_WAIT_MS = 1000;

/** a band, once asked for: when it has started, and (a held one) when its 0.6 s may begin */
export interface LandBand {
  /** resolves once it has started (or would have: the row gone), so a glide can wait for it */
  started: Promise<void>;
  /** a held band: its 0.6 s + 0.6 s from now (the list has stopped); a playing one: nothing */
  play(): void;
}

/**
 * The band behind a landed message (DD 1955 3, DD 2045-c): `var(--fill)` the scroller's width behind its row (chat.css),
 * once. It starts when its screen has come in (`entered`: the screen looks still; null: at once), or after `wait`
 * (LAND_ENTER_WAIT_MS) if that word never comes; nothing is drawn before. `hold` (a glide to the row, DD 2207): it
 * starts at opacity 1 and stays so until play() — the list has stopped — or `wait` after it started, then the same
 * 0.6 s + 0.6 s. The row's mark is taken off when the band has faded, so drawing the row again (a screen shown again)
 * does not play it again.
 */
export function showLandBand(scroller: HTMLElement, row: HTMLElement, entered: Promise<unknown> | null = null, opts: { hold?: boolean; wait?: number } = {}): LandBand {
  const wait = opts.wait ?? LAND_ENTER_WAIT_MS;
  let started = false;
  let playing = !opts.hold;
  let drawn = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = () => {};
  const out = new Promise<void>((resolve) => (done = resolve));
  const off = () => {
    clearTimeout(timer);
    row.removeEventListener("animationend", ended);
    delete row.dataset.landed;
    row.style.removeProperty("--land-left");
    row.style.removeProperty("--land-width");
  };
  const ended = (e: AnimationEvent) => {
    if (e.animationName === "msg-land-band" && playing) off(); // a held band runs none: an end heard then is not its own
  };
  const run = () => {
    clearTimeout(timer);
    row.dataset.landed = "";
    timer = setTimeout(off, LAND_BAND_MS + 400);
  };
  const play = () => {
    if (playing) return;
    playing = true;
    if (drawn) run();
  };
  const start = () => {
    if (started) return;
    started = true;
    clearTimeout(waiting);
    done();
    if (!row.isConnected) return; // the screen went before it came in
    const left = row.getBoundingClientRect().left - scroller.getBoundingClientRect().left - scroller.clientLeft;
    row.style.setProperty("--land-left", `${-Math.round(left)}px`);
    row.style.setProperty("--land-width", `${scroller.clientWidth}px`);
    row.addEventListener("animationend", ended);
    drawn = true;
    if (playing) run();
    else {
      row.dataset.landed = "hold";
      timer = setTimeout(play, wait); // no word that the list stopped: it plays anyway (DD 2207)
    }
  };
  const waiting = entered ? setTimeout(start, wait) : undefined;
  if (entered) void entered.then(start, start);
  else start();
  return { started: out, play };
}

/**
 * Calls `done` on the first frame a row gliding to its place stops (DD 2207, as DD 2107): its top moved less than
 * 0.5 px since the frame before, once it has moved or the list is where it was going (`arrived`). Gives up after `max`
 * (a held band plays by itself then). Returns the cancel.
 */
export function whenStill(
  top: () => number,
  arrived: () => boolean,
  done: () => void,
  max = LAND_ENTER_WAIT_MS,
  frame: (fn: () => void) => number = (fn) => requestAnimationFrame(fn),
  cancel: (id: number) => void = (id) => cancelAnimationFrame(id),
  now: () => number = () => performance.now(),
): () => void {
  const t0 = now();
  let last = top();
  let moved = false;
  let id = 0;
  const tick = () => {
    const y = top();
    const step = Math.abs(y - last);
    last = y;
    if (step >= 0.5) moved = true;
    else if (moved || arrived()) return done();
    if (now() - t0 >= max) return;
    id = frame(tick);
  };
  id = frame(tick);
  return () => cancel(id);
}

/** the keys that scroll a list (DD 0429): up and down, Page Up and Down, Home and End, space */
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/**
 * A key pressed in the thread's list that scrolls it: the person takes over a landing (DD 0356 1, DD 0429). Not one
 * typed in a text field (a card's): there it is a word
 */
export function scrollKey(key: string, target: EventTarget | null): boolean {
  const t = target as { tagName?: string; isContentEditable?: boolean } | null;
  return SCROLL_KEYS.has(key) && !t?.isContentEditable && t?.tagName !== "INPUT" && t?.tagName !== "TEXTAREA";
}

/** the row the person sees, and its top from the scroller's (seenRow) */
export interface SeenRow {
  row: Element;
  top: number;
}

/**
 * The row the person sees while a landing is kept, held or waits to glide (DD 0428-d): the first row in view from its
 * head; none from its head, the last row (the one across the top). The browser's scroll anchoring keeps a node at the
 * view's top in place (inside the row across the top, or this one), and with it this row. A row lower down, as a
 * landed row waiting for its glide, moves when something between grows along with what moved the scroll, and WebKit
 * sends that scroll before the ResizeObserver reads the rows again (Chrome sends it a frame after)
 */
export function seenRow(scroller: Element, rows: readonly Element[]): SeenRow | null {
  const box = scroller.getBoundingClientRect().top;
  const row = rows.find((r) => r.getBoundingClientRect().top >= box) ?? rows.at(-1) ?? null;
  return row ? { row, top: row.getBoundingClientRect().top - box } : null;
}

/**
 * A scroll the app did not write moved the row the person sees by over 1 px: theirs, as a touch is (VoiceOver, a focus,
 * find in page; DD 0428-d). The browser's scroll anchoring keeps it where it was (something above grew): not theirs. A
 * row gone from the list says nothing (the hold lets go by itself when its row is gone)
 */
export function seenMoved(seen: SeenRow | null, scroller: Element): boolean {
  return !!seen && seen.row.isConnected && Math.abs(seen.row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - seen.top) > 1;
}
