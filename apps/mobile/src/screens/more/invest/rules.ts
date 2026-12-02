import { josa } from "../format";
import type {
  InvestRealPreview,
  InvestAction,
  InvestDirection,
  InvestOverview,
  InvestRuleChanges,
  InvestRuleDraft,
  InvestRuleKind,
  InvestRulePreview,
  InvestRuleRow,
  InvestSettingsView,
  InvestStagesDetail,
  InvestSymbolDetail,
  InvestSymbolRow,
  InvestWatch,
} from "@pickle/protocol";
import type { ChartInput } from "../../../ui/investChartFit";
import { STAGE_UNKNOWN, stageEmptyLine } from "../../../ui/Invest";

/**
 * What the 투자 screen decides itself (everything it shows as a number or a rule sentence is the server's text):
 * which rules the sheet edits and what it may offer, the draft it sends, the 기한 dates, and the few sentences DD wrote
 * for the screen (DD 1935 §3, DD 2008, DD 2010 §1/§4/§7). Pure functions, unit-tested in qa/invest-rules.test.ts.
 */

/**
 * The kinds 규칙 추가 makes (DD 1935 §3-3). Resistance and invalidate rows come only from strategy proposals; the
 * sheet edits them too (price, 알림 · 전화, 기한) and deletes them, but never changes their kind (DD 2015-b).
 */
export const NEW_KINDS = ["stop", "target", "buy_zone", "alert"] as const;
export type NewKind = (typeof NEW_KINDS)[number];
export const KIND_WORD: Record<NewKind, string> = { stop: "손절", target: "익절", buy_zone: "매수 검토", alert: "가격 알림" };
export const isNewKind = (kind: InvestRuleKind): kind is NewKind => (NEW_KINDS as readonly string[]).includes(kind);

/** a kind's own word when the server's row text has none to give */
const RULE_WORD: Record<InvestRuleKind, string> = { ...KIND_WORD, resistance: "저항", invalidate: "전략 무효화" };

/**
 * a rule's word as its row says it, the server's text before the price: "1차 익절 $36.50 이상" → "1차 익절", "저항
 * $34.10" → "저항"; the kind's word when the text has no price (확인 불가)
 */
export function ruleWord(r: Pick<InvestRuleRow, "kind" | "level" | "left">): string {
  const before = pricePhrase(r.left)?.[0].trim();
  if (before) return before;
  return r.kind === "target" && r.level ? `${r.level}차 익절` : RULE_WORD[r.kind];
}

/**
 * the sheet's title: "SOXL 규칙 추가"; a rule's sheet names it as its row does, "SOXL 손절", "SOXL 1차 익절", "SOXL
 * 저항" (DD 2135): a rule's kind is not changed there (PATCH has no kind), so the title says it instead of a control
 */
export function sheetTitle(symbol: string, rule: Pick<InvestRuleRow, "kind" | "level" | "left"> | null): string {
  return rule ? `${symbol} ${ruleWord(rule)}` : `${symbol} 규칙 추가`;
}

/** a stop may sell, and only on a held symbol; nothing else ever does (G6: no automatic buy, no take-profit sale) */
export const canSell = (kind: InvestRuleKind, held: boolean) => kind === "stop" && held;

/** the 닿으면 choices: 알림 and 전화 for every kind, 매도 for a held stop */
export const actionChoices = (kind: InvestRuleKind, held: boolean): InvestAction[] => (canSell(kind, held) ? ["notify", "call", "sell"] : ["notify", "call"]);

/** what happens by default (DD 2010 §4): take-profit calls (G7), a held stop sells, the rest notify */
export function defaultAction(kind: InvestRuleKind, held: boolean): InvestAction {
  if (kind === "target") return "call";
  if (kind === "stop") return held ? "sell" : "notify";
  return "notify";
}

/** the direction a kind fixes; null = the person picks (가격 알림) or the server's stays (저항, 무효화) */

