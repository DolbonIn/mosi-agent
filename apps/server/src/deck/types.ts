/**
 * The deck generator's two inputs (PLAN §3-C, DD 1935 §5, DD 0059 §6). The model writes only the slide JSON (`DeckSpec`):
 * words, and in place of every number a figure id in braces (`{vix}`). The server holds the figures and every chart's
 * data (`DeckData`), computed by code, each figure with its as of and source. The generator checks the JSON, fills the
 * ids with the §0-5 formatter and renders the F-A pages; the model never writes a number (A1, FA4 #9).
 */
import type { FlowChartInput, Grid11Item, LevelChartInput, Signal, TimelineEvent, Tri } from "@pickle/quant";
import type { DeckIcon } from "./icons";

export const DECK_KINDS = [
  "hero",
  "numbers3",
  "signal-board",
  "issue+capture",
  "table",
  "grid11",
  "gauges",
  "roe-pbr",
  "flows",
  "level-chart",
  "scenarios",
  "timeline",
  "risks",
  "if-then",
  "appendix",
  "sources",
  "disclaimer",
  // deck-4a (agent-runtime 1800 2, DD 1814): offered only while DECK4A_DRAWN
  "stat-cards",
  "line-threshold",
  "market-table",
  // snap-x-search (DD 1051 2): offered only while TALK_DRAWN and with PICKLE_INVEST_X=on
  "talk",
] as const;
export type DeckKind = (typeof DECK_KINDS)[number];
/** deck-4a's kinds: the menu offers them, and a deck gets its dividers, only once the renderer draws them (DECK4A_DRAWN) */
export const DECK4A_KINDS: readonly DeckKind[] = ["stat-cards", "line-threshold", "market-table"];
/**
 * deck-4a-2: whether the renderer draws deck-4a — its three kinds, the takeaway band, the dividers and the edition at the
 * head's right. On from deck-4a-3, which draws them (it was off until then, so no deck had a page left blank); the
 * server's deps.deck4a sets it in tests
 */
export const DECK4A_DRAWN = true;
/**
 * snap-x-search (DD 1051 2): whether the renderer draws the talk slide (its rows, the first line under the head, the
 * dashed cells, the foot) and the sources page's lines for its posts. Off until it does: no deck is offered talk, so none
 * has a page left blank; the server's deps.talkDrawn sets it in tests
 */
export const TALK_DRAWN = true;
/** DD 1051 2: the talk slide's kicker and headline are the server's (a C claim never becomes a big title) */
export const TALK_KICKER = "X 검색 · 등급 C";
export const TALK_HEADLINE = "시장에서 도는 말";
/** DD 1051 2: a talk line's characters */
export const TALK_LINE_MAX = 50;
/** DD 1051 2: a talk slide's rows; a deck with fewer posts than the least has no talk slide */
export const TALK_ROWS_MIN = 2;
export const TALK_ROWS_MAX = 4;
/** DD 1051 2 (E6: what was not checked is said first): the line under a talk slide's head, before its rows */
export const TALK_LEAD = "X 검색 결과의 조각만 읽었어요. 원문과 답글은 확인하지 못했고, 판정과 가격에는 쓰지 않았어요.";
/** DD 1051 2: the name a talk slide's foot gives its source (출처: X 검색 결과 · 등급 C · 판정 …) */
export const TALK_SOURCE = "X 검색 결과 · 등급 C";
/** DD 1051 2-3: a post's link as the deck writes it — its id only, never the handle the result's link had */
export const talkLink = (statusId: string): string => `x.com/i/web/status/${statusId}`;
/** DD 1734 3, DD 1955 1: the kinds that may close on a takeaway band (flows' five lines leave it no room) */
export const TAKEAWAY_KINDS: readonly DeckKind[] = ["stat-cards", "numbers3", "line-threshold", "table"];

export type Grade = "A" | "B+" | "B" | "C";
export const GRADES: readonly Grade[] = ["A", "B+", "B", "C"];

// ---- the model's JSON ----

interface SlideBase {
  /** one of the deck's `sections` (the tab it lights); hero and disclaimer have none */
  section?: string;
  /** ≤16 characters */
  kicker: string;
  /** ≤30 characters, two lines at most */
  headline: string;
}

