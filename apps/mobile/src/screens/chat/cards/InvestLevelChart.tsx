import type { InvestLevelChartCard } from "@pickle/protocol";
import { PHONE_CARD, UNKNOWN_TEXT, type ChartIssue } from "@pickle/quant";
import { useMemo, useState } from "react";
import { IvDisclaimer, IvFoot, IvRow, IvRows } from "../../../ui/Invest";
import { InvestChart } from "../../../ui/InvestChart";
import type { ChartDrawn, ChartInput } from "../../../ui/investChartFit";
import { presentSheet } from "../../../ui/Sheet";
import { copy } from "../../../ui/Text";
import { chartInputOf, splitRows } from "./levelRows";
import "./InvestLevelChart.css";

/**
 * The level chart card `invest_level_chart` (DD 1935 §2-5 as DD 1022 sets it; lead 1020b):
 *   head      the server's title (SOXL 레벨 차트) and, at its right, 일봉 N일: the days the part drew (DD 0914 D5), heard
 *             once in the picture's name (the part's), so hidden from a screen reader here
 *   chart     ui/InvestChart at PHONE_CARD (main 200 + 8 + RSI 56, no MACD nor volume profile: DD 1949), its legend above
 *             the SVG (the part's: DD 2145), no days in the legend (the head says them). A press opens the full view
 *   rows      label and price, the basis under them (real text); 손절, 1차 익절 and 매수 검토 first, the rest behind
 *             레벨 근거 N개 더 (.ccard-more) when two or more, a row whose price the chart does not show among the first
 *             (levelRows.ts); 접기 closes them again
 *   no chart  the server sends the card only with a chart the part can draw (agent-runtime 1947: 30 finished daily
 *             bars or more, every value a number); should the part still report null, no picture and nothing to open,
 *             the rows and the foot as they are
 *   foot      the server's foot as it comes (basis · source · grade: DD 1442), then the closing sentence when the card
 *             says disclaimer
 *   full view the sheet (DD 1935 §2-5 6): the part at FULL_VIEW with its crosshair (MACD and volume profile in: the
 *             symbol screen's chart), its foot under it
 */
export function InvestLevelChartCardView({ card, interactive = true }: { card: InvestLevelChartCard; interactive?: boolean }) {
  const input = useMemo(() => chartInputOf(card), [card]);
  // what the part drew for this input (its days and the levels drawn without their price), or null: it cannot draw it.
  // Nothing yet (the part has not measured, or the card came again) draws the part, which then says
  const [said, setSaid] = useState<{ input: ChartInput; drawn: ChartDrawn }>();
  const drawn = said?.input === input ? said.drawn : undefined;
  const issues = drawn?.issues ?? NO_ISSUES;
  const [all, setAll] = useState(false);
  const { shown, more } = useMemo(() => splitRows(card.levels, issues), [card.levels, issues]);
  const rows = all ? card.levels : shown;
  const chart = drawn !== null && <InvestChart input={input} layout={PHONE_CARD} days={false} onDrawn={(d) => setSaid({ input, drawn: d })} />;
  return (
    <section className="ccard ivcard ivlc" aria-label={card.title} data-card="invest_level_chart">
      <div className="ccard-head ivcard-head">
        <h3 className="ccard-title ivcard-title">{copy(card.title, { sentences: false })}</h3>
        {drawn && (
          <span className="ccard-source tnum" aria-hidden="true">
            일봉 {drawn.days}일
          </span>
        )}
      </div>
      {chart &&
        (interactive ? (
          <button type="button" className="ivlc-open" aria-haspopup="dialog" onClick={(e) => openFullView(card, input, e.currentTarget)}>
            {chart}
          </button>
        ) : (
          chart
        ))}
      {rows.length > 0 && (
        <IvRows>
          {rows.map((r, i) => (
            <div key={`${i}:${r.label}`} className="ivlc-row">
              <IvRow label={r.label} value={r.value.trim() === UNKNOWN_TEXT ? null : r.value} />
              {r.basis && <p className="ivlc-basis">{copy(r.basis, { sentences: false })}</p>}
            </div>
          ))}
        </IvRows>
      )}
      {more.length > 0 && (
        <button type="button" className="ccard-more ivlc-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? "접기" : `레벨 근거 ${more.length}개 더`}
        </button>
      )}
      <div className="ivcard-foot">
        <IvFoot>{card.foot}</IvFoot>
        {card.disclaimer && <IvDisclaimer />}
      </div>
    </section>
  );
}

const NO_ISSUES: readonly ChartIssue[] = [];

/** the full view (DD 1935 §2-5 6): the sheet from the chart, the card's title; the part with every panel and its crosshair */
export function openFullView(card: InvestLevelChartCard, input: ChartInput, source: HTMLElement | null): void {
  presentSheet({
    source,
    title: card.title,
    render: () => (
      <div className="ivlc-full">
        <InvestChart input={input} crosshair />
        <IvFoot>{card.foot}</IvFoot>
      </div>
    ),
  });
}
