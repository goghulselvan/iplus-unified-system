// Draws the 4 pages of the Skill Analysis Report with jsPDF, to the approved canvas design (794 x 1123 px grid,
// report-design-2026/pages/SAR-P1..P4). Greyscale only: every colour is a single grey value, so the PDF uses
// DeviceGray and a colour Xerox prints with black toner only.
import type jsPDF from "jspdf";
import type { Level, Model, QCard } from "./model";
import { LEVELS } from "./model";

export const PAGE_W = 793.7066666666666; // A4 in px at 96 dpi (jsPDF "px" unit with px_scaling)
export const PAGE_H = 1122.52;
const X0 = 48;
const CW = 794 - 96; // content width

export type Font = "S4" | "S6" | "S7" | "S8" | "H4" | "H6" | "H7";
export interface Run { t: string; f?: Font; px?: number; g?: number }

// Greys (0 = black, 255 = white) from the design's hex colours.
/** jsPDF takes one number as a grey level (DeviceGray), but its types only list strings. */
const fillGray = (d: jsPDF, g: number) => (d.setFillColor as unknown as (g: number) => jsPDF).call(d, g);
const G = { black: 0, ink: 34, bar: 42, text2: 51, muted: 85, dash2: 102, guide: 196, rule: 226, card: 207, faint: 214, note: 242 };

