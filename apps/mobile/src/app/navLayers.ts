import { animate, motionValue, type MotionValue } from "framer-motion";
import type { TabId } from "@pickle/protocol";
import { haptic } from "../motion/haptics";
import { springTo } from "../motion/springs";
import { nav, navStore } from "./nav";

/**
 * The nav layers' motion values (one x / opacity pair per tab root and pushed screen) and the back-swipe controller
 * the Shell's edge gesture drives. Kept out of NavStack.tsx so that file exports components only (Fast Refresh).
 */
export interface LayerMV {
  x: MotionValue<number>;
  o: MotionValue<number>;
  /** a tab layer's first-entrance rise (NavStack's TabLayer, 6 px → 0: startTab); 0 on a stack layer */
  y: MotionValue<number>;
}
export const layers = new Map<string, LayerMV>();
export function mv(key: string, init?: { x: number; o: number }): LayerMV {
  let l = layers.get(key);
  if (!l) {
    l = { x: motionValue(init?.x ?? 0), o: motionValue(init?.o ?? 1), y: motionValue(0) };
    layers.set(key, l);
  }
  return l;
}
export const rootKey = (tab: TabId) => `root:${tab}`;

/** how near its place a layer looks still: half a CSS px (DD 2107 (가)) */
const STILL_PX = 0.5;

/** the tab whose layers hold the screen `key`: its root's, or the stack it is pushed on */
function tabOf(key: string): TabId | undefined {
  const s = navStore.get();
  return (Object.keys(s.stacks) as TabId[]).find((t) => key === rootKey(t) || s.stacks[t].some((r) => r.key === key));
}

/**
 * Resolves on the first frame the screen `key` looks still (DD 2107 (가), screens-chat 2116: the pushed message's band
 * stays 0.6 s from then, DD 2045-c): its layer's x within half a px of its place and its opacity 1, and its tab
 * layer's opacity 1 and first-entrance rise within half a px. Read from the values as they are set, the frame they
 * are drawn; not from framer's end (the camera spring's restDelta 0.01 moves it under half a px ~0.42 s more, 412–433
 * ms in both engines). At once when it already looks still (reduce motion, no push, a root on screen) or when no
 * layer has the key. A layer that leaves first never resolves; its listeners go when it is gone from `layers` (the next
 * change of any value watched). They go after the change that ends them has reached every listener: framer's
 * SubscriptionManager notifies by index, so one taken out in the middle skips the next, here the layer's own render
 * (one frame drawn stale, 0.554 px for 0.479, when a screen asked as it mounted: its listener came before the
 * element's).
 */
export function whenEntered(key: string): Promise<void> {
  const l = layers.get(key);
  if (!l) return Promise.resolve();
  const tab = tabOf(key);
  const t = tab ? layers.get(`tab:${tab}`) : undefined;
  const still = () => Math.abs(l.x.get()) < STILL_PX && l.o.get() >= 1 && (!t || (t.o.get() >= 1 && Math.abs(t.y.get()) < STILL_PX));
  if (still()) return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => {
      const gone = layers.get(key) !== l;
      if (!gone && !still()) return;
      queueMicrotask(() => {
        for (const off of offs) off();
      });
      if (!gone) resolve();
    };
    const offs = (t ? [l.x, l.o, t.o, t.y] : [l.x, l.o]).map((v) => v.on("change", check));
  });
}

/**
 * A tab's layer as the tab mounts (NavStack's TabLayer): its opacity and rise set where the tab starts, whatever an
 * earlier NavStack left in it (the layers outlive one: a sign-out and back in one page, DD 2251). Its x is never moved.
 */
export function startTab(tab: TabId, at: { o: number; y: number }): LayerMV {
  const l = mv(`tab:${tab}`);
  l.o.jump(at.o);
  l.y.jump(at.y);
  return l;
}

/** where a push leaves the layer underneath (NavStack's push, the back swipe at rest) */
export const UNDER = { x: -24, o: 0 } as const;

/**
 * A stack that is not empty when it first mounts (a setTab + push in one tick onto a tab not visited yet: 규칙 보기, a
 * notification tap): every layer under its top (the root included) starts where a push leaves it, hidden from the
 * first frame; only the top shows, and the tab's own entrance is the one motion (DD 2142, screens-chat 2140). Back is
 * the usual pop, which brings the layer underneath forward.
 */
export function startUnder(tab: TabId, stack: readonly { key: string }[]): void {
  const keys = [rootKey(tab), ...stack.map((r) => r.key)];
  for (const k of keys.slice(0, -1)) {
    const l = mv(k);
    l.x.jump(UNDER.x);
    l.o.jump(UNDER.o);
  }
}

// ── back swipe controller (driven by the Shell's edge gesture) ──
let swipeW = 390;
let swipe: { top: LayerMV; under: LayerMV } | null = null;
export const backSwipe = {
  begin(width: number): boolean {
    const s = navStore.get();
    const stack = s.stacks[s.tab];
    if (!stack.length) return false;
    const top = layers.get(stack[stack.length - 1]!.key);
    const underKey = stack.length > 1 ? stack[stack.length - 2]!.key : rootKey(s.tab);
    const under = layers.get(underKey);
    if (!top || !under) return false;
    swipeW = width;
    swipe = { top, under };
    top.x.stop();
    top.o.stop();
    under.x.stop();
    under.o.stop();
    return true;
  },
  move(dx: number) {
    if (!swipe) return;
    const x = Math.max(0, dx);
    const k = Math.min(1, x / swipeW);
    swipe.top.x.set(x);
    swipe.top.o.set(1 - k * 0.85);
    swipe.under.x.set(-24 * (1 - k));
    swipe.under.o.set(k);
  },
  end(dx: number, velocity: number) {
    if (!swipe) return;
    const { top, under } = swipe;
    swipe = null;
    const projected = dx + velocity * 0.18;
    if (projected > swipeW * 0.4 || velocity > 700) {
      haptic("selection");
      const remaining = Math.max(0, swipeW - top.x.get());
      const dur = Math.min(0.32, Math.max(0.14, remaining / Math.max(velocity, 900)));
      animate(top.x, swipeW, { duration: dur, ease: [0.2, 0.7, 0.3, 1] });
      animate(top.o, 0, { duration: dur, ease: "linear" });
      springTo(under.x, 0, "camera", { velocity: velocity * (24 / swipeW) });
      // committed: the page underneath is complete from this frame (no fade-in after the finger lifts)
      under.o.stop();
      under.o.jump(1);
      window.setTimeout(() => nav.pop({ instant: true }), dur * 1000);
    } else {
      springTo(top.x, 0, "camera", { velocity: -velocity });
      springTo(top.o, 1, "fade");
      springTo(under.x, -24, "camera");
      springTo(under.o, 0, "fade");
    }
  },
};
