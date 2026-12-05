/**
 * Invest wire types (agent-runtime 2006 §5–§7, 2039, 2052; DD 1935, 2008, 2010, 2015-b, 2042-b). B1 serves the
 * overview, symbols, rules, watchlist, Toss status, settings, the `invest` event and the alert and mock stop cards; the
 * other card types are here so every board shares one shape (B2: rule change, daily, level chart; C: deck; B4: real).
 * B2a adds the indicator ledger, the forecast ledger, the event calendar and the D-1 card (`invest_event`). B2b-1 sends
 * the rule change card from the model's proposals (decided with POST /api/invest/proposals/:proposalId) and fills
 * `InvestForecast.proposal`.
 *
 * Every figure and time text is made by the server with @pickle/quant format.ts; screens show `text` as it comes and
 * never format a number again (DD 1935 §0-5). A `v: null` figure reads "확인 불가".
 */
type ID = string;
type Millis = number;

export type InvestUnit = "usd" | "krw" | "index" | "pct" | "pctp" | "qty" | "bp" | "count";
export interface InvestNum {
  v: number | null;
  text: string;
  unit: InvestUnit;
  estimate?: true;
}
export type InvestGrade = "A" | "B+" | "B" | "C";
/** where a figure came from: 토스증권 · A, Yahoo(지연 시세) · B+ … (the server's source table) */
export interface InvestSource {
  name: string;
  grade: InvestGrade;
  asOf: string;
  delay?: string;
}
/** DD 1935 §0-4's four marks by meaning, never by colour (DD 2010 §7 end) */
export type InvestSignal = "risk" | "caution" | "normal" | "unknown";
export type InvestMarket = "US" | "KR";
export type InvestMode = "mock" | "real";

export type InvestRuleKind = "stop" | "target" | "buy_zone" | "alert" | "resistance" | "invalidate";
export type InvestAction = "notify" | "call" | "sell";
export type InvestDirection = "below" | "above" | "inside";
/**
 * armed: watching (대기, or `12-01까지` with a deadline); hit: inside the condition since its alert, nothing is sent
 * again until a check sees it outside (닿음); paused: alerted once and stopped ("한 번 알리고 멈추기", and every sell
 * stop after its record) until the person saves the rule again (멈춤); expired: past its deadline (만료)
 */
export type InvestRuleState = "armed" | "hit" | "paused" | "expired";
/** how a stop is judged (D5-2): the close and an intraday buffer below the stop, or the intraday price alone */
export type InvestStopBasis = "close_and_intraday" | "intraday";

export interface InvestRuleRow {
  id: ID;
  symbol: string;
  rev: number;
  kind: InvestRuleKind;
  level?: 1 | 2 | 3;
  price?: InvestNum;
  lo?: InvestNum;
  hi?: InvestNum;
  direction: InvestDirection;
  action: InvestAction;
  until: string | null;
  once?: true;
  state: InvestRuleState;
  hitAt?: Millis;
  pausedAt?: Millis;
  /** stops: the intraday buffer price, its percent, and whether the percent is the operating default (5%) */
  buffer?: InvestNum;
  bufferPct?: InvestNum;
  bufferDefault?: boolean;
  /** "손절 $25.80 이하" / "기록(모의)" / "닿음 · 11-27 00:45" */
  left: string;
  actionText: string;
  stateText: string;
  /** the sheet's footnote under the result sentence for a hit or paused rule (DD 2008 §5, DD 2042-b §1) */
  stateFoot?: string;
}

export interface InvestSymbolRow {
  symbol: string;
  name: string;
  market: InvestMarket;
  price: InvestNum | null;
  /** 전일 대비 */
  change: InvestNum | null;
  holding: { qty: InvestNum; vsAvg: InvestNum; line: string } | null;
  /** the last value from before the watch went blind (DD 2010 §7): change drawn in --label-3 */
  stale?: true;
}

export interface InvestTossStatus {
  connected: boolean;
  okAt: Millis | null;
  checkedAt: Millis | null;
  /** the server's outbound IP as the operator set it (PICKLE_OUTBOUND_IP); null when not set */
  outboundIp: string | null;
  error: { code: "ip_not_allowed" | "auth" | "rate_limited" | "down" | "off"; at: Millis; text: string } | null;
}

/**
 * Why real orders cannot be turned on (B3b). `orders_off`: the server switch (PICKLE_INVEST_ORDERS) is off;
 * `toss_paused`: Toss is in a short pause after a 429. A device without a device key cannot sign: the app knows that
 * itself and says so first (DD 2042-b §5); the server refuses an unsigned enable.
 */
export type InvestRealBlocker = "orders_off" | "toss_off" | "toss_not_connected" | "toss_never_ok" | "toss_ip_blocked" | "toss_paused";