/** 한 번 알리고 멈추기 is offered on every rule but a stop that sells: a sale happens once anyway (DD 2042-b §1) */
export const canOnce = (kind: InvestRuleKind, action: InvestAction) => !(kind === "stop" && action === "sell");

/** what the sheet holds while the person edits */
export interface Draft {
  kind: InvestRuleKind;
  price: string;
  lo: string;
  hi: string;
  direction: InvestDirection;
  action: InvestAction;
  /** "YYYY-MM-DD" (KST) or null: no end */
  until: string | null;
  once: boolean;
  /** a stop's 장중 버퍼 field: "" = the operating default */
  bufferPct: string;
}

/** a typed price: digits with an optional decimal part, commas and $ or 원 allowed; zero and words refused */
export function parsePrice(text: string): number | null {
  const t = text.replace(/[\s,$원]/g, "");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const v = Number(t);
  return v > 0 && Number.isFinite(v) ? v : null;
}

/**
 * a typed 장중 버퍼: "" is the default (null), else a number from 1 to 20 with an optional decimal part ("7", "7.5",
 * "7%"); undefined = not a buffer the server takes
 */
export function parseBufferPct(text: string): number | null | undefined {
  const t = text.replace(/[\s%]/g, "");
  if (t === "") return null;
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
  const v = Number(t);
  return v >= 1 && v <= 20 ? v : undefined;
}
export const BUFFER_RANGE = "장중 버퍼는 1–20% 사이로 정해 주세요.";

/** a number's server text as a field shows it: "$25.80" → "25.80", "189,400원" → "189400", "7%" → "7" */
const fieldText = (n: { v: number | null; text: string } | undefined) => (n && n.v !== null ? n.text.replace(/[\s$,원%]/g, "") : "");

/** the sheet's draft for a rule, or a new one on a symbol */
export function draftOf(rule: InvestRuleRow | null, held: boolean): Draft {
  if (!rule) return { kind: "stop", price: "", lo: "", hi: "", direction: "below", action: defaultAction("stop", held), until: null, once: false, bufferPct: "" };
  return {
    kind: rule.kind,
    price: fieldText(rule.price),
    lo: fieldText(rule.lo),
    hi: fieldText(rule.hi),
    direction: rule.direction,
    action: rule.action,
    until: rule.until,
    once: rule.once === true,
    // a buffer the person set shows as typed; the default leaves the field empty (its placeholder says the default)
    bufferPct: rule.kind === "stop" && rule.bufferDefault === false ? fieldText(rule.bufferPct) : "",
  };
}

/** what the draft sends, or null while it cannot be sent (a missing or bad price, a range upside down) */
export function toRuleDraft(d: Draft, symbol: string, held: boolean, level?: 1 | 2 | 3): InvestRuleDraft | null {
  const action: InvestAction = d.action === "sell" && !canSell(d.kind, held) ? defaultAction(d.kind, false) : d.action;
  const once = d.once && canOnce(d.kind, action);
  let buffer = {};
  if (d.kind === "stop") {
    const pct = parseBufferPct(d.bufferPct);
    if (pct === undefined) return null;
    buffer = { bufferPct: pct };
  }
  const base = { symbol, kind: d.kind, action, until: d.until, once, ...buffer };
  if (d.kind === "buy_zone") {
    const lo = parsePrice(d.lo);
    const hi = parsePrice(d.hi);
    if (lo === null || hi === null || hi <= lo) return null;
    return { ...base, lo, hi };
  }
  const price = parsePrice(d.price);
  if (price === null) return null;
  // only a price alert says which way (the protocol's draft): every other kind's direction is the server's
  const direction = d.kind === "alert" ? { direction: d.direction === "above" ? ("above" as const) : ("below" as const) } : {};
  return { ...base, price, ...direction, ...(d.kind === "target" && level ? { level } : {}) };
}

/** PATCH's `changes` from a draft: what a rule can change (agent-runtime 2052 D3), never its kind, direction or symbol */
export function ruleChanges(d: InvestRuleDraft): InvestRuleChanges {
  const c: InvestRuleChanges = { action: d.action, until: d.until ?? null, once: d.once === true };
  if (d.kind === "buy_zone") Object.assign(c, { lo: d.lo, hi: d.hi });
  else c.price = d.price;
  if (d.kind === "stop") c.bufferPct = d.bufferPct ?? null;
  return c;
}

