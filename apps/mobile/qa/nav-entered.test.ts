// whenEntered (DD 2107 (가), screens-chat 2116): a promise that resolves on the first frame a screen looks still — its
// layer's x within half a px of its place and opacity 1, its tab layer's opacity 1 and first-entrance rise within half
// a px — read from the motion values as they are set, never from framer's end. The values here are set by hand, as
// NavStack's springs set them frame by frame. And where a tab starts (DD 2251): set on its layer as it mounts, entering
// only on a switch after NavStack mounted.
import { afterEach, describe, expect, test } from "bun:test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getTabRoot, nav, navStore, registerTabRoot, tabSwitchedAt, unregisterTabRoot, type NavState, type ScreenProps } from "../src/app/nav";
import { layers, mv, rootKey, whenEntered, type LayerMV } from "../src/app/navLayers";
import { NavStack, TabLayer } from "../src/app/NavStack";
import { tierStore } from "../src/motion/tier";

const was = navStore.get();
const archive0 = getTabRoot("archive");
const tier0 = tierStore.get();
const tick = () => new Promise((r) => setTimeout(r, 0));
/** chat on screen, its stack the keys given (screen "s") */
function fresh(chat: string[] = []) {
  navStore.set({ ...was, tab: "chat", drawer: false, stacks: { chat: chat.map((key) => ({ key, screen: "s" })), explore: [], archive: [], profile: [] } } as NavState);
}
/** a promise's state after the microtasks queued so far */
async function settled(p: Promise<void>): Promise<boolean> {
  let done = false;
  void p.then(() => (done = true));
  await tick();
  return done;
}
/** how many change listeners a layer's values hold (motion-dom's MotionValue: one in `changeSubscriber`, more in
 * `events.change`) */
type Held = { changeSubscriber?: unknown; events: { change?: { getSize(): number } } };
const listeners = (l: LayerMV) => [l.x, l.o, l.y].map((v) => ((v as unknown as Held).changeSubscriber ? 1 : 0) + ((v as unknown as Held).events.change?.getSize() ?? 0));
const made: string[] = [];
/** a layer made afresh for a test (a tab layer's rise set as NavStack's startTab sets it) */
function layer(key: string, init: { x: number; o: number; y?: number }): LayerMV {
  layers.delete(key);
  made.push(key);
  const l = mv(key, { x: init.x, o: init.o });
  if (init.y != null) l.y.jump(init.y);
  return l;
}

afterEach(() => {
  for (const k of made.splice(0)) layers.delete(k);
  if (archive0) registerTabRoot("archive", archive0);
  else unregisterTabRoot("archive");
  navStore.set(was);
  tierStore.set(tier0);
});

