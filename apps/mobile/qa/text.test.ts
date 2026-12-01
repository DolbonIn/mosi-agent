// ui/Text.tsx: which runs become sentences and ties (the layout itself is checked in browsers by qa/lines.spec.mjs)
import { describe, expect, test } from "bun:test";
import { createElement, Fragment, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { copy, emWidth, glued, Sentences, sentencesOf } from "../src/ui/Text";
import { EM_STRINGS, EM_WIDTHS } from "./fixtures/em-widths.mjs";

const html = (text: string, sentences = true) => renderToStaticMarkup(createElement(Sentences, { text, sentences }));

describe("sentencesOf", () => {
  test("splits after . ! ? and a space, nowhere else", () => {
    expect(sentencesOf("주문을 봐요. 주문은 넣지 않아요.")).toEqual(["주문을 봐요.", "주문은 넣지 않아요."]);
    expect(sentencesOf("정말요? 네! 좋아요.")).toEqual(["정말요?", "네!", "좋아요."]);
    expect(sentencesOf("버전 1.5를 써요.")).toEqual(["버전 1.5를 써요."]);
    expect(sentencesOf("  앞뒤 공백  ")).toEqual(["앞뒤 공백"]);
  });
});

describe("Sentences", () => {
  test("one sentence: no sentence spans", () => {
    expect(html("주문은 넣지 않아요.")).toBe("주문은 넣지 않아요.");
  });
  test("two sentences: one inline-block each, a plain space between", () => {
    expect(html("주문을 봐요. 주문은 넣지 않아요.")).toBe('<span class="t-s">주문을 봐요.</span> <span class="t-s">주문은 넣지 않아요.</span>');
  });
  test("ties: a word is cut after each · and before (, the tight pieces tied, a <wbr> between pieces", () => {
    // (a group opened on a word past 12 characters: below, the short one is one piece)
    expect(html("시세를 봐요(주문은 하지 않아요).")).toBe('시세를 봐요<wbr/><span class="t-tie">(주문은</span> 하지 <span class="t-tie">않아요).</span>');
    expect(html("KOPIS에서 지역·장르·기간별 공연(연극·뮤지컬·콘서트)을 찾아줘요.")).toBe(
      'KOPIS에서 <span class="t-tie">지역·</span><wbr/><span class="t-tie">장르·</span><wbr/>기간별 공연<wbr/><span class="t-tie">(연극·</span><wbr/><span class="t-tie">뮤지컬·</span><wbr/><span class="t-tie">콘서트)을</span> 찾아줘요.',
    );
    expect(html("(선택) 메모")).toBe('<span class="t-tie">(선택)</span> 메모');
    expect(html("평범한 문장이에요.")).toBe("평범한 문장이에요.");
    // a ( held by a Latin letter or digit: no cut before it (the browser has no break there either)
    expect(html("presentSheet()로 열어요.")).toBe('<span class="t-tie">presentSheet()로</span> 열어요.');
    expect(html("1(첫째)")).toBe('<span class="t-tie">1(첫째)</span>');
  });
  test("a ( right after a number's unit is held as after a letter or digit (DD 1723 1: Chrome broke \"7% / (직접 정함)\")", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("장중 버퍼 7%(직접 정함)")).toBe(`장중 버퍼 ${t("7%(직접\u00a0정함)")}`); // its group one piece (below)
    expect(html("수익률 ±2.1%(추정)")).toBe(`수익률 ${t("±2.1%(추정)")}`);
    expect(html("회의록 11월 12일(목) 14:05")).toBe(`회의록 11월 ${t("12일(목)")} ${t("14:05")}`);
    expect(html("1,200원(할인가)이에요")).toBe(t("1,200원(할인가)이에요"));
    expect(html("3만원(부가세 포함)")).toBe(t("3만원(부가세\u00a0포함)"));
    // after a space the unit is a word of its own: cut before the ( as before, where its group is no short one (below)
    expect(html("3만 원(부가세 포함)이에요 끝")).toBe(t("3만\u00a0원(부가세\u00a0포함)이에요") + " 끝");
    expect(html("3만 원(부가세와 배송비 포함)이에요")).toBe(`${t("3만\u00a0원")}<wbr/>${t("(부가세와")} 배송비 ${t("포함)이에요")}`);
    // a word that only starts like a unit, and Hangul with no number: cut
    expect(html("2층집(새로 지음, 남향 3층)")).toBe(`2층집<wbr/>${t("(새로")} 지음, 남향 3층)`);
    expect(html("하이엔소아청소년과의원(달빛어린이병원)")).toBe(`하이엔소아청소년과의원<wbr/>${t("(달빛어린이병원)")}`);
    // in a clamp the held ( is cut again where its piece is wider than the narrowest line (plain text ends lines on
    // "(" in WebKit), as before
    const clamped = (text: string, clamp: number) => renderToStaticMarkup(createElement(Sentences, { text, clamp }));
    expect(emWidth("7%(직접")).toBeGreaterThan(3);
    expect(emWidth("7%(직접")).toBeLessThan(4);
    expect(clamped("장중 버퍼 7%(직접 정함)", 4)).toBe(`장중 버퍼 ${t("7%(직접")} 정함)`);
    expect(clamped("장중 버퍼 7%(직접 정함)", 3)).toBe(`장중 버퍼 7%<wbr/>${t("(직접")} 정함)`);
    expect(clamped("1,200원(할인가)이에요", 9)).toBe(`${t("1,200원")}<wbr/>${t("(할인가)이에요")}`);
    // the cut again is only for a unit's "(": one a Latin letter or digit holds is never cut (DD 1954)
    expect(clamped("presentSheet()로 열어요", 5)).toBe("presentSheet()로 열어요");
    expect(renderToStaticMarkup(createElement(Sentences, { text: "주가는 $25.80(+2.1%)이에요", line: 6 }))).toBe("주가는 $25.80(+2.1%)이에요");
  });
  test("a short group is one piece, the spaces in it nbsp (DD 0319 1: 투자's condition row broke \"Yahoo(지연 / 시세)\"; DD 0612 1–2)", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    // DD's three: no break inside the group nor before its "("; after a space a group starts at its "(", its spaces
    // nbsp too (DD 0612 2: the break before the "(" stays)
    expect(html("11월 26일 · Yahoo(지연 시세) · B+")).toBe(`11월 ${t("26일\u00a0·")} ${t("Yahoo(지연\u00a0시세)\u00a0·")} B+`);
    expect(html("엔화 절상률(엔캐리)")).toBe(`엔화 ${t("절상률(엔캐리)")}`);
    expect(html("+0.40%p (+0.3~0.5%p)")).toBe(`${t("+0.40%p")} ${t("(+0.3~0.5%p)")}`);
    expect(html("3만 원 (부가세 포함)")).toBe(`${t("3만\u00a0원")} ${t("(부가세\u00a0포함)")}`);
    expect(html("기준은 Yahoo (지연 시세)예요.")).toBe(`기준은 Yahoo ${t("(지연\u00a0시세)예요.")}`);
    expect(html("기준 (연극·뮤지컬) 중")).toBe(`기준 ${t("(연극·뮤지컬)")} 중`);
    // 12 characters to the ")", then its tail, 16 in all (DD 0612 1: "Yahoo(지연 시세)" is 12)
    expect(html("기준은 Yahoo(지연 시세)에서 받아요")).toBe(`기준은 ${t("Yahoo(지연\u00a0시세)에서")} 받아요`);
    expect(html("TQQQ(나스닥 3배)를 봐요")).toBe(`${t("TQQQ(나스닥\u00a03배)를")} 봐요`);
    expect(html("삼성전자(005930)는 올라요")).toBe(`${t("삼성전자(005930)는")} 올라요`);
    expect(html("가나다(라마 바사아자)이에요.")).toBe(t("가나다(라마\u00a0바사아자)이에요."));
    expect(html("가나다(라마 바사아자)이었습니다")).toBe(`가나다<wbr/>${t("(라마")} ${t("바사아자)이었습니다")}`);
    expect(html("값(속도)이었습니다만요 끝")).toBe(`${t("값(속도)이었습니다만요")} 끝`);
    // a rider before it: the group holds it when the two fit, else the two come apart at the "(" as after a space; the
    // rider counts its word to that "(" ("원")
    expect(html("모두 3만 원(약 22달러)이에요.")).toBe(`모두 ${t("3만\u00a0원(약\u00a022달러)이에요.")}`);
    expect(html("모두 35만 원(약 22달러)이에요.")).toBe(`모두 ${t("35만\u00a0원")}<wbr/>${t("(약\u00a022달러)이에요.")}`);
    expect(html("1,250만 원(부가세 포함)이에요.")).toBe(`${t("1,250만\u00a0원")}<wbr/>${t("(부가세\u00a0포함)이에요.")}`);
    // a "·" inside it is no cut; the piece runs from the word's start or its last "·" to a "·" after the ")" (taken)
    expect(html("공연(연극·뮤지컬)을 찾아요.")).toBe(`${t("공연(연극·뮤지컬)을")} 찾아요.`);
    expect(html("FRED·KRX(지연 시세)·B+")).toBe(`${t("FRED·")}<wbr/>${t("KRX(지연\u00a0시세)·")}<wbr/>B+`);
    expect(html("FRED·Yahoo(지연 시세)·B+")).toBe(`${t("FRED·")}<wbr/>${t("Yahoo(지연\u00a0시세)·")}<wbr/>B+`); // 12, "·"
    expect(html("값(토큰 속도)만 봐요")).toBe(`${t("값(토큰\u00a0속도)만")} 봐요`);
    // a "/" ends the tail as a "·" does (taken), the word cut after it when it goes on (DD 0857 3); one inside the group
    // is the group's
    expect(html("처방 8,000엔(내원)/온라인 끝")).toBe(`처방 ${t("8,000엔(내원)/")}<wbr/>온라인 끝`);
    expect(html("처방 8,000엔(내원)/온라인·비대면 끝")).toBe(`처방 ${t("8,000엔(내원)/")}<wbr/>${t("온라인·")}<wbr/>비대면 끝`); // the cuts in order (lead P3)
    expect(html("모두 3만 원(약)/개 끝")).toBe(`모두 ${t("3만\u00a0원(약)/")}<wbr/>개 끝`);
    expect(html("가격(원)/ 끝")).toBe(`${t("가격(원)/")} 끝`);
    expect(html("환율(원/달러)이 올라요")).toBe(`${t("환율(원/달러)이")} 올라요`);
    // a group after a "/" ending another's tail starts after it, as after a "·" (DD 1556 2), in a clamp too; a bare "/"
    // is its word's ("TCP/IP(인터넷)로"). One further than TAIL_MAX past the ")" is no such end: the second group from the
    // word's start, no cut inside it ("가(나)다라마바/(아)")
    expect(html("가(나)/다(라)예요.")).toBe(`${t("가(나)/")}<wbr/>${t("다(라)예요.")}`);
    expect(renderToStaticMarkup(createElement(Sentences, { text: "가(나)/다(라)예요.", clamp: 7 }))).toBe(`${t("가(나)/")}<wbr/>${t("다(라)예요.")}`);
    expect(html("시간은 9시(오전)/3시(오후)예요.")).toBe(`시간은 ${t("9시(오전)/")}<wbr/>${t("3시(오후)예요.")}`);
    expect(html("TQQQ(나스닥 3배)/SOXL(반도체 3배)로 사요")).toBe(`${t("TQQQ(나스닥\u00a03배)/")}<wbr/>${t("SOXL(반도체\u00a03배)로")} 사요`);
    // the group after a joined one starts no further back than the joined one: from "가" here, 12 characters to its ")"
    // with six 가 (joined), 13 with seven (not)
    expect(html("가가가가가가( )( ) 끝")).toBe(`${t("가가가가가가(\u00a0)(\u00a0)")} 끝`);
    expect(html("가가가가가가가( )( ) 끝")).toBe(`${t("가가가가가가가(\u00a0)")}<wbr/>${t("(")} ) 끝`);
    expect(html("TCP/IP(인터넷)로 가요, 원/달러(USD)예요.")).toBe(`${t("TCP/IP(인터넷)로")} 가요, ${t("원/달러(USD)예요.")}`);
    expect(html("가(나)다라마바/(아) 끝")).toBe(`${t("가(나)다라마바/(아)")} 끝`);
    expect(html("가(나)다라마/바(사) 끝")).toBe(`${t("가(나)다라마/")}<wbr/>${t("바(사)")} 끝`); // the ")" TAIL_MAX back
    // three words inside 12 characters are one piece too (DD 0612 D2: the join goes on past a word with no ")")
    expect(html("환율(원 대 달러)이 올라요")).toBe(`${t("환율(원\u00a0대\u00a0달러)이")} 올라요`);
    // a "·" before the piece is cut after as before, and a "(" after its ")" ends it ("(KRX)" a piece of its own)
    expect(html("금리·절상률(엔캐리)")).toBe(`${t("금리·")}<wbr/>${t("절상률(엔캐리)")}`);
    expect(html("삼성전자(005930)(KRX)")).toBe(`${t("삼성전자(005930)")}<wbr/>${t("(KRX)")}`);
    // a nbsp in the text is a space: the group after it starts at its "("; one opening on "((" from the first
    expect(html("기준\u00a0(지연 시세) 끝")).toBe(`기준\u00a0${t("(지연\u00a0시세)")} 끝`);
    expect(html("기준 ((지연 시세)) 끝")).toBe(`기준 ${t("((지연\u00a0시세))")} 끝`);
    expect(html("((가 나) 다) 끝")).toBe(`${t("((가\u00a0나)\u00a0다)")} 끝`);
    // an inner "(" starts none: past 12 the outer one is cut as before, before the inner "(" too
    expect(html("((가)나다라마바사아자차카)")).toBe(`${t("(")}<wbr/>${t("(가)나다라마바사아자차카)")}`);
    // a group closed in its word takes no word after it, though that one holds a ")"
    expect(html("시세(지연) 기준(종가)")).toBe(`${t("시세(지연)")} ${t("기준(종가)")}`);
    // 12 characters at most, over spaces or in one word; past that cut as before
    expect(html("가나다(라마 바사아자)")).toBe(t("가나다(라마\u00a0바사아자)"));
    expect(html("가나다(라마 바사아자차)")).toBe(`가나다<wbr/>${t("(라마")} 바사아자차)`);
    expect(html("가나다라(마바사아자차)")).toBe(t("가나다라(마바사아자차)"));
    expect(html("가나다라(마바사아자차카)")).toBe(`가나다라<wbr/>${t("(마바사아자차카)")}`);
    // no ")" in 12 characters, or one across a line break: no group
    expect(html("봐요(주문은 하지 않아요 오늘은 정말로 끝")).toBe(`봐요<wbr/>${t("(주문은")} 하지 않아요 오늘은 정말로 끝`);
    expect(html("Yahoo(지연\n시세) 끝")).toBe(`${t("Yahoo(지연")}\n시세) 끝`);
    // the riders around it as before: a time of day, a determiner
    expect(html("오후 3:00(현지 시각)에 열어요")).toBe(`${t("오후\u00a03:00(현지\u00a0시각)에")} 열어요`);
    expect(html("총 23곳(서울 12곳)")).toBe(t("총\u00a023곳(서울\u00a012곳)"));
    // in a clamp only while the piece fits it ("절상률(엔캐리)" 6.77 em, "Yahoo(지연 시세)" 8.04)
    const clamped = (text: string, clamp: number) => renderToStaticMarkup(createElement(Sentences, { text, clamp }));
    expect(emWidth("절상률(엔캐리)")).toBeGreaterThan(6.5);
    expect(emWidth("절상률(엔캐리)")).toBeLessThan(7);
    expect(clamped("엔화 절상률(엔캐리)", 7)).toBe(`엔화 ${t("절상률(엔캐리)")}`);
    expect(clamped("엔화 절상률(엔캐리)", 6.5)).toBe(`엔화 절상률<wbr/>${t("(엔캐리)")}`);
    expect(clamped("공연(연극·뮤지컬)을 찾아요.", 5)).toBe(`공연<wbr/>${t("(연극·")}<wbr/>${t("뮤지컬)을")} 찾아요.`);
    expect(emWidth("Yahoo(지연 시세)")).toBeGreaterThan(8);
    expect(emWidth("Yahoo(지연 시세)")).toBeLessThan(8.5);
    expect(clamped("Yahoo(지연 시세) · B+", 9)).toBe(`${t("Yahoo(지연\u00a0시세)\u00a0·")} B+`);
    expect(clamped("Yahoo(지연 시세) · B+", 8)).toBe(`${t("Yahoo(지연")} ${t("시세)\u00a0·")} B+`);
    // a rider counts its word to the "(" in the clamp too ("35만 원" 3.53 em; with its group 12.10)
    expect(emWidth("35만 원(약 22달러)이에요.")).toBeGreaterThan(12);
    expect(emWidth("원(약 22달러)이에요.")).toBeLessThan(10);
    expect(clamped("35만 원(약 22달러)이에요.", 10)).toBe(`${t("35만\u00a0원")}<wbr/>${t("(약\u00a022달러)이에요.")}`);
  });
  test("a \"~\" inside a word after a letter: the word is one tie (DD 1818: Chrome broke \"24일 / ~28일에\", WebKit \"24일~ / 28일\")", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("축제는 24일~28일에 열려요.")).toBe(`축제는 ${t("24일~28일에")} 열려요.`);
    expect(html("꽃은 3월~5월까지예요.")).toBe(`꽃은 ${t("3월~5월까지예요.")}`);
    expect(html("평일 월~금 열어요")).toBe(`평일 ${t("월~금")} 열어요`);
    expect(html("오전~오후 내내 비가 와요")).toBe(`${t("오전~오후")} 내내 비가 와요`);
    expect(html("식후 30분~1시간 안에 드세요")).toBe(`식후 ${t("30분~1시간")} 안에 드세요`);
    // after a digit it is a number's ("3~영상" as the number rule has it); a bare hour's range keeps its head (R1); a
    // part of the day after it goes with the second half
    expect(html("기온은 영하 3~영상 2도예요.")).toBe("기온은 영하 3~영상 2도예요.");
    expect(html("회의는 9시~10시까지예요.")).toBe(`회의는 ${t("9시~")}<wbr/>10시까지예요.`);
    // 16 characters at most (DD 1954 2); in a clamp only while it fits ("24일~28일에" 6.14 em), cut after its "~" past it
    // (DD 1954 3: "2번 / ~3번이면" reads as "about 3"), as a range's head is
    expect(html("2026년11월24일~28일에")).toBe(t("2026년11월24일~28일에"));
    expect(html("2026년11월24일~28일에는")).toBe("2026년11월24일~28일에는");
    expect(html("2026년11월24일~2026년11월28일")).toBe("2026년11월24일~2026년11월28일");
    const clamped = (text: string, clamp: number) => renderToStaticMarkup(createElement(Sentences, { text, clamp }));
    expect(clamped("축제는 24일~28일에 열려요.", 7)).toBe(`축제는 ${t("24일~28일에")} 열려요.`);
    expect(clamped("축제는 24일~28일에 열려요.", 5)).toBe(`축제는 ${t("24일~")}<wbr/>28일에 열려요.`);
    expect(clamped("하루 2번~3번이면 돼요", 5)).toBe(`하루 ${t("2번~")}<wbr/>3번이면 돼요`);
    expect(clamped("1주~2주~3주예요", 4)).toBe(`${t("1주~")}<wbr/>${t("2주~")}<wbr/>3주예요`);
    // a "~" after a digit is cut nowhere: "3~5일" is a number's
    expect(clamped("기간은 3~5일이에요", 2)).toBe("기간은 3~5일이에요");
  });
  test("a word ending on a \"~\" after a letter is one tie, marks after it too (DD 1954 1: Chrome drew \"좋아요 / ~ 내일은\" at 88–96 px)", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("좋아요~ 고마워요")).toBe(`${t("좋아요~")} 고마워요`);
    expect(html("좋아요~~ 내일은 맑대요")).toBe(`${t("좋아요~~")} 내일은 맑대요`);
    expect(html("네~, 알겠어요")).toBe(`${t("네~,")} 알겠어요`);
    // after a digit or a space it is no word's end ("3~ 5", "약 ~30분"), and none longer than 16 characters
    expect(html("약 ~30분 걸려요")).toBe("약 ~30분 걸려요");
    expect(html("대략 3~ 5명이에요")).toBe("대략 3~ 5명이에요");
    expect(html("아주아주아주아주아주아주좋아요~ 그래요")).toBe('<span class="t-tie">아주아주아주아주아주아주좋아요~</span> 그래요');
    expect(html("아주아주아주아주아주아주아주좋아요~ 그래요")).toBe("아주아주아주아주아주아주아주좋아요~ 그래요");
    const clamped = (text: string, clamp: number) => renderToStaticMarkup(createElement(Sentences, { text, clamp }));
    expect(clamped("좋아요~ 고마워요", 2)).toBe("좋아요~ 고마워요");
  });
  test("a quote or corner bracket with letters on its inner side: the word is tied", () => {
    // (the auxiliary 줘 rides on 기억해 too: one tie, below)
    expect(html("“내 생일은 3월 2일이야 기억해 줘”처럼 말하면 기억해요.")).toBe('<span class="t-tie">“내</span> 생일은 3월 2일이야 <span class="t-tie">기억해\u00a0줘”처럼</span> 말하면 기억해요.');
    expect(html("비워 두면 ‘테스트’예요. ‘운영’이면 국세청에 실제로 전송돼요.")).toBe(
      '<span class="t-s">비워 두면 <span class="t-tie">‘테스트’예요.</span></span> <span class="t-s"><span class="t-tie">‘운영’이면</span> 국세청에 실제로 전송돼요.</span>',
    );
    expect(html("「모시」에게 물어봐요.")).toBe('<span class="t-tie">「모시」에게</span> 물어봐요.');
    expect(html("‘연극’이면(공연)")).toBe('<span class="t-tie">‘연극’이면(공연)</span>'); // a short group: one piece
    expect(html("“좋아요” 하고 답해요.")).toBe('<span class="t-tie">“좋아요”</span> 하고 답해요.');
    // with a time of day in it, the quote, 오후 and the time are one tie (DD 0311-b)
    expect(html("‘오후 3:00 · 팀 회의’처럼")).toBe('<span class="t-tie">‘오후\u00a03:00\u00a0·</span> 팀 <span class="t-tie">회의’처럼</span>');
    // a quote standing alone, or plain words: nothing to hold
    expect(html("그는 “ 하고 멈췄어요.")).toBe("그는 “ 하고 멈췄어요.");
    expect(html("평범한 문장이에요.")).toBe("평범한 문장이에요.");
  });
  test("a number and its unit or counter ride together over a nbsp, tied", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("최대 3.3만 원")).toBe(`최대 ${t("3.3만\u00a0원")}`);
    expect(html("회비 3만 원은 오늘까지 보내 주세요")).toBe(`회비 ${t("3만\u00a0원은")} 오늘까지 보내 주세요`);
    expect(html("10 km를 걸었어요.")).toBe(`${t("10\u00a0km를")} 걸었어요.`);
    expect(html("1,200 명이 봤어요.")).toBe(`${t("1,200\u00a0명이")} 봤어요.`);
    expect(html("용량은 5 GB, 속도는 50 %예요.")).toBe(`용량은 ${t("5\u00a0GB,")} 속도는 ${t("50\u00a0%예요.")}`);
    expect(html("모두 23 곳을 찾았어요")).toBe(`모두 ${t("23\u00a0곳을")} 찾았어요`);
    // a "·" between amounts: each amount tied, a break allowed after the dot
    expect(html("1만 원·2만 원")).toBe(`${t("1만\u00a0원·")}<wbr/>${t("2만\u00a0원")}`);
    // inside sentences
    expect(html("회비는 3만 원이에요. 오늘까지 보내 주세요.")).toBe(`<span class="t-s">회비는 ${t("3만\u00a0원이에요.")}</span> <span class="t-s">오늘까지 보내 주세요.</span>`);
    // not a unit: the word goes on with more than a particle, a Latin word, a line break, or a run over 16 characters
    expect(html("버전 3 일정을 봐요.")).toBe("버전 3 일정을 봐요.");
    expect(html("오후 2 대학로에서")).toBe("오후 2 대학로에서");
    expect(html("3 일요일")).toBe("3 일요일");
    expect(html("10 minutes")).toBe("10 minutes");
    expect(html("3\n원")).toBe("3\n원");
    expect(html("3천 원짜리 커피")).toBe(`${t("3천\u00a0원짜리")} 커피`);
    // over 16 characters with its unit: the unit stays apart (the number alone is tied for its commas)
    expect(html("12,345,678,901 원짜리")).toBe(`${t("12,345,678,901")} 원짜리`);
    expect(html("3만원은 붙어 있어요.")).toBe("3만원은 붙어 있어요.");
  });
  test("a number's 만 / 억 / 조 and the rest of the same number after the space ride together, its unit word too (DD 2226 on MF 2213: \"22만 / 4,750건\" reads as two numbers)", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("실업수당 4주 평균 22만 4,750건이에요")).toBe(`실업수당 4주 평균 ${t("22만\u00a04,750건이에요")}`);
    expect(html("3만 5천 원이에요")).toBe(t("3만\u00a05천\u00a0원이에요"));
    expect(html("총 1억 2,000만 원")).toBe(t("총\u00a01억\u00a02,000만\u00a0원"));
    expect(html("약 22만 100명이 봤어요")).toBe(`${t("약\u00a022만\u00a0100명이")} 봤어요`);
    expect(html("22만 4,750건, 25만 건")).toBe(`${t("22만\u00a04,750건,")} ${t("25만\u00a0건")}`);
    expect(html("22만 4,750건·25만 건")).toBe(`${t("22만\u00a04,750건·")}<wbr/>${t("25만\u00a0건")}`);
    // 22만 건: the unit rides on the number as before
    expect(html("평균 22만 건이에요")).toBe(`평균 ${t("22만\u00a0건이에요")}`);
    // a past copula after the unit is still its word (DD 0023, DD 0131: "25만 / 건이었어요" was cut)
    expect(html("실업수당은 25만 건이었어요")).toBe(`실업수당은 ${t("25만\u00a0건이었어요")}`);
    expect(html("회원은 3만 명이었어요")).toBe(`회원은 ${t("3만\u00a0명이었어요")}`);
    expect(html("사과는 3 개였어요")).toBe(`사과는 ${t("3\u00a0개였어요")}`);
    expect(html("가격은 3천 원이었다고요")).toBe(`가격은 ${t("3천\u00a0원이었다고요")}`);
    expect(html("가격은 3 원짜리였어요")).toBe("가격은 3 원짜리였어요");
    // a present copula too (DD 0328 1: DD's sixteen, then the forms they leave out): on 인 / 일 / 죠 / 지 / 라 / 래 / 니
    // after any unit, on 이 / 입 / 임 after one with a final consonant only (차이 is a word: "1조 2조 차이예요" below);
    // "원짜리였어요" (above) stays apart, and so do words that only start like a unit ("3 일정을", "3 일요일", above)
    expect(html("모두 3만 원인데요.")).toBe(`모두 ${t("3만\u00a0원인데요.")}`);
    expect(html("모두 25만 건인데 늘었어요.")).toBe(`모두 ${t("25만\u00a0건인데")} 늘었어요.`);
    expect(html("모두 3만 명이죠.")).toBe(`모두 ${t("3만\u00a0명이죠.")}`);
    expect(html("재고는 3 개죠.")).toBe(`재고는 ${t("3\u00a0개죠.")}`);
    expect(html("재고는 3 개지만 충분해요.")).toBe(`재고는 ${t("3\u00a0개지만")} 충분해요.`);
    expect(html("모두 3만 원이지만 비싸요.")).toBe(`모두 ${t("3만\u00a0원이지만")} 비싸요.`);
    expect(html("모두 3만 원이니까 괜찮아요.")).toBe(`모두 ${t("3만\u00a0원이니까")} 괜찮아요.`);
    expect(html("모두 25만 건이라서 많아요.")).toBe(`모두 ${t("25만\u00a0건이라서")} 많아요.`);
    expect(html("모두 3만 원이라고 해요.")).toBe(`모두 ${t("3만\u00a0원이라고")} 해요.`);
    expect(html("모두 3만 원일까요?")).toBe(`모두 ${t("3만\u00a0원일까요?")}`);
    expect(html("모두 3만 원일 거예요.")).toBe(`모두 ${t("3만\u00a0원일")} 거예요.`);
    expect(html("재고는 3 개인데요.")).toBe(`재고는 ${t("3\u00a0개인데요.")}`);
    expect(html("모두 3만 원인가요?")).toBe(`모두 ${t("3만\u00a0원인가요?")}`);
    expect(html("모두 3만 원이래요.")).toBe(`모두 ${t("3만\u00a0원이래요.")}`);
    expect(html("재고는 3 개래요.")).toBe(`재고는 ${t("3\u00a0개래요.")}`);
    expect(html("모두 3만 원이거든요.")).toBe(`모두 ${t("3만\u00a0원이거든요.")}`);
    expect(html("재고는 3 개라서 충분해요.")).toBe(`재고는 ${t("3\u00a0개라서")} 충분해요.`);
    expect(html("재고는 3 개니까 충분해요.")).toBe(`재고는 ${t("3\u00a0개니까")} 충분해요.`);
    expect(html("모두 3만 원입니까?")).toBe(`모두 ${t("3만\u00a0원입니까?")}`);
    expect(html("합계 3만 원임.")).toBe(`합계 ${t("3만\u00a0원임.")}`);
    expect(html("주소는 3 번지예요.")).toBe(`주소는 ${t("3\u00a0번지예요.")}`);
    expect(html("점수는 3 차이가 나요.")).toBe("점수는 3 차이가 나요.");
    expect(html("재고는 3 개임.")).toBe("재고는 3 개임.");
    expect(html("모두 3 원짜리였어요.")).toBe("모두 3 원짜리였어요.");
    // not the rest of the number: four digits with no comma (a year), an hour, a decimal, five digits
    expect(html("누적 100만 2026년에 넘었어요")).toBe("누적 100만 2026년에 넘었어요");
    expect(html("누적 100만 2300명이에요")).toBe("누적 100만 2300명이에요");
    expect(html("3만 9시에 와요")).toBe("3만 9시에 와요");
    expect(html("3만 1.5배예요")).toBe(`3만 ${t("1.5배예요")}`);
    expect(html("3억 12,345원")).toBe(`3억 ${t("12,345원")}`);
    expect(html("점수는 20 30이었어요")).toBe("점수는 20 30이었어요");
    // a word of a date or time after it (DD 0023 2): 월, 일, 분 (분기), 초, 년, as 시
    expect(html("가입자는 3만 12월에 넘었어요")).toBe("가입자는 3만 12월에 넘었어요");
    expect(html("누적 100만 3일 만에 넘었어요")).toBe("누적 100만 3일 만에 넘었어요");
    expect(html("매출은 5만 2분기에 늘었어요")).toBe("매출은 5만 2분기에 늘었어요");
    expect(html("조회 10만 5초 만에 넘었어요")).toBe("조회 10만 5초 만에 넘었어요");
    expect(html("누적 100만 3년 만이에요")).toBe("누적 100만 3년 만이에요");
    // a period or a ratio after it (DD 0101 1): 주 after one or two digits, 개월, 달, 시간 (시 with no exception), %, 배
    expect(html("누적 100만 2주 만에 넘었어요")).toBe("누적 100만 2주 만에 넘었어요");
    expect(html("100만 52주 최고가예요")).toBe("100만 52주 최고가예요");
    expect(html("누적 100만 3개월 만에 넘었어요")).toBe("누적 100만 3개월 만에 넘었어요");
    expect(html("누적 100만 2달 만에 넘었어요")).toBe("누적 100만 2달 만에 넘었어요");
    expect(html("누적 100만 5시간 만에 넘었어요")).toBe("누적 100만 5시간 만에 넘었어요");
    expect(html("가입자는 100만 3% 늘었어요")).toBe("가입자는 100만 3% 늘었어요");
    expect(html("매출은 3만 2배예요")).toBe("매출은 3만 2배예요");
    // % written out (DD 0131)
    expect(html("가입자는 100만 3퍼센트 늘었어요")).toBe("가입자는 100만 3퍼센트 늘었어요");
    expect(html("가입자는 100만 3프로 늘었어요")).toBe("가입자는 100만 3프로 늘었어요");
    // 퍼 short for 퍼센트, 할, bp (DD 0328 3); 포인트 is a count and rides, as 주 does
    expect(html("가입자는 100만 3퍼 늘었어요.")).toBe("가입자는 100만 3퍼 늘었어요.");
    expect(html("타율은 100만 3할이에요.")).toBe("타율은 100만 3할이에요.");
    expect(html("금리는 1만 25bp 올랐어요.")).toBe("금리는 1만 25bp 올랐어요.");
    expect(html("지수는 1만 3포인트 올랐어요.")).toBe(`지수는 ${t("1만\u00a03포인트")} 올랐어요.`);
    // money in 달러, and shares: 주 after three digits or a comma group
    expect(html("모두 3만 5,000달러예요")).toBe(`모두 ${t("3만\u00a05,000달러예요")}`);
    expect(html("모두 1만 500주예요")).toBe(`모두 ${t("1만\u00a0500주예요")}`);
    expect(html("모두 1만 2,000주예요")).toBe(`모두 ${t("1만\u00a02,000주예요")}`);
    // its own 만 / 억 / 조 as big as the head's or bigger: numbers side by side (DD 0023 1); a smaller one rides
    expect(html("점수는 10만 20만 30만 순이에요")).toBe("점수는 10만 20만 30만 순이에요");
    expect(html("1억 2억 3억 중에 골라요")).toBe("1억 2억 3억 중에 골라요");
    expect(html("후보는 10만 20억 중이에요")).toBe("후보는 10만 20억 중이에요");
    expect(html("1억 3조 사이예요")).toBe("1억 3조 사이예요");
    expect(html("1조 2조 차이예요")).toBe("1조 2조 차이예요");
    // the rest's own 만 / 억 / 조 after 천: "3천만" is a 만 number
    expect(html("1만 3천만 원 차이예요")).toBe(`1만 ${t("3천만\u00a0원")} 차이예요`);
    // NUM_END reads 천만 / 백만 too (DD 0131): the number and its unit, and a 천만 head and its rest
    expect(html("1억 3천만 원이에요")).toBe(t("1억\u00a03천만\u00a0원이에요"));
    expect(html("예산은 3천만 원이에요")).toBe(`예산은 ${t("3천만\u00a0원이에요")}`);
    expect(html("예산은 3백만 원이에요")).toBe(`예산은 ${t("3백만\u00a0원이에요")}`);
    // 백 alone as 천 alone (DD 0328 2), a rest's too
    expect(html("모두 5백 원이에요.")).toBe(`모두 ${t("5백\u00a0원이에요.")}`);
    expect(html("모두 5천 원이에요.")).toBe(`모두 ${t("5천\u00a0원이에요.")}`);
    expect(html("모두 3만 5백 원이에요.")).toBe(`모두 ${t("3만\u00a05백\u00a0원이에요.")}`);
    expect(html("모두 3천만 5천 원이에요")).toBe(`모두 ${t("3천만\u00a05천\u00a0원이에요")}`);
    // a 백 or 십 before 만 reads as the same head (DD 0328 D1)
    expect(html("모두 3백만 5천 원이에요")).toBe(`모두 ${t("3백만\u00a05천\u00a0원이에요")}`);
    expect(html("5천만 3억 차이예요")).toBe("5천만 3억 차이예요");
    // and after 백 or 십 (DD 0101 2)
    expect(html("1만 3백만 원 차이예요")).toBe(`1만 ${t("3백만\u00a0원")} 차이예요`);
    expect(html("총 1조 2억 원")).toBe(t("총\u00a01조\u00a02억\u00a0원"));
    expect(html("총 1조 3,000만 원")).toBe(t("총\u00a01조\u00a03,000만\u00a0원"));
    // past 16 characters together, or wider than a clamp's line: apart at the space, as before
    expect(html("1,234만 5,678건이었다고요")).toBe(`${t("1,234만")} ${t("5,678건이었다고요")}`);
    const clamped = (text: string, clamp: number) => renderToStaticMarkup(createElement("p", null, copy(text, { clamp })));
    expect(clamped("평균 22만 4,750건이에요", 5)).toBe("<p>평균 22만 4,750건이에요</p>");
    expect(clamped("평균 22만 4,750건이에요", 10)).toBe(`<p>평균 ${t("22만\u00a04,750건이에요")}</p>`);
    // the rest's own unit word stays with it: the three wider than the line, the 만 stays apart as before, the unit on
    // the rest where that fits ("3만 / 5천 원이고,", never "3만 5천 / 원이고,"); past a line break the two ride
    const lined = (text: string, line: number) => renderToStaticMarkup(createElement("p", null, copy(text, { line })));
    expect(lined("케이크는 3만 5천 원이고, 합계예요", 7)).toBe(`<p>케이크는 3만 ${t("5천\u00a0원이고,")} 합계예요</p>`);
    expect(lined("케이크는 3만 5천 원이고, 합계예요", 9)).toBe(`<p>케이크는 ${t("3만\u00a05천\u00a0원이고,")} 합계예요</p>`);
    expect(clamped("케이크는 3만 5천 원이고, 합계예요", 5)).toBe("<p>케이크는 3만 5천 원이고, 합계예요</p>");
    expect(lined("케이크는 3만 5천\n원이고, 합계예요", 7)).toBe(`<p>케이크는 ${t("3만\u00a05천")}\n원이고, 합계예요</p>`);
    // past 16 characters, the three: the rest keeps its unit word, as before
    expect(html("모두 1,234만 5,678 원이에요,그런데요")).toBe(`모두 ${t("1,234만")} ${t("5,678\u00a0원이에요,그런데요")}`);
    // a word after the rest that is no unit of it is no reason: the two ride
    expect(lined("회비는 3만 5천 정도예요", 6.5)).toBe(`<p>회비는 ${t("3만\u00a05천")} 정도예요</p>`);
    // a number riding on anything but its 만 / 억 / 조 (약, 월, …) is not this rule's: as before (DD 1603 3 is its own)
    expect(lined("약 5천 원이에요", 6.5)).toBe(`<p>${t("약\u00a05천")} 원이에요</p>`);
  });
  test("a number with a separator inside is tied, whole piece, 16 characters at most", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("수수료는 3.3%이고 할인은 12.5%예요")).toBe(`수수료는 ${t("3.3%이고")} 할인은 ${t("12.5%예요")}`);
    expect(html("합계는 1,200,000원이고")).toBe(`합계는 ${t("1,200,000원이고")}`);
    expect(html("내일 12:30에 만나요")).toBe(`내일 ${t("12:30에")} 만나요`);
    // after 오전 / 오후 the time rides on it (DD 0311-b)
    expect(html("오후 12:30에 만나요")).toBe(`${t("오후\u00a012:30에")} 만나요`);
    expect(html("기간은 11–16일이고 비율은 1/2이에요")).toBe(`기간은 ${t("11–16일이고")} 비율은 ${t("1/2이에요")}`);
    expect(html("마감은 2026-11-17이고")).toBe(`마감은 ${t("2026-11-17이고")}`);
    expect(html("할인은 3%이고 기온은 18°C예요")).toBe(`할인은 ${t("3%이고")} 기온은 ${t("18°C예요")}`);
    expect(html("할인은 3% 정도예요")).toBe("할인은 3% 정도예요");
    // with its unit: one tie
    expect(html("최대 3.3만 원이고")).toBe(`최대 ${t("3.3만\u00a0원이고")}`);
    // a piece cut at a · keeps its own tie
    expect(html("3.3만·5.5만")).toBe(`${t("3.3만·")}<wbr/>${t("5.5만")}`);
    // a range by "~" as one by "–" (DD 1603 R3)
    expect(html("3~5일 걸려요")).toBe(`${t("3~5일")} 걸려요`);
    expect(html("3–5일 걸려요")).toBe(`${t("3–5일")} 걸려요`);
    // no separator inside, or longer than 16 characters: left alone
    expect(html("3만원은 그대로")).toBe("3만원은 그대로");
    expect(html("합계는 1,234,567,890,123원이에요")).toBe("합계는 1,234,567,890,123원이에요");
  });
  test("a unit takes 에서, 에게, 에는 and 에도 after it too", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("23 곳에서 찾았어요")).toBe(`${t("23\u00a0곳에서")} 찾았어요`);
    expect(html("3 명에게 보냈어요")).toBe(`${t("3\u00a0명에게")} 보냈어요`);
    expect(html("5 곳에는 없고 2 개에도 없어요")).toBe(`${t("5\u00a0곳에는")} 없고 ${t("2\u00a0개에도")} 없어요`);
    // a longer word after the unit is still no particle
    expect(html("3 일에서도")).toBe("3 일에서도");
  });
  test("a one-syllable determiner standing alone rides forward on the next word", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("7시에 한 번 더 알려 드릴게요")).toBe(`7시에 ${t("한\u00a0번")} 더 알려 드릴게요`);
    expect(html("새 메시지가 왔어요")).toBe(`${t("새\u00a0메시지가")} 왔어요`);
    expect(html("이 기능은 첫 주에만 써요")).toBe(`${t("이\u00a0기능은")} ${t("첫\u00a0주에만")} 써요`);
    expect(html("몇 시에 가요")).toBe(`${t("몇\u00a0시에")} 가요`);
    // with a number and its unit: one tie; two determiners in a row: one tie
    expect(html("총 23 곳을 찾았어요")).toBe(`${t("총\u00a023\u00a0곳을")} 찾았어요`);
    expect(html("약 30 분 걸려요")).toBe(`${t("약\u00a030\u00a0분")} 걸려요`);
    expect(html("이 두 사람")).toBe(t("이\u00a0두\u00a0사람"));
    // not standing alone (an answer's comma, a quote), not a determiner, or over 16 characters: left alone
    expect(html("네, 알겠어요")).toBe("네, 알겠어요");
    expect(html("‘한 번’만")).toBe(`${t("‘한")} ${t("번’만")}`);
    expect(html("나이 많은 분")).toBe("나이 많은 분");
    expect(html("그 국립현대미술관서울관어린이미술관")).toBe("그 국립현대미술관서울관어린이미술관");
  });
  test("a one-syllable period or area noun rides forward on the amount or scope after it", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    // the benefit card: "월 최대" and "3.3만 원", two ties
    expect(html("정부 기여금 월 최대 3.3만 원")).toBe(`정부 기여금 ${t("월\u00a0최대")} ${t("3.3만\u00a0원")}`);
    expect(html("연 4.5% 금리")).toBe(`${t("연\u00a04.5%")} 금리`);
    expect(html("주 3회, 일 1회")).toBe(`${t("주\u00a03회,")} ${t("일\u00a01회")}`);
    expect(html("월 약 30만 원")).toBe(`${t("월\u00a0약\u00a030만\u00a0원")}`);
    expect(html("일 단위로 모아요")).toBe(`${t("일\u00a0단위로")} 모아요`);
    expect(html("‘강남구 근처’처럼 구 단위까지만 보여요")).toBe(`${t("‘강남구")} ${t("근처’처럼")} ${t("구\u00a0단위까지만")} 보여요`);
    // another word after it: apart ("회 한 접시": the determiner still takes its word)
    expect(html("주 정부와 일 처리")).toBe("주 정부와 일 처리");
    expect(html("월 약속")).toBe("월 약속");
    expect(html("회 한 접시")).toBe(`회 ${t("한\u00a0접시")}`);
    expect(html("구 정보")).toBe("구 정보");
  });
  test("a one-syllable auxiliary verb rides back on the -아/-어 form before it", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("예약해 둔 식당에서 만나요")).toBe(`${t("예약해\u00a0둔")} 식당에서 만나요`);
    expect(html("이름을 적어 줘.")).toBe(`이름을 ${t("적어\u00a0줘.")}`);
    expect(html("한번 써 볼 만해요")).toBe(`한번 ${t("써\u00a0볼")} 만해요`);
    expect(html("“기억해 줘”처럼")).toBe(t("“기억해\u00a0줘”처럼"));
    expect(html("모아 둔 것, 가 볼 곳, 돼 본 적")).toBe(`${t("모아\u00a0둔")} 것, ${t("가\u00a0볼")} 곳, ${t("돼\u00a0본")} 적`);
    // not after -아/-어, or more than one syllable: apart
    expect(html("할 줄 알아요")).toBe("할 줄 알아요");
    expect(html("적어 줄게요")).toBe("적어 줄게요");
    expect(html("가방 둔 곳")).toBe("가방 둔 곳");
  });
  test("a comparison or equals sign standing alone rides forward on the number after it (DD 0612 4: \"≤ / 0\" in the indicator gallery)", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("3.82% − 4.00% = −0.18%p ≤ 0")).toBe(`${t("3.82%")} − ${t("4.00%")} ${t("=\u00a0−0.18%p")} ${t("≤\u00a00")}`);
    expect(html("PER ≤ 15배면 사요")).toBe(`PER ${t("≤\u00a015배면")} 사요`);
    expect(html("2 > 1, 1 < 2, 3 ≠ +4")).toBe(`2 ${t("&gt;\u00a01,")} 1 ${t("&lt;\u00a02,")} 3 ${t("≠\u00a0+4")}`);
    // the number's riders after it too, unless that leaves its unit behind (as a 만's rest does: DD 2226)
    expect(html("이익 ≥ 3만 원이면")).toBe(`이익 ${t("≥\u00a03만\u00a0원이면")}`);
    expect(html("x ≥ 3만 5천 원")).toBe(`x ${t("≥\u00a03만\u00a05천\u00a0원")}`);
    expect(html("≥ 123,456,789 원이에요")).toBe(`≥ ${t("123,456,789\u00a0원이에요")}`);
    // no number after it, a sign on a word, or "→": apart (DD's invest-8 verdict: a line may break after "→")
    expect(html("a ≤ b, x≤ 3, 3 → 5배")).toBe("a ≤ b, x≤ 3, 3 → 5배");
  });
  test("a time of day rides together: 오전 / 오후 and the hour's word, particle and all, then the minutes after a bare hour (DD 0301 2)", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    // the server's none sentence: "첫 판정은 오늘 / 오전 8시에 나와요." at 320 × 130 %, not "오전 / 8시에"
    expect(html("첫 판정은 오늘 오전 8시에 나와요.")).toBe(`${t("첫\u00a0판정은")} 오늘 ${t("오전\u00a08시에")} 나와요.`);
    expect(html("평일 오전 9시에 출석체크")).toBe(`평일 ${t("오전\u00a09시에")} 출석체크`);
    expect(html("오후 3시.")).toBe(t("오후\u00a03시."));
    expect(html("오후 12시부터 오후 1시까지")).toBe(`${t("오후\u00a012시부터")} ${t("오후\u00a01시까지")}`);
    expect(html("오전 8시")).toBe(t("오전\u00a08시"));
    // the minutes after a bare hour: one tie
    expect(html("내일 오후 3시 30분까지 보내 주세요")).toBe(`내일 ${t("오후\u00a03시\u00a030분까지")} 보내 주세요`);
    expect(html("오전 10시 5분")).toBe(t("오전\u00a010시\u00a05분"));
    // after a particle the hour's phrase is over; a clock with no 오전 / 오후, hours of work, no hour: apart
    expect(html("오후 3시에 30분 걸려요")).toBe(`${t("오후\u00a03시에")} 30분 걸려요`);
    expect(html("3시 30분에 만나요")).toBe("3시 30분에 만나요");
    expect(html("오전 8시간 근무")).toBe("오전 8시간 근무");
    expect(html("오전 중에 할게요")).toBe("오전 중에 할게요");
    expect(html("오후 123시")).toBe("오후 123시");
    expect(html("오후 3시 20명")).toBe(`${t("오후\u00a03시")} 20명`);
    // over 16 characters: left alone
    expect(html("오후 3시 30분까지는요오오오오")).toBe(`${t("오후\u00a03시")} 30분까지는요오오오오`);
    // a data line's clock keeps its own tie and nothing more (the judgment line, the stale line)
    expect(html("11월 27일 08:00 판정 · 어제와 같아요")).toBe(`11월 27일 ${t("08:00")} ${t("판정\u00a0·")} 어제와 같아요`);
    expect(html("오늘 08:00 판정을 하지 못했어요. 11월 26일 판정이에요.")).toBe(
      `<span class="t-s">오늘 ${t("08:00")} 판정을 하지 못했어요.</span> <span class="t-s">11월 26일 판정이에요.</span>`,
    );
  });
  test("h:mm after 오전 / 오후 rides the same way, a range whole; 오늘 or a date before it and a \" · \" item after stay apart (DD 0311-b)", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("오늘 오후 3:12")).toBe(`오늘 ${t("오후\u00a03:12")}`);
    expect(html("오전 7:30에 알려요")).toBe(`${t("오전\u00a07:30에")} 알려요`);
    expect(html("11월 14일 (금) 오전 9:00")).toBe(`11월 14일 ${t("(금)")} ${t("오전\u00a09:00")}`);
    // a range: whole, across noon too ("오전 11:50–오후 1:10" rides on the dash's 오후)
    expect(html("카카오톡 · 메시지 6개 · 오후 7:12–7:30")).toBe(`${t("카카오톡\u00a0·")} 메시지 ${t("6개\u00a0·")} ${t("오후\u00a07:12–7:30")}`);
    expect(html("오전 11:50–오후 1:10")).toBe(t("오전\u00a011:50–오후\u00a01:10"));
    // in quotes or brackets: the opening mark and 오전 / 오후 go with the time
    expect(html("친구의 모시에게 ‘오후 3:00 · 팀 회의’처럼 보여요")).toBe(`친구의 모시에게 ${t("‘오후\u00a03:00\u00a0·")} 팀 ${t("회의’처럼")} 보여요`);
    expect(html("(오후 3:00까지)")).toBe(t("(오후\u00a03:00까지)"));
    // the dot after the time rides on it as every dot does; the item after it stays apart
    expect(html("오전 10:00 · 30분 전")).toBe(`${t("오전\u00a010:00\u00a0·")} 30분 전`);
    // a clock with no 오전 / 오후, or a number that is no clock: as before
    expect(html("내일 15:00 시작")).toBe(`내일 ${t("15:00")} 시작`);
    expect(html("오후 3.5배")).toBe(`오후 ${t("3.5배")}`);
  });
  test("새벽 / 아침 / 낮 / 저녁 / 밤 ride as 오전 / 오후 do, \"N시 반\" as the minutes do, and a range too long for one tie breaks after its dash (DD 0517-b)", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    // a part of the day and the hour's word, particle and all (the app's own copy: QUOTA_RESET, the daily briefing)
    expect(html("새벽 4시에 다시 채워져요.")).toBe(`${t("새벽\u00a04시에")} 다시 채워져요.`);
    expect(html("매일 아침 7시에 알려요")).toBe(`매일 ${t("아침\u00a07시에")} 알려요`);
    expect(html("매일 밤 10시에 정리해요")).toBe(`매일 ${t("밤\u00a010시에")} 정리해요`);
    expect(html("오늘 저녁 7시 2명")).toBe(`오늘 ${t("저녁\u00a07시")} 2명`);
    expect(html("공연은 저녁 7시 30분에 시작해요")).toBe(`공연은 ${t("저녁\u00a07시\u00a030분에")} 시작해요`);
    expect(html("낮 12:30에 봐요")).toBe(`${t("낮\u00a012:30에")} 봐요`);
    // hours of a span, a word holding the part of the day, no hour: apart
    expect(html("아침 7시간 걸려요")).toBe("아침 7시간 걸려요");
    expect(html("어젯밤 10시에")).toBe("어젯밤 10시에");
    expect(html("저녁 메뉴 3개")).toBe("저녁 메뉴 3개");
    // 반 after a bare hour, alone, with a particle or a mark: one tie
    expect(html("오후 2시 반에 봐요")).toBe(`${t("오후\u00a02시\u00a0반에")} 봐요`);
    expect(html("아침 7시 반까지")).toBe(t("아침\u00a07시\u00a0반까지"));
    expect(html("오후 2시 반.")).toBe(t("오후\u00a02시\u00a0반."));
    expect(html("새벽 4시 반쯤에")).toBe(t("새벽\u00a04시\u00a0반쯤에"));
    expect(html("오늘 밤 10시 반이에요")).toBe(`오늘 ${t("밤\u00a010시\u00a0반이에요")}`);
    // after an opening mark too
    expect(html("(오후 3시 30분)")).toBe(t("(오후\u00a03시\u00a030분)"));
    // a word that only starts with 반, 반 after a particle, 반 after a clock with no part of the day: apart
    expect(html("오후 2시 반찬")).toBe(`${t("오후\u00a02시")} 반찬`);
    expect(html("오후 2시 반값")).toBe(`${t("오후\u00a02시")} 반값`);
    expect(html("오후 2시 반대예요")).toBe(`${t("오후\u00a02시")} 반대예요`);
    expect(html("오후 2시 반나절")).toBe(`${t("오후\u00a02시")} 반나절`);
    expect(html("오후 2시에 반 정도")).toBe(`${t("오후\u00a02시에")} 반 정도`);
    expect(html("2시 반에 만나요")).toBe("2시 반에 만나요");
    // a range across noon over 16 characters: the head to its dash and the second half, a <wbr> between
    expect(html("오전 11:50–오후 1:10에 만나요")).toBe(`${t("오전\u00a011:50–")}<wbr/>${t("오후\u00a01:10에")} 만나요`);
    expect(html("(오전 11:50–오후 1:10에)")).toBe(`${t("(오전\u00a011:50–")}<wbr/>${t("오후\u00a01:10에)")}`);
    expect(html("오전 11시–오후 1시 30분에")).toBe(`${t("오전\u00a011시–")}<wbr/>${t("오후\u00a01시\u00a030분에")}`);
    // within 16 characters, whole (as before), a bare hour's minutes after the dash too; a second half over the cap alone
    // stays apart, its part of the day too
    expect(html("오전 9시–오후 6시 운영")).toBe(`${t("오전\u00a09시–오후\u00a06시")} 운영`);
    expect(html("오전 9시–오후 1시 30분")).toBe(t("오전\u00a09시–오후\u00a01시\u00a030분"));
    expect(html("오전 11:50–오후 1:10까지는요오오오오오오")).toBe(`${t("오전\u00a011:50–")}<wbr/>오후 ${t("1:10까지는요오오오오오오")}`);
    // a range's bare hours: no minutes after them; a part of the day with more after it is no range's second half
    expect(html("오후 3시–4시 30분")).toBe(`${t("오후\u00a03시–4시")} 30분`);
    expect(html("오전 11:50–오후쯤 3시에")).toBe(`${t("오전\u00a011:50–오후쯤")} 3시에`);
    // a part of the day after the dash with no time after it: no range to break
    expect(html("오전 11:50–오후 중에")).toBe(`${t("오전\u00a011:50–오후")} 중에`);
    // in a clamp (5 em), the same break after the dash, the second half tied only while it fits the clamp
    expect(renderToStaticMarkup(createElement(Sentences, { text: "7:12–오후 3시", clamp: 5 }))).toBe(`${t("7:12–")}<wbr/>${t("오후\u00a03시")}`);
    expect(renderToStaticMarkup(createElement(Sentences, { text: "오전 11:50–오후 1:10에", clamp: 5 }))).toBe(`오전 ${t("11:50–")}<wbr/>오후 ${t("1:10에")}`);
  });
  test("a range by \"~\" goes as one by \"–\" does: whole within 16 characters, else its head to the tilde and its second half (DD 1221)", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("평일 오전 9시~오후 6시에 열어요")).toBe(`평일 ${t("오전\u00a09시~오후\u00a06시에")} 열어요`);
    expect(html("오전 9시~오후 1시 30분")).toBe(t("오전\u00a09시~오후\u00a01시\u00a030분"));
    expect(html("오전 9시~10시까지")).toBe(t("오전\u00a09시~10시까지"));
    expect(html("영업 오전 11:30~오후 9:30까지 해요")).toBe(`영업 ${t("오전\u00a011:30~")}<wbr/>${t("오후\u00a09:30까지")} 해요`);
    expect(renderToStaticMarkup(createElement(Sentences, { text: "7:12~오후 3시", clamp: 5 }))).toBe(`${t("7:12~")}<wbr/>${t("오후\u00a03시")}`);
    // every "–" range of the time-of-day tests, "~" for "–": the same ties
    for (const s of ["오전 9시–오후 6시 운영", "오전 9시–오후 1시 30분", "오전 11:50–오후 1:10", "오전 11:50–오후 1:10에 만나요", "(오전 11:50–오후 1:10에)", "오전 11시–오후 1시 30분에", "오전 11:50–오후 1:10까지는요오오오오오오", "오후 3시–4시 30분", "오전 11:50–오후쯤 3시에", "오전 11:50–오후 중에", "오후 7:12–7:30"])
      expect(html(s.replaceAll("–", "~"))).toBe(html(s).replaceAll("–", "~"));
    // no part of the day before it: its head alone (DD 1603 R1, below)
    expect(html("영업은 9시~10시까지")).toBe(`영업은 ${t("9시~")}<wbr/>10시까지`);
  });
  test("a range's head is always one tie, its part of the day, first time and dash, a <wbr> after it (DD 1603 R1, R2); \"–\" and \"~\" alike", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    for (const d of ["~", "–"]) {
      // R1: no part of the day, never whole: the head tied (a bare hour, with 반 or its minutes)
      expect(html(`회의는 9시${d}10시까지예요.`)).toBe(`회의는 ${t(`9시${d}`)}<wbr/>10시까지예요.`);
      expect(html(`회의는 9시 반${d}10시까지예요.`)).toBe(`회의는 ${t(`9시\u00a0반${d}`)}<wbr/>10시까지예요.`);
      expect(html(`회의는 9시 30분${d}10시 30분까지예요.`)).toBe(`회의는 ${t(`9시\u00a030분${d}`)}<wbr/>10시 30분까지예요.`);
      // R2: a part of the day and the whole within 16 characters: whole ("12:30~1:30이에요." is a number: tied whole too)
      expect(html(`점심은 낮 12:30${d}1:30이에요.`)).toBe(`점심은 ${t(`낮\u00a012:30${d}1:30이에요.`)}`);
      expect(html(`회의는 오전 9시${d}10시까지예요.`)).toBe(`회의는 ${t(`오전\u00a09시${d}10시까지예요.`)}`);
      expect(html(`회의는 아침 9시 반${d}10시까지예요.`)).toBe(`회의는 ${t(`아침\u00a09시\u00a0반${d}10시까지예요.`)}`);
      // past 16: the head and the second half (R1), never "낮 / 12:30~…"
      expect(html(`점심시간은 낮 12:30${d}1:30까지예요요.`)).toBe(`점심시간은 ${t(`낮\u00a012:30${d}`)}<wbr/>${t("1:30까지예요요.")}`);
      expect(html(`회의는 오전 9시${d}10시까지만이에요요요.`)).toBe(`회의는 ${t(`오전\u00a09시${d}`)}<wbr/>10시까지만이에요요요.`);
      // in a clamp: the head and the second half each tied while it fits the clamp (6 em), apart when not (4 em)
      expect(renderToStaticMarkup(createElement(Sentences, { text: `낮 12:30${d}1:30이에요.`, clamp: 6 }))).toBe(`${t(`낮\u00a012:30${d}`)}<wbr/>${t("1:30이에요.")}`);
      expect(renderToStaticMarkup(createElement(Sentences, { text: `낮 12:30${d}1:30이에요.`, clamp: 4 }))).toBe(`낮 12:30${d}1:30이에요.`);
      // a clock with no part of the day: one number (R3); "9시간" is no hour: its "~" is a word's (DD 1818), its "–" plain
      expect(html(`점심은 12:30${d}1:30이에요.`)).toBe(`점심은 ${t(`12:30${d}1:30이에요.`)}`);
      expect(html(`매일 9시간${d}10시간 자요`)).toBe(d === "~" ? `매일 ${t("9시간~10시간")} 자요` : "매일 9시간–10시간 자요");
      // a second half with a part of the day after a bare hour: whole as before ("9시~오후 6시에")
      expect(html(`9시${d}오후 6시에 열어요`)).toBe(`${t(`9시${d}오후\u00a06시에`)} 열어요`);
    }
  });
  test("a word holding a domain is tied whole, path and particle too, at any length", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    expect(html("코드를 microsoft.com/devicelogin에 입력하고")).toBe(`코드를 ${t("microsoft.com/devicelogin에")} 입력하고`);
    expect(html("example.co.kr에서 보세요")).toBe(`${t("example.co.kr에서")} 보세요`);
    expect(html("user@example.com으로 보내요")).toBe(`${t("user@example.com으로")} 보내요`);
    expect(html("web3.io에서 받아요")).toBe(`${t("web3.io에서")} 받아요`);
    expect(html("https://example.com/a/very/long/path/to/the/page")).toBe(t("https://example.com/a/very/long/path/to/the/page"));
    // a digit after the point, one letter, or a space: no domain
    expect(html("e.g. 이렇게", false)).toBe("e.g. 이렇게");
    expect(html("2.x로 올려요")).toBe("2.x로 올려요");
    expect(html("끝났어요. Next는", false)).toBe("끝났어요. Next는");
  });
  test("clamp: no sentence blocks, and no tie or nbsp run wider than the slot's narrowest line", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    const clamped = (text: string, clamp = 5) => renderToStaticMarkup(createElement("p", null, copy(text, { clamp })));
    // emWidth: "microsoft.com/devicelogin에" 13.6 em, "example.com에서" 8.3: plain in a clamp, tied elsewhere; "x.com에"
    // 3.9 still tied
    expect(clamped("microsoft.com/devicelogin에 입력해요.")).toBe("<p>microsoft.com/devicelogin에 입력해요.</p>");
    expect(clamped("example.com에서 봐요.")).toBe("<p>example.com에서 봐요.</p>");
    expect(clamped("example.com에서 봐요.", 10)).toBe(`<p>${t("example.com에서")} 봐요.</p>`);
    expect(clamped("microsoft.com/devicelogin에 입력해요.", 10)).toBe("<p>microsoft.com/devicelogin에 입력해요.</p>");
    expect(clamped("x.com에 봐요. 오늘 와요.")).toBe(`<p>${t("x.com에")} 봐요. 오늘 와요.</p>`);
    expect(clamped("합계 1,234,567,890원이에요")).toBe("<p>합계 1,234,567,890원이에요</p>");
    expect(clamped("12:30–14:45 일정")).toBe("<p>12:30–14:45 일정</p>");
    expect(clamped("12:30–14:45 일정", 10)).toBe(`<p>${t("12:30–14:45")} 일정</p>`);
    expect(clamped("2026-11-17 일정")).toBe("<p>2026-11-17 일정</p>");
    expect(clamped("12:30 일정")).toBe(`<p>${t("12:30")} 일정</p>`);
    // a merge over 5 em is not made: no nbsp either
    expect(html("그 미술관에서")).toBe(t("그\u00a0미술관에서"));
    expect(clamped("그 미술관에서")).toBe("<p>그 미술관에서</p>");
    expect(clamped("총 23 곳을 찾았어요")).toBe(`<p>${t("총\u00a023\u00a0곳을")} 찾았어요</p>`);
    // a "·" rides only while the word and the dot fit, so the amount stays one box either way: at 5.4 em "32,400원 ·"
    // 5.03 em (a nbsp counts 0.284, "·" 0.3) rides, "132,400원" 4.92 em keeps its tie and "132,400원 ·" 5.50 em is not
    // made (a line may start with the dot); a word over the clamp gets no nbsp run either
    expect(clamped("쿠팡 · 32,400원 · 눌러서 확인하기", 5.4)).toBe(
      `<p>${t("쿠팡\u00a0·")} ${t("32,400원\u00a0·")} 눌러서 확인하기</p>`,
    );
    expect(clamped("쿠팡 · 132,400원 · 눌러서 확인하기", 5.4)).toBe(
      `<p>${t("쿠팡\u00a0·")} ${t("132,400원")} ${t("·")} 눌러서 확인하기</p>`,
    );
    expect(clamped("쿠팡 · 132,400원 · 눌러서 확인하기", 10)).toBe(`<p>${t("쿠팡\u00a0·")} ${t("132,400원\u00a0·")} 눌러서 확인하기</p>`);
    expect(clamped("합계 1,234,567,890원 · 결제")).toBe(`<p>합계 1,234,567,890원 ${t("·")} 결제</p>`);
    // sentences={false} alone keeps every tie
    expect(html("microsoft.com/devicelogin에 입력해요. 끝.", false)).toBe(`${t("microsoft.com/devicelogin에")} 입력해요. 끝.`);
    // a piece cut before a unit's "(" that then fits keeps its "~" whole (DD 2226 R6: "[24일~]|28일|…" cut it again)
    expect(clamped("축제는 24일~28일(목)에 열려요", 6)).toBe(`<p>축제는 ${t("24일~28일")}<wbr/>${t("(목)에")} 열려요</p>`);
  });
  test("emWidth: never under the font's measured width (fixtures/em-widths.mjs), ASCII and Latin-1 each at its own", () => {
    const all = Object.entries(EM_WIDTHS);
    expect(all.filter(([s, w]) => emWidth(s) < w)).toEqual([]);
    // each ASCII and Latin-1 character at its own measured width, rounded up to 0.001 (no step over it; a space and a
    // nbsp 0.284, "·" 0.3), Hangul 1
    const latin = all.filter(([s]) => /^[\x20-\x7e\u00a0-\u00ff]$/u.test(s));
    expect(latin.length).toBeGreaterThan(180);
    expect(latin.filter(([s, w]) => emWidth(s) > w + 0.001 + 1e-9)).toEqual([]);
    expect([emWidth(" "), emWidth("\u00a0"), emWidth("·")]).toEqual([0.284, 0.284, 0.3]);
    expect(all.filter(([s]) => /^[\uac00-\ud7af]$/u.test(s) && emWidth(s) !== 1)).toEqual([]);
    // the marks Korean copy uses past Latin-1, on steps
    const marks: [string, number][] = [
      ["’", 0.32], ["“", 0.48], ["•", 0.48], ["–", 0.63],
      ["…", 0.88], ["—", 0.88], ["→", 0.97], ["₩", 0.97],
    ];
    expect(marks.filter(([c, x]) => emWidth(c) !== x)).toEqual([]);
    // a skin tone on an emoji, an emoji joined to the one before and the style selector add nothing; a keycap's frame
    // does; a skin tone alone and a character after a joiner that is no emoji count
    expect(emWidth("👍🏻")).toBe(1.5);
    expect(emWidth("👩‍💻")).toBe(1.5);
    expect(emWidth("❤️")).toBe(1.5);
    expect(emWidth("1️⃣")).toBeCloseTo(1.467, 9);
    expect(emWidth("🏻")).toBe(1.5);
    expect(emWidth("가\u200d·")).toBeCloseTo(1.3, 9);
    expect(emWidth("")).toBe(0);
    // other scripts count wide ("﷽" 3.21, "𒐫" 4.64), and so does a sign spanning the digits after it; a combining mark
    // counts nothing
    expect(emWidth("﷽")).toBe(4.7);
    expect(emWidth("\u0600")).toBe(4.7);
    expect(emWidth("e\u0301")).toBe(0.575);
  });
  test("emWidth: never under a string's drawn width where kerning widens a pair (fixtures/em-widths.mjs EM_STRINGS)", () => {
    expect(Object.entries(EM_STRINGS).filter(([s, w]) => emWidth(s) < w)).toEqual([]);
    // a pair counts its kerning once, on its first character: "_j" 0.587 + 0.249 + 0.079, "j_" none; "r’s" 0.384 +
    // 0.32 + 0.527 + 0.064
    expect(emWidth("_j")).toBeCloseTo(0.915, 9);
    expect(emWidth("j_")).toBeCloseTo(0.836, 9);
    expect(emWidth("r’s")).toBeCloseTo(1.295, 9);
  });
  test("clamp: a box wider than the slot's line by the font is not made, one that fits is", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    const clamped = (text: string, clamp = 5) => renderToStaticMarkup(createElement("p", null, copy(text, { clamp })));
    // drawn 5.96, 7.62, 6.09, 5.41 and 6.72 em wide at the narrowest text size, over 5: the old measure (jamo, emoji
    // and capitals 0.6) tied them
    expect(clamped("웃겨(ㅋㅋㅋㅋㅋㅋ)")).toBe("<p>웃겨(ㅋㅋㅋㅋㅋㅋ)</p>");
    expect(clamped("😂😂😂😂😂·끝")).toBe("<p>😂😂😂😂😂·끝</p>");
    expect(clamped("WWWWWW·끝")).toBe("<p>WWWWWW·끝</p>");
    expect(clamped("GWANGJU·끝")).toBe("<p>GWANGJU·끝</p>");
    expect(clamped("(★★★★★)를")).toBe("<p>(★★★★★)를</p>");
    // emoji sequences count once ("👍🏻👍🏻👍🏻·" 4.68 em drawn, 4.80 by emWidth): tied
    expect(clamped("👍🏻👍🏻👍🏻·끝")).toBe(`<p>${t("👍🏻👍🏻👍🏻·")}<wbr/>끝</p>`);
    expect(clamped("👨‍👩‍👧👨‍👩‍👧·끝")).toBe(`<p>${t("👨‍👩‍👧👨‍👩‍👧·")}<wbr/>끝</p>`);
    expect(clamped("1️⃣2️⃣·끝")).toBe(`<p>${t("1️⃣2️⃣·")}<wbr/>끝</p>`);
    // narrow letters and "1" count narrow: "fontanaclinic ·" 6.62 em drawn (6.66), "010-1111-1111" 6.40 (6.42; the
    // old measure: 8.4 and 7.8, over 7.5)
    expect(clamped("문의는 fontanaclinic · 전화", 7.5)).toBe(`<p>문의는 ${t("fontanaclinic\u00a0·")} 전화</p>`);
    expect(clamped("010-1111-1111 전화", 7.5)).toBe(`<p>${t("010-1111-1111")} 전화</p>`);
  });
  test("line: no tie or nbsp run wider than a narrow slot's narrowest line, the sentence blocks kept", () => {
    const t = (x: string) => `<span class="t-tie">${x}</span>`;
    const lined = (text: string, line?: number) => renderToStaticMarkup(createElement("p", null, copy(text, { line })));
    // "고성군문화복지센터 ·" 9.584 em: beside "뮤지컬 · 11.27~11.28" at 320 (7.47 em, InfoCards subLine) the dot
    // stays apart; with room it rides
    expect(lined("고성군문화복지센터 · 강원", 7.47)).toBe(`<p>고성군문화복지센터 ${t("·")} 강원</p>`);
    expect(lined("고성군문화복지센터 · 강원", 9.58)).toBe(`<p>고성군문화복지센터 ${t("·")} 강원</p>`);
    expect(lined("고성군문화복지센터 · 강원", 9.59)).toBe(`<p>${t("고성군문화복지센터\u00a0·")} 강원</p>`);
    expect(lined("고성군문화복지센터 · 강원")).toBe(`<p>${t("고성군문화복지센터\u00a0·")} 강원</p>`);
    // past the line the word keeps its own tie when that fits ("132,400원" 4.92 em, "132,400원 ·" 5.50), and a word's
    // own tie over it is not made either ("example.com에서" 8.3 em)
    expect(lined("쿠팡 · 132,400원 · 확인", 5.4)).toBe(`<p>${t("쿠팡\u00a0·")} ${t("132,400원")} ${t("·")} 확인</p>`);
    expect(lined("example.com에서 봐요.", 8)).toBe("<p>example.com에서 봐요.</p>");
    expect(lined("총 23 곳을 찾았어요", 2.5)).toBe("<p>총 23 곳을 찾았어요</p>");
    expect(lined("총 23 곳을 찾았어요", 3)).toBe(`<p>${t("총\u00a023")} 곳을 찾았어요</p>`);
    // the sentence blocks stay (a clamp turns them off), the cap holds inside each
    expect(lined("가요. 고성군문화복지센터 · 강원.", 7.47)).toBe(
      `<p><span class="t-s">가요.</span> <span class="t-s">고성군문화복지센터 ${t("·")} 강원.</span></p>`,
    );
    expect(lined("가요. 고성군문화복지센터 · 강원.")).toBe(
      `<p><span class="t-s">가요.</span> <span class="t-s">${t("고성군문화복지센터\u00a0·")} 강원.</span></p>`,
    );
  });
  test("a · opening a line of its own stays there (spaces and nbsp only, no line break)", () => {
    const dot = `<span class="t-tie">·</span>`;
    expect(html("준비물\n· 물\n· 수건", false)).toBe(`준비물\n${dot} 물\n${dot} 수건`);
    expect(html("01*** · 3일 전", false)).toBe(`<span class="t-tie">01***\u00a0·</span> 3일 전`);
  });
  test("a · between spaces rides on the word before it, over a nbsp", () => {
    expect(html("01*** · 3일 전 연결")).toBe('<span class="t-tie">01***\u00a0·</span> 3일 전 연결');
    expect(html("· 앞에 낱말이 없으면 그대로")).toBe('<span class="t-tie">·</span> 앞에 낱말이 없으면 그대로');
  });
  test("ties inside sentences", () => {
    expect(html("계좌를 봐요(조회만). 주문은 넣지 않아요.")).toBe('<span class="t-s">계좌를 <span class="t-tie">봐요(조회만).</span></span> <span class="t-s">주문은 넣지 않아요.</span>');
  });
  test("sentences={false}: ties only", () => {
    expect(html("주문을 봐요. 국내·미국 주식.", false)).toBe('주문을 봐요. <span class="t-tie">국내·</span><wbr/>미국 주식.');
  });
});

