/**
 * snap-lc (agent-runtime 1947; DD 1935 §2-5, DD 1022 AR 1 · 3, DD 1119; screens-chat 1055): the level chart card — a row
 * per chart level (its kind and price as the chart has them, the rules' price text, where it sits from the close in
 * code's words), the card from the symbol screen's chart, and the invest_level_chart tool that sends it only for a
 * watched symbol with a chart the app can draw. Upstreams are test/fake-toss.ts (synthetic bars); nothing real is
 * called, no model is called.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { ToolContext, ToolDef, ToolResult } from "@pickle/agent";
import type { Card, InvestChartLevel, InvestLevelChartCard, InvestSource } from "@pickle/protocol";
import { atr, type Bar } from "@pickle/quant";
import { etToEpoch } from "../src/invest/calendar.ts";
import { settleInvestCards } from "../src/invest/proposals.ts";
import { CHART_MIN_BARS, CHART_NOTE, chartAria, chartFoot, drawable, levelBasis, levelChartCard, levelRows, ROW_WORD } from "../src/invest/symbol.ts";
import { investTools, LEVEL_CHART_NONE_NOTE, LEVEL_CHART_NOTE } from "../src/invest/tools.ts";
import { FAKE_TOSS_BASE, makeInvestUpstream, syntheticBars } from "./fake-toss.ts";
import { makeHarness, type Harness } from "./helpers.ts";

const DAY = "2026-11-30"; // a Monday
const ET = (h: number, m: number) => etToEpoch(DAY, h, m);

/** `n` finished daily bars before DAY, a slow wave around `base` (deterministic) */
const wave = (n: number, base: number, amp: number): Bar[] =>
  syntheticBars(DAY, n, base, amp).map((b, i) => {
    const c = Math.round((base + amp * Math.sin(i / 9) + amp * 0.3 * Math.sin(i / 2.7)) * 100) / 100;
    return { t: b.t, o: c - amp * 0.05, h: c + amp * 0.12, l: c - amp * 0.15, c, v: 1_000_000 + i };
  });

