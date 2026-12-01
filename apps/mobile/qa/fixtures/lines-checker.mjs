// The line checker's own check (lines.spec runs it in each engine before the sweep): forced breaks (a <br>, plain text,
// no ties) on which qa/lib/lines.mjs must say exactly what it says. Each case names the rules watched here, "time" and
// "number", that it must find; any other rule a case trips is not this check's. DD 1221 (dd-tg/checker.mjs, 14 lines):
// the two judgments added with time-glued (a range's break after its dash before a time of day is no number cut:
// RANGE_NEXT; "N시 / 반에" is a cut time only after a part of the day: dayBefore) had no test of their own. A range by
// "~" is one by "–" (DD 1221, DD 1328): each range case has its "~" twin. A range's head (DD 1603): the break after it
// before a bare time is no number cut (C1, RANGE_FIRST), and its first time left at a line's end before its dash is a cut
// time (C2, HOUR_LINE_END). A "~" opening a line right after a letter is "tilde-start" (DD 1818: "24일 / ~28일에"; not
// after a space, DD 1954 2), never on top of the number or time finding a digit or a range's first time before it makes.
// A number cut at its space after 만 / 억 / 조 from the rest of it is a number cut (DD 2226: "22만 / 4,750건"), while
// the two words fit the block, with the rest's own unit word when it has one; a unit word, a year, an hour, a month, a
// period or a ratio after it, or a number with a 만 / 억 / 조 of its own as big as the head's, is not the rest of the
// number (DD 0023, DD 0101). A short group cut inside or before its "(" is "paren" (DD 0319 1: "Yahoo(지연 / 시세)",
// "절상률 / (엔캐리)"; DD 0612 1–2), 12 characters at most from the word's start (back over a nbsp) or its last "·", or
// its "(" after a space, to the ")", and its tail to a "·" (taken), 16 in all; a break at the space before it, a longer
// one, a break after its "·" or one with no ")" is not.

/** the rules this check watches; a case's `want` is the set of them it must find */
export const CHECKER_RULES = ["time", "number", "tilde-start", "paren"];