export interface HeroSlide extends SlideBase {
  kind: "hero";
  /** ≤80 characters */
  lead: string;
  /** a part of the headline or the lead, highlighted (형광 #FFE066) */
  highlight?: string;
  /** the hand-drawn red circle around the highlight */
  mark?: boolean;
}
export interface Numbers3Slide extends SlideBase {
  kind: "numbers3";
  /**
   * exactly three: a figure id, its label, a note ≤30. A named figure's label is its name (team-lead 1339): left empty,
   * the server writes it; written, it is the name to the letter. A figure without a name (the fixtures') takes a label ≤10
   */
  items: { ref: string; label?: string; note: string }[];
  /** deck-4a (DD 1734 3) */
  takeaway?: Takeaway;
}
export interface SignalBoardSlide extends SlideBase {
  kind: "signal-board";
  /** ≤40 */
  note: string;
}
export interface CaptureSlide extends SlideBase {
  kind: "issue+capture";
  /** one or two captures from the capture store, each with the model's caption ≤40 */
  captures: { assetId: string; caption: string }[];
  /** two or three cards: a label ≤8 (사실, 반박, 판정), a text ≤50, the grade of what it says */
  points: { label: string; text: string; grade: Grade }[];
}
export interface TableColumn {
  key: string;
  /** ≤10 */
  label: string;
  /** in the header, never in the cells (FA7) */
  unit?: string;
  align?: "left" | "right";
}
export interface TableSlide extends SlideBase {
  kind: "table" | "appendix";
  columns: TableColumn[];
  /** a cell is a figure id in braces or the model's words; table ≤6 rows, appendix ≤10 */
  rows: Record<string, string>[];
  /** the row index drawn in bold on #FFFDF6 */
  highlightRow?: number;
  /** deck-4a (DD 1734 3): a table's, never an appendix's */
  takeaway?: Takeaway;
}
export interface Grid11Slide extends SlideBase {
  kind: "grid11";
}
export interface GaugesSlide extends SlideBase {
  kind: "gauges";
  /** whose conditions the list shows: the escape (A1–A8, D1–D5) or the recovery (R1–R6) conditions */
  focus: "escape" | "recovery";
  /** ≤40 */
  note: string;
}
export interface RoePbrSlide extends SlideBase {
  kind: "roe-pbr";
  /** a key of DeckData.valuation */
  company: string;
  /** two notes ≤40 */
  notes: string[];
}
export interface FlowsSlide extends SlideBase {
  kind: "flows";
  /** a key of DeckData.flows */
  symbol: string;
  /** up to two notes ≤40 */
  notes: string[];
}
export interface LevelChartSlide extends SlideBase {
  kind: "level-chart";
  /** a key of DeckData.charts */
  symbol: string;
  /** ≤40: the chart's annotation, in its caption row */
  note: string;
}
export interface ScenariosSlide extends SlideBase {
  kind: "scenarios";
  /** exactly three: a name ≤12, a probability only when a model or backtest gives one (E4-3), up to three triggers ≤30,
   * the expected move (an estimate) */
  cols: { name: string; probRef?: string; triggers: string[]; amplitudeRef?: string }[];
}
export interface TimelineSlide extends SlideBase {
  kind: "timeline";
}
export interface RisksSlide extends SlideBase {
  kind: "risks";
  /** three to five (B-2: at least three ways to be wrong): the condition ≤40, the figure now and its threshold */
  items: { text: string; ref: string; thresholdRef: string }[];
}
export interface IfThenSlide extends SlideBase {
  kind: "if-then";
  /** ≤6 rows: if ≤30, then ≤30 (관찰 and 검토, never a recommendation), basis ≤30 */
  rows: { if: string; then: string; basis: string }[];
}
export interface SourcesSlide extends SlideBase {
  kind: "sources";
}
export interface DisclaimerSlide extends SlideBase {
  kind: "disclaimer";
  /** a playbook-type deck adds FA9's second sentence */
  playbook: boolean;
}

