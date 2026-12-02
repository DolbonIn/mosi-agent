/**
 * deck-4a-1 (agent-runtime 1800, DD 1814, MF 1900): the data the new slides draw — series and market rows read from the
 * day's reading's own cached bodies (no request), each ending at its figure's day and number; bars, icons and risk by
 * the code; the edition's words. The checks and the menu are 4a-2's, the drawing 4a-3's.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { num } from "@pickle/quant";
import { deckSnapshot } from "../src/deck/data.ts";
import { DECK_ICONS, DIVIDER_ICONS, DIVIDER_ISSUE, DIVIDER_LEVEL_LINE, figureIcon, heroIcon, levelDividerTitle } from "../src/deck/icons.ts";
import { barOf, editionLabel, MARKET_SHORT, MARKET_SPARK, pathWords, RISK_FIGURES, riskIds, seriesFor, SERIES_FEEDS, SERIES_LENGTH, THRESHOLD_RULES } from "../src/deck/series.ts";
import { THRESHOLDS } from "../src/deck/data.ts";
import type { DeckFigure } from "../src/deck/types.ts";
import { cachePut } from "../src/invest/db.ts";
import { fredUrl } from "../src/invest/macro.ts";
import { MARKET } from "../src/invest/report.ts";
import { latestJudgment, type Judged } from "../src/invest/stages.ts";
import { closeWorlds, csv, EIGHT, judge, KST, months, weekdays, world } from "./deck-world.ts";
import { deckFixture } from "./deck-fixtures.ts";
import { deck4aFixture } from "./deck4a-fixtures.ts";

afterEach(closeWorlds);

async function daily() {
  const w = await world();
  const a = await w.person("alice");
  await judge(w);
  const before = w.up.calls.length;
  const got = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
  if (!got.ok) throw new Error("no snapshot");
  return { w, a, data: got.snap.data, calls: w.up.calls.length - before };
}

const fig = (value: number | null, x: Partial<DeckFigure> = {}): DeckFigure => ({ value, format: "index", digits: 2, asOf: "2026-11-30", source: "fred", ...x });

describe("deck-4a-1: series (line-threshold)", () => {
  test("each drawable reading from the reading's own read, ending at its figure's day and number, with its rule lines", async () => {
    const { data, calls } = await daily();
    // nothing fetched: the cached bodies the 08:00 reading read
    expect(calls).toBe(0);
    expect(Object.keys(data.series ?? {}).sort()).toEqual(Object.keys(SERIES_FEEDS).sort());
    for (const [id, s] of Object.entries(data.series!)) {
      const f = data.figures[id]!;
      expect([id, s.points.at(-1)]).toEqual([id, [f.asOf, f.value as number]]);
      expect(s.asOf).toBe(f.asOf);
      expect(s.points.length).toBeLessThanOrEqual(SERIES_LENGTH[s.cadence]);
      expect(s.cadence).toBe(SERIES_FEEDS[id]!.cadence);
      expect(s.source).toBe("fred");
      expect(data.sources.fred).toBeDefined();
      // oldest first, one a day/week/month
      expect(s.points.map((p) => p[0])).toEqual([...s.points.map((p) => p[0])].sort());
      for (const l of s.lines) expect([id, l.label]).toEqual([id, expect.stringMatching(/\([AD][1-8]\)$/)]);
    }
    // DD 1814 C1: 130 trading days (A1's six months), the weeks and months as many as the read holds up to 52 and 36
    expect(data.series!.vix!.points.length).toBe(130);
    expect(data.series!.claims4w!.points.length).toBe(52);
    expect(data.series!.sahm!.cadence).toBe("monthly");
    // core CPI as A4 reads it: the month-on-month change of the index
    expect(data.series!.core_cpi_mom!.points.at(-1)).toEqual(["2026-11-01", 0.3]);
    // the lines: each threshold of the reading, its value and rule (DD 1734 3.5%p(A1)); 하이일드's six-month low + 1.0%p too
    expect(data.series!.vix!.lines).toEqual([
      { value: 25, label: "25(A2)", ref: "vix_th" },
      { value: 30, label: "30(D2)", ref: "vix_severe_th" },
    ]);
    expect(data.series!.hy!.lines).toEqual([
      { value: 3.5, label: "3.5%p(A1)", ref: "hy_th" },
      { value: 4, label: "4.0%p(D1)", ref: "hy_severe_th" },
      { value: 4, label: "6개월 최저+1.0%p(A1)" },
    ]);
    // the right column's a → b (MF 1900 B3): the first drawn point to the figure; a full series says its window, a
    // shorter one its first day, with the year when it is not the reading's (DD 2013 2)
    expect(data.series!.hy!.path).toBe("6개월 3.00%p → 3.60%p");
    expect(data.series!.vix!.path).toBe("6개월 20.00 → 20.00");
    expect(data.series!.claims4w!.path).toBe("1년 22만 건 → 22만 건");
    // a month's point is its month (DD 2106)
    expect([data.series!.sahm!.points.length, data.series!.sahm!.path]).toEqual([35, "2024년 1월부터 0.10 → 0.10"]);
    expect([data.series!.core_cpi_mom!.points.length, data.series!.core_cpi_mom!.path]).toEqual([34, "2024년 2월부터 0.3% → 0.3%"]);
  });

  test("a month series read longer than three years draws its last 36 months and says 3년 (DD 2013 D13)", async () => {
    const w = await world();
    const a = await w.person("alice");
    w.up.state.fred.set("SAHMREALTIME", csv("SAHMREALTIME", months("2021-01").map((t, i): [string, number] => [t, Number((0.05 + i * 0.001).toFixed(3))])));
    await judge(w);
    const got = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!got.ok) throw new Error("no snapshot");
    const s = got.snap.data.series!.sahm!;
    expect(s.points.length).toBe(36);
    expect(s.points[0]![0]).toBe("2023-12-01");
    expect(s.points.at(-1)).toEqual([got.snap.data.figures.sahm!.asOf, got.snap.data.figures.sahm!.value as number]);
    expect(s.path).toMatch(/^3년 /);
  });

  test("pathWords: a full series its window, else its first day; another year than the reading's names its year", () => {
    const pts = (n: number, first: string): [string, number][] => [[first, 1], ...Array.from({ length: n - 1 }, (_, i): [string, number] => [`2026-12-${String(i + 1).padStart(2, "0")}`, 1])];
    expect(pathWords("daily", pts(130, "2026-06-01"), "a", "b", EIGHT)).toBe("6개월 a → b");
    expect(pathWords("weekly", pts(52, "2025-12-05"), "a", "b", EIGHT)).toBe("1년 a → b");
    expect(pathWords("monthly", pts(36, "2023-12-01"), "a", "b", EIGHT)).toBe("3년 a → b");
    expect(pathWords("daily", pts(129, "2026-08-01"), "a", "b", EIGHT)).toBe("8월 1일부터 a → b");
    expect(pathWords("weekly", pts(51, "2025-12-12"), "a", "b", EIGHT)).toBe("2025년 12월 12일부터 a → b");
    // months by their month (DD 2106): the reading's year without it, another with it
    expect(pathWords("monthly", pts(35, "2024-01-01"), "a", "b", KST(2027, 1, 2, 8, 0))).toBe("2024년 1월부터 a → b");
    expect(pathWords("monthly", pts(10, "2026-03-01"), "a", "b", EIGHT)).toBe("3월부터 a → b");
    expect(pathWords("monthly", pts(10, "2026-03-01"), "a", "b", KST(2027, 1, 1, 0, 30))).toBe("2026년 3월부터 a → b");
  });

  test("a body read again later: cut at the figure's day; a number that is not the figure's is not drawn", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const at = latestJudgment(w.h.app.core, a.id)!.at;
    const days = weekdays("2025-10-01");
    // a later day on the end: the series still stops at the figure's day
    cachePut(w.h.db, fredUrl("VIXCLS", at), csv("VIXCLS", [...days.map((t): [string, number] => [t, 20]), ["2026-12-01", 99]]), EIGHT, EIGHT + 3_600_000);
    // the figure's day with another number: no series, and no market row beside the card
    cachePut(w.h.db, fredUrl("DGS10", at), csv("DGS10", days.map((t, i): [string, number] => [t, i === days.length - 1 ? 4.7 : 4.5])), EIGHT, EIGHT + 3_600_000);
    const got = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!got.ok) throw new Error("no snapshot");
    const d = got.snap.data;
    expect(d.series!.vix!.points.at(-1)).toEqual(["2026-11-30", 20]);
    expect(d.market!.rows.find((r) => r.id === "vix")!.value).toBe("20.00");
    expect(d.series!.ust10y).toBeUndefined();
    expect(d.market!.rows.find((r) => r.id === "dgs10")).toEqual({ id: "dgs10", name: "미 10년물", value: null, change: null, spark: [], asOf: null, source: null });
  });

  test("at 18:10 the 08:00 bodies have expired: still drawn from them, with no request; the edition says 18:10", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    w.h.clock.t = KST(2026, 12, 1, 18, 10);
    const before = w.up.calls.length;
    const got = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!got.ok) throw new Error("no snapshot");
    expect(w.up.calls.length).toBe(before);
    expect(Object.keys(got.snap.data.series ?? {}).length).toBe(Object.keys(SERIES_FEEDS).length);
    expect(got.snap.data.market?.rows.filter((r) => r.value != null).length).toBe(8);
    expect(got.snap.data.edition).toBe("12월 1일 18:10 기준");
  });

  test("a deck made in the new year from the last year's reading reads the bodies under that reading's URL", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    w.h.clock.t = KST(2027, 1, 1, 0, 30);
    const got = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!got.ok) throw new Error("no snapshot");
    expect(Object.keys(got.snap.data.series ?? {}).length).toBe(Object.keys(SERIES_FEEDS).length);
    expect(got.snap.data.edition).toBe("1월 1일 00:30 기준");
  });

  test("a reading without its lines in the data draws no series (line-threshold needs a line)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const got = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!got.ok) throw new Error("no snapshot");
    const bare = Object.fromEntries(Object.entries(got.snap.data.figures).filter(([id]) => id !== "vix_th" && id !== "vix_severe_th"));
    const at = latestJudgment(w.h.app.core, a.id)!.at;
    const out = seriesFor(w.h.app.core, bare, at, () => "fred");
    expect(out.vix).toBeUndefined();
    expect(out.hy).toBeDefined();
  });

  test("nothing cached: no series, no market (the reading's stage still gives hero's icon, the edition is the server's)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    w.h.db.sql.query("DELETE FROM invest_cache").run();
    const got = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!got.ok) throw new Error("no snapshot");
    expect(got.snap.data.series).toBeUndefined();
    expect(got.snap.data.market).toBeUndefined();
    expect(got.snap.data.heroIcon).toBeDefined();
    expect(got.snap.data.edition).toBe("12월 1일 08:00 기준");
  });
});

describe("deck-4a-1: market rows (market-table)", () => {
  test("A15 §2's ten in the daily report's order, the deck table's short names (DD 2354), the server's words, 60 days of spark; what the reading did not read is 확인 불가", async () => {
    const { data } = await daily();
    const rows = data.market!.rows;
    expect(rows.map((r) => r.id)).toEqual(MARKET.map((d) => d.key));
    expect(rows.map((r) => r.name)).toEqual(["S&P500", "나스닥100", "반도체(SOX)", "코스피", "VIX", "미 10년물", "미 2년물", "하이일드", "엔/달러", "원/달러"]);
    // only the deck's: the report and the app keep MARKET's own
    expect(MARKET.map((d) => MARKET_SHORT[d.key] !== undefined)).toEqual(Array(10).fill(true));
    expect(MARKET.find((d) => d.key === "sox")!.name).toBe("필라델피아 반도체 지수");
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    // the stage reading reads no 나스닥100 and no 반도체 지수: nothing cached, so no number
    expect([by.ndx!.value, by.sox!.value]).toEqual([null, null]);
    expect(by.spx!.value).toBe(num(data.figures.spx!.value as number, 2));
    expect(by.vix).toMatchObject({ value: "20.00", change: "0.00%", asOf: "2026-11-30", source: "fred" });
    expect(by.dgs10).toMatchObject({ value: "4.50%", change: "0.00%p" });
    expect(by.dgs2).toMatchObject({ value: "3.96%", change: "−0.04%p" });
    expect(by.hy).toMatchObject({ value: "3.60%p", change: "+0.60%p" });
    expect(by.usdkrw).toMatchObject({ value: "1,350.00" });
    expect(by.kospi!.source).toBe("yahoo");
    for (const r of rows.filter((x) => x.value != null)) expect([r.id, r.spark.length]).toEqual([r.id, 60]);
    expect(MARKET_SPARK).toBe(60);
    expect(by.vix!.spark.at(-1)).toBe(20);
  });

  test("fewer than six rows with a number: no market", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const at = latestJudgment(w.h.app.core, a.id)!.at;
    for (const id of ["SP500", "VIXCLS", "DGS10"] as const) w.h.db.sql.query("DELETE FROM invest_cache WHERE key = $k").run({ k: fredUrl(id, at) });
    const got = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!got.ok) throw new Error("no snapshot");
    expect(got.snap.data.market).toBeUndefined();
  });
});

describe("deck-4a-1: bars, icons, risk, edition, dividers", () => {
  test("in the daily data: bars on lines at 0 or more, icons by id, risk on a met A or D figure past its line", async () => {
    const { a, w, data } = await daily();
    const f = data.figures;
    expect(f.vix!.bar).toEqual({ max: 37.5, ticks: [25, 30] });
    expect(f.hy!.bar).toEqual({ max: 5, ticks: [3.5, 4] });
    expect(f.claims4w!.bar).toEqual({ max: 312_500, ticks: [250_000] });
    // a value or a line under 0: no bar (DD 1814 B2)
    expect(f.nfci!.bar).toBeUndefined();
    expect(f.spx_dev200!.bar).toBeUndefined();
    // a line's own figure has none, nor a figure without lines
    expect(f.vix_th!.bar).toBeUndefined();
    expect(f.ust2y!.bar).toBeUndefined();
    // DD 1955 2: 하이일드 on a dial, not a shield
    expect([f.vix!.icon, f.hy!.icon, f.hy_from_low!.icon, f.ust10y!.icon, f.nfci!.icon, f.vix_th!.icon]).toEqual(["thermometer", "gauge", "gauge", "rate", "gauge", undefined]);
    // A1 met by 하이일드 3.6 ≥ 3.5, A4 by core CPI 0.3: their figures are red; 6개월 최저 대비 0.6 is under its 1.0
    const j = JSON.parse(latestJudgment(w.h.app.core, a.id)!.json) as Judged;
    const met = [...j.a, ...j.d].filter((c) => c.status === "met").map((c) => c.id);
    expect(met).toEqual(expect.arrayContaining(["A1", "A4"]));
    expect(Object.entries(f).filter(([, x]) => x.risk).map(([id]) => id).sort()).toEqual([...riskIds(f, met)].sort());
    expect([f.hy!.risk, f.core_cpi_mom!.risk, f.hy_from_low!.risk, f.vix!.risk]).toEqual([true, true, undefined, undefined]);
    expect(data.heroIcon).toBe(heroIcon(j.escape));
    expect(data.edition).toBe("12월 1일 08:00 기준");
  });

  test("barOf: a share runs to 100; a line or a value under 0, a line in another unit, no line: none", () => {
    const F = (x: Record<string, DeckFigure>) => x;
    const breadth = F({ breadth: fig(55, { format: "rate", digits: 1 }), breadth_th: { ...THRESHOLDS.breadth_th!, asOf: "d", source: "rule" } });
    expect(barOf("breadth", breadth)).toEqual({ max: 100, ticks: [THRESHOLDS.breadth_th!.value as number] });
    const capex = F({ capex_below20: fig(2, { format: "count", unit: "곳" }), capex_th: { ...THRESHOLDS.capex_th!, asOf: "d", source: "rule" } });
    expect(barOf("capex_below20", capex)).toBeUndefined();
    const neg = F({ usdkrw_1m: fig(-1.2, { format: "pct" }), usdkrw_th: { ...THRESHOLDS.usdkrw_th!, asOf: "d", source: "rule" } });
    expect(barOf("usdkrw_1m", neg)).toBeUndefined();
    neg.usdkrw_1m!.value = 6;
    expect(barOf("usdkrw_1m", neg)).toEqual({ max: 7.5, ticks: [5] });
    expect(barOf("usdkrw_1m", { usdkrw_1m: fig(null) })).toBeUndefined();
  });

  test("barOf: of three lines or more the ticks are the two nearest the value, a tie to the lower, lowest first (DD 2018)", () => {
    const th = (id: string) => ({ ...THRESHOLDS[id]!, asOf: "d", source: "rule" }) as DeckFigure;
    const F = (v: number): Record<string, DeckFigure> => ({ vix: fig(v), vix_low_th: { ...th("vix_th"), value: 20 }, vix_th: th("vix_th"), vix_severe_th: th("vix_severe_th") });
    expect(barOf("vix", F(28))).toEqual({ max: 37.5, ticks: [25, 30] });
    expect(barOf("vix", F(21))).toEqual({ max: 37.5, ticks: [20, 25] });
    // at 25: 25 itself, then 20 and 30 are as near: the lower
    expect(barOf("vix", F(25))!.ticks).toEqual([20, 25]);
    // a share as well
    const share = { breadth: fig(52, { format: "rate", digits: 1 }), b1: { ...th("breadth_th"), value: 40 }, b2: { ...th("breadth_th"), value: 50 }, b3: { ...th("breadth_th"), value: 60 } };
    expect(barOf("breadth", share)).toEqual({ max: 100, ticks: [50, 60] });
  });

  test("riskIds: on the signal side of a line, strict at the line; a figure without lines by its met condition alone; R never", () => {
    const th = (id: string) => ({ ...THRESHOLDS[id]!, asOf: "d", source: "rule" }) as DeckFigure;
    const F: Record<string, DeckFigure> = { ust10y: fig(5, { format: "rate" }), ust10y_th: th("ust10y_th"), spx: fig(5000), breadth: fig(40, { format: "rate" }), breadth_th: th("breadth_th") };
    // A5 is > 5%: 5.00 is not past it
    expect([...riskIds(F, ["A5", "A3", "R4"])]).toEqual(["spx"]);
    F.ust10y!.value = 5.01;
    expect([...riskIds(F, ["A5"])]).toEqual(["ust10y"]);
    expect([...riskIds(F, [])]).toEqual([]);
  });

  test("riskIds: a below line (D3's -5%) is past at or under it, a strict one only under it (team-lead 2022 D5)", () => {
    const th = (id: string) => ({ ...THRESHOLDS[id]!, asOf: "d", source: "rule" }) as DeckFigure;
    const F = (v: number, strict = false): Record<string, DeckFigure> => ({ spx_dev200: fig(v, { format: "pct" }), spx_dev_th: { ...th("spx_dev_th"), ...(strict ? { strict: true as const } : {}) } });
    expect([...riskIds(F(-6), ["D3"])]).toEqual(["spx_dev200"]);
    expect([...riskIds(F(-5), ["D3"])]).toEqual(["spx_dev200"]);
    expect([...riskIds(F(-4.9), ["D3"])]).toEqual([]);
    expect([...riskIds(F(-5, true), ["D3"])]).toEqual([]);
    expect([...riskIds(F(-5.01, true), ["D3"])]).toEqual(["spx_dev200"]);
  });

  test("a D condition alone reads risk: NFCI over 0 meets D5 and only its figure goes red (team-lead 2022 H1)", async () => {
    const w = await world();
    const a = await w.person("alice");
    const weeks = weekdays("2025-10-01").filter((_, i) => i % 5 === 4);
    w.up.state.fred.set("NFCI", csv("NFCI", weeks.map((t, i): [string, number] => [t, i === weeks.length - 1 ? 0.2 : -0.5])));
    await judge(w);
    const j = JSON.parse(latestJudgment(w.h.app.core, a.id)!.json) as Judged;
    expect(j.d.filter((c) => c.status === "met").map((c) => c.id)).toEqual(["D5"]);
    // no A condition reads NFCI: its red is D5's
    expect(Object.entries(RISK_FIGURES).filter(([, ids]) => ids.includes("nfci")).map(([c]) => c)).toEqual(["D5"]);
    const got = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!got.ok) throw new Error("no snapshot");
    expect(got.snap.data.figures.nfci!.value).toBe(0.2);
    expect(got.snap.data.figures.nfci!.risk).toBe(true);
  });

  test("a daily deck with a watched symbol's chart: its stop and close draw their icons (team-lead 2022 H3)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const idb = await import("../src/invest/db.ts");
    idb.addWatch(w.h.db, { user_id: a.id, symbol: "SOXL", market: "US", name: "SOXL", added_at: EIGHT });
    idb.insertRule(w.h.db, { id: "r_SOXL", user_id: a.id, symbol: "SOXL", kind: "stop", direction: "below", level: null, price: 5, lo: null, hi: null, action: "notify", once: 0, buffer_pct: null, conditions_json: null, until_day: null, state: "armed", hit_at: null, hit_seq: 0, cleared_at: null, paused_at: null, seen_slot: null, real_confirmed_at: null, rev: 1, created_by: "person", created_at: EIGHT, updated_at: EIGHT } as never);
    const got = await deckSnapshot(w.h.app.core, a.id, "daily", undefined, w.h.app.core.now());
    if (!got.ok) throw new Error("no snapshot");
    expect(Object.keys(got.snap.data.charts ?? {})).toEqual(["SOXL"]);
    expect([got.snap.data.figures.soxl_stop?.icon, got.snap.data.figures.soxl_close?.icon]).toEqual(["stop", "candles"]);
  });

  test("icons: 32 ids, figure ids and a symbol's tails, hero by the escape stage, the dividers' words", () => {
    expect(DECK_ICONS.length).toBe(32);
    expect(new Set(DECK_ICONS).size).toBe(32);
    expect([figureIcon("soxl_stop", ["soxl"]), figureIcon("soxl_close", ["soxl"]), figureIcon("soxl_rsi", ["soxl"]), figureIcon("soxl_stop")]).toEqual(["stop", "candles", null, null]);
    expect(figureIcon("vix")).toBe("thermometer");
    // DD 1814 C3: telescope at 관찰, shield-alert from 경계; shield (괜찮다) on no hero
    expect([1, 2, 3, 4].map((floor) => heroIcon({ floor: floor as 1 | 2 | 3 | 4 }))).toEqual(["telescope", "shield-alert", "shield-alert", "shield-alert"]);
    expect(DIVIDER_ICONS).toEqual({ issue: "newspaper", level: "candles" });
    expect(DIVIDER_ISSUE).toEqual({ title: "오늘의 이슈", line: "확인한 것과 아직 확인하지 못한 것을 나눠 적었어요." });
    expect(DIVIDER_LEVEL_LINE).toBe("정해 둔 가격 위에 이동평균과 매물대를 겹쳐 그렸어요. 가격은 바꾸지 않았어요.");
    expect([levelDividerTitle(["SOXL"]), levelDividerTitle(["SOXL", "TQQQ", "QQQ"]), levelDividerTitle(["SOXL", "TQQQ", "QQQ", "SPY"]), levelDividerTitle(["SOXL", "TQQQ", "QQQ", "SPY", "005930"])]).toEqual([
      "SOXL",
      "SOXL · TQQQ · QQQ",
      "SOXL · TQQQ · QQQ 외 1",
      "SOXL · TQQQ · QQQ 외 2",
    ]);
    for (const icon of Object.values(DIVIDER_ICONS)) expect(DECK_ICONS).toContain(icon);
  });

  test("editionLabel: a requested deck's KST time, a scheduled one's edition; another year names its year", () => {
    expect(editionLabel(KST(2026, 12, 1, 18, 10), KST(2026, 12, 1, 18, 10))).toBe("12월 1일 18:10 기준");
    expect(editionLabel(KST(2026, 12, 1, 8, 0), EIGHT, "morning")).toBe("12월 1일 아침판");
    expect(editionLabel(KST(2026, 12, 1, 22, 30), EIGHT, "preopen")).toBe("12월 1일 미장 전판");
    expect(editionLabel(KST(2026, 12, 31, 23, 59), KST(2027, 1, 1, 0, 1))).toBe("2026년 12월 31일 23:59 기준");
  });

  test("every threshold names its rule; the series feeds are figures the reading puts", () => {
    for (const id of Object.keys(THRESHOLDS)) expect([id, THRESHOLD_RULES[id]]).toEqual([id, expect.stringMatching(/^[ADR][1-8]$/)]);
  });
});

describe("deck-4a-1: the symbol deck and the menu", () => {
  test("a symbol deck with no reading: no series, no market, no hero icon, no risk; the edition and the stop's icon", async () => {
    const w = await world();
    const a = await w.person("alice");
    const { addWatch } = await import("../src/invest/db.ts");
    addWatch(w.h.db, { user_id: a.id, symbol: "SOXL", market: "US", name: "SOXL", added_at: EIGHT });
    const got = await deckSnapshot(w.h.app.core, a.id, "symbol", "SOXL", w.h.app.core.now());
    if (!got.ok) throw new Error("no snapshot");
    const d = got.snap.data;
    expect([d.series, d.market, d.heroIcon]).toEqual([undefined, undefined, undefined]);
    expect(Object.values(d.figures).some((f) => f.risk)).toBe(false);
    expect(d.edition).toBe("12월 1일 08:00 기준");
    expect(d.figures.soxl_close?.icon).toBe("candles");
  });

  test("a symbol deck carries the reading's series and rows too, and its stop's icon; the menu names none of it", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const { addWatch } = await import("../src/invest/db.ts");
    addWatch(w.h.db, { user_id: a.id, symbol: "SOXL", market: "US", name: "SOXL", added_at: EIGHT });
    const got = await deckSnapshot(w.h.app.core, a.id, "symbol", "SOXL", w.h.app.core.now());
    if (!got.ok) throw new Error("no snapshot");
    const d = got.snap.data;
    expect(Object.keys(d.series ?? {}).length).toBe(Object.keys(SERIES_FEEDS).length);
    expect(d.market?.rows.length).toBe(10);
    expect(d.figures.soxl_close?.icon).toBe("candles");
    // the reading's risk on the symbol deck's figures too: A1 met, 하이일드 3.6 past 3.5 (team-lead 2022 H2)
    expect([d.figures.hy?.risk, d.figures.vix?.risk]).toEqual([true, undefined]);
    const { menuOf } = await import("../src/deck/job.ts");
    const m = menuOf("symbol", got.snap);
    // deck-4a drawn (on since 4a-3): the menu names the series by id (deck-4a-2), and nothing else of it
    expect(m.series).toEqual(Object.keys(d.series!));
    const menu = JSON.stringify({ ...m, series: undefined });
    for (const k of ['"series"', '"market"', '"bar"', '"icon"', '"risk"', '"edition"', '"heroIcon"', '"path"']) expect([k, menu.includes(k)]).toEqual([k, false]);
  });
});

describe("deck-4a-1: the fixture for 4a-3", () => {
  test("fixture a with deck-4a's parts: every source key is the data's, lines name rules, ten rows, risk only where met", () => {
    const d = deck4aFixture(deckFixture("a").data);
    expect(Object.keys(d.series!).sort()).toEqual(["hy", "ust10y", "vix"]);
    for (const s of Object.values(d.series!)) {
      expect(d.sources[s.source]).toBeDefined();
      expect(s.points.length).toBe(130);
      for (const l of s.lines) expect(l.label).toMatch(/\([AD][1-8]\)$/);
    }
    expect(d.series!.vix!.points.at(-1)![1]).toBe(d.figures.vix!.value as number);
    expect(d.market!.rows.length).toBe(10);
    for (const r of d.market!.rows) expect([r.id, d.sources[r.source!] !== undefined, r.spark.length]).toEqual([r.id, true, 60]);
    expect(d.figures.hy!.risk).toBe(true);
    expect(d.figures.vix!.risk).toBeUndefined();
    expect([d.edition, d.heroIcon]).toEqual(["11월 27일 아침판", "shield-alert"]);
  });
});
