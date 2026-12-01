/**
 * deck-4a-2 (agent-runtime 1800 2-5, DD 1814 B3, MF 1938 5): the dividers — the server's own pages, before the deck's
 * first issue+capture and its first level-chart, two at most, numbered 01 and 02 in the deck's order. The model never
 * writes one, and none is counted (24–30 slides, FA4-7, the kinds): they are put in after the checks, on the way to the
 * renderer. A divider lights the tab of the slide after it.
 */
import { DIVIDER_ICONS, DIVIDER_ISSUE, DIVIDER_LEVEL_LINE, levelDividerTitle } from "./icons";
import type { DeckPage, DividerSlide, Slide } from "./types";

/** the slides with a divider before the first issue+capture and the first level-chart */
export function withDividers(slides: readonly Slide[]): DeckPage[] {
  const issue = slides.findIndex((s) => s.kind === "issue+capture");
  const level = slides.findIndex((s) => s.kind === "level-chart");
  const symbols = slides.flatMap((s) => (s.kind === "level-chart" ? [String(s.symbol ?? "")] : []));
  const before = new Map<number, Omit<DividerSlide, "no" | "section">>();
  if (issue >= 0) before.set(issue, { kind: "divider", title: DIVIDER_ISSUE.title, line: DIVIDER_ISSUE.line, icon: DIVIDER_ICONS.issue });
  if (level >= 0) before.set(level, { kind: "divider", title: levelDividerTitle([...new Set(symbols)]), line: DIVIDER_LEVEL_LINE, icon: DIVIDER_ICONS.level });
  const out: DeckPage[] = [];
  let no = 0;
  slides.forEach((s, i) => {
    const d = before.get(i);
    if (d) out.push({ ...d, no: String(++no).padStart(2, "0"), ...(s.section ? { section: s.section } : {}) });
    out.push(s);
  });
  return out;
}