export type Slide =
  | HeroSlide
  | Numbers3Slide
  | SignalBoardSlide
  | CaptureSlide
  | TableSlide
  | Grid11Slide
  | GaugesSlide
  | RoePbrSlide
  | FlowsSlide
  | LevelChartSlide
  | ScenariosSlide
  | TimelineSlide
  | RisksSlide
  | IfThenSlide
  | SourcesSlide
  | DisclaimerSlide
  | StatCardsSlide
  | LineThresholdSlide
  | MarketTableSlide
  | TalkSlide;

// ---- deck-4a's slides (agent-runtime 1800, DD 1734, DD 1814) ----

/** the conclusion band (DD 1734 3): ≤40, and its blue end piece ≤16 that text ends with; no number in em */
export interface Takeaway {
  text: string;
  em?: string;
}
export interface StatCardsSlide extends SlideBase {
  kind: "stat-cards";
  /** exactly three: the big card first (line ≤24), then two small ones (a question ≤28); the server draws number, bar, foot */
  cards: { ref: string; line: string }[];
  takeaway?: Takeaway;
}
export interface LineThresholdSlide extends SlideBase {
  kind: "line-threshold";
  /** one or two: a key of DeckData.series; note ≤60 with one panel, ≤40 each with two (DD 1814 C2) */
  panels: { ref: string; note: string }[];
  takeaway?: Takeaway;
}
/** the ten rows are the server's (DD 1814 B1: not a drawn slide); no takeaway (DD 1955 1) */
export interface MarketTableSlide extends SlideBase {
  kind: "market-table";
}
/**
 * snap-x-search (DD 1051 2): what the deck's X posts say, each a line the model wrote of one post (a key of
 * DeckData.talk), two to four; kicker and headline are the server's (TALK_KICKER, TALK_HEADLINE)
 */
export interface TalkSlide extends SlideBase {
  kind: "talk";
  rows: { id: string; line: string }[];
}
/**
 * the server's own (DD 1814 B3): never in the model's JSON, never counted (24–30, FA4-7); deck/dividers.ts puts it
 * before the first issue+capture and the first level-chart
 */
export interface DividerSlide {
  kind: "divider";
  /** 01, 02: the deck's order */
  no: string;
  /** the tab it lights: the section of the slide after it */
  section?: string;
  title: string;
  line: string;
  icon: DeckIcon;
}
/** a page of the PDF: the model's slide, or a divider the server put before one */
export type DeckPage = Slide | DividerSlide;

export interface DeckSpec {
  /** four to eight tab names, ≤8 characters each */
  sections: string[];
  /** the chat card's three to five lines (FA8-6), one sentence each, ≤60 */
  summary: string[];
  slides: Slide[];
}
/** what the build and the renderer take: the spec with the server's dividers among its slides (deck/dividers.ts, after
 *  the checks); a DeckSpec is one with none */
export type DeckPages = Omit<DeckSpec, "slides"> & { slides: DeckPage[] };

// ---- the server's data ----

export interface DeckSource {
  /** the short name the footers use: FRED, CBOE, 토스증권 */
  name: string;
  title: string;
  publisher: string;
  /** YYYY-MM-DD */
  date: string;
  /** domain/path as shown (no scheme) */
  url: string;
  grade: Grade;
}