describe("levelBasis: where a level sits from the last close, in code's words (agent-runtime 1947 §2)", () => {
  test("one price by the side it is on, with its distance in 14-day ATRs; the same as the close; no ATR", () => {
    expect(levelBasis({ kind: "stop", price: 25.8 }, 32.57, 2.2)).toBe("종가보다 20.8% 아래 · ATR 3.1배");
    expect(levelBasis({ kind: "target1", price: 36.5 }, 32.57, 2.2)).toBe("종가보다 12.1% 위 · ATR 1.8배");
    // the side is the price's, not the kind's: an alert above, a stop above the close
    expect(levelBasis({ kind: "alert", price: 40 }, 32.57, 2.2)).toBe("종가보다 22.8% 위 · ATR 3.4배");
    expect(levelBasis({ kind: "stop", price: 33 }, 32.57, 2.2)).toBe("종가보다 1.3% 위 · ATR 0.2배");
    // DD 1737: 종가와 같은 가격, a fragment like the others, also under 0.05% (rounds to 0.0%)
    expect(levelBasis({ kind: "alert", price: 32.58 }, 32.57, 2.2)).toBe("종가와 같은 가격");
    expect(levelBasis({ kind: "resistance", price: 32.57 }, 32.57, 2.2)).toBe("종가와 같은 가격");
    expect([levelBasis({ kind: "alert", price: 100.049 }, 100, null), levelBasis({ kind: "alert", price: 100.051 }, 100, null), levelBasis({ kind: "stop", price: 99.951 }, 100, null)]).toEqual(["종가와 같은 가격", "종가보다 0.1% 위", "종가와 같은 가격"]);
    for (const a of [null, 0, Number.NaN]) expect(levelBasis({ kind: "stop", price: 25.8 }, 32.57, a)).toBe("종가보다 20.8% 아래");
    // won: whole numbers
    expect(levelBasis({ kind: "stop", price: 168_000 }, 189_400, 5_000)).toBe("종가보다 11.3% 아래 · ATR 4.3배");
    // DD 2022: a multiple that rounds to 0.0 says nothing beside the %; one that rounds to 0.1 stays
    expect([levelBasis({ kind: "alert", price: 100.1 }, 100, 3), levelBasis({ kind: "stop", price: 99.9 }, 100, 3), levelBasis({ kind: "alert", price: 100.18 }, 100, 3)]).toEqual(["종가보다 0.1% 위", "종가보다 0.1% 아래", "종가보다 0.2% 위 · ATR 0.1배"]);
  });

  test("a buy zone in the same words from its end nearer the close (DD 1737): below the close from its top, above from its bottom, the close inside it (ends in)", () => {
    const z = { kind: "buyZone" as const, price: 30, hi: 31.5 };
    // (31.5 − 32.57) / 32.57 = −3.3%, 1.07 / 2.2 = 0.5 ATR
    expect(levelBasis(z, 32.57, 2.2)).toBe("종가보다 3.3% 아래 · ATR 0.5배");
    expect(levelBasis(z, 31, 2.2)).toBe("종가가 구간 안");
    expect([levelBasis(z, 31.5, 2.2), levelBasis(z, 30, 2.2)]).toEqual(["종가가 구간 안", "종가가 구간 안"]);
    // (30 − 29.4) / 29.4 = 2.0%, 0.6 / 2.2 = 0.3 ATR
    expect(levelBasis(z, 29.4, 2.2)).toBe("종가보다 2.0% 위 · ATR 0.3배");
    expect([levelBasis(z, 32.57, null), levelBasis(z, 29.4, 0)]).toEqual(["종가보다 3.3% 아래", "종가보다 2.0% 위"]);
    // the near end under 0.05% from the close
    expect([levelBasis(z, 31.51, 2.2), levelBasis(z, 29.99, 2.2)]).toEqual(["종가와 같은 가격", "종가와 같은 가격"]);
    // DD 2022: the near end within 0.05 ATR — (31.6 − 31.5) / 2.2 = 0.045, (30 − 29.9) / 2.2 = 0.045
    expect([levelBasis(z, 31.6, 2.2), levelBasis(z, 29.9, 2.2)]).toEqual(["종가보다 0.3% 아래", "종가보다 0.3% 위"]);
  });
});

describe("levelRows: one row per chart level, in its order (screens-chat 1055)", () => {
  const LEVELS: InvestChartLevel[] = [
    { kind: "stop", price: 25.8, label: "손절 $25.80 이하" },
    { kind: "invalidate", price: 24, label: "전략 무효화 $24.00 이하" },
    { kind: "target1", price: 36.5, label: "1차 익절 $36.50 이상" },
    { kind: "target2", price: 40, label: "2차 익절 $40.00 이상" },
    { kind: "target3", price: 44, label: "3차 익절 $44.00 이상" },
    { kind: "alert", price: 34, label: "가격 알림 $34.00 이상" },
    { kind: "buyZone", price: 30, hi: 31.5, label: "매수 검토 $30.00–31.50" },
    { kind: "resistance", price: 34.2, label: "저항 $34.20" },
  ];

  test("US: kind, price and hi as the chart's level; the rule's word (매수 검토 구간); the rules' price text; the basis from the last close and the 14-day ATR", () => {
    const bars = wave(260, 31, 3);
    const rows = levelRows("US", bars, LEVELS);
    expect(rows.map((r) => [r.kind, r.price, r.hi ?? null])).toEqual(LEVELS.map((l) => [l.kind, l.price, l.hi ?? null]));
    expect(rows.map((r) => r.label)).toEqual(["손절", "전략 무효화", "1차 익절", "2차 익절", "3차 익절", "가격 알림", "매수 검토 구간", "저항"]);
    expect(rows.map((r) => r.value)).toEqual(["$25.80", "$24.00", "$36.50", "$40.00", "$44.00", "$34.00", "$30.00–31.50", "$34.20"]);
    const a = atr(bars, 14).at(-1)!;
    expect(rows.map((r) => r.basis)).toEqual(LEVELS.map((l) => levelBasis(l, bars.at(-1)!.c, a)));
    expect(rows[0]!.basis).toMatch(/^종가보다 [\d.]+% 아래 · ATR [\d.]+배$/);
    expect("hi" in rows[0]!).toBe(false);
    expect(ROW_WORD.support).toBe("지지");
  });

  test("KR: won, whole; a band as the rules write it", () => {
    const bars = wave(260, 189_400, 11_000);
    const rows = levelRows("KR", bars, [
      { kind: "stop", price: 168_000, label: "손절 168,000원 이하" },
      { kind: "buyZone", price: 182_000, hi: 186_500, label: "매수 검토 182,000–186,500원" },
    ]);
    expect(rows.map((r) => r.value)).toEqual(["168,000원", "182,000–186,500원"]);
    expect(rows[1]).toMatchObject({ kind: "buyZone", price: 182_000, hi: 186_500, label: "매수 검토 구간" });
  });

  test("fewer than 15 bars: no 14-day ATR, so no ATR part", () => {
    const rows = levelRows("US", wave(10, 31, 3), [{ kind: "stop", price: 25.8, label: "손절 $25.80 이하" }]);
    expect(rows[0]!.basis).toMatch(/^종가보다 [\d.]+% 아래$/);
  });
});

