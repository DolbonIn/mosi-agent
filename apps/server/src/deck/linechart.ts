/**
 * deck-4a pictures drawn from DeckData.series and market (DD 1734 5, DD 1814 C1): the market table's 60-day sparkline and
 * the line-threshold chart. Both are SVG in FA3's colours only; the chart says its unit, as of and source in its own
 * caption (FA4-8), as every deck chart does.
 */
import { DECK_BOARD, labelEm, niceTicks, num, stack } from "@pickle/quant";
import { FA3 } from "./style";
import { esc } from "./text";

const f1 = (v: number) => v.toFixed(1);

/** a 60-day sparkline: ink 1.5 px, one dot on the last point (DD 1734 5) */
export function sparkSvg(values: readonly number[], width = 112, height = 24): string {
  const vs = values.filter((v) => Number.isFinite(v));
  if (vs.length < 2) return "";
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const pad = 3;
  const x = (i: number) => pad + (i / (vs.length - 1)) * (width - pad * 2);
  const y = (v: number) => (hi === lo ? height / 2 : pad + (1 - (v - lo) / (hi - lo)) * (height - pad * 2));
  const pts = vs.map((v, i) => `${f1(x(i))},${f1(y(v))}`).join(" ");
  const last = vs.length - 1;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${FA3.ink}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" data-role="spark"/><circle cx="${f1(x(last))}" cy="${f1(y(vs[last]!))}" r="2.5" fill="${FA3.ink}" data-role="end"/></svg>`;
}

export interface ThresholdChartInput {
  /** [YYYY-MM-DD, value], oldest first */
  points: readonly (readonly [string, number])[];
  /** the threshold lines, each with its label (3.5%p(A1)) */
  lines: readonly { value: number; label: string }[];
  width: number;
  height: number;
  /** the caption: 단위 %p · 11월 27일 기준 · FRED */
  caption: string;
  /** the last point's label (the figure as the deck writes it) */
  endLabel: string;
  /** the most decimals the axis numbers take (a step finer than that is widened; DD 0017 R11) */
  digits: number;
}

/** a date on the time axis: 6/1 within a year, 2025.6 over a longer span */
const dayLabel = (day: string, long: boolean) => (long ? `${day.slice(0, 4)}.${Number(day.slice(5, 7))}` : `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`);

/**
 * The line-threshold chart (DD 1734 5): the series as an ink line over a light grey area, each threshold a red dashed
 * line with its name at the right end, the last point a dot with its value. The right-hand labels are stacked so none
 * crosses another; `issues` counts the labels that could not keep their own line's height (moved more than a row).
 */
