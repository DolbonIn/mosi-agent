import { describe, expect, test } from "bun:test";
import {
  actionChoices,
  BUFFER_RANGE,
  canOnce,
  canSell,
  defaultAction,
  deleteNote,
  draftOf,
  isLiveSale,
  kstDay,
  marketOf,
  mustSee,
  SEE_LABEL,
  seenKey,
  ONCE_NOTE,
  parseBufferPct,
  parsePrice,
  phoneNotice,
  pricePhrase,
  ruleChanges,
  ruleGroups,
  ruleWord,
  rulesFoot,
  sheetTitle,
  subjectOf,
  toRuleDraft,
  untilDefault,
  untilMin,
  watchNotice,
  ALERTS_EMPTY,
  NOT_WATCHED_TITLE,
  ALERTS_MAX,
  alertRows,
  kstStamp,
  symbolTarget,
  chartInputOf,
  footParts,
  type Draft,
  CALL_ROWS,
  callsGroup,
  DECKS_ROW,
  canCheckToss,
  kstClock,
  LOCK_SCREEN_VALUE,
  canTurnOn,
  DEVICE_KEY_MISSING,
  modeFoot,
  realRefusal,
  realSheetLead,
  REAL_BUSY_LABEL,
  REAL_CONFIRM_HINT,
  REAL_CONFIRM_LABEL,
  REAL_HOLD_LABEL,
  REAL_SHEET_TITLE,
  TOSS_AUTH_FOOT,
  TOSS_IP_FOOT,
  tossAlert,
  tossFoot,
  tossRow,
} from "../src/screens/more/invest/rules";
import type { InvestNum, InvestRuleRow, InvestSymbolRow } from "@pickle/protocol";

/**
 * What the 투자 screen decides itself (every number and rule sentence it shows is the server's text): the sheet's draft
 * and what it may offer (G6: only a held stop sells; DD 2010 §4 default actions), the 기한 dates in KST (DD 2008 §5),
 * and the sentences DD wrote for the screen. Synthetic symbols and prices only.
 */

const kst = (y: number, m: number, d: number, h: number, min: number) => Date.UTC(y, m - 1, d, h - 9, min);
const usd = (v: number | null, text: string): InvestNum => ({ v, text, unit: "usd" });
const rule = (p: Partial<InvestRuleRow>): InvestRuleRow => ({
  id: "r1",
  symbol: "SOXL",
  rev: 3,
  kind: "stop",
  price: usd(25.8, "$25.80"),
  direction: "below",
  action: "sell",
  until: null,
  state: "armed",
  left: "손절 $25.80 이하",
  actionText: "기록(모의)",
  stateText: "대기",
  ...p,
});
const sym = (symbol: string, market: "US" | "KR", held = false): InvestSymbolRow => ({
  symbol,
  name: symbol,
  market,
  price: usd(30, "$30.00"),
  change: null,
  holding: held ? { qty: { v: 47, text: "47주", unit: "qty" }, vsAvg: { v: 6.8, text: "+6.80%", unit: "pct" }, line: "보유 47주 · 평단 대비 +6.80%" } : null,
});
const draft = (p: Partial<Draft>): Draft => ({ kind: "stop", price: "27", lo: "", hi: "", direction: "below", action: "notify", until: null, once: false, bufferPct: "", ...p });

describe("what the sheet may offer (G6, DD 2010 §4)", () => {
  test("only a stop on a held symbol may sell", () => {
    expect(canSell("stop", true)).toBe(true);
    expect(canSell("stop", false)).toBe(false);
    for (const k of ["target", "buy_zone", "alert", "resistance", "invalidate"] as const) expect(canSell(k, true)).toBe(false);
    expect(actionChoices("stop", true)).toEqual(["notify", "call", "sell"]);
    expect(actionChoices("stop", false)).toEqual(["notify", "call"]);
    expect(actionChoices("resistance", true)).toEqual(["notify", "call"]);
  });
  test("default actions: take-profit calls, a held stop sells, the rest notify", () => {
    expect(defaultAction("target", false)).toBe("call");
    expect(defaultAction("stop", true)).toBe("sell");
    expect(defaultAction("stop", false)).toBe("notify");
    expect(defaultAction("buy_zone", true)).toBe("notify");
    expect(defaultAction("alert", true)).toBe("notify");
    expect(draftOf(null, true).action).toBe("sell");
    expect(draftOf(null, false).action).toBe("notify");
  });
  test("titles: a new rule; a rule's sheet names it as its row does, since its kind never changes there (DD 2135)", () => {
    expect(sheetTitle("SOXL", null)).toBe("SOXL 규칙 추가");
    expect(sheetTitle("SOXL", { kind: "stop", left: "손절 $25.80 이하" })).toBe("SOXL 손절");
    expect(sheetTitle("SOXL", { kind: "target", level: 1, left: "1차 익절 $36.50 이상" })).toBe("SOXL 1차 익절");
    expect(sheetTitle("SOXL", { kind: "resistance", left: "저항 $34.10" })).toBe("SOXL 저항");
    expect(sheetTitle("SOXL", { kind: "buy_zone", left: "매수 검토 $30.00–31.50" })).toBe("SOXL 매수 검토");
    expect(sheetTitle("005930", { kind: "alert", left: "가격 알림 189,400원 이상" })).toBe("005930 가격 알림");
    // the server's word wins; with no price in the text, the kind's own
    expect(ruleWord({ kind: "invalidate", left: "전략 무효화 $28.00 이하" })).toBe("전략 무효화");
    // …even where it is not the app's own word for the kind (a text unlike the fallback, so the order shows)
    expect(ruleWord({ kind: "invalidate", left: "무효화 기준 $28.00 이하" })).toBe("무효화 기준");
    expect(sheetTitle("SOXL", { kind: "target", level: 1, left: "1차 목표 $36.50 이상" })).toBe("SOXL 1차 목표");
    expect(ruleWord({ kind: "invalidate", left: "확인 불가" })).toBe("전략 무효화");
    expect(ruleWord({ kind: "target", level: 2, left: "확인 불가" })).toBe("2차 익절");
    expect(ruleWord({ kind: "stop", left: "" })).toBe("손절");
  });
});