/** Measures (dry) or draws. Every page is laid out once dry to check it fits, then drawn. */
class Painter {
  constructor(public doc: jsPDF, public dry: boolean, public k = 1, public fs = 1) {}
  sp(v: number) { return v * this.k; } // vertical spacing, squeezed when a page is full
  font(f: Font, px: number) { this.doc.setFont(f, "normal"); this.doc.setFontSize(px * this.fs * 0.75); }
  width(t: string, f: Font, px: number) {
    this.font(f, px);
    let w = 0;
    for (const part of t.split("✓")) w += part ? this.doc.getTextWidth(part) : 0;
    return w + (t.split("✓").length - 1) * px * this.fs * 0.8;
  }
  /** One line of text; y is the top of a line box of height lh * px. */
  line(t: string, x: number, y: number, f: Font, px: number, g = G.black, lh = 1.3, o: { align?: "left" | "right" | "center"; charSpace?: number; stroke?: number } = {}) {
    if (this.dry || !t) return;
    const size = px * this.fs;
    const base = y + (lh * size) / 2 + size * 0.34;
    let w = 0;
    if (o.align && o.align !== "left") w = this.width(t, f, px) + (o.charSpace ?? 0) * t.length;
    const x1 = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
    this.font(f, px);
    this.doc.setTextColor(g);
    // ✓ is not in the fonts: draw it as a small tick.
    let cx = x1;
    t.split("✓").forEach((part, i) => {
      if (i > 0) { this.tick(cx, base, size); cx += size * 0.8; }
      if (!part) return;
      if (o.stroke) {
        this.doc.setDrawColor(G.ink); this.doc.setLineWidth(o.stroke);
        this.doc.text(part, cx, base, { renderingMode: "stroke", charSpace: o.charSpace });
      } else this.doc.text(part, cx, base, { charSpace: o.charSpace });
      cx += this.doc.getTextWidth(part) + (o.charSpace ?? 0) * part.length;
    });
  }
  tick(x: number, base: number, size: number) {
    const d = this.doc;
    d.setDrawColor(G.black); d.setLineWidth(size * 0.11); d.setLineCap("round"); d.setLineJoin("round");
    d.lines([[size * 0.2, size * 0.25], [size * 0.38, -size * 0.62]], x + size * 0.08, base - size * 0.3, [1, 1], "S", false);
    d.setLineCap("butt");
  }
  /** Wrapped rich text; returns its height. "**bold**" in a plain run switches to the bold font. */
  para(runs: Run[] | string, x: number, y: number, w: number, px: number, o: { f?: Font; bold?: Font; g?: number; lh?: number; indent?: number } = {}): number {
    const f = o.f ?? "H4", bold = o.bold ?? "H7", lh = o.lh ?? 1.45, g = o.g ?? G.black;
    const list: Run[] = typeof runs === "string" ? runs.split(/(\*\*[^*]+\*\*)/).filter(Boolean)
      .map((p) => (p.startsWith("**") ? { t: p.slice(2, -2), f: bold } : { t: p, f })) : runs;
    // Words keep their font; spaces attach to the word before them.
    const words: { t: string; f: Font; px: number; g: number; w: number; sp: number }[] = [];
    for (const r of list) {
      const rf = r.f ?? f, rpx = r.px ?? px, rg = r.g ?? g;
      const parts = r.t.split(/( +)/);
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (!p) continue;
        if (/^ +$/.test(p)) { if (words.length) words[words.length - 1].sp += this.width(" ", rf, rpx); continue; }
        words.push({ t: p, f: rf, px: rpx, g: rg, w: this.width(p, rf, rpx), sp: 0 });
      }
    }
    const lines: typeof words[] = [];
    const ind = o.indent ?? 0;
    let cur: typeof words = [], cw = ind;
    for (const wd of words) {
      if (cur.length && cw + wd.w > w + 0.5) { lines.push(cur); cur = []; cw = 0; }
      cur.push(wd); cw += wd.w + wd.sp;
    }
    if (cur.length) lines.push(cur);
    const lineH = lh * px * this.fs;
    if (!this.dry) {
      lines.forEach((ln, i) => {
        let cx = x + (i === 0 ? ind : 0);
        for (const wd of ln) { this.line(wd.t, cx, y + i * lineH, wd.f, wd.px, wd.g, lh * px / wd.px); cx += wd.w + wd.sp; }
      });
    }
    return lines.length * lineH;
  }
  /** Height of a paragraph without drawing it. */
  ph(runs: Run[] | string, w: number, px: number, o: { f?: Font; bold?: Font; g?: number; lh?: number; indent?: number } = {}) {
    const d = this.dry; this.dry = true;
    const h = this.para(runs, 0, 0, w, px, o);
    this.dry = d;
    return h;
  }
  lineH(px: number, lh = 1.3) { return lh * px * this.fs; }
  hrule(x: number, y: number, w: number, g: number, lw: number, dash?: number[]) {
    if (this.dry) return;
    const d = this.doc;
    d.setDrawColor(g); d.setLineWidth(lw);
    if (dash) d.setLineDashPattern(dash, 0);
    d.line(x, y, x + w, y);
    if (dash) d.setLineDashPattern([], 0);
  }
  vrule(x: number, y: number, h: number, g: number, lw: number, dash?: number[]) {
    if (this.dry) return;
    const d = this.doc;
    d.setDrawColor(g); d.setLineWidth(lw);
    if (dash) d.setLineDashPattern(dash, 0);
    d.line(x, y, x, y + h);
    if (dash) d.setLineDashPattern([], 0);
  }
  box(x: number, y: number, w: number, h: number, r: number, o: { stroke?: number; lw?: number; fill?: number; dash?: number[] }) {
    if (this.dry) return;
    const d = this.doc;
    const style = o.fill !== undefined && o.stroke !== undefined ? "FD" : o.fill !== undefined ? "F" : "S";
    if (o.fill !== undefined) fillGray(d, o.fill);
    if (o.stroke !== undefined) { d.setDrawColor(o.stroke); d.setLineWidth(o.lw ?? 1); }
    if (o.dash) d.setLineDashPattern(o.dash, 0);
    const i = o.stroke !== undefined ? (o.lw ?? 1) / 2 : 0; // CSS borders sit inside the box
    if (r > 0) d.roundedRect(x + i, y + i, w - 2 * i, h - 2 * i, r, r, style);
    else d.rect(x + i, y + i, w - 2 * i, h - 2 * i, style);
    if (o.dash) d.setLineDashPattern([], 0);
  }
  /** Level symbol (16-unit design viewBox) with its top-left at x, y. */
  symbol(lv: Level, x: number, y: number, size: number) {
    if (this.dry) return;
    const d = this.doc, s = size / 16;
    d.setDrawColor(G.ink); d.setLineWidth(1.7 * s); d.setLineJoin("round");
    const filled = lv === "Advanced";
    if (filled) fillGray(d, G.ink);
    if (lv === "Beginning") { d.circle(x + 8 * s, y + 8 * s, 6.1 * s, "S"); return; }
    const pts = lv === "Developing" ? [[8, 1.2], [14.8, 8], [8, 14.8], [1.2, 8]]
      : lv === "Emerging" ? [[8, 1.8], [14.6, 13.8], [1.4, 13.8]]
        : [[8, 1.3], [14, 4.65], [14, 11.35], [8, 14.7], [2, 11.35], [2, 4.65]];
    const deltas = pts.slice(1).map((p, i) => [(p[0] - pts[i][0]) * s, (p[1] - pts[i][1]) * s]);
    d.lines(deltas, x + pts[0][0] * s, y + pts[0][1] * s, [1, 1], filled ? "FD" : "S", true);
  }
  image(data: string, x: number, y: number, w: number, h: number) {
    if (!this.dry) this.doc.addImage(data, "PNG", x, y, w, h, "sar-logo", "FAST");
  }
}

export interface Assets { logo: { data: string; w: number; h: number } }

// ---- shared blocks --------------------------------------------------------------

