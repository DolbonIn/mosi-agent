/**
 * deck-3b s1: the deck job (SERVER-CONTRACT "Invest (deck-3b) — 심층판"). The data comes from a synthetic market (the
 * report's calm FRED series, synthetic Yahoo bars: test/fake-toss.ts) through the server's own judgment; the build is a
 * fake that draws nothing (no Chrome, no font file). Nothing real is called.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { escapeConditions, recoverySignals, type Point } from "@pickle/quant";
import type { Card, InvestDeckCard, InvestOverview } from "@pickle/protocol";
import { BROWSER_START_FAIL, CHECK_FAIL, NO_BROWSER_FAIL, type BuildOptions, type DeckBuild } from "../src/deck/build.ts";
import { CHART_BARS_KEPT, DAILY_CHARTS_MAX, NO_DATA_DAILY, noDataSymbol, symbolPrefix, THRESHOLDS } from "../src/deck/data.ts";
import { NO_FONT_FAIL, NO_FONT_ROW, type DeckFont } from "../src/deck/font.ts";
import {
  DECK_DAY_CAP,
  DECK_DAY_CAP_SENTENCE,
  DECK_INVALID,
  DECK_MAKING,
  DECK_NOT_FOUND,
  DECK_STARTED,
  DeckJobs,
  JOB_FAIL,
  PDF_DELETED_META,
  PROGRESS_EVERY_MS,
  RESTART_FAIL,
  type DeckMenu,
  type DeckRefusal,
} from "../src/deck/job.ts";
import type { DeckData, DeckSpec, Slide } from "../src/deck/types.ts";
import { validateDeck } from "../src/deck/validate.ts";
import { Db } from "../src/db/index.ts";
import { MIGRATIONS } from "../src/db/schema.ts";
import * as idb from "../src/invest/db.ts";
import { settleInvestCards } from "../src/invest/proposals.ts";
import { judgeDay } from "../src/invest/stages.ts";
import { chartLevels } from "../src/invest/symbol.ts";
import { makeInvestUpstream, syntheticBars } from "./fake-toss.ts";
import { makeHarness, type Harness } from "./helpers.ts";

const LAST = "2026-11-30";
const KST = (y: number, mo: number, d: number, hh = 9, mi = 0) => Date.UTC(y, mo - 1, d, hh - 9, mi);
const EIGHT = KST(2026, 12, 1, 8, 0);
const FONT_PATH = "/fonts/never-shown/NotoSansKR-VF.ttf";
const FONT: DeckFont = { ok: true, path: FONT_PATH, family: "Noto Sans KR", wght: [100, 900], bytes: 1 };
/** a picture's bytes (only its first eight are a PNG's: the fake draws nothing) */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PDF = new TextEncoder().encode("%PDF-1.4 synthetic deck");

const harnesses: Harness[] = [];
afterEach(async () => {
  while (harnesses.length) {
    const h = harnesses.pop()!;
    await h.app.core.invest.decks.idle();
    await h.close();
  }
});

