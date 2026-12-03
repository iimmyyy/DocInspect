import { OPS, AnnotationMode, type PDFPageProxy } from "pdfjs-dist";
import type { TextBox } from "../../types";
import type { Quad } from "../ocr/types";
import { polygonBounds, type Bounds, type LocatedText } from "./types";
import { alignLocalizedText, graphemes } from "./text";
type Matrix = [number, number, number, number, number, number];
interface Font {
  fontMatrix?: number[];
  ascent?: number;
  descent?: number;
  vertical?: boolean;
}
interface Glyph {
  unicode?: string;
  width?: number;
  isSpace?: boolean;
}
interface State {
  ctm: Matrix;
  tm: Matrix;
  x: number;
  y: number;
  lineX: number;
  lineY: number;
  font: string;
  size: number;
  char: number;
  word: number;
  hscale: number;
  leading: number;
  rise: number;
  render: number;
}
const identity = (): Matrix => [1, 0, 0, 1, 0, 0];
// PDF.js can pack matrix operands into one typed array.
const matrixArgs = (args: unknown[]): Matrix =>
  Array.from(
    args.length === 1 && (ArrayBuffer.isView(args[0]) || Array.isArray(args[0]))
      ? (args[0] as ArrayLike<number>)
      : (args as number[]),
    Number,
  ) as Matrix;