function topBar(p: Painter, m: Model): number {
  const y = 24;
  const lh = p.lineH(14.5);
  p.line(m.name, X0, y, "S7", 14.5, G.black);
  p.line(` · Class ${m.classNum} · ${m.subject}`, X0 + p.width(m.name, "S7", 14.5), y, "S4", 14.5, G.muted);
  p.line("iPlus Olympiads 2026", X0 + CW, y + (lh - p.lineH(12)) / 2 + 1, "S6", 12, G.muted, 1.3, { align: "right" });
  const bottom = y + lh + 12;
  p.hrule(X0, bottom, CW, G.ink, 1.5);
  return bottom + 1.5;
}

function sectionHead(p: Painter, y: number, n: number, title: string, sub: string): number {
  p.line(String(n), X0, y - 2, "S8", 34, 255, 0.9, { stroke: 1.5 });
  const x = X0 + 50, w = CW - 50;
  p.line(title, x, y, "S8", 20, G.black, 1.25, { charSpace: -0.3 });
  const h = p.lineH(20, 1.25) + 3 + p.para(sub, x, y + p.lineH(20, 1.25) + 3, w, 13, { g: G.muted });
  return y + Math.max(h, 34 * 0.9);
}

function legend(p: Painter, y: number) {
  let x = X0;
  const lh = p.lineH(11.5);
  p.line("Levels", x, y, "S7", 11.5, G.black);
  x += p.width("Levels", "S7", 11.5) + 18;
  LEVELS.forEach((lv, i) => {
    p.symbol(lv, x, y + (lh - 13) / 2, 13);
    const t = `Level ${i + 1} ${lv}`;
    p.line(t, x + 18, y, "H4", 11.5, G.text2);
    x += 18 + p.width(t, "H4", 11.5) + 18;
  });
}

/** Footer (with the levels key on pages 1-2); returns the y where page content must stop. */
function footer(p: Painter, page: number, text: string, withLegend: boolean): number {
  const label = `Skill Analysis Report · ${page} of 4`;
  const w = Math.min(560, CW - p.width(label, "H6", 11.5) - 24);
  const textH = p.ph(text, w, 11.5, { g: G.muted, lh: 1.5 }); // measure only
  const textY = 1123 - 22 - textH;
  const ruleY = textY - 10;
  const legendY = ruleY - 8 - p.lineH(11.5);
  if (!p.dry) {
    p.para(text, X0, textY, w, 11.5, { g: G.muted, lh: 1.5 });
    p.line(label, X0 + CW, textY, "H6", 11.5, G.ink, 1.5, { align: "right" });
    p.hrule(X0, ruleY, CW, G.faint, 1);
    if (withLegend) legend(p, legendY);
  }
  return (withLegend ? legendY : ruleY) - 6;
}

/** Card with a light border; body() draws inside and returns the inner height. */
function card(p: Painter, x: number, y: number, w: number, pad: [number, number], body: (ix: number, iy: number, iw: number) => number,
  o: { stroke?: number; lw?: number; fill?: number; minH?: number } = {}): number {
  // Measure first so the box (which may be filled) is drawn under the text.
  const dry = p.dry;
  p.dry = true;
  const ih = body(x + pad[1], y + p.sp(pad[0]), w - 2 * pad[1]);
  p.dry = dry;
  const h = Math.max(ih + 2 * p.sp(pad[0]), o.minH ?? 0);
  p.box(x, y, w, h, 12, { stroke: o.fill !== undefined && o.stroke === undefined ? undefined : (o.stroke ?? G.card), lw: o.lw ?? 1, fill: o.fill });
  if (!dry) body(x + pad[1], y + p.sp(pad[0]), w - 2 * pad[1]);
  return h;
}
/** Draws two cards side by side with equal height. */
function cardPair(p: Painter, y: number, gap: number, pad: [number, number], bodies: ((ix: number, iy: number, iw: number) => number)[], o: { stroke?: number; lw?: number } = {}) {
  const w = (CW - gap) / 2;
  const dry = p.dry;
  p.dry = true;
  const hs = bodies.map((b, i) => card(p, X0 + i * (w + gap), y, w, pad, b, o));
  p.dry = dry;
  const h = Math.max(...hs);
  if (!dry) bodies.forEach((b, i) => card(p, X0 + i * (w + gap), y, w, pad, b, { ...o, minH: h }));
  return h;
}

// ---- page 1 --------------------------------------------------------------------

