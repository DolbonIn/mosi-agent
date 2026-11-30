/**
 * The deck's words: figures written with the §0-5 formatter, the model's text with its `{id}` references filled, and
 * the checks on what the model wrote (FA4 #6, #9, #10; DD 1935 §0-6). The model writes no number: a digit in its text is
 * allowed only inside a date, a time or a name (MA20, S&P 500, 10년물), never as a figure.
 */
import { krw, manCount, num, pct, pp, rate, UNKNOWN_TEXT, usd } from "@pickle/quant";
import type { DeckFigure } from "./types";

/** a reference in the model's text: {vix}, {soxl.close} */
export const REF_RE = /\{([A-Za-z0-9_.:-]{1,40})\}/g;

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** a value that only says there is no value (DD 2236: one word, said once) */
export const NO_VALUE = /^\s*(확인 불가|자료 없음)\s*$/;
/**
 * An unknown place's value or as of, blank when all it says is that there is none: the place's mark and word (◌ 확인
 * 불가) say it once (DD 2236, the whole deck by DD 0301 1: the stage conditions, grid11's cells, the short-cover criteria).
 * A known place's text, and the known part an unknown place carries ("2년물 > 상단 · 근원 CPI 확인 불가"), stay.
 */
export const unknownText = (unknown: boolean, v: string): string => (unknown && NO_VALUE.test(v) ? "" : v);

/** a figure's parts: the number, and the estimate's 약 … (추정) around it (drawn smaller beside a hero number) */
export function figureParts(f: DeckFigure): { pre: string; main: string; post: string } {
  const v = f.value;
  if (v == null || !Number.isFinite(v)) return { pre: "", main: UNKNOWN_TEXT, post: "" };
  const d = f.digits;
  let main: string;
  switch (f.format) {
    case "usd":
      main = usd(v);
      break;
    case "krw":
      main = krw(v);
      break;
    case "index":
      main = num(v, d ?? 2);
      break;
    case "rate":
      main = rate(v, d ?? 2);
      break;
    case "pct":
      main = pct(v, d ?? 2);
      break;
    case "pp":
      main = pp(v, d ?? 2);
      break;
    case "spread":
      // a spread's level is a difference too, written %p, without a sign of its own (DD 1520)
      main = `${num(v, d ?? 2)}%p`;
      break;
    case "count":
      // 건 in 만 at 10,000 or more, as the condition texts say it (DD 1729 E: 22만 건, never 220,000건)
      main = f.unit === "건" && d == null ? manCount(v, "건") : `${num(v, d ?? 0)}${f.unit ?? ""}`;
      break;
    case "multiple":
      main = `${num(v, d ?? 1)}배`;
      break;
    case "pm":
      main = `±${num(Math.abs(v), d ?? 1)}%`;
      break;
    case "gap": {
      // team-lead 1309: a stop 25% under the close read "−25.0% 여유" with a sign; the side is a word
      const a = num(Math.abs(v), d ?? 1);
      main = Number(a.replace(/,/g, "")) === 0 ? `${a}%` : `${a}% ${v < 0 ? "아래" : "위"}`;
      break;
    }
  }
  return f.estimate ? { pre: "약 ", main, post: "(추정)" } : { pre: "", main, post: "" };
}

export function figureText(f: DeckFigure): string {
  const p = figureParts(f);
  return p.pre + p.main + p.post;
}

/** the characters a person counts: graphemes, not UTF-16 units */
export function chars(s: string): number {
  return [...new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(s)].length;
}

export interface Filled {
  /** as read: references replaced by their figures */
  plain: string;
  /** escaped HTML, each figure in <span class="fig"> */
  html: string;
  /** the ids it used, and those the data does not have */
  refs: string[];
  missing: string[];
}

/** a text of the model's with its references filled; `words` are the server's phrases the model may also name
 * ({escape_label} → 2단계 경계) */
/**
 * the particle pairs a filled {ref} may take (team-lead 1443 a, DD 1455): after a final consonant, after none. The copula
 * forms are here so {core_unknown}이라 is 5개라 and never 5개가라
 */