function weekdays(from: string, to = LAST): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
function months(from: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  while (`${y}-${String(m).padStart(2, "0")}` <= LAST.slice(0, 7)) {
    out.push(`${y}-${String(m).padStart(2, "0")}-01`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}
const csv = (id: string, rows: [string, number | null][]) => `observation_date,${id}\n${rows.map(([t, v]) => `${t},${v ?? ""}`).join("\n")}\n`;

/** the report test's calm market: HY 3.0 → 3.6 on the last day (A1), core CPI +0.3% a month (A4) */
function calm(): Map<string, string> {
  const days = weekdays("2025-10-01");
  const flat = (v: number) => days.map((t): [string, number] => [t, v]);
  const fred = new Map<string, string>();
  fred.set("DGS10", csv("DGS10", flat(4.5)));
  fred.set("DGS2", csv("DGS2", days.map((t, i): [string, number] => [t, i === days.length - 1 ? 3.96 : 4])));
  fred.set("DFEDTARU", csv("DFEDTARU", flat(4.25)));
  fred.set("BAMLH0A0HYM2", csv("BAMLH0A0HYM2", days.map((t, i): [string, number] => [t, i === days.length - 1 ? 3.6 : 3])));
  fred.set("DEXJPUS", csv("DEXJPUS", flat(150)));
  fred.set("UNRATE", csv("UNRATE", months("2024-01").map((t): [string, number] => [t, 4.1])));
  fred.set("CPILFESL", csv("CPILFESL", months("2024-01").map((t, i): [string, number] => [t, Number((300 * 1.003 ** i).toFixed(3))])));
  fred.set("VIXCLS", csv("VIXCLS", flat(20)));
  fred.set("SP500", csv("SP500", days.map((t, i): [string, number] => [t, 5000 + i * 3])));
  fred.set("NASDAQ100", csv("NASDAQ100", flat(20_000)));
  fred.set("SAHMREALTIME", csv("SAHMREALTIME", months("2024-01").map((t): [string, number] => [t, 0.1])));
  fred.set("IC4WSA", csv("IC4WSA", days.filter((_, i) => i % 5 === 4).map((t): [string, number] => [t, 220_000])));
  fred.set("DEXKOUS", csv("DEXKOUS", flat(1350)));
  fred.set("NFCI", csv("NFCI", days.filter((_, i) => i % 5 === 4).map((t): [string, number] => [t, -0.5])));
  return fred;
}

type Build = (spec: DeckSpec, data: DeckData, o: BuildOptions) => Promise<DeckBuild>;

/** a build that draws nothing: each slide's progress, then the PDF and slide 1's picture */
const drawn =
  (o: { step?: () => void } = {}): Build =>
  async (spec, _data, b) => {
    const n = spec.slides.length;
    for (let i = 1; i <= n; i++) {
      o.step?.();
      b.onProgress?.(i, n);
    }
    return { ok: true, pdf: PDF, html: "<!doctype html>", pngs: [PNG, PNG], check: { accepted: true } as never };
  };

interface World {
  h: Harness;
  up: ReturnType<typeof makeInvestUpstream>;
  decks: DeckJobs;
  /** the build the next job uses */
  build: { next: Build; calls: BuildOptions[] };
  logs: { level: string; event: string; fields?: unknown }[];
  events: Map<string, { type: string; message?: { id: string; cards: Card[] } }[]>;
  person(handle: string): Promise<{ id: string; token: string; threadId: string }>;
}

async function world(o: { sources?: boolean; font?: DeckFont; chrome?: string; judge?: boolean } = {}): Promise<World> {
  const up = makeInvestUpstream();
  for (const [k, v] of calm()) up.state.fred.set(k, v);
  up.state.yahooDaily.set("^KS11", syntheticBars("2026-12-01", 260, 2500, 30));
  up.state.yahooDaily.set("^SOX", syntheticBars("2026-12-01", 260, 5000, 50));
  up.state.yahooDaily.set("SOXL", syntheticBars("2026-12-01", 300, 30, 1));
  up.state.yahooDaily.set("TQQQ", syntheticBars("2026-12-01", 260, 80, 2));
  up.state.yahooDaily.set("SHRT", syntheticBars("2026-12-01", 20, 10, 1));
  up.state.yahooDaily.set("QQQ", syntheticBars("2026-12-01", 260, 500, 5));
  up.state.yahooDaily.set("SPY", syntheticBars("2026-12-01", 260, 600, 5));
  const build: World["build"] = { next: drawn(), calls: [] };
  const chrome = o.chrome ?? process.execPath; // a file that is there: "Chrome is installed"
  const h = await makeHarness({
    now: EIGHT,
    config: { invest: { sources: o.sources ?? true, tossBase: null, outboundIp: null }, deck: { font: o.font ?? FONT, chrome } },
    deps: () => ({
      investFetch: up.fetch,
      deckBuild: async (spec, data, b) => {
        build.calls.push(b);
        // a real build starts Chrome first: the turn's row is written before the job draws anything
        await new Promise((r) => setTimeout(r, 0));
        return build.next(spec, data, b);
      },
    }),
  });
  harnesses.push(h);
  const logs: World["logs"] = [];
  const log = h.app.core.log;
  log.warn = (event, fields) => void logs.push({ level: "warn", event, fields });
  log.error = (event, fields) => void logs.push({ level: "error", event, fields });
  log.info = (event, fields) => void logs.push({ level: "info", event, fields });
  const events: World["events"] = new Map();
  const pub = h.app.core.events.publish.bind(h.app.core.events);
  h.app.core.events.publish = (u, e) => {
    events.set(u, [...(events.get(u) ?? []), e as never]);
    pub(u, e);
  };
  const person = async (handle: string) => {
    const me = await h.signup(handle);
    idb.ensureSettings(h.db, me.session.user.id, h.clock.t);
    return { id: me.session.user.id, token: me.token, threadId: me.session.mainThreadId };
  };
  const w: World = { h, up, decks: h.app.core.invest.decks, build, logs, events, person };
  return w;
}

/** the 08:00 reading for every invest user (the server's own judgment over the synthetic series) */
async function judge(w: World) {
  expect(await judgeDay(w.h.app.core, EIGHT)).toBeGreaterThan(0);
}

/** the turn's assistant row holding the card (s2's tool puts it there; here it is written as turns.ts would: settled) */
function turnRow(w: World, p: { id: string; threadId: string }, card: InvestDeckCard, id = `m_turn_${card.deckId}`): string {
  w.h.db.insertMessage({ id, threadId: p.threadId, role: "assistant", text: "", cards: settleInvestCards(w.h.app.core, p.id, [card as Card]), createdAt: w.h.clock.t });
  return id;
}
const cardsOf = (w: World, messageId: string) => JSON.parse((w.h.db.sql.query("SELECT cards_json FROM messages WHERE id = $id").get({ id: messageId }) as { cards_json: string }).cards_json) as (InvestDeckCard & { disclaimer?: true })[];
const deckRow = (w: World, id: string) => w.h.db.sql.query("SELECT * FROM invest_decks WHERE id = $id").get({ id }) as Record<string, unknown>;

const s = (o: Partial<Slide> & Pick<Slide, "kind">, section?: string): Slide => ({ kicker: "오늘의 시장", headline: "신용 쪽을 먼저 봐요", ...(section ? { section } : {}), ...o }) as Slide;
const tbl = (kind: "table" | "appendix", section: string, rows: [string, string, string][]): Slide =>
  s({ kind, kicker: kind === "table" ? "지표 표" : "부록 표", headline: "지금 값과 기준선이에요", columns: [{ key: "name", label: "지표" }, { key: "now", label: "지금" }, { key: "line", label: "기준선" }], rows: rows.map(([name, now, line]) => ({ name, now, line })) } as never, section);

/**
 * A deck the model could write from the daily menu: 24 slides of the kinds 3b offers (agent-runtime 1022's example),
 * every number a figure id of the server's.
 */
function dailySpec(): DeckSpec {
  const sections = ["결론", "단계", "지표", "금리", "위험", "대응", "부록"];
  const rows: [string, string, string][] = [
    ["VIX", "{vix}", "{vix_th}"],
    ["하이일드", "{hy}", "{hy_th}"],
    ["미 10년물", "{ust10y}", "{ust10y_th}"],
  ];
  const slides: Slide[] = [
    s({ kind: "hero", kicker: "일일 심층판", headline: "신용 경계가 이어지는 아침이에요", lead: "하이일드 스프레드가 {hy}로 넓어져 {escape_label} 판정이 나왔어요." } as never),
    s({ kind: "numbers3", kicker: "오늘의 결론", headline: "세 숫자가 판정을 정해요", items: [{ ref: "hy", label: "하이일드", note: "기준선 위에 있어요" }, { ref: "vix", label: "VIX", note: "기준선 아래에 있어요" }, { ref: "ust10y", label: "미 10년물", note: "기준선까지 여유가 있어요" }] } as never, "결론"),
    s({ kind: "signal-board", kicker: "단계 판정", headline: "탈출과 회복을 함께 봐요", note: "단계는 매일 아침 다시 판정해요." } as never, "단계"),
    tbl("table", "지표", rows),
    s({ kind: "grid11", kicker: "핵심 지표", headline: "열한 지표의 신호예요" } as never, "지표"),
    s({ kind: "gauges", kicker: "악화 신호", headline: "악화 신호를 하나씩 봐요", focus: "escape", note: "다음 단계까지 남은 조건이에요." } as never, "단계"),
    tbl("table", "지표", [["물가", "{core_cpi_mom}", "{core_cpi_th}"], ["삼의 법칙", "{sahm}", "{sahm_th}"]]),
    s({ kind: "numbers3", kicker: "금리", headline: "금리 세 가지를 봐요", items: [{ ref: "ust10y", label: "미 10년물", note: "기준선 아래예요" }, { ref: "ust2y", label: "미 2년물", note: "상단과 함께 봐요" }, { ref: "fed_upper", label: "기준금리 상단", note: "연준의 상단이에요" }] } as never, "금리"),
    s({ kind: "risks", kicker: "틀릴 수 있는 곳", headline: "이 판정이 틀릴 세 가지", items: [{ text: "VIX가 기준선을 넘으면 경계가 커져요", ref: "vix", thresholdRef: "vix_th" }, { text: "스프레드가 더 넓어지면 단계가 올라요", ref: "hy", thresholdRef: "hy_severe_th" }, { text: "금리가 기준선을 넘으면 부담이 커져요", ref: "ust10y", thresholdRef: "ust10y_th" }] } as never, "위험"),
    tbl("table", "금리", [["미 2년물", "{ust2y}", "{fed_upper}"], ["미 10년물", "{ust10y}", "{ust10y_th}"]]),
    s({ kind: "gauges", kicker: "회복 신호", headline: "회복 신호를 하나씩 봐요", focus: "recovery", note: "회복은 아직 이른 쪽이에요." } as never, "단계"),
    s({ kind: "if-then", kicker: "대응 표", headline: "이렇게 되면 이렇게 봐요", rows: [{ if: "하이일드가 더 넓어지면", then: "현금 비중을 검토해요", basis: "탈출 단계 조건" }, { if: "VIX가 기준선을 넘으면", then: "새 진입을 미뤄요", basis: "악화 신호" }] } as never, "대응"),
    tbl("table", "위험", [["금융 여건", "{nfci}", "{nfci_th}"], ["VIX", "{vix}", "{vix_severe_th}"]]),
    s({ kind: "numbers3", kicker: "신호 수", headline: "신호를 세어 봐요", items: [{ ref: "core_risk", label: "위험 지표", note: "열한 지표 가운데예요" }, { ref: "worse_met", label: "악화 신호", note: "켜진 악화 신호예요" }, { ref: "recover_met", label: "회복 신호", note: "켜진 회복 신호예요" }] } as never, "금리"),
    s({ kind: "scenarios", kicker: "앞으로", headline: "세 갈래로 나눠 봐요", cols: [{ name: "신용 경계", triggers: ["스프레드가 더 넓어져요"] }, { name: "금리 부담", triggers: ["금리가 기준선에 다가가요"] }, { name: "완만한 회복", triggers: ["스프레드가 다시 좁아져요"] }] } as never, "대응"),
    s({ kind: "if-then", kicker: "관찰 표", headline: "지켜볼 것을 정리해요", rows: [{ if: "금리가 오르면", then: "성장주 비중을 검토해요", basis: "금리 기준선" }] } as never, "대응"),
    s({ kind: "risks", kicker: "반대 근거", headline: "판정을 약하게 하는 것", items: [{ text: "물가가 기준선 아래로 내려오면 달라져요", ref: "core_cpi_mom", thresholdRef: "core_cpi_th" }, { text: "삼의 법칙이 기준선을 넘으면 달라져요", ref: "sahm", thresholdRef: "sahm_th" }, { text: "금융 여건이 기준선을 넘으면 달라져요", ref: "nfci", thresholdRef: "nfci_th" }] } as never, "위험"),
    tbl("table", "지표", rows),
    s({ kind: "if-then", kicker: "다음 아침", headline: "내일 아침 다시 볼 것", rows: [{ if: "단계가 바뀌면", then: "규칙을 다시 검토해요", basis: "아침 판정" }] } as never, "대응"),
    tbl("appendix", "부록", rows),
    tbl("appendix", "부록", [["물가", "{core_cpi_mom}", "{core_cpi_th}"]]),
    tbl("appendix", "부록", [["금융 여건", "{nfci}", "{nfci_th}"]]),
    s({ kind: "sources", kicker: "출처", headline: "이 판의 출처예요" } as never, "부록"),
    s({ kind: "disclaimer", kicker: "알려 드려요", headline: "투자 판단은 본인이 해요", playbook: false } as never),
  ];
  return { sections, summary: ["{escape_label} 판정이 나왔어요.", "하이일드 스프레드는 {hy}이고 VIX는 {vix}예요.", "미 10년물 금리는 {ust10y}예요."], slides };
}

const isRefusal = (x: unknown): x is DeckRefusal => !!x && (x as { ok?: boolean }).ok === false;

describe("v18 (live DB migration): invest_decks on a schema-17 database", () => {
  test("a schema-17 database gains the table and its two indexes; what was there stays", async () => {
    const w = await world();
    const a = await w.person("alice");
    const before = w.h.db.sql.query("SELECT COUNT(*) AS n FROM messages").get() as { n: number };
    w.h.db.sql.exec("DROP TABLE invest_decks; PRAGMA user_version = 17;");
    const again = new Db(join(w.h.dir, "pickle.db"));
    expect(MIGRATIONS.length).toBe(18);
    expect(again.schemaVersion).toBe(18);
    const cols = (again.sql.query("PRAGMA table_info(invest_decks)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(["id", "user_id", "thread_id", "kind", "symbol", "name", "as_of_day", "state", "spec_json", "data_json", "summary_json", "headline", "foot", "slides", "done", "fail_reason", "retry", "retried", "day", "day_counts", "retry_day", "retry_counts", "attachment_id", "thumb", "pdf_deleted", "created_at", "updated_at", "ready_at"]);
    const idx = (again.sql.query("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'invest_decks' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
    expect(idx).toEqual(["invest_decks_attachment", "invest_decks_user"]);
    expect(again.sql.query("SELECT COUNT(*) AS n FROM messages").get()).toEqual(before);
    expect(again.sql.query("SELECT COUNT(*) AS n FROM users WHERE id = $u").get({ u: a.id })).toEqual({ n: 1 });
    again.close();
  });
});

describe("the sentences, word for word (DD 0153 E, 1020, 1026)", () => {
  test("each new sentence, and 세 번 is the cap's constant", () => {
    expect(DECK_MAKING).toBe("지금 만들고 있는 심층판이 있어요. 다 되면 하나 더 만들 수 있어요.");
    expect(DECK_DAY_CAP_SENTENCE).toBe("심층판은 하루에 세 번까지 만들어요. 내일 다시 만들 수 있어요.");
    expect(DECK_DAY_CAP).toBe(3);
    expect(DECK_DAY_CAP_SENTENCE).toContain(`${["", "한", "두", "세", "네", "다섯"][DECK_DAY_CAP]} 번`);
    expect(DECK_STARTED).toBe("심층판을 만들기 시작했어요. 다 되면 여기서 바로 열 수 있어요.");
    expect(DECK_INVALID).toBe("심층판 초안이 검사를 통과하지 못해서 만들지 못했어요.");
    expect(RESTART_FAIL).toBe("서버가 다시 시작되어서 심층판을 만들지 못했어요.");
    expect(JOB_FAIL).toBe("문제가 생겨서 심층판을 만들지 못했어요.");
    expect(PDF_DELETED_META).toBe("보관함에서 지웠어요");
    expect(DECK_NOT_FOUND).toBe("심층판을 찾을 수 없어요"); // the retry's 404 (DD 1237 S1)
    expect(NO_DATA_DAILY).toBe("시장 단계 판정이 없어서 심층판을 만들 수 없어요.");
    expect(noDataSymbol("SOXL")).toBe("SOXL 일봉이 없어서 심층판을 만들 수 없어요.");
  });
});

describe("deckData: what the model may name, or why there is no deck", () => {
  test("a daily menu from the day's reading: the kinds with data, figure texts, words, sources; at most 12 KB and no path", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const m = (await w.decks.deckData(a.id, "daily")) as DeckMenu;
    expect(m.ok).toBe(true);
    expect(m.name).toBe("12월 1일 일일 심층판");
    // no capture store, no valuation, no D8 inputs (1022, 1027); no stop to chart; no events
    expect(m.kinds).toEqual(["hero", "numbers3", "signal-board", "table", "grid11", "gauges", "scenarios", "risks", "if-then", "appendix", "sources", "disclaimer"]);
    const fig = (id: string) => m.figures.find((f) => f.id === id);
    expect(fig("hy")).toEqual({ id: "hy", text: "3.60%p", asOf: "2026-11-30", source: "fred" });
    expect(fig("vix")).toEqual({ id: "vix", text: "20.00", asOf: "2026-11-30", source: "fred" });
    expect(fig("vix_th")).toMatchObject({ text: "25", source: "rule" });
    expect(fig("core_risk")!.text).toMatch(/^\d+개$/);
    expect(m.words.escape_label).toMatch(/^탈출/);
    expect(m.sources).toContainEqual({ key: "fred", name: "FRED", grade: "A" });
    expect(m.sources).toContainEqual({ key: "rule", name: "판정 규칙", grade: "A" });
    expect(m.limits).toEqual({ slides: [24, 30], sections: [4, 8], summaryLines: [3, 5], summaryChars: 60 });
    const text = JSON.stringify(m);
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(12 * 1024);
    for (const leak of [w.h.dir, FONT_PATH, ".ttf", "/Users/", "file:", process.execPath]) expect(text).not.toContain(leak);
    // nothing started, nothing counted
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(0);
    expect(w.build.calls).toEqual([]);
  });

  test("the refusals, each word for word and in the contract's order", async () => {
    const off = await world({ sources: false });
    const o = await off.person("olive");
    expect(await off.decks.deckData(o.id, "daily")).toEqual({ ok: false, code: "deck_no_data", sentence: NO_DATA_DAILY });

    const w = await world();
    const a = await w.person("alice");
    // before the first reading
    expect(await w.decks.deckData(a.id, "daily")).toEqual({ ok: false, code: "deck_no_data", sentence: NO_DATA_DAILY });
    // not watched comes before no data
    expect(await w.decks.deckData(a.id, "symbol", "SOXL")).toEqual({ ok: false, code: "not_watched", sentence: "감시 종목에 먼저 추가해 주세요." });
    idb.addWatch(w.h.db, { user_id: a.id, symbol: "NOBR", market: "US", name: "NOBR", added_at: EIGHT });
    expect(await w.decks.deckData(a.id, "symbol", "NOBR")).toEqual({ ok: false, code: "deck_no_data", sentence: "NOBR 일봉이 없어서 심층판을 만들 수 없어요." });
    await judge(w);
    expect(((await w.decks.deckData(a.id, "daily")) as DeckMenu).ok).toBe(true);

    const nofont = await world({ font: { ok: false, reason: "no_path", detail: "" } });
    const f = await nofont.person("fern");
    await judge(nofont);
    expect(await nofont.decks.deckData(f.id, "daily")).toEqual({ ok: false, code: "deck_font_off", sentence: NO_FONT_ROW });
    const nochrome = await world({ chrome: join("/nowhere", "chrome") });
    const c = await nochrome.person("cass");
    await judge(nochrome);
    expect(await nochrome.decks.deckData(c.id, "daily")).toEqual({ ok: false, code: "deck_no_browser", sentence: NO_BROWSER_FAIL });
    // no data before the guards, the guards before the server's own state
    expect(await nochrome.decks.deckData(c.id, "symbol", "SOXL")).toEqual({ ok: false, code: "not_watched", sentence: "감시 종목에 먼저 추가해 주세요." });
  });
});

describe("startDeck: the checks again, then the row, the snapshot and the job", () => {
  test("a deck the model wrote from the real snapshot passes and is made: making 0/24, then ready in place", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const spec = dailySpec();
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec });
    if (isRefusal(got)) throw new Error(JSON.stringify(got));
    expect(got.card).toEqual({ type: "invest_deck", deckId: got.deckId, state: "making", name: "12월 1일 일일 심층판", progress: { done: 0, total: 24 } });
    const mid = turnRow(w, a, got.card);
    await w.decks.idle();
    const row = deckRow(w, got.deckId);
    const data = JSON.parse(row.data_json as string) as DeckData;
    // the stored snapshot is the deck the checks passed
    expect(validateDeck(spec, data)).toEqual([]);
    // no scenario word in 3b: no code judges 원문 A4 yet (team-lead 1028, DD 1028; DD 1237 S2)
    expect(data.stages).toBeDefined();
    expect("scenario" in data.stages!).toBe(false);
    expect(row.data_json as string).not.toContain('"scenario"');
    expect(row).toMatchObject({ state: "ready", done: 24, slides: 24, retry: 0, kind: "daily", day: "2026-12-01", day_counts: 1 });
    const [card] = cardsOf(w, mid);
    expect(card).toEqual({
      type: "invest_deck",
      deckId: got.deckId,
      state: "ready",
      name: "12월 1일 일일 심층판",
      thumbUrl: `/api/blobs/${got.deckId}`,
      meta: "24장 · PDF",
      summary: [expect.stringMatching(/^탈출 .+ 판정이 나왔어요\.$/), "하이일드 스프레드는 3.60%p이고 VIX는 20.00예요.", "미 10년물 금리는 4.50%예요."],
      attachmentId: row.attachment_id as string,
      foot: expect.stringMatching(/^기준 12월 1일 08:00 · FRED/),
      disclaimer: true,
    });
    // the build was told to skip the contact sheet; no path in the snapshot, the cards or the build's name
    expect(w.build.calls[0]).toMatchObject({ sheet: false, name: "daily-2026-12-01", font: FONT });
    for (const t of [row.data_json as string, row.spec_json as string, JSON.stringify(card)]) for (const leak of [w.h.dir, FONT_PATH, ".ttf", "file:"]) expect(t).not.toContain(leak);
  });

  test("the PDF goes into 보관함 as the person's attachment; slide 1 is the thumbnail, the owner's alone", async () => {
    const w = await world();
    const a = await w.person("alice");
    const b = await w.person("bob");
    await judge(w);
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    await w.decks.idle();
    const card = w.decks.deckCard(a.id, got.deckId)!;
    const att = w.h.db.getAttachment(a.id, card.attachmentId!)!;
    expect(att).toMatchObject({ filename: "12월 1일 일일 심층판.pdf", mime: "application/pdf", size: PDF.length, thread_id: a.threadId });
    expect(new Uint8Array(readFileSync(join(w.h.dir, "attachments", a.id, att.id)))).toEqual(PDF);
    const list = (await (await w.h.req("GET", "/api/attachments", { token: a.token })).json()) as { id: string }[];
    expect(list.map((x) => x.id)).toEqual([att.id]); // the PDF alone (DD 0153 A-7)
    const mine = await w.h.req("GET", `/api/blobs/${got.deckId}`, { token: a.token });
    expect(mine.status).toBe(200);
    expect(mine.headers.get("content-type")).toBe("image/png");
    expect(mine.headers.get("cache-control")).toContain("private");
    expect(new Uint8Array(await mine.arrayBuffer())).toEqual(PNG);
    expect((await w.h.req("GET", `/api/blobs/${got.deckId}`, { token: b.token })).status).toBe(404);
    expect((await w.h.req("GET", `/api/blobs/${got.deckId}?token=${b.token}`)).status).toBe(404);
    expect(w.decks.deckCard(b.id, got.deckId)).toBeNull();
  });

  test("the turn's thread left or gone while the deck is made: the deck is still made, its PDF in 보관함 with no thread (team-lead 1238 L8)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const away: [string, string][] = [
      ["t_left", "DELETE FROM thread_members WHERE thread_id = $t"],
      ["t_gone", "DELETE FROM threads WHERE id = $t"],
    ];
    for (const [id, sql] of away) {
      w.h.db.createThread({ id, ownerId: a.id, kind: "task", title: "심층판", subtitle: "", icon: "chat", now: w.h.clock.t }, [a.id]);
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      w.build.next = async (spec, data, o) => {
        await held;
        return drawn()(spec, data, o);
      };
      const got = await w.decks.startDeck({ userId: a.id, threadId: id, kind: "daily", spec: dailySpec() });
      if (isRefusal(got)) throw new Error(got.code);
      w.h.db.sql.query(sql).run({ t: id });
      expect(w.h.db.threadFor(id, a.id)).toBeNull();
      release();
      await w.decks.idle();
      const card = w.decks.deckCard(a.id, got.deckId)!;
      expect([id, card.state]).toEqual([id, "ready"]);
      expect(w.h.db.getAttachment(a.id, card.attachmentId!)).toMatchObject({ thread_id: null, filename: "12월 1일 일일 심층판.pdf" });
    }
  });

  test("a thumbnail only for a ready deck: a row with its picture that is not ready is 404 (team-lead 1238 L10)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    await w.decks.idle();
    expect((await w.h.req("GET", `/api/blobs/${got.deckId}`, { token: a.token })).status).toBe(200);
    for (const state of ["failed", "making"]) {
      w.h.db.sql.query("UPDATE invest_decks SET state = $s WHERE id = $id").run({ s: state, id: got.deckId });
      expect(deckRow(w, got.deckId)).toMatchObject({ state, thumb: 1, pdf_deleted: 0 });
      expect(existsSync(join(w.h.dir, "decks", a.id, `${got.deckId}.png`))).toBe(true);
      expect([state, (await w.h.req("GET", `/api/blobs/${got.deckId}`, { token: a.token })).status]).toEqual([state, 404]);
    }
  });

  test("progress is rewritten at most every 2 s; the move to ready is written at once", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    // each slide takes 500 ms of the server's clock: 24 slides, 12 s
    w.build.next = drawn({ step: () => (w.h.clock.t += 500) });
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    const mid = turnRow(w, a, got.card);
    expect(cardsOf(w, mid)[0]!.progress).toEqual({ done: 0, total: 24 });
    w.events.set(a.id, []);
    // the job's first await is the build; the row was written before it
    await w.decks.idle();
    const seen = (w.events.get(a.id) ?? []).filter((e) => e.type === "message" && e.message?.id === mid).map((e) => e.message!.cards[0] as InvestDeckCard);
    const making = seen.filter((c) => c.state === "making");
    expect(making.map((c) => c.progress!.done)).toEqual([4, 8, 12, 16, 20, 24]);
    expect(PROGRESS_EVERY_MS).toBe(2000);
    expect(seen.at(-1)!.state).toBe("ready");
    expect(seen.length).toBe(making.length + 1);
  });

  test("deck_invalid: the fails and the sentence; a number written by the model; a kind this deck has no data for; nothing counted", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const spec = dailySpec();
    spec.slides[2] = { ...spec.slides[2]!, headline: "VIX는 20이에요" };
    spec.slides[3] = { kind: "flows", section: "지표", kicker: "수급", headline: "외국인 수급이에요", symbol: "KOSPI", notes: [] } as never;
    const r = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec });
    if (!isRefusal(r)) throw new Error("made");
    expect(r.code).toBe("deck_invalid");
    expect(r.sentence).toBe(DECK_INVALID);
    expect(r.fails).toContainEqual({ slide: 3, rule: "FA4-9", what: 'headline: 숫자는 데이터 id로 써요: "20이에요"' });
    expect(r.fails).toContainEqual({ slide: 4, rule: "schema", what: "이 심층판에서는 flows 장을 쓸 수 없어요" });
    expect(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: "slides" })).toMatchObject({ ok: false, code: "deck_invalid", sentence: DECK_INVALID });
    expect(w.h.db.sql.query("SELECT COUNT(*) AS n FROM invest_decks").get()).toEqual({ n: 0 });
    expect(w.build.calls).toEqual([]);
  });

  test("one job in flight per person: a second while one is making is deck_making, and no second job", async () => {
    const w = await world();
    const a = await w.person("alice");
    const b = await w.person("bob");
    await judge(w);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.build.next = async (spec, data, o) => {
      await held;
      return drawn()(spec, data, o);
    };
    const one = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    expect(isRefusal(one)).toBe(false);
    expect(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() })).toEqual({ ok: false, code: "deck_making", sentence: DECK_MAKING });
    expect(await w.decks.deckData(a.id, "daily")).toEqual({ ok: false, code: "deck_making", sentence: DECK_MAKING });
    // someone else's deck is theirs: bob may make one
    expect(isRefusal(await w.decks.startDeck({ userId: b.id, threadId: b.threadId, kind: "daily", spec: dailySpec() }))).toBe(false);
    release();
    await w.decks.idle();
    expect(w.build.calls.length).toBe(2);
  });

  test("three per person and KST day, failed ones and retries counted; the next KST day starts again", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    w.build.next = async () => ({ ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true });
    const first = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(first)) throw new Error(first.code);
    await w.decks.idle();
    // its retry counts
    expect((await w.h.req("POST", `/api/invest/decks/${first.deckId}/retry`, { token: a.token })).status).toBe(202);
    await w.decks.idle();
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(2);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.build.next = async () => {
      await held;
      return { ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true };
    };
    expect(isRefusal(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() }))).toBe(false);
    // making and at the cap at once: the contract's order, deck_making first
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(3);
    expect(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() })).toEqual({ ok: false, code: "deck_making", sentence: DECK_MAKING });
    release();
    await w.decks.idle();
    expect(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() })).toEqual({ ok: false, code: "deck_day_cap", sentence: DECK_DAY_CAP_SENTENCE });
    expect(await w.decks.deckData(a.id, "daily")).toEqual({ ok: false, code: "deck_day_cap", sentence: DECK_DAY_CAP_SENTENCE });
    // 00:00 KST: a new day
    w.h.clock.t = KST(2026, 12, 2, 0, 0);
    expect(isRefusal(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() }))).toBe(false);
  });

  test("the day's three are each person's own: someone else's three block none of mine (team-lead 1238 L3)", async () => {
    const w = await world();
    const a = await w.person("alice");
    const b = await w.person("bob");
    await judge(w);
    for (let i = 0; i < DECK_DAY_CAP; i++) {
      const got = await w.decks.startDeck({ userId: b.id, threadId: b.threadId, kind: "daily", spec: dailySpec() });
      if (isRefusal(got)) throw new Error(got.code);
      await w.decks.idle();
    }
    expect(await w.decks.deckData(b.id, "daily")).toEqual({ ok: false, code: "deck_day_cap", sentence: DECK_DAY_CAP_SENTENCE });
    // mine: the menu, a deck, and its retry
    expect(((await w.decks.deckData(a.id, "daily")) as DeckMenu).ok).toBe(true);
    w.build.next = async () => ({ ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true });
    const mine = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(mine)) throw new Error(mine.code);
    await w.decks.idle();
    expect((await w.h.req("POST", `/api/invest/decks/${mine.deckId}/retry`, { token: a.token })).status).toBe(202);
    await w.decks.idle();
    expect([w.decks.dayCount(a.id, "2026-12-01"), w.decks.dayCount(b.id, "2026-12-01")]).toEqual([2, 3]);
  });
});

