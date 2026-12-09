// Skill Analysis Report PDFs: one A4 file of many students, the same as A3 booklets, or one student per file.
// Normal vector PDFs, greyscale only, never encrypted. Fonts: Sora + Hanken Grotesk (SIL OFL), Latin subset.
import { jsPDF } from "jspdf";
import { buildModel, type Model, type SarStudent } from "./model";
import { drawPage, PAGE_H, PAGE_W, type Assets, type Font } from "./render";

export { buildModel } from "./model";
export type { Model, SarStudent, SarQuestion, SarText } from "./model";

export type FontFiles = Record<Font, string>; // base64 TTF
export const FONT_FILES: Record<Font, string> = {
  S4: "Sora-400.ttf", S6: "Sora-600.ttf", S7: "Sora-700.ttf", S8: "Sora-800.ttf",
  H4: "HankenGrotesk-400.ttf", H6: "HankenGrotesk-600.ttf", H7: "HankenGrotesk-700.ttf",
};

export interface SarResources { fonts: FontFiles; assets: Assets }

const toBase64 = (buf: Uint8Array) => {
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
};
const pngSize = (b: Uint8Array) => { const v = new DataView(b.buffer, b.byteOffset); return { w: v.getUint32(16), h: v.getUint32(20) }; };

/** Browser: loads the fonts (public/fonts/report) and the B&W logo once. */
export async function loadSarResources(logoUrl: string): Promise<SarResources> {
  const get = async (url: string) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error("The report fonts could not be loaded. Please refresh the page and try again.");
    return new Uint8Array(await r.arrayBuffer());
  };
  const entries = await Promise.all((Object.keys(FONT_FILES) as Font[]).map(async (k) => [k, toBase64(await get(`/fonts/report/${FONT_FILES[k]}`))] as const));
  const logo = await get(logoUrl);
  const size = pngSize(logo);
  return { fonts: Object.fromEntries(entries) as FontFiles, assets: { logo: { data: `data:image/png;base64,${toBase64(logo)}`, ...size } } };
}

function newDoc(r: SarResources, format: "a4" | "a3") {
  const doc = new jsPDF({ unit: "px", format, orientation: format === "a3" ? "landscape" : "portrait", hotfixes: ["px_scaling"], compress: true });
  for (const k of Object.keys(r.fonts) as Font[]) {
    doc.addFileToVFS(`${k}.ttf`, r.fonts[k]);
    doc.addFont(`${k}.ttf`, k, "normal");
  }
  doc.setProperties({ title: "Skill Analysis Report", creator: "iPlus Olympiads" });
  doc.setLineJoin("round");
  return doc;
}

const PT = 0.75; // pt per px
/** Draws one A4 page inside a transform: shift right by `dx` px, and/or turn the whole sheet upside down. */
function placed(doc: jsPDF, sheetW: number, dx: number, upsideDown: boolean, draw: () => void) {
  const H = PAGE_H * PT, W = sheetW * PT;
  const internal = doc.internal as unknown as { write: (s: string) => void };
  const write = (s: string) => internal.write(s);
  write(upsideDown ? `q -1 0 0 -1 ${(W - dx * PT).toFixed(3)} ${H.toFixed(3)} cm` : `q 1 0 0 1 ${(dx * PT).toFixed(3)} 0 cm`);
  draw();
  write("Q");
}

export type Progress = (done: number, total: number) => void | Promise<void>;
export interface MakeOptions { onStudent?: Progress; cancelled?: () => boolean }
export class SarCancelled extends Error {}

/** One PDF of every student given, in that order. A4: pages 1-4 each. A3: a booklet sheet each, front 4|1,
 *  back 2|3 turned upside down so a duplex "flip on long edge" print folds into a booklet. */
export async function makeSarPrint(students: SarStudent[], r: SarResources, format: "a4" | "a3", o: MakeOptions = {}): Promise<{ blob: Blob; squeezed: string[] }> {
  const doc = newDoc(r, format);
  const squeezed: string[] = [];
  let first = true;
  for (let i = 0; i < students.length; i++) {
    if (o.cancelled?.()) throw new SarCancelled();
    const m = buildModel(students[i]);
    let sq = false;
    const page = (n: 1 | 2 | 3 | 4) => { sq = drawPage(doc, n, m, r.assets).squeezed || sq; };
    const sheet = () => { if (!first) doc.addPage(format, format === "a3" ? "landscape" : "portrait"); first = false; };
    if (format === "a4") {
      for (const n of [1, 2, 3, 4] as const) { sheet(); page(n); }
    } else {
      const W = PAGE_W * 2;
      sheet(); placed(doc, W, 0, false, () => page(4)); placed(doc, W, PAGE_W, false, () => page(1));
      sheet(); placed(doc, W, 0, true, () => page(2)); placed(doc, W, PAGE_W, true, () => page(3));
    }
    if (sq) squeezed.push(m.name);
    await o.onStudent?.(i + 1, students.length);
  }
  return { blob: doc.output("blob"), squeezed };
}

/** One student's 4-page A4 PDF (for the school zip). */
export function makeSarSingle(s: SarStudent, r: SarResources): { blob: Blob; model: Model } {
  const doc = newDoc(r, "a4");
  const m = buildModel(s);
  ([1, 2, 3, 4] as const).forEach((n, i) => { if (i) doc.addPage("a4", "portrait"); drawPage(doc, n, m, r.assets); });
  return { blob: doc.output("blob"), model: m };
}
