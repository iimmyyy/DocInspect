export const APP_VERSION = "0.3.1";
export type Mode = "quick" | "standard" | "deep";
export type Status =
  | "BINARY_IDENTICAL"
  | "VISUALLY_IDENTICAL"
  | "NO_CONTENT_DIFFERENCES_DETECTED"
  | "CONTENT_DIFFERENCES_DETECTED"
  | "INCONCLUSIVE"
  | "PROCESSING_ERROR";
export type ChangeType =
  | "ADDED"
  | "REMOVED"
  | "MODIFIED"
  | "UNCHANGED"
  | "RENUMBERED"
  | "MOVED"
  | "REFLOWED"
  | "FORMATTING_CHANGED"
  | "ANNOTATION_CHANGED"
  | "POSSIBLE_CHANGE"
  | "NEEDS_REVIEW";
export type Severity =
  | "Critical"
  | "High"
  | "Medium"
  | "Low"
  | "Informational"
  | "Unknown";
export interface Settings {
  preferenceVersion?: number;
  processingScope?: "body" | "all";
  comparisonBasis?: "logical" | "visual";
  mode: Mode;
  history: boolean;
  retainDocuments: boolean;
  matchThreshold: number;
  ambiguityMargin: number;
  renderScale: number;
  ocrScale: number;
  ocrMinConfidence: number;
  tolerantThreshold: number;
  preprocessing: boolean;
  theme: "light" | "dark" | "system";
  ocrEngine: "openthai" | "tesseract";
  ocrFallback: boolean;
}
export const DEFAULT_SETTINGS: Settings = {
  preferenceVersion: 3,
  processingScope: "body",
  comparisonBasis: "logical",
  mode: "standard",
  history: false,
  retainDocuments: false,
  matchThreshold: 0.54,
  ambiguityMargin: 0.06,
  renderScale: 1.25,
  ocrScale: 2,
  ocrMinConfidence: 75,
  tolerantThreshold: 0.1,
  preprocessing: false,
  theme: "light",
  ocrEngine: "openthai",
  ocrFallback: true,
};
export interface FileInfo {
  name: string;
  size: number;
  hash: string;
}
export interface BinaryResult {
  equal: boolean;
  differentBytes: number;
  firstDifference: number | null;
  original: FileInfo;
  revised: FileInfo;
  hashMethod: string;
}
export interface TextBox {
  source?: "native" | "ocr";
  confidence?: number | null;
  id?: string;
  ocrLineIndex?: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface PageInfo {
  layout?: import("../engine/layout/types").PageLayout;
  allBoxes?: TextBox[];
  bodyOCRRequired?: boolean;
  bodyOCRIncomplete?: boolean;
  imageBounds?: import("../engine/localization/types").Bounds[];
  localizationIssues?: string[];
  nativeGlyphsReliable?: boolean;
  localizations?: Record<
    string,
    import("../engine/localization/types").LocatedText[]
  >;
  ocrScale?: number;
  ocrRechecks?: import("../engine/localization/types").OCRRecheck[];
  page: number;
  width: number;
  height: number;
  rotation: number;
  text: string;
  normalized: string;
  textSource: "native" | "ocr" | "unavailable";
  confidence: number | null;
  boxes: TextBox[];
  fingerprint: string;
  perceptualHash: string;
  annotations: number;
  annotationFingerprint?: string;
  signatures: number;
  ocrAttempted?: boolean;
  nativeText?: string;
  textReliability?: import("../engine/pdf/reliability").TextReliability;
  ocr?: import("../engine/ocr/types").OCRResult;
}
export interface DocumentInfo {
  pages: PageInfo[];
  metadata: Record<string, string>;
  forms: string[];
  encrypted: boolean;
  signatures: number;
  signatureValidation: "not-implemented";
  pdfVersion: string;
}
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
  pixels: number;
}
export interface VisualResult {
  width: number;
  height: number;
  exactPixels: number;
  totalPixels: number;
  percentage: number;
  tolerantPixels: number;
  regions: Region[];
  dimensionsDiffer: boolean;
  preprocessingApplied: boolean;
}
export interface PageMatch {
  id: string;
  original: number | null;
  revised: number | null;
  type: ChangeType;
  confidence: number;
  ambiguous: boolean;
  moved: boolean;
  visual?: VisualResult;
  textChanged?: boolean;
}
export interface Clause {
  logicalId?: string;
  sourceRefs?: import("../engine/logical/types").SourceReference[];
  id: string;
  parent: string | null;
  title: string;
  content: string;
  pages: number[];
  confidence: number | null;
  boxes: TextBox[];
}
export interface Finding {
  alignmentId?: string;
  contentChange?: import("../engine/logical/types").LogicalChange;
  structuralChanges?: import("../engine/logical/types").StructuralChange[];
  id: string;
  original: Clause | null;
  revised: Clause | null;
  type: ChangeType;
  category: string;
  field: string;
  previousValue: string;
  revisedValue: string;
  impact: string;
  severity: Severity;
  rule: string;
  confidence: number;
  review: "pending" | "accepted" | "dismissed";
  notes: string;
  selected: boolean;
  manuallyMatched?: boolean;
}
export interface TextChange {
  added?: boolean;
  removed?: boolean;
  value: string;
  count?: number;
}
export interface MetadataDifference {
  field: string;
  original: string;
  revised: string;
}
export interface Stage {
  name: string;
  state: "complete" | "skipped" | "incomplete" | "error";
  detail: string;
}
export interface ComparisonResult {
  layoutOverrides?: import("../engine/layout/types").LayoutOverride[];
  schemaVersion: 1 | 2 | 3;
  logical?: import("../engine/logical/types").ContentComparison;
  visual?: import("../engine/logical/types").VisualAssessment;
  legacyPageComparison?: boolean;
  appVersion: string;
  id: string;
  timestamp: string;
  durationMs: number;
  status: Status;
  settings: Settings;
  binary: BinaryResult | null;
  original: DocumentInfo | null;
  revised: DocumentInfo | null;
  matches: PageMatch[];
  metadata: MetadataDifference[];
  findings: Finding[];
  stages: Stage[];
  limitations: string[];
  error?: string;
  cancelled?: boolean;
}
export interface Progress {
  stage: string;
  detail: string;
  value: number;
}
export interface PixelInput {
  original: Uint8ClampedArray;
  revised: Uint8ClampedArray;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  revisedWidth: number;
  revisedHeight: number;
  threshold: number;
  preprocessing: boolean;
}
export type WorkerTask =
  | {
      kind: "differences";
      logical: import("../engine/logical/types").ContentComparison;
      original: PageInfo[];
      revised: PageInfo[];
    }
  | { kind: "layout"; input: import("../engine/layout/types").LayoutInput }
  | {
      kind: "logical";
      original: PageInfo[];
      revised: PageInfo[];
      minimumConfidence?: number;
    }
  | { kind: "binary"; original: File; revised: File }
  | {
      kind: "match";
      original: PageInfo[];
      revised: PageInfo[];
      settings: Settings;
    }
  | { kind: "pixels"; input: PixelInput }
  | { kind: "mask"; input: PixelInput }
  | { kind: "clauses"; original: PageInfo[]; revised: PageInfo[] }
  | {
      kind: "text";
      original: string;
      revised: string;
      level: "character" | "word" | "line" | "paragraph" | "clause";
      normalize: boolean;
    };
export interface WorkerRequest {
  id: number;
  task: WorkerTask;
}
export type WorkerResponse =
  | { id: number; kind: "progress"; progress: Progress }
  | { id: number; kind: "result"; value: unknown }
  | { id: number; kind: "error"; error: string };