describe("the draft the sheet sends", () => {
  test("a typed price: digits with an optional decimal, commas and $ or 원 allowed; zero and words refused", () => {
    expect(parsePrice("27")).toBe(27);
    expect(parsePrice(" 1,234.50 ")).toBe(1234.5);
    expect(parsePrice("$27.5")).toBe(27.5);
    expect(parsePrice("189,400원")).toBe(189400);
    for (const bad of ["", "0", "abc", "27..5", "-3", ".5"]) expect(parsePrice(bad)).toBeNull();
  });
  test("a rule's fields come from the server's number text", () => {
    expect(draftOf(rule({}), true)).toEqual({ kind: "stop", price: "25.80", lo: "", hi: "", direction: "below", action: "sell", until: null, once: false, bufferPct: "" });
    const kr = draftOf(rule({ symbol: "005930", price: { v: 189400, text: "189,400원", unit: "krw" }, action: "notify", until: "2026-12-01" }), false);
    expect(kr.price).toBe("189400");
    expect(kr.until).toBe("2026-12-01");
    expect(draftOf(rule({ price: usd(null, "확인 불가") }), true).price).toBe("");
  });
  test("a rule's 한 번 알리고 멈추기 and 장중 버퍼: a buffer the person set shows, the default leaves the field empty", () => {
    const pct = (v: number): InvestNum => ({ v, text: `${v}%`, unit: "pct" });
    expect(draftOf(rule({ once: true, action: "notify" }), true).once).toBe(true);
    expect(draftOf(rule({ bufferPct: pct(7), bufferDefault: false }), true).bufferPct).toBe("7");
    expect(draftOf(rule({ bufferPct: pct(7.5), bufferDefault: false }), true).bufferPct).toBe("7.5");
    expect(draftOf(rule({ bufferPct: pct(5), bufferDefault: true }), true).bufferPct).toBe("");
    expect(draftOf(rule({ kind: "alert", bufferPct: pct(7), bufferDefault: false }), true).bufferPct).toBe("");
  });
  test("only 가격 알림 sends a direction, the person's (the protocol's draft); every other kind's is the server's", () => {
    expect(toRuleDraft(draft({ direction: "above" }), "SOXL", true)).toEqual({ symbol: "SOXL", kind: "stop", action: "notify", until: null, once: false, bufferPct: null, price: 27 });
    expect(toRuleDraft(draft({ kind: "target", action: "call" }), "SOXL", true, 2)).toEqual({ symbol: "SOXL", kind: "target", action: "call", until: null, once: false, price: 27, level: 2 });
    expect(toRuleDraft(draft({ kind: "alert", direction: "above" }), "SOXL", true)?.direction).toBe("above");
    expect(toRuleDraft(draft({ kind: "alert", direction: "below" }), "SOXL", true)?.direction).toBe("below");
    // a rule row's "inside" never reaches an alert's draft as such
    expect(toRuleDraft(draft({ kind: "alert", direction: "inside" }), "SOXL", true)?.direction).toBe("below");
    expect(toRuleDraft(draft({ kind: "resistance", direction: "above", price: "34.10" }), "SOXL", true)).not.toHaveProperty("direction");
  });
  test("a range for 매수 검토: both ends, the upper above the lower (equal ends are no range)", () => {
    expect(toRuleDraft(draft({ kind: "buy_zone", lo: "30", hi: "31.50" }), "SOXL", false)).toEqual({ symbol: "SOXL", kind: "buy_zone", action: "notify", until: null, once: false, lo: 30, hi: 31.5 });
    expect(toRuleDraft(draft({ kind: "buy_zone", lo: "31.5", hi: "30" }), "SOXL", false)).toBeNull();
    // the same price at both ends is no range (the server answers 400 to lo == hi; the app never sends it: lead 0519 I7)
    expect(toRuleDraft(draft({ kind: "buy_zone", lo: "30", hi: "30" }), "SOXL", false)).toBeNull();
    expect(toRuleDraft(draft({ kind: "buy_zone", lo: "30", hi: "30.00" }), "SOXL", false)).toBeNull();
    expect(toRuleDraft(draft({ kind: "buy_zone", lo: "30", hi: "" }), "SOXL", false)).toBeNull();
  });
  test("nothing sendable without a price; a sale the symbol cannot make is never sent", () => {
    expect(toRuleDraft(draft({ price: "" }), "SOXL", true)).toBeNull();
    expect(toRuleDraft(draft({ action: "sell" }), "SOXL", false)?.action).toBe("notify");
    expect(toRuleDraft(draft({ action: "sell" }), "SOXL", true)?.action).toBe("sell");
    expect(toRuleDraft(draft({ kind: "target", action: "sell" }), "SOXL", true)?.action).toBe("call");
  });
});