export interface InvestSettingsView {
  mode: InvestMode;
  realSince?: Millis;
  toss: InvestTossStatus;
  /** calls for events no rule decides (DD 2010 §4): stop results on, stage changes off, watch expiry off */
  calls: { stopResult: boolean; stage: boolean; expiry: boolean };
  /** why calls cannot go out now; null: they can */
  callBlock: "not_verified" | "not_configured" | null;
  /** the footnote under a call action, the words of a preview's callNote (DD 2341: the app keeps no copy) */
  callNote: string;
  /** the operating default intraday buffer (5%): the add sheet's placeholder before the first preview (DD 2341) */
  bufferPctDefault: InvestNum;
  phone: { masked: string; verified: boolean } | null;
  openOrders: number;
  realBlockers: InvestRealBlocker[];
  /** the one sentence the 실제 주문 row's foot gives for the first blocker (DD 2044 §4 order); null with none */
  realBlockerText: string | null;
  /** (a) 정기 심층판 (team-lead 2157b): the person's notifications.investDecks, off by default; PATCH scheduledDecks sets it */
  scheduledDecks: boolean;
}

export interface InvestWatch {
  /** off: the server has no quote source switched on; closed: outside the run window; blind: quotes stopped */
  state: "ok" | "closed" | "blind" | "off";
  since?: Millis;
  tone?: "danger" | "caution";
  text: string;
  /** the watchlist section's foot (DD 2010 §1 / §7) */
  foot?: string;
}

export type InvestTri = "met" | "unmet" | "unknown";
/** DD 0426 §1: why a stage is not settled — nowhere to get a value yet (quiet) or a source that did not answer today (caution); both → caution */
export type InvestPendingTone = "quiet" | "caution";

/** one stage line of the board (DD 0059 §1-2, 0428 §2) */
export interface InvestStageHead {
  /** escape 1–4, recovery 0–3; with `floor` the stage that surely holds; null only for 회복 판정 보류 and 회복 단계 미확정 */
  stage: number | null;
  /** 경계 · 바닥 탐색 …: a settled stage only */
  name?: string;
  /** 탈출 2단계 · 탈출 최소 1단계 · 회복 1단계 · 회복 최소 1단계 · 회복 판정 보류 · 회복 단계 미확정 */
  text: string;
  floor?: boolean;
  /** 지표 3개 값이 없어서 2단계 여부는 아직 몰라요. — counts, never indicator numbers */
  pending?: string;
  pendingTone?: InvestPendingTone;
}

export interface InvestStageGauge {
  key: "worse" | "severe" | "recover";
  /** 악화 신호 · 심각 신호 · 회복 신호 */
  label: string;
  met: number;
  of: number;
  unknown: number;
  cells: { id: string; state: InvestTri }[];
  /** the bar's accessible label: 악화 신호 8개 중 3개 충족, 확인 불가 1개 */
  aria: string;
}

/**
 * The stage board (B2b-2: A2 → A5 → A6 by @pickle/quant, judged once a KST day from 08:00 and stored; DD 0059 §1-2,
 * 0426, 0428). An app that does not know `kind` draws it as `none`.
 */
export type InvestStages =
  /** this server reads no public source: 지금은 지표를 받지 않아서 단계를 판정하지 않아요. */
  | { kind: "off"; off: string }
  /** before the first judgment: 첫 판정은 오늘 오전 8시에 나와요. */
  | { kind: "none"; none: string }
  | {
      kind: "judged";
      escape: InvestStageHead;
      recovery: InvestStageHead;
      /** worse, severe, recover */
      gauges: InvestStageGauge[];
      /** 탈출 3단계까지: 악화 신호 2개 더 / 회복 2단계까지: 회복 신호 2개 더, 심각 신호 1개 덜 (DD 1719 · 1720) */
      next: string[];
      judgedAt: Millis;
      /** 11월 27일 08:00 판정 · 어제와 같아요 / · 회복 0 → 1단계 */
      judgedText: string;
      /** only when today's 08:00 reading is missing: 오늘 08:00 판정을 하지 못했어요. 11월 26일 판정이에요. */
      stale?: string;
    };

/** GET /api/invest/stages — `11지표와 단계 조건` (DD 0059 §1-4) */
export interface InvestStagesDetail {
  stages: InvestStages;
  /** empty unless judged */
  core11: {
    no: number;
    name: string;
    signal: "normal" | "caution" | "risk" | "unknown";
    /** 4.50% · null → 확인 불가 */
    value: string | null;
    /** 11월 26일 · FRED · A / 받을 곳이 아직 없어요 / 오늘 받지 못했어요 / 토스증권을 연결하면 받아요 (B2e: 9, no Toss login) */
    basis: string;
    reason: string;
  }[];
  groups: {
    key: "worse" | "severe" | "recover";
    /** 악화 신호 A1–A8 */
    title: string;
    /** text: the condition in short; stateText: 충족 · 미충족 · 확인 불가; detail: 22.40 · 11월 26일 · FRED · A */
    rows: { id: string; text: string; state: InvestTri; stateText: string; detail: string }[];
    /** the section's foot */
    next: string;
  }[];
  /** 계산 방법 (DD 0426 §4) */
  method: string[];
  disclaimer: true;
}

