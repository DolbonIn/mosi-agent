import { motion } from "framer-motion";
import { Fragment, useState } from "react";
import { tokenUrl } from "../../../api/client";
import { nav, type ScreenProps } from "../../../app/nav";
import { Screen } from "../../../app/Screen";
import { t } from "../../../motion/springs";
import { useTierValue } from "../../../motion/tier";
import { LargeTitle } from "../../../ui/LargeTitle";
import { IvDisclaimer, IvStages, stageEmptyLine } from "../../../ui/Invest";
import { ListRow, ListSection } from "../../../ui/List";
import { openMedia } from "../archive/MediaGrid";
import { attachmentsRes, investRes, useResource } from "../data";
import { InlineError, Placeholder, Stack, useAgentName, useRouteVisible } from "../parts";
import { presentAddSymbol } from "./AddSymbolSheet";
import { useModeCapsule } from "./mode";
import { NoticeRow } from "./NoticeRow";
import { PushAskPaper, usePushAsk } from "./pushAsk";
import { EmptySection, routeClass, RuleGroup, rulesFootNode, WatchRow } from "./rows";
import { phoneNotice, ruleGroups, STAGES_TITLE, watchNotice } from "./rules";
import type { InvestOverview, InvestStages } from "@pickle/protocol";
import "./invest.css";

/**
 * 투자 (DD 1935 §3-2: ① 시장 단계, ② 감시 종목, ③ 감시 규칙, ④ 보고서, ⑤ 덱; DD 2008, DD 2010). One read
 * (investRes, kept current by the `invest` event) draws the whole screen. Every number and every rule sentence on it is
 * the server's text (agent-runtime 2006 §5): the screen never formats a number. Directions are told by sign, never by
 * colour (DD §0-3); red is for risk only: the severe cells, a live sale, a stop warning, quotes lost under a live stop.
 * An empty section is its title and one footnote (DD 2008 §2), ① with no judgment too (DD 0055 §1). The A17 sentence
 * closes the screen once.
 *
 * The top bar says the order mode; pressed, it opens ⑥ 투자 설정 at 주문 모드 (DD 1935 §3-1, DD 2008 §1's next part).
 * ⑥ is the last row before the A17 sentence.
 *
 * A watched symbol's row opens its screen (InvestSymbolScreen: the same route with `{ symbol }`, DD 0914). ①'s row
 * under the board opens `11지표와 단계 조건` (InvestStagesScreen, DD 0059 §1-3/§1-4). While there is a rule and push
 * can be asked, a paper under ③ asks about the lock screen (pushAsk.tsx, DD 2330 §2, DD 0344); as it comes and goes,
 * what sits below it moves with it, as on 알림 설정 (DD 0821-b §4).
 *
 * The real-order sheet is ⑥ 투자 설정's (RealSheet).
 */
export function InvestScreen({ route }: ScreenProps) {
  const visible = useRouteVisible(route.key);
  const res = useResource(investRes, visible);
  const d = res.data;
  useModeCapsule(() => nav.push("invest-settings", { focus: "mode" }, { title: "투자 설정" }));
  const reduce = useTierValue("reduceMotion");
  const ask = usePushAsk(d?.rules.length ?? 0, visible);
  // the paper comes and goes; what sits below moves with it (§3 Morph, transform only), as under 알림 설정's device card
  const moves = { layout: reduce ? false : ("position" as const), layoutDependency: ask.paper, transition: { layout: t("morph") } };

  return (
    <Screen routeKey={route.key} className={`invest ${routeClass(route.key)}`}>
      <LargeTitle title={route.title ?? "투자"} layoutId={route.titleLayoutId} />
      <Stack>
        {!res.loaded && !d ? (
          res.error ? (
            <InlineError>{res.error}</InlineError>
          ) : (
            <Placeholder rows={4} height={64} />
          )
        ) : d ? (
          <>
            <StageSection stages={d.stages} />
            <WatchSection d={d} />
            <RulesSection d={d} scope={routeClass(route.key)} />
            <PushAskPaper ask={ask} />
            <motion.div {...moves}>
              <ReportsSection reports={d.reports} />
            </motion.div>
            {/* ⑤ only with a deck or the server's note: no wrapper otherwise, or the stack would keep its gap for it */}
            {(d.decks.length > 0 || !!d.decksNote) && (
              <motion.div {...moves}>
                <DecksSection decks={d.decks} note={d.decksNote} />
              </motion.div>
            )}
            <motion.div {...moves}>
              <ListSection className="iv-settings-link">
                <ListRow title="투자 설정" layoutId="iv-settings-row" onClick={() => nav.push("invest-settings", undefined, { title: "투자 설정", titleLayoutId: "iv-settings-row" })} />
              </ListSection>
            </motion.div>
            <motion.div className="iv-disclaimer" {...moves}>
              <IvDisclaimer />
            </motion.div>
          </>
        ) : null}
      </Stack>
    </Screen>
  );
}