function page1(p: Painter, m: Model, a: Assets): number {
  // Header: title block left, logo right.
  let y = 24;
  const logoH = 66, logoW = (a.logo.w / a.logo.h) * logoH;
  const leftH = p.lineH(12.5) + 4 + p.lineH(28, 1.1);
  const hh = Math.max(leftH, logoH);
  const ly = y + (hh - leftH) / 2;
  p.line(`iPlus Olympiads 2026 · ${m.subject} · Class ${m.classNum}`, X0, ly, "H6", 12.5, G.muted);
  p.line("Skill Analysis Report", X0, ly + p.lineH(12.5) + 4, "S8", 28, G.black, 1.1, { charSpace: -0.7 });
  p.image(a.logo.data, X0 + CW - logoW, y + (hh - logoH) / 2, logoW, logoH);
  y += hh + 12;
  p.hrule(X0, y + 0.75, CW, G.ink, 1.5);
  y += 1.5 + 14;

  // Name, class and school; roll number on the right, bottom aligned.
  const rollW = Math.max(p.width("Roll number", "H4", 12.5), p.width(m.roll, "S6", 14.5));
  const nameH = p.lineH(27, 1.25) + 4 + p.ph(`Class ${m.classNum} · ${m.schoolName}`, CW - rollW - 24, 13.5, { lh: 1.3 });
  p.line(m.name, X0, y, "S8", 27, G.black, 1.25, { charSpace: -0.5 });
  p.para(`Class ${m.classNum} · ${m.schoolName}`, X0, y + p.lineH(27, 1.25) + 4, CW - rollW - 24, 13.5, { g: G.muted, lh: 1.3 });
  const rollH = p.lineH(12.5) + 2 + p.lineH(14.5);
  p.line("Roll number", X0 + CW, y + nameH - rollH, "H4", 12.5, G.muted, 1.3, { align: "right" });
  p.line(m.roll, X0 + CW, y + nameH - rollH + p.lineH(12.5) + 2, "S6", 14.5, G.black, 1.3, { align: "right" });
  y += nameH + p.sp(12);

  // One line, with a dark bar on the left.
  const olY = y;
  let h = 6 + p.lineH(12.5) + 3;
  p.line(`${m.first} in one line`, X0 + 20, y + 6, "H6", 12.5, G.muted);
  h += p.para(m.oneLine, X0 + 20, y + h, CW - 20, 16.5, { f: "S7", lh: 1.4 }) + 6;
  if (!p.dry) { fillGray(p.doc, G.ink); p.doc.rect(X0, olY, 4, h, "F"); }
  y += h + p.sp(18);

  // 1 Skill profile.
  y = sectionHead(p, y, 1, "Skill profile", `Every question in the ${m.subject} paper tests one main skill. This is how ${m.first} did in each skill and in exam habits.`);
  y += p.sp(8);
  const c1 = 190, c3 = 104, gap = 12, barX = X0 + c1 + gap, barW = CW - c1 - c3 - 2 * gap, lvX = barX + barW + gap;
  for (const s of m.skills) {
    const nh = p.lineH(14, 1.2), dh = p.ph(s.description, c1, 11.5, { lh: 1.3 });
    const labelH = nh + 1 + dh, rowH = Math.max(labelH, 26);
    const ry = y + p.sp(6);
    p.line(s.skill, X0, ry + (rowH - labelH) / 2, "S7", 14, G.black, 1.2);
    p.para(s.description, X0, ry + (rowH - labelH) / 2 + nh + 1, c1, 11.5, { g: G.muted, lh: 1.3 });
    const by = ry + (rowH - 26) / 2;
    for (const at of [40, 55, 70, 85]) p.vrule(barX + (barW * at) / 100, by, 26, G.guide, 1, [3, 3]);
    const bw = (barW * Math.min(100, s.share)) / 100;
    if (!p.dry && bw > 0) {
      fillGray(p.doc, G.bar);
      if (bw > 8) { p.doc.roundedRect(barX, by + 6, bw, 14, 4, 4, "F"); p.doc.rect(barX, by + 6, Math.min(bw - 4, bw), 14, "F"); }
      else p.doc.rect(barX, by + 6, bw, 14, "F");
    }
    p.symbol(s.level, lvX, ry + (rowH - 16) / 2, 16);
    p.line(s.level, lvX + 22, ry + (rowH - p.lineH(13)) / 2, "H7", 13, G.black);
    y = ry + rowH + p.sp(6);
  }
  // Axis with level names.
  p.hrule(barX, y + 0.75, barW, G.ink, 1.5);
  for (const [at, lv] of [[20, "Beginning"], [47.5, "Emerging"], [62.5, "Developing"], [77.5, "Secure"], [92.5, "Advanced"]] as const) {
    p.line(lv, barX + (barW * at) / 100, y + 4, "H4", 10.5, G.muted, 1.2, { align: "center" });
  }
  y += 16 + p.sp(10);

  // Exam habits.
  p.hrule(X0, y + 0.75, CW, G.ink, 1.5);
  y += 1.5 + p.sp(8);
  p.line("Exam habits", X0, y, "S7", 13, G.muted);
  y += p.lineH(13);
  m.habits.forEach((hb, i) => {
    if (i > 0) p.hrule(X0, y + 0.5, CW, G.rule, 1);
    const ry = y + p.sp(7);
    const tw = CW - 16 - 82 - 12;
    const th = p.lineH(14) + 1 + p.ph(hb.note, tw, 12.5, { lh: 1.3 });
    p.line(hb.title, X0, ry, "S7", 14, G.black);
    p.para(hb.note, X0, ry + p.lineH(14) + 1, tw, 12.5, { g: G.muted, lh: 1.3 });
    p.symbol(hb.level, X0 + tw + 6, ry + (th - 16) / 2, 16);
    p.line(hb.level, X0 + tw + 6 + 16 + 6, ry + (th - p.lineH(13)) / 2, "H7", 13, G.black);
    y = ry + th + p.sp(7);
  });
  y += p.sp(10);

  // Two cards.
  const cards = [[m.card1Title, m.card1], ["Next skill to build", m.card2]].map(([t, b]) => (ix: number, iy: number, iw: number) => {
    p.para(t, ix, iy, iw, 13.5, { f: "S7", lh: 1.3 });
    const th = p.ph(t, iw, 13.5, { f: "S7", lh: 1.3 });
    return th + 4 + p.para(b, ix, iy + th + 4, iw, 13, { lh: 1.45 });
  });
  y += cardPair(p, y, 10, [11, 14], cards);
  return y;
}