export const JOSA: readonly (readonly [string, string])[] = [
  ["이에요", "예요"],
  ["이라", "라"],
  ["이고", "고"],
  ["이나", "나"],
  ["이며", "며"],
  ["이면", "면"],
  ["이었", "였"],
  ["으로", "로"],
  ["과", "와"],
  ["은", "는"],
  ["을", "를"],
  ["이", "가"],
];
/** the one-letter particles count only standing alone (what follows is not Hangul): 이번 has no 이 */
const LONE = new Set(["과", "와", "은", "는", "을", "를", "이", "가"]);
const JOSA_FORMS = JOSA.flatMap(([a, b]) => [a, b]).sort((x, y) => y.length - x.length);

/** the particle written at the start of `rest` (right after a {ref}), the longest form first; none: null */
export function particleAt(rest: string): string | null {
  for (const p of JOSA_FORMS) {
    if (!rest.startsWith(p)) continue;
    if (LONE.has(p) && /^[가-힣]/.test(rest.slice(p.length))) continue;
    return p;
  }
  return null;
}

/** the particle `written` after `filled`, set to its last syllable; anything but a Hangul syllable at the end keeps it */
export function josa(filled: string, written: string): string {
  const code = (filled.trimEnd().at(-1) ?? "").charCodeAt(0) - 0xac00;
  if (!(code >= 0 && code < 11172)) return written;
  const pair = JOSA.find(([a, b]) => a === written || b === written);
  if (!pair) return written;
  const jong = code % 28;
  if (pair[0] === "으로") return jong !== 0 && jong !== 8 ? "으로" : "로";
  return jong !== 0 ? pair[0] : pair[1];
}

export function fill(text: string, figures: Readonly<Record<string, DeckFigure>>, words: Readonly<Record<string, string>> = {}): Filled {
  const refs: string[] = [];
  const missing: string[] = [];
  let plain = "";
  let html = "";
  let at = 0;
  for (const m of text.matchAll(REF_RE)) {
    const id = m[1]!;
    const before = text.slice(at, m.index);
    plain += before;
    html += esc(before);
    const f = figures[id];
    const w = words[id];
    at = m.index! + m[0].length;
    if (f || w != null) {
      refs.push(id);
      const s = f ? figureText(f) : w!;
      plain += s;
      html += `<span class="fig" data-ref="${esc(id)}">${esc(s)}</span>`;
      const p = particleAt(text.slice(at));
      if (p) {
        const j = josa(s, p);
        plain += j;
        html += esc(j);
        at += p.length;
      }
    } else {
      missing.push(id);
      plain += m[0];
      html += esc(m[0]);
    }
  }
  const rest = text.slice(at);
  return { plain: plain + rest, html: html + esc(rest), refs, missing };
}

/**
 * Digits the model may write: dates and times (2026년, 11월 27일, 08:00, 3분기), tenors and windows (10년물, 20거래일,
 * 3개월, 20일선), level ordinals (1차), D-1, upper-case names with digits (MA20, HBM3E, G7, D7, Q3) and a few index
 * names. A slash date (11/27) is not allowed: it reads like a count (3/8). Everything else with a digit is a figure,
 * and figures come from the data.
 */