describe("whenEntered (DD 2107 (가))", () => {
  test("a pushed screen: resolves when its x is within half a px and its opacity 1, not before", async () => {
    fresh(["a#1"]);
    layer("tab:chat", { x: 0, o: 1 });
    const l = layer("a#1", { x: 40, o: 0 });
    const p = whenEntered("a#1");
    expect(listeners(l)).toEqual([1, 1, 0]);
    expect(await settled(p)).toBe(false);
    l.o.set(1);
    l.x.set(12);
    expect(await settled(p)).toBe(false);
    l.x.set(0.5); // half a px is not yet within it
    expect(await settled(p)).toBe(false);
    l.x.set(0.49);
    expect(await settled(p)).toBe(true);
    // the listeners are gone once it resolves
    expect(listeners(l)).toEqual([0, 0, 0]);
    expect(listeners(layers.get("tab:chat")!)).toEqual([0, 0, 0]);
  });

  test("the change that resolves it reaches every listener after it too: the element's render is not skipped", async () => {
    // a screen asks as it mounts, before its layer's element subscribes: framer notifies by index, so a listener taken
    // out during the change would skip the next one, the element's, and that frame would be drawn stale
    fresh(["a#1"]);
    layer("tab:chat", { x: 0, o: 1 });
    const l = layer("a#1", { x: 40, o: 1 });
    const p = whenEntered("a#1");
    const drawn: number[] = [];
    const off = l.x.on("change", (v) => drawn.push(v));
    l.x.set(0.6);
    l.x.set(0.4);
    l.x.set(0.3);
    expect(drawn).toEqual([0.6, 0.4, 0.3]);
    expect(await settled(p)).toBe(true);
    expect(listeners(l)).toEqual([1, 0, 0]);
    off();
  });

  test("opacity first, then x; or x first, then opacity: the frame both hold", async () => {
    fresh(["a#1"]);
    layer("tab:chat", { x: 0, o: 1 });
    const l = layer("a#1", { x: 40, o: 0 });
    const p = whenEntered("a#1");
    l.x.set(0.2);
    l.o.set(0.99);
    expect(await settled(p)).toBe(false);
    l.o.set(1);
    expect(await settled(p)).toBe(true);
  });

  test("the layer coming back from under a push (x from −24) counts from either side of its place", async () => {
    fresh(["a#1"]);
    layer("tab:chat", { x: 0, o: 1 });
    const l = layer("a#1", { x: -24, o: 0 });
    const p = whenEntered("a#1");
    l.o.set(1);
    l.x.set(-0.6);
    expect(await settled(p)).toBe(false);
    l.x.set(-0.3);
    expect(await settled(p)).toBe(true);
  });

  test("its tab's first entrance: the tab layer's opacity 1 and its rise within half a px too", async () => {
    fresh(["a#1"]);
    const t = layer("tab:chat", { x: 0, o: 0.12, y: 6 });
    const l = layer("a#1", { x: 0, o: 1 });
    const p = whenEntered("a#1");
    expect(await settled(p)).toBe(false);
    t.o.set(1);
    t.y.set(2);
    expect(await settled(p)).toBe(false);
    t.y.set(0.4);
    expect(await settled(p)).toBe(true);
    expect([listeners(l), listeners(t)]).toEqual([[0, 0, 0], [0, 0, 0]]);
    // the rise first, then the opacity; a rise past its place by more than half a px is not still either
    t.y.set(-0.6);
    const q = whenEntered("a#1");
    expect(await settled(q)).toBe(false);
    t.o.set(0.5);
    t.y.set(0);
    expect(await settled(q)).toBe(false);
    t.o.set(1);
    expect(await settled(q)).toBe(true);
  });

  test("a tab's root reads its tab layer too", async () => {
    fresh();
    const t = layer("tab:chat", { x: 0, o: 1, y: 3 });
    layer(rootKey("chat"), { x: 0, o: 1 });
    const p = whenEntered(rootKey("chat"));
    expect(await settled(p)).toBe(false);
    t.y.set(0);
    expect(await settled(p)).toBe(true);
  });

  test("at once when it already looks still (reduce motion, no push, a root on screen), or no layer has the key", async () => {
    fresh(["a#1"]);
    layer("tab:chat", { x: 0, o: 1 });
    layer("a#1", { x: 0, o: 1 });
    layer(rootKey("chat"), { x: 0, o: 1 });
    for (const k of ["a#1", rootKey("chat"), "not-a-layer#9"]) expect([k, await settled(whenEntered(k))]).toEqual([k, true]);
    // a key in no stack: its own layer only
    const lone = layer("lone#1", { x: 0, o: 1 });
    expect(await settled(whenEntered("lone#1"))).toBe(true);
    lone.o.set(0.5);
    const p = whenEntered("lone#1");
    lone.o.set(1);
    expect(await settled(p)).toBe(true);
  });

  test("a screen on another tab's stack reads that tab's layer, not the first tab's (lead 2243 W4)", async () => {
    navStore.set({ ...was, tab: "archive", drawer: false, stacks: { chat: [], explore: [], archive: [{ key: "x#1", screen: "s" }], profile: [] } } as NavState);
    layer("tab:chat", { x: 0, o: 1 });
    const t = layer("tab:archive", { x: 0, o: 0.12, y: 6 });
    layer("x#1", { x: 0, o: 1 });
    const p = whenEntered("x#1");
    expect(await settled(p)).toBe(false);
    t.o.set(1);
    t.y.set(0);
    expect(await settled(p)).toBe(true);
  });

  test("a screen under the top of its stack (a stack opened in one go) reads its tab's layer too (lead 2243 W3)", async () => {
    fresh(["a#1", "b#2"]);
    const t = layer("tab:chat", { x: 0, o: 0.12, y: 6 });
    layer("a#1", { x: 0, o: 1 });
    layer("b#2", { x: 0, o: 1 });
    const p = whenEntered("a#1");
    expect(await settled(p)).toBe(false);
    t.o.set(1);
    t.y.set(0);
    expect(await settled(p)).toBe(true);
  });

  test("a layer that leaves before it looks still never resolves, and lets go of its values and its tab's", async () => {
    fresh(["a#1"]);
    const t = layer("tab:chat", { x: 0, o: 1 });
    const l = layer("a#1", { x: 40, o: 0 });
    const p = whenEntered("a#1");
    expect(listeners(t)).toEqual([0, 1, 1]);
    layers.delete("a#1"); // popped (NavStack forgets it once its exit plays)
    t.o.set(0.5); // any change of a value it watched (a value set to what it holds tells no one)
    await tick();
    expect(listeners(t)).toEqual([0, 0, 0]);
    expect(listeners(l)).toEqual([0, 0, 0]);
    l.x.set(0);
    l.o.set(1);
    expect(await settled(p)).toBe(false);
  });
});