describe("한 번 알리고 멈추기, 장중 버퍼 and what a change sends (DD 2042-b §1–§2, agent-runtime 2052 D3)", () => {
  test("once is offered on every rule but a stop that sells, and sent only where offered", () => {
    expect(canOnce("stop", "sell")).toBe(false);
    for (const a of ["notify", "call"] as const) expect(canOnce("stop", a)).toBe(true);
    for (const k of ["target", "buy_zone", "alert", "resistance", "invalidate"] as const) expect(canOnce(k, "call")).toBe(true);
    expect(toRuleDraft(draft({ once: true }), "SOXL", true)?.once).toBe(true);
    expect(toRuleDraft(draft({ once: true, action: "sell" }), "SOXL", true)?.once).toBe(false);
    // a sale the symbol cannot make becomes 알림, and then once may go
    expect(toRuleDraft(draft({ once: true, action: "sell" }), "SOXL", false)?.once).toBe(true);
    expect(toRuleDraft(draft({ kind: "resistance", price: "34.10", direction: "above", once: true }), "SOXL", true)?.once).toBe(true);
  });
  test("장중 버퍼: empty is the default (null), 1 to 20 with decimals, anything else holds the draft back", () => {
    expect(parseBufferPct("")).toBeNull();
    expect(parseBufferPct(" ")).toBeNull();
    expect(parseBufferPct("7")).toBe(7);
    expect(parseBufferPct("7.5")).toBe(7.5);
    expect(parseBufferPct("7%")).toBe(7);
    expect(parseBufferPct("1")).toBe(1);
    expect(parseBufferPct("20")).toBe(20);
    for (const bad of ["0", "0.5", "20.5", "21", "abc", "-3", "7..5", ".5"]) expect(parseBufferPct(bad)).toBeUndefined();
    expect(toRuleDraft(draft({ bufferPct: "7" }), "SOXL", true)?.bufferPct).toBe(7);
    expect(toRuleDraft(draft({ bufferPct: "" }), "SOXL", true)?.bufferPct).toBeNull();
    expect(toRuleDraft(draft({ bufferPct: "25" }), "SOXL", true)).toBeNull();
    // only a stop has one: a leftover field on another kind is neither sent nor checked
    expect(toRuleDraft(draft({ kind: "target", action: "call", bufferPct: "25" }), "SOXL", true)).not.toHaveProperty("bufferPct");
    expect(BUFFER_RANGE).toBe("장중 버퍼는 1–20% 사이로 정해 주세요.");
  });
  test("a change sends what a rule can change: never its kind, direction or symbol", () => {
    const stop = toRuleDraft(draft({ bufferPct: "7", until: "2026-12-01" }), "SOXL", true)!;
    expect(ruleChanges(stop)).toEqual({ price: 27, action: "notify", until: "2026-12-01", once: false, bufferPct: 7 });
    const zone = toRuleDraft(draft({ kind: "buy_zone", lo: "30", hi: "31.50", once: true }), "SOXL", false)!;
    expect(ruleChanges(zone)).toEqual({ lo: 30, hi: 31.5, action: "notify", until: null, once: true });
    const res = toRuleDraft(draft({ kind: "resistance", price: "34.10", direction: "above", action: "call" }), "SOXL", true)!;
    expect(ruleChanges(res)).toEqual({ price: 34.1, action: "call", until: null, once: false });
  });
});

