/**
 * The deck's data from the person's stored values (deck-3b; team-lead 1019 2, 1022, 1024, 1028; DD 1024, 1028): the day's
 * stage reading (their latest judgment row) with core 11 and the ledger figures it rests on, a watched symbol's daily bars
 * (hub.dailyBars: the cache and the gate as they are, no new fetcher), the levels of their rules (chartLevels, the symbol
 * screen's) and their events. Every number is a figure the code computed; the model names it by id (FA4-9).
 *
 * What has no data is left out of the kinds the model may use: roe-pbr, flows and issue+capture always in 3b (no
 * valuation, no D8 inputs, no capture store), level-chart without a stop or CHART_MIN_BARS bars, timeline without events,
 * signal-board, grid11 and gauges without a stage reading. No file path, font path or error text is ever in it.
 */
import { CORE11_LIMITS, LEVEL_WORD, rsi, sma, type Bar, type ChartLevel, type EscapeStage } from "@pickle/quant";
import type { InvestChartLevel } from "@pickle/protocol";
import type { Core } from "../core.ts";
import { etToEpoch, kstDay, kstToEpochDay, type Market } from "../invest/calendar.ts";
import * as idb from "../invest/db.ts";
import { eventAt, eventHeading, type EventRow } from "../invest/events.ts";
import { dayWords } from "../invest/forecasts.ts";
import { eventRowsAhead } from "../invest/report.ts";
import { INVEST_ERRORS } from "../invest/routes.ts";
import { SOURCE_TABLE, type SourceKey } from "../invest/sources.ts";
import { conditionFigureText, core11ValueText, judgmentBefore, latestJudgment, NEEDS, type InputKey, type Judged } from "../invest/stages.ts";
import { CHART_MIN_BARS, chartAria, chartLevels } from "../invest/symbol.ts";
import { shortDay } from "./render";
import { deck4aData, deck4aKinds, deck4aOn, withBarsAndIcons } from "./series";
import { symbolTopic, talkFor, TALK_ROWS_MIN } from "../invest/xposts.ts";
import { deckStages, headPhrase } from "./stages";
import type { DeckData, DeckEvent, DeckFigure, DeckKind, DeckSource, Grade } from "./types";
import { TIMELINE_EVENTS } from "./validate";

export type DeckRequestKind = "daily" | "symbol";

/** DD 1020: no stage reading for a daily deck (sources off, or before the first reading) */
export const NO_DATA_DAILY = "시장 단계 판정이 없어서 심층판을 만들 수 없어요.";
/** DD 1020: a watched symbol without daily bars; the symbol as the deck's name writes it */
export const noDataSymbol = (symbol: string) => `${symbol} 일봉이 없어서 심층판을 만들 수 없어요.`;

/** the kinds every deck may use; the rest come with their data */
const BASE_KINDS: readonly DeckKind[] = ["hero", "numbers3", "table", "scenarios", "risks", "if-then", "appendix", "sources", "disclaimer"];
/** a daily deck's charts: the watched symbols with a stop, at most this many (deckData's 12 KB) */
export const DAILY_CHARTS_MAX = 3;
/** the bars a level chart keeps: DECK_CHART's 60 days and the 199 before them for the 200-day average */
export const CHART_BARS_KEPT = 260;

export interface Snapshot {
  data: DeckData;
  /** the slide kinds the model may use with this data */
  kinds: DeckKind[];
  /** the deck's name and its as-of day (the data's: the foot's 기준) */
  name: string;
  asOfDay: string;
  /** the card's foot: 기준 11월 27일 08:00 · FRED · Yahoo(지연 시세) */
  foot: string;
  /** the charts' symbols (level-chart's `symbol`) */
  charts: string[];
  /** a symbol deck's symbol, as its name writes it */
  symbol?: string;
  /**
   * snap-x-search (DD 1051 2): each talk post's snippet as the search gave it, for the model's menu only (untrusted data:
   * nothing in it is followed); never stored with the deck nor drawn
   */
  talkTexts?: Record<string, string>;
}

export type SnapshotResult = { ok: true; snap: Snapshot } | { ok: false; code: "not_watched" | "deck_no_data"; sentence: string };