// ---- page 2 --------------------------------------------------------------------

function page2(p: Painter, m: Model): number {
  let y = topBar(p, m) + p.sp(14);
  y = sectionHead(p, y, 2, "Skill analysis", `What ${m.first} already does well in each skill, and the next step. Question numbers refer to ${m.first}'s question paper, so you can look at any of them together.`);
  y += p.sp(4);
  const lvW = 16 + 8 + 78;
  m.skills.forEach((s, i) => {
    if (i > 0) p.hrule(X0, y + 0.5, CW, G.rule, 1);
    y += p.sp(9);
    const head: Run[] = [{ t: s.skill, f: "S7", px: 15 }, { t: s.description ? ` · ${s.description}` : "", f: "H4", px: 12.5, g: G.muted }];
    const hh = Math.max(p.para(head, X0, y, CW - lvW - 12, 15, { lh: 1.3 }), p.lineH(15));
    p.symbol(s.level, X0 + CW - lvW, y + (p.lineH(15) - 16) / 2, 16);
    p.line(s.level, X0 + CW, y + (p.lineH(15) - p.lineH(13)) / 2, "H7", 13, G.black, 1.3, { align: "right" });
    y += hh + p.sp(5);
    const w1 = ((CW - 18) * 1.25) / 2.25, w2 = CW - 18 - w1;
    const h1 = p.para([{ t: `✓ What ${m.first} does well: `, f: "H7" }, { t: s.doesWell }], X0, y, w1, 13);
    const h2 = p.para([{ t: "→ Next step: ", f: "H7" }, { t: s.nextStep }], X0 + w1 + 18, y, w2, 13);
    y += Math.max(h1, h2) + p.sp(9);
  });

  if (m.chapters.length || m.chaptersAlso.length) {
    y += p.sp(6);
    p.hrule(X0, y + 0.75, CW, G.ink, 1.5);
    y += 1.5 + p.sp(8);
    p.line("Chapter by chapter", X0, y, "S7", 15, G.black);
    y += p.lineH(15) + 2;
    p.line("The same paper by school-book chapter, strongest first.", X0, y, "H4", 12.5, G.muted);
    y += p.lineH(12.5) + p.sp(6);
    const cw = (CW - 28) / 2;
    for (let i = 0; i < m.chapters.length; i += 2) {
      const pair = m.chapters.slice(i, i + 2);
      const hs = pair.map((c) => {
        const lw = p.width(c.level, "H7", 12.5);
        return p.ph(c.name, cw - 24 - lw - 8, 13.5, { f: "S7", lh: 1.25 }) + 1 + p.lineH(11.5);
      });
      const rh = Math.max(...hs);
      pair.forEach((c, j) => {
        const x = X0 + j * (cw + 28);
        const lw = p.width(c.level, "H7", 12.5);
        p.hrule(x, y + 0.5, cw, G.rule, 1);
        const ry = y + p.sp(5);
        const ch = hs[j];
        const top = ry + (rh - ch) / 2;
        p.symbol(c.level, x, ry + (rh - 16) / 2, 16);
        const nh = p.para(c.name, x + 24, top, cw - 24 - lw - 8, 13.5, { f: "S7", lh: 1.25 });
        p.line(c.sub, x + 24, top + nh + 1, "H4", 11.5, G.muted);
        p.line(c.level, x + cw, ry + (rh - p.lineH(12.5)) / 2, "H7", 12.5, G.black, 1.3, { align: "right" });
      });
      y += rh + 2 * p.sp(5);
    }
    if (m.chaptersAlso.length) {
      y += p.sp(8) - p.sp(5);
      y += p.para([{ t: "Also in the paper: ", f: "H7", g: G.ink }, { t: `${m.chaptersAlso.join(", ")}. Too few questions to show a level.` }], X0, y, CW, 12, { g: G.muted });
    }
  }
  return y;
}