describe("the line checker", () => {
  test("qa/lib/lines.mjs holds the same number, unit, one-syllable, time-of-day and domain patterns as ui/Text.tsx", () => {
    const pattern = (file: string, name: string) => readFileSync(new URL(file, import.meta.url), "utf8").match(new RegExp(`const ${name} =\\s*(/.+/u?);`))?.[1];
    for (const name of ["NUM_END", "UNIT", "BIG_END", "BIG_NEXT", "BIG_SIDE", "DET", "DET_NEXT", "PER", "PER_NEXT", "AREA", "AREA_NEXT", "AUX_PREV", "AUX", "HALF_DAY", "HOUR", "MINUTE", "URL_IN"]) {
      const a = pattern("../src/ui/Text.tsx", name);
      expect(a).toBeTruthy();
      expect(pattern("./lib/lines.mjs", name)).toBe(a);
    }
  });
  test("its paren rule (a short group, DD 0319 1, DD 0612 1) caps the group as ui/Text.tsx does: GROUP_MAX, TAIL_MAX", () => {
    const cap = (file: string, name: string) =>
      readFileSync(new URL(file, import.meta.url), "utf8").match(new RegExp(`const ${name} = (\\d+);`))?.[1];
    expect(cap("../src/ui/Text.tsx", "GROUP_MAX")).toBe("12");
    expect(cap("./lib/lines.mjs", "GROUP_MAX")).toBe("12");
    expect(cap("../src/ui/Text.tsx", "TAIL_MAX")).toBe("4");
    expect(cap("./lib/lines.mjs", "TAIL_MAX")).toBe("4");
  });
  test("its RANGE_NEXT (a range's second half: a break after the dash before it is no number cut) names the parts of the day HALF_DAY does, then a space or nbsp and HOUR's time", () => {
    const src = readFileSync(new URL("./lib/lines.mjs", import.meta.url), "utf8");
    const days = (name: string) => src.match(new RegExp(`const ${name} =\\s*/[^\\n]*?\\(\\?:((?:[가-힣]+\\|)+[가-힣]+)\\)`))?.[1];
    expect(days("HALF_DAY")).toBe("오전|오후|새벽|아침|낮|저녁|밤");
    expect(days("RANGE_NEXT")).toBe(days("HALF_DAY"));
    // the whole pattern (lead 1324 K2, DD 1328 D2): no "오후 3시간" taken for a second half, no time part dropped
    const body = (name: string) => src.match(new RegExp(`const ${name} =\\s*/(.+)/u;`))?.[1];
    expect(body("HOUR")?.startsWith("^\\d")).toBe(true);
    expect(body("RANGE_NEXT")).toBe(`^(?:${days("HALF_DAY")})[ \\u00a0]${body("HOUR")!.slice(1)}`);
  });
});