const hm = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(11, 16);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** where the deck's sources are described: the public ones by their table name, the person's own by the app */
const PUBLIC: Readonly<Record<SourceKey, { title: string; publisher: string; url: string }>> = {
  toss: { title: "시세·일봉·투자자별 매매", publisher: "토스증권", url: "tossinvest.com" },
  yahoo: { title: "지연 시세·일봉", publisher: "Yahoo Finance", url: "finance.yahoo.com" },
  fred: { title: "미국 경제 시계열", publisher: "세인트루이스 연방준비은행", url: "fred.stlouisfed.org" },
  fedreg: { title: "연방관보", publisher: "미국 연방관보", url: "federalregister.gov" },
  fomc: { title: "통화정책 발표", publisher: "미국 연방준비제도", url: "federalreserve.gov" },
  bls: { title: "고용·물가 통계", publisher: "미국 노동통계국", url: "bls.gov" },
  bea: { title: "국민계정 통계", publisher: "미국 경제분석국", url: "bea.gov" },
  bok: { title: "경제 통계", publisher: "한국은행", url: "bok.or.kr" },
};
const GRADES_ORDER: readonly Grade[] = ["A", "B+", "B", "C"];
const gradeOf = (g: string): Grade => (GRADES_ORDER as readonly string[]).includes(g) ? (g as Grade) : "B";
const weaker = (a: Grade, b: Grade): Grade => (GRADES_ORDER.indexOf(a) >= GRADES_ORDER.indexOf(b) ? a : b);

/** the deck's sources as figures come to name them: one key per source, its date the newest day used */
class Sources {
  readonly map: Record<string, DeckSource> = {};
  private ledgers = 0;
  private byName = new Map<string, string>();

  /** a source the judgment's basis names (FRED, Yahoo(지연 시세), a ledger figure's sources) */
  named(name: string, grade: string, day: string): string {
    const known = (Object.keys(SOURCE_TABLE) as SourceKey[]).find((k) => SOURCE_TABLE[k].name === name);
    if (known) return this.public(known, day);
    let key = this.byName.get(name);
    if (!key) {
      key = `ledger${++this.ledgers}`;
      this.byName.set(name, key);
      this.map[key] = { name, title: "지표 원장 값", publisher: name, date: day, url: "모시 앱 · 지표 원장", grade: gradeOf(grade) };
    }
    return this.touch(key, day, gradeOf(grade));
  }

  public(k: SourceKey, day: string): string {
    if (!this.map[k]) this.map[k] = { name: SOURCE_TABLE[k].name, ...PUBLIC[k], date: day, grade: SOURCE_TABLE[k].grade };
    return this.touch(k, day);
  }

  /** the app's own: the stage rules (thresholds, counts), the person's rules (levels), their events */
  own(key: "rule" | "mine" | "events", day: string, grade: Grade = "A"): string {
    const t = { rule: ["판정 규칙", "탈출·회복·11지표 판정 규칙"], mine: ["내 규칙", "감시 종목 가격 규칙"], events: ["투자 일정", "다가오는 투자 일정"] }[key];
    if (!this.map[key]) this.map[key] = { name: t[0]!, title: t[1]!, publisher: "모시", date: day, url: "모시 앱", grade };
    return this.touch(key, day, grade);
  }

  private touch(key: string, day: string, grade?: Grade): string {
    const s = this.map[key]!;
    if (day > s.date) s.date = day;
    if (grade) s.grade = weaker(s.grade, grade);
    return key;
  }
}

/** the report's foot rule (DD 0828 5): three sources named, else two and 외 N곳 */
const sourceList = (names: string[]) => (names.length > 3 ? `${names.slice(0, 2).join(" · ")} 외 ${names.length - 2}곳` : names.join(" · "));

// ───────────── the day's stage reading ─────────────

/**
 * core 11's basis words: what each row is judged against, from CORE11_LIMITS (DD 0059 §1-4's grid). DD 1856, team-lead
 * 1857: each fits beside the widest as-of of the year (163.8 px), so grid11 never cuts one (5: base + risk, one digit)
 */
const L = CORE11_LIMITS;
export const GRID_BASIS: Readonly<Record<number, string>> = {
  1: `${L.dgs10}% 넘으면 위험`,
  2: `${L.policyGap}보다 크면 위험`,
  3: `최저+${L.hy.risk}%p 이상 위험`,
  4: `1개월 ${L.yen.risk}% 이상 위험`,
  5: `${(L.unrate.base + L.unrate.risk).toFixed(1)}% 이상 위험`,
  6: `3개월 −${Math.abs(L.eps)}% 미만 위험`,
  7: `${L.breadth}% 미만 위험`,
  8: "M7 전체 하향 시 위험",
  9: "대규모 순매도 지속 주의",
  10: `전월비 ${L.cpi.risk}% 이상 위험`,
  11: `회사별 ${L.capex}% 미만 위험`,
};

