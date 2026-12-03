export type OCREngine = "openthai" | "tesseract";
export type Quad = [
  [number, number],
  [number, number],
  [number, number],
  [number, number],
];
export interface OCRLine {
  page?: number;
  localization?: import("../localization/types").LocatedText[];
  regionId?: string;
  text: string;
  rawText: string;
  confidence: number;
  box: Quad;
  row: number;
  corrections: string[];
}
export interface OCRWarning {
  kind:
    | "numeric"
    | "thai-numeral"
    | "unit"
    | "clause"
    | "low-confidence"
    | "dropped"
    | "runtime";
  text: string;
  line: number | null;
  reason: string;
}
export interface OCRResult {
  regionTransforms?: {
    regionId: string;
    crop: import("../localization/types").Bounds;
    cropToRendered: number[];
    renderedToPDF: number[];
  }[];
  cache?: {
    key: string;
    pixelSha256: string;
    configuration: string;
    hit: boolean;
    inferenceDurationMs: number;
  };
  text: string;
  lines: OCRLine[];
  dropped: (OCRLine & { reason: string })[];
  confidence: number;
  page: number;
  durationMs: number;
  engine: OCREngine;
  modelVersion: string;
  runtime: string;
  executionProvider: "wasm";
  rotation: number;
  textAngle: number;
  warnings: OCRWarning[];
  fallbackReason?: string;
  experimental: boolean;
  peakMemoryBytes: number | null;
  memoryMeasurement: string;
}
export interface OCRInput {
  includeMasks?: import("../localization/types").Bounds[];
  mandatoryExclusions?: import("../localization/types").Bounds[];
  regions?: { id: string; box: import("../localization/types").Bounds }[];
  exclusions?: import("../localization/types").Bounds[];
  renderScale?: number;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  page: number;
}
export interface OCRProvider {
  readonly engine: OCREngine;
  initialize(progress?: (message: string) => void): Promise<void>;
  recognize(
    input: OCRInput,
    progress?: (message: string) => void,
  ): Promise<OCRResult>;
  dispose(): Promise<void>;
}
export interface OCRWorkerMessage {
  id: number;
  engine: OCREngine;
  kind: "initialize" | "recognize";
  input?: OCRInput;
}
export type OCRWorkerResponse =
  | { id: number; kind: "progress"; message: string }
  | { id: number; kind: "result"; result: OCRResult | null }
  | { id: number; kind: "error"; error: string };
