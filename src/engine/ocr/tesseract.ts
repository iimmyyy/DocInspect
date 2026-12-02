import type { Worker } from "tesseract.js";
import type { OCRInput, OCRLine, OCRProvider, OCRResult } from "./types";
import { reviewWarnings } from "./warnings";
export class TesseractProvider implements OCRProvider {
  readonly engine = "tesseract" as const;
  private worker: Worker | null = null;
  private logger: (message: string) => void = () => {};
  async initialize(progress: (message: string) => void = () => {}) {
    this.logger = progress;
    if (this.worker) return;
    const { createWorker } = await import("tesseract.js");
    const origin = self.location.origin;
    this.worker = await createWorker("tha+eng", 1, {
      workerPath: `${origin}/vendor/ocr/worker.min.js`,
      corePath: `${origin}/vendor/ocr/core/`,
      langPath: `${origin}/vendor/ocr/lang`,
      workerBlobURL: false,
      cacheMethod: "none",
      logger: (m) =>
        this.logger(`${m.status} ${Math.round(m.progress * 100)}%`),
    });
  }
  async recognize(
    input: OCRInput,
    progress: (message: string) => void = () => {},
  ): Promise<OCRResult> {
    await this.initialize(progress);
    const start = performance.now(),
      canvas = new OffscreenCanvas(input.width, input.height),
      ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Offscreen canvas is unavailable for OCR");
    ctx.putImageData(
      new ImageData(
        new Uint8ClampedArray(input.rgba),
        input.width,
        input.height,
      ),
      0,
      0,
    );
    const blob = await canvas.convertToBlob({ type: "image/png" });
    canvas.width = canvas.height = 1;
    const { data } = await this.worker!.recognize(
      blob,
      {},
      { text: true, blocks: true },
    );
    const lines: OCRLine[] = [];
    for (const block of data.blocks ?? [])
      for (const paragraph of block.paragraphs)
        for (const line of paragraph.lines) {
          const { x0, y0, x1, y1 } = line.bbox;
          lines.push({
            text: line.text.trim(),
            rawText: line.text,
            confidence: line.confidence / 100,
            box: [
              [x0, y0],
              [x1, y0],
              [x1, y1],
              [x0, y1],
            ],
            row: lines.length,
            corrections: [],
          });
        }
    return {
      text: data.text,
      lines,
      dropped: [],
      confidence: data.confidence / 100,
      page: input.page,
      durationMs: performance.now() - start,
      engine: "tesseract",
      modelVersion: "Tesseract.js 6.0.1 · tha+eng 4.0.0_best_int",
      runtime: "Tesseract WASM / LSTM",
      executionProvider: "wasm",
      rotation: 0,
      textAngle: 0,
      warnings: reviewWarnings(lines),
      experimental: false,
      peakMemoryBytes: null,
      memoryMeasurement:
        "Not available from browser OCR provider; use external benchmark instrumentation.",
    };
  }
  async dispose() {
    await this.worker?.terminate();
    this.worker = null;
  }
}