/**
 * the figures' names as the app writes them (DD 1309-b 3, team-lead 1309): the 11 indicators' cells (quant's risk11),
 * the 투자 screen's condition lines (invest/stages.ts CONDITION_TEXT, figureText; A6's 내년, DD 1335) and its group and state words (악화
 * 신호, 충족, 확인 불가). No name holds a rule's number, so the model can copy one past lintModelText (a tenor, a window,
 * S&P500 and 11지표 pass it); the deck test holds both
 */
export const FIGURE_NAMES: Readonly<Record<string, string>> = {
  vix: "VIX",
  hy: "하이일드 스프레드",
  hy_from_low: "하이일드 스프레드 6개월 최저 대비",
  spx: "S&P500",
  spx_ma200: "S&P500 200일선",
  spx_ma50: "S&P500 50일선",
  spx_dev200: "S&P500 200일선 대비",
  core_cpi_mom: "근원 CPI 전월 대비",
  ust10y: "미국 10년물 금리",
  capex_below20: "내년 설비투자 증가율 기준 미만 빅테크",
  sahm: "삼의 법칙",
  claims4w: "실업수당 4주 평균",
  kospi: "코스피",
  kospi_ma200: "코스피 200일선",
  usdkrw_1m: "원/달러 1개월 변화",
  nfci: "NFCI",
  breadth: "S&P500 시장 폭",
  ust2y: "2년물 금리",
  fed_upper: "기준금리 상단",
  foreign_buy_run: "외국인 연속 순매수",
  foreign_sell_run: "외국인 연속 순매도",
  foreign_20d: "외국인 코스피 순매매 20일 누적",
  yen_1m: "엔화 절상률(엔캐리)",
  unrate: "미국 실업률",
  core_risk: "11지표 중 위험",
  core_caution: "11지표 중 주의",
  core_normal: "11지표 중 정상",
  core_unknown: "11지표 중 확인 불가",
  worse_met: "악화 신호 충족",
  severe_met: "심각 신호 충족",
  recover_met: "회복 신호 충족",
};

/**
 * the stage rules' thresholds as figures (risks' thresholdRef): quant's conditions use these numbers; the deck test
 * holds each one against quant's own status at the boundary. Each is named for its indicator and the signal group whose
 * rule holds it (DD 1309-b 3), and is the only kind of figure a risk's thresholdRef takes (role, DD 1309-b 4); `of` is the
 * figure it measures (quant's input for the rule: hy_widen_th the widening from the 6-month low, capex_th the count of
 * companies under it), and a risk pairs its ref with a threshold of that ref (team-lead 1443 b)
 */
// deck-3c (team-lead 1852 I, 1857; DD 1856): each line's signal side, and strict for a > or < rule (A5, core 7, A6)
export const THRESHOLDS: Readonly<Record<string, Omit<DeckFigure, "asOf" | "source">>> = {
  vix_th: { value: 25, format: "index", digits: 0, name: "VIX 악화 신호 기준", role: "threshold", of: "vix", signalSide: "above" },
  vix_severe_th: { value: 30, format: "index", digits: 0, name: "VIX 심각 신호 기준", role: "threshold", of: "vix", signalSide: "above" },
  hy_th: { value: 3.5, format: "spread", digits: 1, name: "하이일드 스프레드 악화 신호 기준", role: "threshold", of: "hy", signalSide: "above" },
  hy_severe_th: { value: 4, format: "spread", digits: 1, name: "하이일드 스프레드 심각 신호 기준", role: "threshold", of: "hy", signalSide: "above" },
  hy_widen_th: { value: 1, format: "spread", digits: 1, name: "6개월 최저 대비 악화 신호 기준", role: "threshold", of: "hy_from_low", signalSide: "above" },
  ust10y_th: { value: L.dgs10, format: "rate", digits: 1, name: "미국 10년물 금리 악화 신호 기준", role: "threshold", of: "ust10y", signalSide: "above", strict: true },
  core_cpi_th: { value: L.cpi.risk, format: "rate", digits: 1, name: "근원 CPI 악화 신호 기준", role: "threshold", of: "core_cpi_mom", signalSide: "above" },
  sahm_th: { value: 0.3, format: "index", digits: 1, name: "삼의 법칙 악화 신호 기준", role: "threshold", of: "sahm", signalSide: "above" },
  sahm_severe_th: { value: 0.5, format: "index", digits: 1, name: "삼의 법칙 심각 신호 기준", role: "threshold", of: "sahm", signalSide: "above" },
  claims_th: { value: 250_000, format: "count", unit: "건", name: "실업수당 4주 평균 악화 신호 기준", role: "threshold", of: "claims4w", signalSide: "above" },
  nfci_th: { value: 0, format: "index", digits: 2, name: "NFCI 심각 신호 기준", role: "threshold", of: "nfci", signalSide: "above" },
  breadth_th: { value: L.breadth, format: "rate", digits: 0, name: "S&P500 시장 폭 기준", role: "threshold", of: "breadth", signalSide: "below", strict: true },
  spx_dev_th: { value: -5, format: "pct", digits: 0, name: "S&P500 200일선 대비 심각 신호 기준", role: "threshold", of: "spx_dev200", signalSide: "below" },
  usdkrw_th: { value: 5, format: "pct", digits: 0, name: "원/달러 1개월 변화 악화 신호 기준", role: "threshold", of: "usdkrw_1m", signalSide: "above" },
  capex_th: { value: L.capex, format: "rate", digits: 0, name: "내년 설비투자 증가율 기준", role: "threshold", of: "capex_below20", signalSide: "below", strict: true },
};

