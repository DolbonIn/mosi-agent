import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { APP_BOARD, DISCLAIMER, gaugeSvg, gaugeText, SIGNAL_SHAPES, SIGNAL_VIEWBOX, SIGNAL_WORD, UNKNOWN_TEXT, type GaugeKind, type Signal } from "@pickle/quant";
import type { InvestStageGauge, InvestStageHead, InvestStages } from "@pickle/protocol";
import { copy, glued, groupFrom } from "./Text";
import "./Invest.css";

/**
 * 투자's shared parts (DD 1935 §0-4, §1, §0-7). Numbers arrive already formatted by @pickle/quant's formatter (the one
 * the server and the deck use), so no screen formats a number of its own.
 *
 *   <SignalMark signal="risk" />              the mark alone (1em, aria-hidden; the word beside it speaks)
 *   <SignalLabel signal="caution" />          mark + word (경계), both in the signal's colour
 *   <InvestNum value="+2.31%" />             a formatted number, tabular; null → the 확인 불가 mark + words
 *   <IvRows><IvRow label="현재가" value="$32.57" /></IvRows>
 *   <IvFoot>관측 11월 27일 00:45(미 동부 10:45) · 토스증권 · A</IvFoot>
 *   <IvDisclaimer />                         the fixed sentence, word for word, once per message
 *   <IvHero value="$32.57" />                the card's one big number
 *   <ModeWord mode="real" />                 모의 (--label-2) / 실제 (--danger), text only
 *   <IvStages stages={overview.stages} />    the stage board: heads, three gauge rows, the next steps (or one line)
 *   <IvStageHead heads={[e, r]} judged="…" />  the board's head alone (a report's §1, the daily card)
 *   <IvGaugeRows gauges={[w, d]} />          gauge rows alone (a report's §4; IvGaugeRow for one, §5)
 */

/** the signal's shape from the shared set (the deck draws the same SVG) */
export function SignalMark({ signal, className }: { signal: Signal; className?: string }) {
  return (
    <svg
      className={`sigmark ${className ?? ""}`}
      viewBox={SIGNAL_VIEWBOX}
      aria-hidden="true"
      data-signal={signal}
      dangerouslySetInnerHTML={{ __html: SIGNAL_SHAPES[signal] }}
    />
  );
}

/** the mark and its word together: 위험, 경계, 정상, 확인 불가 */
export function SignalLabel({ signal, className }: { signal: Signal; className?: string }) {
  return (
    <span className={`ivsig ${className ?? ""}`} data-signal={signal}>
      <SignalMark signal={signal} />
      {SIGNAL_WORD[signal]}
    </span>
  );
}

/** a number from the shared formatter, tabular; missing → 확인 불가 with its mark, in the number's place (never 0 or "-") */
export function InvestNum({ value, className }: { value: string | null | undefined; className?: string }) {
  if (value == null || value === "")
    return (
      <span className={`ivsig ivunknown ${className ?? ""}`} data-signal="unknown">
        <SignalMark signal="unknown" />
        {UNKNOWN_TEXT}
      </span>
    );
  return <span className={`tnum ${className ?? ""}`}>{figure(value)}</span>;
}

/** a short bracketed part: "(미 동부 10:47)", "(추정, 관측가 기준)" */
const GROUP = /\([^()]{1,24}\)/;
/** an estimate's tail: "(추정)", "(추정, 관측가 기준)" */
const EST_TAIL = /^\(추정[,)]/;

/**
 * one item of a figure: a bracketed part is one box, so a line breaks before its "(" or not at all (DD 2131 ③:
 * "00:47(미 동부 / 10:47)" at 320, text size 130 %); an estimate's tail, "(추정)" or "(추정, …)", is that box in
 * --label-2 (DD 2224, 2131 ③: "약 $1,204.14(추정, 관측가 기준)")
 */
function piece(text: string): ReactNode {
  const m = GROUP.exec(text);
  if (!m || m[0].length === text.length) return glued(text);
  const pre = text.slice(0, m.index);
  const post = text.slice(m.index + m[0].length);
  return (
    <>
      {pre && glued(pre)}
      <span className={!post && EST_TAIL.test(m[0]) ? "ivest" : "ivgroup"}>{m[0]}</span>
      {post && glued(post)}
    </>
  );
}

