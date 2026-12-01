/**
 * deck-4a (agent-runtime 1800, DD 1734 4, DD 1814 A·C3): the 3D icons a deck may draw and which one goes where. The code
 * chooses, never the model: a big card's by its figure id, hero's by the escape stage, a divider's by what follows it.
 * The 32 pictures are the lead's set (DD 1823 OK, 384 px); where they live in the repo is MF's (4a-3). An id off the
 * table draws no icon. No icon says up or down (DD 1734: no rocket, no arrow; candles and line-card are level).
 */
import type { EscapeStage } from "@pickle/quant";

export const DECK_ICONS = [
  "chip",
  "rate",
  "usd-krw",
  "yen",
  "shield",
  "shield-alert",
  "telescope",
  "bell",
  "newspaper",
  "bank",
  "calendar",
  "oil",
  "thermometer",
  "gauge",
  "magnifier",
  "balance",
  "hourglass",
  "factory",
  "price-tag",
  "briefcase",
  "globe",
  "container",
  "line-card",
  "candles",
  "target",
  "anchor",
  "stop",
  "coins-flow",
  "checklist",
  "compass",
  "documents",
  "link",
] as const;
export type DeckIcon = (typeof DECK_ICONS)[number];

/** a figure id → its icon (agent-runtime 1800 4); a symbol's figures go by their tail (soxl_stop, 005930_close) */
export const FIGURE_ICONS: Readonly<Record<string, DeckIcon>> = {
  vix: "thermometer",
  // DD 1955 2: 하이일드 is a reading on a dial (gauge); shield would say "safe" (DD 1814 C3's 괜찮다)
  hy: "gauge",
  hy_from_low: "gauge",
  ust10y: "rate",
  ust2y: "rate",
  fed_upper: "rate",
  spx: "line-card",
  spx_dev200: "line-card",
  kospi: "line-card",
  breadth: "line-card",
  usdkrw_1m: "usd-krw",
  yen_1m: "yen",
  core_cpi_mom: "price-tag",
  sahm: "briefcase",
  claims4w: "briefcase",
  unrate: "briefcase",
  nfci: "gauge",
  capex_below20: "factory",
  foreign_20d: "coins-flow",
  foreign_buy_run: "coins-flow",
  foreign_sell_run: "coins-flow",
};
const TAIL_ICONS: Readonly<Record<string, DeckIcon>> = { stop: "stop", close: "candles" };

/** the icon a big card of this figure draws, or null (the card closes up where the icon would be: MF) */
export function figureIcon(id: string, symbolPrefixes: readonly string[] = []): DeckIcon | null {
  if (FIGURE_ICONS[id]) return FIGURE_ICONS[id]!;
  for (const p of symbolPrefixes) if (id.startsWith(`${p}_`)) return TAIL_ICONS[id.slice(p.length + 1)] ?? null;
  return null;
}

/**
 * hero's icon (DD 1814 C3): shield-alert from 경계 (2) up, as far as the stage surely holds; telescope (지켜봄) at 관찰 (1).
 * The escape stages run 1–4, so shield (DD's 0) is drawn by no hero — its check reads 괜찮다
 */
export function heroIcon(escape: Pick<EscapeStage, "floor">): DeckIcon {
  return escape.floor >= 2 ? "shield-alert" : "telescope";
}

/** the dividers' icons (agent-runtime 1800 4): before the issues, before the levels */
export const DIVIDER_ICONS: Readonly<Record<"issue" | "level", DeckIcon>> = { issue: "newspaper", level: "candles" };

/** the dividers' words, the server's (DD 1814 B3): 01, 02 in the deck's order; a tab name is never a title (8 at most) */
export const DIVIDER_ISSUE = { title: "오늘의 이슈", line: "확인한 것과 아직 확인하지 못한 것을 나눠 적었어요." } as const;
export const DIVIDER_LEVEL_LINE = "정해 둔 가격 위에 이동평균과 매물대를 겹쳐 그렸어요. 가격은 바꾸지 않았어요.";

/** the level divider's title: the level-charts' symbols in the deck's order, three at most, then 외 N */
export function levelDividerTitle(symbols: readonly string[]): string {
  const shown = symbols.slice(0, 3).join(" · ");
  return symbols.length > 3 ? `${shown} 외 ${symbols.length - 3}` : shown;
}