describe("기한 in KST (DD 2008 §5)", () => {
  test("a week from today by default, nothing before tomorrow, across the KST midnight", () => {
    const late = kst(2026, 11, 26, 23, 30);
    expect(kstDay(late)).toBe("2026-11-26");
    expect(untilDefault(late)).toBe("2026-12-03");
    expect(untilMin(late)).toBe("2026-11-27");
    const early = kst(2026, 11, 27, 0, 10); // still the 26th in UTC
    expect(untilDefault(early)).toBe("2026-12-04");
    expect(untilMin(early)).toBe("2026-11-28");
  });
});

describe("sentences DD wrote for the screen", () => {
  test("the once switch says what will happen (DD 2042-b §1; a hit or paused rule's note is the server's stateFoot)", () => {
    expect(ONCE_NOTE).toBe("닿으면 한 번 알리고 이 규칙을 멈춰요.");
  });
  test("deleting a live stop sale says what stops; nothing else adds the line", () => {
    expect(deleteNote({ symbol: "SOXL", kind: "stop", action: "sell" }, "real")).toBe("지우면 SOXL이 손절선에 닿아도 팔지 않아요.");
    expect(deleteNote({ symbol: "SOXL", kind: "stop", action: "sell" }, "mock")).toBeNull();
    expect(deleteNote({ symbol: "SOXL", kind: "stop", action: "notify" }, "real")).toBeNull();
    expect(subjectOf("KORU")).toBe("KORU가");
    expect(subjectOf("005930")).toBe("005930이");
    expect(subjectOf("TQQQ")).toBe("TQQQ가");
    expect(subjectOf("000665")).toBe("000665가");
    expect(subjectOf("하늘")).toBe("하늘이");
  });
  test("calls that cannot be placed: said once, and only an unverified number leads to verifying (DD 2010 §4)", () => {
    expect(phoneNotice({ callBlock: "not_verified" })).toEqual({ text: "번호를 인증하지 않아 전화를 걸 수 없어요", verify: true });
    expect(phoneNotice({ callBlock: "not_configured" })).toEqual({ text: "지금은 전화를 걸 수 없어요", verify: false });
    expect(phoneNotice({ callBlock: null })).toBeNull();
  });
  test("the rules footer: the paper mode's meaning before who changes alert prices (DD 2008 §1)", () => {
    expect(rulesFoot("mock", "모시")).toEqual(["모의 주문이라 손절선에 닿아도 주문을 내지 않고, 팔았을 시점과 가격만 기록해요.", "알림 가격은 모시가 혼자 바꾸지 않아요. 바꾸자는 제안은 채팅에서 확인을 받아요."]);
    expect(rulesFoot("real", "하늘")).toEqual(["알림 가격은 하늘이 혼자 바꾸지 않아요. 바꾸자는 제안은 채팅에서 확인을 받아요."]);
  });
  test("a rule row's price phrase stays whole: price, range or 원, with its direction", () => {
    expect(pricePhrase("1차 익절 $36.50 이상")).toEqual(["1차 익절 ", "$36.50 이상", ""]);
    expect(pricePhrase("매수 검토 $30.00–31.50")).toEqual(["매수 검토 ", "$30.00–31.50", ""]);
    expect(pricePhrase("손절 $1,234.50 이하")).toEqual(["손절 ", "$1,234.50 이하", ""]);
    expect(pricePhrase("손절 189,400원 이하")).toEqual(["손절 ", "189,400원 이하", ""]);
    expect(pricePhrase("매수 검토 30,000–31,500원")).toEqual(["매수 검토 ", "30,000–31,500원", ""]);
    expect(pricePhrase("저항 $34.10")).toEqual(["저항 ", "$34.10", ""]);
    expect(pricePhrase("확인 불가")).toBeNull();
  });
});