/** a range between two numbers, one "–" with a digit on either side (the server's zoneText): "$30.00–31.50", "189,000–195,000원" */
const RANGE = /^([^–]*\d–)(\d[^–]*)$/;

/**
 * a formatted figure: each " · " item one box, the dot ending the item before (DD 2225 I2: "악화 2/8 · 심각 0/5 ·
 * 회복 / 3/6" at 320, text size 130 %), so a line breaks after a " · " or before a bracketed part; inside a box only
 * when it is wider than the whole line. A range (the server's zoneText) is two boxes side by side, the dash ending the
 * first: "182,000–" | "186,500원" (screens-chat 1115: glued as one number it ran 29 px out of a card's row at 320, text
 * size 130 %, both engines). Both engines break between two inline boxes with nothing between them (measured: a <wbr>
 * there changed no line), so its line breaks after the "–" or not at all, and no character is added.
 */
function figure(value: string): ReactNode {
  const items = value.split(" · ");
  if (items.length === 1 && !RANGE.test(value)) return piece(value);
  return items.map((it, i) => {
    const dot = i < items.length - 1 && " ·";
    const r = RANGE.exec(it);
    return (
      <Fragment key={i}>
        {i > 0 && " "}
        {r ? (
          <>
            <span className="ivitem">{piece(r[1]!)}</span>
            <span className="ivitem">
              {piece(r[2]!)}
              {dot}
            </span>
          </>
        ) : (
          <span className="ivitem">
            {piece(it)}
            {dot}
          </span>
        )}
      </Fragment>
    );
  });
}

/** a card's group of rows: a hairline and 12px above, 6px between rows */
export function IvRows({ children }: { children: ReactNode }) {
  return <div className="ivrows">{children}</div>;
}

/** one row: the word left, the value right (a formatted string, or a node such as a SignalLabel) */
export function IvRow({ label, value }: { label: string; value: string | null | ReactNode }) {
  return (
    <div className="ivrow">
      <span className="ivrow-label">{label}</span>
      <span className="ivrow-value">{typeof value === "string" || value == null ? <InvestNum value={value as string | null} /> : value}</span>
    </div>
  );
}

/** a short bracketed part with the " ·" after it: "(미 동부 10:45) ·" */
const FOOT_GROUP = /\([^()]{1,24}\)(?: ·)?/g;
/** the count after the sources a foot names, its 외 and the " ·" after it: "외 2곳", "외 3종목 ·" (DD 1935-b F1) */
const FOOT_MORE = /(?<=\s)외 \d+[가-힣]{1,2}(?: ·)?(?=\s|$)/g;
/** the grade a foot ends on (InvestGrade: A, B+, B, C) and the " · " before it (DD 1935-b F3) */
const FOOT_GRADE = / · (?:A|B\+|B|C)$/;

/**
 * the card's foot line: observed time and source (dates and times kept whole by the app's ties). Boxes, each whole on
 * a line while it fits one, so a line breaks before a box or after it:
 *   - each bracketed part and the " ·" after it (DD 2224: "미 동부 / 10:45)" at 320, text size 130 %), with the word
 *     before it where the two are a short group as copy() and the line checker read one (`groupFrom`: from the word's
 *     start, a space or a "·" before it, to the ")" in 12 characters; DD 1556 1, screens-chat 1600: the box alone broke
 *     "Yahoo / (지연 시세)" in the deck card's foot at 320, both engines); a longer one from its "(" as before ("00:45" |
 *     "(미 동부 10:45) ·", DD 2224);
 *   - the count after the sources named, from its 외 ("FRED · Yahoo(지연 시세)" | "외 2곳"): never "외" | "2곳"
 *     (DD 1935-b F1), and never on the box before it ("Yahoo(지연 시세) 외 2곳" is wider than a narrow foot at 130 %);
 *   - the grade the foot ends on with the source before it ("토스증권 · A"; the source's box takes it: "Yahoo(지연
 *     시세) · B+"): never "토스증권 ·" | "A" (DD 1935-b F3).
 * A box wider than the whole line wraps inside (`.ivfoot-tie`, DD 1935-b F2) instead of running past the foot. Its
 * closing " ·" (and the grade after it) is glued (`t-glue`) to the word before it, from the last space or a bracket's
 * "(" after a character (a break box there, `t-brk`), so it wraps at a space in its brackets or before its "(", and no
 * line inside it opens on "·" or holds the grade alone: "Yahoo(지연 / 시세) · B+", "한국거래소 / (KRX) · A". Not
 * no-break spaces: under keep-all WebKit breaks at one ("Yahoo(지연 시세) / · B+" at 100 px, 13 px text; measured).
 */
