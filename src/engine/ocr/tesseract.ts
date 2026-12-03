import type { Worker } from "tesseract.js";
import type { OCRInput, OCRLine, OCRProvider, OCRResult } from "./types";
import { reviewWarnings } from "./warnings";
import { alignLocalizedText, graphemes } from "../localization/text";
import { polygonBounds, type LocatedText } from "../localization/types";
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
          const symbols: LocatedText[] = [];
          let wordOffset = 0;
          for (const word of line.words) {
            const at = line.text.indexOf(word.text, wordOffset);
            if (at < 0) continue;
            wordOffset = at + word.text.length;
            let offset = 0;
            for (const symbol of word.symbols ?? []) {
              const index = word.text.indexOf(symbol.text, offset);
              if (index < 0) continue;
              offset = index + symbol.text.length;
              const b = symbol.bbox;
              symbols.push({
                start: at + index,
                end: at + offset,
                text: symbol.text,
                polygon: [
                  [b.x0, b.y0],
                  [b.x1, b.y0],
                  [b.x1, b.y1],
                  [b.x0, b.y1],
                ],
                quality: "aligned",
                confidence: symbol.confidence / 100,
                method: "tesseract-symbol",
                granularity: "grapheme",
              });
            }
            if (!word.symbols?.length) {
              const b = word.bbox;
              symbols.push({
                start: at,
                end: at + word.text.length,
                text: word.text,
                polygon: [
                  [b.x0, b.y0],
                  [b.x1, b.y0],
                  [b.x1, b.y1],
                  [b.x0, b.y1],
                ],
                quality: "aligned",
                confidence: word.confidence / 100,
                method: "tesseract-word",
                granularity: "word",
              });
            }
          }
          const grouped: LocatedText[] = [];
          for (const g of graphemes(line.text)) {
            const part = symbols.filter(
              (s) => s.start < g.end && s.end > g.start,
            );
            if (
              !part.length ||
              part.some((s) => s.start < g.start || s.end > g.end)
            )
              continue;
            const bounds = part.map((s) => polygonBounds(s.polygon)),
              x = Math.min(...bounds.map((b) => b.x)),
              y = Math.min(...bounds.map((b) => b.y)),
              r = Math.max(...bounds.map((b) => b.x + b.width)),
              b = Math.max(...bounds.map((b) => b.y + b.height));
            grouped.push({
              ...part[0],
              text: g.text,
              start: g.start,
              end: g.end,
              polygon: [
                [x, y],
                [r, y],
                [r, b],
                [x, b],
              ],
              confidence: Math.min(...part.map((s) => s.confidence)),
            });
          }
          lines.push({
            page: input.page,
            localization: alignLocalizedText(line.text.trim(), line.text, [
              ...grouped,
              ...symbols.filter((s) => s.granularity === "word"),
            ]),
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