// ---- page 3 --------------------------------------------------------------------

function qCard(p: Painter, c: QCard, first: string, y: number): number {
  return card(p, X0, y, CW, [10, 14], (ix, iy, iw) => {
    const skillRuns = [{ t: "Skill: ", g: G.muted }, { t: c.skill, f: "H7" as Font }];
    const sw = p.width("Skill: ", "H4", 11.5) + p.width(c.skill, "H7", 11.5);
    const qw = iw - sw - 12;
    const head: Run[] = [{ t: `Q${c.n}. `, f: "S7" }, { t: c.picture ? (c.text || "Picture question") : c.text, f: "H6" }];
    const bw = c.kind === "welldone" ? p.width("✓ Well done", "H7", 11.5) + 16 : 0;
    const hh = p.para(head, ix, iy, qw, 13.5, { lh: 1.35, indent: bw ? bw + 6 : 0 });
    if (bw && !p.dry) {
      p.box(ix, iy + 1, bw, p.lineH(13.5, 1.35) - 2, 9, { stroke: G.ink, lw: 1.5 });
      p.line("✓ Well done", ix + 8, iy + 1 + (p.lineH(13.5, 1.35) - 2 - p.lineH(11.5, 1.2)) / 2, "H7", 11.5, G.black, 1.2);
    }
    p.para(skillRuns, ix + iw - sw, iy + (p.lineH(13.5, 1.35) - p.lineH(11.5)) / 2, sw + 1, 11.5, { lh: 1.3 });
    let h = hh;
    if (c.picture) {
      const parts = [`This question has a picture, so look at Q${c.n} in the question paper together.`, `Right answer: **${c.right}**.`];
      if (c.chose && c.kind === "concept") parts.push(`${first} chose **${c.chose}**.`);
      else if (c.note) parts.push(c.note);
      h += 6 + p.para(parts.join(" "), ix, iy + h + 6, iw, 13);
    } else {
      // Options: 4 across when they fit, else 2, else 1.
      const longest = Math.max(...c.options.map((o) => p.width(`${o.letter}  ${o.text}`, "H7", 13)));
      const cols = longest <= (iw - 21) / 4 - 16 ? 4 : longest <= (iw - 7) / 2 - 16 ? 2 : 1;
      const ow = (iw - 7 * (cols - 1)) / cols;
      const sub = (st: string) => (st === "right" ? "✓ Right answer" : st === "rightChosen" ? `✓ Right answer · ${first} chose` : st === "chosen" ? `${first} chose` : "");
      const cellH = (o: QCard["options"][number]) => p.ph([{ t: `${o.letter}\u00A0 `, f: "H7" }, { t: o.text, f: o.state.startsWith("right") || o.state === "rightChosen" ? "H7" : "H4" }], ow - 16, 13, { lh: 1.35 })
        + (sub(o.state) ? p.ph(sub(o.state), ow - 16, 11, { lh: 1.3 }) : 0) + 8;
      h += p.sp(7);
      for (let i = 0; i < 4; i += cols) {
        const row = c.options.slice(i, i + cols);
        const rh = Math.max(...row.map(cellH));
        row.forEach((o, j) => {
          const x = ix + j * (ow + 7), cy = iy + h;
          const isRight = o.state === "right" || o.state === "rightChosen";
          if (isRight) p.box(x, cy, ow, rh, 7, { stroke: G.ink, lw: 3 });
          else if (o.state === "chosen") p.box(x, cy, ow, rh, 7, { stroke: G.dash2, lw: 2, dash: [5, 3] });
          else p.box(x, cy, ow, rh, 7, { stroke: G.faint, lw: 1 });
          const g = o.state === "chosen" ? G.muted : G.black;
          const th = p.para([{ t: `${o.letter}\u00A0 `, f: "H7", g }, { t: o.text, f: isRight ? "H7" : "H4", g }], x + 8, cy + 4, ow - 16, 13, { lh: 1.35 });
          const st = sub(o.state);
          if (st) p.para(st, x + 8, cy + 4 + th, ow - 16, 11, { f: isRight ? "H4" : "H6", g, lh: 1.3 });
        });
        h += rh + (i + cols < 4 ? 7 : 0);
      }
      const why: Run[] = [];
      if (c.note) why.push({ t: `${c.note} ` });
      if (c.why) why.push({ t: "Why: ", f: "H7" }, { t: c.why });
      if (why.length) h += p.sp(6) + p.para(why, ix, iy + h + p.sp(6), iw, 13);
    }
    return h;
  });
}