describe("copy", () => {
  test("a string goes through Sentences; a node is left as it is", () => {
    const node = createElement("b", null, "굵게");
    expect(copy(node)).toBe(node);
    expect(renderToStaticMarkup(createElement("p", null, copy("가요. 나요.")))).toBe('<p><span class="t-s">가요.</span> <span class="t-s">나요.</span></p>');
    expect(copy(undefined)).toBe(undefined);
  });
});

describe("glued", () => {
  // [x] marks a nowrap span (.t-glue), | a break box (.t-brk)
  const g = (text: string, before?: string) =>
    renderToStaticMarkup(createElement(Fragment, null, glued(text, before)))
      .replaceAll('<span class="t-brk"></span>', "|")
      .replaceAll('<span class="t-glue">', "[")
      .replaceAll("</span>", "]");
  // the text the nodes hold, read from the nodes (no markup, no escaping)
  const textOf = (n: ReactNode): string =>
    typeof n === "string" ? n : Array.isArray(n) ? n.map(textOf).join("") : isValidElement(n) ? textOf((n.props as { children?: ReactNode }).children) : "";

  test("an opening bracket or quote holds on to what follows it: a whole number, else one character", () => {
    expect(g("도쿄 실크 클리닉(신주쿠, 8,000엔(내원, (2.5mg 4펜 (1,000원 (2025년")).toBe(
      "도쿄 실크 클리닉|[(신]주쿠, [8,000]엔|[(내]원, [(2.5]mg 4펜 [(1,000]원 [(2025]년",
    );
    expect(g("「今日は 『比較 【공지 〔주 “내 생일 ‘테스트")).toBe("[「今]日は [『比]較 [【공]지 [〔주] [“내] 생일 [‘테]스트");
    expect(g("(🍜맛집 “🍜 맛집")).toBe("[(🍜]맛집 [“🍜] 맛집"); // a surrogate pair stays whole
    expect(g("끝( 다음 ( 참고 끝(")).toBe("끝( 다음 ( 참고 끝("); // a space or the end after it: nothing to hold
  });

  test("a number with a separator inside, or with % ‰ ° ℃ and a letter after it; a plain digit run is left alone", () => {
    expect(g("10,200엔 2.5mg 10:30에 1/2 11:39–11:51 2026-11-17 03-5579-5993")).toBe(
      "[10,200]엔 [2.5]mg [10:30]에 [1/2] [11:39–11:51] [2026-11-17] [03-5579-5993]",
    );
    expect(g("93%가 3.3% 이고 25℃에")).toBe("[93%가] [3.3]% 이고 [25℃에]");
    expect(g("2026.11.18. 10, 200")).toBe("[2026.11.18]. 10, 200"); // marks at a number's end stay out
    expect(g("12345678 1,234,567,890,123,456")).toBe("12345678 1,234,567,890,123,456"); // over 16 characters: keeps its breaks
  });

  test("a dash after a word holds on to the number after it (Chrome breaks after the dash); inside a number it is the number's", () => {
    // (an hour's range by "-" takes its head: DD 1603 R1, below)
    expect(g("일정(11월 24일–28일)을 10시-12시 KF-94")).toBe("일정|[(11]월 24일[–28일)을] [10시-]|12시 KF[-94]");
    expect(g("-5도 영하 -1 1–2분 2026-11-18 가-나")).toBe("-5도 영하 -1 [1–2]분 [2026-11-18] 가-나"); // a word's start, a number, no digit after
  });

  test("a closing bracket or quote holds on to the character before it and the mark or letter right after it", () => {
    // (a group past 12 characters: below, a short one is one run)
    expect(g("(달빛어린이병원 소아과) 위례북로 carry-in/). 클리닉 전화), 재팬넷")).toBe("[(달]빛어린이병원 소아[과)] 위례북로 carry-in[/).] 클리닉 전[화),] 재팬넷");
    expect(g("今日は」。 콘서트)을 줘”처럼 끝) 다음 끝)")).toBe("今日[は」。] 콘서[트)을] [줘”처]럼 [끝)] 다음 [끝)]");
    expect(g("😀) 가😀) ( 가 ) 끝 )")).toBe("[😀)] 가[😀)] [( 가 )] 끝 )"); // a surrogate pair stays whole; a space before: nothing
    // a number before it goes whole, never cut
    expect(g("버전 3) 끝 12345) 2026-11-17)")).toBe("버전 [3)] 끝 [12345)] [2026-11-17)]");
    // one run with the opener's: the whole bracket when it fits
    expect(g("(내원) (1,000원) (2025년) (3.3%) 「모시」에게 “물어봐”요. (가)·(나)")).toBe(
      "[(내원)] [(1,000원)] [(2025년)] [(3.3%)] [「모시」에]게 [“물]어[봐”요]. [(가)·]|[(나)]", // "·" joins the run
    );
  });

  test("「。」 and 「、」 hold on to the character before them, not what follows (a break after them is a sentence's)", () => {
    expect(g("ところからお伝えします。まずは直接電話、カカオ")).toBe("ところからお伝えしま[す。]|まずは直接電[話、]|カカオ");
    expect(g("今日は」。 끝 。 😀。 2026。")).toBe("今日[は」。] 끝 。 [😀。] [2026。]"); // after a closer, a space, a surrogate pair, a number
  });

  test("a run ending on a closer, 「。」 or 「、」 keeps the break before kana, kanji or an opener (a box: WebKit drops it)", () => {
    // a closer takes no kana or kanji after it (Japanese breaks there); Hangul (a particle) and marks it still takes
    expect(g("ソラクリニック(梅田)駅 「雨」が降る。「明日」は 하이엔소아청소년과(내원)을 「모시」에게")).toBe(
      "ソラクリニック|[(梅田)]|駅 [「雨」]|が降[る。]|[「明日」]|は 하이엔소아청소년과|[(내원)을] [「모시」에]게",
    );
    // no join across that break: an opener or a closer's character after it starts a run of its own (past a short
    // group: one is whole, "[(가)(나)]", below)
    expect(g("す。雨」当 (가나다라마바사)(아자) 1)(2")).toBe("[す。]|[雨」]|当 [(가나다라마바사)]|[(아자)] [1)]|[(2]");
    // none before a space, a digit, Latin, a closer or the end; one before an opener left plain
    expect(g("終わり。 終わり。2 (a)b 雨」。 終わり。")).toBe("終わ[り。] 終わ[り。]2 [(a)b] [雨」。] 終わ[り。]");
    expect(g("(가)( 끝 (나)(")).toBe("[(가)]|( 끝 [(나)]|(");
  });

  test("a 「·」 after a space rides on the word before it: 「 ·」 in one span, joined to a run ending there", () => {
    expect(g("구름 클리닉(신주쿠) · 9,980엔 · 03-5555-0142 · 끝 ·")).toBe("구름 [클리닉(신주쿠) ·] [9,980]엔[ ·] [03-5555-0142 ·] 끝[ ·]");
    expect(g("가 · 나 · 다 😀 · 🍜 · 끝")).toBe("가[ ·] 나[ ·] 다 😀[ ·] 🍜[ ·] 끝");
    // the word and " ·" fit a glued run, 16 characters and 9 em (a URL stays plain: WebKit would start it on a line of
    // its own; a word filling its line alone would leave " ·" to open the next, its space drawn there)
    expect(g("가나다라마바사아 · 끝 가나다라마바사아자 · 끝 abcdef · 끝 abcdefg · 끝 😀😀😀😀😀😀 · 끝 😀😀😀😀😀😀😀 · 끝")).toBe(
      "가나다라마바사아[ ·] 끝 가나다라마바사아자 · 끝 abcdef[ ·] 끝 abcdefg · 끝 😀😀😀😀😀😀[ ·] 끝 😀😀😀😀😀😀😀 · 끝", // 8.6 9.6 8.1 9.35 8.1 9.35 em
    );
    // counted from the break box in the word
    expect(g("https://example.com/ko/19382/ · 끝 고토의원(後藤医院) · 끝")).toBe(
      "https://example.com/ko/19382/ · 끝 고토의원|[(後]藤医[院) ·] 끝",
    );
    expect(g("가나다라마바사아자차카타파(나) · 끝 가나다라마바사아자차카타파하(다) · 끝")).toBe(
      "가나다라마바사아자차카타파|[(나) ·] 끝 가나다라마바사아자차카타파하|[(다)] · 끝", // 16 and 17 characters
    );
    // no word before, two spaces, a line break: plain (a "·" with no space before it is a word's: the next test)
    expect(g(" · 시작 a  · b 도쿄·오사카 끝\n· 다음")).toBe(" · 시작 a  · b 도[쿄·]|오사카 끝\n· 다음");
    // a run already at the cap: " ·" stays plain (a span beside it would make one unit over the cap: no break between)
    expect(g("(010-1234-5678) · 끝")).toBe("[(010-1234-5678)] · 끝");
  });

  test("a 「·」 inside a word holds on to the character before it, a break box after it when a character follows", () => {
    // Chrome breaks before such a "·" ("전화 / ·카카오톡"), WebKit never; the box keeps the break after it (WebKit
    // drops a break at a nowrap span's end: "전화·카카 / 오톡" without it)
    expect(g("문의는 전화·카카오톡과 LINE 신주쿠·시부야·긴자· 등 전화·")).toBe(
      "문의는 전[화·]|카카오톡과 LINE 신주[쿠·]|시부[야·]|긴[자·] 등 전[화·]",
    );
    // "··": one run, the box after both
    expect(g("東京·大阪 LINE·인스타 ab· 가··나")).toBe("東[京·]|大阪 LIN[E·]|인스타 a[b·] [가··]|나");
    // no box before a closer or a mark: no line opens with those
    expect(g("가·)나 가·,나 가·」 가·。끝")).toBe("[가·)나] [가·],나 [가·」] [가·。]끝");
    // a number before it goes whole, never cut; one past the cap stays plain
    expect(g("6병·3,000엔 1·2층 12345·끝 3,000·5,000원 2.5mg·5mg 12345678901234567·끝")).toBe(
      "6[병·]|[3,000]엔 [1·]|2층 [12345·]|끝 [3,000·]|[5,000]원 [2.5]m[g·]|5mg 12345678901234567·끝",
    );
    expect(g("가)12·끝")).toBe("[가)12·]|끝"); // the number after a glued run joins it, read from the run's end
    // with the glued run ending there, when the two fit
    expect(g("(진료·배송까지 포함해서) 원)·끝 (가)·(나) 같아요。·끝 (010-1234-5678)·끝 (010-1234-56789)·끝")).toBe(
      "[(진료·]|배송까지 포함해[서)] [원)·]|끝 [(가)·]|[(나)] 같아[요。·]|끝 [(010-1234-5678)·]|끝 [(010-1234-56789])·끝",
    );
    // plain: at the text's start (a span opening a run after an element breaks off there: measured) and after a
    // closing mark left plain; after an emoji or a letter with its marks the whole grapheme cluster goes in
    expect(g("·처음 」·끝 )·끝 ”·끝 ❤️·끝 👍🏻·끝 가\u200d·끝 😀·끝")).toBe(
      "·처음 」·끝 )·끝 ”·끝 [❤️·]|끝 [👍🏻·]|끝 [가\u200d·]|끝 [😀·]|끝",
    );
    expect(g("·카카오톡", "전화")).toBe("·카카오톡");
  });

  test("no span or box edge inside a grapheme cluster: the cluster goes in whole, or the spot stays plain", () => {
    // WebKit draws a cluster cut by an edge as its pieces: "🇰🇷" as two letter boxes, "👍🏻" as a thumb and a square
    expect(g("가족👨‍👩‍👧·사진 🇰🇷·🇯🇵 1️⃣·2️⃣ 좋아요👍🏻·최고")).toBe("가족[👨‍👩‍👧·]|사진 [🇰🇷·]|🇯🇵 [1️⃣·]|2️⃣ 좋아요[👍🏻·]|최고");
    expect(g("(👨‍👩‍👧 가족) (🇰🇷 한국) (👍🏻 좋아요) (1️⃣ 첫째)")).toBe("[(👨‍👩‍👧] 가[족)] [(🇰🇷 한국)] [(👍🏻 좋아요)] [(1️⃣ 첫째)]");
    expect(g("(🇰🇷 한국 대한민국) (👍🏻 좋아요 정말로요) (1️⃣ 첫째 둘째 셋째)")).toBe("[(🇰🇷] 한국 대한민[국)] [(👍🏻] 좋아요 정말로[요)] [(1️⃣] 첫째 둘째 셋[째)]");
    expect(g("가족👨‍👩‍👧) 한국🇰🇷) 좋아👍🏻) 가\u0302)·끝")).toBe("가족[👨‍👩‍👧)] 한국[🇰🇷)] 좋아[👍🏻)] [가\u0302)·]|끝");
    // past a glued run's length: plain ("(" and four people, 9.15 em by glueEm; flags side by side are never parted)
    expect(g("(👨‍👩‍👧‍👦 가족) (🇰🇷🇯🇵🇺🇸🇫🇷🇩🇪 국기)")).toBe("(👨‍👩‍👧‍👦 가[족)] (🇰🇷🇯🇵🇺🇸🇫🇷🇩🇪 국[기)]");
    // a mark opening the text, with no letter under it: WebKit sizes it apart from how it draws it, plain (below)
    expect([g("\u0301)끝"), g("\u0301·끝")]).toEqual(["\u0301)끝", "\u0301·끝"]);
    const marks = "\u0301".repeat(16); // a letter with 16 marks: past 16 characters with any spot
    expect(g(`(a${marks} 가${marks}) 가${marks}·끝`)).toBe(`(a${marks} 가${marks}) 가${marks}·끝`);
    // every edge on a cluster boundary (Intl.Segmenter), emoji sequences and marks beside every kind of spot
    const seg = new Intl.Segmenter("ko", { granularity: "grapheme" });
    const edges = (t: string) => {
      const html = renderToStaticMarkup(createElement(Fragment, null, glued(t)));
      const out: number[] = [];
      let pos = 0;
      for (const m of html.matchAll(/<span class="t-glue">([^<]*)<\/span>|<span class="t-brk"><\/span>|([^<]+)/g)) {
        const v = (m[1] ?? m[2] ?? "")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"')
          .replace(/&#x27;/g, "'")
          .replace(/&amp;/g, "&");
        if (m[2] === undefined) out.push(pos, pos + v.length);
        pos += v.length;
      }
      return out;
    };
    // (a virama joins two consonants, GB9c; a Prepend sign the character after it; Thai AM is no mark)
    const E = ["👨‍👩‍👧", "🇰🇷", "👍🏻", "❤️", "1️⃣", "#️⃣", "가\u0302", "e\u0301", "😀", "🏳️‍🌈", "ᄒ\u1161\u11ab"];
    E.push("\u0915\u094d\u0937", "\u0600\u0661", "\u0e01\u0e33", "ｶﾞ", "\r\n", "가\u200c", "\u1100\ud7b0", "\u1112가");
    E.push("👩🏽‍💻", "🏴\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}"); // a toned ZWJ sequence, tag flag
    const S = ["(", ")", "·", " ·", "。", "「", "」", "1,000", "-1", "가", " ", "93%"];
    const cut: string[] = [];
    for (const e of E)
      for (const x of S)
        for (const y of S) {
          const t = `가${x}${e}${y}나`;
          const bounds = new Set([...seg.segment(t)].map((s) => s.index).concat(t.length));
          if (edges(t).some((i) => !bounds.has(i))) cut.push(t);
        }
    expect(cut).toEqual([]);
  });

  test("nothing glued from a character WebKit sizes apart from how it draws it to the line's end", () => {
    // WebKit moves what follows the text box holding it on its line: "(#️⃣ 번호)" with "(#️⃣" glued drew 번 10 px right
    expect(g("(#️⃣ 번호) (*️⃣ 별) (#⃣ 번호)")).toBe("(#️⃣ 번호) (*️⃣ 별) (#⃣ 번호)");
    const odd = ["‼️", "⁉️", "⁉︎", "〽️", "#️", "*\u20e3", "🏻", "%\ufe0e", "가\ufe0f"];
    odd.push("\u{113b7}\u{113b8}", "\u3164", "\uf870"); // a Tulu-Tigalari vowel sign (no font), a filler, a tag
    for (const o of odd) expect(g(`(가) ${o} (나)·다`)).toBe(`[(가)] ${o} (나)·다`);
    // before it and on the next line: glued as ever; digits' keycaps, toned emoji, flags, marks on letters: glued
    expect(g("(가) #️⃣ (나)\n(다) 끝")).toBe("[(가)] #️⃣ (나)\n[(다)] 끝");
    expect(g("(1️⃣ 먼저) (👍🏻 좋아요) (🇰🇷 한국) 가\u0302) (e\u0301) (\u0915\u093f)")).toBe(
      "[(1️⃣ 먼저)] [(👍🏻 좋아요)] [(🇰🇷 한국)] [가\u0302)] [(e\u0301)] [(\u0915\u093f)]",
    );
    // a span would hold it: the spot stays plain, and a run before it ends before it
    expect(g("가·#️⃣ 끝")).toBe("[가·]|#️⃣ 끝");
    expect(g("가(#️⃣)")).toBe("가(#️⃣)");
    // ties and sentence blocks too: none from the word holding it to the line's end, no sentence blocks
    expect(html("지역·공연 #️⃣ 장르·기간")).toBe('<span class="t-tie">지역·</span><wbr/>공연 #️⃣ 장르·기간');
    expect(html("#️⃣ 장르·기간\n지역·공연")).toBe('#️⃣ 장르·기간\n<span class="t-tie">지역·</span><wbr/>공연');
    expect(html("주의‼️ 정말요? 다음은 지역·공연이에요.")).toBe("주의‼️ 정말요? 다음은 지역·공연이에요.");
    expect(html("주의❤️ 정말요? 다음은 지역·공연이에요.")).toBe(
      '<span class="t-s">주의❤️ 정말요?</span> <span class="t-s">다음은 <span class="t-tie">지역·</span><wbr/>공연이에요.</span>',
    );
  });

  test("an opener after a character: a break box before it and no join with a run before (keep-all leaves no break there)", () => {
    expect(g("하이엔소아청소년과의원(달빛어린이병원) 06-4708-3666(우메다) クリニック(2.5mg 池袋東口院(UB클리닉")).toBe(
      "하이엔소아청소년과의원|[(달]빛어린이병[원)] [06-4708-3666]|[(우]메[다)] クリニック|[(2.5]mg 池袋東口院|[(U]B클리닉",
    );
    // none after a space, the start or another opener; one box where a run's break after a closer is already there
    expect(g("(가) 「(나)」 (다라마바사아자)(라) 「明日の雨と風の話」(風)")).toBe(
      "[(가)] [「(나)」] [(다라마바사아자)]|[(라)] [「明]日の雨と風の[話」]|[(風)]",
    );
    expect(g("😀(가 W(1)")).toBe("😀|[(가] [W(1)]"); // after a surrogate pair; after a Latin letter a short group (below)
  });

  test("a URL-like piece in plain text (://, www., @x, x.yy) too long for a glued run stays plain; a shorter one is any text", () => {
    expect(g("(parking.seoul.go.kr)에서 one-clinic-umeda.com/manjaro/(2.5mg) info@hani-clinic.com)에서")).toBe(
      "(parking.seoul.go.kr)에서 one-clinic-umeda.com/manjaro/|[(2.5]m[g)] info@hani-clinic.com)에서",
    );
    // by `glueEm` (Latin 1.25 em) "(@956icgsy)," is 10.46 em and "(aclinic.jp)에서" 14.35: plain; "(@a.jp)에" 7.1: glued
    expect(g("LINE(@956icgsy), LINE @milc.osaka(06-6786-8880) (aclinic.jp)에서 (@a.jp)에 www.ex-1.jp/a(1)")).toBe(
      "LINE(@956icgsy), LINE @milc.osaka|[(06-6786-8880)] (aclinic.jp)에서 [(@a.jp)에] www.ex-1.jp/a|[(1)]",
    );
    // pieces are cut before openers, as markdown.tsx ends a link there
    expect(g("https://example.com/ko/19382/(1)/2026-11-18")).toBe("https://example.com/ko/19382/|[(1)]/[2026-11-18]");
    // " ·" rides before one as before any word; after one only when the word fits ("a.jp ·" 4.65 em, "aclinic.jp ·" 12.15)
    expect(g("기준 · parking.seoul.go.kr · 끝 aclinic.jp · 끝 a.jp · 끝")).toBe(
      "기준[ ·] parking.seoul.go.kr · 끝 aclinic.jp · 끝 a.jp[ ·] 끝",
    );
    expect(g("place.map.kakao.com/1238400864) Dr.Kim(원장)")).toBe("place.map.kakao.com/1238400864) [Dr.Kim(원장)]");
    expect(g("LINE(@abcdefghijk)에 문의")).toBe("LINE(@abcdefghijk)에 문의"); // a handle, no "." in the text
  });

  test("`before`, the run drawn right before: a \" ·\" at the start rides on its last word, an opener after a character gets a box", () => {
    // the word from the start of the word `before` ends on, or from a break box in it ("(시부야) ·"), and " ·" fit a run
    expect(g(" · 8,000엔", "구름 클리닉")).toBe("[ ·] [8,000]엔");
    expect(g(" · 8,000엔", "바람 내과(시부야)")).toBe("[ ·] [8,000]엔");
    expect(g(" · 끝", "하이엔소아청소년과의원")).toBe(" · 끝"); // 13.5 em
    expect(g(" · 끝", "abcdef")).toBe("[ ·] 끝"); // 8.1 em
    expect(g(" · 끝", "abcdefg")).toBe(" · 끝"); // 9.35 em
    expect(g(" · 끝", "가나다라마바사아자차카타파하가나다")).toBe(" · 끝"); // a word of 17 characters
    expect(g(" · 끝", "1-2-3-4-5-6-7-8")).toBe(" · 끝"); // 8.7 em but 17 characters with " ·"
    expect(g(" · 끝", "하이엔소아청소년과의원(원장)")).toBe("[ ·] 끝"); // from the box: "(원장) ·"
    expect(g(" · 끝", "가나다라마바사아자차카타파하가나(원장)")).toBe(" · 끝"); // the word past 16: none
    expect(g(" · 끝", "https://example.com/ko/19382/")).toBe(" · 끝");
    expect(g(" · 끝", "가 ")).toBe(" · 끝"); // no word right before
    expect(g(" · 끝", "")).toBe(" · 끝");
    expect(g(" · 끝")).toBe(" · 끝");
    // not at the start: the word in the text, with the part of it in `before` when the text starts inside it
    expect(g("가 · 끝", "구름 ")).toBe("가[ ·] 끝");
    expect(g("가 · 끝", "구름")).toBe("가[ ·] 끝"); // "구름가 ·" 5.5 em
    expect(g("에서 · 진료", "하이엔소아청소년과의원")).toBe("에서 · 진료"); // "…의원에서 ·" 15.5 em
    expect(g("에서 · 진료", "가나다라마바사아자차카타파하가나다")).toBe("에서 · 진료"); // past 16 characters before
    expect(g("(원장) · 끝", "하이엔소아청소년과의원")).toBe("|[(원장) ·] 끝"); // from the box at the start
    // an opener at the start: a box after a character, none after a space or another opener
    expect(g("(달빛어린이병원) · 위례북로", "하이엔소아청소년과의원")).toBe("|[(달]빛어린이병[원) ·] 위례북로");
    expect(g("(신주쿠)", "클리닉 ")).toBe("[(신주쿠)]");
    expect(g("(신주쿠)", "「")).toBe("[(신주쿠)]");
    expect(g("(신주쿠)")).toBe("[(신주쿠)]");
    expect(g("(", "가")).toBe("("); // no span, no box
    // a closer at the start stays plain whatever comes before
    expect(g("), 끝", "carry-in/")).toBe("), 끝");
  });

  test("a closer after a closing mark left plain, or at the start, takes no character before it (no span opens on a closer)", () => {
    expect(g("가」」」」」」」」」」」」」」」」」」」」끝")).toBe("[가」」」」」」」」]」」」」」」」」」」」」끝");
    expect(g("가’”’”’”’”’”’”’”’”’”’”’”끝")).toBe("[가’”’”’”’”’”’”’”’]”’”’”’”끝");
    expect(g("가)))))))))))))))))))))끝 가」」」」」」」」」」」」」」」」」」」」。끝")).toBe(
      "[가)))))))))))))))]))))))끝 [가」」」」」」」」]」」」」」」」」」」」」。끝",
    );
    expect(g("(가)) (010-1234-5678))끝 (가)。")).toBe("[(가))] [(010-1234-5678))]끝 [(가)。]"); // glued ones still join
    // at the start (the text after a link run): no span opens on it
    expect(g("), 인스타 @931 (가)")).toBe("), 인스타 @931 [(가)]");
    expect(g(").")).toBe(").");
    expect(g("」。は")).toBe("」。は");
  });

  test("no glued run over 16 characters or 9 em (an upper bound of the system font's widths), side by side spots together", () => {
    // "1,000" and ")," are one run: past the cap a number (an opener, a dash) starts a new run after a box, a break
    // between them; a closer stays plain (a span opening on ")" after a character: an overflowing line breaks there)
    expect(g("1,000),1,000),1,000),1,000),")).toBe("[1,000),1,000),]|[1,000),1,000),]");
    expect(g("하늘은행 110-000-123456(이하늘)으로 (010-1234-5678)(010-1234-5678)")).toBe(
      "하늘은행 [110-000-123456]|[(이]하[늘)으]로 [(010-1234-5678)]|[(010-1234-5678)]",
    );
    expect(g("((((((((((((((((((가")).toBe("[((((((((((((((((]([(가]"); // openers side by side: one run to the cap, then a new one
    expect(g("(06-6786-8880)와 (0120-151-929)이에요")).toBe("[(06-6786-8880)와] [(0120-151-929)이]에요"); // 8.9 em each
    expect(g("(010-1234-5678)와 (010-1234-5678)")).toBe("[(010-1234-5678)]와 [(010-1234-5678)]"); // 8.5 em; with "와" 9.5
    expect(g("(0505-1234-56789) (00000000000000)")).toBe("[(0]505-1234-56789) [(0]0000000000000)"); // 9.4 and 9.1 em: one digit
    expect(g("(1,234,567,890,123,456) (1,234,567,890,123원)")).toBe("[(1],234,567,890,123,456) [(1],234,567,890,123[원)]"); // too long: one digit, no tail
    expect(g("1,234,567,890,123,456) 1,234,567,890,123원")).toBe("1,234,567,890,123,456) 1,234,567,890,123원"); // ")" gets no digit
    // W, emoji count 1.25 (0.93, 1.18 measured); by `em` (0.6) the first run would take 15 characters, 219 px at text
    // size 130 %, past the owner's bubble (208 px at 320)
    expect(g("W)W)W)W)W)W)W)W)W)W)")).toBe("[W)W)W)W)W)]W)[W)W)W)W)]");
    expect(g("😀)😀)😀)😀)😀)😀)😀)")).toBe("[😀)😀)😀)😀)😀)]😀)[😀)]");
    expect(g("06-4708-3666/06-6695-7701")).toBe("06-4708-3666/06-6695-7701"); // one 25-character number
    expect(g("1.1.1.1.1.1.1.1.1")).toBe("1.1.1.1.1.1.1.1.1"); // 17 characters, though 7.8 em
  });

  test("a number ending its word and the unit or counter word after the space go in one run, as copy() ties them (DD 1305)", () => {
    // DD 1305: "3만 5천 원)를" broke as "5천 / 원)를" under pretty in a call script (220–256 px × 130 %)
    expect(g("케이크(2호, 3만 5천 원)를 토요일에")).toBe("케이크|[(2]호, [3만 5천 원)를] 토요일에");
    expect(g("회비 3만 원은 오늘까지")).toBe("회비 [3만 원은] 오늘까지");
    expect(g("10 km를 걸었어요")).toBe("[10 km를] 걸었어요");
    expect(g("1,200 명이 봤어요")).toBe("[1,200 명이] 봤어요");
    expect(g("모두 23 곳에서 찾았어요, 2 개에도")).toBe("모두 [23 곳에서] 찾았어요, [2 개에도]");
    expect(g("최대 3.3만 원이고")).toBe("최대 [3.3만 원이고]");
    // an opener before the number goes in too; a nbsp for the space
    expect(g("(3만 원)")).toBe("[(3만 원)]");
    expect(g("말했어요(3 명)")).toBe("[말했어요(3 명)]"); // a short group (below)
    expect(g("3만\u00a0원")).toBe("[3만\u00a0원]");
    // the unit word ends where tied() cuts its pieces: after a "·" (a box after it), before a "(" after anything but a
    // Latin letter or digit (the opener's own box and run)
    expect(g("1만 원·2만 원")).toBe("[1만 원·]|[2만 원]");
    expect(g("3만 원(부가세 포함)이에요")).toBe("[3만 원]|[(부]가세 포[함)이]에요");
    expect(g("VRAM 62 GB(엔진 0.58)")).toBe("VRAM [62 GB(엔진] [0.58)]");
    // apart as in tied(): no unit after the number ("20명" after a time), a word going on past a particle, a Latin word,
    // a line break, two spaces, no space
    expect(g("오후 3시 20 명")).toBe("[오후 3시] [20 명]");
    expect(g("버전 3 일정을 봐요")).toBe("버전 3 일정을 봐요");
    expect(g("3 일요일, 3 시간표")).toBe("3 일요일, 3 시간표");
    expect(g("10 minutes")).toBe("10 minutes");
    expect(g("3\n원, 3  원, 3만원은")).toBe("3\n원, 3  원, 3만원은");
    expect(g("93% 원")).toBe("93% 원");
    expect(g("3%만 원")).toBe("[3%만] 원"); // no number at its word's end (NUM_END), as in tied()
    // too long with its unit word: without the closers and marks it ends on (a closer joins it again when it fits: 9.02
    // em with ")." and 8.72 with ")"), else the number's own run, the unit apart; a word going on past its particle is no
    // unit's ("원짜리였어요", as in tied())
    expect(g("123,456 원이에요).")).toBe("[123,456 원이에요)].");
    expect(g("123,456 원짜리였어요")).toBe("[123,456] 원짜리였어요");
    expect(g("실업수당은 25만 건이었어요")).toBe("실업수당은 [25만 건이었어요]");
    // a present copula too, as in tied() (DD 0328 1); 백 alone as 천 alone (DD 0328 2)
    expect(g("모두 3만 원인데요.")).toBe("모두 [3만 원인데요.]");
    expect(g("모두 25만 건인데 늘었어요.")).toBe("모두 [25만 건인데] 늘었어요.");
    expect(g("모두 3만 명이죠.")).toBe("모두 [3만 명이죠.]");
    expect(g("재고는 3 개죠.")).toBe("재고는 [3 개죠.]");
    expect(g("재고는 3 개지만 충분해요.")).toBe("재고는 [3 개지만] 충분해요.");
    expect(g("모두 3만 원이지만 비싸요.")).toBe("모두 [3만 원이지만] 비싸요.");
    expect(g("모두 3만 원이니까 괜찮아요.")).toBe("모두 [3만 원이니까] 괜찮아요.");
    expect(g("모두 25만 건이라서 많아요.")).toBe("모두 [25만 건이라서] 많아요.");
    expect(g("모두 3만 원이라고 해요.")).toBe("모두 [3만 원이라고] 해요.");
    expect(g("모두 3만 원일까요?")).toBe("모두 [3만 원일까요?]");
    expect(g("모두 3만 원일 거예요.")).toBe("모두 [3만 원일] 거예요.");
    expect(g("재고는 3 개인데요.")).toBe("재고는 [3 개인데요.]");
    expect(g("모두 3만 원인가요?")).toBe("모두 [3만 원인가요?]");
    expect(g("모두 3만 원이래요.")).toBe("모두 [3만 원이래요.]");
    expect(g("재고는 3 개래요.")).toBe("재고는 [3 개래요.]");
    expect(g("모두 3만 원이거든요.")).toBe("모두 [3만 원이거든요.]");
    expect(g("모두 3 원짜리였어요.")).toBe("모두 3 원짜리였어요.");
    expect(g("모두 5백 원이에요.")).toBe("모두 [5백 원이에요.]");
    expect(g("모두 3만 5백 원이에요.")).toBe("모두 [3만 5백 원이에요.]");
    expect(g("1,234,567,890 달러예요")).toBe("[1,234,567,890] 달러예요");
    expect(g("12,345,678,901,234 원")).toBe("12,345,678,901,234 원");
  });

  test("a number's 만 / 억 / 조 and the rest of the same number after the space go in one run, as copy() ties them (DD 2226)", () => {
    expect(g("3만 5천")).toBe("[3만 5천]");
    expect(g("3만 5천 원이에요")).toBe("[3만 5천 원이에요]");
    expect(g("총 1억 2,000만 원")).toBe("총 [1억 2,000만 원]");
    expect(g("약 22만 100명이 봤어요")).toBe("약 [22만 100명이] 봤어요");
    expect(g("(22만 4,750건)")).toBe("[(22만 4,750건)]");
    expect(g("22만 4,750건, 25만 건")).toBe("[22만 4,750건,] [25만 건]");
    // the rest's word ends after a "·" (a box after it), as a unit word does
    expect(g("22만 4,750건·25만 건")).toBe("[22만 4,750건·]|[25만 건]");
    // too long with its word (9 em and more): without the closers and marks it ends on, else the number whole, its 만 /
    // 천 / 억 / 조 too, the word's rest plain after it
    expect(g("22만 4,750건이야).")).toBe("[22만 4,750건이야)].");
    expect(g("평균 22만 4,750건이에요")).toBe("평균 [22만 4,750]건이에요");
    expect(g("1억 2,000만원이었다고요")).toBe("[1억 2,000만]원이었다고요");
    // the rest's own unit word after it and the three past a run: the rest as before, its unit on it where that fits
    expect(g("케이크는 1,234만 5천 원이에요)를")).toBe("케이크는 [1,234]만 [5천 원이에요)를]");
    expect(g("모두 1,234만 5,678 원이에요,그런데요")).toBe("모두 [1,234]만 [5,678] 원이에요,그런데요");
    // a unit word only after a space, as unitEnd reads one: "(원)" is no unit word of the rest's, but a short group on
    // the rest's word, the run joining it
    expect(g("예산은 1억 2,000만(원) 정도예요")).toBe("예산은 [1억 2,000만(원)] 정도예요");
    // a date or time word after it, or a 만 / 억 / 조 of its own as big as the head's: apart, as before (DD 0023)
    expect(g("가입자는 3만 12월에 넘었어요")).toBe("가입자는 3만 12월에 넘었어요");
    expect(g("누적 100만 3일 만에 넘었어요")).toBe("누적 100만 3일 만에 넘었어요");
    expect(g("점수는 10만 20만 30만 순이에요")).toBe("점수는 10만 20만 30만 순이에요");
    expect(g("1억 2억 3억 중에 골라요")).toBe("1억 2억 3억 중에 골라요");
    expect(g("총 1조 2억 원")).toBe("총 [1조 2억 원]");
    expect(g("누적 100만 2300명이에요")).toBe("누적 100만 2300명이에요");
    // a rest's rest, its 만 / 억 / 조 smaller again: one run while it fits
    expect(g("총 1조 2억 3만 원")).toBe("총 [1조 2억 3만 원]");
    expect(g("1만 3천만 원 차이예요")).toBe("1만 [3천만 원] 차이예요");
    expect(g("1억 3천만 원이에요")).toBe("[1억 3천만 원이에요]");
    // a 천만 rest with its own unit word and no run over the three: the rest not glued on, as "1,234만 [5천 원이에요)를]"
    expect(g("모두 1억 3천만 원이에요)를")).toBe("모두 1억 [3천만 원이에요)를]");
    expect(g("모두 1억 3천만 원이에요,그런데요")).toBe("모두 1억 3천만 원이에요,그런데요");
    expect(g("모두 3천만 5천 원이에요")).toBe("모두 [3천만 5천 원이에요]");
    expect(g("모두 3백만 5천 원이에요")).toBe("모두 [3백만 5천 원이에요]");
    // only the place right after the rest's digits: a later "만만" in the run's window is no place of the rest's
    expect(g("케이크는 3만 5천 원 만만치 않아요")).toBe("케이크는 [3만 5천 원] 만만치 않아요");
    // a period or a ratio after it: apart; money in 달러 and shares ride (DD 0101)
    expect(g("누적 100만 2주 만에 넘었어요")).toBe("누적 100만 2주 만에 넘었어요");
    expect(g("누적 100만 5시간 만에 넘었어요")).toBe("누적 100만 5시간 만에 넘었어요");
    expect(g("가입자는 100만 3% 늘었어요")).toBe("가입자는 100만 3% 늘었어요");
    expect(g("1만 3백만 원 차이예요")).toBe("1만 [3백만 원] 차이예요");
    expect(g("모두 3만 5,000달러예요")).toBe("모두 [3만 5,000달러예요]");
    expect(g("모두 1만 500주예요")).toBe("모두 [1만 500주예요]");
    expect(g("가입자는 100만 3퍼센트 늘었어요")).toBe("가입자는 100만 3퍼센트 늘었어요");
    expect(g("가입자는 100만 3퍼 늘었어요.")).toBe("가입자는 100만 3퍼 늘었어요.");
    expect(g("타율은 100만 3할이에요.")).toBe("타율은 100만 3할이에요.");
    expect(g("금리는 1만 25bp 올랐어요.")).toBe("금리는 1만 25bp 올랐어요.");
    expect(g("지수는 1만 3포인트 올랐어요.")).toBe("지수는 [1만 3포인트] 올랐어요.");
    // not the rest of the number: a year, an hour, a decimal, five digits (their own runs as before)
    expect(g("누적 100만 2026년에")).toBe("누적 100만 2026년에");
    expect(g("3만 9시에 와요")).toBe("3만 9시에 와요");
    expect(g("3만 1.5배예요")).toBe("3만 [1.5]배예요");
    expect(g("3억 12,345원")).toBe("3억 [12,345]원");
    expect(g("점수는 20 30이었어요")).toBe("점수는 20 30이었어요");
    // read no deeper than a glued run: a megabyte of "1만 " costs no more than any long text, character for character
    const long = "1만 ".repeat(50000);
    expect(textOf(glued(long))).toBe(long);
  });

  test("adds no character: the nodes' text is the input, character for character", () => {
    const reply = [
      "하늘 님, 이번 주 일정을 정리했어요.",
      "1. 도쿄 실크 클리닉(신주쿠) · 8,000엔(내원)/온라인 9,980엔 · 03-5579-5993",
      "2. 이하늘 님 생일(11월 18일) 저녁 7:30–9:00, 「하늘」 식당 “창가 자리”",
      "3. Haneul Lee (haneul@example.com) — 계좌 110-123-456789, 주문번호 2026111812345678",
      "4. (1) (2) (3) 10,000 20,000 30,000원 · 93%가 · 25℃에 · 1/2 · (https://example.com/a?b=1&c=2)",
      "  들여쓰기와\t탭, 끝 공백  ",
    ].join("\n");
    for (const s of [reply, "😀) (가😀) 「今日は」。 콘서트)을 “🍜 맛집”", "\u00a0(\u00a0)\u2060(1)\u200b", "< & > \" '(가)'"]) {
      expect(textOf(glued(s))).toBe(s);
      expect(g(s).replace(/[[\]|]/g, "")).toBe(renderToStaticMarkup(createElement(Fragment, null, s)).replace(/[[\]|]/g, ""));
    }
  });

  test("a time of day is glued as copy() ties it: a part of the day and the time's word, a bare hour's minutes or 반, a range whole or broken after its dash (DD 0517-b)", () => {
    // the hour's word with its particle and mark; the minutes or 반 after a bare hour
    expect(g("토요일 리허설은 오후 2시예요.")).toBe("토요일 리허설은 [오후 2시예요.]");
    expect(g("내일 오후 3시 30분까지 보내 주세요")).toBe("내일 [오후 3시 30분까지] 보내 주세요");
    expect(g("새벽 4시에 다시 채워져요.")).toBe("[새벽 4시에] 다시 채워져요.");
    expect(g("매일 아침 7시 반에 알려요")).toBe("매일 [아침 7시 반에] 알려요");
    expect(g("오늘 밤 10시 반이에요")).toBe("오늘 [밤 10시 반이에요]");
    expect(g("낮 12:30에")).toBe("[낮 12:30에]");
    expect(g("오후 7:12–7:30 사이")).toBe("[오후 7:12–7:30] 사이");
    // an opening mark goes with it, a " ·" after it rides on it, and a break box goes before a bracket after a word
    expect(g("‘오후 3:00 · 팀 회의’처럼")).toBe("[‘오후 3:00 ·] 팀 회[의’처]럼");
    expect(g("(오후 3:00까지)")).toBe("[(오후 3:00까지)]");
    expect(g("말했어요(오후 2시)")).toBe("[말했어요(오후 2시)]"); // a short group
    expect(g("11월 14일 (금) 오전 9:00")).toBe("11월 14일 [(금)] [오전 9:00]");
    // apart: hours of a span, a word holding the part of the day, a word after 반, a particle before the minutes, no
    // part of the day, a number that is no hour, a part of the day going on from the run before ("**내일**오후")
    expect(g("아침 7시간 걸려요")).toBe("아침 7시간 걸려요");
    expect(g("어젯밤 10시에")).toBe("어젯밤 10시에");
    expect(g("오후 2시 반찬")).toBe("[오후 2시] 반찬");
    expect(g("오후 3시 반대편")).toBe("[오후 3시] 반대편");
    expect(g("오후 3시에 30분 걸려요")).toBe("[오후 3시에] 30분 걸려요");
    expect(g("2시 반에 만나요")).toBe("2시 반에 만나요");
    expect(g("오후 3.5배")).toBe("오후 [3.5]배");
    expect(g("오후 123시")).toBe("오후 123시");
    expect(g("11월 27일 08:00 판정")).toBe("11월 27일 [08:00] 판정");
    expect(g("오후 2시에 봐요", "내일")).toBe("오후 2시에 봐요");
    expect(g("오후 2시에 봐요", "내일 ")).toBe("[오후 2시에] 봐요");
    // a nbsp for a space, as in tied copy
    expect(g("오후\u00a03시\u00a030분에")).toBe("[오후\u00a03시\u00a030분에]");
    // a line break between the hour and the minutes: apart
    expect(g("오후 3시\n30분까지")).toBe("[오후 3시]\n30분까지");
    // too long with the minutes: without the closers and marks it ends on (no line opens with them), else the part of
    // the day and the hour
    expect(g("(입장은 오후 6시 50분부터).")).toBe("[(입]장은 [오후 6시 50분부터)].");
    expect(g("오후 6시 50분부터!”")).toBe("[오후 6시 50분부터]!”");
    expect(g("(입장 마감은 오후 6시 5분까지요)")).toBe("[(입]장 마감은 [오후 6시 5분까지요])");
    expect(g("오후 3시 30분까지는요오오오오")).toBe("[오후 3시] 30분까지는요오오오오");
    // a range: whole when it fits, else its head to the dash and the second half after a break box; a second half too
    // long alone stays plain, and its part of the day never goes on the head ("11:50–오후 / 1:10")
    expect(g("오전 9시–오후 6시 운영")).toBe("[오전 9시–오후 6시] 운영");
    expect(g("오전 9시–오후 1시 30분")).toBe("[오전 9시–]|[오후 1시 30분]");
    expect(g("오후 3시–4시 30분")).toBe("[오후 3시–4시] 30분");
    expect(g("오전 11:50–오후 1:10에 만나요")).toBe("[오전 11:50–]|[오후 1:10에] 만나요");
    expect(g("(오전 11:50–오후 1:10에)")).toBe("[(오전 11:50–]|[오후 1:10에)]");
    expect(g("오전 11:50–오후 1:10까지는요오오오")).toBe("[오전 11:50–]|오후 [1:10]까지는요오오오");
    expect(g("오전 11:50–오후 중에")).toBe("[오전 11:50–오후] 중에");
    // a " ·" after it rides on it: with the whole, else a range's second half takes it after the head ("밤 10시 / · 라스트"
    // was a line opening on "·"), and a bare time glued with it when that fits
    expect(g("영업 오전 10시–밤 10시 · 라스트 오더")).toBe("영업 [오전 10시–]|[밤 10시 ·] 라스트 오더");
    expect(g("오전 9시–낮 1시 · 점심")).toBe("[오전 9시–낮 1시 ·] 점심");
    expect(g("오후 2시–오후 3시 30분 · 회의")).toBe("[오후 2시–]|[오후 3시 30분 ·] 회의");
    expect(g("회의는 오후 3시 · 2층")).toBe("회의는 [오후 3시 ·] 2층");
    // after a clock with no part of the day: one run with the clock when it fits, else the clock to the dash (a range's
    // head, DD 1603 R1) and the second half after a break box
    expect(g("점심 11:50–오후 1:10에 만나요")).toBe("점심 [11:50–오후 1:10에] 만나요");
    expect(g("11:50–오후 1:10까지는요")).toBe("[11:50–]|[오후 1:10까지는요]");
    expect(g("11–오후 3시")).toBe("11–[오후 3시]");
    expect(g("내일–오후 3시")).toBe("내일–[오후 3시]");
  });

  test("a range by \"~\" is glued as one by \"–\" is (DD 1221; \"~\" 0.64 em by glueEm)", () => {
    expect(g("평일 오전 9시~오후 6시에 열어요")).toBe("평일 [오전 9시~]|[오후 6시에] 열어요"); // 9.48 em whole
    expect(g("오전 9시~10시까지")).toBe("[오전 9시~10시까지]"); // 8.8 em (with "~" at 1.25: 9.41, plain)
    expect(g("영업 오전 11:30~오후 9:30까지 해요")).toBe("영업 [오전 11:30~]|[오후 9:30까지] 해요");
    // every "–" range of the time-of-day test, "~" for "–": the same runs
    for (const s of ["오전 9시–오후 6시 운영", "오전 9시–오후 1시 30분", "오후 3시–4시 30분", "오전 11:50–오후 1:10에 만나요", "(오전 11:50–오후 1:10에)", "오전 11:50–오후 1:10까지는요오오오", "오전 11:50–오후 중에", "영업 오전 10시–밤 10시 · 라스트 오더", "오전 9시–낮 1시 · 점심", "오후 2시–오후 3시 30분 · 회의", "점심 11:50–오후 1:10에 만나요", "11:50–오후 1:10까지는요", "11–오후 3시", "내일–오후 3시", "오후 7:12–7:30 사이"])
      expect(g(s.replaceAll("–", "~"))).toBe(g(s).replaceAll("–", "~"));
  });

  test("a \"~\" inside a word after a letter: the word glued whole, else without its closers and marks, else the letter, the \"~\" and the number after it (DD 1818)", () => {
    expect(g("축제는 24일~28일에 열려요.")).toBe("축제는 [24일~28일에] 열려요.");
    expect(g("꽃은 3월~5월까지예요.")).toBe("꽃은 [3월~5월까지예요.]");
    expect(g("평일 월~금 9시~6시")).toBe("평일 [월~금] [9시~]|6시");
    expect(g("오전~오후 내내 비가 와요")).toBe("[오전~오후] 내내 비가 와요");
    expect(g("식후 30분~1시간 안에")).toBe("식후 [30분~1시간] 안에");
    // with the run that ends inside the word: an opener's number, a number with a separator
    expect(g("(24일~28일)에")).toBe("[(24일~28일)에]");
    expect(g("정말 3월~5월까지예요?!?!?!?!")).toBe("정말 [3월~5월까지예요]?!?!?!?!");
    expect(g("가격은 11,200원~13,000원).")).toBe("가격은 [11,200원~13,000]원).");
    expect(g("2026년11월24일~2026년11월28일까지는")).toBe("2026년11월24[일~2026]년11월28일까지는");
    // a unit's sign inside the word stays in the run (DD 1954: "3%대" is no "3%" and "대")
    expect(g("물가는 3%대~4%대였다가 내렸어요")).toBe("물가는 [3%대~4%대]였다가 내렸어요");
    // a part of the day after it: the time glued as the range's second half; after a digit a number's
    expect(g("월~오후 3시")).toBe("월~[오후 3시]");
    expect(g("기온은 영하 3~영상 2도예요.")).toBe("기온은 영하 3~영상 2도예요.");
    // at a word's end (DD 1954 1): the word up to its last "~" when it fits, else the letter and its "~"s; never after
    // a space
    expect(g("좋아요~ 고마워요")).toBe("[좋아요~] 고마워요");
    expect(g("좋아요~~ 내일은")).toBe("[좋아요~~] 내일은");
    expect(g("네~! 알겠어요")).toBe("[네~]! 알겠어요");
    expect(g("회의는 9시~ 10시예요")).toBe("회의는 [9시~] 10시예요");
    expect(g("아주아주아주아주아주아주좋아요~ 그래요")).toBe("아주아주아주아주아주아주좋아[요~] 그래요");
    expect(g("약 ~30분 걸려요")).toBe(g("약 ~30분 걸려요".replace("~", "–")).replace("–", "~"));
  });

  test("a range's head is always one run, its part of the day, first time and dash, a break box after it (DD 1603 R1, R2); a number takes \"~\" as \"–\" (R3)", () => {
    for (const d of ["~", "–"]) {
      // R1: no part of the day, never whole: the head (a bare hour, with 반 or its minutes; a clock with a time of day after)
      expect(g(`회의는 9시${d}10시까지예요.`)).toBe(`회의는 [9시${d}]|10시까지예요.`);
      expect(g(`회의는 9시 반${d}10시까지예요.`)).toBe(`회의는 [9시 반${d}]|10시까지예요.`);
      expect(g(`회의는 9시 30분${d}10시까지예요.`)).toBe(`회의는 [9시 30분${d}]|10시까지예요.`);
      expect(g(`(9시${d}10시)`)).toBe(`[(9시${d}10시)]`); // in a short group whole, as copy() ties it
      // R2: a part of the day and the whole fitting one run (9 em): whole; else the head and the second half
      expect(g(`오전 9시${d}10시까지`)).toBe(`[오전 9시${d}10시까지]`);
      expect(g(`점심은 낮 12:30${d}1:30이에요.`)).toBe(`점심은 [낮 12:30${d}]|[1:30]이에요.`); // 10.18 em by "~"
      expect(g(`회의는 오전 9시${d}10시까지예요.`)).toBe(`회의는 [오전 9시${d}]|10시까지예요.`);
      expect(g(`회의는 아침 9시 반${d}10시까지예요.`)).toBe(`회의는 [아침 9시 반${d}]|10시까지예요.`);
      expect(g(`(오전 9시${d}10시까지예요)`)).toBe(`[(오전 9시${d}]|10시까지예[요)]`);
      // R3: a clock's range is one number, and so is any digits' range, with its unit too; "9시간" is no hour (its "~" a
      // word's, DD 1818)
      expect(g(`점심은 12:30${d}1:30이에요.`)).toBe(`점심은 [12:30${d}1:30]이에요.`);
      expect(g(`가격은 10${d}20만 원이에요.`)).toBe(`가격은 [10${d}20만 원이에요.]`);
      expect(g(`3${d}5일 걸려요`)).toBe(`[3${d}5]일 걸려요`);
      expect(g(`매일 9시간${d}10시간 자요`)).toBe(d === "~" ? "매일 [9시간~10시간] 자요" : "매일 9시간[–10]시간 자요"); // (a dash before a digit in a word: its own spot)
      // a second half with a part of the day after a bare hour: one run when the two fit, as after a clock
      expect(g(`9시${d}오후 6시에 열어요`)).toBe(`[9시${d}오후 6시에] 열어요`);
      // the head only before a time ("11:50~내일" holds no range)
      expect(g(`11:50${d}내일`)).toBe(`[11:50]${d}내일`);
    }
  });

  test("a glued number with its unit inside an opener's run keeps the opener: a run over the whole bracket when it fits, else from the opener (DD 1603 D4)", () => {
    // 9 em at most: "(123,456,789 원)을" goes as the opener's number and the unit's word with the closer, the opener never alone
    expect(g("(123,456,789 원)을")).toBe("[(123,456,789] [원)을]");
  });

  test("a short group is one run, as copy() ties it, where it fits a glued run (DD 0612-b: \"15분쯤(평일 / 오전)\" in a reply card)", () => {
    // DD's four from the reply cards; after a space from its "("; three words; a "·" after it taken
    expect(g("대기 15분쯤(평일 오전) 예상")).toBe("대기 [15분쯤(평일 오전)] 예상");
    expect(g("하네다 도착(오전 편), 호텔")).toBe("하네다 [도착(오전 편),] 호텔");
    expect(g("진료(내원), 저녁(4명), 끝")).toBe("[진료(내원),] [저녁(4명),] 끝");
    expect(g("모두 (부가세 포함) 끝")).toBe("모두 [(부가세 포함)] 끝");
    expect(g("환율(원 대 달러)이 올라요")).toBe("[환율(원 대 달러)이] 올라요");
    expect(g("15분쯤(평일 오전)·끝")).toBe("[15분쯤(평일 오전)·]|끝");
    // a " ·" after it rides on it when the two fit; the run ending inside its word joins it, whatever follows that run
    expect(g("도착(오전 편) · 호텔")).toBe("[도착(오전 편) ·] 호텔");
    expect(g("모두 3만 원(약)이에요.")).toBe("모두 [3만 원(약)이에요.]");
    expect(g("가(나)(다 라) 끝")).toBe("[가(나)(다 라)] 끝");
    expect(g("기준 ((지연 시세)) 끝")).toBe("기준 [((지연 시세))] 끝");
    // its fit and that of the run holding it by emWidth, as copy()'s clamp (DD 0857 4: glueEm's Latin letter is 1.25 em):
    // Latin groups glue, with a " ·" riding on them
    expect(g("기준 Yahoo(지연 시세) · B+")).toBe("기준 [Yahoo(지연 시세) ·] B+");
    expect(g("카드(artifact)와 멈췄다(SIGSTOP). 끝")).toBe("[카드(artifact)와] [멈췄다(SIGSTOP).] 끝");
    // a "/" ends its tail (taken), a break box after it when a character follows (WebKit drops the break at the span's
    // end: DD 0857 3); one inside it is its own
    expect(g("처방 8,000엔(내원)/온라인 끝")).toBe("처방 [8,000엔(내원)/]|온라인 끝");
    // the group after it starts there (DD 1556 2), its own run
    expect(g("MSFT(마이크로)/AAPL(애플)이에요.")).toBe("[MSFT(마이크로)/]|[AAPL(애플)이에요.]");
    expect(g("비율은 50%(현금)/50%(주식)예요.")).toBe("비율은 [50%(현금)/]|[50%(주식)예요.]");
    expect(g("시간은 9시(오전)/3시(오후)예요.")).toBe("시간은 [9시(오전)/]|[3시(오후)예요.]");
    // a "/" whose ")" is past a space or a "(" ends no tail: the word's
    expect(g("값 (나) 다/라(마)예요.")).toBe("값 [(나)] [다/라(마)예요.]");
    expect(g("가(나)(다/라(마) 끝")).toBe("[가(나)]|[(다/라(마)] 끝");
    // a group run is 16 characters at most, as any glued run, however narrow ("il(il,il,il)il. ·" 17, 6.07 em; lead P9):
    // then to its ")" and the letter after it (13; DD 1935-b F4)
    expect(g("값 il(il,il,il)il. · 끝")).toBe("값 [il(il,il,il)i]l. · 끝");
    expect(g("가격(원)/ 끝, 환율(원/달러)이 올라요")).toBe("[가격(원)/] 끝, [환율(원/달러)이] 올라요");
    // only a group's: an opener's run ending on "/" takes no box
    expect(g("값 (/usr/local/bin 끝")).toBe("값 [(/]usr/local/bin 끝");
    // past a glued run (9 em, as copy()'s clamp measures it: wide Latin letters) or 12 characters to its ")", across a
    // line break, or its word going on in `before`: glued as any other text
    expect(g("기준은 Yahoo(지연 시세)에서 받아요")).toBe("기준은 Yahoo|[(지]연 시[세)에]서 받아요");
    expect(g("WWDC(애플 행사)에서 MSFT(마이크로소프트)는 끝")).toBe("WWDC|[(애]플 행[사)에]서 MSFT|[(마]이크로소프[트)는] 끝");
    expect(g("x (가나다라마바사아자차카) 끝")).toBe("x [(가]나다라마바사아자차[카)] 끝");
    expect(g("가나(다\n라) 끝")).toBe("가나|[(다]\n[라)] 끝");
    expect(g("(달빛) 끝", "의원")).toBe("|[(달빛)] 끝");
    expect(g("(가 나)", "의원 ")).toBe("[(가 나)]");
    // a run inside its word is joined only when the whole, or the group to its ")" and the character after it (DD 1935-b
    // F4), fits from that run's start; a run before it with a break after it ("·") stays apart, the group from its own start
    expect(g("모두 1,234만 원(약)이에요.")).toBe("모두 [1,234만 원(약)이]에요.");
    expect(g("모두 1,234,567만 원(약)이에요.")).toBe("모두 [1,234,567만 원]|[(약)이]에요.");
    expect(g("123,456,789·나(다 라) 끝")).toBe("[123,456,789·]|[나(다 라)] 끝");
  });
  test("a short group too wide with its tail is glued to its \")\" and the character after it when that fits, the rest of the tail plain: never apart at its \"(\" (DD 1935-b F4)", () => {
    // "SP500|[(S]P[Y)이]에요.", "KOSPI200|[(K2)이]에요." before: the whole past 9 em by emWidth (9.17, 10.20); not the digits
    expect(g("값은 SP500(SPY)이에요.")).toBe("값은 [SP500(SPY)이]에요.");
    expect(g("값은 S&P500(SPY)이에요.")).toBe("값은 [S&amp;P500(SPY)이]에요.");
    expect(g("값은 KOSPI200(K2)이에요.")).toBe("값은 [KOSPI200(K2)이]에요.");
    expect(g("값은 ABCDE(SPY)이에요. 끝, 가SP500(SPY)이에요.")).toBe("값은 [ABCDE(SPY)이]에요. 끝, [가SP500(SPY)이]에요.");
    // the whole when it fits, as before
    for (const s of ["S500(PY)이에요.", "AB1(CD)이에요.", "500(SPY)이에요.", "SP50(SPY)이에요.", "SP500(SPY),", "SP500(SPY)/"]) expect(g(`값은 ${s}`)).toBe(`값은 [${s}]`);
    // to its ")" and the next character past 9 em too, a tail of one character (the whole), no tail, or the group no short
    // group (its tail past 16): as before
    expect(g("출처는 Yahoo(지연 시세)에서 와요.")).toBe("출처는 Yahoo|[(지]연 시[세)에]서 와요."); // 9.04
    expect(g("사요 TQQQ(나스닥 3배)를 조금.")).toBe("사요 TQQQ|[(나]스닥 3[배)를] 조금.");
    expect(g("값 고토의원(後藤医院) · 끝")).toBe("값 고토의원|[(後]藤医[院) ·] 끝");
    expect(g("값은 SP500(SPY)이었습니다요.")).toBe("값은 SP500|[(S]P[Y)이]었습니다요.");
    // one that fits only without the " ·" after its tail of one character: as before, the " ·" riding on the closer's run
    // ("Yahoo(지연시세)에" 8.76 em, with " ·" 9.34)
    expect(g("출처 Yahoo(지연시세)에 · 끝")).toBe("출처 Yahoo|[(지]연시[세)에 ·] 끝");
    // its own ")", a bracket inside it its own
    expect(g("값은 SP500(S(P)Y)이에요.")).toBe("값은 [SP500(S(P)Y)이]에요.");
    expect(g("값은 KOSPI(K(2))이에요.")).toBe("값은 [KOSPI(K(2))이]에요.");
    // the character after it whole (a surrogate pair), a run reaching into its word joined from that run's start
    expect(g("값은 SP500(SPY)𝒜이에요.")).toBe("값은 [SP500(SPY)𝒜]이에요.");
    expect(g("모두 1,234만 원(약 22달러)이에요.")).toBe("모두 [1,234만 원]|[(약] 22달[러)이]에요.");
    // the nodes hold the text as given
    for (const s of ["값은 SP500(SPY)이에요.", "값은 SP500(SPY)𝒜이에요."]) expect(textOf(glued(s))).toBe(s);
  });
  test("a comparison or equals sign standing alone is glued to the number after it, as copy() ties them (DD 0612 4)", () => {
    expect(g("3.82% − 4.00% = −0.18%p ≤ 0")).toBe("[3.82]% − [4.00]% [= −0.18%p] [≤ 0]");
    expect(g("PER ≤ 15배면 사요, 값 = −0.18%p, 끝")).toBe("PER [≤ 15배면] 사요, 값 [= −0.18%p,] 끝");
    expect(g("이익 ≥ 3만 원이면, x ≥ 3만 5천 원, ≥ 3\u00a0개")).toBe("이익 [≥ 3만 원이면,] x [≥ 3만 5천 원,] [≥ 3\u00a0개]");
    // a unit run that does not fit with the sign: the run as before, the sign plain; none past a glued run
    expect(g("≥ 12,345 원이었어요")).toBe("≥ [12,345 원이었어요]");
    expect(g("≥ 1,234 원이에요). 끝")).toBe("≥ [1,234 원이에요).] 끝"); // not "[≥ 1,234 원이에요]).": no line opens on ")"
    // a word too long with it: the number (with % and its letter)
    expect(g("≥ 3가나다라마바사아자차카타파하 끝, ≥ 3.5%가나다라마바사아자차카타파 끝")).toBe(
      "[≥ 3]가나다라마바사아자차카타파하 끝, [≥ 3.5%가]나다라마바사아자차카타파 끝",
    );
    expect(g("≥ 1,234,567,890,123원이요")).toBe("≥ 1,234,567,890,123원이요");
    // no number after it, a sign on a word, or "→": plain
    expect(g("a ≤ b, x≤ 3, 3 → 5배")).toBe("a ≤ b, x≤ 3, 3 → 5배");
  });
  test("returns the string itself when there is nothing to glue", () => {
    const s = "그냥 한국어 문장이에요.";
    expect(glued(s)).toBe(s);
    expect(glued("")).toBe("");
  });

  test("linear on hostile input, and at most 2000 spans a call", () => {
    const t = performance.now();
    const hostile = ["(".repeat(1 << 18), "1,".repeat(1 << 17), "1".repeat(1 << 18), "(1".repeat(1 << 17), "),".repeat(1 << 17), "1)".repeat(1 << 17), `${"1".repeat(1 << 18)})`, "12345678901234567)".repeat(1 << 14), "오후 1시 ".repeat(1 << 15), "오전 1:10–오후 ".repeat(1 << 14), "오후 1".repeat(1 << 16), "(오후 1시 반–오후 ".repeat(1 << 14), "오후 1:10–".repeat(1 << 15), "1 원".repeat(1 << 16), "1 ".repeat(1 << 17), `1 ${"원".repeat(1 << 18)}`, "1만 ".repeat(1 << 16), "오전 1시~오후 ".repeat(1 << 14)];
    for (const s of hostile) {
      const out = glued(s);
      expect(Array.isArray(out) ? (out as unknown[]).filter((x) => typeof x !== "string").length : 0).toBeLessThanOrEqual(2000);
      expect(textOf(out)).toBe(s);
    }
    expect(performance.now() - t).toBeLessThan(3000); // about 150 ms; a quadratic scan takes minutes
  });
});