type Fig = Record<string, unknown>;

interface MarketPart {
  figures: Record<string, DeckFigure>;
  words: Record<string, string>;
  stages: NonNullable<DeckData["stages"]>;
  core11: NonNullable<DeckData["core11"]>;
  asOf: number;
  day: string;
  /** the reading's source names, for the foot */
  names: string[];
  /** deck-4a: when the reading was read (its cache keys), its escape stage (hero's icon), its met A and D conditions */
  at: number;
  escape: EscapeStage;
  met: string[];
}

function marketPart(core: Core, userId: string, src: Sources): MarketPart | null {
  if (!core.cfg.invest.sources) return null;
  const row = latestJudgment(core, userId);
  if (!row) return null;
  const j = JSON.parse(row.json) as Judged;
  const figures: Record<string, DeckFigure> = {};
  const cond = new Map([...j.a, ...j.d, ...j.r].map((c) => [c.id, c]));
  const keyOf = (k: InputKey): string | null => {
    const b = j.basis[k];
    return b ? src.named(b.source, b.grade, b.asOf) : null;
  };
  const put = (id: string, value: unknown, input: InputKey, f: Omit<DeckFigure, "value" | "asOf" | "source">) => {
    const b = j.basis[input];
    if (!isNum(value) || !b) return;
    figures[id] = { value, ...f, asOf: b.asOf, source: keyOf(input)!, ...(FIGURE_NAMES[id] ? { name: FIGURE_NAMES[id] } : {}) };
  };
  const cf = (id: string): Fig => (cond.get(id)?.figures ?? {}) as Fig;
  put("vix", cf("A2").vix, "vix", { format: "index", digits: 2 });
  put("hy", cf("A1").hy, "hy", { format: "spread", digits: 2 });
  put("hy_from_low", cf("A1").fromLow, "hy", { format: "pp", digits: 2 });
  put("spx", cf("A3").close, "spx", { format: "index", digits: 2 });
  put("spx_ma200", cf("A3").ma200, "spx", { format: "index", digits: 2, of: "spx" });
  // 3c-4a (agent-runtime 0831 4): the 50-day line is the index's line, as its 200-day line is (B2-pair, B2-mixed, B2-relation)
  put("spx_ma50", cf("D3").ma50, "spx", { format: "index", digits: 2, of: "spx" });
  put("spx_dev200", cf("D3").dev200, "spx", { format: "pct", digits: 2 });
  put("core_cpi_mom", cf("A4").mom, "coreCpiMoM", { format: "rate", digits: 1 });
  put("ust10y", cf("A5").dgs10, "dgs10", { format: "rate", digits: 2 });
  put("capex_below20", cf("A6").below20, "capex", { format: "count", unit: "곳" });
  put("sahm", cf("A7").sahm, "sahm", { format: "index", digits: 2 });
  put("claims4w", cf("A7").claims4w, "claims4w", { format: "count", unit: "건" });
  put("kospi", cf("A8").kospi, "kospi", { format: "index", digits: 2 });
  put("kospi_ma200", cf("A8").ma200, "kospi", { format: "index", digits: 2, of: "kospi" });
  put("usdkrw_1m", cf("A8").usdkrw1m, "usdkrw", { format: "pct", digits: 1 });
  put("nfci", cf("D5").nfci, "nfci", { format: "index", digits: 2 });
  put("breadth", cf("R4").breadth, "breadth200", { format: "rate", digits: 1 });
  put("ust2y", cf("R5").dgs2, "dgs2", { format: "rate", digits: 2 });
  // DD 0905 3: the upper bound is the line 2년물 is read against (core 2: 2년물 − 기준금리 상단), as a threshold is its reading's
  put("fed_upper", cf("R5").fedUpper, "fedUpper", { format: "rate", digits: 2, of: "ust2y" });
  const r6 = cf("R6");
  if (isNum(r6.foreignBuyRun) && r6.foreignBuyRun > 0) put("foreign_buy_run", r6.foreignBuyRun, "foreignKospi", { format: "count", unit: "거래일" });
  if (isNum(r6.foreignSellRun) && r6.foreignSellRun > 0) put("foreign_sell_run", r6.foreignSellRun, "foreignKospi", { format: "count", unit: "거래일" });
  const item = (no: number) => j.core.items.find((x) => x.no === no);
  put("foreign_20d", (item(9)?.extras as Fig | undefined)?.sum20, "foreignKospi", { format: "count", unit: "억원" });
  put("yen_1m", item(4)?.value, "usdjpy", { format: "pct", digits: 1 });
  put("unrate", item(5)?.value, "unrate", { format: "rate", digits: 1 });

  // the counts and the thresholds are the rules' own
  const rule = src.own("rule", row.day);
  const count = (id: string, n: number) => (figures[id] = { value: n, format: "count", unit: "개", asOf: row.day, source: rule, name: FIGURE_NAMES[id]! });
  for (const s of ["risk", "caution", "normal", "unknown"] as const) count(`core_${s}`, j.core.items.filter((x) => x.signal === s).length);
  count("worse_met", j.a.filter((c) => c.status === "met").length);
  count("severe_met", j.d.filter((c) => c.status === "met").length);
  count("recover_met", j.r.filter((c) => c.status === "met").length);
  for (const [id, f] of Object.entries(THRESHOLDS)) figures[id] = { ...f, asOf: row.day, source: rule };
  // a line pairs only with a figure the menu has (team-lead 1456: breadth_th and capex_th when breadth, capex_below20 are)
  for (const [id, f] of Object.entries(figures)) {
    if (!f.of || figures[f.of]) continue;
    const { of: _gone, ...kept } = f;
    figures[id] = kept;
  }

  // the stage cell: the 투자 screen's heads, gauges and next lines; each condition's figures only when an input is here
  const used = new Set<string>([rule]);
  for (const k of Object.keys(j.basis)) {
    const key = keyOf(k as InputKey);
    if (key) used.add(key);
  }
  const values: Record<string, string> = {};
  for (const c of cond.values()) if ((NEEDS[c.id] ?? []).some((k) => j.basis[k])) values[c.id] = conditionFigureText(c.id, c.figures as Parameters<typeof conditionFigureText>[1]);
  const prev = judgmentBefore(core, userId, row.day);
  const stages = deckStages(j, {
    values,
    ...(prev ? { before: JSON.parse(prev.json) as Judged } : {}),
    sources: [...used],
    missing: (k) => j.missing[k] ?? null,
  });
  const words = { escape_label: headPhrase(stages.escape.head), recovery_label: headPhrase(stages.recovery.head) };
  const core11: NonNullable<DeckData["core11"]> = {
    items: j.core.items.map((it) => {
      const v = core11ValueText(it);
      return { no: it.no, name: it.name, signal: it.signal, value: v ?? "확인 불가", basis: GRID_BASIS[it.no] ?? "", asOf: v != null && it.asOf ? `${shortDay(it.asOf)} 기준` : "자료 없음" };
    }),
    sources: [...used],
  };
  const names = [...new Set(Object.values(j.basis).map((b) => b?.source).filter((s): s is string => !!s))];
  const met = [...j.a, ...j.d].filter((c) => c.status === "met").map((c) => c.id);
  return { figures, words, stages, core11, asOf: row.at, day: row.day, names, at: row.at, escape: j.escape, met };
}

