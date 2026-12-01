/**
 * deck-4 icons (DD 1734 4, DD 1814 A, DD 1823): the 32 clay icons as 384 × 384 PNGs with alpha, in
 * apps/server/assets/deck-icons/<id>.png. The renderer puts one into the page as a data URL, as it does a capture, so
 * the PDF and the archived page draw the same picture and neither reads a file later. Code picks the id (deck/icons.ts);
 * an id with no file draws nothing.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DECK_ICONS } from "./icons";

export const ICON_DIR = join(import.meta.dir, "../../assets/deck-icons");

const cache = new Map<string, string | null>();

/** the icon's data URL, or null for an id not in the list or a file that cannot be read */
export function iconSrc(id: string | null | undefined): string | null {
  if (!id || !(DECK_ICONS as readonly string[]).includes(id)) return null;
  if (!cache.has(id)) {
    try {
      cache.set(id, `data:image/png;base64,${readFileSync(join(ICON_DIR, `${id}.png`)).toString("base64")}`);
    } catch {
      cache.set(id, null);
    }
  }
  return cache.get(id)!;
}