describe("where a tab starts: set on its layer as it mounts, entering on a switch after NavStack mounted (DD 2251)", () => {
  const Dummy = (() => null) as ComponentType<ScreenProps>;
  /** the tab layer's drawn style in a static render (no effects run: the first paint as React gives it) */
  const tabStyle = (el: ReturnType<typeof createElement>) => /<div class="tab-layer"[^>]*style="([^"]*)"/.exec(renderToStaticMarkup(el))?.[1] ?? "";
  const opacity = (style: string) => Number(/opacity:\s*([\d.]+)/.exec(style)?.[1] ?? "1");
  const at = (tab: string) => [layers.get(`tab:${tab}`)!.o.get(), layers.get(`tab:${tab}`)!.y.get()];
  /** archive's root registered, chat on screen, then a switch to archive: the clock moves past any NavStack's 0 */
  function toArchive() {
    registerTabRoot("archive", Dummy);
    made.push(rootKey("archive"));
    fresh();
    nav.setTab("archive");
    expect([navStore.get().tab, tabSwitchedAt() > 0]).toEqual(["archive", true]);
  }

  test("a tab's first visit after NavStack mounted paints at .12 and 6 px from its layer, though an earlier NavStack left the layer at 0", async () => {
    // archive was visited under a NavStack since gone, and left (opacity and rise 0)
    layer("tab:archive", { x: 0, o: 0, y: 0 });
    toArchive();
    const style = tabStyle(createElement(TabLayer, { tab: "archive", active: true, since: 0 }));
    expect([opacity(style), style.includes("translateY(6px)")]).toEqual([0.12, true]);
    expect(at("archive")).toEqual([0.12, 6]);
    // whenEntered reads that layer: its root is not still until the ramp and the rise end
    const p = whenEntered(rootKey("archive"));
    expect(await settled(p)).toBe(false);
    layers.get("tab:archive")!.o.set(1);
    expect(await settled(p)).toBe(false);
    layers.get("tab:archive")!.y.set(0.3);
    expect(await settled(p)).toBe(true);
  });

  test("NavStack mounted again: the tab on screen with it never enters, though a switch came before and its entrance was cut short", async () => {
    // archive was mid-entrance when its NavStack went (signed out); the new NavStack mounts on it
    layer("tab:archive", { x: 0, o: 0.12, y: 6 });
    toArchive();
    const style = tabStyle(createElement(NavStack));
    expect([opacity(style), style.includes("translateY")]).toEqual([1, false]);
    expect(at("archive")).toEqual([1, 0]);
    expect(await settled(whenEntered(rootKey("archive")))).toBe(true);
  });

  test("a tab drawn with no entrance: not on screen (opacity 0), or with reduce motion (opacity 1); no rise either way (lead 2243 W11)", async () => {
    layer("tab:archive", { x: 0, o: 0.5, y: 6 });
    toArchive();
    // mounted while another tab is on screen (two switches before its first render)
    let style = tabStyle(createElement(TabLayer, { tab: "archive", active: false, since: 0 }));
    expect([opacity(style), style.includes("translateY")]).toEqual([0, false]);
    expect(at("archive")).toEqual([0, 0]);
    // reduce motion: on screen at once, and whenEntered with it
    tierStore.set({ ...tier0, reduceMotion: true });
    style = tabStyle(createElement(TabLayer, { tab: "archive", active: true, since: 0 }));
    expect([opacity(style), style.includes("translateY")]).toEqual([1, false]);
    expect(at("archive")).toEqual([1, 0]);
    expect(await settled(whenEntered(rootKey("archive")))).toBe(true);
  });

  test("the stack layers carry a rise of 0 and never move it", () => {
    expect(layer("plain#1", { x: 0, o: 1 }).y.get()).toBe(0);
  });
});