// ───────────── a watched symbol ─────────────

/** a symbol's figure ids: soxl_close, 005930_stop */
export const symbolPrefix = (symbol: string) => symbol.toLowerCase().replace(/[^a-z0-9]/g, "_");

interface SymbolPart {
  figures: Record<string, DeckFigure>;
  chart: NonNullable<DeckData["charts"]>[string] | null;
  day: string;
  asOf: number;
  sourceName: string;
}

const LEVEL_IDS: Readonly<Record<InvestChartLevel["kind"], string>> = {
  stop: "stop",
  invalidate: "invalidate",
  target1: "target1",
  target2: "target2",
  target3: "target3",
  alert: "alert",
  buyZone: "buyzone",
  resistance: "resistance",
  support: "support",
};

/** a watched symbol's figure names: the chart's level words (LEVEL_WORD) and the symbol screen's (종가, 전일 대비, RSI) */
const SYMBOL_NAMES: Readonly<Record<string, string>> = {
  close: "종가",
  chg1d: "전일 대비",
  chg20d: "20거래일 변화",
  ma20: "20일선",
  ma60: "60일선",
  ma200: "200일선",
  rsi14: "RSI",
  hi60: "60거래일 고가",
  lo60: "60거래일 저가",
  buyzone_hi: "매수 검토 위쪽",
  stop_gap: "손절까지",
  ...Object.fromEntries((Object.keys(LEVEL_IDS) as InvestChartLevel["kind"][]).map((k) => [LEVEL_IDS[k], LEVEL_WORD[k]])),
};