describe("levelChartCard: the symbol screen's chart as a card (DD 1022 AR 1 · 3, DD 1119)", () => {
  const SRC: InvestSource = { name: "Yahoo(지연 시세)", grade: "B+", asOf: "2026-11-27" };
  const chartOf = (bars: Bar[], levels: InvestChartLevel[]) => ({ bars, levels, asOf: bars.at(-1)!.t, source: { ...SRC, asOf: bars.at(-1)!.t }, aria: chartAria("US", bars, levels), foot: chartFoot(bars.at(-1)!.t, SRC) });

  test("market, title, span (the days PHONE_CARD draws at most), the chart in levelChart's shape with its source, the rows, the screen's aria and foot, A17", () => {
    const bars = wave(260, 31, 3);
    const levels: InvestChartLevel[] = [{ kind: "stop", price: 25.8, label: "손절 $25.80 이하" }, { kind: "buyZone", price: 30, hi: 31.5, label: "매수 검토 $30.00–31.50" }];
    const ch = chartOf(bars, levels);
    const card = levelChartCard("SOXL", "US", ch);
    expect(card).toEqual({
      type: "invest_level_chart",
      symbol: "SOXL",
      market: "US",
      title: "SOXL 레벨 차트",
      span: "일봉 60일",
      chart: { bars, levels, asOf: ch.asOf, source: ch.source },
      levels: levelRows("US", bars, levels),
      aria: ch.aria,
      foot: ch.foot,
      disclaimer: true,
    } satisfies InvestLevelChartCard);
    expect(card.foot).toBe(`기준 ${Number(ch.asOf.slice(5, 7))}월 ${Number(ch.asOf.slice(8))}일 종가 · Yahoo(지연 시세) · B+`);
    expect(levelChartCard("SOXL", "US", chartOf(wave(45, 31, 3), levels)).span).toBe("일봉 45일");
  });

  test("drawable: CHART_MIN_BARS finished bars or more, every price and volume a number", () => {
    expect(CHART_MIN_BARS).toBe(30);
    expect([drawable(wave(29, 31, 3)), drawable(wave(30, 31, 3))]).toEqual([false, true]);
    const bad = wave(60, 31, 3);
    bad[10] = { ...bad[10]!, c: Number.NaN };
    expect(drawable(bad)).toBe(false);
    const noVol = wave(60, 31, 3);
    noVol[59] = { ...noVol[59]!, v: Number.POSITIVE_INFINITY };
    expect(drawable(noVol)).toBe(false);
  });
});

// ---- the tool

