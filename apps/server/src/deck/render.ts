/**
 * The F-A HTML (DD 1935 §5-1, §5-2): one <section class="page"> per slide, 1280 × 720, in the order of the JSON. Every
 * number comes from DeckData through the §0-5 formatter; every chart is a quant renderer with the deck's theme. Each
 * page's footer names the sources its figures and charts came from and the data's as of; the last page carries the
 * disclaimer word for word and the font's licence line (DD 0103-b F).
 */
import {
  DECK_BOARD,
  DECK_CHART,
  DECK_FLOWS,
  DECK_THEME,
  DISCLAIMER,
  DISCLAIMER_PLAYBOOK,
  flowChart,
  gaugeSvg,
  gaugeText,
  grid11Svg,
  kst,
  labelEm,
  levelChart,
  niceTicks,
  num,
  SIGNAL_SHAPES,
  SIGNAL_VIEWBOX,
  textW,
  timelineSvg,
  TRI_WORD,
  UNKNOWN_TEXT,
  type GaugeKind,
  type Signal,
  type Tri,
} from "@pickle/quant";
import { iconSrc } from "./icon-file";
import { sparkSvg, thresholdChart } from "./linechart";
import { deckCss, FA3 } from "./style";
import { esc, figureParts, figureText, fill, narrowDots, REF_RE, unknownText } from "./text";
import { APPENDIX_ROWS, presentCaptures } from "./validate";
import { TALK_LEAD, TALK_SOURCE, talkLink, type DeckData, type DeckFigure, type DeckPage, type DeckPages, type DeckStageHead, type LineThresholdSlide, type Slide, type StatCardsSlide, type TableSlide, type Takeaway } from "./types";

export const PAGE_W = 1280;
export const PAGE_H = 720;
/** the footer line for the font (OFL), once, on the disclaimer page */
export const FONT_LICENCE = "글꼴 Noto Sans KR · SIL OFL 1.1";

const span = (cols: number) => cols * 74 + (cols - 1) * 24;

