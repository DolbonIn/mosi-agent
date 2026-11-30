import { useEffect, useState } from "react";
import { toApiError } from "../../../api/client";
import { nav, type ScreenProps } from "../../../app/nav";
import { Screen } from "../../../app/Screen";
import { IvDisclaimer } from "../../../ui/Invest";
import { IvCondRow, IvCoreRow } from "../../../ui/InvestIndicators";
import { LargeTitle } from "../../../ui/LargeTitle";
import { ListSection } from "../../../ui/List";
import { copy } from "../../../ui/Text";
import { investRes, useResource } from "../data";
import { InlineError, Placeholder, Stack, useRouteVisible } from "../parts";
import * as api from "./api";
import { useModeCapsule } from "./mode";
import { EmptySection, routeClass } from "./rows";
import { CORE11_TITLE, METHOD_TITLE, STAGES_TITLE, stagesLine } from "./rules";
import type { InvestStagesDetail } from "@pickle/protocol";
import "./invest.css";

/**
 * `11지표와 단계 조건` (DD 0059 §1-4, DD 0426 §1·§4, DD 0058), pushed from ①'s row under the board, with a large title:
 * 핵심 11지표, then 악화 신호 A1–A8, 심각 신호 D1–D5 and 회복 신호 R1–R6, each group's foot the server's line on what
 * it decides; 계산 방법 (the operational definitions, once, here only); the A17 sentence once at the end. The rows are
 * ui/InvestIndicators' (the report screen draws the same).
 *
 * Every word is the server's (GET /api/invest/stages), read when the screen is shown and again when the overview moves
 * (its rev, or a new judgment). An error keeps what was read. With no judgment (off, none: core11 empty) the server's
 * one line stands under 핵심 11지표, as ① says it, with 계산 방법 and the A17 sentence.
 */
export function InvestStagesScreen({ route }: ScreenProps) {
  const visible = useRouteVisible(route.key);
  const res = useResource(investRes, visible);
  const o = res.data;
  const judgedAt = o?.stages.kind === "judged" ? o.stages.judgedAt : null;
  // read once the overview is here (its rev and judgment say when to read again), or once it failed: one first read
  const detail = useStages(o?.rev ?? null, judgedAt, visible && (!!o || !!res.error));
  useModeCapsule(() => nav.push("invest-settings", { focus: "mode" }, { title: "투자 설정" }));

  const d = detail.data;
  return (
    <Screen routeKey={route.key} className={`invest iv-stages-screen ${routeClass(route.key)}`}>
      <LargeTitle title={STAGES_TITLE} layoutId={route.titleLayoutId} />
      <Stack>
        {!d ? (
          detail.error ? (
            <InlineError>{detail.error}</InlineError>
          ) : (
            <Placeholder rows={4} height={72} />
          )
        ) : (
          <>
            <StagesBody d={d} />
            {d.method.length > 0 && (
              <ListSection title={METHOD_TITLE} className="iv-method">
                {d.method.map((line, i) => (
                  <div key={i} className="list-row iv-method-row">
                    <div className="list-row-main">
                      <p className="iv-method-line t-copy">{copy(line)}</p>
                    </div>
                  </div>
                ))}
              </ListSection>
            )}
            <div className="iv-disclaimer">
              <IvDisclaimer />
            </div>
          </>
        )}
      </Stack>
    </Screen>
  );
}

/**
 * the 11 rows and the three groups, or the one line under 핵심 11지표 in their place (rules.ts stagesLine: ①'s line when
 * ① draws no board, STAGE_UNKNOWN for a board whose rows did not come)
 */
function StagesBody({ d }: { d: InvestStagesDetail }) {
  const line = stagesLine(d);
  if (line !== null)
    return (
      <EmptySection title={CORE11_TITLE} className="iv-core11">
        {line}
      </EmptySection>
    );
  return (
    <>
      <ListSection title={CORE11_TITLE} className="iv-core11">
        {d.core11.map((r) => (
          <IvCoreRow key={r.no} row={r} />
        ))}
      </ListSection>
      {d.groups.map((g) => (
        <ListSection key={g.key} title={g.title} footer={g.next || undefined} className={`iv-cond iv-cond-${g.key}`}>
          {g.rows.map((r) => (
            <IvCondRow key={r.id} row={r} />
          ))}
        </ListSection>
      ))}
    </>
  );
}

interface Stages {
  data: InvestStagesDetail | null;
  error: string | null;
}

/** the detail, read when the screen is shown and again when the overview moves; an error keeps what was read */
function useStages(rev: number | null, judgedAt: number | null, active: boolean): Stages {
  const [s, set] = useState<Stages>({ data: null, error: null });
  useEffect(() => {
    if (!active) return;
    let live = true;
    // a second read while the first is out (StrictMode's trial remount) joins it: apiGet shares identical GETs in flight
    api.stagesDetail().then(
      (data) => live && set({ data, error: null }),
      (e) => live && set((p) => ({ data: p.data, error: toApiError(e).message })),
    );
    return () => {
      live = false;
    };
  }, [rev, judgedAt, active]);
  return s;
}