describe("the screen's tones and groups", () => {
  test("a sale is red only in the live mode", () => {
    expect(isLiveSale({ action: "sell" }, "real")).toBe(true);
    expect(isLiveSale({ action: "sell" }, "mock")).toBe(false);
    expect(isLiveSale({ action: "call" }, "real")).toBe(false);
  });
  test("rule groups follow the watch list, a rule on a symbol no longer watched comes last; no symbol, no group", () => {
    const groups = ruleGroups({ watchlist: [sym("TQQQ", "US"), sym("SOXL", "US", true)], rules: [rule({ id: "a", symbol: "SOXL" }), rule({ id: "b", symbol: "KORU" })] });
    expect(groups.map((g) => [g.symbol, g.rules.map((r) => r.id)])).toEqual([
      ["TQQQ", []],
      ["SOXL", ["a"]],
      ["KORU", ["b"]],
    ]);
    expect(ruleGroups({ watchlist: [], rules: [] })).toEqual([]);
  });
  test("a symbol's market: the watch list's, else six digits are KR", () => {
    expect(marketOf({ watchlist: [] }, "SOXL")).toBe("US");
    expect(marketOf({ watchlist: [] }, "005930")).toBe("KR");
    expect(marketOf({ watchlist: [sym("X1", "KR")] }, "X1")).toBe("KR");
  });
  test("read before saving (DD 0225): only a result in the scroll content, only with save on, for a live sale or a warning", () => {
    const base = { inBody: true, liveSale: false, warning: false, off: false };
    expect(mustSee({ ...base, liveSale: true })).toBe(true);
    expect(mustSee({ ...base, warning: true })).toBe(true);
    expect(mustSee(base)).toBe(false);
    expect(mustSee({ ...base, liveSale: true, warning: true, inBody: false })).toBe(false);
    expect(mustSee({ ...base, liveSale: true, warning: true, off: true })).toBe(false);
    expect(SEE_LABEL).toBe("내용 보기");
  });
  test("read before saving: seen per sentence and warning, nothing before the server has spoken", () => {
    const a = { sentence: "SOXL 손절을 $27.00에서 $26.00으로 바꿔요.", warning: null };
    expect(seenKey(null)).toBeNull();
    expect(seenKey(a)).toBe(seenKey({ ...a }));
    expect(seenKey(a)).not.toBe(seenKey({ ...a, sentence: "SOXL 손절을 $27.00에서 $25.00으로 바꿔요." }));
    expect(seenKey(a)).not.toBe(seenKey({ ...a, warning: "지금 가격 $32.57보다 높아서, 바꾸면 바로 손절 조건이 돼요." }));
  });
  test("② no quote source: the server's sentence on top (caution) and its foot under the group (DD 0225)", () => {
    const foot = "그래서 규칙을 확인하지 않아요. 토스증권을 연결하면 확인해요.";
    expect(watchNotice({ state: "off", text: "지금은 시세를 받지 않아요", foot }, "5분마다 확인해요")).toEqual({ notice: { tone: "caution", text: "지금은 시세를 받지 않아요" }, foot });
  });
  test("② no quote source and no rule (no foot): the row, and the quotes line as the foot", () => {
    expect(watchNotice({ state: "off", text: "지금은 시세를 받지 않아요" }, "5분마다 확인해요")).toEqual({ notice: { tone: "caution", text: "지금은 시세를 받지 않아요" }, foot: "5분마다 확인해요" });
    expect(watchNotice({ state: "off", text: "지금은 시세를 받지 않아요" }, null).foot).toBeUndefined();
  });
  test("② quotes lost: the server's tone and foot", () => {
    expect(watchNotice({ state: "blind", since: 1, tone: "danger", text: "시세를 받지 못하고 있어요 · 00:40부터", foot: "시세 00:40 기준" }, "5분마다 확인해요")).toEqual({
      notice: { tone: "danger", text: "시세를 받지 못하고 있어요 · 00:40부터" },
      foot: "시세 00:40 기준",
    });
  });
  test("② ok and closed: no row, the quotes line (a stray foot is not shown)", () => {
    for (const state of ["ok", "closed"] as const) expect(watchNotice({ state, text: "", foot: "x" }, "5분마다 확인해요")).toEqual({ notice: null, foot: "5분마다 확인해요" });
  });
});