/** the name a symbol goes by in the deck: a US ticker, a KR company's name (its code would read as a number) */
export const symbolLabel = (w: Pick<idb.WatchRow, "symbol" | "market" | "name">) => (w.market === "US" ? w.symbol : w.name || w.symbol);

async function symbolPart(core: Core, userId: string, w: idb.WatchRow, src: Sources): Promise<SymbolPart | null> {
  const hub = core.invest;
  const got = (await hub.hasSource(userId)) ? await hub.dailyBars(w.symbol, w.market, userId) : null;
  const bars: Bar[] = got?.bars.filter((b) => isNum(b.c)) ?? [];
  if (!got || !bars.length) return null;
  const last = bars.at(-1)!;
  const day = last.t;
  const key = src.public(got.source, day);
  const p = symbolPrefix(w.symbol);
  const money: Pick<DeckFigure, "format" | "digits"> = w.market === "US" ? { format: "usd" } : { format: "krw" };
  const figures: Record<string, DeckFigure> = {};
  const label = symbolLabel(w);
  const put = (id: string, value: unknown, f: Omit<DeckFigure, "value" | "asOf" | "source">, source = key) => {
    if (isNum(value)) figures[`${p}_${id}`] = { value, ...f, asOf: day, source, ...(SYMBOL_NAMES[id] ? { name: `${label} ${SYMBOL_NAMES[id]}` } : {}) };
  };
  const closes = bars.map((b) => b.c);
  const change = (back: number) => (closes.length > back ? (last.c / closes[closes.length - 1 - back]! - 1) * 100 : null);
  put("close", last.c, money);
  put("chg1d", change(1), { format: "pct", digits: 2 });
  put("chg20d", change(20), { format: "pct", digits: 1 });
  for (const n of [20, 60, 200]) put(`ma${n}`, sma(closes, n).at(-1), money);
  put("rsi14", rsi(closes, 14).at(-1), { format: "index", digits: 0 });
  if (bars.length >= 60) {
    const win = bars.slice(-60);
    put("hi60", Math.max(...win.map((b) => b.h)), money);
    put("lo60", Math.min(...win.map((b) => b.l)), money);
  }
  // the levels the symbol screen draws (DD 1024: the same chartLevels, nothing added or left out)
  const levels = chartLevels(w.market, idb.rules(core.db, userId, w.symbol));
  const mine = levels.length ? src.own("mine", day) : null;
  for (const l of levels) {
    const id = LEVEL_IDS[l.kind];
    if (figures[`${p}_${id}`]) continue; // the first of a kind (LEVEL_ORDER)
    // DD 1612: a stop is its symbol's line (if-then's if and a risk may hold the close to it)
    put(id, l.price, l.kind === "stop" ? { ...money, of: `${p}_close`, signalSide: "below" } : money, mine!);
    if (l.kind === "buyZone") put("buyzone_hi", l.hi, money, mine!);
  }
  const stop = levels.find((l) => l.kind === "stop");
  if (stop) put("stop_gap", (stop.price / last.c - 1) * 100, { format: "gap", digits: 1 }, mine!);

  const asOf = w.market === "US" ? etToEpoch(day, 16, 0) : kstToEpochDay(day, 15, 30);
  const sourceName = SOURCE_TABLE[got.source].name;
  // the chart: a stop to draw from (DD 1024, 3b only) and enough bars (the symbol screen's minimum)
  let chart: SymbolPart["chart"] = null;
  if (stop && bars.length >= CHART_MIN_BARS) {
    const kept = bars.slice(-CHART_BARS_KEPT);
    chart = {
      input: {
        bars: kept,
        levels: levels.map((l): ChartLevel => ({ kind: l.kind, price: l.price, ...(l.hi != null ? { hi: l.hi } : {}) })),
        summary: chartAria(w.market as Market, kept, levels),
        unit: w.market === "US" ? "단위 달러" : "단위 원",
        asOf: `${dayWords(day, asOf)} 종가`,
        source: sourceName,
        digits: w.market === "US" ? 2 : 0,
        currency: w.market === "US" ? "USD" : "KRW",
      },
      sources: [key, mine!],
    };
  }
  return { figures, chart, day, asOf, sourceName };
}