type Up = ReturnType<typeof makeInvestUpstream>;
interface World {
  h: Harness;
  up: Up;
  uid: string;
  token: string;
  thread: string;
}
const worlds: World[] = [];
async function world(o: { sources?: boolean } = {}): Promise<World> {
  const up = makeInvestUpstream();
  const h = await makeHarness({ now: ET(9, 0), config: { invest: { sources: o.sources ?? true, tossBase: FAKE_TOSS_BASE, outboundIp: "203.0.113.7" } }, deps: () => ({ investFetch: up.fetch }) });
  const me = await h.signup("alice");
  const w = { h, up, uid: me.session.user.id, token: me.token, thread: me.session.mainThreadId };
  worlds.push(w);
  return w;
}
afterEach(async () => {
  while (worlds.length) await worlds.pop()!.h.close();
});
const api = async (w: World, method: string, path: string, body?: unknown) => {
  const res = await w.h.req(method, path, { token: w.token, body });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
async function watch(w: World, symbol: string) {
  expect([200, 201]).toContain((await api(w, "POST", "/api/invest/watchlist", { symbol })).status);
}
async function addRule(w: World, draft: Record<string, unknown>) {
  expect((await api(w, "POST", "/api/invest/rules", { draft })).status).toBe(201);
}
const ctxOf = (w: World, o: Partial<ToolContext> = {}): ToolContext =>
  ({ userId: w.uid, threadId: w.thread, agentName: "모시", displayName: "앨리스", now: () => new Date(w.h.clock.t), status: () => {}, ...o }) as unknown as ToolContext;
async function run(w: World, args: Record<string, unknown>, o: Partial<ToolContext> = {}): Promise<ToolResult> {
  const t = (investTools(w.h.app.core, w.uid) as ToolDef[]).find((x) => x.name === "invest_level_chart");
  if (!t) throw new Error("no invest_level_chart");
  return t.run(args, ctxOf(w, o));
}

describe("invest_level_chart: the card for a watched symbol with a chart the app can draw (agent-runtime 1947 §3)", () => {
  test("SOXL with four rules: the symbol screen's chart, a row per level, the model's data (levels as figures, no foot, the note)", async () => {
    const w = await world();
    await watch(w, "SOXL");
    await addRule(w, { symbol: "SOXL", kind: "stop", price: 25.8, action: "notify" });
    await addRule(w, { symbol: "SOXL", kind: "buy_zone", lo: 30, hi: 31.5, action: "notify" });
    await addRule(w, { symbol: "SOXL", kind: "target", level: 1, price: 36.5, action: "notify" });
    await addRule(w, { symbol: "SOXL", kind: "alert", price: 34, direction: "above", action: "notify" });
    const bars = wave(260, 31, 3);
    w.up.state.yahooDaily.set("SOXL", bars);
    const out = await run(w, { symbol: "soxl" });
    expect(out.ok).toBe(true);
    const card = out.card as InvestLevelChartCard;
    const d = (await w.h.app.core.invest.symbolDetail(w.uid, "SOXL"))!;
    expect(card).toEqual(levelChartCard("SOXL", "US", d.chart!));
    expect(card.chart.levels.map((l) => l.kind)).toEqual(["stop", "target1", "alert", "buyZone"]);
    expect(card.levels.map((r) => [r.kind, r.price, r.hi ?? null])).toEqual(card.chart.levels.map((l) => [l.kind, l.price, l.hi ?? null]));
    expect(card.chart.source).toEqual({ name: "Yahoo(지연 시세)", grade: "B+", asOf: card.chart.asOf });
    expect(card.foot.endsWith(" · Yahoo(지연 시세) · B+")).toBe(true);
    expect([card.title, card.span, card.market, card.disclaimer]).toEqual(["SOXL 레벨 차트", "일봉 60일", "US", true]);
    expect(out.summary).toBe("SOXL 레벨 차트");
    expect(out.data).toEqual({
      symbol: "SOXL",
      asOf: card.chart.asOf,
      source: "Yahoo(지연 시세)",
      grade: "B+",
      levels: [
        { kind: "stop", price: { v: 25.8, text: "$25.80" } },
        { kind: "target1", price: { v: 36.5, text: "$36.50" } },
        { kind: "alert", price: { v: 34, text: "$34.00" } },
        { kind: "buyZone", price: { v: 30, text: "$30.00" }, hi: { v: 31.5, text: "$31.50" } },
      ],
      note: LEVEL_CHART_NOTE,
    });
    expect(JSON.stringify(out.data)).not.toContain("기준 ");
    // a message's last invest card keeps the A17 line (settleInvestCards): two charts, one line
    const settled = settleInvestCards(w.h.app.core, w.uid, [card, card] as Card[]) as InvestLevelChartCard[];
    expect(settled.map((c) => c.disclaimer ?? null)).toEqual([null, true]);
  });

  test("no rules: the chart and no rows", async () => {
    const w = await world();
    await watch(w, "SOXL");
    w.up.state.yahooDaily.set("SOXL", wave(260, 31, 3));
    const out = await run(w, { symbol: "SOXL" });
    expect(out.ok).toBe(true);
    expect([(out.card as InvestLevelChartCard).chart.levels, (out.card as InvestLevelChartCard).levels]).toEqual([[], []]);
  });

  test("no card: not watched, sources off, bars not received, too few bars, a bar that is not a number; the symbol screen's sentence", async () => {
    const w = await world();
    await watch(w, "SOXL");
    const none = (out: ToolResult, sentence: string) => {
      expect(out.ok).toBe(false);
      expect(out.card).toBeUndefined();
      expect(out.data).toEqual({ error: "no_chart", sentence, note: LEVEL_CHART_NONE_NOTE });
      expect(out.summary).toBe(sentence);
    };
    const qqq = await run(w, { symbol: "QQQ" });
    expect([qqq.ok, qqq.card, qqq.summary, (qqq.data as { error: string }).error]).toEqual([false, undefined, "QQQ는 감시 종목이 아니에요", "unwatched"]);
    none(await run(w, { symbol: "SOXL" }), CHART_NOTE.missed);
    // a miss is cached for a while: the short bars in a world of their own
    const short = await world();
    await watch(short, "SOXL");
    short.up.state.yahooDaily.set("SOXL", wave(CHART_MIN_BARS - 1, 31, 3));
    none(await run(short, { symbol: "SOXL" }), CHART_NOTE.short);
    const off = await world({ sources: false });
    await watch(off, "SOXL");
    off.up.state.yahooDaily.set("SOXL", wave(260, 31, 3));
    none(await run(off, { symbol: "SOXL" }), CHART_NOTE.off);
    // a chart the app could not draw (a bar that is not a number: no source sends one today) is not sent either
    const odd = await world();
    await watch(odd, "SOXL");
    odd.up.state.yahooDaily.set("SOXL", wave(260, 31, 3));
    const hub = odd.h.app.core.invest;
    const read = hub.symbolDetail.bind(hub);
    hub.symbolDetail = async (u: string, s: string) => {
      const d = await read(u, s);
      if (d?.chart) d.chart.bars[100] = { ...d.chart.bars[100]!, h: Number.NaN };
      return d;
    };
    none(await run(odd, { symbol: "SOXL" }), CHART_NOTE.missed);
  });

  test("a symbol it cannot read, and a call (no card in voice)", async () => {
    const w = await world();
    await watch(w, "SOXL");
    w.up.state.yahooDaily.set("SOXL", wave(260, 31, 3));
    const bad = await run(w, { symbol: "!!" });
    expect([bad.ok, (bad.data as { error: string }).error]).toEqual([false, "unknown_symbol"]);
    const voice = await run(w, { symbol: "SOXL" }, { mode: "voice" } as Partial<ToolContext>);
    expect([voice.ok, voice.card, (voice.data as { error: string }).error]).toEqual([false, undefined, "voice"]);
  });
});