export function IvFoot({ children }: { children: string }) {
  const s = children;
  const found: [number, number][] = [];
  for (const m of s.matchAll(FOOT_GROUP)) {
    const start = groupFrom(s, m.index, s.indexOf(")", m.index));
    found.push([start >= 0 ? start : m.index, m.index + m[0].length]);
  }
  for (const m of s.matchAll(FOOT_MORE)) found.push([m.index, m.index + m[0].length]);
  found.sort((a, b) => a[0] - b[0]);
  // a count inside a bracketed part ("Yahoo(지연 시세 외 2곳 포함)") is the part's: no box of its own, and the grade
  // after the part rides with the part's box (lead 2201). A box that runs on past the one before it stays (the loop
  // below starts it there: "Ya(지연)" | "(B+)")
  const boxes: [number, number][] = [];
  for (const b of found) if (!boxes.length || b[1] > boxes.at(-1)![1]) boxes.push(b);
  const grade = FOOT_GRADE.exec(s);
  if (grade) {
    const last = boxes.at(-1);
    if (last && last[1] === grade.index + 2) last[1] = s.length;
    else {
      // the word before the " · ", back to a space or a "·" (the loop below starts it after the box before it)
      let from = grade.index;
      while (from > 0 && !/[\s·]/.test(s[from - 1])) from--;
      if (from < grade.index) boxes.push([from, s.length]);
    }
  }
  // a box's text: its closing " ·" (before the grade, or at its end) with the word before it in one glued run
  const body = (from: number, end: number): ReactNode => {
    const t = s.slice(from, end);
    const k = grade && grade.index < end ? grade.index - from : t.endsWith(" ·") ? t.length - 2 : -1;
    if (k < 0) return t;
    const at = Math.max(t.lastIndexOf("(", k - 1), t.lastIndexOf(" ", k - 1) + 1);
    return (
      <>
        {t.slice(0, at)}
        {at > 0 && t[at] === "(" && <span className="t-brk" />}
        <span className="t-glue">{t.slice(at)}</span>
      </>
    );
  };
  const out: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of boxes) {
    const from = Math.max(start, at);
    if (from > at) out.push(<Fragment key={at}>{glued(s.slice(at, from), s.slice(0, at))}</Fragment>);
    out.push(
      <span key={from} className="ivfoot-tie">
        {body(from, end)}
      </span>,
    );
    at = end;
  }
  if (at < s.length) out.push(<Fragment key={at}>{glued(s.slice(at), s.slice(0, at))}</Fragment>);
  return <p className="ivfoot">{out}</p>;
}

/** the fixed closing sentence (A17 = FA9's first), word for word from @pickle/quant; never written by the model */
export function IvDisclaimer() {
  return <p className="ivdisclaimer">{DISCLAIMER}</p>;
}

/** the card's one big number */
export function IvHero({ value }: { value: string | null }) {
  return <div className="ivhero">{value == null ? <InvestNum value={null} /> : figure(value)}</div>;
}

/** 모의 / 실제 as a word (13/600), no chip */
export function ModeWord({ mode }: { mode: "mock" | "real" }) {
  return (
    <span className="ivmode" data-mode={mode}>
      {mode === "real" ? "실제" : "모의"}
    </span>
  );
}

// ───────────────────────────── the stage board (DD 0059 §1-3, DD 0426 §1, DD 0428, DD 0141) ─────────────────────────────

/** what ① says when it has no board it can draw: an older server's stages, or a kind this app does not know (DD 0426 §3) */
export const STAGE_UNKNOWN = "아직 판정이 없어요. 매일 오전 8시에 판정해요.";

/** a stage line's unsettled part: quiet when nothing could be had yet, else the half-circle in --caution (DD 0426 §1) */
function Pending({ text, tone }: { text: string; tone?: InvestStageHead["pendingTone"] }) {
  if (tone === "quiet") return <p className="ivstage-quiet t-copy">{copy(text)}</p>;
  return <Caution text={text} />;
}