// ───────────────────────────── ① 시장 단계 ─────────────────────────────

/**
 * ① (DD 1935 §3-2, DD 0141): ui/Invest's board, the one part the chat's reports draw too, as the section's first row.
 * With no board to draw (off, none, a kind this app does not know) it is an empty section, as 보고서's (DD 0055 §1):
 * the title and, as its footnote, the line IvStages would draw (ui/Invest's stageEmptyLine: null when it draws the
 * board; the rule is ui/Invest's alone).
 *
 * Under a board, the row `11지표와 단계 조건` (1935's `11지표 자세히`, renamed; DD 0059 §1-3) is the one way to that
 * screen: the board itself is not pressable (DD 0058 §2: no press look, no second way, no open while scrolling). The
 * empty section opens nothing.
 */
function StageSection({ stages }: { stages: InvestStages | null }) {
  const line = stageEmptyLine(stages);
  if (line !== null)
    return (
      <EmptySection title="시장 단계" className="iv-stage">
        {line}
      </EmptySection>
    );
  return (
    <ListSection title="시장 단계" className="iv-stage">
      <div className="list-row iv-stage-row">
        <div className="list-row-main iv-stage-main">
          <IvStages stages={stages} />
        </div>
      </div>
      <ListRow
        title={STAGES_TITLE}
        layoutId="iv-stages-row"
        className="iv-stages-link"
        onClick={() => nav.push("invest-stages", undefined, { titleLayoutId: "iv-stages-row" })}
      />
    </ListSection>
  );
}

// ───────────────────────────── ② 감시 종목 ─────────────────────────────

function WatchSection({ d }: { d: InvestOverview }) {
  // no quote source or quotes lost: said at the top in the server's words, its foot under the group (DD 0225); the tone
  // is red while a live stop sale cannot happen: the server says so (DD 2010 §7)
  const { notice, foot } = watchNotice(d.watch, d.quotesFoot);
  return (
    <ListSection title="감시 종목" footer={foot} className="iv-watch">
      {notice && <NoticeRow signal={notice.tone === "danger" ? "risk" : "caution"} text={notice.text} className="iv-watch-notice" />}
      {d.watchlist.map((w) => (
        <WatchRow key={w.symbol} w={w} onPress={() => nav.push("invest", { symbol: w.symbol }, { title: w.symbol })} />
      ))}
      <ListRow title="종목 추가" chevron={false} className="iv-add" onClick={() => presentAddSymbol(document.querySelector<HTMLElement>(".invest .iv-watch .iv-add"))} />
    </ListSection>
  );
}

// ───────────────────────────── ③ 감시 규칙 ─────────────────────────────

function RulesSection({ d, scope }: { d: InvestOverview; scope: string }) {
  const agentName = useAgentName();
  const groups = ruleGroups(d);
  // no symbol: no rules section at all; ② already says what to do (DD 2008 §2)
  if (!groups.length) return null;
  const notice = d.rules.some((r) => r.action === "call") ? phoneNotice(d.settings) : null;
  const foot = rulesFootNode(d.mode, agentName);
  return (
    <>
      {groups.map((g, i) => (
        <RuleGroup
          key={g.symbol}
          d={d}
          symbol={g.symbol}
          rules={g.rules}
          title={`감시 규칙 · ${g.symbol}`}
          footer={i === groups.length - 1 ? foot : undefined}
          notice={i === 0 ? notice : null}
          scope={scope}
        />
      ))}
    </>
  );
}

// ───────────────────────────── ④ 보고서 ─────────────────────────────

type InvestReport = InvestOverview["reports"][number];