describe("failed decks and the one retry", () => {
  const failWith = async (w: World, a: { id: string; threadId: string }, out: DeckBuild | (() => never)) => {
    w.build.next = async () => (typeof out === "function" ? out() : out);
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    const mid = turnRow(w, a, got.card);
    // written as making: the job has not drawn yet; what follows is its rewrite
    expect(cardsOf(w, mid)[0]!.state).toBe("making");
    await w.decks.idle();
    return { id: got.deckId, mid };
  };

  test("each failure's sentence and whether it offers a retry; never a half deck", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const cases: [DeckBuild, boolean][] = [
      [{ ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true }, true],
      [{ ok: false, reason: "check", sentence: CHECK_FAIL, retry: false }, false],
      [{ ok: false, reason: "font", sentence: NO_FONT_FAIL, retry: false }, false],
      [{ ok: false, reason: "browser", sentence: NO_BROWSER_FAIL, retry: false }, false],
    ];
    for (const [out, retry] of cases) {
      w.h.db.sql.exec("DELETE FROM invest_decks");
      const f = await failWith(w, a, out);
      const [card] = cardsOf(w, f.mid);
      expect(card).toEqual({
        type: "invest_deck",
        deckId: f.id,
        state: "failed",
        name: "12월 1일 일일 심층판",
        failReason: (out as { sentence: string }).sentence,
        summary: expect.any(Array),
        ...(retry ? { retry: true } : {}),
        foot: expect.stringMatching(/^기준 12월 1일 08:00/),
        disclaimer: true,
      });
    }
    expect(w.h.db.listAttachments(a.id)).toEqual([]);
    expect(existsSync(join(w.h.dir, "decks"))).toBe(false);
  });

  test("anything thrown is failed with DD 1026's sentence and one retry: no making row, no error text in the card or the log", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const f = await failWith(w, a, () => {
      throw new Error(`Chrome did not finish in 90000 ms at ${FONT_PATH} /private/stderr-tail`);
    });
    expect(w.h.db.sql.query("SELECT COUNT(*) AS n FROM invest_decks WHERE state = 'making'").get()).toEqual({ n: 0 });
    const [card] = cardsOf(w, f.mid);
    expect(card).toMatchObject({ state: "failed", failReason: JOB_FAIL, retry: true });
    expect(card.failReason).toBe("문제가 생겨서 심층판을 만들지 못했어요.");
    const logged = JSON.stringify(w.logs);
    expect(w.logs).toContainEqual({ level: "warn", event: "deck job failed", fields: { deckId: f.id, kind: "Error" } });
    // the font path the server was given (config, as PICKLE_DECK_FONT would): not in the row, the log or the card (MF 1126 7)
    const row = JSON.stringify(deckRow(w, f.id));
    for (const leak of ["90000", FONT_PATH, "NotoSansKR", "stderr", "Chrome did not", w.h.dir]) {
      expect(logged).not.toContain(leak);
      expect(JSON.stringify(card)).not.toContain(leak);
      expect(row).not.toContain(leak);
    }
  });

  test("a file not written is failed too, and leaves no file behind", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    // the thumbnail's folder is a file: the write fails after the PDF was written
    writeFileSync(join(w.h.dir, "decks"), "not a folder");
    const f = await failWith(w, a, { ok: true, pdf: PDF, html: "", pngs: [PNG], check: {} as never });
    expect(cardsOf(w, f.mid)[0]).toMatchObject({ state: "failed", failReason: JOB_FAIL, retry: true });
    expect(w.h.db.listAttachments(a.id)).toEqual([]);
    const dir = join(w.h.dir, "attachments", a.id);
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
  });

  test("a row that left making while its job ran stays as it was left: no attachment, PDF or thumbnail over it (team-lead 1238 L6)", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.build.next = async (spec, data, o) => {
      await held;
      return drawn()(spec, data, o);
    };
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    expect(w.build.calls.length).toBe(1); // the job has read its row and is drawing
    w.h.db.sql.query("UPDATE invest_decks SET state = 'failed', fail_reason = $s, retry = 0 WHERE id = $id").run({ s: RESTART_FAIL, id: got.deckId });
    release();
    await w.decks.idle();
    expect(deckRow(w, got.deckId)).toMatchObject({ state: "failed", fail_reason: RESTART_FAIL, retry: 0, attachment_id: null, thumb: 0 });
    expect(w.h.db.listAttachments(a.id)).toEqual([]);
    const files = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);
    expect([files(join(w.h.dir, "attachments", a.id)), files(join(w.h.dir, "decks", a.id))]).toEqual([[], []]);
    expect(w.logs).toContainEqual({ level: "warn", event: "deck job failed", fields: { deckId: got.deckId, kind: "Error" } });
  });

  test("retry: 202 and the same card back to making from the stored spec and snapshot; a retried deck that fails again keeps its reason and no retry", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const f = await failWith(w, a, { ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true });
    const before = deckRow(w, f.id);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const seen: { spec: DeckSpec; data: DeckData }[] = [];
    w.build.next = async (spec, data) => {
      seen.push({ spec, data });
      await held;
      return { ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true };
    };
    const res = await w.h.req("POST", `/api/invest/decks/${f.id}/retry`, { token: a.token });
    expect(res.status).toBe(202);
    expect(((await res.json()) as { card: InvestDeckCard }).card).toEqual({ type: "invest_deck", deckId: f.id, state: "making", name: "12월 1일 일일 심층판", progress: { done: 0, total: 24 } });
    expect(cardsOf(w, f.mid)[0]).toMatchObject({ state: "making", disclaimer: true });
    release();
    await w.decks.idle();
    expect(JSON.stringify(seen[0]!.data)).toBe(before.data_json as string);
    expect(JSON.stringify(seen[0]!.spec)).toBe(before.spec_json as string);
    const [card] = cardsOf(w, f.mid);
    expect(card).toMatchObject({ state: "failed", failReason: BROWSER_START_FAIL });
    expect("retry" in card).toBe(false);
    // no second retry
    const again = await w.h.req("POST", `/api/invest/decks/${f.id}/retry`, { token: a.token });
    expect(again.status).toBe(404);
    expect(((await again.json()) as { message: string }).message).toBe(DECK_NOT_FOUND);
  });

  test("retry: someone else's deck and a deck without retry are 404; 409 while another is making; 429 at the day's cap", async () => {
    const w = await world();
    const a = await w.person("alice");
    const b = await w.person("bob");
    await judge(w);
    const f = await failWith(w, a, { ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true });
    expect((await w.h.req("POST", `/api/invest/decks/${f.id}/retry`, { token: b.token })).status).toBe(404);
    const noRetry = await failWith(w, a, { ok: false, reason: "check", sentence: CHECK_FAIL, retry: false });
    expect((await w.h.req("POST", `/api/invest/decks/${noRetry.id}/retry`, { token: a.token })).status).toBe(404);
    // another deck making
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.build.next = async (spec, data, o) => {
      await held;
      return drawn()(spec, data, o);
    };
    expect(isRefusal(await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() }))).toBe(false);
    const busy = await w.h.req("POST", `/api/invest/decks/${f.id}/retry`, { token: a.token });
    expect(busy.status).toBe(409);
    expect(await busy.json()).toMatchObject({ error: "deck_making", message: DECK_MAKING });
    // a deck without retry is 404 before anything else is asked: not 409 while another is making (team-lead 1238 L5)
    const busyNo = await w.h.req("POST", `/api/invest/decks/${noRetry.id}/retry`, { token: a.token });
    expect(busyNo.status).toBe(404);
    expect(await busyNo.json()).toMatchObject({ message: DECK_NOT_FOUND });
    release();
    await w.decks.idle();
    // three runs today: the cap
    const capped = await w.h.req("POST", `/api/invest/decks/${f.id}/retry`, { token: a.token });
    expect(capped.status).toBe(429);
    expect(await capped.json()).toMatchObject({ error: "deck_day_cap", message: DECK_DAY_CAP_SENTENCE });
    // nor 429 at the cap (L5)
    const cappedNo = await w.h.req("POST", `/api/invest/decks/${noRetry.id}/retry`, { token: a.token });
    expect(cappedNo.status).toBe(404);
    expect(await cappedNo.json()).toMatchObject({ message: DECK_NOT_FOUND });
    expect(deckRow(w, f.id)).toMatchObject({ state: "failed", retry: 1, retried: 0 });
  });

  test("a restart fails a making job with its sentence, not counted, with a retry; the retry counts; a retry a restart failed has none", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    // held: the process "stops" here (released at the end, when the rows are no longer making and nothing changes)
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.build.next = async () => {
      await held;
      return { ok: false, reason: "browser", sentence: BROWSER_START_FAIL, retry: true };
    };
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    const mid = turnRow(w, a, got.card);
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(1);
    // the next start: a new DeckJobs over the same database sweeps
    const next = new DeckJobs(w.h.app.core);
    expect(deckRow(w, got.deckId)).toMatchObject({ state: "failed", fail_reason: RESTART_FAIL, retry: 1, day_counts: 0 });
    expect(cardsOf(w, mid)[0]).toMatchObject({ state: "failed", failReason: RESTART_FAIL, retry: true, disclaimer: true });
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(0);
    // its retry counts, and a restart during the retry leaves no retry and does not count it
    next.retry(a.id, got.deckId);
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(1);
    new DeckJobs(w.h.app.core);
    expect(deckRow(w, got.deckId)).toMatchObject({ state: "failed", fail_reason: RESTART_FAIL, retry: 0, retried: 1, retry_counts: 0 });
    expect(w.decks.dayCount(a.id, "2026-12-01")).toBe(0);
    expect("retry" in cardsOf(w, mid)[0]!).toBe(false);
    release();
    await next.idle();
    await w.decks.idle();
    expect(deckRow(w, got.deckId)).toMatchObject({ state: "failed", fail_reason: RESTART_FAIL, retry: 0 });
  });

  test("settleInvestCards swaps the card for the job's state: a job that failed within the turn never shows making", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    w.build.next = async () => ({ ok: false, reason: "check", sentence: CHECK_FAIL, retry: false });
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    await w.decks.idle();
    const settled = settleInvestCards(w.h.app.core, a.id, [got.card as Card]);
    expect(settled).toEqual([{ ...w.decks.deckCard(a.id, got.deckId)!, disclaimer: true } as Card]);
    expect((settled[0] as InvestDeckCard).state).toBe("failed");
    // someone else's id stays as it came
    expect(settleInvestCards(w.h.app.core, "u_other", [got.card as Card])).toEqual([{ ...got.card, disclaimer: true } as Card]);
  });
});

