import { Fragment, useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import "./Text.css";

/**
 * Korean copy that breaks well (FOUNDATION.md › Line breaks). The element holding the copy takes `.t-copy`
 * (text-wrap: pretty: no one-word last line), and the text goes through `Sentences`:
 *   - each sentence of a text of two or more is an inline-block (`.t-s`, pretty inside too), so a short sentence never
 *     starts at the end of a line and wraps mid-way ("…주문을 봐요. 주문은 / 넣지 않아요."): it moves down whole, or
 *     sits beside the one before when both fit. A sentence longer than the line still wraps inside itself.
 *   - tight spots are tied (`.t-tie`, an inline-block: one line while it fits one, wrapping inside only when wider
 *     than the whole line). A word is cut after each "·" and before a "(" that follows Hangul (a Latin letter or
 *     digit keeps it: "presentSheet()"; so does a number's unit after its digits: "7%(직접", "12일(목)"); the pieces
 *     holding "(", "·" or a ")" with more after it are tied, and a <wbr> sits between pieces:
 *     "공연<wbr>(연극·<wbr>뮤지컬·<wbr>콘서트·<wbr>전시)을". So a line may end after "·" or before "(", but never on "(" and
 *     never starts with ")" or "·" — WebKit's text-wrap: pretty picks both, and a nbsp alone does not stop it. The
 *     <wbr> adds no break: a box's edges are breaks already (the same
 *     lines without it, 22,179 blocks in both engines); it is from when ties were nowrap inlines, between which WebKit
 *     never breaks (an empty box there moves WebKit's pretty in 184 of 6,204 blocks). A box, not an inline: with four
 *     nowrap inlines in a line WebKit's pretty laid "찾아" on two lines at once (drawn twice) and left "알려줘요." alone
 *     (k_place_search, 263 px); as boxes it is two clean lines. A box takes no underline from its parent, so tied copy
 *     does not go inside a link.
 *   - a short group is one piece, the spaces in it nbsp: from the word's start (its riders too: "3만 원(약 22달러)")
 *     or its last "·" to the ")", 12 characters at most, and the rest of the piece, its tail, 16 in all, inside the
 *     slot's line ("Yahoo(지연 시세)", "절상률(엔캐리)", "값(토큰 속도)만", "Yahoo(지연 시세)에서", "TQQQ(나스닥 3배)를";
 *     DD 0319 1, DD 0816 1, DD 0612 1: no line breaks inside it, nor before its "("; Chrome and WebKit drew "Yahoo(지연
 *     / 시세)" in 투자's condition row at 390). After a space it starts at its "(" ("3만 원 (부가세 포함)", "Yahoo (지연
 *     시세)"; DD 0612 2: the break at the space stays). Past that it is cut as above ("공연(연극·뮤지컬·콘서트)을"), and
 *     a rider too long with it comes apart at its "(" ("35만 원" | "(약 22달러)이에요.").
 *   - a "·" standing between spaces ("01*** · 3일 전") rides on the word before it over a nbsp: the dot ends its line.
 *     After a line break ("준비물\n· 물") it opens its line and stays, and in a line-clamped slot it stays apart when
 *     the word and the dot would not fit the clamp: a line may then start with "·", but the word keeps its tie
 *     ("쿠팡 · 132,400원 · …" beside 실행 취소, 5 em; with the dot on, "132,400원 ·" was too wide to tie and WebKit split
 *     "132, / 400원").
 *   - a word holding a quote or corner bracket with letters on its inner side is tied: "“내", "줘”처럼", "‘테스트’예요".
 *     Under keep-all both engines still break between ” ’ and the Hangul after it ("기억해 줘” / 처럼 말하면", the
 *     AgentScreen footer at W320), and WebKit between “ ‘ and the Hangul after it ("없어요. “ / 내 생일은"): UAX #14 LB19a
 *     lets East Asian letters break around a quote.
 *   - a number and the unit or counter after it ride together over a nbsp, tied: "3.3만 원", "회비 3만 원은", "10 km를"
 *     (the space keep-all breaks at: "3만 / 원은", the room card at W430). The unit's word may only go on with a particle
 *     or punctuation, or a copula ("원이에요", "곳을", "km,", "원인데요", "개죠"), so "1 일정" or "3 대학로" stay apart;
 *     a run longer than 16 characters is left alone.
 *   - a number's 만 / 억 / 조 and the rest of the same number after the space ride together over a nbsp, tied, the rest's
 *     unit word too: "22만 4,750건이에요.", "3만 5천 원", "1억 2,000만 원" (DD 2226 on MF 2213: "22만 / 4,750건" reads
 *     as two numbers). The rest is one to three digits or one and a comma group, with no date, time, period or ratio
 *     word after it and no 만 / 억 / 조 of its own as big as the head's, so "22만 2026년", "3만 9시", "3만 12월에", "100만
 *     2주", "100만 5시간", "100만 3%", "100만 3할", "10만 20만", "1만 3천만" and "1억 2억" stay apart ("1조 2억 원", "3만 5,000달러",
 *     "1만 500주" ride; DD 0023, DD 0101); past 16 characters or the slot's line the two break at the space as before. A rest with its own unit word riding on it goes with the 만 only with that word too, else
 *     as before: "3만 / 5천 원이고," in a narrow slot, never "3만 5천 / 원이고,".
 *   - a piece holding a number with a separator inside, or a number with % ° ℃ and letters after it, is tied (16
 *     characters at most): "3.3만", "1,200,000원이고", "12:30에", "11:39–11:51", "3~5일", "1/2이고", "2026-11-17이고",
 *     "3%이고" ("~" between digits as "–", DD 1603 R3).
 *     Under keep-all WebKit breaks at the point, comma, colon, slash and en dash ("최대 3. / 3만 원이"), Chrome after a
 *     hyphen or en dash and between % and the Hangul after it ("3.3% / 이고"), both with room on the line for the word.
 *   - a word with a "~" inside after a letter, a letter or digit after it (16 characters at most): "24일~28일에",
 *     "3월~5월까지예요.", "월~금" (DD 1818): Chrome breaks before the "~" ("24일 / ~28일에"), WebKit after it. Wider
 *     than a slot's line it is cut after the "~", the head tied ("[2번~]" | "3번이면"; DD 1954 3: "~3번이면" opening a
 *     line reads as "about 3"). A word ending on a "~" after a letter, marks after it, is one tie too ("좋아요~",
 *     "네~,"; DD 1954 1: Chrome drew "좋아요 / ~ 내일은").
 *   - one-syllable words ride over a nbsp, tied, on the word they belong to (16 characters at most), so none is left
 *     alone at a line's end or start:
 *       forward: a determiner standing alone and the next word ("한 번", "새 메시지", "총 23곳"; "네," with a comma is
 *       an answer and stays), a period noun and the amount after it ("월 최대", "연 4.5%", "주 3회", "일 단위"; "주
 *       정부" and "일 처리" stay apart), an area noun and "단위" ("구 단위까지만");
 *       back: an auxiliary verb on the -아/-어 form before it ("예약해 둔", "적어 줘", "써 볼"; "할 줄" stays apart).
 *     A comparison or equals sign standing alone rides forward on the number after it ("≤ 0", "= −0.18%p", "≥ 3만
 *     원이면"; DD 0612 4: no line ends on the sign), unless that leaves the number's unit behind ("≥" | "123,456,789
 *     원이에요"); after "→" a line may break.
 *   - a time of day rides together over a nbsp, tied (16 characters at most): a part of the day (오전 / 오후, 새벽 / 아침
 *     / 낮 / 저녁 / 밤) and the word after it that starts with the time, particle and all — the hour, then the minutes'
 *     word or 반 after a bare hour ("오전 8시에", "새벽 4시에", "오후 3시 30분까지", "아침 7시 반까지"; 반 alone, with a
 *     particle or a mark: not "반찬", "반값", "반대"), or h:mm and a range ("오후 3:12", "오전 7:30에", "오후 7:12–7:30",
 *     "오전 11:50–오후 1:10"; "~" as "–": "오전 9시~오후 6시"); an opening quote before it too ("‘오후 3:00"). A range
 *     across a part of the day too long for one tie is tied as its head to the dash and its second half, a <wbr> between
 *     ("오전 11:50– / 오후 1:10에", never "11:50–오후 / 1:10에"). A range's head is always one tie (DD 1603 R1): its
 *     part of the day if any, its first time (an hour, with 반 or its minutes, or h:mm) and the dash, a <wbr> after it.
 *     So a range with a part of the day too long for one tie goes as its head and its second half ("낮 12:30~ /
 *     1:30이에요." past 16), and one with none never goes whole: its head is tied ("9시~ / 10시까지", "9시 반~ /
 *     10시"; a clock's range is one number, "12:30~1:30"). What comes before (오늘, a date) and a " · " item after
 *     stay apart, and so do "오전 8시간", "오후 3시에 30분", "어젯밤 10시" and a clock without a part of the day ("3시
 *     30분"). Under keep-all both engines break at its spaces ("첫 판정은 오늘 오전 / 8시에 나와요." at 320 × 130 %),
 *     and Chrome around a "~" too ("오전 9시~ / 오후 6시", "오전 9시 / ~오후 6시", "9시 / ~10시"). The "08:00" of a data line keeps its own
 *     tie and no more ("11월 27일 08:00 판정"). `glued()` keeps the same times together (DD 0517-b, DD 1221).
 *   - a word holding a domain is tied whole, path, particle and all, at any length: "microsoft.com/devicelogin에",
 *     "example.co.kr", "user@example.com". WebKit breaks inside it at "." and "/" ("microsoft. / com/devicelogin에");
 *     a box wider than the line wraps inside instead of running out.
 * No tie is wider than its line where the slot says how narrow its lines get. A box wider than the line wraps inside: it
 * takes the line whole, so what follows goes down a line, and a nbsp at its break is drawn at the next line's start
 * ("고성군문화복지센터&nbsp; / · 강원", the dot 3–4 px in, three lines for two). A slot that can be narrower than its ties
 * gives its narrowest line in em at the width at hand (`copy(text, { line })`, a results row's subtitle beside its time,
 * from its list's width by `useWidth`): with the narrowest phone's line at every width, a tie that fits a wider line
 * comes apart there too ("보내줘” / 라고 입력했다." at 430, "·" opening lines). A line-clamped one gives it as `clamp`
 * (`copy(text, { clamp: 5 })`, the banner body): -webkit-line-clamp counts a box that wraps inside as one line, so a
 * 2-line clamp would show 3.
 * In a narrow cell the copy wraps plainly: a `.t-cell` (a container; ListRow's text column) under 160 px turns pretty and
 * the sentence blocks off, since in a narrow column they only add lines. The ties stay at every width.
 * Not straight into a flex container: each sentence span would be a flex item of its own. Wrap the copy in a span
 * there (TextField's error sits in ContentSwap's span; kakao-chat's Note wrapper does the same).
 * From kakao-chat's Sentences / TiedLine (SkillAccounts.tsx, skill-ui-12 → 24). The check is qa/lib/lines.mjs.
 */

/** a text's sentences: split after ". ", "! " and "? " */
export const sentencesOf = (text: string): string[] => text.trim().split(/(?<=[.!?])\s+/).filter(Boolean);

// a word ending in a number ("3", "3.3만", "1,200", "3천만", "5백"; DD 0328 2), and a unit or counter word after it
// with a particle or a copula ("원이에요", "건이었어요", "개였어요": DD 0023, DD 0131). The present copula's other forms
// (DD 0328 1): a word on 인 / 일 / 죠 / 지 / 라 / 래 / 니 after any unit ("원인데요", "원일 거예요", "개죠", "개지만",
// "개래요"; "3 번지예요" rides too), on 이 / 입 / 임 after a unit with a final consonant only ("건이라서", "명이죠", "원임"),
// so 차이 (a difference: "1조 2조 차이예요") is no 차's word. "원짜리였어요" is no unit's word: 짜리 takes no more after it
const NUM_END = /\d(?:[.,]\d+)*(?:[십백천]?[만억조]|[백천])?$/;
const UNIT =
  /^(?:원|달러|엔|위안|유로|개월|개|명|곳|건|번|회|차|분|초|시간|일|주|년|살|세|층|호|장|권|잔|병|대|마리|점|평|배|인분|인|박|가지|단계|줄|쪽|km|cm|mm|m|kg|g|L|ml|KB|MB|GB|TB|%|℃|도)(?=$|[^\p{L}]|(?:은|는|이|가|을|를|에서|에게|에는|에도|에|의|도|와|과|로|으로|만|까지|부터|씩|쯤|짜리|째|예요|이에요|입니다|이고|이나|이면|이라|이었\p{L}*|였\p{L}*|당|간|가량|여|정도|마다|보다|처럼|밖에|뿐)(?:$|[^\p{L}])|[인일죠지라래니]\p{L}*|(?<=[원엔안월명곳건번분간일년살층장권잔병점평인박줄쪽g])[이입임]\p{L}*)/u;
// after each "·"; before "(" unless a Latin letter or digit holds it ("presentSheet()", "f(x)": no break there to keep)
// or a number's unit right after its digits does ("버퍼 7%(직접 정함)", "12일(목)", "1,200원(할인가)"; DD 1723 1: Chrome
// broke "7% / (직접 정함)"), its unit one of `UNIT`'s; after a space the unit is a word of its own, cut there as before
// ("3만 원" | "(부가세 포함)")
const UNITS = UNIT.source.match(/^\^\(\?:([^)]+)\)/)![1];
const PIECE = new RegExp(`(?<=·)(?=.)|(?<![A-Za-z0-9]|\\d[만천억조]?(?:${UNITS}))(?=\\()`, "u");
// the cut a number's unit holds back, made after all where the piece is wider than the slot's narrowest line: a box
// that does not fit stays plain text, and WebKit ends lines on "(" ("8,000엔( / 내원)")
const PIECE_UNIT = /(?<![A-Za-z0-9])(?=\()/u;
/**
 * a short group ("Yahoo(지연 시세)", "절상률(엔캐리)", "(부가세 포함)"; DD 0319 1, DD 0816 1, DD 0612 1–2: no line
 * breaks inside it): from `start` (`groupStart`) to the ")" closing the "(" at `open`, `GROUP_MAX` characters at most,
 * and its tail on to a "·" or "/" (taken), a "(", a space or the word's end, the whole `GROUP_MAX` + `TAIL_MAX` at
 * most (a particle or a mark after a group of 12: "Yahoo(지연 시세)에서", "TQQQ(나스닥 3배)를", "삼성전자(005930)는";
 * "8,000엔(내원)/" | "온라인", DD 0857 3; a "/" inside the group is its own: "환율(원/달러)이"): the end; else -1. Reads `GROUP_MAX` + `TAIL_MAX` + 1 at most. `tied()` ties it and `glued()` glues it where it fits (one
 * function for both, DD 0612-b); qa/lib/lines.mjs "paren" reads the same (keep the two in step)
 */
// 12: DD's "Yahoo(지연 시세)" whole; at 16, the cap of the other ties, the longer groups ("공연(연극·뮤지컬·콘서트)을",
// "봐요(주문은 하지 않아요).") came out wider than the line in narrow slots. The tail takes the whole to that cap
const GROUP_MAX = 12;
const TAIL_MAX = 4;
const groupEnd = (s: string, start: number, open: number): number => {
  let depth = 0;
  for (let i = open; i < s.length && i < start + GROUP_MAX; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) {
      let e = i + 1;
      while (e < s.length && e - start <= GROUP_MAX + TAIL_MAX && !/[\s(]/.test(s[e]) && !/[·/]/.test(s[e - 1])) e++;
      return e - start <= GROUP_MAX + TAIL_MAX ? e : -1;
    }
  }
  return -1;
};
/**
 * where a group opening on the "(" at `open` starts: back over its word to a space, a "·" or a "/" ending another
 * group's tail (`tailSlash`: "MSFT(마이크로)/" | "AAPL(애플)이에요.", DD 1556 2; a bare one is the word's:
 * "TCP/IP(인터넷)로", "원/달러(USD)예요."), `GROUP_MAX` characters at most (no group starting further back fits). A
 * nbsp is no space here: it joins a rider to its word, so the group holds the rider ("3만 원(약 22달러)이에요." from
 * "3만") or, too long with it, comes apart from it at the "(" as a group after a space does ("35만 원" |
 * "(약 22달러)이에요."). A "(" right after a space starts a group of its own (DD 0612 2:
 * "3만 원 (부가세 포함)"); one right after another "(" is inside that one's ("((지연 시세))"). The cap changes no
 * result (`groupEnd` finds no ")" for a start further back): it bounds the read back in a long word, a "(" every 20
 * characters of a 30,000-character one costing copy() 15 ms with it and 398 ms without (lead 0830)
 */
const groupStart = (s: string, open: number): number => {
  let i = open;
  while (i > 0 && open - i < GROUP_MAX && !/[^\S\u00a0]|·/.test(s[i - 1]) && !tailSlash(s, i)) i--;
  return i;
};
/**
 * where a short group closing on the ")" at `close` starts, its "(" at `open`: `groupStart`, while the two are
 * `GROUP_MAX` characters at most; -1 for a longer one (ui/Invest IvFoot boxes the foot's groups by it, DD 1556 1)
 */
export const groupFrom = (s: string, open: number, close: number): number => {
  const start = groupStart(s, open);
  return close + 1 - start <= GROUP_MAX ? start : -1;
};
/** is `s[j - 1]` a "/" ending a group's tail: a ")" before it within `TAIL_MAX` characters, no space or "(" between */
const tailSlash = (s: string, j: number): boolean => {
  if (s[j - 1] !== "/") return false;
  for (let k = j - 2; k >= 0 && j - 2 - k < TAIL_MAX; k--) {
    if (s[k] === ")") return true;
    if (/[\s(]/.test(s[k])) return false;
  }
  return false;
};
const PIECE_AT = new RegExp(PIECE.source, "gu");
/**
 * a word cut at `PIECE`, never inside a short group in it (`groupStart`, `groupEnd`) that fits `limit`, and cut after
 * such a group's tail ending on "/" when the word goes on ("8,000엔(내원)/" | "온라인", as after a "·"; DD 0857 3)
 */
function piecesOf(word: string, limit: number): string[] {
  if (!word.includes("(")) return word.split(PIECE).filter(Boolean);
  const hold = new Uint8Array(word.length + 1); // 1: no cut here
  const slash: number[] = []; // the ends of held groups whose tails end on "/"
  for (let i = 0; i < word.length; i++) {
    if (word[i] !== "(" || word[i - 1] === "(") continue;
    const start = groupStart(word, i);
    const end = groupEnd(word, start, i);
    if (end > 0 && (limit === Infinity || emWidth(word.slice(start, end)) <= limit)) {
      hold.fill(1, start + 1, end);
      if (word[end - 1] === "/") slash.push(end);
    }
  }
  const cuts = [...[...word.matchAll(PIECE_AT)].map((m) => m.index), ...slash].sort((a, b) => a - b);
  const out: string[] = [];
  let from = 0;
  for (const c of cuts)
    if (c > from && !hold[c]) {
      out.push(word.slice(from, c));
      from = c;
    }
  out.push(word.slice(from));
  return out.filter(Boolean);
}
// the place a number's digits end on, as `NUM_END` reads it: 만 / 억 / 조 (천, 백 or 십 before it: "3천만"), or 천 or 백
const PLACE = /^(?:[십백천]?[만억조]|[백천])/;
// a number ending its word on 만 / 억 / 조 (after 천, 백 or 십 too: "3천만 5천 원"; DD 0131), and the rest of the same
// number after the space: one to three digits or one and a comma group (under 1만), then no digit, separator, or word of
// a date, a time, a period or a ratio ("22만 4,750건", "3만 5천", "1억 2,000만"; "22만 2026년", "3만 9시", "3만 12월에",
// "100만 3일", "5만 2분기", "100만 2주", "100만 3개월", "100만 2달", "100만 5시간", "100만 3%", "100만 3퍼센트", "100만
// 3퍼", "100만 3프로", "100만 3할", "1만 25bp", "3만 2배" are two things; DD 2226, DD 0023 2, DD 0101 1, DD 0131, DD 0328
// 3; "1만 3포인트" is a count and rides). "달러" is money, and 주 after three digits
// or a comma group counts shares (weeks come in one or two: "52주"), so "3만 5,000달러", "1만 500주" and "1만 2,000주"
// ride. A rest whose own 만 / 억 / 조 (after 천, too) is as big as the head's, or bigger, is a number of its own ("10만
// 20만", "1억 2억", "1만 3천만"; `BIG_SIDE` on the head's and what follows the rest's digits; "1조 2억", "1억 3천만"
// ride; DD 0023 1)
const BIG_END = /\d[십백천]?[만억조]$/;
const BIG_NEXT = /^(?:\d{1,3}|\d,\d{3})(?![\d.,:]|시|개월|달(?!러)|퍼|프로|할|bp|[월일분초년%배]|(?<!\d{3})주)/u;
const BIG_SIDE = /^(?:만[십백천]?[만억조]|억[십백천]?[억조]|조[십백천]?조)/u;
/** is `w` the rest of the number word `head` ends (`BIG_END`, `BIG_NEXT`, `BIG_SIDE`) */
const big = (head: string, w: string): boolean => {
  const m = BIG_END.test(head) && BIG_NEXT.exec(w);
  return !!m && !BIG_SIDE.test(head.slice(-1) + w.slice(m[0].length));
};
// a one-syllable determiner standing alone ("한 번", "새 메시지", "총 23곳"; "네," with its comma is an answer, not one),
// and the word after it
const DET = /^(?:이|그|저|새|헌|각|몇|온|총|약|한|두|세|네|첫)$/;
const DET_NEXT = /^[\p{L}\p{N}]/u;
// a one-syllable period noun and the amount after it ("월 최대", "연 4.5%", "주 3회", "일 단위"; not "주 정부", "일 처리"),
// or an area noun and "단위" ("구 단위까지만")
const PER = /^(?:월|연|년|주|일|회)$/;
const PER_NEXT = /^(?:최대|최소|최고|평균|단위|(?:약|총)(?!\p{L})|\d)/u;
const AREA = /^(?:시|군|구|동|읍|면)$/;
const AREA_NEXT = /^단위/;
// a comparison or equals sign standing alone and the number after it ("≤ 0", "= −0.18%p", "≥ 3만"; DD 0612 4): no line
// ends on the sign. After "→" a line may break (DD's invest-8 verdict)
const CMP = /^[=≠<>≤≥]$/;
const CMP_NEXT = /^[−+±-]?\d/;
// a time of day (DD 0301 2, DD 0311-b, DD 0517-b): a part of the day, 오전 / 오후 or 새벽 / 아침 / 낮 / 저녁 / 밤 (an opening
// quote or bracket before it, or a range's dash, "–" or "~" alike: "11:50–오후", "9시~오후"), and the word starting with
// the time, the hour ("8시에", "12시부터"; not "8시간") or h:mm ("3:12", "7:30에", "7:12–7:30"); then, after a bare hour
// that rides on it, the minutes' word ("30분까지") or 반 alone or with a particle ("반에", "반까지"; not "반찬", "반값",
// "반대")
const HALF_DAY = /(?:^[‘“(]?|[–~-])(?:오전|오후|새벽|아침|낮|저녁|밤)$/u;
const HOUR = /^\d{1,2}(?:시(?!간)|:\d{2})/u;
const HOUR_END = /(?:^[‘“(]?|\u00a0|[–~-])(?:오전|오후|새벽|아침|낮|저녁|밤)\u00a0\d{1,2}시$/u;
const MINUTE = /^(?:\d{1,2}분|반(?:쯤|께|경)?(?:에|에는|에도|에서|까지|까지는|까지만|부터|부터는|이|은|을|도|만|이면|이에요|이었어요|이죠|이요|이라|으로|이나)?(?![\p{L}\p{N}]))/u;
// a range across a part of the day too long for one tie ("오전 11:50–오후 1:10에", 19 characters; "오전 11:30~오후
// 9:30까지" as well): its head up to the dash, and the second half's start, the part of the day (with its bare hour once
// that rode on it: "오후 1시" + "30분에")
const RANGE_CUT = /^(.*[–~-])((?:오전|오후|새벽|아침|낮|저녁|밤)(?:\u00a0\d{1,2}시)?)$/u;
// a one-syllable auxiliary verb after the -아/-어 form it leans on ("예약해 둔", "적어 줘", "써 볼"; "할 줄" is no -아/-어).
// The form is read on the decomposed word (NFD): its last syllable ends in ㅏ ㅓ ㅕ ㅐ ㅘ ㅝ ㅙ with no final consonant,
// which holds 아 어 여 해 워 와 and the short forms (써, 가, 봐, 줘, 돼, 켜)
const AUX_PREV = /[\u1161\u1165\u1167\u1162\u116a\u116f\u116b]$/u;
const AUX = /^(?:둔|둘|둬|뒀|준|줄|줘|줬|본|볼|봐|봤)(?![\p{L}\p{N}])/u;
// a number with a separator inside ("3.3", "1,200", "12:30", "1/2", "11–16", "3~5", "2026-11-17"), or with % ° ℃ and
// letters after it ("3%이고")
const NUM_IN = /\d[.,:/–~-]\d|\d[%‰°℃]\p{L}/u;
// a range's head and the second half's digits after it (DD 1603 R1), in a word: its first time (an hour or h:mm; after a
// bare hour, 반 or its minutes) and the dash ("9시~" | "10시까지", "12:30~" | "1:30이에요.", "반~" | "10시")
const RANGE_HEAD = /^((?:\d{1,2}(?:시|:\d{2})|반|\d{1,2}분)[–~-])(\d\S*)$/u;
// a domain: a letter or digit, a point, two Latin letters or more ("microsoft.com", "example.co.kr", "user@example.com");
// the word holding it, path and particle too ("microsoft.com/devicelogin에"), is tied at any length
const URL_IN = /[\p{L}\p{N}]\.[A-Za-z]{2,}/u;
// a "~" inside a word after a letter, before a letter or digit ("24일~28일에", "3월~5월까지", "30분~1시간", "월~금";
// DD 1818): Chrome breaks before it ("24일 / ~28일에"), WebKit after it; the word is one piece. After a digit it is a
// number's ("3~5일", "3~영상" as the number rule has it). A part of the day after it with a time is a range's second half,
// cut off before this is asked ("9시~" | "오후 6시": RANGE_CUT)
const TILDE_IN = /\p{L}~[\p{L}\d]/u;
// a word ending on a "~" after a letter, marks after it ("좋아요~", "네~!"; DD 1954 1: Chrome breaks before it, "좋아요 /
// ~ 내일은"), and the head of a word cut after its "~" (`recut`): one piece
const TILDE_END = /\p{L}~+[.,!?…]*$/u;
// where a word with a "~" inside is cut when it is wider than the slot's line (DD 1954 3): after the "~", as a range's
// head is ("[2번~]" | "3번이면"; "2번 / ~3번이면" reads as "about 3"), never before it
const TILDE_CUT = /(?<=\p{L}~)(?=[\p{L}\d])/u;
const tight = (piece: string) =>
  /[(·\u00a0]/.test(piece) ||
  /[)”’」』]\S|[“‘「『]\S/.test(piece) ||
  (NUM_IN.test(piece) && piece.length <= 16) ||
  (TILDE_IN.test(piece) && piece.length <= 16) ||
  (TILDE_END.test(piece) && piece.length <= 16) ||
  URL_IN.test(piece) ||
  /^\d{1,2}시[–~-]$/.test(piece); // a bare hour's range head ("9시~": Chrome breaks before the "~")
// a character's width in em, never under the system font's: the app's --font-text at every size it draws text at
// (the type tokens 13–34 px × text size 0.9–1.3: 11.7–44.2 px), letter spacing 0, both engines, the widest; every
// assigned code point of the BMP and plane 1 and every 7th of planes 2–3 (the widest of each group in brackets). Marks
// and format characters draw on the character before them and count 0. The first group that holds it counts
const EM: [RegExp, number][] = [
  [/\u20e3/u, 1], // a keycap's frame: "1️⃣" 1.47 = "1" 0.48 + 1
  // marks, the emoji style selector, joiners (not the signs that span the digits after them)
  [/(?![\u0600-\u0605\u06dd\u070f\u0890\u0891\u08e2\u{110bd}\u{110cd}])[\p{Mn}\p{Me}\p{Cf}]/u, 0],
  // Hangul, kana, Han, CJK punctuation, letters and symbols ("ㅋㅋ", "㈜", "㎏") and full-width forms (0.99; wide on
  // purpose: Hangul is 0.87 here and near 1 in other fonts); before them old jamo, compatibility squares and ideographs
  // and five brackets and marks (1.02: "ㆼ", "〚")
  [/[\u1100-\u11ff\u301a\u301b\u3031\u3032\u3037\u3190-\u33ff\ua960-\ua97f\ud7b0-\ud7ff\uf900-\ufaff]/u, 1.03],
  [/[\u3000-\u302d\u3030-\u318f\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3\uff00-\uffef]/u, 1],
  // ASCII and Latin-1 are in LATIN (below); the punctuation past them that copy uses, on steps (the widest of each)
  [/[\t\n\r‘’‚‛]/u, 0.32], // (0.30)
  [/[“”„‟•‣․‧‖‗‐‑]/u, 0.48], // (0.48)
  [/[†‡]/u, 0.56], // (0.52)
  [/–/u, 0.63], // (0.59)
  [/[…—]/u, 0.88], // (0.88)
  [/[←↑→↓₩]/u, 0.97], // (0.92)
  [/[\x00-\xff]/u, 0.67], // control characters
  // emoji, other Latin, Greek and Cyrillic letters, the widest other symbols (1.47: "😀", "ᾯ")
  [/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}]/u, 1.5],
  [/[\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}‰‱⩶⬷\u{1f747}⛟\u{1f76b}⬤⬲⮐⮑⒛]/u, 1.5],
  // other symbols and spaces ("℃" 1.19, "★" 1.03, "①" 0.94)
  [/(?![⸺⸻⬳⨌\u{10198}])[\p{sc=Common}\p{sc=Inherited}]/u, 1.2],
];
// ASCII (U+0020–U+007E) and Latin-1 (U+00A0–U+00FF), each character's own width in thousandths of an em: the widest
// drawn over the app's sizes and both engines (as EM), rounded up; the soft hyphen 0. A table, not steps: by steps a
// Latin word counted 6.6 % over its drawn width (the median of 5,662 strings), so a domain that fits its line came
// apart ("w-clinic-w-eygpq.hatenablog.com ·" 16.47 em drawn, 17.96 by steps, at a 17.04 em line)
const LATIN = (
  "284 314 480 632 632 929 715 300 385 385 475 632 300 475 300 308 632 467 607 630 647 621 640 572 642 640 300 300 " +
  "632 632 632 516 921 676 660 719 730 599 575 750 746 270 541 662 571 877 746 775 638 775 656 640 636 740 676 970 " +
  "682 658 664 385 308 385 632 587 514 555 617 563 617 575 365 612 591 250 249 545 256 873 587 593 613 612 384 527 " +
  "366 587 545 778 527 545 541 385 262 385 632 284 314 632 632 632 632 262 600 514 897 393 664 632 0 696 514 475 " +
  "632 344 357 514 617 600 300 514 265 421 664 783 816 881 516 676 676 676 676 676 676 963 719 599 599 599 599 270 " +
  "270 270 270 759 746 775 775 775 775 775 632 771 740 740 740 740 658 628 625 555 555 555 555 555 555 906 563 575 " +
  "575 575 575 250 250 250 250 585 587 593 593 593 593 593 632 593 587 587 587 587 545 613 545"
)
  .split(" ")
  .map((n) => Number(n) / 1000);
// the pairs whose kerning widens them, of those characters and the punctuation on steps below (348 of 46,656; most
// narrow or keep them), by how much in thousandths of an em, the most over the app's sizes and both engines: added to
// the first of the two, so a string is never counted under its drawn width ("_j" 79, "r’" 64, "Tì" 59; "rt" drawn
// 0.759, 0.750 by its characters)
const KERN = new Map<string, number>(
  ([
    [79, "_j"],
    [64, "r’ r”"],
    [59, "Tì Tî Tï íT îT ïT"],
    [54, "Vì Vî Vï íV îV ïV"],
    [45, "r² r³ r¹ µ² µ³ µ¹"],
    [40, ",/ ./ Wì Wî Wï \\, \\. \\… íW îW ïW …/"],
    [35, "*Ð Fì Fî Fï T² T³ T¹ ^Ð °Ð ²T ²t ³T ³t ¹T ¹t ’² ’³ ’¹ ”² ”³ ”¹"],
    [31, "r“"],
    [
      30,
      "(j 0\\ 9\\ BÐ P‘ P“ V² V³ V¹ W² W³ W¹ X² X³ X¹ Y² Y³ Y¹ [j \\j f² f³ f¹ g_ q_ rf r‘ {j ²B ²D ²E ²F ²H ²I " +
      "²K ²L ²M ²N ²P ²R ²V ²W ²X ²Y ²È ²É ²Ê ²Ë ²Ì ²Í ²Î ²Ï ²Ñ ²Ý ²Þ ³B ³D ³E ³F ³H ³I ³K ³L ³M ³N ³P ³R ³V ³W " +
      "³X ³Y ³È ³É ³Ê ³Ë ³Ì ³Í ³Î ³Ï ³Ñ ³Ý ³Þ µ’ µ” ¹B ¹D ¹E ¹F ¹H ¹I ¹K ¹L ¹M ¹N ¹P ¹R ¹V ¹W ¹X ¹Y ¹È ¹É ¹Ê ¹Ë " +
      "¹Ì ¹Í ¹Î ¹Ï ¹Ñ ¹Ý ¹Þ Ý² Ý³ Ý¹",
    ],
    [26, "——"],
    [
      25,
      "&B &D &E &F &H &I &K &L &M &N &P &R &È &É &Ê &Ë &Ì &Í &Î &Ï &Ñ &Þ E² E³ E¹ F² F³ F¹ Pf Pt Rt rt È² È³ È¹ " +
      "É² É³ É¹ Ê² Ê³ Ê¹ Ë² Ë³ Ë¹",
    ],
    [21, "77 7\\ Pv Py Pý Pÿ T\\ W\\ dì f’ t’ xf"],
    [
      20,
      "&A &À &Á &Â &Ã &Ä &Å E\\ H\\ I\\ J\\ M\\ N\\ U\\ V\\ _v _y _ý cf f” lì r? t” ·Ð È\\ É\\ Ê\\ Ë\\ Ì\\ Í\\ " +
      "Î\\ Ï\\ Ñ\\ Ù\\ Ú\\ Û\\ Ü\\ çf",
    ],
    [16, "3\\ 5\\ 6\\ 8\\ C\\ Y\\ fY fÝ uf Ç\\ Ý\\ ùf úf ûf üf"],
    [15, "&J /T P\\ rv ry rý"],
    [11, ",5 ,9 .5 .9 F\\ Rf X\\ _p ct rm rn rp rr rñ çt …5 …9"],
    [
      6,
      ":2 ;2 ’B ’D ’E ’F ’H ’I ’K ’L ’M ’N ’P ’R ’È ’É ’Ê ’Ë ’Ì ’Í ’Î ’Ï ’Ñ ’Þ ”B ”D ”E ”F ”H ”I ”K ”L ”M ”N ”P " +
      "”R ”È ”É ”Ê ”Ë ”Ì ”Í ”Î ”Ï ”Ñ ”Þ",
    ],
  ] as [number, string][]).flatMap(([n, ps]) => ps.split(" ").map((p): [string, number] => [p, n / 1000])),
);
const PICT = /\p{Extended_Pictographic}/u;
const emSeen = new Map<string, number>(); // a character's group, found once
const latinEm = (cp: number) =>
  cp >= 0x20 && cp < 0x7f ? LATIN[cp - 0x20] : cp >= 0xa0 && cp <= 0xff ? LATIN[cp - 0xa0 + 95] : undefined;
const emOf = (c: string) =>
  emSeen.get(c) ?? emSeen.set(c, latinEm(c.codePointAt(0) ?? 0) ?? EM.find(([r]) => r.test(c))?.[1] ?? 4.7).get(c)!;
/**
 * a text's width in em, never under the system font's (`EM` above; anything else, other scripts and the five widest
 * symbols, 4.7: "𒐫" 4.64): a skin tone after an emoji and an emoji joined to the one before it (ZWJ) are drawn inside
 * it and add nothing ("👍🏻", "👩‍💻" 1.5)
 */
export const emWidth = (s: string): number =>
  [...s].reduce(
    (n, c, i, a) =>
      n +
      ((/\p{Emoji_Modifier}/u.test(c) && PICT.test(a[i - 1] ?? "")) || (a[i - 1] === "\u200d" && PICT.test(c))
        ? 0
        : emOf(c) + (KERN.get(c + (a[i + 1] ?? "")) ?? 0)),
    0,
  );

// what goes on a cluster with nothing to go on: a mark, a joiner, a tag, a halfwidth sound mark
const LOOSE = "\\p{M}\\u200c\\u200d\\u{e0020}-\\u{e007f}\\uff9e\\uff9f";
// the marks of scripts this system has a font for (measured on their own letters): Latin, Greek and Cyrillic and the
// shared combining blocks, Hebrew, Arabic, Syriac, Thaana, NKo, Samaritan, Mandaic, the Indic scripts and Sinhala,
// Thai, Lao, Tibetan, Myanmar, Khmer, Mongolian, kana's sound marks, the variation selectors
const FONT_MARKS =
  "\\u0300-\\u036f\\u0591-\\u05c7\\u0610-\\u061a\\u064b-\\u065f\\u0670\\u06d6-\\u06ed\\u0711\\u0730-\\u074a" +
  "\\u07a6-\\u07b0\\u07eb-\\u07f3\\u07fd\\u0816-\\u082d\\u0859-\\u085b\\u0897-\\u089f\\u08ca-\\u08ff\\u0900-\\u0dff" +
  "\\u0e31-\\u0e3a\\u0e47-\\u0e4e\\u0eb1-\\u0ebc\\u0ec8-\\u0ece\\u0f18\\u0f19\\u0f35\\u0f37\\u0f39\\u0f3e\\u0f3f" +
  "\\u0f71-\\u0f84\\u0f86\\u0f87\\u0f8d-\\u0fbc\\u0fc6\\u102b-\\u103e\\u1056-\\u1059\\u105e-\\u1060\\u1062-\\u1064" +
  "\\u1067-\\u106d\\u1071-\\u1074\\u1082-\\u108d\\u108f\\u109a-\\u109d\\u17b4-\\u17d3\\u17dd\\u180b-\\u180d\\u180f" +
  "\\u1885\\u1886\\u18a9\\u1ab0-\\u1aff\\u1dc0-\\u1dff\\u20d0-\\u20ff\\u3099\\u309a\\ufe00-\\ufe0f\\ufe20-\\ufe2f" +
  "\\u{e0100}-\\u{e01ef}";
/**
 * a character WebKit lays the text box holding it out at a width other than the one it draws it at, by up to a
 * character's width either way: what follows the box on its line moves by the difference ("(#️⃣ 번호)" with "(#️⃣" in
 * a span: "번" 10 px to the right at 17 px; with "‼️" 13 px to the left, over it). Plain text has the error at the
 * line's end, where nothing follows. Chrome draws them right. They are a keycap frame, a style selector or a skin
 * tone on # * ‼ ⁉ 〽 ("#️⃣", "*️⃣", "‼️", "⁉️", "〽️"; not on the digits: "1️⃣"), a style selector or keycap frame on
 * no emoji, a skin tone on no emoji that takes one, a mark, joiner or tag with no letter, digit or emoji under it, a
 * mark of a script with no font here, the Hangul fillers and Apple's private-use tags. Measured at 17 and 22 px, the
 * text box's end against plain text: 7,190 emoji sequences (each emoji alone, with FE0F, FE0E, 20E3, FE0F 20E3), 8,643
 * skin tone pairs, 39,195 selectors and frames on other characters up to U+33FF, 203,926 single characters (planes 0
 * and 1, every 7th of 2 and 3, after a space and after Hangul) and 9,460 marks on letters of their own script: 4,517
 * moved past 1.6 px in WebKit, all found here. In saved text: none of the 21,462 strings of the reply rows, one of
 * 7,751 result strings (a private-use character with FE0E)
 */
const ODD = new RegExp(
  "[#*\\u203c\\u2049\\u303d](?=[\\ufe0e\\ufe0f\\u20e3\\u{1f3fb}-\\u{1f3ff}])|" +
    "(?<!\\p{Emoji}\\ufe0f?)[\\ufe0e\\ufe0f\\u20e3]|" +
    `(?<!\\p{Emoji_Modifier_Base})\\p{Emoji_Modifier}|(?<![\\p{L}\\p{N}\\p{Emoji}${LOOSE}])[${LOOSE}]|` +
    `(?![${FONT_MARKS}])\\p{M}|[\\u3164\\uffa0\\uf86c-\\uf89f]`,
  "uy",
);
// where `ODD` may match: one class, so a text with none (most) is read once, without the lookbehinds
const ODD_AT = new RegExp(`[#*\\u203c\\u2049\\u303d\\p{Emoji_Modifier}\\u3164\\uffa0\\uf86c-\\uf89f${LOOSE}]`, "gu");
/** where the first character `ODD` holds is, from `i` on (-1: none) */
function oddFrom(s: string, i: number): number {
  ODD_AT.lastIndex = i;
  for (let m = ODD_AT.exec(s); m; m = ODD_AT.exec(s)) if (((ODD.lastIndex = m.index), ODD.test(s))) return m.index;
  return -1;
}
const odd = (s: string) => oddFrom(s, 0) >= 0;

/** a piece wider than the slot's line (`limit`, in em) cut again: before a "(" a number's unit held, then after a "~" */
const recut = (p: string, limit: number): string[] =>
  limit !== Infinity && emWidth(p) > limit
    ? p
        .split(PIECE_UNIT)
        .filter(Boolean)
        .flatMap((q) => (emWidth(q) > limit ? q.split(TILDE_CUT).filter(Boolean) : [q]))
    : [p];

/** `limit`: the widest tie, in em (a line-clamped slot's narrowest line; Infinity elsewhere) */
function tiedWord(word: string, key: number, limit: number): ReactNode {
  const tie = (p: string) => tight(p) && (limit === Infinity || emWidth(p) <= limit);
  const pieces = piecesOf(word, limit).flatMap((p) => recut(p, limit));
  if (!pieces.some(tie)) return <Fragment key={key}>{word}</Fragment>;
  return (
    <Fragment key={key}>
      {pieces.map((p, i) => (
        <Fragment key={i}>
          {i > 0 ? <wbr /> : null}
          {tie(p) ? <span className="t-tie">{p}</span> : p}
        </Fragment>
      ))}
    </Fragment>
  );
}

// a word as a rider counts it: its first piece (`PIECE`), the rest cut off it anyway ("원" of "원(약 22달러)이에요.",
// "개·" of "개·5개"), as `glued()` ends a unit word there
const firstPiece = (w: string) => (/[(·]/.test(w) ? (w.split(PIECE).find(Boolean) ?? w) : w);

/** does word `w` ride on the word before it over a nbsp (`prev` may hold riders already: its last part decides) */
function rides(prev: string, w: string): boolean {
  const end = prev.split("\u00a0").pop() ?? prev;
  return (
    (NUM_END.test(prev) && UNIT.test(w)) ||
    big(end, w) ||
    (DET.test(end) && DET_NEXT.test(w)) ||
    (PER.test(end) && PER_NEXT.test(w)) ||
    (AREA.test(end) && AREA_NEXT.test(w)) ||
    (CMP.test(end) && CMP_NEXT.test(w)) ||
    (HALF_DAY.test(end) && HOUR.test(w)) ||
    (HOUR_END.test(prev) && MINUTE.test(w)) ||
    (AUX_PREV.test(prev.normalize("NFD")) && AUX.test(w))
  );
}

/**
 * would the rest of a number (`w`) riding on its 만 / 억 / 조 (`prev`), or a number riding on its comparison sign, leave
 * its own unit word (`next`, after `space`) behind: the unit rides on the rest, and the three are past 16 characters or
 * `clamp`. The rest then stays as before, its unit on it where that fits: "3만 5천 원이고," in a narrow slot is "3만 /
 * 5천 원이고,", never "3만 5천 / 원이고,"; "≥ 123,456,789 원이에요" is "≥" and "123,456,789 원이에요" (DD 2226: a
 * number's unit stays with it; a tie there would force the break the plain text may not make)
 */
function strands(prev: string, w: string, space: string | undefined, next: string | undefined, clamp: number): boolean {
  const end = prev.split("\u00a0").pop() ?? prev;
  if (next === undefined || !/^[ \u00a0]+$/.test(space ?? "") || !(BIG_END.test(end) || CMP.test(end))) return false;
  const all = `${prev}\u00a0${w} ${next}`;
  return rides(w, next) && (all.length > 16 || (clamp !== Infinity && emWidth(all) > clamp));
}

/**
 * the text with its tight spots tied (see above). `clamp`: the slot's narrowest line in em (a line-clamped slot's, or
 * a narrow one's: `copy(text, { line })`); no tie or nbsp run is wider (a box wider than the line wraps inside, takes
 * the line whole and, line-clamped, counts as one line). Past it a "·" stays apart and the word keeps its own tie
 */
export function tied(text: string, { clamp = Infinity }: { clamp?: number } = {}): ReactNode {
  const words: string[] = [];
  let cut: RegExpExecArray | null = null;
  let head: RegExpExecArray | null = null;
  let parts = text.split(/(\s+)/).filter(Boolean);
  // a short group (`groupEnd`), its ")" past spaces ("Yahoo(지연 시세)", "값(토큰 속도)만", after a space "(부가세 포함)";
  // DD 0319 1, DD 0612 2): its words go over a nbsp when it fits the clamp, as one word. From the outermost "(" left
  // open in the word ("((지연" from the first). The word the group ends in is read next, for a group after a "/" ending
  // the first's tail ("TQQQ(나스닥 3배)/SOXL(반도체" then "3배)로": DD 1556 2), after the joined text from the first
  // group's start: `groupStart` stops there again or sooner, so it reads no further back. The joins are made at the
  // end, no joined word built and read again whole (that cost copy() 1077 ms on a "가(나 다)/" chain of 60,000)
  const joined = new Set<number>(); // the words that go on the one before over a nbsp
  let carry = { at: -1, text: "" };
  for (let k = 0; k < parts.length; k++) {
    const before = carry.at === k ? carry.text : "";
    const w = before + parts[k];
    let open = w.lastIndexOf("(");
    while (open > 0 && w[open - 1] === "(") open--;
    if (open < 0 || w.includes(")", open)) continue;
    const start = groupStart(w, open);
    let s = w;
    for (let j = k + 2; j < parts.length && /^[ \u00a0]+$/.test(parts[j - 1]) && s.length - start < GROUP_MAX; j += 2) {
      s = `${s}\u00a0${parts[j]}`;
      const end = groupEnd(s, start, open); // -1 while its ")" is to come ("((가 나) 다)" past "나)")
      if (end < 0) continue;
      if (clamp === Infinity || emWidth(s.slice(start, end)) <= clamp) {
        for (let i = k + 2; i <= j; i += 2) joined.add(i);
        const at = s.length - parts[j].length;
        carry = { at: j, text: s.slice(start, at) };
        k = j - 1;
      }
      break;
    }
  }
  if (joined.size > 0) {
    const out: string[] = [];
    for (let k = 0; k < parts.length; k++) {
      if (joined.has(k)) out[out.length - 1] += `\u00a0${parts[k]}`;
      else if (!joined.has(k + 1)) out.push(parts[k]);
    }
    parts = out;
  }
  for (let k = 0; k < parts.length; k++) {
    const w = parts[k];
    const last = words.length - 1;
    // over spaces and nbsp only: a "·" opening a line of its own ("준비물\n· 물") stays there; in a clamp only while
    // the word and its dot fit, so the dot never unties the word ("132,400원" 4.85 em, "132,400원 ·" 5.45 em)
    if (
      w === "·" &&
      last >= 1 &&
      /^[ \u00a0]+$/.test(words[last]) &&
      !/^\s+$/.test(words[last - 1]) &&
      (clamp === Infinity || emWidth(`${words[last - 1]} ·`) <= clamp)
    ) {
      words.pop();
      words[last - 1] = `${words[last - 1]}\u00a0·`;
    } else if (
      last >= 1 &&
      /^[ \u00a0]+$/.test(words[last]) &&
      words[last - 1].length + 1 + firstPiece(w).length <= 16 &&
      (clamp === Infinity || emWidth(`${words[last - 1]} ${firstPiece(w)}`) <= clamp) &&
      rides(words[last - 1], w) &&
      !strands(words[last - 1], w, parts[k + 1], parts[k + 2], clamp)
    ) {
      words.pop();
      words[last - 1] = `${words[last - 1]}\u00a0${w}`;
    } else if (last >= 1 && /^[ \u00a0]+$/.test(words[last]) && (cut = RANGE_CUT.exec(words[last - 1])) && rides(cut[2], w)) {
      // a range too long for one tie: its head to the dash and the second half each tied, a break after the dash
      // ("오전 11:50– / 오후 1:10에", never "11:50–오후 / 1:10에"; DD 0517-b 4); a second half over the cap alone stays
      // apart as a time of day over the cap does. "" stands for the break (a <wbr>)
      const space = words.pop()!;
      words[last - 1] = cut[1];
      if (cut[2].length + 1 + w.length <= 16 && (clamp === Infinity || emWidth(`${cut[2]} ${w}`) <= clamp))
        words.push("", `${cut[2]}\u00a0${w}`);
      else words.push("", cut[2], space, w);
    } else if (
      last >= 1 &&
      /^[ \u00a0]+$/.test(words[last]) &&
      (head = RANGE_HEAD.exec(w)) &&
      (rides(words[last - 1], w) || (/^\d{1,2}시$/.test(words[last - 1]) && /^(?:반|\d{1,2}분)/.test(w))) &&
      words[last - 1].length + 1 + head[1].length <= 16 &&
      (clamp === Infinity || emWidth(`${words[last - 1]} ${head[1]}`) <= clamp)
    ) {
      // a range's head (DD 1603 R1), the time before the dash riding on its part of the day or bare hour, tied with it to
      // the dash, a break after it: a range with a part of the day too long for one tie ("낮 12:30~" | "1:30이에요." past
      // 16), and after a bare hour with no part of the day, never whole ("9시 반~" | "10시")
      words.pop();
      words[last - 1] = `${words[last - 1]}\u00a0${head[1]}`;
      words.push("", head[2]);
    } else if ((head = RANGE_HEAD.exec(w)) && /^\d{1,2}시[–~-]$/.test(head[1])) {
      // a bare hour's range with no part of the day (DD 1603 R1): its head tied, a break after it ("9시~" | "10시까지";
      // Chrome breaks before a "~" after Hangul, "9시 / ~10시"); a clock's is one number ("12:30~1:30", R3)
      words.push(head[1], "", head[2]);
    } else words.push(w);
  }
  // from a word holding a character WebKit sizes apart from how it draws it (`ODD`) to the line's end ("\n"), no tie:
  // a box there would move what follows it on the line
  let off = false;
  return words.map((w, i) => {
    if (w === "") return <wbr key={i} />;
    if (/^\s+$/.test(w)) {
      if (w.includes("\n")) off = false;
      return <Fragment key={i}>{w}</Fragment>;
    }
    off ||= odd(w);
    return off ? <Fragment key={i}>{w}</Fragment> : tiedWord(w, i, clamp);
  });
}

/**
 * a text that breaks only between its sentences, with its tight spots tied (`sentences={false}`: ties only; `clamp`:
 * a line-clamped slot's narrowest line in em, ties only and none wider; `line`: a narrow slot's narrowest line in em,
 * no tie wider)
 */
export function Sentences({
  text,
  sentences = true,
  clamp,
  line,
}: {
  text: string;
  sentences?: boolean;
  clamp?: number;
  line?: number;
}) {
  // no sentence blocks in a text holding a character WebKit sizes apart from how it draws it (`ODD`): its block would
  // move the sentence after it
  const parts = sentences && clamp === undefined && !odd(text) ? sentencesOf(text) : [];
  const widest = clamp ?? line;
  if (parts.length < 2) return <>{tied(text, { clamp: widest })}</>;
  return (
    <>
      {parts.map((s, i) => (
        <Fragment key={i}>
          {i > 0 ? " " : null}
          <span className="t-s">{tied(s, { clamp: widest })}</span>
        </Fragment>
      ))}
    </>
  );
}

// glued spots (`glued`): an opening bracket or quote, a closing one, "。" or "、", a digit, a dash before a digit, a
// "·" after a space, a "·" inside a word, a part of the day before a space and a digit, a comparison or equals sign
// standing alone before a space and a number (`CMP`, `CMP_NEXT`)
const SPOT = /(?<!\S)[=≠<>≤≥](?=[ \u00a0][−+±-]?\d)|[(（「『【〔“‘)）」』】〕”’。、\d]|[–-](?=\d)| ·|(?<=\S)·|(?:오전|오후|새벽|아침|낮|저녁|밤)(?=[ \u00a0]\d)|(?<=\p{L})~(?=\d|(?!(?:오전|오후|새벽|아침|낮|저녁|밤)[ \u00a0]\d)\p{L}|~*(?![~\p{L}\d]))/gu;
const DAY_PART = /^(?:오전|오후|새벽|아침|낮|저녁|밤)$/u;
// a part of the day, its space, and a time's start after it (sticky): the head of a time of day (`HALF_DAY` + `HOUR`)
const DAY_TIME = /(?:오전|오후|새벽|아침|낮|저녁|밤)[ \u00a0](?=\d{1,2}(?:시(?!간)|:\d{2}))/uy;
const OPENS = /[(（「『【〔“‘]/u;
// a number from its first digit, separators inside ("10,200", "2.5", "10:30", "1/2", "03-5579-5993", "3~5": "~" as "–",
// DD 1603 R3), and % ‰ ° ℃ when a letter follows ("93%가"); sticky, and linear: each repeat takes a separator and a digit
const NUMBER = /\d+(?:[.,:/–~-]\d+)*(?:[%‰°℃](?=\p{L}))?/uy;
// a range's head with no part of the day before it (DD 1603 R1; sticky): its first time, a bare hour (반 or its minutes
// after a space too) or h:mm, and the dash, then a digit or a time of day ("9시~10시", "9시 반–10시", "12:30~오후 1시")
const HEAD = /\d{1,2}(?:시(?:[ \u00a0](?:반|\d{1,2}분))?|:\d{2})[–~-](?=\d|(?:오전|오후|새벽|아침|낮|저녁|밤)[ \u00a0]\d)/uy;
// what a closing bracket or quote is glued to after it: a mark, or a letter or digit of its word ("),", "」。", ")을",
// "”처럼"); before it, the character it closes on ("원)", "ク)"). Kana and kanji are not taken: a line may start on
// them after a closing bracket (Japanese breaks there, Korean before a particle does not)
const KANA_KANJI = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;
const AFTER_CLOSE = /[,.:;!?、。]|(?![\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff])[\p{L}\p{N}]/u;
// a glued run ending on one of these keeps the break plain text has after it before kana, kanji or an opener: WebKit
// drops a break at the end of a nowrap span there ("す。|初診", "」|当日"), a break box (`brk`) puts it back
const BREAK_END = /[)）」』】〕。、]/u;
// what goes on a grapheme cluster at its place (UAX #29 Extend, SpacingMark, ZWJ, V and T: a mark, a joiner, a skin
// tone, a variation selector, a tag, a vowel or final jamo; then the few that are not marks: Thai and Lao AM, the
// halfwidth sound marks, Kirat Rai vowels, Apple's private-use tags), what joins the next character to it (a joiner, a
// virama before a consonant: GB9c; Prepend), a regional indicator (a flag is a pair), a leading jamo and a syllable
// (both go on after a leading jamo). Checked against Intl.Segmenter over every code point
const GOES_ON = /[\p{M}\p{Emoji_Modifier}\u200c\u200d\u{e0020}-\u{e007f}\u1160-\u11ff\ud7b0-\ud7ff]/u;
const GOES_ON_TOO = /[\u0e33\u0eb3\uff9e\uff9f\u{16d63}\u{16d67}-\u{16d6a}\uf870-\uf89f]/u;
const JOINS_NEXT = /[\u200d\u094d\u09cd\u0acd\u0b4d\u0c4d\u0d4d]/u;
const PREPEND = /[\u0600-\u0605\u06dd\u070f\u0890\u0891\u08e2\u0d4e\u{110bd}\u{110cd}\u{111c2}\u{111c3}\u{113d1}]/u;
const PREPEND_TOO = /[\u{1193f}\u{11941}\u{11a84}-\u{11a89}\u{11d46}\u{11f02}]/u;
const RI = /[\u{1f1e6}-\u{1f1ff}]/u;
const LEAD_JAMO = /[\u1100-\u115f\ua960-\ua97f]/u;
const SYLLABLE = /[\uac00-\ud7a3]/u;
// a cluster goes on at the sticky index: one test, no string made
const INSIDE = new RegExp(
  `${GOES_ON.source}|${GOES_ON_TOO.source}|(?<=${JOINS_NEXT.source}|${PREPEND.source}|${PREPEND_TOO.source})|` +
    `(?<=${RI.source})${RI.source}|(?<=${LEAD_JAMO.source})(?:${LEAD_JAMO.source}|${SYLLABLE.source})`,
  "uy",
);
const HIGH = /[\ud800-\udbff]/;
const LOW = /[\udc00-\udfff]/;
// a URL, a domain, a mail address or a handle in plain text (a link is a run of its own, not glued): a piece between
// spaces, cut before openers ("clinic.com" and "(810곳"), with "://", "www.", "@x" or "x.yy" in it. One too long for a
// glued run (past 16 characters or 9 em) is left plain: WebKit drops the breaks inside a piece with a box edge on it
// and cuts it where it overflows ("seoul.go.k / r)에서" with "[(p]" and "[r)에]" glued, "manjar / o/)" with "[(o]" or
// "[(]" alone; "seoul.go. / kr" plain). A shorter one never breaks inside: glued as any text
const URL_PIECE = /[^\s(（「『【〔“‘]+|[(（「『【〔“‘][^\s(（「『【〔“‘]*/gu;
const URLISH = /:\/\/|www\.|@[A-Za-z0-9_]|[A-Za-z0-9-]\.[A-Za-z]{2,}/;
// a glued run's width in em, never under the system font's (measured at text size 130 %, both engines; `em` counts
// digits, emoji, W and % 0.6, under their width): digits 0.62 (0.44–0.615); Hangul, kana, Han and full-width forms 1
// (0.865); ( ) “ ” ‘ ’ 0.4 (0.23–0.40); "-" 0.45 (0.44); "–" 0.55 (0.54); "~" 0.64 (0.636 at any size 11–45 px);
// "/", a space and . , : ; · ! 0.3 (0.24–0.28); anything else 1.25 (W 0.93, % 0.85, ℃ 1.12, ‰ 1.21, emoji 1.04–1.18)
const glueEm = (s: string) =>
  [...s].reduce(
    (n, c) =>
      n +
      (/\d/.test(c)
        ? 0.62
        : /[\u1100-\u11ff\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/u.test(c)
          ? 1
          : /[()“”‘’]/.test(c)
            ? 0.4
            : c === "-"
              ? 0.45
              : c === "–"
                ? 0.55
                : c === "~"
                  ? 0.64
                  : /[/\s.,:;·!]/.test(c)
                    ? 0.3
                    : 1.25),
    0,
  );
// the longest glued run, side by side spots together: 16 characters and 9 em by `glueEm`, 199 px at text size 130 %,
// inside the narrowest column at 320 (the owner's bubble 208 px, a reply's list item two levels deep 212 px, both
// engines): "(010-1234-5678)" is 8.5 em, "(0120-151-929)이" 8.9
const GLUE_MAX = 16;
const GLUE_EM = 9;
// spans and break boxes in one call at most: a 30,000-character reply holds about 900; past this the text stays plain,
// so a hostile one (a megabyte of brackets) costs no more than a long reply
const GLUE_SPANS = 2000;
// a break with no character: an empty inline-block (.t-brk), a break before and after it in both engines (CSS Text 3
// § 5.1: around an atomic inline, keep-all or not). Not <wbr>: with a <wbr> earlier in the paragraph, WebKit draws the
// space before a glued span at a line's start (+4 px at 4 of 76 widths, DD's case; 0 with the box)
const brk = (key: string) => <span key={key} className="t-brk" />;

/**
 * Flowing text that does not go through `tied()` (a chat reply's text runs, a stream; a link run is not glued): each
 * spot where a browser breaks inside a word under keep-all becomes a nowrap inline (`.t-glue`, not a box, so nothing
 * else in the line moves). No character is added (the nodes' text is the input):
 *   - an opening bracket or quote and what follows it: the whole number ("(2.5", "(1,000"), else one character
 *     ("(내", "「今"). WebKit ends lines on it ("8,000엔( / 내원)"), Chrome does not. After a character it gets a break
 *     box before it (`.t-brk`) and joins no run before: keep-all leaves no break there, and the glued "(달" made the
 *     whole word one unit that broke inside ("과의원(달빛어린 / 이병원)" → "과의원 / (달빛어린이병원)");
 *   - a number with a separator inside ("10,200", "2.5", "10:30", "2026-11-17", "03-5579-5993"; "3~5" as "3–5", DD 1603
 *     R3), and one with % ‰ ° ℃ and the letter after it ("93%가"): WebKit breaks at . , : / – ("10, / 200엔"), Chrome
 *     after - and – and between % and the Hangul after it;
 *   - a dash inside a word and the number after it ("일–28", "KF-94"): Chrome breaks after the dash;
 *   - a "~" inside a word after a letter, before a digit or a letter that opens no time of day: the whole word
 *     ("[24일~28일에]", "[3월~5월까지예요.]", "[월~금]"; DD 1818), else without its closers and marks, else the letter,
 *     the "~" and the number after it ("일~28"): Chrome breaks before it ("24일 / ~28일에"), WebKit after it;
 *   - a number ending its word and the unit or counter word after the space, as `tied()` ties them (`NUM_END`, `UNIT`):
 *     from the number (an opener before it with it) to the unit word's end, or its piece's ("1만 원·", "3만 원" before
 *     "(부가세"), else without the closers and marks it ends on ("5천 원)를", "3만 원은", "(3만 원)", "10,200 원을";
 *     "3만 5천" stays apart, as in `tied()`). Under keep-all both engines break at the space, and pretty picks it ("3만
 *     5천 / 원)를" in a call script at 220–256 px × 130 %, DD 1305);
 *   - a time of day as `tied()` ties it, at a word's start (an opening mark with it): a part of the day and the word
 *     starting with the time, then a bare hour's minutes' word or 반 ("오후 2시예요.", "(오후 3:00까지)", "아침 7시 반에"):
 *     under keep-all both engines break at its spaces ("리허설은 오후 / 2시예요."). Too long for a glued run, it is glued
 *     without the closers and marks it ends on, else up to the hour; a range across a part of the day too long for one
 *     run is glued as its head to the dash and its second half, a break box between ("[오전 11:50–]|[오후 1:10에]"; the
 *     part of the day never goes on the head), and after a clock the second half joins the clock's run when it fits
 *     ("[11:50–오후 1:10에]"); a "~" is a range's dash as "–" is ("[오전 9시~오후 6시]", "[오전 9시~]|[오후 6시에]",
 *     "[오전 11:30~]|[오후 9:30까지]"). A range's head is always one run, a break box after it (DD 1603 R1, R2): its
 *     part of the day if any, its first time (an hour, with 반 or its minutes, or h:mm) and the dash. With a part of the
 *     day the whole goes when it fits ("[오전 9시~10시까지]"), else the head ("[낮 12:30~]|[1:30]이에요."); with none,
 *     the head alone ("[9시~]|10시까지", "[9시 반~]|10시": Chrome breaks before a "~" after Hangul), or the whole when
 *     its second half is a time of day and the two fit ("[9시~오후 6시]"); a clock's range is one number ("[12:30~1:30]",
 *     R3);
 *   - a closing bracket or quote with what it closes on (the character before it, or the whole number) and the mark
 *     or letter right after it ("원)", "화),", "は」。", "트)을", "줘”처", "(0120-151-929)이"): a line would open with
 *     ")" or the mark, or the word's end would go down alone. Kana and kanji after it are not taken (Japanese breaks
 *     there);
 *   - "。" or "、" with the character before it ("す。", "ど、"): WebKit opens lines with them;
 *   - a short group as `tied()` ties it (`groupStart`, `groupEnd`; DD 0612-b): from its word's start (or its last "·",
 *     or its "(" after a space) to its ")" and tail, when that fits a glued run (with the run ending inside its word,
 *     "[3만 원(약)]"), its spaces plain ones: "[15분쯤(평일 오전)]", "[도착(오전 편),]", "[(부가세 포함)]". No break
 *     inside it nor before its "(": keep-all breaks at its spaces ("15분쯤(평일 / 오전)", a reply card at 320). Its
 *     fit and that of a run holding it are measured by `emWidth`, as copy()'s clamp measures ties (`glueEm` counts a
 *     Latin letter 1.25 em: "[Yahoo(지연 시세)]", 8.0 em, is 11.35 there and never fit; DD 0857 4); other runs by
 *     `glueEm`.
 *     One that does not fit with its tail but does to its ")" and the character after it is glued that far, the rest
 *     of its tail plain: keep-all leaves no break inside the rest ("[SP500(SPY)이]에요.", 6.87 em, from "SP500|[(S]P[Y)이]
 *     에요." when the whole, 9.17, did not fit; DD 1935-b F4). Any other is glued as any other text (a box before its
 *     "(", the closer's run);
 *   - a comparison or equals sign standing alone and the number after it, as `tied()` ties them (DD 0612 4): the sign
 *     to the number's unit word ("[≥ 3만 원이면]"; a unit run that does not fit with the sign is glued without it),
 *     else its word ("[≤ 0]", "[= −0.18%p,]"), else the number ("[≥ 3.5%가]…"): no line ends on the sign;
 *   - " ·" after a word, the space and "·" ("닉 ·" holds " ·"), when the word (from a break box in it) and " ·" fit a
 *     glued run: a line would open with "·";
 *   - "·" inside a word with the character before it (its whole grapheme cluster: "👍🏻·", "🇰🇷·"; the whole number for
 *     a digit) or the glued run ending there, and a break box after it when a character follows that may open a line
 *     ("전화·카카오톡" → "전[화·]|카카오톡"): Chrome breaks before it ("전화 / ·카카오톡"), WebKit never, and WebKit drops a
 *     break at a nowrap span's end, which the box puts back. At the text's start (a run after a bold name or a link)
 *     it stays plain: a span opening a run there breaks off at the element's end.
 * Nothing inside a URL-like piece too long for a glued run (a domain, a path, a mail address or handle) is glued.
 * No span or box edge falls inside a grapheme cluster (an emoji with its skin tone, joiners, style selector or keycap
 * frame, a flag, a letter with its marks, conjoining jamo, a Prepend sign with what follows, a conjunct over a virama;
 * on the safe side never between two regional indicators or after a joiner or virama): the span takes the whole
 * cluster at either end ("[(🇰🇷] 한국", "가족[👨‍👩‍👧)]"), within a glued run's length, or the spot stays
 * plain. WebKit draws a cluster cut by an edge as its pieces ("🇰🇷" as two letter boxes, "👍🏻" as a thumb and a
 * square, "👨‍👩‍👧" as three people); Chrome draws it whole. Nothing is glued from a character WebKit sizes apart
 * from how it draws it (`ODD`: "#️⃣", "‼️", a lone skin tone or mark) to the line's end: the box would move what
 * follows it on the line.
 * Spots side by side are one span, no longer than 16 characters and 9 em by `glueEm` (an upper bound of the system
 * font's widths): past that a dash or a number starts a new span after a break box (the break goes before the
 * number), a closer, "。", "、", " ·" and a word's "·" stay plain (and so does a closer right after a closing mark
 * left plain or at the text's start: no span opens on a closer), and a longer number keeps its breaks (an ID or
 * junk). A run ending on a closer, "。" or "、" before kana, kanji or an opener ends there, a break box after it:
 * WebKit drops the break plain text has there ("す。|初診"). At most 2000 spans and boxes a call. On 1576 saved reply
 * lines drawn as the chat draws them (links as links), 320–430: WebKit lines ending on an opener 1127 → 25 (each
 * before a long domain left plain), numbers cut 1917 → 0, lines opening with a mark 29 → 3, a closer's word cut
 * 81 → 1, lines opening on "·" after a space 568 → 78, breaks inside a plain word that A has not 0; Chrome numbers cut
 * 670 → 5, a closer's word cut 67 → 1, "·" after a space 548 → 80, lines opening on a word's "·" 130 → 0, breaks
 * inside a plain word 0 new; lines +0.89 % in WebKit, +0.70 % in Chrome, no line drawn indented, nothing cut off, and
 * at 320 with text size 130 % hostile lines run past no column (FOUNDATION.md › Line breaks › Flowing text).
 * `before` is the text of the run drawn right before, in the same block (the caller's previous run: a bold name, a
 * link): an opener at the text's start after a character gets a break box (WebKit cut "**하이엔소아청소년과의원**(달빛
 * 어린 / 이병원)" without it), a " ·" at the start rides on the word `before` ends on when the two fit a glued run, and
 * a word the text starts inside counts with its part in `before`. The block keeps spaces (`white-space: pre-wrap`, as
 * `.md p`): under `normal` Chrome breaks before a span that opens a run with a space after an element's end and draws
 * the space at the next line's start (+4.3 px). On 2001 saved lines whose runs meet at " ·" or an opener, list bodies
 * pre-wrap: lines opening on "·" after a space 979 → 124 (WebKit), 974 → 123 (Chrome), on a word's "·" 74 → 0
 * (Chrome; WebKit 0), breaks inside a plain word that HEAD has not 0, no line drawn indented. Returns the string
 * itself when there is nothing to glue.
 */
export function glued(text: string, before = ""): ReactNode {
  const out: ReactNode[] = [];
  let last = 0; // the text up to here is out
  let runStart = 0; // where the glued run ending at `glueEnd` starts (side by side spots are one span)
  let glueEnd = -1;
  let groupRun = false; // the run ending at `glueEnd` is a short group's (`fitsGroup` measures a " ·" joining it with it)
  let spans = 0;
  let box = -1; // where the last break box went
  // what `before` ends on: its last word (a whole word of 16 characters at most, from a break box glued() puts in it
  // before "(" after a character), for a " ·" at the text's start; and whether that is a character, for an opener at
  // the text's start (a break box before it, as inside a text: "**의원**(달빛…" → "의원 / (달빛…")
  let lead = "";
  let w0 = before.length;
  while (w0 > 0 && before.length - w0 < GLUE_MAX && !/\s/.test(before[w0 - 1])) w0--;
  if (w0 < before.length && (w0 === 0 || /\s/.test(before[w0 - 1]))) {
    lead = before.slice(w0);
    for (let k = lead.length - 2; k > 0; k--)
      if (OPENS.test(lead[k]) && !/\s/.test(lead[k - 1]) && !OPENS.test(lead[k - 1])) {
        lead = lead.slice(k);
        break;
      }
  }
  const afterChar = before !== "" && !/\s/.test(before[before.length - 1]) && !OPENS.test(before[before.length - 1]);
  const step = (i: number) => (text.codePointAt(i)! > 0xffff ? 2 : 1); // one character, a surrogate pair whole
  // the character before `i`, a surrogate pair whole
  const prevAt = (i: number) =>
    LOW.test(text[i - 1]) && HIGH.test(text[i - 2] ?? "") ? text.slice(i - 2, i) : text[i - 1];
  // a grapheme cluster goes on across `i` (on the safe side: between any two regional indicators, after any joiner or
  // virama), so no span or box edge goes there: WebKit draws a cluster cut by one as its pieces ("🇰🇷" as two letter
  // boxes, "👍🏻" as a thumb and a square, "👨‍👩‍👧" as three people)
  const inside = (i: number) => i > 0 && i < text.length && ((INSIDE.lastIndex = i), INSIDE.test(text));
  const fits = (start: number, end: number) => end - start <= GLUE_MAX && glueEm(text.slice(start, end)) <= GLUE_EM;
  // a short group's run (`groupAt`) and a run holding one: by `emWidth`, as copy()'s clamp measures its ties (DD 0857 4)
  const fitsGroup = (start: number, end: number) => end - start <= GLUE_MAX && emWidth(text.slice(start, end)) <= GLUE_EM;
  // the number at `i`: [its end, the end of a glue over it (past % and its letter), or -1 when it holds no separator]
  const number = (i: number): [number, number] => {
    NUMBER.lastIndex = i;
    const n = NUMBER.exec(text)![0];
    const sign = /[%‰°℃]$/.test(n);
    return [i + n.length, sign || /\d[.,:/–~-]\d/.test(n) ? i + n.length + (sign ? step(i + n.length) : 0) : -1];
  };
  // a word's end from `i` (the next white space). A time of day's words start after a space or a dash, so no character
  // is read for more than a few of them
  const wordEnd = (i: number) => {
    let e = i;
    while (e < text.length && !/\s/.test(text[e])) e++;
    return e;
  };
  // a time of day from `i`, as `tied()` ties it (DD 0517-b 1): a part of the day, its space and the word starting with
  // the time (its end: `word`), then after a bare hour its minutes' word or 반, or after a range's dash ("11:50–오후") the
  // second half, itself a time of day (`dash`: right after the dash; `all`: the end with them). null when none starts here
  const timeAt = (i: number, second = true): { word: number; dash: number; all: number } | null => {
    DAY_TIME.lastIndex = i;
    const head = DAY_TIME.exec(text);
    if (!head) return null;
    const w0 = i + head[0].length;
    const word = wordEnd(w0);
    const w = text.slice(w0, word);
    const cut = second ? RANGE_CUT.exec(w) : null;
    if (cut) {
      const dash = w0 + cut[1].length;
      const rest = timeAt(dash, false);
      if (rest) return { word, dash, all: rest.all };
    }
    // a range whose second half has no part of the day, its digits right after the dash ("낮 12:30~1:30이에요.", "오전
    // 9시~10시까지"; DD 1603 R1, R2): its head to the dash, after the hour or h:mm, or after a bare hour's 반 or minutes
    const h = /^\d{1,2}(?:시|:\d{2})[–~-](?=\d)/u.exec(w);
    if (h) return { word, dash: w0 + h[0].length, all: word };
    if (/^\d{1,2}시$/.test(w) && /^[ \u00a0]$/.test(text[word])) {
      const m = wordEnd(word + 1);
      const mw = text.slice(word + 1, m);
      const mh = /^(?:반|\d{1,2}분)[–~-](?=\d)/u.exec(mw);
      if (MINUTE.test(mw)) return { word, dash: mh ? word + 1 + mh[0].length : -1, all: m };
    }
    return { word, dash: -1, all: word };
  };
  // `end` without the closers and marks it ends on ("50분부터)." → "50분부터"): no line opens with them, glued or not
  const bare = (end: number) => {
    let e = end;
    while (/[)）」』】〕”’.,!?:;…]/.test(text[e - 1])) e--;
    return e;
  };
  // where a glued run over the time of day at `from` ends: the whole when it fits (else without the closers and marks it
  // ends on), else a range's head to its dash (the second half glued on its own when the search reaches it, never its
  // part of the day on the head), else the part of the day and the time's word; -1: none. A range with a " ·" right
  // after it goes whole only with the " ·", else its head alone, so its second half takes the " ·" ("오전 10시– / 밤
  // 10시 · 라스트 오더": the whole range glued without it left "밤 10시 / · 라스트 오더" in WebKit). A time that is no
  // range takes a " ·" after it as any word does
  const timeEnd = (from: number, t: { word: number; dash: number; all: number } | null) => {
    if (!t) return -1;
    const ends =
      t.dash < 0
        ? [t.all, bare(t.all), t.word, bare(t.word)]
        : text.startsWith(" ·", t.all)
          ? [t.all + 2, t.dash]
          : [t.all, bare(t.all), t.dash];
    for (const e of ends) if (fits(from, e)) return e;
    return -1;
  };
  // the number at `i` (its end `run`) when it ends its word, 만 / 천 / 억 / 조 after it at most, and a space and a unit or
  // counter word follow, as `tied()` ties them ("5천 원)를", "3만 원은"; `NUM_END`, `UNIT`): where a glued run over it
  // ends, from `start`: the unit word's end when it fits, else without the closers and marks it ends on; -1: none. The
  // word ends where `tied()` cuts it into pieces (`PIECE`): after a "·" ("1만 원·" | "2만 원"), before a "(" after
  // anything but a Latin letter or digit ("3만 원" | "(부가세", which gets its own box; "62 GB(엔진" whole; a unit word
  // has no digits before its unit, which hold a "(" in `PIECE` only inside one word: "7%(직접"). A word is
  // read only by the number right before it (and again when an opener's run over that number is not made)
  const unitEnd = (start: number, i: number, run: number): number => {
    const we = run + placeAt(run);
    if (!/[ \u00a0]/.test(text[we] ?? "") || !NUM_END.test(text.slice(i, we))) return -1;
    if (big(text.slice(i, we), text.slice(we + 1, we + 9))) return restEnd(start, we + 1);
    const ne = unitWord(we);
    if (ne < 0) return -1;
    for (const e of [ne, bare(ne)]) if (fits(start, e)) return e;
    return -1;
  };
  // the length of the place at `i` (`PLACE`: "만", "천", "천만"); 0: none
  const placeAt = (i: number): number => PLACE.exec(text.slice(i, i + 2))?.[0].length ?? 0;
  // the end of the unit or counter word after the space at `we` (`UNIT`, its word cut as above); -1: none
  const unitWord = (we: number): number => {
    let ne = we + 1;
    while (ne < text.length && !/\s/.test(text[ne]) && !(text[ne] === "(" && !/[A-Za-z0-9]/.test(text[ne - 1])))
      if (text[ne++] === "·") break;
    return UNIT.test(text.slice(we + 1, ne)) ? ne : -1;
  };
  // the rest of a number after its 만 / 억 / 조 and the space, at `j` (`big`), as `tied()` ties it ("22만
  // 4,750건이에요.", "3만 5천 원"; DD 2226): where a glued run over it from `start` ends: its own unit word's end ("3만 5천
  // 원이에요"; -1 when the rest has one and the run does not fit), else its word's, else without the closers and marks it
  // ends on, else its number's (만 / 천 / 억 / 조 on); -1: none. A rest's own rest has a smaller 만 / 억 / 조 again
  // (`BIG_SIDE`), so this reads three deep at most ("1조 2억 3만 4천 원")
  const restEnd = (start: number, j: number): number => {
    const [run] = number(j);
    const unit = unitEnd(start, j, run);
    if (unit > 0) return unit;
    // its own unit word after it and no run from `start` over the three: the rest not glued on, as before ("1,234만 [5천
    // 원이에요)를]", never "[1,234만 5천] 원이에요)를")
    const own = run + placeAt(run);
    if (/[ \u00a0]/.test(text[own] ?? "") && unitWord(own) > 0) return -1;
    let ne = j;
    while (ne < text.length && !/\s/.test(text[ne]) && !(text[ne] === "(" && !/[A-Za-z0-9]/.test(text[ne - 1])))
      if (text[ne++] === "·") break;
    for (const e of [ne, bare(ne), own]) if (fits(start, e)) return e;
    return -1;
  };
  // a range's head with no part of the day before it at `i` (`HEAD`; the number there ends at `run`, and a dash inside
  // it makes no head: "12:30~1:30" is one number, R3): where a glued run over it from `from` ends, and whether that is
  // the head. The range whole when its second half is a time of day and the two fit ("[9시~오후 6시]", as after a
  // clock), else the head to the dash ("[9시~]", "[9시 반~]", "[11:50–]"), a break box after it; -1: none
  const headAt = (from: number, i: number, run: number): [number, boolean] => {
    HEAD.lastIndex = i;
    const h = HEAD.exec(text);
    if (!h || i + h[0].length - 1 < run) return [-1, false];
    const dash = i + h[0].length;
    const t = timeAt(dash, false);
    const whole = t ? timeEnd(dash, t) : -1;
    if (whole > 0 && fits(from, whole)) return [whole, false];
    return fits(from, dash) ? [dash, true] : [-1, false];
  };
  // a short group at the "(" at `i` (`groupStart`, `groupEnd`; DD 0612-b; another opener is none: "“물어봐”요. (가)"
  // would glue a space before the "("): [its start, its end] when it fits a glued run, with the run ending inside its word
  // when one does (joined whatever follows that run, as `tied()` holds the whole: "[3만 원(약)]", "[가(나)(다 라)]") and
  // with a " ·" right after it (which then rides on it: else the closer's run takes the " ·", "고토의원|[(後]藤医[院) ·]"),
  // its spaces plain ones; null: none. Not from the text's start when its word goes on in `before`
  // One too wide with its tail: to its ")" and the character after it when that fits (DD 1935-b F4), the rest of the
  // tail left plain (Hangul after Hangul has no break under keep-all; a tail of one character is the whole)
  const groupAt = (i: number): [number, number] | null => {
    if (text[i] !== "(") return null;
    const gs = groupStart(text, i);
    const ge = gs === 0 && afterChar ? -1 : groupEnd(text, gs, i);
    if (ge < 0 || /[^\S \u00a0]/.test(text.slice(gs, ge))) return null;
    const from = gs < last ? runStart : gs === glueEnd && !breakAfter() ? runStart : gs;
    if (fitsGroup(from, text.startsWith(" ·", ge) ? ge + 2 : ge)) return [gs, ge];
    let depth = 0;
    let close = i;
    for (; close < ge; close++) if (text[close] === "(") depth++; else if (text[close] === ")" && --depth === 0) break;
    const part = close + 1 + step(close + 1);
    return part < ge && fitsGroup(from, part) ? [gs, part] : null;
  };
  // long URL-like pieces, [start, end) in order; `u` the first not ending before the spot (spots come in order)
  const urls: number[] = [];
  if (/[.@]/.test(text)) {
    URL_PIECE.lastIndex = 0;
    for (let m = URL_PIECE.exec(text); m; m = URL_PIECE.exec(text))
      if (URLISH.test(m[0]) && !fits(m.index, m.index + m[0].length)) urls.push(m.index, m.index + m[0].length);
  }
  let u = 0;
  // a character WebKit sizes apart from how it draws it (`ODD`) at `oddAt`, the end of its line (past the "\n") at
  // `oddTo`: no span or box edge in between, so the text box holding it ends where plain text's does (the line's end
  // or the run's) and nothing after it moves. Looked for when a spot passes the line before
  let oddAt = 0;
  let oddTo = 0;
  SPOT.lastIndex = 0;
  // where the last range's head glued ends (on its dash)
  let headEnd = -1;
  // a break after the run ending at `last`, where plain text breaks: the run ends on a closer, "。" or "、", and kana,
  // kanji or an opener follows; or it ends on "·" and a character follows (not another "·", a closer or a mark: no
  // line opens with those); or it is a range's head, a digit or a part of the day after it (DD 1603 R1: plain text has
  // no break between "~" and a digit, and the head and its second half would be one unit wider than a glued run); or
  // it is a short group's whose tail ends on "/", a character after it (DD 0857 3: "[8,000엔(내원)/]|온라인"; WebKit
  // drops the break at the span's end, "8,000엔(내원)/온 / 라인" at 125–150 px without the box)
  const breakAfter = () =>
    glueEnd === last && last > 0 && last < text.length &&
    ((BREAK_END.test(text[last - 1]) &&
      (KANA_KANJI.test(String.fromCodePoint(text.codePointAt(last)!)) || OPENS.test(text[last]))) ||
      (text[last - 1] === "·" && !/[\s·)）」』】〕”’,.:;!?、。]/.test(text[last])) ||
      (text[last - 1] === "/" && groupRun && !/\s/.test(text[last])) ||
      last === headEnd);
  for (let m = SPOT.exec(text); m && spans <= GLUE_SPANS - 3; m = SPOT.exec(text)) {
    const at = m.index;
    while (at >= oddTo) {
      const o = oddFrom(text, oddTo);
      oddAt = o < 0 ? Infinity : o;
      const nl = o < 0 ? -1 : text.indexOf("\n", o);
      oddTo = nl < 0 ? Infinity : nl + 1;
    }
    if (at >= oddAt) {
      SPOT.lastIndex = Math.min(oddTo, text.length); // plain to the line's end
      continue;
    }
    let skip = at + 1; // where the search goes on: past a whole number, glued or not, so a digit run is read once
    let head = false; // the run is a range's head (a break box after it)
    let glueSkip = 0; // where the search goes on when this spot is glued (an opener's number)
    let from = at; // where the span starts: a closing bracket takes the character before it
    let end = -1;
    let t: { word: number; dash: number; all: number } | null = null;
    let g: [number, number] | null = null;
    while (u < urls.length && urls[u + 1] <= at) u += 2;
    const url = u < urls.length && urls[u] <= at; // inside a long URL-like piece
    // an opener after a character: a break before it (a box), no join with a run before ("의원 / (달빛어린이병원)",
    // "3666 / (우메다)": keep-all leaves no break there, and a glued "(달" would make the whole word one unit)
    const opener = OPENS.test(m[0]);
    let cut = opener && (at > 0 ? !/\s/.test(text[at - 1]) && !OPENS.test(text[at - 1]) : afterChar);
    if (url) skip = urls[u + 1];
    else if (/\d/.test(m[0])) {
      // a number, glued when a separator is inside (or % and its letter), or with its unit word after a space, or a
      // range's head (DD 1603 R1: "[9시~]|10시까지")
      [skip, end] = number(at);
      const unit = unitEnd(at, at, skip);
      const [h, isHead] = unit > 0 ? [-1, false] : headAt(at, at, skip);
      if (unit > 0) end = unit;
      else if (h > 0) [end, head] = [h, isHead];
    }
    else if (opener && (g = groupAt(at))) {
      // a short group, whole: no break before its "(" (the run ending inside its word joins it)
      from = Math.max(g[0], last);
      end = g[1];
      cut = false;
    } else if (CMP.test(m[0])) {
      // a comparison or equals sign standing alone and the number after it (DD 0612 4): the sign to the number's unit
      // word when the number has one (the run's fit below drops one that does not fit with the sign: the number's run is
      // glued without it, as before), else to its word, else to the number; none fits: the number as before
      const i = at + 2;
      const d = /\d/.test(text[i]) ? i : i + 1;
      const [run, glue] = number(d);
      const own = unitEnd(d, d, run);
      end = own > 0 ? own : ([wordEnd(i), glue > 0 ? glue : run].find((e) => fits(at, e)) ?? -1);
    } else if (opener || /[–-]/.test(m[0])) {
      // an opening bracket's partner, or a dash's inside a word ("24일–28일": Chrome breaks after the dash; a number's
      // own dashes go with the number): a whole number when one follows and it fits, else one character (and once
      // glued, the rest of that number stays plain: its tail is not glued on its own)
      const i = at + 1;
      if (/[–-]/.test(m[0]) && (at === 0 || /\s/.test(text[at - 1]))) {
        // a dash at a word's start ("-5도"): a sign, not a spot
      } else if (i < text.length && /\d/.test(text[i])) {
        const [run, glue] = number(i);
        const whole = glue > 0 ? glue : run;
        const unit = unitEnd(at, i, run);
        const [h, isHead] = unit > 0 || !opener ? [-1, false] : headAt(at, i, run);
        end = unit > 0 ? unit : h > 0 ? h : fits(at, whole) ? whole : i + 1;
        head = h > 0 && isHead;
        glueSkip = run;
      } else if (opener && (t = timeAt(i)) && timeEnd(at, t) > 0) {
        // an opening mark before a time of day: the mark and the time ("‘오후 3:00", "(오후 3:00까지)"), as `tied()`,
        // or with a range's head ("[(오전 9시~]|10시까지예요)")
        end = timeEnd(at, t);
        head = end === t.dash;
      } else if (i < text.length && !/\s/.test(text[i])) end = i + step(i);
    } else if (m[0] === " ·") {
      // a "·" between words rides on the word before it, as in `tied()` (no line opens on "·"): the space and "·" in
      // one span, joined to a glued run ending there. No line breaks before a space (UAX #14 LB7), so the word and
      // " ·" go together, and a word too wide for its line still takes its emergency break at the span's start, as
      // plain text does (a span from the word's last character split such words inside: +26 WebKit, +45 Chrome over
      // a 100–200 px sweep). The word (from the last break box in it) and " ·" fit a glued run, 16 characters and 9 em:
      // WebKit starts a longer word (a URL) on a line of its own when " ·" is glued to it (+328 lines over 199 replies,
      // breaks inside words 60 → 427), and a word that fills its line alone takes the line break at the span's start,
      // the span's space drawn there (8 emoji · at 208 px, text size 130 %)
      let word = at;
      while (word > 0 && at - word < GLUE_MAX && !/\s/.test(text[word - 1])) word--;
      const own = word < at && (word === 0 || /\s/.test(text[word - 1])); // a whole word of 16 characters at most
      // a word at the text's start goes on in `before` when that ends on a character (no box at the start): with the
      // word `before` ends on ("**3,000엔**부터 ·"), and not at all when that is longer
      const head = Math.max(word, box);
      const ext = head === 0 && box !== 0 && afterChar ? lead : "";
      const fit =
        (ext || !afterChar || head > 0 || box === 0) &&
        at + 2 - head + ext.length <= GLUE_MAX &&
        glueEm(ext + text.slice(head, at + 2)) <= GLUE_EM;
      if ((at > last || at === glueEnd) && own && fit) end = at + 2;
      // at the text's start, on the word `before` ends on ("**구름 클리닉** · 8,000엔")
      else if (at === 0 && lead && lead.length + 2 <= GLUE_MAX && glueEm(`${lead} ·`) <= GLUE_EM) end = 2;
    } else if (m[0] === "·") {
      // a "·" inside a word ("전화·카카오톡"): Chrome breaks before it, WebKit never. With the character before it
      // (its whole grapheme cluster, "👍🏻·", "🇰🇷·"; the whole number for a digit: a number is never cut) or the glued
      // run ending there, and a break box after it when a character follows (`breakAfter`): the break after "·" stays,
      // which WebKit drops at a nowrap span's end ("전화·카카 / 오톡" without the box). Plain after a closing mark left
      // plain (no span opens on a closer)
      const prev = prevAt(at);
      if (at === glueEnd) end = at + 1;
      else if (!BREAK_END.test(prev) && !/[)）」』】〕”’]/u.test(prev)) {
        from = at - prev.length;
        if (/\d/.test(prev))
          while (
            from > last &&
            at - from <= GLUE_MAX &&
            (/\d/.test(text[from - 1]) ||
              (/[.,:/–-]/.test(text[from - 1]) && from - 2 >= last && /\d/.test(text[from - 2])))
          )
            from--;
        end = at + 1;
      }
    } else if (m[0] === "~") {
      // a "~" inside a word after a letter (DD 1818: "24일~28일에", "3월~5월까지", "월~금"; `TILDE_IN`): Chrome breaks
      // before it, WebKit after it. The whole word (from the run before when one ends inside it) when it fits a glued
      // run, else without the closers and marks it ends on, else the letter before it, the "~" and the number (or the
      // character) after it ("일~28"). At a word's end the word up to it ("[좋아요~]", DD 1954 1)
      const startOf = (f: number) => (f === glueEnd ? runStart : f);
      let ws = at;
      while (ws > last && !/\s/.test(text[ws - 1])) ws--;
      let we = at + 1;
      while (we < text.length && !/\s/.test(text[we])) we++;
      let te = at + 1;
      while (text[te] === "~") te++;
      const whole = [we, bare(we)].find((e) => e > at + 1 && fits(startOf(ws), e));
      if (!/[\p{L}\d]/u.test(text[te] ?? "")) {
        // at the word's end (DD 1954 1: "좋아요~ 내일은"): the word up to its last "~" when it fits a glued run, else
        // the letter before it and its "~"s (a digit before the letter keeps the word's start: "[9시~]", not "9[시~]")
        const f = at === glueEnd ? at : at - prevAt(at).length;
        const w = [ws, f].find((x) => fits(startOf(x), te));
        if (w !== undefined) [from, end] = [w, te];
      } else if (whole) [from, end] = [ws, whole];
      else {
        const f = at === glueEnd ? at : at - prevAt(at).length;
        const i = at + 1;
        const [run, glue] = /\d/.test(text[i]) ? number(i) : [i + step(i), -1];
        const e = glue > 0 ? glue : run;
        if (fits(startOf(f), e)) [from, end] = [f, e];
      }
    } else if (DAY_PART.test(m[0])) {
      // a part of the day before a time (DD 0517-b 1): with the time's word, particle and all, and a bare hour's minutes
      // or 반 ("오후 2시예요.", "오후 3시 30분까지", "아침 7시 반에"), as `tied()` ties them: at a word's start, or as a
      // range's second half after its dash: right after its glued head, a break box between ("오전 11:50– / 오후 1:10에");
      // right after a glued clock, one run with it when it fits ("11:50–오후 1:10에"), else on its own
      const second = at > 0 && /[–~-]/.test(text[at - 1]);
      if (second || (at === 0 ? !afterChar : /\s/.test(text[at - 1]))) {
        t = timeAt(at, !second);
        end = timeEnd(at, t);
        head = !!t && end > 0 && end === t.dash;
        if (second && end > at) {
          if (at === glueEnd) cut = true;
          else if (at - 1 === glueEnd && fits(runStart, end)) from = at - 1;
        }
      }
    } else {
      // a closing bracket, "。" or "、": what it closes on, the glued run ending there or the character before it (a
      // whole number when that is a digit: a number is never cut), and for a bracket the mark or letter right after
      // it, left out when the run would grow too long with it. A span never opens on the bracket after a character
      // (both engines break at a nowrap span's start, "W / )W" measured): when what it closes on does not fit, it
      // stays plain, and so does one right after a closing mark left plain ("가」」…」" past the cap) or at the text's
      // start (a run of its own after a link: "carry-in/ / )." with "[).]" glued)
      if (at === 0 || (at > last && (BREAK_END.test(text[at - 1]) || /[”’]/.test(text[at - 1])))) {
        // a closing mark at the start or after one left plain: plain too
      } else {
        if (at > last && !/\s/.test(text[at - 1])) {
          from = at - (at >= 2 && /[\udc00-\udfff]/.test(text[at - 1]) ? 2 : 1);
          if (/\d/.test(text[at - 1]))
            while (from > last && at - from <= GLUE_MAX && (/\d/.test(text[from - 1]) || (/[.,:/–-]/.test(text[from - 1]) && from - 2 >= last && /\d/.test(text[from - 2]))))
              from--;
        }
        const held = from < at || at === glueEnd;
        // "。" and "、" hold on to what comes before them only: a break after them is a sentence's or a clause's
        const after = at + 1 < text.length && AFTER_CLOSE.test(String.fromCodePoint(text.codePointAt(at + 1)!));
        if (after && !/[。、]/.test(m[0])) {
          end = at + 1 + step(at + 1);
          if (held && !fits(from === glueEnd ? runStart : from, end)) end = at + 1;
        } else if (held) end = at + 1;
      }
    }
    // no edge inside a grapheme cluster: the span takes the whole cluster at either end ("(🇰🇷", "👨‍👩‍👧)", "가̂·"),
    // within a glued run's length, or the spot stays plain: a span past 16 characters with a cluster still going on
    // is too long for `fits`. `last` is never inside one, so `from` stops there. Spots take no space or line break, and
    // a surrogate pair is always whole (`step`, `prevAt`)
    if (end > at) {
      while (inside(end) && end - from <= GLUE_MAX) end += step(end);
      while (inside(from) && end - from <= GLUE_MAX) from -= prevAt(from).length;
    }
    // side by side with the run before: one span, unless plain text breaks there or an opener follows a character (a
    // short group joins the run ending inside its word, whatever follows that run: `groupAt`)
    let join = from === glueEnd && (!breakAfter() || (!!g && g[0] < last)) && !cut;
    // too long together: a dash or a number starts a run of its own after a break box (a break before the number,
    // where WebKit would otherwise break inside it); a closer, "。", "、", " ·" and a word's "·" stay plain
    const fresh = join && end > at && !fits(runStart, end) && /^[\d–-]$/u.test(m[0]) && fits(from, end);
    if (fresh) join = false;
    const start = join ? runStart : from;
    if (end > at && (g || (join && groupRun) ? fitsGroup : fits)(start, end) && end <= oddAt) {
      if (join) out.pop();
      else {
        const after = breakAfter();
        if (after) out.push(brk(`b${(box = last)}`));
        if (from > last) out.push(text.slice(last, from));
        if (fresh || (cut && !(after && from === last))) out.push(brk(`w${(box = from)}`));
        spans += 1 + (after ? 1 : 0) + (fresh || (cut && !(after && from === last)) ? 1 : 0);
      }
      out.push(
        <span key={start} className="t-glue">
          {text.slice(start, end)}
        </span>,
      );
      last = glueEnd = end;
      runStart = start;
      groupRun = !!g;
      if (head) headEnd = end;
      skip = Math.max(skip, end, glueSkip);
    }
    SPOT.lastIndex = skip;
  }
  if (!out.length) return text;
  if (breakAfter()) out.push(brk(`b${last}`));
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * A copy slot's content: a plain string goes through `Sentences`; anything else (a node the caller built) is left as
 * it is. `clamp` for a line-clamped slot, its narrowest line in em (the banner body: `{ clamp: 5 }` beside 실행 취소):
 * no sentence blocks (an inline-block sentence would be one tall line to the clamp) and no tie wider (a box wider than
 * the line wraps inside and shows a line more). `line` for a slot that can be narrower than its ties, its narrowest
 * line in em at the width at hand (a results row's subtitle beside its time, from `useWidth`): no tie wider (a box
 * wider than the line wraps inside and takes the line whole, its nbsp drawn at the next line's start), the sentence
 * blocks kept.
 * `sentences: false` turns the sentence blocks off alone.
 */
export function copy(
  node: ReactNode,
  { sentences = true, clamp, line }: { sentences?: boolean; clamp?: number; line?: number } = {},
): ReactNode {
  return typeof node === "string" ? <Sentences text={node} sentences={sentences} clamp={clamp} line={line} /> : node;
}

/**
 * The layout width in px of `ref`'s element (a transform does not change it), read before the first paint and again
 * on every resize; `fallback` until then (a server render, a test) and while the element draws nothing. For
 * `copy(text, { line })` in a slot whose lines follow the viewport: the line at hand, not the narrowest phone's.
 */
export function useWidth(ref: RefObject<Element | null>, fallback: number): number {
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth || fallback);
    const ro = new ResizeObserver(([e]) => e && setWidth(e.contentRect.width || fallback));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, fallback]);
  return width;
}