describe("⑥ 투자 설정 (DD 1935 §3-4, DD 2010 §4 / §6, DD 0059 §5, DD 0103-b)", () => {
  const at = kst(2026, 11, 27, 0, 45);
  type Code = "ip_not_allowed" | "auth" | "rate_limited" | "down" | "off";
  const err = (code: Code, text: string) => ({ code, at, text });
  test("times in KST, across UTC's date", () => {
    expect(kstClock(at)).toBe("00:45");
    expect(kstClock(kst(2026, 11, 26, 23, 5))).toBe("23:05");
  });
  test("the 토스증권 row: connected with the last check that worked, or not; off: the server's sentence underneath, no value, nothing to press", () => {
    expect(tossRow({ connected: true, okAt: at, error: null })).toEqual({ value: "연결됨 · 확인 00:45", subtitle: null, opens: true });
    expect(tossRow({ connected: true, okAt: null, error: null })).toEqual({ value: "연결됨", subtitle: null, opens: true });
    expect(tossRow({ connected: false, okAt: null, error: null })).toEqual({ value: "연결 안 됨", subtitle: null, opens: true });
    // the server's text as sent (unlike B1b's, so the screen cannot be writing its own)
    expect(tossRow({ connected: false, okAt: null, error: err("off", "서버 문장: 토스 없음") })).toEqual({ value: null, subtitle: "서버 문장: 토스 없음", opens: false });
    // a refusal leaves the value
    expect(tossRow({ connected: true, okAt: at, error: err("rate_limited", "x") }).value).toBe("연결됨 · 확인 00:45");
  });
  test("the group's top row: the server's words · when; what the person must fix in red, passing refusals as caution; only a cut key opens the sheet", () => {
    expect(tossAlert({ error: err("ip_not_allowed", "막혔어요(IP)") })).toEqual({ tone: "risk", text: "막혔어요(IP) · 00:45", opens: false });
    expect(tossAlert({ error: err("auth", "끊겼어요") })).toEqual({ tone: "risk", text: "끊겼어요 · 00:45", opens: true });
    expect(tossAlert({ error: err("rate_limited", "잠시 막았어요") })).toEqual({ tone: "caution", text: "잠시 막았어요 · 00:45", opens: false });
    expect(tossAlert({ error: err("down", "연결하지 못했어요") })?.tone).toBe("caution");
    expect(tossAlert({ error: err("off", "토스 없음") })).toBeNull();
    expect(tossAlert({ error: null })).toBeNull();
  });
  test("the group's footer: a cut key's why, then the IP sentence only with an IP", () => {
    expect(tossFoot({ error: null, outboundIp: "203.0.113.7" })).toEqual([TOSS_IP_FOOT]);
    expect(tossFoot({ error: null, outboundIp: null })).toEqual([]);
    expect(tossFoot({ error: err("auth", "x"), outboundIp: "203.0.113.7" })).toEqual([TOSS_AUTH_FOOT, TOSS_IP_FOOT]);
    expect(tossFoot({ error: err("off", "토스 없음"), outboundIp: null })).toEqual([]);
    expect(tossFoot({ error: err("ip_not_allowed", "x"), outboundIp: null })).toEqual([]);
    expect(TOSS_AUTH_FOOT).toBe("같은 키를 다른 곳에서 쓰면 이렇게 끊겨요. 모시에만 쓰는 키를 다시 넣어 주세요.");
    // quotes only until B3 (DD 2009 §3): no orders in the IP sentence
    expect(TOSS_IP_FOOT).toBe("토스증권 Open API 설정에서 이 IP를 허용해 주세요. IP가 바뀌면 시세 확인이 멈추고, 바로 알려 드려요.");
  });
  test("연결 확인 only where there is a connection to check", () => {
    expect(canCheckToss({ connected: true, error: null })).toBe(true);
    expect(canCheckToss({ connected: true, error: err("auth", "x") })).toBe(true);
    expect(canCheckToss({ connected: false, error: null })).toBe(false);
    expect(canCheckToss({ connected: false, error: err("off", "x") })).toBe(false);
    // off with a connection on record (team-lead 1308, J7): nothing to check either
    expect(canCheckToss({ connected: true, error: err("off", "x") })).toBe(false);
  });
  test("주문 모드's footer: the paper mode, open orders, then one reason: no device key first, else the server's (DD 2044 §4)", () => {
    const paper = "모의 모드에서는 주문을 내지 않고, 팔았을 시점과 가격만 기록해요.";
    const off = "실제 주문은 아직 준비 중이라 켤 수 없어요.";
    expect(DEVICE_KEY_MISSING).toBe("이 기기에는 기기 키가 없어서 실제 주문을 켤 수 없어요. 기기 키가 있는 기기에서 켜 주세요.");
    expect(modeFoot({ mode: "mock", openOrders: 0, realBlockerText: off }, false)).toStrictEqual([paper, off]);
    expect(modeFoot({ mode: "mock", openOrders: 1, realBlockerText: off }, false)).toStrictEqual([paper, "보내 둔 주문 1건은 체결을 계속 확인해요.", off]);
    // the device key's sentence comes first and alone (DD 2042-b §5): one reason, the first that holds
    expect(modeFoot({ mode: "mock", openOrders: 0, realBlockerText: off }, true)).toStrictEqual([paper, DEVICE_KEY_MISSING]);
    expect(modeFoot({ mode: "mock", openOrders: 0, realBlockerText: null }, true)).toStrictEqual([paper, DEVICE_KEY_MISSING]);
    // nothing blocks it, or still finding out about the key: no reason
    expect(modeFoot({ mode: "mock", openOrders: 0, realBlockerText: null }, false)).toStrictEqual([paper]);
    expect(modeFoot({ mode: "mock", openOrders: 0, realBlockerText: null }, null)).toStrictEqual([paper]);
    // a live mode gives no reason (it is on), whatever the key or the server says
    expect(modeFoot({ mode: "real", openOrders: 2, realBlockerText: off }, true)).toStrictEqual(["보내 둔 주문 2건은 체결을 계속 확인해요."]);
    expect(modeFoot({ mode: "real", openOrders: 0, realBlockerText: null }, false)).toStrictEqual([]);
  });
  test("실제 주문 can be turned on: paper, no blocker, a device key known to be here; off needs none of it (DD 1935 §3-4)", () => {
    expect(canTurnOn({ mode: "mock", realBlockers: [] }, false)).toBe(true);
    expect(canTurnOn({ mode: "mock", realBlockers: ["orders_off"] }, false)).toBe(false);
    expect(canTurnOn({ mode: "mock", realBlockers: ["toss_never_ok"] }, false)).toBe(false);
    expect(canTurnOn({ mode: "mock", realBlockers: [] }, true)).toBe(false);
    expect(canTurnOn({ mode: "mock", realBlockers: [] }, null)).toBe(false);
    expect(canTurnOn({ mode: "real", realBlockers: [] }, false)).toBe(false);
  });
  test("the real-order sheet's own words (DD 1935 §3-5, DD 2042-b §5): the agent's name with its particle", () => {
    expect(REAL_SHEET_TITLE).toBe("실제 주문을 켤까요?");
    expect(REAL_HOLD_LABEL).toBe("길게 눌러 켜기");
    expect(REAL_BUSY_LABEL).toBe("기기 키로 서명하는 중");
    // after one tap (DD 1723): active, the object not said again (the title says it), short enough for 320 x 1.3
    expect(REAL_CONFIRM_LABEL).toBe("한 번 더 누르면 켜요");
    expect(REAL_CONFIRM_HINT).toBe("길게 누르거나, 두 번 눌러 확인해요");
    expect(realSheetLead("모시")).toBe("손절선에 닿으면 모시가 토스증권에 매도 주문을 내요. 아래 종목만 해당해요.");
    expect(realSheetLead("하늘")).toBe("손절선에 닿으면 하늘이 토스증권에 매도 주문을 내요. 아래 종목만 해당해요.");
  });
  test("a refused enable (DD 2044 §4): the server's sentence; stale → the body's new sheet or a read; blocked → the button off", () => {
    const preview = { previewId: "rp_2", expiresAt: 1, targets: [], notHeld: null, bufferFoot: null, empty: { text: "e", foot: "f" }, conditions: [] };
    const stale = "그사이 보유 수량이나 규칙이 바뀌었어요. 바뀐 목록을 확인하고 다시 길게 눌러 주세요.";
    expect(realRefusal({ code: "preview_stale", message: stale, data: { error: "preview_stale", preview } })).toStrictEqual({ text: stale, next: { preview }, blocked: false });
    expect(realRefusal({ code: "preview_stale", message: stale })).toStrictEqual({ text: stale, next: "read", blocked: false });
    expect(realRefusal({ code: "preview_stale", message: stale, data: { preview: { nope: 1 } } })).toStrictEqual({ text: stale, next: "read", blocked: false });
    const blocked = "그사이 실제 주문을 켤 수 없게 됐어요. 토스증권을 연결하면 켤 수 있어요.";
    expect(realRefusal({ code: "real_blocked", message: blocked, data: { realBlockerText: "토스증권을 연결하면 켤 수 있어요." } })).toStrictEqual({ text: blocked, next: null, blocked: true });
    const sig = "기기 키로 확인하지 못해서 켜지 않았어요. 다시 길게 눌러 주세요.";
    expect(realRefusal({ code: "bad_signature", message: sig })).toStrictEqual({ text: sig, next: null, blocked: false });
    expect(realRefusal({ code: "network", message: "서버에 연결하지 못했어요. 네트워크를 확인해 주세요." })).toStrictEqual({ text: "서버에 연결하지 못했어요. 네트워크를 확인해 주세요.", next: null, blocked: false });
  });
  test("전화: the group's sentence before the server's callNote; a call that cannot go out is the top row's, said once", () => {
    expect(callsGroup({ callBlock: null, callNote: "서버: 하루 7통까지예요." })).toEqual({ notice: null, foot: "가격 알림의 전화는 규칙마다 정해요. 서버: 하루 7통까지예요." });
    // the row in ③'s words (a title line, no full stop; DD 1238 §4), the footer the group's sentence alone
    expect(callsGroup({ callBlock: "not_verified", callNote: "서버: 인증 안 됨." })).toEqual({ notice: { text: "번호를 인증하지 않아 전화를 걸 수 없어요", verify: true }, foot: "가격 알림의 전화는 규칙마다 정해요." });
    expect(callsGroup({ callBlock: "not_configured", callNote: "서버: 못 걸어요." })).toEqual({ notice: { text: "지금은 전화를 걸 수 없어요", verify: false }, foot: "가격 알림의 전화는 규칙마다 정해요." });
    expect(callsGroup({ callBlock: "not_verified", callNote: "x" }).notice).toEqual(phoneNotice({ callBlock: "not_verified" }));
    expect(CALL_ROWS.map((r) => [r.key, r.title, r.subtitle ?? null])).toEqual([["stopResult", "손절 결과", "모의 기록, 체결, 실패, 건너뜀"], ["stage", "단계 변화", null], ["expiry", "감시 기간 만료", null]]);
  });
  test("정기 심층판's row in DD 2153 §1's words", () => {
    expect(DECKS_ROW).toEqual({ title: "정기 심층판", subtitle: "미국 장이 있었던 아침과 미국 장 시작 1시간 전에 만들어요" });
  });
  test("잠금 화면 알림's values (DD 0059 §5-4)", () => {
    expect(LOCK_SCREEN_VALUE).toEqual({ on: "켜짐", off: "꺼짐", unsupported: "이 기기에서는 받을 수 없어요" });
  });
});