/** 2026-11-27 08:00 KST */
export function kstStamp(ms: number): string {
  const d = new Date(ms + 9 * 3_600_000).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 16)} KST`;
}

const kstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
/** 2026-11-25 → 11/25 */
export const shortDay = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

export interface RenderOptions {
  /** the CSS src of the font: url("file:///…/NotoSansKR-VF.ttf") format("truetype") for the PDF pass; the archived
   * HTML keeps only local() (the font is not copied into it, lead 0102) */
  fontSrc?: string;
}

export const LOCAL_FONT_SRC = 'local("Noto Sans KR"), local("NotoSansKR-Regular")';

class Ctx {
  constructor(
    readonly spec: DeckPages,
    readonly data: DeckData,
  ) {}
  readonly sources = new Set<string>();
  get words() {
    return this.data.words ?? {};
  }
  /** the model's text, filled and escaped; its figures' sources go to the footer */
  t(text: string): string {
    const f = fill(text, this.data.figures, this.words);
    for (const id of f.refs) this.useFigure(id);
    return f.html;
  }
  useFigure(id: string): DeckFigure | null {
    const f = this.data.figures[id];
    if (f) this.sources.add(f.source);
    return f ?? null;
  }
  srcName(id: string): string {
    return this.data.sources[id]?.name ?? id;
  }
  /** "FRED · A", with "11/25 기준" when the figure's day is not the deck's (the deck's short date is M/D, DD 1935 §4) */
  figureBasis(f: DeckFigure): string {
    const s = this.data.sources[f.source];
    const parts = [s?.name ?? f.source, s?.grade ?? ""].filter(Boolean);
    const day = f.asOf.slice(0, 10);
    if (day !== kstDay(this.data.asOf)) parts.push(`${shortDay(day)} 기준`);
    return parts.join(" · ");
  }
  /** a conflicting figure, written beside (B-2): 다른 출처 4.51% · Bloomberg */
  conflict(f: DeckFigure): string {
    if (!f.conflict) return "";
    const other = figureText({ ...f, value: f.conflict.value, estimate: f.estimate });
    return `다른 출처 ${other} · ${this.srcName(f.conflict.source)}`;
  }
}

/** a figure drawn large: the number, with 약 … (추정) smaller beside it */
function bigFigure(f: DeckFigure | null): string {
  if (!f) return "";
  const p = figureParts(f);
  return `${p.pre ? `<span class="pre">${esc(p.pre)}</span>` : ""}${esc(p.main)}${p.post ? `<span class="post">${esc(p.post)}</span>` : ""}`;
}

const markSvg = (s: Signal) => `<svg viewBox="${SIGNAL_VIEWBOX}" aria-hidden="true">${SIGNAL_SHAPES[s]}</svg>`;

/** a condition's chip: 충족 in the gauge's tone, 미충족 neutral, 확인 불가 dashed (never 미충족, A1) */
function triChip(status: Tri, tone: "risk" | "normal"): string {
  if (status === "unknown") return `<span class="chip unknown" data-viz="chip">${markSvg("unknown")}${TRI_WORD.unknown}</span>`;
  if (status === "met") {
    const [bg, ink] = tone === "risk" ? [FA3.chipRisk, FA3.chipRiskInk] : [FA3.chipNormal, FA3.chipNormalInk];
    return `<span class="chip" style="background:${bg};color:${ink}" data-viz="chip">${markSvg("risk")}${TRI_WORD.met}</span>`;
  }
  return `<span class="chip" style="background:${FA3.chipUnknown};color:${FA3.ink3}" data-viz="chip">${markSvg("normal")}${TRI_WORD.unmet}</span>`;
}

/** a gauge with its name, count and unknowns: on one row (the signal board), or with a head row over the cells (the
 * gauges slide's narrow column) */
function gaugeBlock(kind: GaugeKind, g: { met: number; unknown: number; of: number }, mode: "row" | "stack"): string {
  const svg = gaugeSvg(kind, g, DECK_BOARD).svg;
  const unk = g.unknown ? `<span class="unk t-foot">${esc(TRI_WORD.unknown)} ${g.unknown}개</span>` : "";
  const name = `<span class="name t-body">${{ escape: "악화 신호", severe: "심각 신호", recovery: "회복 신호" }[kind]}</span>`;
  const count = `<span class="count">${g.met}/${g.of}</span>`;
  const viz = `<div class="viz" data-viz="gauge">${svg}</div>`;
  const label = ` data-gauge="${kind}" aria-label="${esc(gaugeText(kind, g))}"`;
  return mode === "row" ? `<div class="gauge row"${label}>${name}${viz}${count}${unk}</div>` : `<div class="gauge"${label}><div class="h">${name}${unk}${count}</div>${viz}</div>`;
}

/** a gauges value cell's column: 176 px, wider for a piece that needs it, never past what leaves the rule room */
/**
 * A next line breaks only between its clauses — after ": " and ", " (DD 1719 1) — never inside one: the card is narrow,
 * and "심각 / 신호 1개 덜" would break the gauge's name. A clause keeps its comma.
 */
export function nextLineHtml(line: string): string {
  const i = line.indexOf(": ");
  const head = i < 0 ? [] : [line.slice(0, i + 1)];
  const body = (i < 0 ? line : line.slice(i + 2)).split(", ");
  const parts = [...head, ...body.map((c, k) => (k < body.length - 1 ? `${c},` : c))];
  return parts.map((p) => `<span class="tie">${esc(p)}</span>`).join(" ");
}

export const VAL_MIN = 176;
export const VAL_MAX = 300;
/**
 * DD 1606: a number (its unit with it) and the 이상|이하|미만|초과 right after it read as one — 3.5%p 이상, 25만 건 이상,
 * 2곳 이상 — so the spaces between them do not break (a no-break space); 상단 이하 has no number and keeps its space
 */
export const tieBounds = (line: string): string =>
  line.replace(/(\d[\d.,]*(?:%p|%|만|곳)?)( 건)? (이상|이하|미만|초과)(?![가-힣])/g, (_m, n: string, unit: string | undefined, b: string) => `${n}${unit ? "\u00a0건" : ""}\u00a0${b}`);

/**
 * DD 1419, 1455: a row of two conditions joined by ", 또는 " breaks only before 또는 — each half its own inline box (style.ts
 * .half): one line when the whole fits, else 또는 starts a line; a half wider than the column folds inside its box, and
 * the column's pretty keeps a last line from being one word
 */
export function ruleHtml(raw: string): string {
  const line = tieBounds(raw);
  const at = line.indexOf(", 또는 ");
  if (at < 0) return esc(line);
  return `<span class="half">${esc(line.slice(0, at + 1))}</span> <span class="half">${esc(line.slice(at + 2))}</span>`;
}

/** a value's pieces, each kept whole: "3.92%p ·" and "6개월 최저보다 +0.77%p" (the dot stays with the piece before it) */
export function valuePieces(v: string): string[] {
  // an empty value (an unknown condition with nothing known, DD 2236) is an empty cell, not an empty piece
  if (!v) return [];
  const ps = v.split(" · ");
  return ps.map((p, i) => (i < ps.length - 1 ? `${p} ·` : p));
}

/** a stage as the 투자 screen says it: 탈출 2단계 with its name beside, and the pending line under it (DD 0426 §1) */
function stageHead(h: DeckStageHead, which: "escape" | "recovery"): string {
  const name = h.name ? ` <span class="sb-sname">${esc(h.name)}</span>` : "";
  return `<div class="sb-stage" data-stage="${which}">${esc(h.text)}${name}</div>${h.pending ? `<p class="sb-pend t-body">${esc(h.pending)}</p>` : ""}`;
}

/** the roe-pbr methods as horizontal bars, with its axis, unit, as of and source (FA4 #8) */
export function methodBars(methods: readonly { name: string; value: number }[], o: { width: number; height: number; unit: string; digits: number; caption: string }): string {
  const { width: W, height: H } = o;
  const T = 15;
  const L = Math.min(240, Math.max(...methods.map((m) => labelEm(m.name) * 17)) + 18);
  const vals = methods.map((m) => m.value);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals);
  const ticks = niceTicks(lo, hi === lo ? lo + 1 : hi, 5);
  const t0 = Math.min(lo, ticks[0]!);
  const t1 = Math.max(hi, ticks.at(-1)!);
  const valW = Math.max(...methods.map((m) => labelEm(num(m.value, o.digits)) * 17)) + 12;
  const x0 = L;
  const x1 = W - valW;
  const x = (v: number) => x0 + ((v - t0) / (t1 - t0)) * (x1 - x0);
  const top = 40;
  const bottom = H - 34;
  const slot = (bottom - top) / methods.length;
  const bh = Math.min(46, slot * 0.56);
  const s: string[] = [];
  const tx = (px: number, py: number, str: string, size: number, color: string, extra = "") =>
    `<text x="${px.toFixed(1)}" y="${(py + size * 0.35).toFixed(1)}" font-size="${size}" fill="${color}"${extra}>${esc(str)}</text>`;
  s.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" style="font-family:${DECK_BOARD.font};font-variant-numeric:tabular-nums">`);
  s.push(tx(0, 10, o.caption, T, FA3.foot, ' data-role="caption"'));
  for (const t of ticks) {
    s.push(`<line x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="${top - 8}" y2="${bottom}" stroke="${FA3.rule2}" stroke-width="1" data-role="grid"/>`);
    s.push(tx(x(t), bottom + 18, num(t, Number.isInteger(t) ? 0 : 1), T, FA3.foot, ' text-anchor="middle" data-role="tick"'));
  }
  s.push(`<line x1="${x(0).toFixed(1)}" x2="${x(0).toFixed(1)}" y1="${top - 8}" y2="${bottom}" stroke="${FA3.mute2}" stroke-width="1.5" data-role="zero"/>`);
  methods.forEach((m, i) => {
    const cy = top + slot * (i + 0.5);
    const a = x(Math.min(0, m.value));
    const b = x(Math.max(0, m.value));
    s.push(tx(0, cy, m.name, 17, FA3.ink, ' font-weight="700" data-role="label"'));
    s.push(`<rect x="${a.toFixed(1)}" y="${(cy - bh / 2).toFixed(1)}" width="${Math.max(1, b - a).toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${FA3.ink}" data-role="bar"/>`);
    s.push(tx(b + 8, cy, num(m.value, o.digits), 17, FA3.ink, ' font-weight="800" data-role="value"'));
  });
  s.push("</svg>");
  return s.join("");
}