/** a figure the server computed; null is 확인 불가 (A1), never 0 */
export interface DeckFigure {
  value: number | null;
  /** pm: an expected move, ±2.0%; spread: a spread's level, 3.76%p (pp is a change, +0.12%p) */
  /** gap: the distance from a close to a level in words, 25.0% 아래 / 3.0% 위 (team-lead 1309: never a minus sign) */
  format: "usd" | "krw" | "index" | "rate" | "pct" | "pp" | "spread" | "count" | "multiple" | "pm" | "gap";
  digits?: number;
  /** count: the unit written after the number (조, 억원, 명) */
  unit?: string;
  /** written 약 …(추정) */
  estimate?: boolean;
  /** YYYY-MM-DD or an ISO time: shown beside the figure when its day differs from the deck's as of */
  asOf: string;
  /** a key of DeckData.sources */
  source: string;
  /** another source's value for the same thing (the data layer marked a conflict): written beside it (B-2) */
  conflict?: { value: number; source: string };
  /** the app's name for it (DD 1309-b 3): the menu gives it, so the deck says what the app says */
  name?: string;
  /** a stage rule's number: only these go in a risk's thresholdRef (DD 1309-b 4) */
  role?: "threshold";
  /**
   * a line's figure: for a threshold or a rule's 200-day line, the id of what it measures, when that figure is in the
   * data; a risk's thresholdRef is a line of its own ref (team-lead 1443 b, 1456)
   */
  of?: string;
  /**
   * deck-3c (team-lead 1852 I, 1857; DD 1856): the side of a line its signal turns on. A threshold and a stop have one, a
   * 200-day line none. The menu gives it; where the reading is now it never gives (no text says a condition's state)
   */
  signalSide?: "above" | "below";
  /** the line itself is off the signal side: a > or < rule (10-year > 5%, breadth < 60%); a ≥ or ≤ rule has none */
  strict?: true;
  /**
   * deck-4a (DD 1814 B2): a big card's bar, from 0 to max — 100 for a share (시장 폭), else max(value, its rule lines) ×
   * 1.25 with a tick at each line (two at most: of three or more the two nearest the value, DD 2018); none when the value
   * or a line is under 0, or the figure has no line
   */
  bar?: { max: number; ticks: number[] };
  /** deck-4a: the 3D icon a big card draws, the code's choice (deck/icons.ts); none for a figure off the table */
  icon?: DeckIcon;
  /**
   * deck-4a (DD 1734 2, MF 1900 B2): the judgment reads it as risk — a figure of a met A or D condition, on the signal side
   * of one of its lines when it has lines (hy 3.2 under 3.5 is not, though A1 is met by the widening). Its big number is red
   */
  risk?: true;
}

/** deck-4a (agent-runtime 1800, DD 1814 C1): a reading over time for line-threshold, as the day's reading read it */
export interface DeckSeries {
  /** [YYYY-MM-DD, value], oldest first, ending at the figure's own day and value: 130 days, 52 weeks or 36 months */
  points: [string, number][];
  cadence: "daily" | "weekly" | "monthly";
  /** the rule lines on it, drawn with a label at the right end (3.5%p(A1)); ref is the threshold figure, when one is it */
  lines: { value: number; label: string; ref?: string }[];
  /** the last point's day */
  asOf: string;
  /** a key of DeckData.sources */
  source: string;
  /** one panel's right column (MF 1900 B3, DD 2013 2): the first point to the last, the server's words (6개월 3.00%p → 3.60%p) */
  path: string;
  /** its second line (DD 2013 1): the distance from the nearest line, no word for above or below (3.5%p(A1)에서 0.10%p) */
  gap: string;
}

/** deck-4a (DD 1734 market-table): one row of the ten, the server's words; change has its sign as a character, no colour */
export interface DeckMarketRow {
  id: string;
  name: string;
  /** 5,906.00 · 4.50% · 3.60%p; null when the day's reading had none (확인 불가) */
  value: string | null;
  /** against the day before: +0.40% · −0.05%p; null without one */
  change: string | null;
  /** the last 60 trading days, oldest first */
  spark: number[];
  asOf: string | null;
  source: string | null;
}

/** a stage as the 투자 screen says it (escapeHead, recoveryHead): 탈출 2단계 and 경계, or 탈출 최소 2단계 and why */
export interface DeckStageHead {
  text: string;
  name?: string;
  pending?: string;
}

export interface DeckCondition {
  id: string;
  rule: string;
  status: Tri;
  /** the figures behind it, formatted by the server: "VIX 24.10", "확인 불가" */
  value: string;
}

export interface DeckCapture {
  /** data:image/png;base64,… or data:image/jpeg;base64,… from the capture store */
  src: string;
  width: number;
  height: number;
  /** 매체 */
  outlet: string;
  /** the account or programme, when there is one */
  account?: string;
  url: string;
  /** epoch ms */
  capturedAt: number;
  grade: Grade;
}