/** boxes joined by spaces: the line breaks only between them, each box whole while it fits a line (wider, it wraps inside) */
function Boxes({ parts }: { parts: readonly string[] }) {
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && " "}
          <span className="ivstage-part">{p}</span>
        </Fragment>
      ))}
    </>
  );
}

/**
 * "11월 27일 08:00 판정 · 회복 0 → 1단계": a line that breaks only after a " · ", each part whole while it fits a line
 * (320 × 130 % split "회복 0 / → 1단계" as running copy)
 */
function Parts({ text }: { text: string }) {
  const parts = text.split(" · ");
  return <Boxes parts={parts.map((p, i) => (i < parts.length - 1 ? `${p} ·` : p))} />;
}

/**
 * A next line's parts (DD 1719 1): "회복 2단계까지:", then each clause with its comma — it breaks only after ": " and
 * ", ", the way the judgment line does after " · " (320 × 130 % split "회복 신호 / 2개 더" and "2개 / 더(R3 포함)").
 */
export function nextParts(line: string): string[] {
  const i = line.indexOf(": ");
  const head = i < 0 ? [] : [line.slice(0, i + 1)];
  const body = (i < 0 ? line : line.slice(i + 2)).split(", ");
  return [...head, ...body.map((c, k) => (k < body.length - 1 ? `${c},` : c))];
}

/** the half-circle in --caution and a sentence (subhead, --label): an unsettled stage, a missed 08:00 reading */
function Caution({ text }: { text: string }) {
  return (
    <p className="ivstage-caution">
      <SignalMark signal="caution" />
      <span className="t-copy">{copy(text)}</span>
    </p>
  );
}

/**
 * The board's head (DD 0059 §1-3): a row per stage, 탈출 2단계 (title3) with its name beside it (body, --label-2; the
 * name moves to the next line whole when it does not fit). An unsettled stage (탈출 최소 3단계, 회복 판정 보류) has no
 * name and says why right under its own row, once. Under the rows the judgment line, or in its place what was missed.
 */
export function IvStageHead({ heads, judged, stale }: { heads: InvestStageHead[]; judged?: string; stale?: string }) {
  return (
    <div className="ivstage-heads">
      {heads.map((h, i) => (
        <div key={i} className="ivstage-head">
          <p className="ivstage-line">
            <span className="ivstage-text">{h.text}</span>
            {h.name && !h.floor && h.stage != null && (
              <>
                {" "}
                <span className="ivstage-name">{h.name}</span>
              </>
            )}
          </p>
          {h.pending && <Pending text={h.pending} tone={h.pendingTone} />}
        </div>
      ))}
      {stale ? <Caution text={stale} /> : judged ? (
        <p className="ivstage-judged">
          <Parts text={judged} />
        </p>
      ) : null}
    </div>
  );
}

const GAUGE_KIND: Readonly<Record<InvestStageGauge["key"], GaugeKind>> = { worse: "escape", severe: "severe", recover: "recovery" };

/** quant's cells for a gauge (APP_BOARD); counts that do not add up draw none: the words and the count only */
function gaugeBar(kind: GaugeKind, met: number, unknown: number, of: number): { svg: string; width: number } | null {
  try {
    return gaugeSvg(kind, { met, unknown, of }, APP_BOARD);
  } catch {
    return null;
  }
}

/**
 * Gauge rows (DD 0059 §1-3, DD 0141): each 악화 신호, quant's cells (APP_BOARD), 3/8 and `· 확인 불가 1`. While every
 * row fits one line the cells sit between the word and the count; else in every row they go to the line under the
 * word and the count, so the rows of a board keep one shape. Decided on measured widths (each word, count and bar
 * against the rows' width), read again whenever the rows or a text change size. ① draws three; a report's §4 two, §5 one.
 */
