/**
 * The deck generator's two inputs (PLAN §3-C, DD 1935 §5, DD 0059 §6). The model writes only the slide JSON (`DeckSpec`):
 * words, and in place of every number a figure id in braces (`{vix}`). The server holds the figures and every chart's
 * data (`DeckData`), computed by code, each figure with its as of and source. The generator checks the JSON, fills the
 * ids with the §0-5 formatter and renders the F-A pages; the model never writes a number (A1, FA4 #9).
 */
import type { FlowChartInput, Grid11Item, LevelChartInput, Signal, TimelineEvent, Tri } from "@pickle/quant";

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
] as const;
export type DeckKind = (typeof DECK_KINDS)[number];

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
  | DisclaimerSlide;

export interface DeckSpec {
  /** four to eight tab names, ≤8 characters each */
  sections: string[];
  /** the chat card's three to five lines (FA8-6), one sentence each, ≤60 */
  summary: string[];
  slides: Slide[];
}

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