function figureCell(c: Ctx, cell: string): { html: string; figure: boolean } {
  const m = /^\{([A-Za-z0-9_.:-]{1,40})\}$/.exec(cell.trim());
  if (m) {
    const f = c.useFigure(m[1]!);
    if (f) {
      const conf = c.conflict(f);
      return { html: `<span class="fig">${esc(figureText(f))}</span>${conf ? `<span class="conf">${esc(conf)}</span>` : ""}`, figure: true };
    }
  }
  return { html: c.t(cell), figure: false };
}

/**
 * DD 2021 (1729 G): a two-column table (a name and its value) takes six of the twelve columns, at the left, and eight
 * when its widest pair does not fit six (cells at 18 px, heads at 15 px, 28 px of padding a cell); any other table spans
 * the page. DD 2208 (1729 H): an appendix left with two columns once its 출처 column is gone does the same, at its own
 * sizes (cells at 17 px, 24 px of padding a cell); with its 출처 column it spans the page. DD 2320: a pair wider than
 * eight spans the page too — held at 760 its cells fold (and an appendix's shared line went past the body)
 */
function tableWidth(c: Ctx, s: TableSlide, srcCol: boolean): number | null {
  if (s.columns.length !== 2 || srcCol) return null;
  const [cellPx, pad] = s.kind === "appendix" ? [17, 24] : [18, 28];
  // a cell as drawn: fill gives a bare {id} its figure's text ({amp_a} → 약 ±1.5%(추정)), as the table shows it
  const plain = (cell: string) => fill(cell, c.data.figures, c.words).plain;
  // team-lead 2157 2: a figure whose sources disagree draws 다른 출처 … under its value (.tbl .conf, a block at 15 px)
  const conf = (cell: string) => {
    const m = /^\{([A-Za-z0-9_.:-]{1,40})\}$/.exec(cell.trim());
    const f = m ? c.data.figures[m[1]!] : undefined;
    return f ? c.conflict(f) : "";
  };
  const cellW = (cell: string) => Math.max(textW(plain(cell), cellPx), conf(cell) ? textW(conf(cell), 15) : 0);
  const pair = (w: (key: string) => number) => s.columns.reduce((n, col) => n + w(col.key) + pad, 0);
  const head = s.columns.reduce((n, col) => n + textW(`${col.label}${col.unit ? ` (${col.unit})` : ""}`, 15) + pad, 0);
  const widest = Math.max(head, ...s.rows.map((r) => pair((k) => cellW(String(r[k] ?? "")))));
  return widest > span(8) ? null : widest > span(6) ? span(8) : span(6);
}

/** an appendix row's sources, each as 이름 · 등급 (FA7) */
function rowSources(c: Ctx, r: Record<string, string>): string {
  const refs = Object.values(r).flatMap((v) => [...String(v).matchAll(REF_RE)].map((m) => m[1]!));
  const names = [...new Set(refs.map((id) => c.data.figures[id]).filter(Boolean).map((f) => `${c.srcName(f!.source)} · ${c.data.sources[f!.source]?.grade ?? ""}`))];
  return names.join(", ") || "—";
}

function table(c: Ctx, s: TableSlide): string {
  const apx = s.kind === "appendix";
  // DD 1729 H, 2208: the appendix names each row's sources in its own column (FA7), unless every row (two or more) names
  // the same source and grade: then one line under the table says them for all (the footer names the source, not its grade).
  // The line takes 31.5 px; a full appendix (ten rows) has no room for it and keeps the column
  const srcs = apx ? s.rows.map((r) => rowSources(c, r)) : [];
  const shared = apx && srcs.length > 1 && srcs.length < APPENDIX_ROWS && srcs[0] !== "—" && srcs.every((x) => x === srcs[0]) ? srcs[0]! : null;
  const srcCol = apx && !shared;
  const cols = s.columns;
  const head = cols.map((col) => `<th class="${col.align === "right" ? "r" : ""}">${c.t(col.label)}${col.unit ? ` (${esc(col.unit)})` : ""}</th>`).join("");
  const rows = s.rows.map((r, i) => {
    const tds = cols.map((col) => {
      const cell = figureCell(c, String(r[col.key] ?? ""));
      const right = col.align === "right" || (col.align == null && cell.figure);
      return `<td class="t-table${right ? " r" : ""}">${cell.html}</td>`;
    });
    if (srcCol) tds.push(`<td class="t-table src">${esc(srcs[i]!)}</td>`);
    return `<tr${s.highlightRow === i ? ' class="hi"' : ""}>${tds.join("")}</tr>`;
  });
  const w = tableWidth(c, s, srcCol);
  return `<table class="tbl${apx ? " apx" : ""}"${w ? ` style="width:${w}px"` : ""}><thead><tr>${head}${srcCol ? "<th>출처</th>" : ""}</tr></thead><tbody>${rows.join("")}</tbody></table>${shared ? `<p class="apx-src">모든 행: ${esc(shared)}</p>` : ""}`;
}

// ---- deck-4a (DD 1734 2–5, DD 1814 B, C)

/** DD 1734 3, DD 1955 1: the kinds that may close on a takeaway band, 1152 × 64 at the body's foot (the body is 80
 * shorter); not flows (its five criteria fill the body) nor the market table */
export const TAKEAWAY_KINDS = ["stat-cards", "numbers3", "line-threshold", "table"] as const;
export const BODY_H = 416;
export const TAKEAWAY_CUT = 80;
const takeawayOf = (s: Slide): Takeaway | undefined => ((TAKEAWAY_KINDS as readonly string[]).includes(s.kind) ? (s as { takeaway?: Takeaway }).takeaway : undefined);
const bodyH = (s: Slide) => (takeawayOf(s)?.text ? BODY_H - TAKEAWAY_CUT : BODY_H);

