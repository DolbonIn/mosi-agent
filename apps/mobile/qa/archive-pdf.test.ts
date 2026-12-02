/**
 * 보관함's PDF sheet (DD 0451; screens-more 0445): the preview box is the PDF frame's from the first render, so the
 * sheet measured at the press is the sheet the PDF lands in. The placeholder sits in that box, said as a status; the
 * frame shares the box's one cell and fades in once drawn. A static render sees the first state only: the frame's
 * load, its fade, the 1 s fallback and the failed box are the probe's (scene 19p, both engines).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MediaView, type MediaFile } from "../src/screens/more/archive/MediaGrid";

const sheet = (a: MediaFile) => renderToStaticMarkup(createElement(MediaView, { a, api: { close() {}, setBusy() {} } }));
const file = (id: string, filename: string, mime: string): MediaFile => ({ id, filename, mime, url: `/api/attachments/${id}/raw`, threadId: null });
const css = readFileSync(join(import.meta.dir, "../src/screens/more/archive/archive.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (sel: string) => {
  const at = css.indexOf(`${sel} {`);
  return at < 0 ? null : css.slice(at + sel.length + 2, css.indexOf("}", at)).trim();
};

describe("보관함 PDF sheet", () => {
  test("a PDF: the box is the frame's from the first render, the placeholder in it said as a status, no frame yet", () => {
    const h = sheet(file("f_qa_pdf", "하늘 메모.pdf", "application/pdf"));
    expect(h).toContain('<div class="arc-media__preview is-pdf">');
    expect(h).toMatch(/<div class="arc-media__preview is-pdf"><div class="arc-media__none" role="status">.*?PDF를 불러오는 중이에요<\/span><\/div><\/div>/);
    expect(h).not.toContain("<iframe");
  });
  test("a picture, a text file and another file keep the plain box", () => {
    for (const [id, name, mime] of [["f_qa_img", "하늘.png", "image/png"], ["f_qa_txt", "하늘.txt", "text/plain"], ["f_qa_zip", "하늘.zip", "application/zip"]])
      expect(sheet(file(id, name, mime))).toContain('<div class="arc-media__preview">');
  });
  test("the box and the frame are one height (56vh) in one cell; the frame unseen until data-ready, then faded in by the fade token", () => {
    expect(rule(".arc-media__preview.is-pdf")).toBe("height: 56vh;");
    expect(rule(".arc-media__preview.is-pdf > *")).toBe("grid-area: 1 / 1;");
    const frame = rule(".arc-media__pdf") ?? "";
    expect(frame).toContain("height: 56vh;");
    expect(frame).toContain("opacity: 0;");
    expect(frame).toContain("transition: opacity var(--dur-fade) var(--ease-fade);");
    expect(rule(".arc-media__pdf[data-ready]")).toBe("opacity: 1;");
    // a PDF that failed: its words in InlineError's color, in the same box
    expect(rule(".arc-media__fail > span")).toBe("color: var(--danger);");
  });
});