export interface InvestOverview {
  rev: number;
  mode: InvestMode;
  /** B2b-2 */
  stages: InvestStages;
  /** newest first */
  watchlist: InvestSymbolRow[];
  rules: InvestRuleRow[];
  /**
   * B2c-1: the last 3 daily reports, newest first. title 11월 27일(금) · 탈출 2 · 회복 1 (탈출 최소 2 · 회복 보류 · 회복
   * 미확정; another KST year named, DD 0733 C); line: the summary's first line, or the no-summary line. A row opens
   * GET /api/invest/reports/:id (DD 0059 §2-4).
   */
  reports: { id: ID; title: string; line: string; threadId: ID; messageId: ID }[];
  /**
   * C: the last 5 ready decks still in 보관함, newest first. name is the card's (11월 27일 일일 심층판; the PDF is
   * `<name>.pdf`), for the preview sheet when 보관함's list does not hold the file (screens-more 1938 2)
   */
  decks: { id: ID; name: string; headline: string; meta: string; attachmentId: ID; thumbUrl: string }[];
  /**
   * ⑤'s row when this server makes no deck (DD 0103-b E, screens-more 1938 1): 이 서버에는 글꼴 파일이 없어서 심층판을
   * 만들지 않아요. — the server's sentence, shown as written; null when it has its font. Decks made before stay in decks
   */
  decksNote: string | null;
  settings: InvestSettingsView;
  /** "시세 00:45 기준 · 토스증권. 가격 규칙은 개장 15분 뒤부터 마감까지 5분마다 확인해요."; null while `watch` is off (nothing is checked, DD 0454-b) */
  quotesFoot: string | null;
  watch: InvestWatch;
}