describe("the overview and a deleted PDF", () => {
  test("InvestOverview.decks: the last five ready decks with their PDF, newest first; a deleted PDF leaves the list and rewrites the card", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    const ids: string[] = [];
    for (let day = 0; day < 6; day++) {
      w.h.clock.t = EIGHT + day * 86_400_000 + 60_000;
      const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
      if (isRefusal(got)) throw new Error(got.code);
      ids.push(got.deckId);
      if (day === 5) turnRow(w, a, got.card, "m_last");
      await w.decks.idle();
    }
    const ov = async () => ((await (await w.h.req("GET", "/api/invest", { token: a.token })).json()) as InvestOverview).decks;
    const list = await ov();
    expect(list.map((d) => d.id)).toEqual(ids.slice(1).reverse());
    expect(list[0]).toEqual({ id: ids[5], headline: "신용 경계가 이어지는 아침이에요", meta: "일일 심층판 · 24장 · 12월 1일", attachmentId: expect.stringMatching(/^f_/), thumbUrl: `/api/blobs/${ids[5]}` });
    // the PDF deleted from 보관함
    w.events.set(a.id, []);
    const del = await w.h.req("DELETE", `/api/attachments/${list[0]!.attachmentId}`, { token: a.token });
    expect(del.status).toBe(200);
    const shown = (w.events.get(a.id) ?? []).filter((e) => e.type === "message" && e.message?.id === "m_last").map((e) => e.message!.cards[0] as InvestDeckCard);
    expect(shown.map((c) => c.meta)).toEqual(["보관함에서 지웠어요"]);
    expect((await ov()).map((d) => d.id)).toEqual(ids.slice(0, 5).reverse());
    const [card] = cardsOf(w, "m_last");
    expect(card).toEqual({ type: "invest_deck", deckId: ids[5], state: "ready", name: "12월 1일 일일 심층판", meta: "보관함에서 지웠어요", summary: expect.any(Array), foot: expect.any(String), disclaimer: true });
    expect(existsSync(join(w.h.dir, "decks", a.id, `${ids[5]}.png`))).toBe(false);
    expect((await w.h.req("GET", `/api/blobs/${ids[5]}`, { token: a.token })).status).toBe(404);
    expect(w.decks.deckCard(a.id, ids[5]!)).toEqual({ ...card, disclaimer: undefined } as never);
  });

  test("pdfDeleted answers only the PDF's owner: another person naming the attachment changes nothing (team-lead 1238 L7)", async () => {
    const w = await world();
    const a = await w.person("alice");
    const b = await w.person("bob");
    await judge(w);
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "daily", spec: dailySpec() });
    if (isRefusal(got)) throw new Error(got.code);
    const mid = turnRow(w, a, got.card);
    await w.decks.idle();
    const att = w.decks.deckCard(a.id, got.deckId)!.attachmentId!;
    expect(w.decks.pdfDeleted(b.id, att)).toEqual({ messages: [], thumb: null });
    expect(deckRow(w, got.deckId)).toMatchObject({ state: "ready", attachment_id: att, pdf_deleted: 0, thumb: 1 });
    expect(cardsOf(w, mid)[0]).toMatchObject({ attachmentId: att, thumbUrl: `/api/blobs/${got.deckId}` });
    expect((await w.h.req("GET", `/api/blobs/${got.deckId}`, { token: a.token })).status).toBe(200);
    // the owner's own does
    expect(w.decks.pdfDeleted(a.id, att).messages).toEqual([mid]);
    expect(deckRow(w, got.deckId)).toMatchObject({ pdf_deleted: 1, thumb: 0 });
  });
});

