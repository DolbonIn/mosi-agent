/**
 * deck-3b's test world (s1 deck-job.test, s2 invest-report-tool.test): the report test's calm market (synthetic FRED
 * series and Yahoo bars, test/fake-toss.ts) judged by the server, a fake build that draws nothing (no Chrome, no font
 * file), and a 24-slide deck the model could write from the daily menu. Nothing real is called.
 */
import { expect } from "bun:test";
import type { Card, InvestDeckCard } from "@pickle/protocol";
import type { BuildOptions, DeckBuild } from "../src/deck/build.ts";
import type { DeckFont } from "../src/deck/font.ts";
import type { DeckJobs, DeckRefusal } from "../src/deck/job.ts";
import type { DeckData, DeckPages, DeckSpec, Slide } from "../src/deck/types.ts";
import * as idb from "../src/invest/db.ts";
import { settleInvestCards } from "../src/invest/proposals.ts";
import { judgeDay } from "../src/invest/stages.ts";
import { makeInvestUpstream, syntheticBars } from "./fake-toss.ts";
import { makeHarness, type Harness } from "./helpers.ts";

/** every harness a world made; closeWorlds() in afterEach ends their jobs first */
export const harnesses: Harness[] = [];
export async function closeWorlds() {
  while (harnesses.length) {
    const h = harnesses.pop()!;
    await h.app.core.invest.decks.idle();
    await h.close();
  }
}

export const LAST = "2026-11-30";
export const KST = (y: number, mo: number, d: number, hh = 9, mi = 0) => Date.UTC(y, mo - 1, d, hh - 9, mi);
export const EIGHT = KST(2026, 12, 1, 8, 0);
export const FONT_PATH = "/fonts/never-shown/NotoSansKR-VF.ttf";
export const FONT: DeckFont = { ok: true, path: FONT_PATH, family: "Noto Sans KR", wght: [100, 900], bytes: 1 };
/** a picture's bytes (only its first eight are a PNG's: the fake draws nothing) */
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
export const PDF = new TextEncoder().encode("%PDF-1.4 synthetic deck");