export interface InvestBar {
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/** @pickle/quant levelChart's LevelKind: a level's meaning on the chart (buyZone: the band from price up to hi) */
export type InvestChartLevelKind = "stop" | "target1" | "target2" | "target3" | "resistance" | "support" | "buyZone" | "alert" | "invalidate";

/** a level in levelChart's shape, plus the rule's words (`손절 $25.80 이하`) */
export interface InvestChartLevel {
  kind: InvestChartLevelKind;
  price: number;
  hi?: number;
  label: string;
}

export interface InvestSymbolDetail {
  row: InvestSymbolRow;
  rules: InvestRuleRow[];
  /** the last 5 alerts, newest first; `line` is the banner's title without the symbol (`손절 관찰가 도달`, DD 0914 D2) */
  alerts: { id: ID; kind: string; title: string; line: string; at: Millis; threadId: ID | null; messageId: ID | null }[];
  /**
   * the level chart (screens-more 0913 A1–A3): `levels` in levelChart's shape (alert and invalidate rules are not drawn
   * until levelChart has them; expired rules and rules a split stopped never), `aria` the screen reader's sentence after
   * the chart's name (the screen puts "SOXL 일봉 40일. " in front, the days it drew; DD 1442 1), `foot` "기준 11월 26일
   * 종가 · Yahoo(지연 시세) · B+"
   */
  chart: { bars: InvestBar[]; levels: InvestChartLevel[]; asOf: string; source: InvestSource; aria: string; foot: string } | null;
  /** chart null: why, in the server's words, and its tone (DD 0914 A3) */
  chartNote?: string;
  chartNoteTone?: "quiet" | "caution";
}

export interface InvestRuleDraft {
  symbol: string;
  kind: InvestRuleKind;
  level?: 1 | 2 | 3;
  price?: number;
  lo?: number;
  hi?: number;
  /** price alerts only; the other kinds have a fixed direction */
  direction?: "below" | "above";
  action: InvestAction;
  until?: string | null;
  once?: boolean;
  /** stops: 1–20; null or absent = the default 5 */
  bufferPct?: number | null;
}

export interface InvestRuleChanges {
  price?: number;
  lo?: number;
  hi?: number;
  direction?: "below" | "above";
  action?: InvestAction;
  until?: string | null;
  once?: boolean;
  bufferPct?: number | null;
}

/** POST /api/invest/rules/preview: what saving would do, in the server's own sentence (DD 2042-b §3) */
export interface InvestRulePreview {
  previewId: ID;
  expiresAt: Millis;
  /** "SOXL 손절을 $25.80에서 $27.00으로 바꿔요." + the result sentence; nothing changed: "지금 규칙이에요." + it (DD 2135) */
  sentence: string;
  /** false when the changes leave the rule as it is (the sheet keeps 저장 off; a paused rule still has 다시 감시하기) */
  changed: boolean;
  /** a stop above the current price (DD 1935 §2-3 4) */
  warning: string | null;
  basis: InvestStopBasis | null;
  buffer: InvestNum | null;
  bufferPct: InvestNum | null;
  bufferDefault: boolean;
  /** the buffer row's footnote (DD 2042-b §2) */
  bufferFoot: string | null;
  sellable: InvestNum | null;
  price: InvestNum | null;
  /** hold: a real sell rule (ConfirmButton) */
  confirm: "tap" | "hold";
  /** under the action row when it is a call (DD 2010 §4) */
  callNote: string | null;
}

export type InvestCall =
  | { at: Millis; ok: true; text: string }
  | { at: Millis; ok: false; reason: "not_verified" | "not_configured" | "daily_limit" | "failed"; text: string };

export type InvestAlertKind =
  | "buy_zone_wait"
  | "buy_zone_met"
  | "target"
  | "stop_alert"
  | "breakout"
  | "invalidated"
  | "chase"
  | "gap"
  | "split"
  | "custom"
  | "expired";

export interface InvestAlertCard {
  type: "invest_alert";
  alertId: ID;
  /** absent on a symbol's own card (gap, split: B2c-2) */
  ruleId?: ID;
  symbol: string;
  kind: InvestAlertKind;
  level?: 1 | 2 | 3;
  /** the state before this check was not known (first look, after quotes stopped, after an edit): not "새 돌파" */
  noPrior?: true;
  tone?: "danger" | "caution";
  title: string;
  titleLines?: string[];
  at: Millis;
  atText: string;
  /** empty on expired (DD 2010 §2) */
  price?: InvestNum;
  sub?: string;
  rows: { label: string; value: string }[];
  call?: InvestCall;
  notes: string[];
  foot: string;
  disclaimer?: true;
}

/**
 * Why a stop order did not go out (skipped; canceled planned orders show as skipped) or failed. The card's `text` says
 * it; the code is for tests and styling. B3a adds the real executor's codes (DD 2044 1-2 · 1-4 · 1-5).
 */
export type InvestStopReason =
  | "ip_not_allowed"
  | "early_close"
  | "off_hours"
  | "zero_sellable"
  | "rejected"
  | "calendar_unknown"
  | "not_confirmed"
  | "ip_paused"
  | "rate_paused"
  | "rate_limited"
  | "toss_not_connected"
  | "server_off"
  | "disabled"
  | "confirm_changed"
  | "key_removed"
  | "rule_changed"
  | "rule_deleted"
  | "daily_limit"
  | "rule_day"
  | "fraction_hours"
  | "sellable_unknown"
  | "auth"
  | "toss_down"
  | "canceled";

/**
 * A sell stop's card. mock: `recorded` or `skipped`, never sent. real (B3a, DD 1935 §2-2 · 2044 · 2046-b): `waiting`
 * (a short Toss pause; sent when it ends), `scheduled` (the next session's first check), `submitted`, `partial`,
 * `filled` (only after Toss reports FILLED), `unknown` (no answer: look in the Toss app), `failed`, `skipped`. The
 * server rewrites the stored card at every step (`message` event).
 */
export interface InvestStopCard {
  type: "invest_stop";
  orderId: ID;
  ruleId: ID;
  symbol: string;
  mode: InvestMode;
  state: "recorded" | "waiting" | "scheduled" | "submitted" | "filled" | "partial" | "unknown" | "failed" | "skipped";
  title: string;
  hero: InvestNum;
  /** the hero's label when it is not the observed price: `체결가(평균)`, `11월 27일 종가`, `관측가 · 05:58` */
  sub?: string;
  rows: { label: string; value: string }[];
  /** real: the one line saying why (scheduled, unknown) */
  why?: string;
  status?: string;
  /**
   * real: the mark by the status or title. loader: something is still to come; check: filled (only after FILLED);
   * fail: failed (a full circle); caution: skipped, unknown, an ended partial, checks stopped (a half circle)
   */
  glyph?: "loader" | "check" | "fail" | "caution";
  reason?: { code: InvestStopReason; text: string; ip?: string };
  notes: string[];
  call?: InvestCall;
  foot: string;
  disclaimer?: true;
}

/**
 * The model's proposal to move rules (A12 · G8-5, DD 1935 §2-3): nothing changed until the person decides with POST
 * /api/invest/proposals/:proposalId {decision: "apply" | "keep"} → {card}; 409 proposal_stale / proposal_decided and 410
 * proposal_expired carry the card too. The stored message's card follows the decision (`message` event). A change row
 * reads `$30.00 → $30.50`; a new rule's `없음 → $30.50`, a rule taken away `$30.50 → 없음` (DD 0405 G).
 */
export interface InvestRuleChangeCard {
  type: "invest_rule_change";
  proposalId: ID;
  symbol: string;
  title: string;
  changes: { label: string; from: string; to: string }[];
  /** absent only on a request card whose person gave no reason in that turn (DD 0717): no line is drawn */
  reason?: string;
  reasonFoot: string;
  result: string;
  warning?: string;
  confirm: "tap" | "hold";
  status: "pending" | "applied" | "kept" | "expired" | "stale";
  decidedAt?: Millis;
  expiresAt: Millis;
  disclaimer?: true;
}

/**
 * The 08:00 daily report's card (B2c-1; A13 · A15, DD 1935 §2-4, DD 0059 §2, DD 0733). Everything but `summary` is code's;
 * the full eight sections are GET /api/invest/reports/:reportId (the card's head opens it).
 */
export interface InvestDailyCard {
  type: "invest_daily";
  reportId: ID;
  /** 시장 위험 보고서 */
  title: string;
  /** 11월 27일(금) 08:00 — the judgment's time */
  atText: string;
  /** 휴장일이라 11월 25일(수) 마감 기준이에요. — a US holiday between the last session and now (A13; a weekend alone is not one) */
  holidayNote?: string;
  /**
   * A13's top lines, at most 2 (DD 1935 §2-4 2): danger = a severe-side break (HY 4.0%p, VIX 30); caution = a worse-side
   * break (HY 3.5%p, VIX 25, an index under its 200-day line), a rule expired or its invalidation met; plain = recovery
   * news (DD 0733 B). A stage move is not here: the stage line says it (DD 0828 1a)
   */
  highlights: { tone: "danger" | "caution" | "plain"; text: string }[];
  /** the lines beyond the 2 shown: 외 2건 */
  moreCount?: number;
  /** 탈출 2단계 경계 · 회복 1단계 바닥 탐색 (the board's heads; break only at ·) */
  stageLine: string;
  /** 어제와 같아요 · 탈출 2 → 3단계 · 탈출 최소 2단계 → 탈출 3단계 · 11월 26일 판정과 같아요; absent on the first judgment */
  stageSub?: string;
  /** the stage line's tone (DD 0828 1a): danger = the escape stage up to 4; caution = the escape stage up, the recovery stage down */
  stageTone?: "danger" | "caution";
  /** 오늘 지표 2개를 받지 못했어요. — core indicators whose source did not answer today, unless `pending` says so (caution, DD 0828 2) */
  dataGap?: string;
  /** the model's 3 lines (one sentence each, ≤ 60 characters); empty when `summaryNote` is there */
  summary: string[];
  /** 오늘은 요약을 쓰지 못했어요. — no valid summary after the second try (caution, DD 0733 3) */
  summaryNote?: string;
  tally: { signal: InvestSignal; label: string; count: number }[];
  /** 11지표 위험 3 · 경계 2 · 정상 5 · 확인 불가 1 / 신호 악화 3/8 · 심각 1/5 · 회복 2/6 */
  rows: { label: string; value: string }[];
  /** the stage's pending sentence when a stage is not settled */
  pending?: string;
  /** D-1 (team-lead 0056) for a person whose report goes out that day: head 일정, or 일정 N개 from two (DD 2225 1: no day; each row has its own), 3 rows at most */
  events?: { head: string; rows: { title: string; value: string }[] };
  deck: { state: "none" | "making" | "ready"; deckId?: ID };
  /** 기준 11월 27일 08:00 · FRED · Yahoo(지연 시세) 외 2곳 */
  foot: string;
  /**
   * calls.stage (DD 2016 §5): the call when this reading's escape floor rose over the one before, the line an alert
   * card gives (전화로 알렸어요 · 08:01); absent when no call was placed
   */
  call?: InvestCall;
  disclaimer?: true;
}

/** one condition row of the report (the 11지표와 단계 조건 screen's row): only the met ones are listed (DD 0059 §2-5 4·5) */
export type InvestReportCondition = InvestStagesDetail["groups"][number]["rows"][number];

/** A15's eight sections in their fixed order (DD 0059 §2-5); every word and number is code's but `paragraph` and the scenario cells */
export type InvestReportSection =
  | {
      key: "conclusion";
      title: "핵심 결론";
      heads: InvestStageHead[];
      /** 어제와 같아요 / 회복 0 → 1단계; absent on the first judgment */
      change?: string;
      /** the model's sentences, one per line; empty when `note` is there */
      paragraph: string[];
      /** 오늘은 요약을 쓰지 못했어요. (caution) */
      note?: string;
      /** 판정 신뢰도 · 높음 | 보통 | 낮음 · 확인 불가 1개 */
      confidence: { label: string; value: "높음" | "보통" | "낮음"; sub: string };
    }
  | {
      key: "market";
      title: "주요 시장 데이터";
      /** value null → 확인 불가; sub 변화 −0.42% · 11월 26일 · FRED · A / 오늘 받지 못했어요 */
      rows: { name: string; value: string | null; sub: string }[];
    }
  | { key: "core11"; title: "핵심 11지표"; tally: string; rows: InvestStagesDetail["core11"] }
  | { key: "worse"; title: "악화·위험 신호"; gauges: InvestStageGauge[]; rows: InvestReportCondition[]; next: string[] }
  | { key: "recovery"; title: "회복 신호"; gauges: InvestStageGauge[]; rows: InvestReportCondition[]; next: string[] }
  | {
      key: "etf";
      title: "ETF 검토 가격";
      /** per watched symbol with a rule: the last close (hero) and the review rows; `(추정)` on the expected rates; 보유 중일 때만 해당 on stop and targets unless held (A14) */
      groups: { symbol: string; price: { value: string; sub: string } | null; rows: { label: string; value: string; sub?: string }[] }[];
      empty?: string;
    }
  | {
      key: "scenarios";
      title: "향후 시나리오";
      /** 다음 거래일 · 5거래일 · 20거래일 × 상승 · 횡보 · 하락, words only (no probability: no verified model, A15 §7); all or none */
      rows: { horizon: string; up: string; flat: string; down: string }[];
      /** 오늘은 시나리오를 쓰지 못했어요. */
      empty?: string;
    }
  | {
      key: "events";
      title: "주요 경제 일정";
      /** KST first; 8 at most; no consensus column (nowhere to get it, DD 0733 6) */
      rows: { when: string; title: string; foot: string }[];
      empty?: string;
    };

/** GET /api/invest/reports/:reportId (the person's own; else 404) */
export interface InvestReport {
  id: ID;
  /** 11월 27일 보고서 */
  title: string;
  atText: string;
  sections: InvestReportSection[];
  disclaimer: true;
}

/**
 * A level chart card's row (DD 1935 §2-5 4, screens-chat 1055): one per chart level, in the chart's order. kind and price
 * name the level (price as chart.levels has it; a buy zone's low end, hi its high end), so a level the chart drew
 * without its price is found by them; label the level's word (손절, 1차 익절, 매수 검토 구간), value its price as the rules
 * write it ($25.80, $30.00–31.50, 182,000–186,500원), basis where it sits from the last close (code's: 종가보다 20.8% 아래
 * · ATR 3.1배)
 */
export interface InvestLevelRow {
  kind: InvestChartLevelKind;
  price: number;
  hi?: number;
  label: string;
  value: string;
  basis: string;
}

/**
 * The level chart card (DD 1935 §2-5 as DD 1022 and DD 1119 set it; agent-runtime 1947): the symbol screen's chart of
 * one watched symbol — its bars (260, the 200-day line's days in), its levels in levelChart's shape (the person's rules:
 * chartLevels), their source — with a row per level. Sent only with a chart the app can draw (30 finished daily bars or
 * more, every value a number): with none the invest_level_chart tool sends no card and says the symbol screen's
 * sentence. span 일봉 60일 for places that do not know the days drawn (DD 1022 2); aria the screen reader's sentence after
 * the chart's name, foot 기준 11월 26일 종가 · Yahoo(지연 시세) · B+ (the symbol screen's, DD 1442)
 */
export interface InvestLevelChartCard {
  type: "invest_level_chart";
  symbol: string;
  market: InvestMarket;
  title: string;
  span: string;
  chart: { bars: InvestBar[]; levels: InvestChartLevel[]; asOf: string; source: InvestSource };
  levels: InvestLevelRow[];
  aria: string;
  foot: string;
  disclaimer?: true;
}

export interface InvestDeckCard {
  type: "invest_deck";
  deckId: ID;
  state: "making" | "ready" | "failed";
  name: string;
  progress?: { done: number; total: number };
  attachmentId?: ID;
  thumbUrl?: string;
  meta?: string;
  summary?: string[];
  failReason?: string;
  /** failed: the card offers 다시 만들기 (POST /api/invest/decks/:deckId/retry), once per deck (deck-3b) */
  retry?: true;
  foot?: string;
  disclaimer?: true;
}

/**
 * The D-1 reminder (DD 0109 §1; team-lead 0056: 08:00 KST the day before the event's market date). One card per person
 * and send: one row for one event, several rows under "일정 N개". No buttons, no tap target; A17 at the end.
 */
export interface InvestEventCard {
  type: "invest_event";
  /** the event's heading (symbol first) when one row; "일정 N개" when several */
  title: string;
  rows: { eventId: ID; title: string; when: string; foot: string }[];
  disclaimer?: true;
}

export type InvestCard = InvestAlertCard | InvestStopCard | InvestRuleChangeCard | InvestDailyCard | InvestLevelChartCard | InvestDeckCard | InvestEventCard;

// ───────────── B2a: the indicator ledger, the forecast ledger, the event calendar ─────────────

/**
 * A source's tier (B1): T1 primary (filings, rules, contracts, official series), T2 measured (APIs that measure, such
 * as 토스증권 and Yahoo), T3 analysis (brokers, research), T4 field (posts, videos, interviews: grade C until a T1 or T2
 * source confirms it)
 */
export type InvestTier = "T1" | "T2" | "T3" | "T4";
/** B1.2: L1 leads alone, L2 leads only in a pair, G moves with, T trails (checks only) */
export type InvestLeadClass = "L1" | "L2" | "G" | "T";
/** a ledger value's unit: the invest units, 조 tokens (T), GW, $B, or a worded value (text) */
export type InvestLedgerUnit = InvestUnit | "T" | "GW" | "$B" | "text";
/** who wrote a ledger, forecast or event row: the server's code, the model (B2b tools), or the person (these APIs) */
export type InvestAuthor = "code" | "model" | "person";

/** one row of the indicator ledger (B2's nine fields). GET /api/invest/ledger */
export interface InvestLedgerEntry {
  id: string;
  /** the day or time the figure describes: YYYY-MM-DD or an ISO time */
  asOf: string;
  /** when it was published or read, when that differs */
  publishedAt: string | null;
  /** a number and its text in `unit` (format.ts); null for a worded value */
  value: { v: number; text: string } | null;
  valueText: string | null;
  unit: InvestLedgerUnit;
  definition: string;
  source: string;
  sourceTier: InvestTier;
  url: string | null;
  revision: string | null;
  confidence: InvestGrade;
  leadClass: InvestLeadClass | null;
  author: InvestAuthor;
  /** a row the server keeps for everyone (a public series), not this person's */
  shared: boolean;
  createdAt: Millis;
}

/** POST /api/invest/ledger (author person; the same checks guard the model's tool) */
export interface InvestLedgerDraft {
  id: string;
  asOf: string;
  publishedAt?: string | null;
  value?: number | null;
  valueText?: string | null;
  unit: InvestLedgerUnit;
  definition: string;
  source: string;
  sourceTier: InvestTier;
  url?: string | null;
  revision?: string | null;
  confidence: InvestGrade;
  leadClass?: InvestLeadClass | null;
}

export type InvestOutcome = "hit" | "miss" | "partial";
export type InvestErrorCause = "data" | "interpretation" | "model" | "timing" | "narrative";
/** open: on or before its due day (기한 전); waiting: past it, not judged (판정 기다림); or the person's judgement */
export type InvestForecastStatus = "open" | "waiting" | InvestOutcome;

/** one forecast (B6). The person judges it; the model only proposes (B2b) */
export interface InvestForecast {
  id: ID;
  /** KST day it was made */
  madeOn: string;
  claim: string;
  /** the stated probability, 0–1, and its text (65%) */
  probability: { v: number; text: string };
  /** the stated interval, both ends in one unit */
  interval: { lo: number; hi: number; unit: InvestLedgerUnit; text: string } | null;
  /** KST day; the forecast is judged by it */
  dueOn: string;
  /** 12월 31일까지 · 2027년 3월 31일까지 (another KST year names it, DD 0405 E) */
  dueText: string;
  criterion: string;
  status: InvestForecastStatus;
  /** 기한 전 · 판정 기다림 · 적중 · 빗나감 · 부분 적중 (DD 0109 §2) */
  statusText: string;
  actual: { v: number; text: string } | null;
  /** how far the actual value fell outside the interval, in its unit, signed (above +); 0 inside. text: 구간 안 ·
   * 구간보다 0.20%p 위 · 구간보다 $0.30 아래 (DD 0405 D) */
  intervalError: { v: number; text: string } | null;
  errorCause: InvestErrorCause | null;
  /** 데이터 · 해석 · 모델 · 시기 · 이야기 */
  errorCauseText: string | null;
  /** the model's proposed judgement (B2b-1), the agent's own name first: 모시 제안: 빗나감 · 시기; never the outcome */
  proposal: { outcome: InvestOutcome; errorCause: InvestErrorCause | null; text: string } | null;
  ledgerIds: string[];
  author: InvestAuthor;
  resolvedAt: Millis | null;
  rev: number;
  createdAt: Millis;
  updatedAt: Millis;
}

/** POST /api/invest/forecasts */
export interface InvestForecastDraft {
  claim: string;
  /** 0–1, both ends left out */
  p: number;
  interval?: { lo: number; hi: number; unit: InvestLedgerUnit } | null;
  dueOn: string;
  criterion: string;
  ledgerIds?: string[];
}

/** PATCH /api/invest/forecasts/:id — the person's judgement; outcome null takes it back. `rev` (optional) guards a stale screen */
export interface InvestForecastJudgement {
  outcome: InvestOutcome | null;
  actual?: number | null;
  errorCause?: InvestErrorCause | null;
  rev?: number;
}

/**
 * The score (B6, DD 0109 §2), over judged forecasts by due day: direction hit rate for 3 and 12 months and the Brier
 * score for 12 months, partial hits left out of both. The sentences are the server's.
 */
export interface InvestForecastScore {
  /** 방향 적중률 3개월 64% · 11건 · 목표 65% / 방향 적중률 12개월 … / Brier 점수 0.21 · 목표 0.25 이하 (with its
   * foot); the count is the window's hits and misses (DD 0405 B); a window with nothing judged in it has no row */
  rows: { key: "hit3m" | "hit12m" | "brier"; text: string; foot?: string }[];
  /** 부분 적중 2건은 두 점수에 넣지 않았어요. — beside rows only */
  partialFoot?: string;
  /** when, and only when, rows is empty (DD 0405 C): 아직 판정한 예측이 없어요. · 부분 적중 2건뿐이라 아직 점수를 내지
   * 않아요. · 최근 12개월에 판정한 예측이 없어요. */
  empty?: string;
  hitRate3m: number | null;
  hitRate12m: number | null;
  brier: number | null;
  /** hits and misses in the 12-month window, and the partial hits beside them */
  judged: number;
  partial: number;
}

/** GET /api/invest/forecasts: the forecasts, the score, and the words of the judging sheet (the app keeps no copy) */
export interface InvestForecastList {
  items: InvestForecast[];
  score: InvestForecastScore;
  outcomes: { value: InvestOutcome; word: string }[];
  /** picked for a miss or a partial hit: the short word for tables and counts, the sentence for the list */
  causes: { value: InvestErrorCause; word: string; sentence: string }[];
}

export type InvestEventKind = "earnings" | "macro" | "policy" | "contract" | "other";

/** one calendar event. GET /api/invest/events */
export interface InvestEvent {
  id: ID;
  market: InvestMarket;
  /** the market's date */
  day: string;
  /** the market's wall-clock time, HH:MM */
  time: string | null;
  kind: InvestEventKind;
  title: string;
  symbol: string | null;
  /** the title as cards show it, the symbol first (DD 0109 §1); a found earnings row (B2d-2c) starts with its subject,
   * nothing in front (DD 1754) */
  heading: string;
  /** 11월 26일 06:20(미 동부 16:20) · 11월 26일 10:00 · 미 동부 11월 25일 · 시각 미정 · 11월 26일 · 시각 미정; another
   * KST year names it: 2027년 1월 5일 06:20(미 동부 16:20) · 미 동부 2027년 1월 5일 · 시각 미정 (DD 0405 E) */
  when: string;
  source: string;
  sourceTier: InvestTier;
  url: string | null;
  confidence: InvestGrade;
  /** 출처 · 등급 */
  foot: string;
  remind: boolean;
  /** the KST day its D-1 goes, the day before `day` */
  remindOn: string;
  /** its D-1 went (by any path) */
  reminded: boolean;
  author: InvestAuthor;
  createdAt: Millis;
  updatedAt: Millis;
}

/** POST /api/invest/events */
export interface InvestEventDraft {
  market: InvestMarket;
  day: string;
  time?: string | null;
  kind: InvestEventKind;
  title: string;
  symbol?: string | null;
  source: string;
  sourceTier: InvestTier;
  url?: string | null;
  confidence: InvestGrade;
  remind?: boolean;
}

/** PATCH /api/invest/settings */
export interface InvestSettingsPatch {
  calls?: Partial<InvestSettingsView["calls"]>;
  /** (a) the morning and pre-open 심층판, one switch (written to the person's settings: notifications.investDecks) */
  scheduledDecks?: boolean;
}

/** one sell stop the real-order sheet lists (DD 1935 §3-5, 2042-b §2): a held symbol's watched stop, per rule */
export interface InvestRealTarget {
  ruleId: string;
  rev: number;
  symbol: string;
  /** what Toss said can be sold when the sheet was drawn: the quantity confirmed on enable */
  qty: InvestNum;
  /** `SOXL · 47주 전량` */
  head: string;
  /** `종가 $25.80 이하 또는 장중 $24.51 이하`, ` · 장중 버퍼 7%(직접 정함)` when the person set the buffer */
  line: string;
  /** the second line (footnote, label-2), the cards' words: `지금은 장중 가격만으로 판단해요.` for a stop judged on intraday
   * prices only (DD 0010-b 1); null otherwise */
  note: string | null;
}

/**
 * POST /api/invest/real/preview: what turning real orders on would sell (B3b). The words that change come from the
 * server; the sheet's title, first sentence, buttons and busy label are the app's. Used once, for 10 minutes.
 */
export interface InvestRealPreview {
  previewId: string;
  expiresAt: Millis;
  targets: InvestRealTarget[];
  /** `보유하지 않아 팔지 않아요: SOXS, TQQQ`, or null */
  notHeld: string | null;
  /** the operating-default buffer's footnote under the list (DD 2042-b §2), or null */
  bufferFoot: string | null;
  /** no targets: the list's place and its footnote (DD 2044 §4) */
  empty: { text: string; foot: string } | null;
  /** the conditions, one line each, in order (DD 1935 §3-5, 2042-b §3, 2044 §4) */
  conditions: string[];
}

/** POST /api/invest/real/enable: signed with the device key over `approve:<previewId>:<nonce>` (the approvals' message) */
export interface InvestRealEnable {
  previewId: string;
  deviceId: string;
  nonce: string;
  signature: string;
}
