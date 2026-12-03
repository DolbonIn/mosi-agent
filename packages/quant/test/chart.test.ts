/** The level chart (D10, DD 1935 §4 + DD 1949): geometry read back from the SVG string. Synthetic bars only. */
import { describe, expect, test } from "bun:test";
import { APP_THEME, DECK_ADVANCE, DECK_CHART, DECK_THEME, FULL_VIEW, LABEL_PRIORITY, LEGEND, PHONE_CARD, advanceEm, labelEm, levelChart, niceTicks, stack, type ChartLevel } from "../src/chart";
import { sma } from "../src/indicators";
import type { Bar } from "../src/types";
import { addDays } from "./fixtures";

/** 260 trading-ish days from 2025-11-03: a slow drift, a dip, a rebound (deterministic) */
function bars(n = 260): Bar[] {
  const out: Bar[] = [];
  let c = 30;
  for (let i = 0; i < n; i++) {
    const wave = Math.sin(i / 9) * 0.6 + (i > 200 && i < 230 ? -0.25 : i >= 230 ? 0.3 : 0.02);
    const o = c;
    c = Math.max(5, c + wave * 0.5);
    out.push({ t: addDays("2025-11-03", Math.floor(i * 1.4)), o, h: Math.max(o, c) + 0.4, l: Math.min(o, c) - 0.4, c, v: 100 + (i % 7) * 10 });
  }
  return out;
}
const B = bars();
const last = B.at(-1)!.c;
const LV: ChartLevel[] = [
  { kind: "stop", price: Math.round((last - 3) * 100) / 100 },
  { kind: "target1", price: Math.round((last + 2) * 100) / 100 },
  { kind: "support", price: Math.round((last - 1.5) * 100) / 100 },
  { kind: "buyZone", price: Math.round((last - 1) * 100) / 100, hi: Math.round((last - 0.5) * 100) / 100 },
];
const attrs = (svg: string, sel: RegExp) => [...svg.matchAll(sel)].map((m) => m[0]);
const num = (el: string, a: string) => Number(el.match(new RegExp(` ${a}="([-0-9.]+)"`))![1]);
const lines = (svg: string) => attrs(svg, /<line [^>]*data-level="[a-z0-9]+"[^>]*\/>/g).map((l) => ({ kind: l.match(/data-level="(\w+)"/)![1]!, y: num(l, "y1") }));
const labels = (svg: string) => attrs(svg, /<text [^>]*data-label="\w+"[^>]*>.*?<\/text>/g).map((t) => ({ kind: t.match(/data-label="(\w+)"/)![1]!, y: num(t, "y"), text: t.replace(/<[^>]+>/g, "") }));

describe("helpers", () => {
  test("stack: labels stay on their lines when they fit, and part evenly around a crowd when they do not", () => {
    expect(stack([10, 40, 70], 18, 0, 100)).toEqual([10, 40, 70]);
    expect(stack([50, 50], 18, 0, 100)).toEqual([41, 59]);
    expect(stack([0, 5], 18, 4, 100)).toEqual([4, 22]);
    expect(stack([95, 99], 18, 0, 100)).toEqual([82, 100]);
    const s = stack([10, 12, 14, 60], 18, 0, 200);
    expect(s.every((v, i) => i === 0 || v - s[i - 1]! >= 18 - 1e-9)).toBe(true);
  });
  test("niceTicks: at most four lines on 1 / 2 / 2.5 / 5 steps", () => {
    expect(niceTicks(23.4, 38.9)).toEqual([25, 30, 35]);
    expect(niceTicks(181_000, 204_000)).toEqual([185_000, 190_000, 195_000, 200_000]);
    for (const [a, b] of [[0.3, 0.9], [9, 41], [1200, 1290]] as const) expect(niceTicks(a, b).length).toBeLessThanOrEqual(4);
  });
  test("labelEm × size is at least the width measured in Chrome and WebKit on macOS (word at the label weight, price 400)", () => {
    // getComputedTextLength, 11-26, app font (tokens.css --font-text); both engines gave the same widths to 0.1 px
    const measured: [string, number, number][] = [
      ["1차 익절 39.87", 13, 85.4], ["1차 익절 136.50", 13, 93.5], ["손절 189,400", 13, 78.5], ["1차 익절 1,234.50", 13, 105.4],
      ["매수 검토", 13, 48.4], ["2차 익절 ↑", 13, 59.3], ["1차 익절 39.87", 15, 97.5], ["1차 익절 1,234.50", 15, 120.1], ["2차 익절 ↑", 15, 67.9],
      // the current price, all at the label weight
      ["189,400", 13, 55.1], ["1,234,567.89", 13, 88.9], ["1,234,567.89", 15, 103.5],
    ];
    for (const [text, size, px] of measured) expect(labelEm(text) * size).toBeGreaterThanOrEqual(px);
    // and not so loose that a two-digit target loses its price on the phone card (room 90 px)
    expect(labelEm("1차 익절 39.87") * 13).toBeLessThanOrEqual(90);
    expect(labelEm("1차 익절 136.50") * 13).toBeGreaterThan(90);
  });
  test("priority: 손절 > 현재가 > 무효화 > 1차 익절 > 알림 > 매수 검토 > 저항 > 지지 > 2·3차 익절", () => {
    expect(LABEL_PRIORITY).toEqual(["stop", "current", "invalidate", "target1", "alert", "buyZone", "resistance", "support", "target2", "target3"]);
  });
});