// ───────────── events ─────────────

function eventsPart(core: Core, userId: string, src: Sources, now: number, symbol?: string): DeckData["events"] | null {
  const today = kstDay(now);
  const rows = eventRowsAhead(core, userId, now).filter((r: EventRow) => r.day >= today && (!symbol || r.symbol === symbol));
  const list = rows.slice(0, TIMELINE_EVENTS);
  if (!list.length) return null;
  const grade = list.map((r) => gradeOf(r.confidence)).reduce(weaker);
  const key = src.own("events", today, grade);
  const iso = (ms: number) => `${new Date(ms + 9 * 3_600_000).toISOString().slice(0, 19)}+09:00`;
  const out: DeckEvent[] = list.map((r) => {
    const at = eventAt(r);
    return { at: at != null ? iso(at) : `${r.day}T00:00:00+09:00`, title: eventHeading(r), consensus: null, bull: null, bear: null };
  });
  return { list: out, asOf: `${dayWords(today, now)} 기준`, source: "투자 일정", sources: [key] };
}

// ───────────── the snapshot ─────────────

/**
 * The deck's data for `kind` at `now`, or why there is none: a symbol not watched (`not_watched`, the invest screen's
 * sentence); no stage reading for a daily deck, or no daily bars for a watched symbol (`deck_no_data`, DD 1020).
 */
