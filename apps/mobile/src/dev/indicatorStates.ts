import type { IvCondRowData, IvCoreRowData } from "../ui/InvestIndicators";

/**
 * The gallery's indicator and condition rows (ui/InvestIndicators; DD 0059 §1-4, DD 0058): every shape a row takes,
 * synthetic values in the server's forms. The condition sentences are the server's (stages.ts CONDITION_TEXT; the unit
 * test holds them together).
 */

const FRED = "11월 26일 · FRED · A";

/** every signal; a long name; no value and no reason; a value kept with 확인 불가; four companies */
export const CORE_SAMPLES: IvCoreRowData[] = [
  { no: 1, name: "미국 10년물 금리", signal: "normal", value: "4.42%", basis: FRED, reason: "4.42% ≤ 5%" },
  { no: 2, name: "2년물 − 기준금리 상단", signal: "normal", value: "−0.18%p", basis: FRED, reason: "3.82% − 4.00% = −0.18%p ≤ 0" },
  { no: 3, name: "하이일드 스프레드", signal: "caution", value: "3.60%p", basis: FRED, reason: "3.60% − 6개월 최저 3.20% = +0.40%p (+0.3~0.5%p)" },
  { no: 7, name: "S&P500 시장 폭", signal: "unknown", value: null, basis: "받을 곳이 아직 없어요", reason: "" },
  { no: 9, name: "외국인 코스피 순매매", signal: "unknown", value: "20일 −1.2조원", basis: "토스증권을 연결하면 받아요", reason: "" },
  { no: 10, name: "미국 근원 CPI", signal: "risk", value: "0.3%", basis: "11월 13일 · FRED · A", reason: "MoM 0.3% ≥ 0.3%" },
  { no: 11, name: "빅테크 AI CAPEX", signal: "risk", value: "MSFT +12.3% · GOOGL +8.1% · META +30.2% · AMZN +15.0%", basis: "11월 1일 · 원장 · B", reason: "MSFT +12.3% · GOOGL +8.1% · 위험 기준: MSFT·GOOGL" },
];

const VIX = "26.10 · 11월 26일 · CBOE · A";

/** a screen group (met, unmet, 확인 불가) and a report's 악화·위험 section (A and D met rows together, each its colour) */
export const COND_SAMPLES: { title: string; rows: IvCondRowData[] }[] = [
  {
    title: "악화 신호 A1–A8",
    rows: [
      { id: "A2", text: "VIX 종가 25 이상 2거래일 연속", state: "met", stateText: "충족", detail: VIX },
      { id: "A3", text: "S&P500 종가가 200일선 아래 3거래일 연속", state: "unmet", stateText: "미충족", detail: "6,120.00 · 200일선 5,850.00 · 11월 26일 · Yahoo(지연 시세) · B+" },
      { id: "A5", text: "미 10년물 금리 5% 초과 10거래일 연속", state: "unknown", stateText: "확인 불가", detail: "오늘 받지 못했어요" },
    ],
  },
  {
    title: "악화·위험 신호 (보고서)",
    rows: [
      { id: "A2", text: "VIX 종가 25 이상 2거래일 연속", state: "met", stateText: "충족", detail: VIX },
      { id: "D1", text: "하이일드 스프레드 4.0%p 이상, 또는 6개월 최저보다 1.5%p 이상 넓어짐", state: "met", stateText: "충족", detail: "4.10%p · 6개월 최저보다 +0.90%p · 11월 26일 · FRED · A" },
    ],
  },
  {
    title: "회복 신호 R1–R6",
    rows: [
      { id: "R1", text: "VIX 종가 25 미만 5거래일 연속", state: "met", stateText: "충족", detail: "21.30 · 11월 26일 · CBOE · A" },
      { id: "R2", text: "하이일드 스프레드가 20거래일 최고보다 0.5%p 이상 좁아짐, 또는 6개월 최저보다 넓어진 폭이 0.5%p 미만", state: "unmet", stateText: "미충족", detail: "3.60%p · 20거래일 최고보다 0.20%p 좁음 · 6개월 최저보다 +0.40%p · 11월 26일 · FRED · A" },
    ],
  },
];