// ─────────────────────────── 기한 (DD 2008 §5) ───────────────────────────

const KST = 9 * 3_600_000;
const DAY = 86_400_000;

/** the KST calendar day `plus` days from `now`: "2026-12-04" */
export const kstDay = (now: number, plus = 0) => new Date(now + KST + plus * DAY).toISOString().slice(0, 10);

/** switching 기한 on: a week from today (KST), and nothing before tomorrow */
export const untilDefault = (now: number) => kstDay(now, 7);
export const untilMin = (now: number) => kstDay(now, 1);

// ─────────────────────────── sentences DD wrote for the screen ───────────────────────────

/** under the 한 번 알리고 멈추기 switch while it is on (DD 2042-b §1) */
export const ONCE_NOTE = "닿으면 한 번 알리고 이 규칙을 멈춰요.";

/** a symbol with 이/가 as it is read: SOXL(엘)이, KORU(유)가, 005930(영)이 */
export function subjectOf(symbol: string): string {
  const ch = symbol.trim().slice(-1).toUpperCase();
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return josa(symbol, "이가");
  return `${symbol}${/[LMNR013678]/.test(ch) ? "이" : "가"}`;
}

/** above 규칙 지우기 when the rule is a live stop sale (DD 2008 §5) */
export const deleteNote = (r: Pick<InvestRuleRow, "symbol" | "kind" | "action">, mode: InvestOverview["mode"]) =>
  mode === "real" && r.kind === "stop" && r.action === "sell" ? `지우면 ${subjectOf(r.symbol)} 손절선에 닿아도 팔지 않아요.` : null;

/** why calls cannot be placed now (DD 2010 §4), and whether verifying the number fixes it; null when they can */
export function phoneNotice(s: Pick<InvestSettingsView, "callBlock">): { text: string; verify: boolean } | null {
  if (s.callBlock === "not_verified") return { text: "번호를 인증하지 않아 전화를 걸 수 없어요", verify: true };
  if (s.callBlock === "not_configured") return { text: "지금은 전화를 걸 수 없어요", verify: false };
  return null;
}

/**
 * ③ footer, a paragraph each: the paper mode's meaning first (DD 2008 §1), then who changes alert prices (G8-5). Two
 * paragraphs, not one block of three sentences: at 320 / 130 % the sentence layout of one block took two lines more
 */
export function rulesFoot(mode: InvestOverview["mode"], agentName: string): string[] {
  const own = `알림 가격은 ${josa(agentName, "이가")} 혼자 바꾸지 않아요. 바꾸자는 제안은 채팅에서 확인을 받아요.`;
  return mode === "mock" ? ["모의 주문이라 손절선에 닿아도 주문을 내지 않고, 팔았을 시점과 가격만 기록해요.", own] : [own];
}

/**
 * a rule row's price phrase, to keep on one line: "1차 익절 $36.50 이상" → ["1차 익절 ", "$36.50 이상", ""]; the
 * server's text otherwise as it is (null). At 320 / 130 % the row broke "$36.50 / 이상" and, in WebKit, "$30. / 00–31.50"
 */
export function pricePhrase(text: string): [string, string, string] | null {
  const m = /(?:\$\d[\d,]*(?:\.\d+)?(?:–\d[\d,]*(?:\.\d+)?)?|\d[\d,]*(?:–\d[\d,]*)?원)(?:\s+(?:이하|이상))?/.exec(text);
  return m ? [text.slice(0, m.index), m[0], text.slice(m.index + m[0].length)] : null;
}

/**
 * Read before saving (DD 0225 §invest-4): when the result is too tall to pin and sits in the scroll content, a live sale
 * (the real mode, 매도) or a --danger warning cannot be saved until its block has been fully in view once; till then the
 * one button says 내용 보기 and scrolls to it. Only while the save is otherwise on (nothing to save, nothing to read
 * first). Seen is kept per sentence and warning: a new one off screen asks again.
 */