export async function deckSnapshot(core: Core, userId: string, kind: DeckRequestKind, symbol: string | undefined, now: number): Promise<SnapshotResult> {
  const src = new Sources();
  const kinds = new Set<DeckKind>(BASE_KINDS);
  if (kind === "symbol") {
    const sym = (symbol ?? "").trim().toUpperCase();
    const w = sym ? idb.watchRow(core.db, userId, sym) : null;
    if (!w) return { ok: false, code: "not_watched", sentence: INVEST_ERRORS.not_watched };
    const s = await symbolPart(core, userId, w, src);
    if (!s) return { ok: false, code: "deck_no_data", sentence: noDataSymbol(w.symbol) };
    const m = marketPart(core, userId, src);
    const ev = eventsPart(core, userId, src, now, w.symbol);
    if (m) for (const k of ["signal-board", "grid11", "gauges"] as const) kinds.add(k);
    if (s.chart) kinds.add("level-chart");
    if (ev) kinds.add("timeline");
    const name = `${dayWords(s.day, now)} ${w.symbol} 심층판`;
    // deck-4a-1 (agent-runtime 1800, DD 1814): the bars and icons, series and market rows from the reading's own reads
    const figures = withBarsAndIcons({ ...(m?.figures ?? {}), ...s.figures }, [symbolPrefix(w.symbol)], m?.met ?? []);
    const four = deck4aData(core, { figures, reading: m ? { at: m.at, day: m.day, escape: m.escape } : null, generatedAt: now, now, keyOf: (k, day) => src.public(k, day) });
    if (deck4aOn(core)) for (const k of deck4aKinds(figures, four)) kinds.add(k);
    // snap-x-search (DD 1051 2): the symbol's own topic's posts, two or more
    const topic = symbolTopic(w)?.topic;
    const talk = topic ? talkFor(core, userId, s.asOf, now, { only: [topic] }) : { posts: {}, texts: {} };
    const talked = Object.keys(talk.posts).length >= TALK_ROWS_MIN;
    if (talked) kinds.add("talk");
    const data: DeckData = {
      title: name,
      asOf: s.asOf,
      generatedAt: now,
      figures,
      ...(m ? { words: m.words, stages: m.stages, core11: m.core11 } : {}),
      sources: src.map,
      captures: {},
      ...(s.chart ? { charts: { [w.symbol]: s.chart } } : {}),
      ...(ev ? { events: ev } : {}),
      ...four,
      ...(talked ? { talk: talk.posts } : {}),
    };
    const names = [s.sourceName, ...(m?.names ?? []).filter((n) => n !== s.sourceName)];
    return { ok: true, snap: { data, kinds: ordered(kinds), name, asOfDay: s.day, foot: `기준 ${dayWords(s.day, now)} 종가 · ${sourceList(names)}`, charts: s.chart ? [w.symbol] : [], symbol: w.symbol, ...(talked ? { talkTexts: talk.texts } : {}) } };
  }

  const m = marketPart(core, userId, src);
  if (!m) return { ok: false, code: "deck_no_data", sentence: NO_DATA_DAILY };
  for (const k of ["signal-board", "grid11", "gauges"] as const) kinds.add(k);
  const figures = { ...m.figures };
  const charts: NonNullable<DeckData["charts"]> = {};
  // the watched symbols with a stop (their charts) in the watch list's order, at most DAILY_CHARTS_MAX
  for (const w of idb.watchlist(core.db, userId)) {
    if (Object.keys(charts).length >= DAILY_CHARTS_MAX) break;
    if (!chartLevels(w.market, idb.rules(core.db, userId, w.symbol)).some((l) => l.kind === "stop")) continue;
    const s = await symbolPart(core, userId, w, src);
    if (!s?.chart) continue;
    charts[w.symbol] = s.chart;
    const p = symbolPrefix(w.symbol);
    for (const id of ["close", "chg1d", "stop", "stop_gap"]) if (s.figures[`${p}_${id}`]) figures[`${p}_${id}`] = s.figures[`${p}_${id}`]!;
  }
  const ev = eventsPart(core, userId, src, now);
  if (Object.keys(charts).length) kinds.add("level-chart");
  if (ev) kinds.add("timeline");
  const name = `${dayWords(m.day, now)} 일일 심층판`;
  const drawn = withBarsAndIcons(figures, Object.keys(charts).map(symbolPrefix), m.met);
  const four = deck4aData(core, { figures: drawn, reading: { at: m.at, day: m.day, escape: m.escape }, generatedAt: now, now, keyOf: (k, day) => src.public(k, day) });
  if (deck4aOn(core)) for (const k of deck4aKinds(drawn, four)) kinds.add(k);
  // snap-x-search (DD 1051 2): the person's topics' posts, two or more
  const talk = talkFor(core, userId, m.asOf, now);
  const talked = Object.keys(talk.posts).length >= TALK_ROWS_MIN;
  if (talked) kinds.add("talk");
  const data: DeckData = {
    title: name,
    asOf: m.asOf,
    generatedAt: now,
    figures: drawn,
    words: m.words,
    sources: src.map,
    captures: {},
    core11: m.core11,
    stages: m.stages,
    ...(Object.keys(charts).length ? { charts } : {}),
    ...(ev ? { events: ev } : {}),
    ...four,
    ...(talked ? { talk: talk.posts } : {}),
  };
  return { ok: true, snap: { data, kinds: ordered(kinds), name, asOfDay: m.day, foot: `기준 ${dayWords(m.day, now)} ${hm(m.asOf)} · ${sourceList(m.names)}`, charts: Object.keys(charts), ...(talked ? { talkTexts: talk.texts } : {}) } };
}

/** the kinds in the schema's order (DECK_KINDS) */
const KIND_ORDER: readonly DeckKind[] = ["hero", "numbers3", "signal-board", "issue+capture", "table", "grid11", "gauges", "roe-pbr", "flows", "level-chart", "scenarios", "timeline", "risks", "if-then", "appendix", "sources", "disclaimer", "stat-cards", "line-threshold", "market-table", "talk"];
const ordered = (s: Set<DeckKind>) => KIND_ORDER.filter((k) => s.has(k));