describe("a symbol deck: the symbol screen's chart, nothing added or left out (DD 1024)", () => {
  test("a watched symbol with a stop: its name, the level chart of chartLevels, its figures", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    idb.addWatch(w.h.db, { user_id: a.id, symbol: "SOXL", market: "US", name: "SOXL", added_at: EIGHT });
    const rule = (id: string, kind: string, extra: Record<string, unknown>) =>
      idb.insertRule(w.h.db, { id, user_id: a.id, symbol: "SOXL", kind, direction: kind === "stop" ? "below" : "above", level: null, price: null, lo: null, hi: null, action: "notify", once: 0, buffer_pct: null, conditions_json: null, until_day: null, state: "armed", hit_at: null, hit_seq: 0, cleared_at: null, paused_at: null, seen_slot: null, real_confirmed_at: null, rev: 1, created_by: "person", created_at: EIGHT, updated_at: EIGHT, ...extra } as never);
    rule("r_stop", "stop", { price: 27 });
    rule("r_t1", "target", { level: 1, price: 33 });
    const m = (await w.decks.deckData(a.id, "symbol", "soxl")) as DeckMenu;
    expect(m.ok).toBe(true);
    expect(m).toMatchObject({ kind: "symbol", symbol: "SOXL", name: "11월 30일 SOXL 심층판", charts: ["SOXL"] });
    expect(m.kinds).toContain("level-chart");
    const p = symbolPrefix("SOXL");
    expect(m.figures.find((f) => f.id === `${p}_close`)).toEqual({ id: "soxl_close", text: "$30.00", asOf: "2026-11-30", source: "yahoo" });
    expect(m.figures.find((f) => f.id === `${p}_stop`)).toMatchObject({ text: "$27.00", source: "mine" });
    expect(m.figures.find((f) => f.id === `${p}_stop_gap`)).toMatchObject({ text: "−10.0%" });
    const spec = dailySpec();
    spec.slides[9] = { kind: "level-chart", section: "금리", kicker: "레벨 차트", headline: "손절선과 익절선이에요", symbol: "SOXL", note: "손절선까지 거리를 봐요." } as never;
    const got = await w.decks.startDeck({ userId: a.id, threadId: a.threadId, kind: "symbol", symbol: "SOXL", spec });
    if (isRefusal(got)) throw new Error(JSON.stringify(got));
    const data = JSON.parse(deckRow(w, got.deckId).data_json as string) as DeckData;
    const want = chartLevels("US", idb.rules(w.h.db, a.id, "SOXL")).map((l) => ({ kind: l.kind, price: l.price, ...(l.hi != null ? { hi: l.hi } : {}) }));
    expect(data.charts!.SOXL!.input.levels).toEqual(want);
    expect(want.map((l) => l.kind)).toEqual(["stop", "target1"]);
    expect(data.charts!.SOXL!.input.bars.length).toBe(CHART_BARS_KEPT);
    expect(data.charts!.SOXL!.input.bars.at(-1)!.t).toBe("2026-11-30");
    await w.decks.idle();
    expect(w.decks.deckCard(a.id, got.deckId)).toMatchObject({ state: "ready", name: "11월 30일 SOXL 심층판", foot: expect.stringMatching(/^기준 11월 30일 종가 · Yahoo\(지연 시세\)/) });
    expect((await (await w.h.req("GET", "/api/invest", { token: a.token })).json() as InvestOverview).decks[0]!.meta).toBe("SOXL 심층판 · 24장 · 11월 30일");
  });

  test("no stop, or fewer than 30 bars: no level-chart in the kinds; a daily deck charts at most three stops", async () => {
    const w = await world();
    const a = await w.person("alice");
    await judge(w);
    for (const sym of ["SOXL", "TQQQ", "SHRT"]) idb.addWatch(w.h.db, { user_id: a.id, symbol: sym, market: "US", name: sym, added_at: EIGHT });
    expect(((await w.decks.deckData(a.id, "symbol", "SOXL")) as DeckMenu).kinds).not.toContain("level-chart");
    const stop = (sym: string) => idb.insertRule(w.h.db, { id: `r_${sym}`, user_id: a.id, symbol: sym, kind: "stop", direction: "below", level: null, price: 5, lo: null, hi: null, action: "notify", once: 0, buffer_pct: null, conditions_json: null, until_day: null, state: "armed", hit_at: null, hit_seq: 0, cleared_at: null, paused_at: null, seen_slot: null, real_confirmed_at: null, rev: 1, created_by: "person", created_at: EIGHT, updated_at: EIGHT } as never);
    stop("SHRT");
    expect(((await w.decks.deckData(a.id, "symbol", "SHRT")) as DeckMenu).kinds).not.toContain("level-chart");
    stop("SOXL");
    stop("TQQQ");
    const daily = (await w.decks.deckData(a.id, "daily")) as DeckMenu;
    expect(daily.charts.sort()).toEqual(["SOXL", "TQQQ"]);
    expect(daily.kinds).toContain("level-chart");
    expect(DAILY_CHARTS_MAX).toBe(3);
    // four watched symbols could be charted: three are
    for (const sym of ["QQQ", "SPY"]) {
      idb.addWatch(w.h.db, { user_id: a.id, symbol: sym, market: "US", name: sym, added_at: EIGHT });
      stop(sym);
    }
    const four = (await w.decks.deckData(a.id, "daily")) as DeckMenu;
    expect(four.charts.length).toBe(DAILY_CHARTS_MAX);
    expect(new TextEncoder().encode(JSON.stringify(four)).length).toBeLessThanOrEqual(12 * 1024);
    expect(new TextEncoder().encode(JSON.stringify(daily)).length).toBeLessThanOrEqual(12 * 1024);
  });
});