export function mustSee(o: { inBody: boolean; liveSale: boolean; warning: boolean; off: boolean }): boolean {
  return o.inBody && !o.off && (o.liveSale || o.warning);
}
export const seenKey = (p: Pick<InvestRulePreview, "sentence" | "warning"> | null): string | null => (p ? `${p.sentence}\n${p.warning ?? ""}` : null);
export const SEE_LABEL = "내용 보기";

/** a live sale's action word is red (DD 1935 §1: "실제" in --danger) */
export const isLiveSale = (r: Pick<InvestRuleRow, "action">, mode: InvestOverview["mode"]) => r.action === "sell" && mode === "real";

/**
 * ② 감시 종목's top row and foot (DD 0225). No quote source (off) and quotes lost (blind) both say so in the server's
 * words at the top of the group, in its tone (caution unless the server says danger), and the group's foot is the
 * server's watch foot when it sends one, else its quotes line. Outside the run window (closed) and ok: no row.
 */
export function watchNotice(w: InvestWatch, quotesFoot: string | null | undefined): { notice: { tone: "danger" | "caution"; text: string } | null; foot: string | undefined } {
  const says = w.state === "off" || w.state === "blind";
  return { notice: says ? { tone: w.tone ?? "caution", text: w.text } : null, foot: (says ? w.foot : undefined) ?? quotesFoot ?? undefined };
}

/** ③ groups: one per watched symbol in the list's order, then any symbol a rule still names */
export function ruleGroups(o: Pick<InvestOverview, "watchlist" | "rules">): { symbol: string; rules: InvestRuleRow[] }[] {
  const order = [...o.watchlist.map((w) => w.symbol), ...o.rules.map((r) => r.symbol)].filter((s, i, a) => a.indexOf(s) === i);
  return order.map((symbol) => ({ symbol, rules: o.rules.filter((r) => r.symbol === symbol) }));
}

/** a symbol's market: the watch list's, else six digits are KR (agent-runtime 2006 §5) */
export const marketOf = (o: Pick<InvestOverview, "watchlist">, symbol: string): "US" | "KR" => o.watchlist.find((w) => w.symbol === symbol)?.market ?? (/^\d{6}$/.test(symbol) ? "KR" : "US");

export const isHeld = (o: Pick<InvestOverview, "watchlist">, symbol: string) => !!o.watchlist.find((w) => w.symbol === symbol)?.holding;

// ── ⑥ 투자 설정 (DD 1935 §3-4, DD 2010 §4 / §6, DD 0059 §5, DD 0103-b A–C) ──