const ALLOWED_DIGITS: readonly RegExp[] = [
  /\d{4}년/g,
  /\d{4}-\d{1,2}-\d{1,2}/g,
  /\d{1,2}월(\s?\d{1,2}일)?/g,
  /\d{1,2}일(?=[\s(]|$)/g,
  /\d{1,2}:\d{2}/g,
  /\d{1,2}시(\s?\d{1,2}분)?/g,
  /[1-4]분기/g,
  /\d{1,2}년물/g,
  /\d{1,3}(거래일|영업일|개월|주일?|년)(?![0-9])/g,
  /\d{1,3}(일선|주선)/g,
  /[1-3]차(?![0-9])/g,
  /D-\d{1,2}/g,
  /\b[A-Z]{1,5}\d{1,4}[A-Z]?\b/g,
  /S&P\s?500|나스닥\s?100|러셀\s?2000|코스피\s?200|KOSPI\s?200|닛케이\s?225|Nikkei\s?225/g,
  /11지표/g,
];

const ADVERBS = ["매우", "엄청", "굉장히", "정말", "극도로", "완전히", "폭발적", "역대급"];
const HYPE = ["혁신적", "게임체인저", "획기적", "압도적", "판도를 바꿀"];
/** DD 1935 §0-6: no recommendation, no promise */
const ADVICE = ["사세요", "파세요", "매수하세요", "매도하세요", "기회예요", "기회입니다", "지금이 기회", "꼭 사", "꼭 팔", "할 때예요", "할 때입니다"];

export interface TextFault {
  rule: string;
  what: string;
}

/** the checks on one text of the model's (after its references are taken out) */
export function lintModelText(text: string): TextFault[] {
  const out: TextFault[] = [];
  let rest = text.replace(REF_RE, " ");
  for (const re of ALLOWED_DIGITS) rest = rest.replace(re, " ");
  const digit = rest.match(/[^\s]*\d[^\s]*/);
  if (digit) out.push({ rule: "FA4-9", what: `숫자는 데이터 id로 써요: "${digit[0]}"` });
  if (/\p{Extended_Pictographic}/u.test(text)) out.push({ rule: "FA4-10", what: "이모지가 있어요" });
  if (/[!！]/.test(text)) out.push({ rule: "FA4-10", what: "느낌표가 있어요" });
  for (const w of ADVERBS) if (text.includes(w)) out.push({ rule: "FA4-10", what: `과장 부사 "${w}"` });
  for (const w of HYPE) if (text.includes(w)) out.push({ rule: "FA4-6", what: `수사 "${w}"` });
  for (const w of ADVICE) if (text.includes(w)) out.push({ rule: "copy", what: `권유하는 말 "${w}"` });
  // deck-3c (team-lead 1852, DD 1856, 1924): the person reads a deck, not how it is made (real-6: 서버가 그린 보드 ×3, 격자 ×3, 게이지 ×1, each a drawn slide's note on its picture)
  if (text.includes("서버")) out.push({ rule: "B2-server", what: '"서버"는 쓰지 않아요. 이 장의 그림을 가리키는 말은 빼고, 그림에 없는 것만 써요. 다른 장을 가리킬 때는 그 장의 kicker로 불러요' });
  return out;
}

/** a sentence the slide carries (FA4 #1 counts those over 40 characters) */
export const isSentence = (s: string) => /(요|다|음|함|임)[.]?$/.test(s.trim()) || /[.?]$/.test(s.trim());

/** how far an SVG dot is pulled in on each side: the wide form (0.56em) less the narrow one (0.28em), halved */
export const DOT_PULL_EM = 0.14;

/**
 * DD 1704 5: U+00B7 has two forms in the deck's font. After Hangul, or where nothing strong comes before it, Chrome
 * draws the wide one (0.56em); after a Latin letter, the narrow one (0.28em). Every dot is drawn narrow:
 * - HTML: the dot is an inline-block of its own, which Chrome draws in the narrow form. A dot inside a word (탈출·회복)
 *   keeps its word whole in a nowrap span, since under keep-all an inline-block opens a break on each side.
 * - SVG: an inline-block cannot be used, so the dot is held to the wide form (.dot sets locl off) and pulled in by
 *   DOT_PULL_EM on each side: it is drawn, and the next character starts, where the narrow form would put them.
 * Tags, their attributes and <style> are left as they are; only the text between tags changes.
 */
export function narrowDots(html: string): string {
  let svg = 0;
  let text = 0;
  let style = false;
  let pull = false;
  const pulled = (s: string) => `<tspan dx="-${DOT_PULL_EM}em">${s}</tspan>`;
  return html.replace(/<[^>]*>|[^<]+/g, (tok) => {
    if (tok.startsWith("<")) {
      const m = /^<(\/?)([a-zA-Z]+)/.exec(tok);
      if (m) {
        const close = m[1] === "/";
        const name = m[2]!.toLowerCase();
        if (name === "svg" && !tok.endsWith("/>")) svg += close ? -1 : 1;
        else if (name === "text" && svg) {
          text += close ? -1 : 1;
          pull = false;
        } else if (name === "style") style = !close;
      }
      return tok;
    }
    if (style || (!tok.includes("·") && !pull)) return tok;
    if (svg) {
      if (!text) return tok;
      // an entity is one character: &amp; is pulled whole
      return tok.replace(/&#?\w+;|[\s\S]/gu, (ch) => {
        if (ch === "·") {
          pull = true;
          return `<tspan class="dot" dx="-${DOT_PULL_EM}em">·</tspan>`;
        }
        if (!pull) return ch;
        pull = false;
        return pulled(ch);
      });
    }
    return tok.replace(/[^\s]*·[^\s]*/g, (w) => {
      const dots = w.replace(/·/g, '<span class="dot">·</span>');
      return w === "·" ? dots : `<span class="nw">${dots}</span>`;
    });
  });
}