/** the band: the text, its last piece (em) in blue 800 when the text ends with it (DD 1734 3) */
function takeawayHtml(c: Ctx, t: Takeaway | undefined): string {
  if (!t?.text) return "";
  const em = t.em && t.text.endsWith(t.em) ? t.em : "";
  return `<div class="tk" data-role="takeaway"><p>${c.t(t.text.slice(0, t.text.length - em.length))}${em ? `<em>${c.t(em)}</em>` : ""}</p></div>`;
}

/** an icon (DD 1734 4): the picture as a data URL, empty for an id with no file */
function iconImg(id: string | null | undefined, size: number): string {
  const src = iconSrc(id);
  return src ? `<img class="icon" src="${src}" width="${size}" height="${size}" alt="" data-viz="icon" data-icon="${esc(id!)}">` : "";
}

/** a figure's main text cut into its number and the unit after it: 3.92%p → 3.92 · %p; 25.0% 아래 → 25.0 · % 아래 */
export function splitUnit(main: string): [string, string] {
  const m = /^([+\-−±]?[\d,.]+)(.*)$/.exec(main);
  return m ? [m[1]!, m[2]!] : [main, ""];
}

/**
 * A big card's bar as the data gave it (DD 1814 B2: data.ts decides whether there is one, its max and its ticks): the fill
 * and each tick as a share of max, two ticks at most. None under a value below 0 — a bar from 0 would draw it falsely.
 */
export function barShares(f: DeckFigure): { fill: number; ticks: number[] } | null {
  const b = f.bar;
  const v = f.value;
  if (!b || v == null || !Number.isFinite(v) || v < 0 || !(b.max > 0)) return null;
  const pc = (x: number) => Math.max(0, Math.min(100, (x / b.max) * 100));
  return { fill: pc(v), ticks: b.ticks.filter((t) => t >= 0 && t <= b.max).slice(0, 2).map(pc) };
}

function barHtml(b: NonNullable<ReturnType<typeof barShares>>): string {
  return `<div class="bar" data-role="bar"><div class="fill" style="width:${b.fill.toFixed(1)}%"></div>${b.ticks.map((t) => `<i class="tick" style="left:${t.toFixed(1)}%"></i>`).join("")}</div>`;
}

/** a tick's value as the deck writes its line: the threshold figure's own text when one has that value, else in the figure's format */
function lineText(d: DeckData, ref: string, f: DeckFigure, value: number): string {
  const th = Object.values(d.figures).find((x) => x.of === ref && x.role === "threshold" && x.value === value);
  return figureText(th ?? { ...f, value, estimate: undefined, conflict: undefined });
}

/** a stat card: the big one with its icon, or a small one (DD 1734 2). The number is ink, red only when its reading is a
 * risk (never by its sign, principle 3) */
function statCard(c: Ctx, card: { ref: string; line: string }, size: "big" | "small"): string {
  const f = c.useFigure(card.ref);
  const icon = size === "big" ? iconImg(f?.icon, 120) : "";
  const p = f ? figureParts(f) : null;
  const [n, unit] = p ? splitUnit(p.main) : ["", ""];
  const num = `<div class="v${f?.risk ? " risk" : ""}">${p?.pre ? `<span class="u">${esc(p.pre.trim())}</span>` : ""}${esc(n)}${unit ? `<span class="u">${esc(unit)}</span>` : ""}${p?.post ? `<span class="u">${esc(p.post)}</span>` : ""}</div>`;
  const bar = f ? barShares(f) : null;
  const lines = bar && f?.bar ? f.bar.ticks.filter((t) => t >= 0 && t <= f.bar!.max).slice(0, 2).map((t) => lineText(c.data, card.ref, f, t)) : [];
  const grey = [lines.length ? `임계 ${lines.join(" · ")}` : "", f ? c.figureBasis(f) : ""].filter(Boolean).join(" · ");
  const side = `${bar ? barHtml(bar) : ""}<p class="g t-foot">${esc(grey)}</p>`;
  return `<div class="stc-c ${size}${icon ? "" : " no-icon"}" data-ref="${esc(card.ref)}">${icon}<p class="q">${c.t(card.line)}</p>${num}<div class="side">${side}</div></div>`;
}

/** a chart's unit word, from the figure's format (FA4-8: the caption starts 단위 …) */
function unitWord(f: DeckFigure | null): string {
  if (!f) return "값";
  return { usd: "달러", krw: "원", index: "포인트", rate: "%", pct: "%", pp: "%p", spread: "%p", count: f.unit ?? "건", multiple: "배", pm: "%", gap: "%" }[f.format];
}

/** 11월 27일 */
const monthDay = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;

function seriesChart(c: Ctx, ref: string, width: number, height: number): { html: string; ok: boolean } {
  const sr = c.data.series?.[ref];
  if (!sr) return { html: "", ok: false };
  c.sources.add(sr.source);
  const f = c.useFigure(ref);
  const step = (() => {
    const vs = sr.points.map((p) => Math.abs(p[1]));
    const m = Math.max(0, ...vs);
    return m >= 100 ? 0 : m >= 10 ? 1 : 2;
  })();
  const ch = thresholdChart({
    points: sr.points,
    lines: sr.lines,
    width,
    height,
    caption: `단위 ${unitWord(f)} · ${monthDay(sr.asOf.slice(0, 10))} 기준 · ${c.srcName(sr.source)}`,
    endLabel: f ? figureText(f) : num(sr.points.at(-1)?.[1] ?? NaN, step),
    digits: step,
  });
  return { html: `<div class="viz" data-viz="chart" data-issues="${ch.issues.length}" data-ref="${esc(ref)}">${ch.svg}</div>`, ok: true };
}

/** line-threshold (DD 1734 5, DD 1814 C2): one panel — the chart at the left 760, the number and note at the right 368;
 * two — half each, the name over its chart and the note under it */