export function IvGaugeRows({ gauges }: { gauges: InvestStageGauge[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);
  const shape = gauges.map((g) => `${g.key}:${g.met}/${g.unknown}/${g.of}:${g.label}`).join(",");
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const rows = [...el.querySelectorAll<HTMLElement>(":scope > .ivgauge")];
    const check = () => {
      const room = el.getBoundingClientRect().width;
      setStacked(
        rows.some((r) => {
          const bar = r.querySelector<HTMLElement>(".ivgauge-bar");
          if (!bar) return false;
          const gap = parseFloat(getComputedStyle(r).columnGap) || 0;
          const [word, tail] = [".ivgauge-word", ".ivgauge-tail"].map((q) => r.querySelector<HTMLElement>(q)?.getBoundingClientRect().width ?? 0);
          return word! + gap + Number(bar.dataset.w) + gap + tail! > room + 0.5;
        }),
      );
    };
    check();
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(check);
    });
    ro.observe(el);
    for (const t of el.querySelectorAll(".ivgauge-word, .ivgauge-tail")) ro.observe(t);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [shape]);
  return (
    <div ref={box} className={`ivgauges${stacked ? " is-stacked" : ""}`}>
      {gauges.map((g) => (
        <GaugeRow key={g.key} gauge={g} />
      ))}
    </div>
  );
}

/** one gauge row alone (a report's §5): the rows' measuring with one row */
export function IvGaugeRow({ gauge }: { gauge: InvestStageGauge }) {
  return <IvGaugeRows gauges={[gauge]} />;
}

/** the row as read: quant's sentence, 악화 신호 8개 중 3개 충족, 확인 불가 1개; the drawn parts are hidden */
function GaugeRow({ gauge }: { gauge: InvestStageGauge }) {
  const kind = GAUGE_KIND[gauge.key] ?? "escape";
  const { met, unknown, of } = gauge;
  const bar = useMemo(() => gaugeBar(kind, met, unknown, of), [kind, met, unknown, of]);
  return (
    <div className="ivgauge" role="img" aria-label={gaugeText(kind, { met, unknown, of })} data-gauge={gauge.key}>
      <span className="ivgauge-word" aria-hidden="true">
        {gauge.label}
      </span>
      {bar && <span className="ivgauge-bar" aria-hidden="true" data-w={bar.width} style={{ width: bar.width }} dangerouslySetInnerHTML={{ __html: bar.svg }} />}
      <span className="ivgauge-tail" aria-hidden="true">
        <span className="ivgauge-n tnum">{`${met}/${of}`}</span>
        {unknown > 0 && <span className="ivgauge-unknown">{` · 확인 불가 ${unknown}`}</span>}
      </span>
    </div>
  );
}

/**
 * a judged board this app can draw: both heads and the gauges (an older server's judged board is drawn as none). A screen
 * that sets the board in its own frame asks this, not a rule of its own (DD 0055 §1).
 */
export const drawable = (s: InvestStages | null | undefined): s is Extract<InvestStages, { kind: "judged" }> =>
  s?.kind === "judged" && !!s.escape?.text && !!s.recovery?.text && Array.isArray(s.gauges) && Array.isArray(s.next);

/** the line drawn in the board's place: the server's words for off and none, STAGE_UNKNOWN for anything else */
function emptyLine(s: InvestStages | null | undefined): string {
  const line = s?.kind === "off" ? s.off : s?.kind === "none" ? s.none : "";
  return line || STAGE_UNKNOWN;
}

/**
 * ①'s one line when there is no board to draw (DD 0055 §1): the text IvStages draws then (off and none in the server's
 * words, STAGE_UNKNOWN otherwise); null when the board is drawn.
 */
export const stageEmptyLine = (s: InvestStages | null | undefined): string | null => (drawable(s) ? null : emptyLine(s));

/**
 * ① 시장 단계's board (DD 0059 §1-3): the head, the three gauge rows, and the next steps (footnote, --label-2). With no
 * judgment (off, none, a kind this app does not know) one line in the server's words, --label-2: no gauges, no next.
 */
export function IvStages({ stages }: { stages: InvestStages | null | undefined }) {
  if (!drawable(stages)) return <p className="ivstage-empty t-copy">{copy(emptyLine(stages))}</p>;
  return (
    <div className="ivstages">
      <IvStageHead heads={[stages.escape, stages.recovery]} judged={stages.judgedText} stale={stages.stale} />
      <IvGaugeRows gauges={stages.gauges} />
      {stages.next.length > 0 && (
        <div className="ivstage-next">
          {stages.next.map((n, i) => (
            <p key={i} className="t-copy">
              <Boxes parts={nextParts(n)} />
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