function examBox(p: Painter, m: Model, y: number): number {
  return card(p, X0, y, CW, [12, 16], (ix, iy, iw) => {
    p.line("Exam details", ix, iy, "S7", 14.5, G.black);
    let h = p.lineH(14.5) + p.sp(8);
    const cw = (iw - 28) / 3;
    const hs = m.exam.map((e, i) => {
      const x = ix + i * (cw + 14);
      p.line(e.label, x, iy + h, "H4", 12, G.muted);
      return p.lineH(12) + 2 + p.para(e.value, x, iy + h + p.lineH(12) + 2, cw, 17, { f: "S7", lh: 1.25 });
    });
    h += Math.max(...hs);
    if (m.hardLine) {
      h += p.sp(8);
      p.hrule(ix, iy + h + 0.5, iw, G.rule, 1);
      h += 1 + p.sp(8);
      h += p.para(m.hardLine, ix, iy + h, iw, 13);
    }
    return h;
  }, { stroke: G.ink, lw: 1.5 });
}

function page3(p: Painter, m: Model, concepts: QCard[], wellDone: QCard[]): number {
  let y = topBar(p, m) + p.sp(18);
  const sub = concepts.length
    ? `Sample questions from ${m.first}'s question paper, one for each concept to work on next. Sit together for 15 minutes: ask ${m.first} to solve each one again before reading the answer.`
    : `${m.first} got every question right in the skills on this report. Here are some of the hardest ones, worth talking through together.`;
  y = sectionHead(p, y, 3, "Concepts to focus on", sub);
  y += p.sp(12);
  concepts.forEach((c, i) => { y += (i ? p.sp(9) : 0) + qCard(p, c, m.first, y + (i ? p.sp(9) : 0)); });
  if (wellDone.length) {
    y += concepts.length ? p.sp(9) : 0;
    wellDone.forEach((c, i) => { y += (i ? p.sp(9) : 0) + qCard(p, c, m.first, y + (i ? p.sp(9) : 0)); });
  }
  y += p.sp(16);
  y += examBox(p, m, y);
  return y;
}

// ---- page 4 --------------------------------------------------------------------

function page4(p: Painter, m: Model): number {
  const pl = m.plan;
  let y = topBar(p, m) + p.sp(18);
  y = sectionHead(p, y, 4, "The next 4 weeks", pl.intro);
  y += p.sp(12);
  const buildBody = (b: Model["plan"]["builds"][number]) => (ix: number, iy: number, iw: number) => {
    const th = p.para(b.title, ix, iy, iw, 14.5, { f: "S7", lh: 1.3 });
    p.line(b.now, ix, iy + th + 2, "H4", 12.5, G.muted);
    const nh = th + 2 + p.lineH(12.5) + 6;
    return nh + p.para(`**10 minutes a day:** ${b.card}`, ix, iy + nh, iw, 13);
  };
  if (pl.builds.length === 2) y += cardPair(p, y, 10, [11, 15], pl.builds.map(buildBody), { stroke: G.ink, lw: 1.5 });
  else if (pl.builds.length === 1) y += card(p, X0, y, CW, [11, 15], buildBody(pl.builds[0]), { stroke: G.ink, lw: 1.5 });
  y += p.sp(10);
  y += card(p, X0, y, CW, [10, 15], (ix, iy, iw) =>
    p.para([{ t: `${pl.keep.label} `, f: "S7", px: 14 }, { t: pl.keep.text }], ix, iy, iw, 13));

  // Week by week.
  y += p.sp(14);
  p.line("Week by week", X0, y, "S7", 14.5, G.black);
  y += p.lineH(14.5) + 4;
  const cols = [56, 150, CW - 56 - 150 - 140 - 36, 140];
  const xs = [X0, X0 + 56 + 12, X0 + 56 + 150 + 24, X0 + CW - 140];
  ["", "Focus", "Every day, 10 minutes", "On Sunday"].forEach((t, i) => p.line(t, xs[i], y, "H4", 11.5, G.muted));
  y += p.lineH(11.5) + 4;
  for (const w of pl.weeks) {
    p.hrule(X0, y + 0.5, CW, G.rule, 1);
    const ry = y + p.sp(8);
    const cells: [string, Font][] = [[w.week, "S8"], [w.focus, "H6"], [w.daily, "H4"], [w.sunday, "H4"]];
    const hs = cells.map(([t, f], i) => p.para(t, xs[i], ry, cols[i], 13, { f, lh: 1.4 }));
    y = ry + Math.max(...hs) + p.sp(8);
  }
  p.hrule(X0, y + 0.5, CW, G.rule, 1);
  y += 1 + p.sp(8);
  y += p.para([{ t: "You'll know it's working when ", f: "H7" }, { t: pl.working.replace(/\.?$/, ".") }], X0, y, CW, 13);

  // Talk / track.
  y += p.sp(14);
  y += cardPair(p, y, 10, [10, 15], [
    (ix, iy, iw) => {
      p.line(`Talk with ${m.first}`, ix, iy, "S7", 14, G.black);
      let h = p.lineH(14) + 5;
      for (const t of pl.talk) {
        p.line("•", ix + 4, iy + h, "H4", 13, G.black, 1.5);
        h += p.para(t, ix + 18, iy + h, iw - 18, 13, { lh: 1.5 });
      }
      return h;
    },
    (ix, iy, iw) => {
      p.line("Track the change", ix, iy, "S7", 14, G.black);
      let h = p.lineH(14) + 5;
      h += p.para(pl.track.text, ix, iy + h, iw, 13);
      if (pl.track.count) {
        h += 8;
        const lbl = "Now solved: ";
        p.line(lbl, ix, iy + h, "H4", 12.5, G.black);
        const lx = ix + p.width(lbl, "H4", 12.5);
        p.hrule(lx, iy + h + p.lineH(12.5) - 2, 46, G.ink, 1.5);
        p.line(` of ${pl.track.count}`, lx + 46, iy + h, "H4", 12.5, G.black);
        h += p.lineH(12.5);
      }
      return h;
    },
  ]);

  // Practise with, then the closing note.
  y += p.sp(10);
  y += card(p, X0, y, CW, [10, 15], (ix, iy, iw) => {
    p.line("Practise with", ix, iy, "S7", 14, G.black);
    return p.lineH(14) + 5 + p.para(pl.practise, ix, iy + p.lineH(14) + 5, iw, 13, { lh: 1.5 });
  });
  y += p.sp(14);
  y += card(p, X0, y, CW, [11, 16], (ix, iy, iw) =>
    p.para(`This report comes from one paper that ${m.first} wrote at school. Use it as a guide to what to practise next, not as a judgement. Small, regular practice at home makes the biggest difference.`, ix, iy, iw, 13, { lh: 1.5 }),
  { fill: G.note });
  return y;
}