function lineThreshold(c: Ctx, s: LineThresholdSlide, h: number): string {
  if (s.panels.length > 1) {
    const ph = h - 100;
    return `<div class="lt2">${s.panels
      .map((p) => {
        const f = c.useFigure(p.ref);
        return `<div class="ltp"><div class="tt">${esc(f?.name ?? "")}</div>${seriesChart(c, p.ref, span(6), ph).html}<p class="note t-body">${c.t(p.note)}</p></div>`;
      })
      .join("")}</div>`;
  }
  const p = s.panels[0]!;
  const sr = c.data.series?.[p.ref];
  const f = c.useFigure(p.ref);
  return `<div class="lt-l">${seriesChart(c, p.ref, span(8), h).html}</div><div class="lt-r"><div class="cap">${esc(f?.name ?? "")}</div><div class="num${f?.risk ? " risk" : ""}">${bigFigure(f)}</div>${sr?.path ? `<p class="path">${esc(sr.path)}</p>` : ""}${sr?.gap ? `<p class="aux">${esc(sr.gap)}</p>` : ""}<p class="note t-body">${c.t(p.note)}</p></div>`;
}

/** market-table (DD 1734 5): two columns of five rows — 지표, 값, 전일 대비 (its sign as text, no colour), the 60-day line,
 * 기준일·출처 */
function marketTable(c: Ctx): string {
  const rows = c.data.market?.rows ?? [];
  for (const r of rows) if (r.source) c.sources.add(r.source);
  const half = Math.ceil(rows.length / 2);
  const col = (rs: typeof rows) =>
    `<table class="mt"><colgroup><col style="width:118px"><col style="width:104px"><col style="width:86px"><col style="width:132px"><col></colgroup><thead><tr><th>지표</th><th class="r">값</th><th class="r">전일 대비</th><th>60거래일</th><th>기준일·출처</th></tr></thead><tbody>${rs
      .map(
        (r) =>
          `<tr data-row="${esc(r.id)}"><td class="t-table nm">${esc(r.name)}</td><td class="t-table r v"><span class="fig">${esc(r.value ?? UNKNOWN_TEXT)}</span></td><td class="t-table r ch"><span class="fig">${esc(r.change ?? "—")}</span></td><td class="sp"><div class="viz" data-viz="spark">${sparkSvg(r.spark)}</div></td><td class="t-foot bs">${r.asOf ? `<span class="nw">${esc(shortDay(r.asOf.slice(0, 10)))}</span> ` : ""}<span class="nw">${esc(r.source ? c.srcName(r.source) : "—")}</span></td></tr>`,
      )
      .join("")}</tbody></table>`;
  return `<div class="mtw">${col(rows.slice(0, half))}${col(rows.slice(half))}</div>`;
}

/** the hero's stage row (DD 1734 1, DD 1814 B4): 탈출, 회복 and, when code gave one, 시나리오 — two cells without it */
function heroStages(c: Ctx): string {
  const st = c.data.stages;
  if (!st) return "";
  st.sources.forEach((x) => c.sources.add(x));
  // a value that would take two lines at 40 px (C 2023년 10월형 상승 전환) is drawn at 28 px, so the row keeps one line
  const cell = (label: string, which: string, h: DeckStageHead) => {
    const one = textW(h.text, 40) + (h.name ? textW(` ${h.name}`, 24) : 0) <= span(4);
    return `<div class="hs-c" data-stage="${which}"><div class="hs-l">${label}</div><div class="hs-v${one ? "" : " sm"}">${esc(h.text)}${h.name ? ` <span class="hs-n">${esc(h.name)}</span>` : ""}</div>${h.pending ? `<p class="hs-p t-foot">${esc(h.pending)}</p>` : ""}</div>`;
  };
  const cells = [cell("탈출 단계", "escape", st.escape.head), cell("회복 단계", "recovery", st.recovery.head), st.scenario ? cell("시나리오", "scenario", { text: st.scenario }) : ""];
  return `<div class="hs">${cells.join("")}</div>`;
}

