/** The level-chart slide's legend (DD 1455): the deck hands the chart its note, so the legend stays 24 px clear of it or
 * takes the row under the caption. The three samples, synthetic. */
import { describe, expect, test } from "bun:test";
import type { Slide } from "../src/deck";
import { renderSlide } from "../src/deck/render";
import { deckFixture, type FixtureKind } from "./deck-fixtures";

const SHORT = "손절선은 직전 저점 아래예요";
const LONG = "손절선까지 남은 거리와 20일선 아래로 내려간 기간을 함께 봐요";

describe("the level-chart slide's legend", () => {
  for (const kind of ["a", "b", "c"] as FixtureKind[]) {
    test(`fixture ${kind}: 20일 · 50일 · 200일 · VWAP · 매물대 on the caption row beside a short note, on the row under it beside a long one (≤ 40)`, () => {
      const { spec, data } = deckFixture(kind);
      const at = spec.slides.findIndex((s) => s.kind === "level-chart");
      expect(at).toBeGreaterThanOrEqual(0);
      const slide = (note: string) => renderSlide(spec, data, { ...spec.slides[at]!, note } as Slide, at + 1, spec.slides.length);
      const short = slide(SHORT);
      const words = short.match(/<g data-role="legend" data-row="1">(.*?)<\/g>/)?.[1]?.match(/>[^<]+<\/text>/g)?.map((t) => t.slice(1, -7));
      expect(words).toEqual(["20일", "50일", "200일", "VWAP", "매물대"]);
      expect(short).toContain(`>${SHORT}</div>`);
      expect(LONG.length).toBeLessThanOrEqual(40);
      expect(slide(LONG)).toContain('<g data-role="legend" data-row="2">');
    });
  }
});