/** 00:45 in KST (the screen's data lines: times of a check, a refusal) */
export function kstClock(ms: number): string {
  const d = new Date(ms + KST);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

type Toss = InvestSettingsView["toss"];

/**
 * The 토스증권 row (DD 0103-b A): its value (연결됨 · 확인 00:45 / 연결됨 / 연결 안 됨) and whether it opens the one
 * connection sheet. A server that has no Toss at all (`off`) gives no value: its own sentence is the row's second line,
 * and there is nothing to press (connecting would change nothing). A refusal leaves the value as it is (the row above says it).
 */
export function tossRow(t: Pick<Toss, "connected" | "okAt" | "error">): { value: string | null; subtitle: string | null; opens: boolean } {
  if (t.error?.code === "off") return { value: null, subtitle: t.error.text, opens: false };
  if (!t.connected) return { value: "연결 안 됨", subtitle: null, opens: true };
  return { value: t.okAt ? `연결됨 · 확인 ${kstClock(t.okAt)}` : "연결됨", subtitle: null, opens: true };
}

/**
 * The row at the top of the 토스증권 group: the server's words · when (DD 0103-b A). What the person must fix (a key cut
 * off, a refusal by the allowed IP) in --danger; a passing refusal or no answer as caution. Only a cut key opens the
 * connection sheet (to put the key in again); the IP's fix is the 허용 IP row below. None for `off` (said on the row).
 */
export function tossAlert(t: Pick<Toss, "error">): { tone: "risk" | "caution"; text: string; opens: boolean } | null {
  const e = t.error;
  if (!e || e.code === "off") return null;
  const fix = e.code === "ip_not_allowed" || e.code === "auth";
  return { tone: fix ? "risk" : "caution", text: `${e.text} · ${kstClock(e.at)}`, opens: e.code === "auth" };
}

/** the IP row's sentence: quotes only until B3 (DD 2009 §3, as keyFoot in DD 1238 §1); B3 puts "시세 확인과 주문이" back */
export const TOSS_IP_FOOT = "토스증권 Open API 설정에서 이 IP를 허용해 주세요. IP가 바뀌면 시세 확인이 멈추고, 바로 알려 드려요.";
export const TOSS_AUTH_FOOT = "같은 키를 다른 곳에서 쓰면 이렇게 끊겨요. 모시에만 쓰는 키를 다시 넣어 주세요.";

/**
 * The 토스증권 group's footer, a paragraph each: why a key was cut off (DD 2010 §6), then the IP's sentence, which
 * goes with the 허용 IP row: no IP from the server, no row and no sentence (DD 0103-b A).
 */
export function tossFoot(t: Pick<Toss, "error" | "outboundIp">): string[] {
  return [...(t.error?.code === "auth" ? [TOSS_AUTH_FOOT] : []), ...(t.outboundIp ? [TOSS_IP_FOOT] : [])];
}

/** 연결 확인 is offered where there is a connection to check */
export const canCheckToss = (t: Pick<Toss, "connected" | "error">) => t.connected && t.error?.code !== "off";

/** a device that cannot sign the sheet (DD 2042-b §5): the app's own reason, before the server's (DD 2044 §4 1) */
export const DEVICE_KEY_MISSING = "이 기기에는 기기 키가 없어서 실제 주문을 켤 수 없어요. 기기 키가 있는 기기에서 켜 주세요.";

/**
 * Whether 실제 주문 can be turned on here (B3b, DD 1935 §3-4): paper, nothing the server names blocks it, and this
 * device has a key to sign the sheet with (`keyless` null while that is being found out: not yet). Turning it off
 * needs none of these: it is the safe side, at once.
 */
export const canTurnOn = (s: Pick<InvestSettingsView, "mode" | "realBlockers">, keyless: boolean | null): boolean =>
  s.mode === "mock" && s.realBlockers.length === 0 && keyless === false;

/**
 * 주문 모드's footer (DD 1935 §3-4, DD 2044 §4): what the paper mode does, orders still being checked, and in paper mode
 * why it cannot be turned on: one sentence, the first that holds — no device key (the app's), else the server's
 * realBlockerText (the switch off, no connection, a refusal or a pause, no check yet).
 */
export function modeFoot(s: Pick<InvestSettingsView, "mode" | "openOrders" | "realBlockerText">, keyless: boolean | null): string[] {
  const out: string[] = [];
  if (s.mode === "mock") out.push("모의 모드에서는 주문을 내지 않고, 팔았을 시점과 가격만 기록해요.");
  if (s.openOrders > 0) out.push(`보내 둔 주문 ${s.openOrders}건은 체결을 계속 확인해요.`);
  const why = s.mode !== "mock" ? null : keyless ? DEVICE_KEY_MISSING : s.realBlockerText;
  if (why) out.push(why);
  return out;
}

/** the real-order sheet's own words (DD 1935 §3-5, DD 2042-b §5); the rest of it is the server's */
export const REAL_SHEET_TITLE = "실제 주문을 켤까요?";
export const REAL_HOLD_LABEL = "길게 눌러 켜기";
export const REAL_BUSY_LABEL = "기기 키로 서명하는 중";
/** the button after one tap (ui/Button confirm: a second tap within 3 s, or the hold): what the person does, in the
 * active voice of the app's other confirms (지워요 · 로그아웃해요); the title already says what (DD 1723) */
export const REAL_CONFIRM_LABEL = "한 번 더 누르면 켜요";
export const REAL_CONFIRM_HINT = "길게 누르거나, 두 번 눌러 확인해요";
export const realSheetLead = (agentName: string) => `손절선에 닿으면 ${josa(agentName, "이가")} 토스증권에 매도 주문을 내요. 아래 종목만 해당해요.`;

/**
 * What a refused enable does to the sheet (DD 2044 §4): the server's sentence above the button, the sheet left open.
 * preview_stale: the new list (the body's sheet, else read again) and the button back to its start; real_blocked: the
 * button off (the screen behind reads the reason again); anything else (bad_signature, a device unknown, no answer):
 * the button back, to press again.
 */
export function realRefusal(err: { code: string; message: string; data?: Record<string, unknown> }): {
  text: string;
  next: { preview: InvestRealPreview } | "read" | null;
  blocked: boolean;
} {
  if (err.code === "preview_stale") {
    const p = err.data?.preview as InvestRealPreview | undefined;
    return { text: err.message, next: p && typeof p.previewId === "string" ? { preview: p } : "read", blocked: false };
  }
  return { text: err.message, next: null, blocked: err.code === "real_blocked" };
}

/**
 * 전화 (DD 0059 §5-3): a call that cannot go out is said once, in a caution row at the top, in the same words as ③'s
 * row (phoneNotice: a title line, no full stop; DD 1238 §4); an unverified number leads to verifying. The footer is the
 * group's sentence before the server's callNote, or alone when the row already says it.
 */
export function callsGroup(s: Pick<InvestSettingsView, "callBlock" | "callNote">): { notice: { text: string; verify: boolean } | null; foot: string } {
  const head = "가격 알림의 전화는 규칙마다 정해요.";
  const notice = phoneNotice(s);
  if (notice) return { notice, foot: head };
  return { notice: null, foot: `${head} ${s.callNote}` };
}

/** the 전화 group's rows: events no rule decides (DD 2010 §4, DD 0103-b C), in the server's keys */
export const CALL_ROWS: { key: keyof InvestSettingsView["calls"]; title: string; subtitle?: string }[] = [
  { key: "stopResult", title: "손절 결과", subtitle: "모의 기록, 체결, 실패, 건너뜀" },
  { key: "stage", title: "단계 변화" },
  { key: "expiry", title: "감시 기간 만료" },
];

/**
 * 정기 심층판 (DD 2153 §1, team-lead 2157b): one switch for both scheduled editions, the morning one after a US session
 * and the one an hour before the US open; the server's scheduledDecks, off by default
 */
export const DECKS_ROW = { title: "정기 심층판", subtitle: "미국 장이 있었던 아침과 미국 장 시작 1시간 전에 만들어요" } as const;

/** this device's lock-screen notifications (DD 0059 §5-4); `none`: the server sends none (push_off), so no row */
export type LockScreen = "on" | "off" | "unsupported" | "none";
export const LOCK_SCREEN_VALUE: Record<Exclude<LockScreen, "none">, string> = { on: "켜짐", off: "꺼짐", unsupported: "이 기기에서는 받을 수 없어요" };

// ── 종목 화면 (DD 1935 §3-2 ② 331, DD 0914) ──

/** the symbol a route is for: `{ symbol }` from ②'s row, or a chat card's 규칙 보기 `{ symbol, ruleId }` (DD 0914 D6) */
export function symbolTarget(params: Record<string, unknown> | undefined): { symbol: string; ruleId: string | null } | null {
  const symbol = params?.symbol;
  if (typeof symbol !== "string" || !symbol) return null;
  return { symbol, ruleId: typeof params?.ruleId === "string" && params.ruleId ? params.ruleId : null };
}

/** 11-27 00:45 in KST: a recent alert's time, in ③'s `닿음 · 11-27 00:45` form (DD 0914 D2) */
export function kstStamp(ms: number): string {
  const d = new Date(ms + KST);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")} ${kstClock(ms)}`;
}

export const ALERTS_EMPTY = "아직 알림이 없어요.";
/** a symbol no longer watched: its screen's empty title, the app's words for the state (DD 2009 §2; the server's
 * sentence is a request, not a title) */
export const NOT_WATCHED_TITLE = "감시하지 않는 종목이에요";
export const ALERTS_MAX = 5;

type SymbolAlert = InvestSymbolDetail["alerts"][number];

/**
 * 최근 알림's rows (DD 0914 D2): the server's words (its symbol-less `line` once it sends one, else its title), the KST
 * time, and where a tap goes; an alert without its thread or message goes nowhere (no chevron)
 */
export function alertRows(alerts: readonly SymbolAlert[]): { id: string; text: string; when: string; to: { threadId: string; messageId: string } | null }[] {
  return alerts.slice(0, ALERTS_MAX).map((a) => {
    const line = (a as { line?: unknown }).line;
    return {
      id: a.id,
      text: typeof line === "string" && line ? line : a.title,
      when: kstStamp(a.at),
      to: a.threadId && a.messageId ? { threadId: a.threadId, messageId: a.messageId } : null,
    };
  });
}

/**
 * The chart's foot as two items, split at its first " · " (DD 0816 §1, DD 2224): the basis with its dot, then the source
 * with its grade (the grade is that source's). The words stay the server's; null when it has no " · " to split at.
 */
export function footParts(foot: string): [string, string] | null {
  const i = foot.indexOf(" · ");
  return i > 0 ? [foot.slice(0, i + 2), foot.slice(i + 3)] : null;
}

/**
 * The server's chart as ui/InvestChart's input (DD 1442, agent-runtime 1534): the symbol for the picture's name, the
 * server's sentence after it, its levels in levelChart's shape (the rule's words stay on the rule rows), the currency
 * from the row's market (won: whole numbers and 원 in the crosshair's reading).
 */
export function chartInputOf(row: Pick<InvestSymbolRow, "symbol" | "market">, chart: NonNullable<InvestSymbolDetail["chart"]>): ChartInput {
  return {
    symbol: row.symbol,
    bars: chart.bars,
    levels: chart.levels.map((l) => (l.hi === undefined ? { kind: l.kind, price: l.price } : { kind: l.kind, price: l.price, hi: l.hi })),
    summary: chart.aria,
    currency: row.market === "KR" ? "KRW" : "USD",
  };
}

// ───────────────────────────── `11지표와 단계 조건` (DD 0059 §1-4) ─────────────────────────────

/** the screen's title and ①'s row that opens it (DD 0059 §1-3: 1935's `11지표 자세히`, renamed) */
export const STAGES_TITLE = "11지표와 단계 조건";
export const CORE11_TITLE = "핵심 11지표";
export const METHOD_TITLE = "계산 방법";

/**
 * Whether GET /api/invest/stages carried the 11 rows and the three groups (the server sends them once there is a
 * judgment; core11 empty: off, none, a judgment gone between two reads). Whether ① draws a board is ui/Invest's rule
 * (drawable / stageEmptyLine), asked by the screen.
 */
export const hasStageRows = (d: Pick<InvestStagesDetail, "core11" | "groups">): boolean =>
  Array.isArray(d.core11) && d.core11.length > 0 && Array.isArray(d.groups);

/**
 * The one line `11지표와 단계 조건` draws under 핵심 11지표 in place of the rows, or null to draw them. With no board on ①,
 * ①'s own line (ui/Invest's stageEmptyLine: the server's off / none sentence, STAGE_UNKNOWN for a kind this app does
 * not know or a judgment short of a part), even when rows came: rows never stand under a board ① does not draw. A
 * drawn board whose rows did not come (a judgment gone between two reads): STAGE_UNKNOWN.
 */
export const stagesLine = (d: Pick<InvestStagesDetail, "stages" | "core11" | "groups">): string | null =>
  stageEmptyLine(d.stages) ?? (hasStageRows(d) ? null : STAGE_UNKNOWN);
