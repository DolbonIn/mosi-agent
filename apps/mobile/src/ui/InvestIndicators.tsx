import type { Signal } from "@pickle/quant";
import type { InvestReportCondition, InvestStagesDetail } from "@pickle/protocol";
import { InvestNum, SignalLabel, SignalMark } from "./Invest";
import { copy } from "./Text";
import "./InvestIndicators.css";

/**
 * 투자's indicator and condition rows (DD 0059 §1-4, DD 0058, DD 0426 §1), shared by `11지표와 단계 조건` and the
 * report screen (DD 0059 §2-5 3·4: "§1-4의 행과 같아요"). Built from ui/Invest's parts: the signal's mark and word
 * (SignalLabel), a formatted figure in its boxes (InvestNum), the mark alone (SignalMark). Every word is the server's
 * (GET /api/invest/stages, a report's core11 / worse / recovery sections); nothing here formats a number.
 *
 *   <IvCoreRow row={detail.core11[0]} />     a list row: name and value; mark, word and reason; basis
 *   <IvCondRow row={group.rows[0]} />         a list row: the condition and its state; its figures and basis. Its
 *                                              group (its colour when met) is its id's letter's, in any section
 */

export type IvCoreRowData = InvestStagesDetail["core11"][number];
export type IvCondRowData = InvestReportCondition;
export type IvCondGroup = InvestStagesDetail["groups"][number]["key"];

const SIGNALS: readonly string[] = ["risk", "caution", "normal", "unknown"] satisfies Signal[];
/** an indicator's signal; one this app does not know is drawn as 확인 불가 (never as a judgment it did not make) */
export const signalOf = (s: string): Signal => (SIGNALS.includes(s) ? (s as Signal) : "unknown");

const STATES: readonly string[] = ["met", "unmet", "unknown"] satisfies IvCondRowData["state"][];
/** a condition's state; one this app does not know is drawn as 확인 불가 */
export const condStateOf = (s: string): IvCondRowData["state"] => (STATES.includes(s) ? (s as IvCondRowData["state"]) : "unknown");

const GROUP_OF: Readonly<Record<string, IvCondGroup>> = { A: "worse", D: "severe", R: "recover" };
/**
 * a condition's group by its id (A1–A8 악화, D1–D5 심각, R1–R6 회복): a report's 악화·위험 section lists A and D rows
 * together, each met one in its own group's colour. An id of no group: null (its 충족 mark in --label)
 */
export const condGroupOf = (id: string): IvCondGroup | null => GROUP_OF[id.charAt(0)] ?? null;

/**
 * An indicator's row (DD 0058 §1): the name and, at the right, the value (under it, at the right, when both do not fit
 * one line); then the signal's mark and word as one box, " · " and the reason (the line breaks only after the " · " or
 * inside the reason); then the basis (기준일 · 출처 · 등급, or why there is none). A row with no value leaves the value's
 * place empty: its 확인 불가 is said once, by the word. No reason (the basis says it): the mark and the word alone.
 */
export function IvCoreRow({ row }: { row: IvCoreRowData }) {
  const signal = signalOf(row.signal);
  return (
    <div className="list-row ivi-row ivi-core" data-no={row.no} data-signal={signal}>
      <div className="list-row-main ivi-main">
        <p className="ivi-head">
          <span className="ivi-name t-copy">{copy(row.name)}</span>
          {row.value != null && row.value !== "" && <InvestNum value={row.value} className="ivi-value" />}
        </p>
        <p className="ivi-reason t-copy">
          {row.reason ? (
            <>
              <span className="ivi-judged">
                <SignalLabel signal={signal} />
                {" ·"}
              </span>{" "}
              {copy(row.reason)}
            </>
          ) : (
            <SignalLabel signal={signal} />
          )}
        </p>
        {row.basis && <p className="ivi-basis t-copy">{copy(row.basis)}</p>}
      </div>
    </div>
  );
}

/**
 * A condition's row (DD 0059 §1-4, DD 0058 §2): the condition in the server's short words at the left, its state at the
 * right of the first line: 충족 with a filled circle in its group's colour (악화 --caution, 심각 --danger, 회복 --label)
 * and the word in --label; 미충족, no mark, in --label-2; 확인 불가 with the dotted ring in --label-2. Under them the
 * figures and the basis. The group is the id's (condGroupOf), so a row draws the same in the screen's group and in a
 * report's mixed section.
 */
export function IvCondRow({ row }: { row: IvCondRowData }) {
  const state = condStateOf(row.state);
  const g = condGroupOf(row.id);
  return (
    <div className="list-row ivi-row ivi-cond" data-id={row.id} data-state={state}>
      <div className="list-row-main ivi-cond-main">
        {/* a cell: under 160 px (320 × 1.3, beside the state) the words wrap plainly (ui/Text.css .t-cell) */}
        <span className="ivi-cond-text t-cell">
          <span className="ivi-cond-words t-copy">{copy(row.text)}</span>
        </span>
        <span className="ivi-state" data-state={state} data-group={g ?? undefined}>
          {state === "met" ? <SignalMark signal="risk" /> : state === "unknown" ? <SignalMark signal="unknown" /> : null}
          {row.stateText}
        </span>
        {row.detail && <span className="ivi-detail t-copy">{copy(row.detail)}</span>}
      </div>
    </div>
  );
}
