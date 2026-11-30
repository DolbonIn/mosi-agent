// `11지표와 단계 조건` (DD 0059 §1-3, §1-4): whether GET /api/invest/stages carried its rows, and the line the screen
// draws in their place. When ① draws a board (and so opens the screen) is ui/Invest's rule (qa/invest-stage-rule.test.ts);
// the rows themselves are ui/InvestIndicators' (qa/invest-indicators.test.ts).
//   bun test ./qa/invest-stages.test.ts
import { describe, expect, test } from "bun:test";
import type { InvestStageGauge, InvestStages, InvestStagesDetail } from "@pickle/protocol";
import { CORE11_TITLE, hasStageRows, METHOD_TITLE, STAGES_TITLE, stagesLine } from "../src/screens/more/invest/rules";
import { STAGE_UNKNOWN } from "../src/ui/Invest";

const CORE11: InvestStagesDetail["core11"] = [{ no: 1, name: "미국 10년물 금리", signal: "normal", value: "4.42%", basis: "11월 26일 · FRED · A", reason: "4.42% ≤ 5%" }];
const GROUPS: InvestStagesDetail["groups"] = [{ key: "worse", title: "악화 신호 A1–A8", rows: [], next: "" }];

describe("hasStageRows", () => {
  test("a judgment: the 11 rows and the groups", () => {
    expect(hasStageRows({ core11: CORE11, groups: GROUPS })).toBe(true);
    expect(hasStageRows({ core11: CORE11, groups: [] })).toBe(true);
  });
  test("no judgment (off, none, a judgment gone): core11 empty", () => {
    expect(hasStageRows({ core11: [], groups: [] })).toBe(false);
    expect(hasStageRows({ core11: [], groups: GROUPS })).toBe(false);
  });
  test("an older server's detail (no core11 or no groups) has no rows", () => {
    expect(hasStageRows({ core11: undefined as never, groups: GROUPS })).toBe(false);
    expect(hasStageRows({ core11: CORE11, groups: undefined as never })).toBe(false);
    expect(hasStageRows({ core11: null as never, groups: null as never })).toBe(false);
  });
});

const gauge = (key: InvestStageGauge["key"], label: string, of: number): InvestStageGauge => ({
  key,
  label,
  met: 0,
  of,
  unknown: 0,
  cells: Array.from({ length: of }, (_, i) => ({ id: `${key}${i}`, state: "unmet" as const })),
  aria: `${label} ${of}개 중 0개 충족`,
});
const JUDGED: InvestStages = {
  kind: "judged",
  escape: { stage: 2, name: "경계", text: "탈출 2단계" },
  recovery: { stage: 0, name: "회복 전", text: "회복 0단계" },
  gauges: [gauge("worse", "악화 신호", 8), gauge("severe", "심각 신호", 5), gauge("recover", "회복 신호", 6)],
  next: ["탈출 3단계까지: 악화 신호 1개 더"],
  judgedAt: Date.UTC(2026, 10, 26, 23, 0),
  judgedText: "11월 27일 08:00 판정 · 어제와 같아요",
};
const OFF = "지금은 지표를 받지 않아서 단계를 판정하지 않아요.";
const NONE = "첫 판정은 오늘 오전 8시에 나와요.";

describe("stagesLine: the line in the rows' place, or null to draw them", () => {
  test("a drawn board with its rows: the rows", () => {
    expect(stagesLine({ stages: JUDGED, core11: CORE11, groups: GROUPS })).toBeNull();
  });
  test("a drawn board whose rows did not come (a judgment gone between two reads): STAGE_UNKNOWN", () => {
    expect(stagesLine({ stages: JUDGED, core11: [], groups: [] })).toBe(STAGE_UNKNOWN);
    expect(stagesLine({ stages: JUDGED, core11: undefined as never, groups: GROUPS })).toBe(STAGE_UNKNOWN);
  });
  test("off and none: the server's sentence, also when rows came", () => {
    expect(stagesLine({ stages: { kind: "off", off: OFF } as InvestStages, core11: [], groups: [] })).toBe(OFF);
    expect(stagesLine({ stages: { kind: "none", none: NONE } as InvestStages, core11: CORE11, groups: GROUPS })).toBe(NONE);
    expect(stagesLine({ stages: { kind: "none", none: "" } as InvestStages, core11: [], groups: [] })).toBe(STAGE_UNKNOWN);
  });
  test("a board ① does not draw never gets rows under it: a kind this app does not know, a judgment short of a part", () => {
    expect(stagesLine({ stages: { ...JUDGED, kind: "later" } as unknown as InvestStages, core11: CORE11, groups: GROUPS })).toBe(STAGE_UNKNOWN);
    expect(stagesLine({ stages: { ...JUDGED, gauges: undefined } as unknown as InvestStages, core11: CORE11, groups: GROUPS })).toBe(STAGE_UNKNOWN);
    expect(stagesLine({ stages: { ...JUDGED, recovery: { stage: 0, name: "회복 전", text: "" } } as InvestStages, core11: CORE11, groups: GROUPS })).toBe(STAGE_UNKNOWN);
    expect(stagesLine({ stages: null as never, core11: CORE11, groups: GROUPS })).toBe(STAGE_UNKNOWN);
  });
});

// the words DD 0059 §1-3 gave the row on ① and the screen it opens (the row and the large title share STAGES_TITLE)
describe("the screen's words", () => {
  test("11지표와 단계 조건 on the row and the large title; 핵심 11지표 and 계산 방법 over their sections", () => {
    expect([STAGES_TITLE, CORE11_TITLE, METHOD_TITLE]).toEqual(["11지표와 단계 조건", "핵심 11지표", "계산 방법"]);
  });
});