/** [id, html of one paragraph (a <br> where the line breaks), the watched rules it must find] */
export const CHECKER_CASES = [
  // a range: the break after its dash before a time of day is the one ui/Text.tsx makes (RANGE_NEXT; a dash after a
  // clock's digits is where a number cut is looked for), its second half a clock or an hour's word; anywhere else in it a
  // cut number, and its second half's part of the day left on the head a cut time
  ["range-head-break", "회의는 오전 11:50–<br>오후 1:10에 끝나요.", []],
  // the second half as copy() ties it, 오후 + U+00A0 + 1:10에 (lead 1324 K4): the nbsp read as the space
  ["range-head-break-nbsp", "회의는 오전 11:50–<br>오후&nbsp;1:10에 끝나요.", []],
  ["range-head-break-hour", "점심은 오전 11:30–<br>오후 1시에 끝나요.", []],
  ["range-head-break-night", "영업 오후 5:30–<br>밤 10시 · 라스트 오더 밤 9시 반", []],
  ["range-daypart-on-head", "회의는 오전 11:50–오후 <br>1:10에 끝나요.", ["time"]],
  ["range-hm-cut", "회의는 오전 11:5<br>0–오후 1:10에 끝나요.", ["number"]],
  ["plain-range-dash", "가격은 10–<br>20만 원이에요.", ["number"]],
  ["range-minutes", "오전 9시–오후 3시 <br>30분에 끝나요.", ["time"]],
  // a sign right after a digit, a letter (no time of day) after it: a cut number
  ["range-sign-word", "기온은 영하 3–<br>영상 2도예요.", ["number"]],
  // the same by "~" (a sign after a digit as "–" is, and RANGE_NEXT's break after it)
  ["tilde-head-break", "회의는 오전 11:50~<br>오후 1:10에 끝나요.", []],
  ["tilde-head-break-nbsp", "회의는 오전 11:50~<br>오후&nbsp;1:10에 끝나요.", []],
  ["tilde-head-break-hour", "점심은 오전 11:30~<br>오후 1시에 끝나요.", []],
  ["tilde-head-break-night", "영업 오후 5:30~<br>밤 10시 · 라스트 오더 밤 9시 반", []],
  ["tilde-daypart-on-head", "회의는 오전 11:50~오후 <br>1:10에 끝나요.", ["time"]],
  ["tilde-hm-cut", "회의는 오전 11:5<br>0~오후 1:10에 끝나요.", ["number"]],
  ["plain-range-tilde", "가격은 10~<br>20만 원이에요.", ["number"]],
  ["tilde-minutes", "오전 9시~오후 3시 <br>30분에 끝나요.", ["time"]],
  ["tilde-sign-word", "기온은 영하 3~<br>영상 2도예요.", ["number"]],
  ["clock-colon", "오전 9:<br>00에 만나요.", ["number"]],
  // "N시 / 반에" and "N시 / 30분": a cut time only when the word before the hour is a part of the day (dayBefore), the
  // same words again later in the paragraph found too
  ["ban-after-hour", "아침 7시 <br>반에 만나요.", ["time"]],
  ["ban-after-eojetbam", "어젯밤 10시 <br>반에 잤어요.", []],
  ["ban-no-daypart", "내일 2시 <br>반에 만나요.", []],
  ["ban-second-time", "어젯밤 10시 반에 잤고, 오늘은 밤 10시 <br>반에 자요.", ["time"]],
  ["ban-inside-a-word", "새벽·2시 반에 깨고, 내일 2시 <br>반에 만나요.", []],
  ["banchan", "오후 2시 <br>반찬 가게예요.", []],
  ["minutes", "내일 오후 3시 <br>30분까지 보내 주세요.", ["time"]],
  // a part of the day cut from its hour; a word that is no hour after it
  ["saebyeok", "새벽 <br>4시에 다시 채워져요.", ["time"]],
  ["bam", "매일 밤 <br>10시에 정리해요.", ["time"]],
  ["menu", "저녁 메뉴 <br>3개를 골랐어요.", []],
  ["before-daypart", "오늘 <br>밤 10시 반이에요.", []],
  ["hours-of-work", "아침 <br>7시간 걸려요.", []],
  // a range's head (DD 1603 R1, C1, C2), each by "~" and "–": the break after the head before a bare time is the one
  // ui/Text.tsx makes; the first time at a line's end and the dash opening the next a cut time; a cut inside the second
  // half's number or after a clock's digits a cut number; a dash after a number that is no time a cut number
  ["head-clock-break", "점심은 낮 12:30~<br>1:30이에요.", []],
  ["head-daypart-alone", "점심은 낮 <br>12:30~1:30이에요.", ["time"]],
  ["head-hour-dash-down", "회의는 9시<br>~10시까지예요.", ["time"]],
  ["head-ban-dash-down", "회의는 9시 반<br>~10시까지예요.", ["time"]],
  ["head-hour-break", "회의는 9시~<br>10시까지예요.", []],
  ["head-ban-break", "회의는 9시 반~<br>10시까지예요.", []],
  ["head-second-cut", "회의는 9시~1<br>0시까지예요.", ["number"]],
  ["head-clock-dash-down", "점심은 12:30<br>~1:30이에요.", ["number"]],
  ["head-no-time", "회의는 1~<br>2시에 해요.", ["number"]],
  ["head-clock-break-en", "점심은 낮 12:30–<br>1:30이에요.", []],
  ["head-daypart-alone-en", "점심은 낮 <br>12:30–1:30이에요.", ["time"]],
  ["head-hour-dash-down-en", "회의는 9시<br>–10시까지예요.", ["time"]],
  ["head-ban-dash-down-en", "회의는 9시 반<br>–10시까지예요.", ["time"]],
  ["head-hour-break-en", "회의는 9시–<br>10시까지예요.", []],
  ["head-ban-break-en", "회의는 9시 반–<br>10시까지예요.", []],
  ["head-second-cut-en", "회의는 9시–1<br>0시까지예요.", ["number"]],
  ["head-clock-dash-down-en", "점심은 12:30<br>–1:30이에요.", ["number"]],
  ["head-no-time-en", "회의는 1–<br>2시에 해요.", ["number"]],
  // a "~" inside a word after a letter (DD 1818): opening a line it is "tilde-start"; the break after it before a digit
  // is a number cut already ("24일~ / 28일에"); after a digit the number rule has it ("영하 3 / ~영상 2도"), and a line
  // opening with "–" is not this rule's
  ["tilde-date-down", "축제는 24일<br>~28일에 열려요.", ["tilde-start"]],
  ["tilde-month-down", "꽃은 3월<br>~5월까지예요.", ["tilde-start"]],
  ["tilde-day-down", "평일 월<br>~금에 열어요.", ["tilde-start"]],
  ["tilde-date-break", "축제는 24일~<br>28일에 열려요.", ["number"]],
  ["tilde-sign-down", "기온은 영하 3<br>~영상 2도예요.", ["number"]],
  ["tilde-date-dash-down", "축제는 24일<br>–28일에 열려요.", []],
  // DD 1954: a "~" at a word's end opening a line is one too; after a space in the source it is a word of its own, and
  // on the first line nothing; the cut ui/Text.tsx makes after the "~" of a word wider than its slot (the "~" ending a
  // tie) is no number cut, one inside a tie is
  ["tilde-end-down", "정말 좋아요<br>~ 내일은 맑대요.", ["tilde-start"]],
  ["tilde-after-space", "LLM 첫 문장 <br>~1.0초예요.", []],
  ["tilde-first-line", "~1.0초면 돼요.<br>그다음은 쉬어요.", []],
  ["tilde-cut", 'Text.tsx가 하루 <span class="t-tie">2번~</span><br>3번이면 돼요.', []],
  ["tilde-cut-in-tie", '축제는 <span class="t-tie">24일~<br>28일에</span> 열려요.', ["number"]],
  ["tilde-cut-digit", '기간은 <span class="t-tie">3~</span><br>5일이에요.', ["number"]],
  ["tilde-cut-letter", '하루 <span class="t-tie">최대</span><br>3번이에요.', ["number"]],
  // a number's 만 / 억 / 조 and the rest of it on two lines (DD 2226); its unit, a year, an hour, or the two wider than
  // the block (a 25-syllable rest at 420 px), or a number with no 만 / 억 / 조 before the space, are not
  ["big-rest", "실업수당 4주 평균 22만 <br>4,750건이에요.", ["number"]],
  ["big-rest-cheon", "케이크는 3만 <br>5천 원이에요.", ["number"]],
  ["big-rest-eok", "모두 1억 <br>2,000만 원이에요.", ["number"]],
  ["big-unit", "평균 22만 <br>건이에요.", []],
  ["big-year", "누적 100만 <br>2026년에 넘었어요.", []],
  ["big-hour", "회비는 3만 <br>9시에 내요.", []],
  ["big-not-big", "점수는 20 <br>30이었어요.", []],
  ["big-wide", "모두 22만 <br>4,750건이라고들었는데정말그랬는지아무도몰랐대요그렇대요.", []],
  // the rest's unit word kept with it, the three wider than the block (a word UNIT reads as one: "원," and anything)
  ["big-unit-wide", "케이크는 3만 <br>5천 원,그런데정말그랬는지아무도몰랐대요그렇대요정말로요.", []],
  // a rest with a 만 / 억 / 조 of its own as big as the head's, or a date word after it, is not one (DD 0023); a smaller
  // one is
  ["big-same-place", "점수는 10만 <br>20만이에요.", []],
  ["big-bigger-place", "후보는 1억 <br>3조예요.", []],
  ["big-date", "가입자는 3만 <br>12월에 넘었어요.", []],
  ["big-four-digits", "누적 100만 <br>2300명이에요.", []],
  ["big-cheon-place", "차이는 1만 <br>3천만 원이에요.", []],
  ["big-rest-jo", "모두 1조 <br>2억 원이에요.", ["number"]],
  // a period or a ratio after it is no rest (DD 0101); money in 달러 and a share count (three digits before 주) are
  ["big-period", "누적 100만 <br>2주 만에 넘었어요.", []],
  ["big-percent", "가입자는 100만 <br>3% 늘었어요.", []],
  ["big-dollar", "모두 3만 <br>5,000달러예요.", ["number"]],
  ["big-shares", "모두 1만 <br>500주예요.", ["number"]],
  // % written out is a ratio too; a 천만 head has its rest (DD 0131)
  ["big-percent-word", "가입자는 100만 <br>3퍼센트 늘었어요.", []],
  ["big-cheonman", "모두 3천만 <br>5천 원이에요.", ["number"]],
  // a wide word after the rest that is no unit word, or after a rest that ends on no number: the two alone count
  ["big-next-wide", "케이크는 3만 <br>5천 와,그런데정말그랬는지아무도몰랐대요그렇대요정말로요.", ["number"]],
  ["big-word-then-unit", "케이크는 3만 <br>5천건 원,그런데정말그랬는지아무도몰랐대요그렇대요정말로.", ["number"]],
  // 퍼, 할 and bp are ratios (DD 0328 3); a rest on 백 alone has its unit word (NUM_END, DD 0328 2), and so does one with
  // a present copula on it (UNIT, DD 0328 1): with it the three are wider than the block
  ["big-percent-short", "가입자는 100만 <br>3퍼 늘었어요.", []],
  ["big-hal", "타율은 100만 <br>3할이에요.", []],
  ["big-bp", "금리는 1만 <br>25bp 올랐어요.", []],
  ["big-baek-unit-wide", "케이크는 3만 <br>5백 원,그런데정말그랬는지아무도몰랐대요그렇대요정말로요.", []],
  ["big-copula-unit-wide", "케이크는 3만 <br>5천 원인데요정말그랬는지아무도몰랐대요그렇대요정말로요.", []],
  // a short group (DD 0319 1): cut inside or before its "(" (the piece fits the block), a number cut inside it is both;
  // whole on the next line, after its "·", past 12 characters or with no ")" it is not
  ["paren-inside", "기준 11월 26일 · Yahoo(지연 <br>시세) · B+", ["paren"]],
  ["paren-before-open", "오늘은 엔화 절상률<br>(엔캐리)가 올랐어요.", ["paren"]],
  ["paren-number", "변동 폭(0.3~<br>0.5%p) 안이에요.", ["number", "paren"]],
  ["paren-twelve", "가나다(라마 바사<br>아자)", ["paren"]],
  ["paren-whole-down", "오늘은 엔화 <br>절상률(엔캐리)가 올랐어요.", []],
  ["paren-after-dot", "기준 11월 26일 · FRED·<br>Yahoo(지연 시세) · B+", []],
  ["paren-tail-dot", "기준 11월 26일 · KRX(지연 시세)·<br>B+", []],
  ["paren-after-space", "범위는 +0.40%p <br>(+0.3~0.5%p)예요.", []],
  ["paren-thirteen", "가나다(라마 바사<br>아자차)", []],
  ["paren-long-name", "하이엔소아청소년과의원<br>(달빛어린이병원)에 가요.", []],
  ["paren-open-only", "기준은 Yahoo(지연 <br>시세 그대로예요.", []],
  // the piece's tail after the ")": to a space, a "(" or a "·" or "/" (taken), 16 in all (DD 0612 1: "절상률(엔캐리) / 가"
  // and "Yahoo(지연 시세) / 에서" are cut; "KRX(지연)· / B+" not; DD 0857 3: "8,000엔(내원)/ / 온라인" not,
  // "8,000엔(내원) / /온라인" is), a "/" inside it its own ("환율(원/ / 달러)이" is a cut), and its start after the last
  // "·" ("FRED· / KRX(지연)" is no cut) or after a "/" ending another's tail (DD 1556 2: "MSFT(마이크로)/AAPL / (애플)"
  // is a cut; a bare "/" is the word's: "TCP/ / IP(인터넷)로" is a cut; its ")" TAIL_MAX characters back at most, as
  // ui/Text.tsx's tailSlash, DD 1935-b N2: "가(나)다라마/ / 바(사)" is no cut, "가(나)다라마바/ / (아)" one); and no
  // number cut after such a "/" (DD 1556 3:
  // "50%(현금)/ / 50%(주식)", while "11/ / 26일" is one)
  ["paren-tail-break", "오늘은 엔화 절상률(엔캐리)<br>가 올랐어요.", ["paren"]],
  ["paren-tail-after-dot", "기준 11월 26일 · KRX(지연)·<br>B+", []],
  ["paren-start-after-dot", "기준 11월 26일 · FRED·<br>KRX(지연) · B+", []],
  ["paren-tail-long", "가나다(라마)바사아자차<br>카타파하거 끝", []],
  ["paren-tail-sixteen", "기준은 Yahoo(지연 시세)<br>에서 받아요.", ["paren"]],
  ["paren-tail-seventeen", "가나다(라마 바사아자)<br>이었습니다", []],
  ["paren-tail-slash", "처방 8,000엔(내원)/<br>온라인 9,980엔", []],
  ["paren-tail-before-slash", "처방 8,000엔(내원)<br>/온라인 9,980엔", ["paren"]],
  ["paren-slash-inside", "오늘은 환율(원/<br>달러)이 올라요.", ["paren"]],
  ["paren-after-tail-slash", "비교는 MSFT(마이크로)/AAPL<br>(애플)이에요.", ["paren"]],
  ["paren-after-bare-slash", "연결은 TCP/<br>IP(인터넷)로 해요.", ["paren"]],
  ["paren-after-spaced-slash", "값은 (나) 다/<br>라(마)예요.", ["paren"]],
  ["paren-tail-slash-reach", "값은 가(나)다라마/<br>바(사) 끝", []],
  ["paren-tail-slash-past-reach", "값은 가(나)다라마바/<br>(아) 끝", ["paren"]],
  ["number-after-tail-slash", "비율은 50%(현금)/<br>50%(주식)예요.", []],
  ["number-bare-slash", "기준일은 11/<br>26일이에요.", ["number"]],
  // a group after a space from its "(" (DD 0612 2), the break at that space kept, and at the block's start; "((" from
  // the first (the inner "(" starts none); its start back over a nbsp (a rider's: "3만&nbsp;원(약 22달러)" is 12 to its
  // ")", "35만&nbsp;원(약 22달러)" 13); one wider than the block may break anywhere
  ["paren-space-before", "기준은 (지연 <br>시세)예요.", ["paren"]],
  ["paren-space-break-before", "기준은 <br>(지연 시세)예요.", []],
  ["paren-double-open", "기준 ((지연 <br>시세)) 끝", ["paren"]],
  ["paren-inner-open", "기준 (<br>(가)나다라마바사아자차카) 끝", []],
  ["paren-block-start", "(지연 <br>시세)예요.", ["paren"]],
  ["paren-rider-short", "모두 3만&nbsp;원<br>(약 22달러)이에요.", ["paren"]],
  ["paren-rider-long", "모두 35만&nbsp;원<br>(약 22달러)이에요.", []],
  ["paren-wide", "<span style=\"font-size:64px\">가나다(라마 <br>바사)</span>", []],
];