// ---- fitting ----------------------------------------------------------------------

const SQUEEZE: [number, number][] = [[1, 1], [0.85, 1], [0.7, 1], [0.55, 1], [0.55, 0.94], [0.45, 0.88], [0.4, 0.82]];

/** Draws page `n` (1-4) of one student at the current origin; squeezes spacing (then type) until it fits. */
export function drawPage(doc: jsPDF, n: 1 | 2 | 3 | 4, m: Model, a: Assets): { squeezed: boolean; level: number; fits: boolean } {
  const footText = n === 1 ? "Levels come from the questions in this one paper, written at school. They are a guide to support learning, not a final judgement."
    : n === 2 ? "Each question is counted under the one main skill it tests. “Most students found it hard” is worked out from how all students answered that question."
      : n === 3 ? `One sample question per concept, starting with the concepts that will make the biggest difference. “Well done” marks a hard question ${m.first} got right.`
        : "iPlus Olympiads 2026 · www.iplusedu.in";
  const legendOn = n <= 2;
  const run = (p: Painter, concepts = m.concepts, well = m.wellDone) =>
    n === 1 ? page1(p, m, a) : n === 2 ? page2(p, m) : n === 3 ? page3(p, m, concepts, well) : page4(p, m);

  if (n === 3) {
    // Keep as many concept questions as fit (at least one), then 1-2 "Well done" if there is room.
    const fits = (cs: QCard[], wd: QCard[]) => { const p = new Painter(doc, true); return run(p, cs, wd) <= footer(p, n, footText, false); };
    let cs = m.concepts.slice(0, Math.max(1, m.concepts.length));
    while (cs.length > 1 && !fits(cs, [])) cs = cs.slice(0, -1);
    // Keep room for one "Well done" card when there are at least 3 concept questions.
    if (m.wellDone.length) while (cs.length > 3 && !fits(cs, [m.wellDone[0]])) cs = cs.slice(0, -1);
    const maxWell = m.concepts.length ? 2 : 3;
    let wd: QCard[] = [];
    for (const w of m.wellDone.slice(0, maxWell)) if (fits(cs, [...wd, w])) wd = [...wd, w];
    for (const [i, [k, fs]] of SQUEEZE.entries()) {
      const p = new Painter(doc, true, k, fs);
      const fits = run(p, cs, wd) <= footer(p, n, footText, false);
      if (fits || i === SQUEEZE.length - 1) {
        const q = new Painter(doc, false, k, fs);
        footer(q, n, footText, false);
        run(q, cs, wd);
        return { squeezed: k < 1, level: i, fits };
      }
    }
  }
  for (const [i, [k, fs]] of SQUEEZE.entries()) {
    const p = new Painter(doc, true, k, fs);
    const fits = run(p) <= footer(p, n, footText, legendOn);
    if (fits || i === SQUEEZE.length - 1) {
      const q = new Painter(doc, false, k, fs);
      footer(q, n, footText, legendOn);
      run(q);
      return { squeezed: k < 1, level: i, fits };
    }
  }
  return { squeezed: true, level: SQUEEZE.length - 1, fits: false };
}