export function thresholdChart(o: ThresholdChartInput): { svg: string; issues: string[]; plot: { x0: number; x1: number; y0: number; y1: number } } {
  const { width: W, height: H } = o;
  const T = 15;
  const pts = o.points.filter((p) => Number.isFinite(p[1]));
  const issues: string[] = [];
  const vals = [...pts.map((p) => p[1]), ...o.lines.map((l) => l.value)];
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (!(hi > lo)) {
    lo -= 1;
    hi += 1;
  }
  const padV = (hi - lo) * 0.08;
  // the axis numbers are the ticks' values as they are (DD 0017 R11): 4.0 3.5 3.0, 30 25 20, 4.75 4.50; never rounded
  // to another value, never one number on two ticks. A step finer than the chart's digits is widened (four ticks at
  // most, then three, then two); a series too flat for two ticks inside them takes its step's own digits
  const decimals = (t: readonly number[]) => (String(Math.round((t.length > 1 ? t[1]! - t[0]! : 1) * 1e6) / 1e6).split(".")[1] ?? "").length;
  const ticks = [4, 3, 2].map((most) => niceTicks(lo - padV, hi + padV, most)).find((t) => t.length >= 2 && decimals(t) <= o.digits) ?? niceTicks(lo - padV, hi + padV, 4);
  const t0 = Math.min(lo - padV, ticks[0] ?? lo);
  const t1 = Math.max(hi + padV, ticks.at(-1) ?? hi);
  const stepDigits = decimals(ticks);
  const tickText = (t: number) => num(t, stepDigits);
  const L = Math.ceil(Math.max(0, ...ticks.map((t) => labelEm(tickText(t)) * T))) + 12;
  const R = Math.ceil(Math.max(labelEm(o.endLabel) * T, ...o.lines.map((l) => labelEm(l.label) * T))) + 16;
  const x0 = L;
  const x1 = W - R;
  const y0 = 36;
  const y1 = H - 30;
  const x = (i: number) => x0 + (pts.length > 1 ? i / (pts.length - 1) : 1) * (x1 - x0);
  const y = (v: number) => y0 + (1 - (v - t0) / (t1 - t0)) * (y1 - y0);
  const s: string[] = [];
  const tx = (px: number, py: number, str: string, color: string, extra = "") =>
    `<text x="${f1(px)}" y="${f1(py + T * 0.35)}" font-size="${T}" fill="${color}"${extra}>${esc(str)}</text>`;
  s.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" style="font-family:${DECK_BOARD.font};font-variant-numeric:tabular-nums">`);
  s.push(tx(0, 10, o.caption, FA3.foot, ' data-role="caption"'));
  for (const t of ticks) {
    s.push(`<line x1="${f1(x0)}" x2="${f1(x1)}" y1="${f1(y(t))}" y2="${f1(y(t))}" stroke="${FA3.rule2}" stroke-width="1" data-role="grid"/>`);
    s.push(tx(x0 - 8, y(t), tickText(t), FA3.foot, ` text-anchor="end" data-role="tick" data-v="${+t.toFixed(9)}"`));
  }
  if (pts.length > 1) {
    const line = pts.map((p, i) => `${f1(x(i))},${f1(y(p[1]))}`).join(" ");
    s.push(`<polygon points="${f1(x0)},${f1(y1)} ${line} ${f1(x(pts.length - 1))},${f1(y1)}" fill="${FA3.rule2}" fill-opacity="0.7" data-role="area"/>`);
    s.push(`<polyline points="${line}" fill="none" stroke="${FA3.ink}" stroke-width="2" stroke-linejoin="round" data-role="series"/>`);
    // the time axis: the first day, the middle one and the last
    const long = Date.parse(pts.at(-1)![0]) - Date.parse(pts[0]![0]) > 400 * 86_400_000;
    const mid = Math.floor((pts.length - 1) / 2);
    s.push(tx(x0, y1 + 18, dayLabel(pts[0]![0], long), FA3.foot, ' data-role="day"'));
    s.push(tx(x(mid), y1 + 18, dayLabel(pts[mid]![0], long), FA3.foot, ' text-anchor="middle" data-role="day"'));
    s.push(tx(x1, y1 + 18, dayLabel(pts.at(-1)![0], long), FA3.foot, ' text-anchor="end" data-role="day"'));
  }
  // the labels at the right: every line's name and the last value, stacked 18 px apart at least
  const labels = [
    ...o.lines.map((l) => ({ want: y(l.value), text: l.label, color: FA3.red, weight: 700, role: "threshold-label" })),
    ...(pts.length ? [{ want: y(pts.at(-1)![1]), text: o.endLabel, color: FA3.ink, weight: 800, role: "end-label" }] : []),
  ].sort((a, b) => a.want - b.want);
  const at = stack(
    labels.map((l) => l.want),
    18,
    y0,
    y1,
  );
  for (const l of o.lines) {
    s.push(`<line x1="${f1(x0)}" x2="${f1(x1)}" y1="${f1(y(l.value))}" y2="${f1(y(l.value))}" stroke="${FA3.red}" stroke-width="1.5" stroke-dasharray="6 5" data-role="threshold"/>`);
  }
  if (pts.length) s.push(`<circle cx="${f1(x(pts.length - 1))}" cy="${f1(y(pts.at(-1)![1]))}" r="4.5" fill="${FA3.ink}" data-role="end"/>`);
  labels.forEach((l, i) => {
    if (Math.abs(at[i]! - l.want) > 18) issues.push(`${l.text}: ${Math.round(at[i]! - l.want)}px`);
    s.push(tx(x1 + 8, at[i]!, l.text, l.color, ` font-weight="${l.weight}" data-role="${l.role}"`));
  });
  s.push("</svg>");
  return { svg: s.join(""), issues, plot: { x0, x1, y0, y1 } };
}