/** each kind's body (DD 1935 §5-2) */
function body(c: Ctx, s: DeckPage, n: number): string {
  const d = c.data;
  switch (s.kind) {
    case "stat-cards": {
      const [big, ...small] = (s as StatCardsSlide).cards;
      return `<div class="stc">${big ? statCard(c, big, "big") : ""}<div class="stc-r">${small.map((x) => statCard(c, x, "small")).join("")}</div></div>`;
    }
    case "line-threshold":
      return lineThreshold(c, s, bodyH(s));
    case "market-table":
      return marketTable(c);
    case "divider":
      return "";
    case "hero":
      return "";
    case "numbers3":
      return `<div class="n3">${s.items
        .map((it) => {
          const f = c.useFigure(it.ref);
          const main = f ? figureParts(f).main : "";
          const sub = textW(main, 66) > span(4) ? " sub" : "";
          const conf = f ? c.conflict(f) : "";
          return `<div class="n3c" data-ref="${esc(it.ref)}"><div class="num${sub}">${bigFigure(f)}</div><div class="label t-body">${c.t(it.label?.trim() ? it.label : (f?.name ?? ""))}</div><div class="note t-body">${c.t(it.note)}</div><div class="src t-foot">${esc(f ? c.figureBasis(f) : "")}${conf ? ` · ${esc(conf)}` : ""}</div></div>`;
        })
        .join("")}</div>`;
    case "signal-board": {
      const st = d.stages!;
      st.sources.forEach((x) => c.sources.add(x));
      const moved = st.moved ? `<div class="sb-moved t-body"><mark class="hl">${esc(st.moved)}</mark></div>` : "";
      return `<div class="sb-l">${stageHead(st.escape.head, "escape")}${moved}${stageHead(st.recovery.head, "recovery")}${st.scenario ? `<div class="sb-name t-body">시나리오</div><div class="sb-scen">${esc(st.scenario)}</div>` : ""}</div><div class="sb-r">${gaugeBlock("escape", st.escape.gauges.a, "row")}${gaugeBlock("severe", st.escape.gauges.d, "row")}${gaugeBlock("recovery", st.recovery.gauge, "row")}<p class="sb-note t-body">${c.t(s.note)}</p></div>`;
    }
    case "gauges": {
      const st = d.stages!;
      st.sources.forEach((x) => c.sources.add(x));
      const list = st.conditions[s.focus];
      const tone = s.focus === "recovery" ? "normal" : "risk";
      // DD 1704 4: a value breaks only after its " · ", never inside a piece; the column is as wide as its widest piece
      const valW = Math.min(VAL_MAX, Math.max(VAL_MIN, Math.ceil(Math.max(0, ...list.flatMap((k) => valuePieces(k.value).map((p) => textW(p, 15)))) + 6)));
      const rows = list
        .map((k) => `<div class="cond" data-cond="${esc(k.id)}">${triChip(k.status, tone)}<span class="rule t-table">${ruleHtml(`${k.id} ${k.rule}`)}</span><span class="val t-table">${valuePieces(k.value).map((p) => `<span class="pc">${esc(p)}</span>`).join(" ")}</span></div>`)
        .join("");
      const next = s.focus === "recovery" ? st.next.recovery : st.next.escape;
      // DD 1704 2: the card's title is 다음 단계 (the line itself says 까지), and a null line is left out
      return `<div class="gg-list" style="--val:${valW}px">${rows}</div><div class="gg-side">${gaugeBlock("escape", st.escape.gauges.a, "stack")}${gaugeBlock("severe", st.escape.gauges.d, "stack")}${gaugeBlock("recovery", st.recovery.gauge, "stack")}<div class="card"><div class="t">다음 단계</div>${next ? `<p class="next t-body">${nextLineHtml(next)}</p>` : ""}<p class="note t-body">${c.t(s.note)}</p></div></div>`;
    }
    case "issue+capture": {
      const caps = presentCaptures(s, d)
        .map((cp) => {
          const a = d.captures[cp.assetId]!;
          // the time and the grade as one piece, so a narrow cell never leaves the grade alone on a line
          const meta = [esc(a.outlet), a.account ? esc(a.account) : "", `<span class="nw">${esc([kst(a.capturedAt), a.grade].filter(Boolean).join(" · "))}</span>`].filter(Boolean).join(" · ");
          return `<figure class="cap" data-capture="${esc(cp.assetId)}" style="margin:0"><div class="frame"><img src="${esc(a.src)}" width="${a.width}" height="${a.height}" alt="${esc(fill(cp.caption, d.figures, c.words).plain)}" data-viz="capture" data-url="${esc(a.url)}"></div><figcaption class="cc">${c.t(cp.caption)}</figcaption><div class="cm">${meta}</div></figure>`;
        })
        .join("");
      for (const cp of presentCaptures(s, d)) c.sources.add(`capture:${cp.assetId}`);
      const pts = s.points.map((p) => `<div class="pt card"><div class="lab"><span>${c.t(p.label)}</span><span>${esc(p.grade)}</span></div><p class="txt t-body">${c.t(p.text)}</p></div>`).join("");
      return `<div class="cap-l">${caps}</div><div class="cap-r">${pts}</div>`;
    }
    case "table":
    case "appendix":
      return table(c, s);
    case "grid11": {
      const g = d.core11!;
      g.sources.forEach((x) => c.sources.add(x));
      // an unknown cell keeps its name and basis; a value or as of that only says 확인 불가 / 자료 없음 is left out (DD 0301 1)
      const items = g.items.map((it) => (it.signal === "unknown" ? { ...it, value: unknownText(true, it.value), asOf: unknownText(true, it.asOf) } : it));
      const r = grid11Svg(items, DECK_BOARD);
      return `<div class="viz" data-viz="grid11" data-issues="${r.issues.length}">${r.svg}</div>`;
    }
    case "roe-pbr": {
      const v = d.valuation![s.company]!;
      v.sources.forEach((x) => c.sources.add(x));
      const hero = c.useFigure(v.heroRef);
      const chart = methodBars(v.methods, { width: span(7), height: 416, unit: v.unit, digits: v.digits, caption: `단위 ${v.unit} · ${v.asOf} · ${v.source}` });
      return `<div class="rp-l viz" data-viz="chart">${chart}</div><div class="rp-r"><div class="label t-body">${esc(v.heroLabel)}</div><div class="num">${bigFigure(hero)}</div><div class="src t-foot">${esc(hero ? c.figureBasis(hero) : "")}</div>${s.notes.map((x) => `<p class="note t-body">${c.t(x)}</p>`).join("")}</div>`;
    }
    case "flows": {
      const fl = d.flows![s.symbol]!;
      fl.sources.forEach((x) => c.sources.add(x));
      const notesH = s.notes.length ? 68 : 0;
      const ch = flowChart(fl.chart, DECK_BOARD, { ...DECK_FLOWS, height: 416 - notesH });
      const met = fl.criteria.filter((k) => k.status === "met").length;
      const crit = fl.criteria
        .map((k) => `<div class="cond"><div class="r">${triChip(k.status, "normal")}<span class="rule t-table">${esc(k.rule)}</span></div><span class="val t-table">${esc(unknownText(k.status === "unknown", k.value))}</span></div>`)
        .join("");
      return `<div class="fl-l viz" data-viz="chart" data-issues="${ch.issues.length}">${ch.svg}</div>${s.notes.length ? `<div class="fl-notes">${s.notes.map((x) => `<p class="t-body">${c.t(x)}</p>`).join("")}</div>` : ""}<div class="fl-r"><div class="t">${esc(fl.threshold.title)}</div><p class="formula t-body">${esc(fl.threshold.formula)}</p><p class="val t-body">${esc(fl.threshold.value)}</p><div class="d8"><div class="t">숏커버 5기준 · ${met}/${fl.criteria.length} ${TRI_WORD.met}</div>${crit}</div></div>`;
    }
    case "level-chart": {
      const lc = d.charts![s.symbol]!;
      lc.sources.forEach((x) => c.sources.add(x));
      const ch = levelChart(lc.input, DECK_THEME, DECK_CHART, { note: s.note });
      const right = DECK_CHART.width - ch.plot.x1;
      return `<div class="lc viz" data-viz="level-chart" data-plot="${ch.plot.y0},${ch.plot.y1}" data-issues="${ch.issues.length}">${ch.svg}<div class="lc-note" style="right:${right.toFixed(0)}px">${c.t(s.note)}</div></div>`;
    }
    case "scenarios":
      return `<div class="sc">${s.cols
        .map((col) => {
          const p = col.probRef ? c.useFigure(col.probRef) : null;
          const a = col.amplitudeRef ? c.useFigure(col.amplitudeRef) : null;
          return `<div class="card"><div class="name">${c.t(col.name)}</div>${p ? `<div class="prob">${bigFigure(p)}</div>` : ""}<div class="t">트리거</div>${col.triggers.map((t) => `<p class="trig t-body">${c.t(t)}</p>`).join("")}${a ? `<p class="amp t-body">진폭 ${esc(figureText(a))}</p>` : ""}</div>`;
        })
        .join("")}</div>`;
    case "timeline": {
      const ev = d.events!;
      ev.sources.forEach((x) => c.sources.add(x));
      const list = ev.list.map(({ amplitudeRef, ...e }) => {
        const a = amplitudeRef ? c.useFigure(amplitudeRef) : null;
        return { ...e, amplitude: a ? figureText(a) : null };
      });
      const t = timelineSvg({ events: list, summary: s.headline, asOf: ev.asOf, source: ev.source }, DECK_BOARD);
      return `<div class="viz" data-viz="timeline" data-issues="${t.issues.length}">${t.svg}</div>`;
    }
    case "risks": {
      const k = s.items.length;
      const cols = k === 4 ? 2 : 3;
      const rows = Math.ceil(k / cols);
      return `<div class="rk" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)">${s.items
        .map((it, i) => {
          const now = c.useFigure(it.ref);
          const th = c.useFigure(it.thresholdRef);
          const conf = now ? c.conflict(now) : "";
          return `<div class="rc"><div class="lab">반증 ${i + 1}</div><p class="txt t-body">${c.t(it.text)}</p><p class="now t-body">임계 <span class="fig">${esc(th ? figureText(th) : "")}</span> · 지금 <span class="fig">${esc(now ? figureText(now) : "")}</span>${conf ? `<span class="conf">${esc(conf)}</span>` : ""}</p></div>`;
        })
        .join("")}</div>`;
    }
    case "talk": {
      // DD 1051 2: what was not checked first; then a dashed cell a post (topic chip, the model's line as plain text — no
      // figure is filled in someone else's words —, X · the table's name · when · C, the time and the grade one piece)
      const posts = d.talk ?? {};
      const cells = s.rows
        .filter((r) => posts[r.id])
        .map((r) => {
          const p = posts[r.id]!;
          c.sources.add(`talk:${r.id}`);
          return `<div class="xt-r" data-talk="${esc(r.id)}"><span class="chip xt-c">${esc(p.topic)}</span><p class="xt-l t-body">${esc(r.line)}</p><div class="xt-m">X · ${esc(p.account)} · <span class="nw">${esc(kst(p.at))} · C</span></div></div>`;
        });
      return `<div class="xt-w"><p class="xt-h t-body">${esc(TALK_LEAD)}</p><div class="xt" style="grid-template-rows:repeat(${cells.length},minmax(0,1fr))">${cells.join("")}</div></div>`;
    }
    case "if-then":
      return `<table class="tbl"><colgroup><col style="width:38%"><col style="width:36%"><col style="width:26%"></colgroup><thead><tr><th>조건</th><th>그러면</th><th>근거</th></tr></thead><tbody>${s.rows
        .map((r) => `<tr><td class="t-table">${c.t(r.if)}</td><td class="t-table">${c.t(r.then)}</td><td class="t-table">${c.t(r.basis)}</td></tr>`)
        .join("")}</tbody></table>`;
    case "sources": {
      // each line starts with the name the footers use, so a footer's name is found here (DD 1509 1); captures too
      const all = used(c.spec, d);
      const line = (x: string): { grade: string; text: string } => {
        if (x.startsWith("capture:")) {
          const a = d.captures[x.slice(8)]!;
          return { grade: a.grade, text: [a.outlet, a.account, `캡처 ${kst(a.capturedAt)}`, a.url].filter(Boolean).join(" · ") };
        }
        // DD 1051 3: X · Reuters · 2026-12-01 23:10 · x.com/i/web/status/<id> (no title, no snippet, no handle)
        if (x.startsWith("talk:")) {
          const p = d.talk![x.slice(5)]!;
          return { grade: "C", text: ["X", p.account, kstStamp(p.at).slice(0, 16), talkLink(p.statusId)].join(" · ") };
        }
        const v = d.sources[x]!;
        return { grade: v.grade, text: [v.name, v.title, v.publisher, v.date, v.url].join(" · ") };
      };
      const lines = all.map(line);
      const groups = (["A", "B+", "B", "C"] as const)
        .map((g) => {
          const items = lines.filter((x) => x.grade === g);
          if (!items.length) return "";
          return `<div class="src-g"><h2>등급 ${g}</h2><ol>${items.map((x) => `<li>${esc(x.text)}</li>`).join("")}</ol></div>`;
        })
        .join("");
      return `<div class="src-cols">${groups}</div>`;
    }
    case "disclaimer":
      return "";
  }
  void n;
  return "";
}