const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
const point = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];
const rect = (m: Matrix, x: number, y: number, w: number, h: number): Quad => [
  point(m, x, y),
  point(m, x + w, y),
  point(m, x + w, y + h),
  point(m, x, y + h),
];
const union = (polygons: Quad[]): Quad => {
  const p = polygons.flat(),
    xs = p.map((p) => p[0]),
    ys = p.map((p) => p[1]),
    x = Math.min(...xs),
    y = Math.min(...ys),
    r = Math.max(...xs),
    b = Math.max(...ys);
  return [
    [x, y],
    [r, y],
    [r, b],
    [x, b],
  ];
};
/** Uses PDF glyph advances/TJ kerning and actual text matrices, not uniform subdivision of TextItem.str. */
export async function nativeEvidence(page: PDFPageProxy, boxes: TextBox[]) {
  const viewport = page.getViewport({ scale: 1 }).transform as Matrix,
    operators = await page.getOperatorList({
      annotationMode: AnnotationMode.DISABLE,
    });
  let s: State = {
    ctm: identity(),
    tm: identity(),
    x: 0,
    y: 0,
    lineX: 0,
    lineY: 0,
    font: "",
    size: 0,
    char: 0,
    word: 0,
    hscale: 1,
    leading: 0,
    rise: 0,
    render: 0,
  };
  const stack: State[] = [],
    glyphs: { text: string; polygon: Quad; quality: LocatedText["quality"] }[] =
      [],
    images: Bounds[] = [],
    issues = new Set<string>();
  const nextLine = () => {
    s.lineY -= s.leading;
    s.x = s.lineX;
    s.y = s.lineY;
  };
  const show = (values: unknown) => {
    if (!Array.isArray(values)) return;
    let font: Font | undefined;
    try {
      font = page.commonObjs.get(s.font) as Font;
    } catch {
      issues.add("PDF glyph font metrics unavailable.");
    }
    const matrix = multiply(viewport, multiply(s.ctm, s.tm));
    for (const item of values) {
      if (typeof item === "number") {
        s.x -= item * 0.001 * s.size;
        continue;
      }
      if (!item || typeof item !== "object") continue;
      const glyph = item as Glyph,
        width = (glyph.width ?? 0) * s.size * (font?.fontMatrix?.[0] ?? 0.001);
      if (glyph.unicode) {
        const ascent = (font?.ascent ?? 0.85) * Math.abs(s.size),
          descent = (font?.descent ?? -0.2) * Math.abs(s.size);
        const actual = rect(
          matrix,
          s.x * s.hscale,
          s.y + s.rise + descent,
          width * s.hscale,
          ascent - descent,
        );
        glyphs.push({
          text: glyph.unicode,
          polygon: actual,
          quality:
            font && !font.vertical && s.size > 0 && Number.isFinite(glyph.width)
              ? "exact"
              : "approximate",
        });
      }
      if (font?.vertical) {
        issues.add(
          "Vertical PDF glyph metrics require another localization source.",
        );
        s.y -= width + s.char + (glyph.isSpace ? s.word : 0);
      } else s.x += width + s.char + (glyph.isSpace ? s.word : 0);
    }
  };
  for (let i = 0; i < operators.fnArray.length; i++) {
    const op = operators.fnArray[i],
      a = operators.argsArray[i] as unknown[];
    switch (op) {
      case OPS.save:
        stack.push(structuredClone(s));
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        s = stack.pop() ?? s;
        break;
      case OPS.paintFormXObjectBegin:
        stack.push(structuredClone(s));
        if (a[0]) s.ctm = multiply(s.ctm, matrixArgs([a[0]]));
        break;
      case OPS.transform:
        s.ctm = multiply(s.ctm, matrixArgs(a));
        break;
      case OPS.beginText:
        s.tm = identity();
        s.x = s.y = s.lineX = s.lineY = 0;
        break;
      case OPS.setTextMatrix:
        s.tm = matrixArgs(a);
        s.x = s.y = s.lineX = s.lineY = 0;
        break;
      case OPS.setFont:
        s.font = String(a[0]);
        s.size = Number(a[1]);
        break;
      case OPS.setCharSpacing:
        s.char = Number(a[0]);
        break;
      case OPS.setWordSpacing:
        s.word = Number(a[0]);
        break;
      case OPS.setHScale:
        s.hscale = Number(a[0]) / 100;
        break;
      case OPS.setLeading:
        s.leading = Number(a[0]);
        break;
      case OPS.setTextRise:
        s.rise = Number(a[0]);
        break;
      case OPS.setTextRenderingMode:
        s.render = Number(a[0]);
        break;
      case OPS.moveText:
        s.lineX += Number(a[0]);
        s.lineY += Number(a[1]);
        s.x = s.lineX;
        s.y = s.lineY;
        break;
      case OPS.setLeadingMoveText:
        s.leading = -Number(a[1]);
        s.lineX += Number(a[0]);
        s.lineY += Number(a[1]);
        s.x = s.lineX;
        s.y = s.lineY;
        break;
      case OPS.nextLine:
        nextLine();
        break;
      case OPS.showText:
        show(a[0]);
        break;
      case OPS.nextLineShowText:
        nextLine();
        show(a[0]);
        break;
      case OPS.nextLineSetSpacingShowText:
        s.word = Number(a[0]);
        s.char = Number(a[1]);
        nextLine();
        show(a[2]);
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
        images.push(polygonBounds(rect(multiply(viewport, s.ctm), 0, 0, 1, 1)));
        break;
    }
  }
  const localizations: Record<string, LocatedText[]> = {},
    used = new Set<number>();
  const bounded = glyphs.map((g, i) => ({ g, i, b: polygonBounds(g.polygon) }));
  for (const box of boxes) {
    if (!box.id || !box.text.trim()) continue;
    const candidates = bounded.filter(
      ({ i, b }) =>
        !used.has(i) &&
        b.x + b.width >= box.x - 2 &&
        b.x <= box.x + box.width + 2 &&
        b.y + b.height * 0.5 >= box.y - box.height * 0.35 &&
        b.y + b.height * 0.5 <= box.y + box.height * 1.35,
    );
    let raw = "";
    const positions = candidates.map(({ g, i }) => {
      const start = raw.length;
      raw += g.text;
      return { ...g, start, end: raw.length, index: i };
    });
    const locs: LocatedText[] = [];
    for (const g of graphemes(raw)) {
      const part = positions.filter((p) => p.start < g.end && p.end > g.start);
      if (!part.length || part.some((p) => p.start < g.start || p.end > g.end))
        continue;
      locs.push({
        start: g.start,
        end: g.end,
        text: g.text,
        polygon:
          part.length === 1
            ? part[0].polygon
            : union(part.map((p) => p.polygon)),
        quality: part.every((p) => p.quality === "exact")
          ? "exact"
          : "approximate",
        confidence: part.every((p) => p.quality === "exact") ? 1 : 0.45,
        method: "pdf-glyph-metrics",
        granularity: "grapheme",
      });
    }
    const mapped = alignLocalizedText(box.text, raw, locs);
    localizations[box.id] = mapped;
    if (mapped.length) candidates.forEach((c) => used.add(c.i));
  }
  return {
    localizations,
    images,
    issues: [...issues],
    glyphCount: glyphs.length,
  };
}