describe("the thresholds are quant's own (risks' thresholdRef)", () => {
  const pts = (vals: number[], last = "2026-11-30") => {
    const days = weekdays("2024-01-01", last).slice(-vals.length);
    return days.map((t, i): Point => ({ t, v: vals[i]! }));
  };
  const st = (id: string, input: Parameters<typeof escapeConditions>[0]) => [...escapeConditions(input).a, ...escapeConditions(input).d, ...recoverySignals(input)].find((c) => c.id === id)!.status;
  const v = (id: string) => THRESHOLDS[id]!.value as number;
  test("at the threshold the condition is met, just under it is not", () => {
    expect([st("A2", { vix: pts([v("vix_th"), v("vix_th")]) }), st("A2", { vix: pts([v("vix_th"), v("vix_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    expect([st("D2", { vix: pts([v("vix_severe_th"), v("vix_severe_th"), v("vix_severe_th")]) }), st("D2", { vix: pts([30, 30, v("vix_severe_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    const hy = (last: number) => ({ hy: pts([...Array(200).fill(last - 0.2), last]) });
    expect([st("A1", hy(v("hy_th"))), st("A1", hy(v("hy_th") - 0.01))]).toEqual(["met", "unmet"]);
    expect([st("D1", hy(v("hy_severe_th"))), st("D1", { hy: pts([...Array(200).fill(3.9), v("hy_severe_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    expect([st("A1", { hy: pts([...Array(200).fill(2), 2 + v("hy_widen_th")]) }), st("A1", { hy: pts([...Array(200).fill(2), 2 + v("hy_widen_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    expect([st("A4", { coreCpiMoM: pts([v("core_cpi_th")]) }), st("A4", { coreCpiMoM: pts([v("core_cpi_th") - 0.06]) })]).toEqual(["met", "unmet"]);
    expect([st("A5", { dgs10: pts(Array(10).fill(v("ust10y_th") + 0.01)) }), st("A5", { dgs10: pts(Array(10).fill(v("ust10y_th"))) })]).toEqual(["met", "unmet"]);
    expect([st("A7", { sahm: pts([v("sahm_th")]), claims4w: pts([1]) }), st("A7", { sahm: pts([v("sahm_th") - 0.01]), claims4w: pts([1]) })]).toEqual(["met", "unmet"]);
    expect([st("A7", { sahm: pts([0]), claims4w: pts([v("claims_th")]) }), st("A7", { sahm: pts([0]), claims4w: pts([v("claims_th") - 1]) })]).toEqual(["met", "unmet"]);
    expect([st("D4", { sahm: pts([v("sahm_severe_th")]) }), st("D4", { sahm: pts([v("sahm_severe_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    expect([st("D5", { nfci: pts([v("nfci_th")]) }), st("D5", { nfci: pts([v("nfci_th") - 0.01]) })]).toEqual(["met", "unmet"]);
    expect([st("R4", { breadth200: pts([v("breadth_th")]) }), st("R4", { breadth200: pts([v("breadth_th") - 0.01]) })]).toEqual(["met", "unmet"]);
  });
});