/** every source the deck's pages use, in first-use order (the sources page lists them by grade) */
export function usedSources(spec: DeckPages, data: DeckData): string[] {
  return used(spec, data).filter((x) => !x.startsWith("capture:") && !x.startsWith("talk:"));
}

/** every source, capture ("capture:<id>") and X post ("talk:<id>") the deck's pages draw on, in the order they first appear */
function used(spec: DeckPages, data: DeckData): string[] {
  const seen = new Set<string>();
  for (const s of spec.slides) {
    if (s.kind === "sources" || s.kind === "disclaimer") continue;
    const c = new Ctx(spec, data);
    body(c, s, 0);
    if (s.kind !== "divider") renderTexts(c, s);
    for (const x of c.sources) if (x.startsWith("capture:") ? data.captures[x.slice(8)] : x.startsWith("talk:") ? data.talk?.[x.slice(5)] : data.sources[x]) seen.add(x);
  }
  return [...seen];
}

/** the kicker and headline (filled so their figures count as used) */
function renderTexts(c: Ctx, s: Slide): { kicker: string; headline: string } {
  return { kicker: c.t(s.kicker), headline: c.t(s.headline) };
}

/**
 * DD 1729 F: the snapshot's time takes its own word, so 기준 means only a value's day (FRED · A · 11/27 기준) and the last
 * slide says no 데이터 기준 (each value has its as of)
 */