describe("the person's own price and the invalidation price (DD 0914 D4)", () => {
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const lv: ChartLevel[] = [...LV, { kind: "alert", price: r2(last + 1) }, { kind: "invalidate", price: r2(last - 2.2) }];
  const cases = [
    ["app", APP_THEME, FULL_VIEW, "var(--label-2)", "var(--danger)"],
    ["deck", DECK_THEME, DECK_CHART, "#5A616C", "#A62B21"],
  ] as const;
  for (const [name, theme, layout, alertColour, dangerColour] of cases) {
    test(`${name}: a line each at its price, 알림 thin and solid, 무효화 dotted in the stop's colour; labelled with their prices`, () => {
      const c = levelChart({ bars: B, levels: lv, summary: "x", unit: "USD", asOf: "11월 26일 종가 기준", source: "Yahoo" }, theme, layout);
      const line = (k: string) => attrs(c.svg, new RegExp(`<line [^>]*data-level="${k}"[^>]*/>`, "g"));
      const [alert] = line("alert");
      const [inval] = line("invalidate");
      const [stop] = line("stop");
      expect(line("alert").length).toBe(1);
      expect(line("invalidate").length).toBe(1);
      expect(alert).toContain(`stroke="${alertColour}"`);
      expect(alert).not.toContain("stroke-dasharray");
      expect(inval).toContain(`stroke="${dangerColour}"`);
      expect(stop).toContain(`stroke="${dangerColour}"`);
      // the same colour as the stop, told apart by the line's shape: round dots against the stop's dashes
      const dash = (l: string) => l.match(/stroke-dasharray="([^"]+)"/)![1]!;
      expect(dash(inval!)).not.toBe(dash(stop!));
      expect(inval).toContain('stroke-linecap="round"');
      expect(Number(dash(inval!).split(" ")[0])).toBeLessThan(Number(dash(stop!).split(" ")[0]));
      // at their prices: the alert between the current price and the first target, the invalidation between the support
      // and the stop (a higher price is higher up: a smaller y)
      const ys = Object.fromEntries(lines(c.svg).map((l) => [l.kind, l.y]));
      expect(ys.alert!).toBeGreaterThan(ys.target1!);
      expect(ys.invalidate!).toBeGreaterThan(ys.support!);
      expect(ys.invalidate!).toBeLessThan(ys.stop!);
      const labs = Object.fromEntries(labels(c.svg).map((l) => [l.kind, l.text]));
      expect(labs.alert).toBe(`알림 ${r2(last + 1).toFixed(2)}`);
      expect(labs.invalidate).toBe(`무효화 ${r2(last - 2.2).toFixed(2)}`);
      expect(c.issues).toEqual([]);
    });
  }
  test("a crowded card gives up the alert's label before the invalidation's, both after the stop and the current price", () => {
    // all nine kinds on a card 100 high: four slots (손절, 현재가, 무효화, 1차 익절), the lower ranks go
    const crowd: ChartLevel[] = [...lv, { kind: "resistance", price: r2(last + 0.6) }, { kind: "target2", price: r2(last + 2.6) }, { kind: "target3", price: r2(last + 3.2) }];
    const c = levelChart({ bars: B, levels: crowd, summary: "x" }, APP_THEME, { ...PHONE_CARD, mainH: 100 });
    const dropped = c.issues.filter((i) => i.code === "label_dropped").map((i) => i.kind);
    expect(dropped).toEqual(["alert", "buyZone", "resistance", "support", "target2", "target3"]);
    expect(labels(c.svg).map((l) => l.kind).sort()).toEqual(["current", "invalidate", "stop", "target1"]);
    // the lines stay whatever happens to their labels
    expect(lines(c.svg).map((l) => l.kind)).toContain("alert");
  });
});

