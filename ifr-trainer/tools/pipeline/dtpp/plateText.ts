import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** The text layer of a one-page FAA chart: every string in drawing order, separated by "|". Rotated text is often split into single characters. */
export async function extractPlateText(pdf: Uint8Array): Promise<string> {
  const task = getDocument({ data: new Uint8Array(pdf), verbosity: 0 });
  try {
    const document = await task.promise;
    if (document.numPages !== 1) throw new Error(`expected a one-page chart, found ${document.numPages} pages`);
    const { items } = await (await document.getPage(1)).getTextContent();
    const strings = items.flatMap((i) => ("str" in i && i.str.trim() !== "" ? [i.str.trim().replaceAll("|", " ")] : []));
    if (strings.length === 0) throw new Error("the chart has no text layer");
    return strings.join("|");
  } finally {
    await task.destroy();
  }
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * True if the chart's text layer contains `text` as a whole number or word, not as part of a longer one. Rotated
 * strings arrive in pieces ("2|50|0", "1|m|i|n"), so separators are also allowed inside it, and spaces may be missing.
 */
export function isPrinted(plate: string, text: string): boolean {
  const pieces = [...text].map((c) => (c === " " ? " ?" : escape(c)));
  return new RegExp(`(?<![\\w.])${pieces.join("\\|?")}(?!\\w|\\.\\d)`).test(plate);
}