export const STAMP_WORD = "판정";
/** the footer's left: 출처: FRED, CBOE, 토스증권 · 판정 2026-11-27 08:00 KST, cut to fit beside the page number */
function footLeft(c: Ctx, names: string[]): string {
  const basis = `${STAMP_WORD} ${kstStamp(c.data.asOf)}`;
  if (!names.length) return basis;
  const room = 1152 - 120;
  for (let k = names.length; k >= 1; k--) {
    const more = names.length - k;
    const line = `출처: ${names.slice(0, k).join(", ")}${more ? ` 외 ${more}곳` : ""} · ${basis}`;
    if (textW(line, 14) <= room || k === 1) return line;
  }
  return basis;
}

/** the highlight marked (and ringed on the cover); the word it sits in is tied to it, so a particle never starts the
 * next line on its own (방어를 준비할 때|예요): the ring is an inline-block, which opens a break at its sides */
function withHighlight(html: string, plainHighlight: string | undefined, ring: boolean): string {
  if (!plainHighlight) return html;
  const h = esc(plainHighlight);
  const at = html.indexOf(h);
  if (at < 0) return html;
  const inner = `<mark class="hl">${h}</mark>`;
  const before = html.slice(0, at);
  const after = html.slice(at + h.length);
  const lead = /[^\s>]*$/.exec(before)![0];
  const tail = /^[^\s<]*/.exec(after)![0];
  const marked = ring ? `<span class="ring" data-viz="hand-mark">${inner}</span>` : inner;
  const core = lead || tail ? `<span class="tie">${lead}${marked}${tail}</span>` : marked;
  return before.slice(0, before.length - lead.length) + core + after.slice(tail.length);
}

/**
 * deck-3c (team-lead 1852 (c), 1857): each drawn picture's text issues (a text cut to fit, wrapText's … form) by kind, read
 * from the page's data-issues; a level chart counts as a chart. No fail: the job logs the counts
 */
export function vizIssues(html: string): { grid11: number; timeline: number; chart: number } {
  const n = { grid11: 0, timeline: 0, chart: 0 };
  for (const m of html.matchAll(/data-viz="([a-z0-9-]+)"[^>]*?data-issues="(\d+)"/g)) {
    const k = m[1] === "level-chart" ? "chart" : m[1];
    if (k === "grid11" || k === "timeline" || k === "chart") n[k] += Number(m[2]);
  }
  return n;
}

export function renderSlide(spec: DeckPages, data: DeckData, s: DeckPage, n: number, total: number): string {
  const c = new Ctx(spec, data);
  const tabs =
    s.kind === "hero" || s.kind === "disclaimer" ? "" : `<nav class="tabs">${spec.sections.map((x) => `<span${x === s.section ? ' class="on"' : ""}>${esc(x)}</span>`).join("")}</nav>`;
  // DD 1734 0-5, DD 1814 B5: the edition at the head's right, the server's words
  const board = data.edition ? `<div class="board" data-role="board-name">${esc(data.edition)}</div>` : "";
  let main: string;
  if (s.kind === "hero") {
    const k = c.t(s.kicker);
    const h = withHighlight(c.t(s.headline), s.headline.includes(s.highlight ?? "\u0000") ? s.highlight : undefined, !!s.mark);
    const l = withHighlight(c.t(s.lead), !s.headline.includes(s.highlight ?? "\u0000") ? s.highlight : undefined, !!s.mark);
    // DD 1734 4: an icon at the lead's right (200 px), the lead 900 wide beside it
    const icon = iconImg(data.heroIcon, 200);
    main = `<div class="hero"><div class="k">${k}</div><h1>${h}</h1>${icon ? `<div class="lr"><p class="lead">${l}</p>${icon}</div>` : `<p class="lead">${l}</p>`}</div>${heroStages(c)}`;
  } else if (s.kind === "divider") {
    // DD 1734 5, DD 1814 B3: navy, the number in marker yellow, the title in paper, one line; its icon at the right
    main = `<div class="dv-box"><div class="dv-no">${esc(s.no)}</div><h2 class="dv-t">${esc(s.title)}</h2><p class="dv-l">${esc(s.line)}</p></div>${iconImg(s.icon, 240)}`;
  } else if (s.kind === "disclaimer") {
    const t = renderTexts(c, s);
    main = `<div class="kicker">${t.kicker}</div><h2 class="headline">${t.headline}</h2><div class="dc"><p data-role="disclaimer">${esc(DISCLAIMER)}</p>${s.playbook ? `<p data-role="disclaimer-playbook">${esc(DISCLAIMER_PLAYBOOK)}</p>` : ""}<p class="when">생성 ${esc(kstStamp(data.generatedAt))} · ${STAMP_WORD} ${esc(kstStamp(data.asOf))}</p></div>`;
  } else {
    const t = renderTexts(c, s);
    const tk = takeawayHtml(c, takeawayOf(s));
    main = `<div class="kicker">${t.kicker}</div><h2 class="headline">${t.headline}</h2><div class="body"${tk ? ` style="height:${bodyH(s)}px"` : ""}>${body(c, s, n)}</div>${tk}`;
  }
  // a capture is named by its outlet; two captures from one outlet name it once; X posts by their search, once (DD 1051 2)
  const names = [...new Set([...c.sources].map((x) => (x.startsWith("capture:") ? (data.captures[x.slice(8)]?.outlet ?? x.slice(8)) : x.startsWith("talk:") ? TALK_SOURCE : c.srcName(x))))];
  const left = s.kind === "disclaimer" ? FONT_LICENCE : footLeft(c, [...new Set(names)]);
  const foot = `<footer class="foot"><span class="l" data-role="foot-left">${esc(left)}</span><span class="r" data-role="page-no">${n} / ${total}</span></footer>`;
  return narrowDots(`<section class="page" data-n="${n}" data-kind="${s.kind}">${tabs}${board}${main}${foot}</section>`);
}

export function renderDeck(spec: DeckPages, data: DeckData, opts: RenderOptions = {}): string {
  const total = spec.slides.length;
  const pages = spec.slides.map((s, i) => renderSlide(spec, data, s, i + 1, total)).join("\n");
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>${esc(data.title)}</title>
<style>${deckCss(opts.fontSrc ?? LOCAL_FONT_SRC)}</style></head>
<body>
${pages}
</body></html>
`;
}