export interface DeckData {
  /** the server names the deck: 11월 27일 일일 심층판 · SOXL 심층판 · 11월 27일 */
  title: string;
  /** the data's as of and the generation time, epoch ms */
  asOf: number;
  generatedAt: number;
  figures: Record<string, DeckFigure>;
  /** the server's phrases the model may name like a figure ({escape_label} → 2단계 경계); a stage or a count is never
   * the model's to write */
  words?: Record<string, string>;
  sources: Record<string, DeckSource>;
  captures: Record<string, DeckCapture>;
  core11?: { items: Grid11Item[]; sources: string[] };
  /** the stage cell, from the day's reading by stages.ts (deckStages): heads, gauges and next lines are the 투자 screen's */
  stages?: {
    escape: { head: DeckStageHead; gauges: { a: { met: number; unknown: number; of: 8 }; d: { met: number; unknown: number; of: 5 } } };
    recovery: { head: DeckStageHead; gauge: { met: number; unknown: number; of: 6 } };
    /**
     * the scenario word, the master prompt A4's judgment: A 닷컴·서브프라임형 · B 2022 금리 인상형 · C 2023년 10월형 상승
     * 전환 · 혼합형/보류 (원문 A4). No code decides it yet, so a deck from stored values has none and signal-board draws no
     * 시나리오 line (team-lead 1028, DD 1028)
     */
    scenario?: string;
    /** what moved since the last report, the 투자 screen's words: "탈출 2 → 3단계" (drawn as the slide's highlighted line) */
    moved?: string;
    conditions: { escape: DeckCondition[]; severe: DeckCondition[]; recovery: DeckCondition[] };
    /** what the next stage up still needs: the app's nextLines, word for word; null when it names none */
    next: { escape: string | null; recovery: string | null };
    /** the condition ids a gauges note may name: the unmet ones of the group its next line counts (A, D or R) */
    noteIds: { escape: string[]; recovery: string[] };
    sources: string[];
  };
  flows?: Record<
    string,
    {
      chart: FlowChartInput;
      /** D7: the short-cover threshold, the server's words and figure */
      threshold: { title: string; formula: string; value: string };
      /** D8: the five criteria */
      criteria: { rule: string; status: Tri; value: string }[];
      sources: string[];
    }
  >;
  charts?: Record<string, { input: LevelChartInput; sources: string[] }>;
  valuation?: Record<
    string,
    {
      /** the methods' figure on one scale: the implied ASP decline per method */
      methods: { name: string; value: number }[];
      unit: string;
      digits: number;
      asOf: string;
      source: string;
      /** the hero figure (a key of figures) and its label */
      heroRef: string;
      heroLabel: string;
      sources: string[];
    }
  >;
  events?: { list: DeckEvent[]; asOf: string; source: string; sources: string[] };
  /** deck-4a: line-threshold's series, by the figure id they draw (vix, hy, ust10y, nfci, claims4w, sahm, core_cpi_mom) */
  series?: Record<string, DeckSeries>;
  /** deck-4a: market-table's ten rows (A15 §2's order), when six or more have a value */
  market?: { rows: DeckMarketRow[] };
  /** deck-4a (DD 1814 B5): the head's edition, the server's words: 12월 1일 18:10 기준 · 12월 1일 아침판 · 12월 1일 미장 전판 */
  edition?: string;
  /** deck-4a (DD 1814 C3): hero's icon by the escape stage — telescope at 1 (관찰), shield-alert from 2 */
  heroIcon?: DeckIcon;
  /**
   * snap-x-search (DD 1051 2): the X posts the talk slide may show, by id (talk_1 …), each T4 · C: the topic chip's
   * words, the table's display name of the account, the time its status id carries (epoch ms) and its id (the link is
   * x.com/i/web/status/<id>). Never the snippet, the result's title or the original link
   */
  talk?: Record<string, DeckTalk>;
}

export interface DeckTalk {
  topic: string;
  account: string;
  at: number;
  statusId: string;
}

/** an event on the timeline: its amplitude is a figure (a key of figures), written as figureText writes any figure */
export type DeckEvent = Omit<TimelineEvent, "amplitude"> & { amplitudeRef?: string };

/** a broken rule: where, which rule (FA4-n, B2-…, schema, limit), and what, in words the model can act on */
export interface DeckFail {
  n?: number;
  kind?: string;
  rule: string;
  what: string;
}

export type { Signal };
