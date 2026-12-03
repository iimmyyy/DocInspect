import type { Quad } from "../ocr/types";
export type LocalizationQuality =
  | "exact"
  | "aligned"
  | "approximate"
  | "unavailable";
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface LocatedText {
  start: number;
  end: number;
  text: string;
  polygon: Quad;
  quality: LocalizationQuality;
  confidence: number;
  method:
    | "pdf-glyph-metrics"
    | "ctc-viterbi"
    | "ctc-runs"
    | "tesseract-symbol"
    | "tesseract-word";
  granularity: "grapheme" | "word";
}
export interface TextSourceSlice {
  start: number;
  end: number;
  spanId: string;
  rawStart: number;
  rawEnd: number;
  linear: boolean;
}
export interface DiffSourceReference {
  page: number;
  boxId: string;
  spanId: string;
  start: number;
  end: number;
}
export interface DifferenceRegion extends Bounds {
  page: number;
  polygon: Quad;
  quality: LocalizationQuality;
  confidence: number;
  method: string;
  boxId: string;
  start: number;
  end: number;
}
export interface DiffOperation {
  id: string;
  alignmentId: string;
  type: "INSERT" | "DELETE" | "REPLACE" | "EQUAL";
  originalText: string;
  revisedText: string;
  originalOffsets: { start: number; end: number };
  revisedOffsets: { start: number; end: number };
  originalSources: DiffSourceReference[];
  revisedSources: DiffSourceReference[];
  originalRegions: DifferenceRegion[];
  revisedRegions: DifferenceRegion[];
  originalPages: number[];
  revisedPages: number[];
  localizationQuality: LocalizationQuality;
  localizationConfidence: number;
  ocrUncertainty: string[];
  reviewStatus: "pending" | "accepted" | "dismissed" | "NEEDS_REVIEW";
}
export interface OCRRecheck {
  boxId: string;
  scale: number;
  engine: string;
  modelVersion: string;
  text: string;
  confidence: number;
  agrees: boolean;
  durationMs: number;
  localizationCoverage: number;
  pixelSha256: string;
  reason: string;
}
export const polygonBounds = (p: Quad): Bounds => {
  const xs = p.map((x) => x[0]),
    ys = p.map((x) => x[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};