function ReportsSection({ reports }: { reports: InvestReport[] }) {
  if (!reports.length)
    return (
      <EmptySection title="보고서" className="iv-reports">
        아직 보고서가 없어요. 매일 오전 8시에 채팅으로 보내 드려요.
      </EmptySection>
    );
  return (
    <ListSection title="보고서" className="iv-reports">
      {reports.slice(0, 3).map((r) => (
        <ListRow key={r.id} title={<ReportTitle text={r.title} />} subtitle={r.line} className="iv-report-row" onClick={() => openReport(r)} />
      ))}
      <ListRow title="모두 보기" chevron={false} className="iv-add" onClick={() => openReport(reports[0]!)} />
    </ListSection>
  );
}

/**
 * A report's title (`11월 27일(금) · 탈출 2 · 회복 1`): each " · " item one box, the dot ending the item before, as ui/Invest's
 * figures (DD 1954-b): a line breaks after a " · " only, never inside `탈출 2` (320 / 130 %)
 */
function ReportTitle({ text }: { text: string }) {
  const items = text.split(" · ");
  return (
    <span className="tnum">
      {items.map((it, i) => (
        <Fragment key={i}>
          {i > 0 && " "}
          <span className="iv-title-item">
            {it}
            {i < items.length - 1 && " ·"}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/** the thread the report is in (a jump to the message itself needs a thread anchor the chat screens do not take yet) */
function openReport(r: InvestReport) {
  nav.push("thread", { threadId: r.threadId });
}

// ───────────────────────────── ⑤ 덱 ─────────────────────────────

type InvestDeck = InvestOverview["decks"][number];

/**
 * ⑤ (DD 1935 §3-2 ⑤, DD 0059 §3, DD 0153 2): the server's last ready decks whose PDF is still in 보관함, newest first.
 * A row is the first slide 16:9 at 64×36 (the deck card's rule: its picture on paper, edged with a hairline), the
 * cover's headline as the title (too small to read on the picture) and the server's meta under it (`일일 심층판 · 28장
 * · 11월 27일`). A press opens the PDF in 보관함's preview sheet, as the deck card does: no viewer of its own.
 *
 * A server without the deck's font says so (decksNote, DD 0103-b E): its sentence as a last row, --label-2, nothing to
 * press, after the decks made before (what can be opened first, DD 1954-b), alone when there is none. With no deck and
 * no note the screen draws no ⑤ (DD 2008 §2).
 */
function DecksSection({ decks, note }: { decks: InvestDeck[]; note: string | null }) {
  return (
    <ListSection title="덱" className="iv-decks">
      {decks.map((k, i) => (
        <ListRow
          key={k.id}
          leading={<DeckThumb key={k.thumbUrl} url={k.thumbUrl} />}
          title={k.headline}
          subtitle={k.meta}
          className="iv-deck-row"
          onClick={() => openDeckRow(k, document.querySelectorAll<HTMLElement>(".invest .iv-decks .iv-deck-row")[i] ?? null)}
        />
      ))}
      {note && <ListRow title={note} className="iv-decks-note" />}
    </ListSection>
  );
}

/** the slide picture the server names by its path (/api/blobs/:id: the token goes on, no cookie session); a picture that
 *  fails leaves the paper and its hairline */
function DeckThumb({ url }: { url: string }) {
  const [broken, setBroken] = useState(false);
  if (!url || broken) return null;
  return <img src={url.startsWith("/api/") ? tokenUrl(url) : url} alt="" onError={() => setBroken(true)} />;
}

/**
 * The deck's PDF in 보관함's preview sheet at once, as the deck card's openDeck (DD 1722 ①: no moment after the press where
 * nothing happens, on a slow network too): the file as 보관함's cached list holds it (its name, size and time). A file
 * the list does not hold (not read yet, past its newest 500) opens with the name the server gives it (`<name>.pdf`, as
 * the card's) and no size or time, and the list is read behind it, not awaited, so the next open has the file as 보관함
 * has it.
 */
function openDeckRow(k: InvestDeck, source: HTMLElement | null): void {
  const id = k.attachmentId;
  const listed = attachmentsRes.store.get().data.find((a) => a.id === id);
  if (!listed) void attachmentsRes.load();
  openMedia(listed ?? { id, filename: `${k.name}.pdf`, mime: "application/pdf", url: `/api/attachments/${encodeURIComponent(id)}/raw`, threadId: null }, source);
}