export function weekdays(from: string, to = LAST): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
export function months(from: string): string[] {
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
export const csv = (id: string, rows: [string, number | null][]) => `observation_date,${id}\n${rows.map(([t, v]) => `${t},${v ?? ""}`).join("\n")}\n`;

/** the report test's calm market: HY 3.0 → 3.6 on the last day (A1), core CPI +0.3% a month (A4) */
export function calm(): Map<string, string> {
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

export type Build = (spec: DeckPages, data: DeckData, o: BuildOptions) => Promise<DeckBuild>;

/** a build that draws nothing: each slide's progress, then the PDF and slide 1's picture */
export const drawn =
  (o: { step?: () => void } = {}): Build =>
  async (spec, _data, b) => {
    const n = spec.slides.length;
    for (let i = 1; i <= n; i++) {
      o.step?.();
      b.onProgress?.(i, n);
    }
    return { ok: true, pdf: PDF, html: "<!doctype html>", pngs: [PNG, PNG], check: { accepted: true } as never };
  };

export interface World {
  h: Harness;
  up: ReturnType<typeof makeInvestUpstream>;
  decks: DeckJobs;
  /** the build the next job uses */
  build: { next: Build; calls: BuildOptions[] };
  logs: { level: string; event: string; fields?: unknown }[];
  events: Map<string, { type: string; message?: { id: string; cards: Card[] } }[]>;
  person(handle: string): Promise<{ id: string; token: string; threadId: string }>;
}

/** deck4a: deps.deck4a, deck-4a drawn before the renderer draws it (deck-4a-2's tests); x: PICKLE_INVEST_X on (snap-x-search) */
export async function world(o: { sources?: boolean; font?: DeckFont; chrome?: string; judge?: boolean; deck4a?: boolean; x?: boolean } = {}): Promise<World> {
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
    config: { invest: { sources: o.sources ?? true, tossBase: null, outboundIp: null, ...(o.x ? { x: true } : {}) }, deck: { font: o.font ?? FONT, chrome } },
    deps: () => ({
      investFetch: up.fetch,
      ...(o.deck4a !== undefined ? { deck4a: o.deck4a } : {}),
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
export async function judge(w: World) {
  expect(await judgeDay(w.h.app.core, EIGHT)).toBeGreaterThan(0);
}

/** the turn's assistant row holding the card (s2's tool puts it there; here it is written as turns.ts would: settled) */
export function turnRow(w: World, p: { id: string; threadId: string }, card: InvestDeckCard, id = `m_turn_${card.deckId}`): string {
  w.h.db.insertMessage({ id, threadId: p.threadId, role: "assistant", text: "", cards: settleInvestCards(w.h.app.core, p.id, [card as Card]), createdAt: w.h.clock.t });
  return id;
}
export const cardsOf = (w: World, messageId: string) => JSON.parse((w.h.db.sql.query("SELECT cards_json FROM messages WHERE id = $id").get({ id: messageId }) as { cards_json: string }).cards_json) as (InvestDeckCard & { disclaimer?: true })[];
export const deckRow = (w: World, id: string) => w.h.db.sql.query("SELECT * FROM invest_decks WHERE id = $id").get({ id }) as Record<string, unknown>;

export const s = (o: Partial<Slide> & Pick<Slide, "kind">, section?: string): Slide => ({ kicker: "오늘의 시장", headline: "신용 쪽을 먼저 봐요", ...(section ? { section } : {}), ...o }) as Slide;
export const tbl = (kind: "table" | "appendix", section: string, rows: [string, string, string][]): Slide =>
  s({ kind, kicker: kind === "table" ? "지표 표" : "부록 표", headline: "지금 값과 기준선이에요", columns: [{ key: "name", label: "지표" }, { key: "now", label: "지금" }, { key: "line", label: "기준선" }], rows: rows.map(([name, now, line]) => ({ name, now, line })) } as never, section);

/**
 * A deck the model could write from the daily menu: 24 slides of the kinds 3b offers (agent-runtime 1022's example),
 * every number a figure id of the server's.
 */
export function dailySpec(): DeckSpec {
  // deck-3c B2-sections: each section's slides in one run, in the order of sections
  const sections = ["결론", "지표", "금리", "위험", "대응", "부록"];
  const rows: [string, string, string][] = [
    ["VIX", "{vix}", "{vix_th}"],
    ["하이일드", "{hy}", "{hy_th}"],
    ["미국 10년물", "{ust10y}", "{ust10y_th}"],
  ];
  const slides: Slide[] = [
    s({ kind: "hero", kicker: "일일 심층판", headline: "신용 경계가 이어지는 아침이에요", lead: "하이일드 스프레드가 {hy}로 넓어져 {escape_label} 판정이 나왔어요." } as never),
    s({ kind: "numbers3", kicker: "오늘의 결론", headline: "세 숫자가 판정을 정해요", items: [{ ref: "hy", label: "", note: "기준선 위에 있어요" }, { ref: "vix", label: "VIX", note: "기준선 아래에 있어요" }, { ref: "spx_dev200", note: "추세선과의 거리예요" }] } as never, "결론"),
    s({ kind: "signal-board", kicker: "단계 판정", headline: "탈출과 회복을 함께 봐요", note: "단계는 매일 아침 다시 판정해요." } as never, "결론"),
    tbl("table", "지표", rows),
    s({ kind: "grid11", kicker: "핵심 지표", headline: "열한 지표의 신호예요" } as never, "지표"),
    s({ kind: "gauges", kicker: "악화 신호", headline: "악화 신호를 하나씩 봐요", focus: "escape", note: "다음 단계까지 남은 조건이에요." } as never, "지표"),
    tbl("table", "지표", [["근원 CPI", "{core_cpi_mom}", "{core_cpi_th}"], ["삼의 법칙", "{sahm}", "{sahm_th}"]]),
    s({ kind: "numbers3", kicker: "금리", headline: "금리 세 가지를 봐요", items: [{ ref: "ust10y", label: "", note: "기준선 아래예요" }, { ref: "ust2y", label: "", note: "상단과 함께 봐요" }, { ref: "fed_upper", label: "기준금리 상단", note: "연준의 상단이에요" }] } as never, "금리"),
    s({ kind: "risks", kicker: "틀릴 수 있는 곳", headline: "이 판정이 틀릴 세 가지", items: [{ text: "VIX가 기준선을 넘으면 경계가 커져요", ref: "vix", thresholdRef: "vix_th" }, { text: "스프레드가 더 넓어지면 단계가 올라요", ref: "hy", thresholdRef: "hy_severe_th" }, { text: "금리가 기준선을 넘으면 부담이 커져요", ref: "ust10y", thresholdRef: "ust10y_th" }] } as never, "금리"),
    tbl("table", "금리", [["2년물 금리", "{ust2y}", "{fed_upper}"], ["미국 10년물", "{ust10y}", "{ust10y_th}"]]),
    s({ kind: "gauges", kicker: "회복 신호", headline: "회복 신호를 하나씩 봐요", focus: "recovery", note: "회복은 아직 이른 쪽이에요." } as never, "위험"),
    s({ kind: "if-then", kicker: "대응 표", headline: "이렇게 되면 이렇게 봐요", rows: [{ if: "하이일드가 더 넓어지면", then: "현금 비중을 검토해요", basis: "탈출 단계 조건" }, { if: "VIX가 기준선을 넘으면", then: "새 진입 보류를 검토해요", basis: "악화 신호" }] } as never, "위험"),
    tbl("table", "위험", [["NFCI", "{nfci}", "{nfci_th}"], ["VIX", "{vix}", "{vix_severe_th}"]]),
    s({ kind: "numbers3", kicker: "고용과 물가", headline: "고용과 물가를 함께 봐요", items: [{ ref: "core_cpi_mom", label: "", note: "물가 쪽 신호예요" }, { ref: "sahm", label: "", note: "고용 쪽 신호예요" }, { ref: "claims4w", label: "실업수당 4주 평균", note: "주간 고용 신호예요" }] } as never, "위험"),
    s({ kind: "scenarios", kicker: "앞으로", headline: "세 갈래로 나눠 봐요", cols: [{ name: "신용 경계", triggers: ["스프레드가 {hy_severe_th}를 넘어요"] }, { name: "금리 부담", triggers: ["금리가 기준선에 다가가요"] }, { name: "완만한 회복", triggers: ["스프레드가 다시 좁아져요"] }] } as never, "대응"),
    s({ kind: "if-then", kicker: "관찰 표", headline: "지켜볼 것을 정리해요", rows: [{ if: "금리가 오르면", then: "성장주 비중을 검토해요", basis: "금리 기준선" }] } as never, "대응"),
    s({ kind: "risks", kicker: "반대 근거", headline: "판정을 약하게 하는 것", items: [{ text: "물가가 기준선 아래로 내려오면 달라져요", ref: "core_cpi_mom", thresholdRef: "core_cpi_th" }, { text: "삼의 법칙이 기준선을 넘으면 달라져요", ref: "sahm", thresholdRef: "sahm_th" }, { text: "금융 여건이 기준선을 넘으면 달라져요", ref: "nfci", thresholdRef: "nfci_th" }] } as never, "대응"),
    tbl("table", "대응", rows),
    s({ kind: "if-then", kicker: "다음 아침", headline: "내일 아침 다시 볼 것", rows: [{ if: "단계가 바뀌면", then: "규칙을 다시 검토해요", basis: "아침 판정" }] } as never, "대응"),
    tbl("appendix", "부록", rows),
    tbl("appendix", "부록", [["근원 CPI", "{core_cpi_mom}", "{core_cpi_th}"]]),
    tbl("appendix", "부록", [["NFCI", "{nfci}", "{nfci_th}"]]),
    s({ kind: "sources", kicker: "출처", headline: "이 판의 출처예요" } as never, "부록"),
    s({ kind: "disclaimer", kicker: "알려 드려요", headline: "투자 판단은 본인이 해요", playbook: false } as never),
  ];
  return { sections, summary: ["{escape_label} 판정이 나왔어요.", "하이일드 스프레드는 {hy}이고 VIX는 {vix}예요.", "미 10년물 금리는 {ust10y}예요."], slides };
}

export const isRefusal = (x: unknown): x is DeckRefusal => !!x && (x as { ok?: boolean }).ok === false;