describe("phone card", () => {
  const c = levelChart({ bars: B, levels: LV, summary: "합성 & 예시 <차트>" }, APP_THEME, PHONE_CARD);
  test("326 × 264, plot 194 wide (left 32, right 100), role img with the server's sentence escaped", () => {
    expect([c.width, c.height]).toEqual([326, 264]);
    expect(c.plot.x1 - c.plot.x0).toBe(194);
    expect(c.svg).toContain('role="img" aria-label="합성 &amp; 예시 &lt;차트&gt;"');
  });
  test("60 candles, body max(2, floor(slot × 0.6)); no volume profile, no MACD", () => {
    const candles = attrs(c.svg, /<rect [^>]*data-role="candle"[^>]*\/>/g);
    expect(candles.length).toBe(60);
    expect(new Set(candles.map((r) => num(r, "width")))).toEqual(new Set([Math.max(2, Math.floor((194 / 60) * 0.6))]));
    expect(c.svg).not.toContain('data-role="profile"');
    expect(c.svg).not.toContain('data-role="macd"');
    expect(["ma20", "ma50", "ma200", "vwap", "rsi"].every((k) => c.svg.includes(`data-role="${k}"`))).toBe(true);
  });
  test("every level line inside the plot box; the band too", () => {
    for (const l of lines(c.svg)) {
      expect(l.y).toBeGreaterThanOrEqual(c.plot.y0);
      expect(l.y).toBeLessThanOrEqual(c.plot.y1);
    }
    expect(lines(c.svg).map((l) => l.kind).sort()).toEqual(["stop", "support", "target1"]);
    const band = attrs(c.svg, /<rect [^>]*data-level="buyZone"[^>]*\/>/g);
    expect(band.length).toBe(1);
    expect(num(band[0]!, "y")).toBeGreaterThanOrEqual(c.plot.y0);
    expect(num(band[0]!, "y") + num(band[0]!, "height")).toBeLessThanOrEqual(c.plot.y1);
  });
  test("labels: one line each, ≥ 18 apart, inside the main panel; the band's word alone; the current price a bare number", () => {
    const ls = labels(c.svg).sort((a, b) => a.y - b.y);
    expect(ls.every((l, i) => i === 0 || l.y - ls[i - 1]!.y >= 18 - 0.11)).toBe(true);
    expect(ls.every((l) => l.y >= c.plot.y0 && l.y <= c.plot.y1 + 13)).toBe(true);
    const by = Object.fromEntries(ls.map((l) => [l.kind, l.text]));
    expect(by.stop).toBe(`손절 ${LV[0]!.price.toFixed(2)}`);
    expect(by.buyZone).toBe("매수 검토");
    expect(by.current).toBe(last.toFixed(2));
    expect(c.issues).toEqual([]);
  });
  test("app colours are CSS variables only (no hex), month ticks in Korean", () => {
    expect(c.svg.match(/#[0-9a-fA-F]{3,6}\b/g)).toBeNull();
    expect(c.svg).toMatch(/data-role="date">\d{1,2}월</);
  });
});

describe("off-scale levels and crowded labels", () => {
  test("a level that would squeeze the candles under half the plot: no line, its word + arrow, level_offscale", () => {
    const far = levelChart({ bars: B, levels: [...LV, { kind: "target2", price: last * 3 }], summary: "x" }, APP_THEME, PHONE_CARD);
    expect(lines(far.svg).some((l) => l.kind === "target2")).toBe(false);
    expect(labels(far.svg).find((l) => l.kind === "target2")?.text).toBe("2차 익절 ↑");
    expect(far.issues).toContainEqual({ code: "level_offscale", kind: "target2", price: last * 3 });
    const low = levelChart({ bars: B, levels: [...LV, { kind: "support", price: 0.01 }], summary: "x" }, APP_THEME, PHONE_CARD);
    expect(labels(low.svg).some((l) => l.text === "지지 ↓")).toBe(true);
    for (const l of lines(low.svg)) expect(l.y).toBeLessThanOrEqual(low.plot.y1);
  });
  test("a level just outside the candles is taken into the range and drawn", () => {
    const hi = Math.max(...B.slice(-60).map((b) => b.h));
    const near = levelChart({ bars: B, levels: [{ kind: "resistance", price: hi + 0.2 }], summary: "x" }, APP_THEME, PHONE_CARD);
    expect(lines(near.svg).map((l) => l.kind)).toEqual(["resistance"]);
    expect(near.issues).toEqual([]);
  });
  test("too many labels for the column: the lowest priority goes first, never 손절 or the current price", () => {
    const tiny = { ...PHONE_CARD, mainH: 90 };
    const all: ChartLevel[] = [
      ...LV,
      { kind: "resistance", price: last + 1 },
      { kind: "target2", price: last + 2.5 },
      { kind: "target3", price: last + 2.8 },
    ];
    const c = levelChart({ bars: B, levels: all, summary: "x" }, APP_THEME, tiny);
    const dropped = c.issues.filter((i) => i.code === "label_dropped").map((i) => i.kind);
    expect(dropped.length).toBeGreaterThan(0);
    const kept = labels(c.svg).map((l) => l.kind);
    expect(kept).toContain("stop");
    expect(kept).toContain("current");
    const rank = (k: string) => LABEL_PRIORITY.indexOf(k as never);
    expect(Math.min(...dropped.map(rank))).toBeGreaterThan(Math.max(...kept.map(rank)));
  });
});

describe("label column width (DD 2145): clamp(widest drawn label + 10, right, rightMax)", () => {
  const scaled = (k: number) => B.map((b) => ({ ...b, o: b.o * k, h: b.h * k, l: b.l * k, c: b.c * k }));
  const rightOf = (c: { width: number; plot: { x1: number } }) => c.width - c.plot.x1;
  const at = (price: number, digits = 2) => {
    const k = price / (last + 2);
    return levelChart({ bars: scaled(k), levels: [{ kind: "target1", price }], summary: "x", digits }, APP_THEME, PHONE_CARD);
  };
  test("two-digit dollars keep 100 (plot 194)", () => {
    const c = levelChart({ bars: B, levels: LV, summary: "x" }, APP_THEME, PHONE_CARD);
    expect(rightOf(c)).toBe(100);
    expect(c.plot.x1 - c.plot.x0).toBe(194);
  });
  test("1차 익절 136.50 (93.5 px measured): the column widens to about 107 and the price stays", () => {
    const c = at(136.5);
    expect(rightOf(c)).toBe(Math.ceil(labelEm("1차 익절 136.50") * 13 + 10));
    expect(rightOf(c)).toBeGreaterThan(100);
    expect(rightOf(c)).toBeLessThan(112);
    expect(labels(c.svg).find((l) => l.kind === "target1")?.text).toBe("1차 익절 136.50");
    expect(c.issues).toEqual([]);
  });
  test("won 189,400: about 116, the price stays", () => {
    const c = at(189_400, 0);
    expect(rightOf(c)).toBeGreaterThan(108);
    expect(rightOf(c)).toBeLessThanOrEqual(120);
    expect(labels(c.svg).find((l) => l.kind === "target1")?.text).toBe("1차 익절 189,400");
  });
  test("past the cap: 128, the price gives way to its word, label_price_dropped", () => {
    const c = at(12_345_678, 0);
    expect(rightOf(c)).toBe(128);
    expect(labels(c.svg).find((l) => l.kind === "target1")?.text).toBe("1차 익절");
    expect(c.issues).toContainEqual({ code: "label_price_dropped", kind: "target1", price: 12_345_678 });
  });
  test("the deck: 120 at least, 160 at most; 1차 익절 1,234.50 (120.1 px) fits", () => {
    const k = 1234.5 / (last + 2);
    const d = levelChart({ bars: scaled(k), levels: [{ kind: "target1", price: 1234.5 }], summary: "x", unit: "USD", asOf: "11월 26일 종가 기준", source: "Yahoo" }, DECK_THEME, DECK_CHART);
    expect(rightOf(d)).toBeGreaterThan(120);
    expect(rightOf(d)).toBeLessThanOrEqual(160);
    expect(labels(d.svg).find((l) => l.kind === "target1")?.text).toBe("1차 익절 1,234.50");
  });
  test("a dropped label (crowding) does not widen the column; the same input gives the same chart", () => {
    const c1 = at(136.5);
    expect(at(136.5).svg).toBe(c1.svg);
    const tiny = { ...PHONE_CARD, mainH: 60 };
    const k = 136.5 / (last + 2);
    const c = levelChart({ bars: scaled(k), levels: [{ kind: "stop", price: Math.round((last - 3) * k * 100) / 100 }, { kind: "target3", price: 136.5 }], summary: "x" }, APP_THEME, tiny);
    // two slots: the current price and 손절 stay, 3차 익절 (the widest) is dropped and does not size the column
    expect(c.issues).toContainEqual({ code: "label_dropped", kind: "target3", price: 136.5 });
    expect(labels(c.svg).map((l) => l.kind).sort()).toEqual(["current", "stop"]);
    expect(rightOf(c)).toBe(100);
  });
});

describe("price ticks on the left: never clipped", () => {
  const scaled = (k: number) => B.map((b) => ({ ...b, o: b.o * k, h: b.h * k, l: b.l * k, c: b.c * k, v: b.v }));
  const ticks = (svg: string) => attrs(svg, /<text [^>]*data-role="tick"[^>]*>[^<]*<\/text>/g).map((t) => ({ x: num(t, "x"), text: t.replace(/<[^>]+>/g, "") }));
  test("two-digit dollars: left 32", () => {
    const c = levelChart({ bars: B, levels: LV, summary: "x" }, APP_THEME, PHONE_CARD);
    expect(c.plot.x0).toBe(32);
    expect(ticks(c.svg).length).toBeGreaterThan(1);
  });
  test("won (150,000–250,000): the column widens and every tick number starts inside the chart", () => {
    for (const layout of [PHONE_CARD, FULL_VIEW]) {
      const c = levelChart({ bars: scaled(6000), levels: [], summary: "x", digits: 0 }, APP_THEME, layout);
      const ts = ticks(c.svg);
      expect(ts.length).toBeGreaterThan(1);
      expect(c.plot.x0).toBeGreaterThan(32);
      expect(c.plot.x0).toBeLessThanOrEqual(72);
      for (const t of ts) expect(t.x - labelEm(t.text) * APP_THEME.tick.size).toBeGreaterThanOrEqual(0);
    }
  });
  test("KRW ticks in 만 (DD 2228-b): 15만 · 20만 · 25만, the column back to 32–40, labels and the price exact", () => {
    const lv: ChartLevel[] = [{ kind: "target1", price: 211_700 }];
    const cap = { unit: "원", asOf: "11월 26일 종가 기준", source: "KRX" };
    for (const layout of [PHONE_CARD, FULL_VIEW, DECK_CHART]) {
      const theme = layout === DECK_CHART ? DECK_THEME : APP_THEME;
      const won = levelChart({ bars: scaled(6000), levels: lv, summary: "x", digits: 0, currency: "KRW", ...cap }, theme, layout);
      const full = levelChart({ bars: scaled(6000), levels: lv, summary: "x", digits: 0, ...cap }, theme, layout);
      const ts = ticks(won.svg).map((t) => t.text);
      expect(ts.length).toBeGreaterThan(1);
      for (const t of ts) expect(t).toMatch(/^\d+(\.\d)?만$/);
      expect(ticks(full.svg).every((t) => /^\d{2,3},\d{3}$/.test(t.text))).toBe(true);
      expect(won.plot.x0).toBeLessThan(full.plot.x0);
      expect(won.plot.x0).toBeLessThanOrEqual(layout === DECK_CHART ? 48 : 40);
      expect(won.svg.replace(/<[^>]+>/g, "").includes("1차 익절 211,700")).toBe(true);
    }
  });
  test("past leftMax the tick numbers go and the grid lines stay", () => {
    const c = levelChart({ bars: scaled(1e6), levels: [], summary: "x", digits: 0 }, APP_THEME, PHONE_CARD);
    expect(c.plot.x0).toBe(72);
    expect(ticks(c.svg)).toEqual([]);
    expect(attrs(c.svg, /data-role="grid"/g).length).toBeGreaterThan(1);
  });
});

describe("label rules (DD 1949, DD 2145)", () => {
  const charts = [
    ["phone", levelChart({ bars: B, levels: LV, summary: "x" }, APP_THEME, PHONE_CARD)],
    ["full", levelChart({ bars: B, levels: LV, summary: "x" }, APP_THEME, FULL_VIEW)],
    ["deck", levelChart({ bars: B, levels: LV, summary: "x", unit: "USD", asOf: "11월 26일 종가 기준", source: "Yahoo" }, DECK_THEME, DECK_CHART)],
  ] as const;
  test("매수 검토 is the band's word alone, with no number, in every layout", () => {
    for (const [, c] of charts) expect(labels(c.svg).find((l) => l.kind === "buyZone")?.text).toBe("매수 검토");
  });
  test("every label starts at or right of the leader's end (plot.x1 + 8)", () => {
    for (const [, c] of charts) {
      const xs = attrs(c.svg, /<text [^>]*data-label="\w+"[^>]*>/g).map((t) => num(t, "x"));
      expect(xs.length).toBeGreaterThan(3);
      for (const x of xs) expect(x).toBeGreaterThanOrEqual(c.plot.x1 + 8);
    }
  });
  test("a label moved off its line (> 1.5 px) has one leader from its line; a label on its line has none", () => {
    const near: ChartLevel[] = [
      { kind: "stop", price: Math.round((last - 3) * 100) / 100 },
      { kind: "support", price: Math.round((last - 0.1) * 100) / 100 },
      { kind: "resistance", price: Math.round((last + 0.1) * 100) / 100 },
    ];
    const c = levelChart({ bars: B, levels: near, summary: "x" }, APP_THEME, PHONE_CARD);
    const size = APP_THEME.label.size;
    const yOf = (p: number) => c.plot.y0 + (1 - (p - c.range.lo) / (c.range.hi - c.range.lo)) * (c.plot.y1 - c.plot.y0);
    const priceOf: Record<string, number> = { current: last, ...Object.fromEntries(near.map((l) => [l.kind, l.price])) };
    const ls = labels(c.svg).map((l) => ({ ...l, py: l.y - size * 0.35, want: yOf(priceOf[l.kind]!) }));
    const moved = ls.filter((l) => Math.abs(l.py - l.want) > 1.5 + 0.1);
    const still = ls.filter((l) => Math.abs(l.py - l.want) <= 1.5 - 0.1);
    expect(moved.length).toBeGreaterThan(0);
    expect(still.length).toBeGreaterThan(0);
    const leaders = attrs(c.svg, /<path [^>]*data-role="leader"[^>]*\/>/g).map((p) => p.match(/d="M([-0-9.]+),([-0-9.]+) L[-0-9.]+,[-0-9.]+ L[-0-9.]+,([-0-9.]+)"/)!.slice(1).map(Number));
    expect(leaders.length).toBe(moved.length);
    for (const l of moved) expect(leaders.some(([x0, from, to]) => x0 === c.plot.x1 && Math.abs(from! - l.want) < 0.11 && Math.abs(to! - l.py) < 0.11)).toBe(true);
  });
});

describe("full view and deck", () => {
  test("full view: 358 × 420 with the volume profile and the MACD histogram", () => {
    const f = levelChart({ bars: B, levels: LV, summary: "x" }, APP_THEME, FULL_VIEW);
    expect([f.width, f.height]).toEqual([358, 420]);
    expect(f.svg).toContain('data-role="profile"');
    expect(f.svg).toContain('data-role="macd"');
    const prof = attrs(f.svg, /<rect [^>]*data-role="profile"[^>]*\/>/g);
    expect(prof.length).toBeLessThanOrEqual(3);
    expect(prof.every((r) => num(r, "width") <= 48 + 0.05 && num(r, "y") >= f.plot.y0 - 0.05)).toBe(true);
  });
  test("deck: 1152 × 400, deck colours only from its theme, caption with unit · basis · source, M/D dates", () => {
    const d = levelChart({ bars: B, levels: LV, summary: "x", unit: "USD", asOf: "11월 26일 종가 기준", source: "Yahoo" }, DECK_THEME, DECK_CHART);
    expect([d.width, d.height]).toEqual([1152, 400]);
    const palette = new Set(JSON.stringify(DECK_THEME).match(/#[0-9A-F]{6}/gi)!.map((h) => h.toUpperCase()));
    expect([...d.svg.matchAll(/#[0-9a-fA-F]{6}\b/g)].every((m) => palette.has(m[0].toUpperCase()))).toBe(true);
    expect(d.svg).toContain('data-role="caption">USD · 11월 26일 종가 기준 · Yahoo</text>');
    expect(d.svg).toMatch(/data-role="date">\d{1,2}\/\d{1,2}</);
    expect(labels(d.svg).every((l, i, a) => i === 0 || Math.abs(l.y - a[i - 1]!.y) >= 0)).toBe(true);
  });
  test("never NaN in the drawing: a broken bar or current price refuses, a broken level is left out (level_invalid)", () => {
    const broken = B.map((b, i) => (i === B.length - 3 ? { ...b, c: NaN } : b));
    expect(() => levelChart({ bars: broken, levels: LV, summary: "x" }, APP_THEME, PHONE_CARD)).toThrow();
    expect(() => levelChart({ bars: B.map((b, i) => (i === 5 ? { ...b, v: Infinity } : b)), levels: LV, summary: "x" }, APP_THEME, PHONE_CARD)).toThrow();
    expect(() => levelChart({ bars: B, levels: LV, summary: "x", current: NaN }, APP_THEME, PHONE_CARD)).toThrow();
    const c = levelChart({ bars: B, levels: [...LV, { kind: "target2", price: NaN }, { kind: "buyZone", price: 30, hi: Infinity }], summary: "x" }, APP_THEME, FULL_VIEW);
    expect(c.svg).not.toContain("NaN");
    expect(c.svg).not.toContain("확인 불가");
    expect(c.issues.filter((i) => i.code === "level_invalid").map((i) => i.kind)).toEqual(["target2", "buyZone"]);
  });
  test("deck refuses to draw without unit, basis and source (FA4 #8)", () => {
    expect(() => levelChart({ bars: B, levels: LV, summary: "x" }, DECK_THEME, DECK_CHART)).toThrow();
  });
});

describe("the deck's legend (DD 1455)", () => {
  const CAP = { unit: "단위 달러", asOf: "11월 26일 종가", source: "토스증권 · 합성" };
  const deck = (note: string, bars = B) => levelChart({ bars, levels: LV, summary: "x", ...CAP }, DECK_THEME, DECK_CHART, { note });
  const legendOf = (svg: string) => svg.match(/<g data-role="legend" data-row="(\d)">(.*?)<\/g>/)!;
  const keys = (svg: string) => attrs(legendOf(svg)[2]!, /<(line|rect) [^>]*data-key="\w+"[^>]*\/>/g);
  const words = (svg: string) => attrs(legendOf(svg)[2]!, /<text [^>]*>.*?<\/text>/g).map((t) => ({ x: num(t, "x"), y: num(t, "y"), text: t.replace(/<[^>]+>/g, ""), el: t }));
  const caption = (svg: string) => svg.match(/<text [^>]*data-role="caption">.*?<\/text>/)![0];
  const kx = (el: string) => num(el, el.startsWith("<rect") ? "x" : "x1");
  const SHORT = "손절선은 직전 저점 아래예요";
  const LONG = "손절선까지 남은 거리와 20일선 아래로 내려간 기간을 함께 봐요";

  test("20일 · 50일 · 200일 · VWAP · 매물대, each a 20 px sample in its own line's colour, width and dash (매물대 a box of the profile's fill), the word 6 px on at 15 px #7B8089", () => {
    const d = deck(SHORT);
    expect(words(d.svg).map((w) => w.text)).toEqual(["20일", "50일", "200일", "VWAP", "매물대"]);
    const k = keys(d.svg);
    for (const [i, name] of (["ma20", "ma50", "ma200", "vwap"] as const).entries()) {
      const st = DECK_THEME[name];
      expect(k[i]).toContain(`data-key="${name}"`);
      expect(k[i]).toContain(`stroke="${st.color}" stroke-width="${st.width}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ""}${st.round ? ' stroke-linecap="round"' : ""}`);
      expect(num(k[i]!, "x2") - num(k[i]!, "x1")).toBeCloseTo(LEGEND.sample, 5);
    }
    expect(k[4]).toContain('data-key="profile"');
    expect(k[4]).toContain('fill="#E7E3D7"');
    expect([num(k[4]!, "width"), num(k[4]!, "height")]).toEqual([20, 10]);
    words(d.svg).forEach((w, i) => {
      expect(w.el).toContain('font-size="15" fill="#7B8089"');
      expect(w.x - kx(k[i]!) - LEGEND.sample).toBeCloseTo(LEGEND.gap, 0);
    });
    // 16 px from a word's end to the next sample, by the deck font's widths
    words(d.svg).slice(0, -1).forEach((w, i) => {
      const next = kx(k[i + 1]!);
      expect(next - (w.x + advanceEm(w.text, DECK_ADVANCE) * 15)).toBeCloseTo(LEGEND.item, 0);
    });
  });

  test("on the caption row 24 px after the caption while it ends 24 px or more before the note; else on the row under it, from the plot's left edge", () => {
    const one = deck(SHORT);
    expect(one.legend!.row).toBe(1);
    expect(legendOf(one.svg)[1]).toBe("1");
    const cap = caption(one.svg);
    expect(words(one.svg).every((w) => w.y === num(cap, "y"))).toBe(true);
    expect(one.legend!.x0).toBeCloseTo(num(cap, "x") + advanceEm(`${CAP.unit} · ${CAP.asOf} · ${CAP.source}`, DECK_ADVANCE) * 15 + LEGEND.after, 5);
    expect(one.legend!.x1 + LEGEND.clear).toBeLessThanOrEqual(one.plot.x1 - advanceEm(SHORT, DECK_ADVANCE) * DECK_THEME.label.size);
    const two = deck(LONG);
    expect(LONG.length).toBeLessThanOrEqual(40);
    expect(two.legend!.row).toBe(2);
    expect(legendOf(two.svg)[1]).toBe("2");
    expect(two.legend!.x0).toBe(two.plot.x0);
    expect(words(two.svg).every((w) => w.y > num(caption(two.svg), "y") + 20)).toBe(true);
    // with a one-row legend the note would come within 24 px
    expect(one.legend!.x1 - one.legend!.x0).toBeCloseTo(two.legend!.x1 - two.legend!.x0, 5);
    expect(num(caption(two.svg), "x") + (one.legend!.x0 - num(cap, "x")) + (two.legend!.x1 - two.legend!.x0) + LEGEND.clear).toBeGreaterThan(two.plot.x1 - advanceEm(LONG, DECK_ADVANCE) * DECK_THEME.label.size);
    // no note: the plot's right edge is the limit
    expect(deck("").legend!.row).toBe(1);
  });

  test("a second row costs the plot its height, not the chart: 1152 × 400 both ways, the plot's top 25 px lower, every label and the legend apart", () => {
    const one = deck(SHORT);
    const two = deck(LONG);
    expect([two.width, two.height]).toEqual([one.width, one.height]);
    expect([one.plot.y0, two.plot.y0]).toEqual([33, 58]);
    expect(two.plot.y1).toBe(one.plot.y1);
    // the labels' column starts right of the plot, far past the second row's end
    const xs = attrs(two.svg, /<text [^>]*data-label="\w+"[^>]*>/g).map((t) => num(t, "x"));
    expect(Math.min(...xs)).toBeGreaterThan(two.legend!.x1 + 24);
  });

  test("the label column keeps the one-row caption's top on both rows (DD 1634): seven levels and the price draw all eight labels under a long note, an off-scale level's ↑ at the same y", () => {
    const r = (p: number) => Math.round(p * 100) / 100;
    const L7: ChartLevel[] = [
      { kind: "stop", price: r(last - 3) },
      { kind: "invalidate", price: r(last - 3.5) },
      { kind: "buyZone", price: r(last - 1.2), hi: r(last - 0.8) },
      { kind: "resistance", price: r(last + 1) },
      { kind: "target1", price: r(last + 2) },
      { kind: "target2", price: r(last + 2.6) },
      { kind: "target3", price: r(last + 400) },
    ];
    const at = (note: string) => levelChart({ bars: B, levels: L7, summary: "x", ...CAP }, DECK_THEME, DECK_CHART, { note });
    const one = at(SHORT);
    const two = at(LONG);
    expect([one.legend!.row, two.legend!.row]).toEqual([1, 2]);
    expect([one.plot.y0, two.plot.y0]).toEqual([33, 58]);
    for (const d of [one, two]) {
      expect(labels(d.svg)).toHaveLength(8);
      expect(d.issues.filter((i) => i.code === "label_dropped")).toEqual([]);
    }
    const up = (d: typeof one) => labels(d.svg).find((l) => l.kind === "target3")!;
    expect(up(one).text).toBe("3차 익절 ↑");
    expect(two.issues.filter((i) => i.code === "level_offscale").map((i) => i.kind)).toEqual(["target3"]);
    // at the column's top: 8 + the one-row caption (25) + half the label (15 / 2), the text's baseline 0.35 em lower
    expect(up(one).y).toBeCloseTo(8 + 25 + 15 / 2 + 15 * 0.35, 0);
    expect(up(two).y).toBe(up(one).y);
    expect(up(two).y).toBeLessThan(two.plot.y0);
  });

  test("only what is drawn: 100 bars leave the 200-day average out, and its word with it", () => {
    const d = deck(SHORT, B.slice(-100));
    expect(d.svg).not.toContain('data-role="ma200"');
    expect(words(d.svg).map((w) => w.text)).toEqual(["20일", "50일", "VWAP", "매물대"]);
  });

  test("no 매물대 when no volume node falls in the plot: the busy days long before, at prices the last 60 never reach; nor 200일, its line all above the plot (DD 1737), nor VWAP, inside it for less than 12 px (DD 1746)", () => {
    const fell = B.map((b, i) => {
      const p = i < 200 ? 90 + 10 * Math.sin(i / 3) : 50 + Math.sin(i);
      return { ...b, o: p, c: p + 0.2, h: p + 0.6, l: p - 0.6, v: i < 200 ? 1000 : 10 };
    });
    const lv: ChartLevel[] = [{ kind: "stop", price: 47 }];
    const d = levelChart({ bars: fell, levels: lv, summary: "x", ...CAP }, DECK_THEME, DECK_CHART, { note: SHORT });
    expect(d.svg).not.toContain('data-role="profile"');
    expect(d.svg).not.toContain('data-role="ma200"');
    expect(d.svg).not.toContain('data-role="vwap"');
    expect(words(d.svg).map((w) => w.text)).toEqual(["20일", "50일"]);
    expect(d.lines).toEqual(["ma20", "ma50"]);
  });

  test("a line of one point is not drawn, so it is not in the legend: 200 bars give the 200-day average one", () => {
    const d = deck(SHORT, B.slice(-200));
    expect(d.svg).not.toContain('data-role="ma200"');
    expect(words(d.svg).map((w) => w.text)).toEqual(["20일", "50일", "VWAP", "매물대"]);
  });

  test("the row turns at 24 px: the longest note that keeps one row leaves 24 px or more, one Hangul letter more would leave less", () => {
    const of = (n: number) => deck("가".repeat(n));
    let n = 1;
    while (n <= 40 && of(n).legend!.row === 1) n++;
    expect(n).toBeLessThanOrEqual(40);
    const keep = of(n - 1);
    const noteW = (k: number) => advanceEm("가".repeat(k), DECK_ADVANCE) * DECK_THEME.label.size;
    expect(keep.plot.x1 - noteW(n - 1) - keep.legend!.x1).toBeGreaterThanOrEqual(LEGEND.clear);
    expect(keep.plot.x1 - noteW(n) - keep.legend!.x1).toBeLessThan(LEGEND.clear);
  });

  test("the phone card and the full view draw no legend (theirs is ui/InvestChart's, outside the SVG)", () => {
    for (const layout of [PHONE_CARD, FULL_VIEW]) {
      const c = levelChart({ bars: B, levels: LV, summary: "x" }, APP_THEME, layout, { note: SHORT });
      expect(c.legend).toBeNull();
      expect(c.svg).not.toContain('data-role="legend"');
    }
  });

  test("DECK_ADVANCE × size is at least what Chrome draws in the deck font, every dot narrow as the deck draws it", () => {
    // 11-30, Noto Sans KR VF in Chrome, the text passed through the deck's narrowDots with its CSS: the SVG caption's box
    // (15 px, tabular-nums), the legend words' computed lengths, the note's box (HTML, 15 px, 600, letter-spacing −0.2 px)
    const captions: [string, number][] = [
      ["단위 달러 · 11월 26일 종가 · 토스증권 · 합성", 274.5], ["단위 % · 11월 26일 종가 · 합성 IR · 모시 계산", 283.9], ["단위 달러 · 11월 27일 종가 · Yahoo(지연 시세)", 292.8],
      ["단위 달러 · 11월 26일 장중 15:40 · 토스증권 · 합성", 316.2], ["단위 원 · 11월 26일 종가 · KIS · 합성", 230.2], ["단위 달러 · 11월 26일 종가 · 토스증권·합성", 266.9],
    ];
    const legend: [string, number][] = [["20일", 30.47], ["200일", 38.8], ["VWAP", 40.42], ["매물대", 41.41]];
    const notes: [string, number][] = [
      ["지지는 20일선, 저항은 직전 고점이에요", 241.5], ["손절선과의 거리를 함께 봐요", 175.2], ["SOXL·KORU는 VWAP 위예요", 186.6],
      ["1차 익절 39.87, 손절 31.20이에요", 214.8], ["탈출·회복 두 줄 모두 위예요 (60일 기준)", 246.5], ["W·M·Q·@ 넓은 글자 시험이에요", 199.6],
    ];
    for (const [text, px] of [...captions, ...legend, ...notes]) expect(advanceEm(text, DECK_ADVANCE) * 15).toBeGreaterThanOrEqual(px);
    // close enough that the gap after a caption stays near its 24 px: at most 16 px more for these
    for (const [text, px] of captions) expect(advanceEm(text, DECK_ADVANCE) * 15).toBeLessThanOrEqual(px + 16);
  });
});

describe("the averages and the VWAP stay inside the plot box (DD 1737: cut at its top and bottom, the range not widened)", () => {
  /** a line's path data as pieces (one per M), each a list of [x, y]; null when the line has no path */
  const pieces = (svg: string, k: string) => {
    const m = svg.match(new RegExp(`<path d="([^"]+)"[^>]*data-role="${k}"`));
    return m ? m[1]!.split("M").filter(Boolean).map((p) => p.split("L").map((xy) => xy.split(",").map(Number) as [number, number])) : null;
  };
  const centres = (c: { bars: readonly { x: number }[] }) => c.bars.map((b) => Math.round(b.x * 10) / 10);
  /** 260 weekday-ish bars around `base`, the wave screens-chat's level-chart fixtures draw (synthetic) */
  const wave = (n: number, base: number, amp: number): Bar[] =>
    Array.from({ length: n }, (_, k) => {
      const c = base + amp * Math.sin(k / 9) + amp * 0.35 * Math.sin(k / 2.7) + (amp / 200) * k;
      const r = (x: number) => Math.round(x * 100) / 100;
      return { t: addDays("2025-11-03", Math.floor(k * 1.4)), o: r(c - amp * 0.05), h: r(c + amp * 0.12), l: r(c - amp * 0.15), c: r(c), v: 1_000_000 + 1000 * k };
    });
  /** closes given per day, the candle 0.1 either side (synthetic) */
  const closes = (cs: readonly number[]): Bar[] => cs.map((c, k) => ({ t: addDays("2025-11-03", Math.floor(k * 1.4)), o: c, h: c + 0.1, l: c - 0.1, c, v: 100 }));
  const WON = wave(260, 189_400, 11_000);
  const WON_LV: ChartLevel[] = [
    { kind: "stop", price: 168_000 },
    { kind: "invalidate", price: 160_000 },
    { kind: "target1", price: 212_000 },
    { kind: "buyZone", price: 182_000, hi: 186_500 },
    { kind: "resistance", price: 201_500 },
  ];

  test("a 30-day won card 256 wide (DD 1737's 320 × 1.3 picture): the 200-day average, under every candle, is not drawn; the 20-day line comes in at the box's bottom edge between two days", () => {
    const c = levelChart({ bars: WON, levels: WON_LV, summary: "x", digits: 0, currency: "KRW" }, APP_THEME, { ...PHONE_CARD, width: 256, days: 30 });
    expect(c.bars.length).toBe(30);
    // the 200-day average reaches back before the 30 days shown: lower than every low drawn
    const lows = Math.min(...WON.slice(-30).map((b) => b.l));
    expect(sma(WON.map((b) => b.c), 200).slice(-30).every((v) => v != null && v < lows)).toBe(true);
    expect(pieces(c.svg, "ma200")).toBeNull();
    expect(c.lines).toEqual(["ma20", "ma50", "vwap"]);
    for (const k of ["ma20", "ma50", "vwap"]) {
      const ps = pieces(c.svg, k)!;
      expect(ps.length).toBe(1);
      for (const [, y] of ps.flat()) {
        expect(y).toBeGreaterThanOrEqual(c.plot.y0);
        expect(y).toBeLessThanOrEqual(c.plot.y1);
      }
    }
    const [first, ...rest] = pieces(c.svg, "ma20")![0]!;
    const xs = centres(c);
    expect(first![1]).toBe(Math.round(c.plot.y1 * 10) / 10);
    const k = xs.findIndex((x) => x > first![0]);
    expect(k).toBeGreaterThan(0);
    expect(first![0]).toBeGreaterThan(xs[k - 1]!);
    // after it, a point at each day's centre to the last day
    expect(rest.map(([x]) => x)).toEqual(xs.slice(k));
    // the 50-day line and the VWAP were inside all along: a point at every day's centre
    expect(pieces(c.svg, "ma50")![0]!.map(([x]) => x)).toEqual(xs);
  });

  test("a line out for one day: two pieces, the first ending on the top edge and the second starting on it, never a chord across the gap; flat lines inside are one piece through every day", () => {
    // closes of 100 throughout, but days 30 and 31 are 40 and 160: the 200-day average is 100 except on day 230 (the 40
    // has left its window, the 160 not yet), 100.3, over the plot's top (100.1 + 5 %)
    const bars = closes(Array.from({ length: 260 }, (_, k) => (k === 30 ? 40 : k === 31 ? 160 : 100)));
    const c = levelChart({ bars, levels: [], summary: "x" }, APP_THEME, PHONE_CARD);
    const avg = sma(bars.map((b) => b.c), 200).slice(-60);
    expect(avg.filter((v) => v! > 100.11).length).toBe(1);
    const ps = pieces(c.svg, "ma200")!;
    expect(ps.length).toBe(2);
    const top = Math.round(c.plot.y0 * 10) / 10;
    expect(ps[0]!.at(-1)![1]).toBe(top);
    expect(ps[1]![0]![1]).toBe(top);
    const xs = centres(c);
    expect(ps[0]!.slice(0, -1).map(([x]) => x)).toEqual(xs.slice(0, 30));
    expect(ps[1]!.slice(1).map(([x]) => x)).toEqual(xs.slice(31));
    for (const k of ["ma20", "ma50", "vwap"]) {
      const flat = pieces(c.svg, k)!;
      expect(flat.length).toBe(1);
      expect(flat[0]!.map(([x]) => x)).toEqual(xs);
      expect(new Set(flat[0]!.map(([, y]) => y)).size).toBe(1);
    }
  });

  for (const [where, ends, between, flat] of [
    ["above", 50, 100, 85],
    ["below", 100, 50, 65],
  ] as const)
    test(`a flat line ${where} the range is not drawn either: the 200-day average stays at ${flat} over candles at ${ends}`, () => {
      // days 0–59 and 200–259 close at `ends`, the days between at `between`: each day the average takes in one `ends`
      // and lets one go, so it does not move
      const bars = closes(Array.from({ length: 260 }, (_, k) => (k < 60 || k >= 200 ? ends : between)));
      const c = levelChart({ bars, levels: [], summary: "x" }, APP_THEME, PHONE_CARD);
      expect(new Set(sma(bars.map((b) => b.c), 200).slice(-60))).toEqual(new Set([flat]));
      expect(pieces(c.svg, "ma200")).toBeNull();
      for (const k of ["ma20", "ma50", "vwap"])
        for (const [, y] of (pieces(c.svg, k) ?? []).flat()) {
          expect(y).toBeGreaterThanOrEqual(c.plot.y0);
          expect(y).toBeLessThanOrEqual(c.plot.y1);
        }
    });

  for (const [where, old, mid] of [
    ["under the candles, falling", 150, 10],
    ["over the candles, rising", 50, 190],
  ] as const)
    test(`a line outside the box moving away from it is not drawn: the 200-day average ${where} as the old ${old}s leave its window`, () => {
      // days 0–59 close at `old`, 60–199 at `mid`, the 60 days shown at 100
      const bars = closes(Array.from({ length: 260 }, (_, k) => (k < 60 ? old : k < 200 ? mid : 100)));
      const c = levelChart({ bars, levels: [], summary: "x" }, APP_THEME, PHONE_CARD);
      const avg = sma(bars.map((b) => b.c), 200).slice(-60) as number[];
      const away = old > 100 ? avg.every((v, i) => v < 99.9 && (i === 0 || v < avg[i - 1]!)) : avg.every((v, i) => v > 100.1 && (i === 0 || v > avg[i - 1]!));
      expect(away).toBe(true);
      expect(pieces(c.svg, "ma200")).toBeNull();
    });

  test("inside the box nothing changes: the phone card's four lines are one piece each through all 60 days' centres", () => {
    const c = levelChart({ bars: B, levels: LV, summary: "x" }, APP_THEME, PHONE_CARD);
    expect(c.lines).toEqual(["ma20", "ma50", "ma200", "vwap"]);
    for (const k of ["ma20", "ma50", "ma200", "vwap"]) {
      const ps = pieces(c.svg, k)!;
      expect(ps.length).toBe(1);
      expect(ps[0]!.map(([x]) => x)).toEqual(centres(c));
    }
  });

  test("12 px across or more is drawn and named, less is neither (DD 1746): the 200-day average on the last four days, at widths whose three slots fall either side of 12", () => {
    // 203 bars: the 200-day average has a value on the last four of the 60 days shown, so it spans three slots
    const bars = B.slice(-203);
    const spans: number[] = [];
    for (let width = 360; width <= 384; width++) {
      const c = levelChart({ bars, levels: LV, summary: "x" }, APP_THEME, { ...PHONE_CARD, width });
      const xs = c.bars.map((b) => b.x);
      const span = xs[59]! - xs[56]!;
      spans.push(span);
      const ps = pieces(c.svg, "ma200");
      expect(c.lines.includes("ma200")).toBe(span >= 12);
      expect(ps !== null).toBe(span >= 12);
      if (ps) expect(ps.length).toBe(1);
    }
    // the sweep crosses the line closely on both sides
    expect(spans.some((s) => s >= 11.5 && s < 12)).toBe(true);
    expect(spans.some((s) => s >= 12 && s < 12.5)).toBe(true);
  });

  test("the pieces are added up: two dips of about 8 px each draw the line and name it, in the deck's legend too", () => {
    // closes of 100, one old day at 160 keeps the 200-day average at 100.3, over the plot (100.1 + 5 %); two pairs of
    // old days (160 then 40) pull it to 100 for one day each, days 220 and 240
    const cs = Array.from({ length: 260 }, (_, k) => (k === 100 || k === 20 || k === 40 ? 160 : k === 21 || k === 41 ? 40 : 100));
    const bars = closes(cs);
    const avg = sma(cs, 200).slice(-60) as number[];
    expect(avg.filter((v) => v < 100.11).length).toBe(2);
    const cap = { unit: "단위 달러", asOf: "11월 26일 종가", source: "토스증권 · 합성" };
    const d = levelChart({ bars, levels: [], summary: "x", ...cap }, DECK_THEME, { ...DECK_CHART, width: 760 }, { note: "합성" });
    const ps = pieces(d.svg, "ma200")!;
    expect(ps.length).toBe(2);
    const widths = ps.map((p) => p.at(-1)![0] - p[0]![0]);
    for (const w of widths) expect(w).toBeLessThan(12);
    expect(widths[0]! + widths[1]!).toBeGreaterThanOrEqual(12);
    expect(d.lines).toContain("ma200");
    expect(d.svg.match(/<g data-role="legend".*?<\/g>/)![0]).toContain(">200일</text>");
  });
});