describe("the symbol screen (DD 0914)", () => {
  test("the route's symbol: ②'s { symbol } or a card's { symbol, ruleId }; anything else is 투자", () => {
    expect(symbolTarget({ symbol: "SOXL" })).toEqual({ symbol: "SOXL", ruleId: null });
    expect(symbolTarget({ symbol: "SOXL", ruleId: "r1" })).toEqual({ symbol: "SOXL", ruleId: "r1" });
    expect(symbolTarget({ symbol: "SOXL", ruleId: "" })).toEqual({ symbol: "SOXL", ruleId: null });
    expect([undefined, {}, { symbol: "" }, { symbol: 7 }, { focus: "mode" }].map((p) => symbolTarget(p as Record<string, unknown> | undefined))).toEqual([null, null, null, null, null]);
  });
  test("an alert's time in KST, as ③'s 닿음 · 11-27 00:45", () => {
    expect(kstStamp(Date.UTC(2026, 10, 26, 15, 45))).toBe("11-27 00:45");
    expect(kstStamp(Date.UTC(2026, 0, 4, 23, 5))).toBe("01-05 08:05");
  });
  test("최근 알림: the symbol-less line when the server sends one, else its title; five at most; no thread or message, no tap", () => {
    const at = Date.UTC(2026, 10, 26, 15, 45);
    const a = (id: string, more: Record<string, unknown> = {}) => ({ id, kind: "stop_near", title: `SOXL이 손절 관찰가에 닿았어요 ${id}`, at, threadId: "t1", messageId: `m${id}`, ...more });
    const rows = alertRows([a("1", { line: "손절 관찰가 도달" }), a("2"), a("3", { threadId: null }), a("4", { messageId: null }), a("5", { line: "" }), a("6")]);
    expect(rows.length).toBe(ALERTS_MAX);
    expect(rows.map((r) => r.text)).toEqual(["손절 관찰가 도달", "SOXL이 손절 관찰가에 닿았어요 2", "SOXL이 손절 관찰가에 닿았어요 3", "SOXL이 손절 관찰가에 닿았어요 4", "SOXL이 손절 관찰가에 닿았어요 5"]);
    expect(rows.map((r) => r.to)).toEqual([{ threadId: "t1", messageId: "m1" }, { threadId: "t1", messageId: "m2" }, null, null, { threadId: "t1", messageId: "m5" }]);
    expect(rows.every((r) => r.when === "11-27 00:45")).toBe(true);
    expect(alertRows([])).toEqual([]);
    expect(ALERTS_EMPTY).toBe("아직 알림이 없어요.");
    // the not-watched screen's title is the app's, a state without a period (DD 2009 §2)
    expect(NOT_WATCHED_TITLE).toBe("감시하지 않는 종목이에요");
  });
  test("the chart's input: the symbol, the server's sentence, levels in levelChart's shape, the currency by market", () => {
    const chart = {
      bars: [{ t: "2026-11-26", o: 32, h: 33, l: 31.5, c: 32.57, v: 1 }],
      levels: [
        { kind: "stop" as const, price: 25.8, label: "손절 $25.80 이하" },
        { kind: "buyZone" as const, price: 30, hi: 31.5, label: "매수 검토 $30.00–$31.50" },
      ],
      asOf: "2026-11-26",
      source: "yahoo" as const,
      aria: "11월 26일 종가 32.57달러. RSI 48.",
      foot: "기준 11월 26일 종가 · Yahoo(지연 시세) · B+",
    };
    const us = chartInputOf({ symbol: "SOXL", market: "US" }, chart);
    expect(us).toEqual({ symbol: "SOXL", bars: chart.bars, levels: [{ kind: "stop", price: 25.8 }, { kind: "buyZone", price: 30, hi: 31.5 }], summary: "11월 26일 종가 32.57달러. RSI 48.", currency: "USD" });
    expect(chartInputOf({ symbol: "005930", market: "KR" }, chart).currency).toBe("KRW");
  });
  test("the chart's foot in two items at its first \" · \" (DD 0816 §1): the basis, then the source with its grade", () => {
    expect(footParts("기준 11월 26일 종가 · Yahoo(지연 시세) · B+")).toStrictEqual(["기준 11월 26일 종가 ·", "Yahoo(지연 시세) · B+"]);
    expect(footParts("기준 11월 26일 종가 · 토스증권 · A")).toStrictEqual(["기준 11월 26일 종가 ·", "토스증권 · A"]);
    // the words are the server's: the two items and one space give the foot back
    expect(footParts("기준 11월 26일 종가 · 토스증권 · A")?.join(" ")).toBe("기준 11월 26일 종가 · 토스증권 · A");
    expect(footParts("기준 11월 26일 종가")).toBeNull();
    expect(footParts(" · B+")).toBeNull();
  });
});
