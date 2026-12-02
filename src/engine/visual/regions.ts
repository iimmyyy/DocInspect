import type { PDFDocumentProxy } from "pdfjs-dist";
import type { VisualResult } from "../../types";
import type { SourceReference } from "../logical/types";
import type { EngineWorker } from "../../workers/client";
import { renderPage, paddedPixels } from "../pdf/document";
export interface RegionEvidence {
  state: "compared" | "unresolved";
  scope: string;
  reason?: string;
  scale: number;
  result?: VisualResult;
  durationMs: number;
}
const scope =
  "Source bounding-box unions cropped per page and stacked in source order. Exact raster evidence; whitespace/layout/reflow can change pixels. Outside regions are covered only by independent page diagnostics.";
// Small LRU, released after the comparison. Inference sessions are separate and remain reusable.
export class SourceRegionComparator {
  private cache = new Map<string, HTMLCanvasElement>();
  constructor(
    private original: PDFDocumentProxy,
    private revised: PDFDocumentProxy,
    private worker: EngineWorker,
    private signal: AbortSignal,
  ) {}
  private async image(side: "original" | "revised", page: number) {
    const key = `${side}:${page}`;
    let c = this.cache.get(key);
    if (c) {
      this.cache.delete(key);
      this.cache.set(key, c);
      return c;
    }
    c = await renderPage(
      side === "original" ? this.original : this.revised,
      page,
      1,
      false,
      this.signal,
    );
    this.cache.set(key, c);
    if (this.cache.size > 4) {
      const first = this.cache.keys().next().value!;
      const old = this.cache.get(first)!;
      old.width = old.height = 1;
      this.cache.delete(first);
    }
    return c;
  }
  private async crop(side: "original" | "revised", refs: SourceReference[]) {
    const pages = [...new Set(refs.map((r) => r.page))];
    if (!pages.length || pages.length > 6 || refs.some((r) => !r.box))
      throw new Error(
        "Source-region evidence requires complete boxes and at most six pages per side; inspect original PDF evidence.",
      );
    const pieces: HTMLCanvasElement[] = [];
    try {
      for (const page of pages) {
        const image = await this.image(side, page),
          boxes = refs.filter((r) => r.page === page).map((r) => r.box!);
        const x = Math.max(
            0,
            Math.floor(Math.min(...boxes.map((b) => b.x)) - 2),
          ),
          y = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.y)) - 2)),
          right = Math.min(
            image.width,
            Math.ceil(Math.max(...boxes.map((b) => b.x + b.width)) + 2),
          ),
          bottom = Math.min(
            image.height,
            Math.ceil(Math.max(...boxes.map((b) => b.y + b.height)) + 2),
          );
        const piece = document.createElement("canvas");
        piece.width = Math.max(1, right - x);
        piece.height = Math.max(1, bottom - y);
        piece
          .getContext("2d")!
          .drawImage(
            image,
            x,
            y,
            piece.width,
            piece.height,
            0,
            0,
            piece.width,
            piece.height,
          );
        pieces.push(piece);
      }
      const out = document.createElement("canvas"),
        width = Math.max(...pieces.map((p) => p.width)),
        height = pieces.reduce((s, p) => s + p.height, 0);
      if (width * height > 24000000)
        throw new Error("Source-region stack exceeds memory guard.");
      out.width = width;
      out.height = height;
      const ctx = out.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
      let y = 0;
      for (const p of pieces) {
        ctx.drawImage(p, 0, y);
        y += p.height;
      }
      return out;
    } finally {
      for (const p of pieces) p.width = p.height = 1;
    }
  }
  async compare(
    a: SourceReference[],
    b: SourceReference[],
  ): Promise<RegionEvidence> {
    const start = performance.now();
    let ca: HTMLCanvasElement | null = null,
      cb: HTMLCanvasElement | null = null;
    try {
      this.signal.throwIfAborted();
      ca = await this.crop("original", a);
      cb = await this.crop("revised", b);
      const width = Math.max(ca.width, cb.width),
        height = Math.max(ca.height, cb.height);
      if (width * height > 24000000)
        throw new Error("Combined regions exceed memory guard.");
      const result = await this.worker.run<VisualResult>({
        kind: "pixels",
        input: {
          original: paddedPixels(ca, width, height),
          revised: paddedPixels(cb, width, height),
          width,
          height,
          originalWidth: ca.width,
          originalHeight: ca.height,
          revisedWidth: cb.width,
          revisedHeight: cb.height,
          threshold: 0,
          preprocessing: false,
        },
      });
      return {
        state: "compared",
        scope,
        scale: 1,
        result,
        durationMs: performance.now() - start,
      };
    } catch (e) {
      this.signal.throwIfAborted();
      return {
        state: "unresolved",
        scope,
        scale: 1,
        reason: String(e),
        durationMs: performance.now() - start,
      };
    } finally {
      if (ca) ca.width = ca.height = 1;
      if (cb) cb.width = cb.height = 1;
    }
  }
  dispose() {
    for (const c of this.cache.values()) c.width = c.height = 1;
    this.cache.clear();
  }
}
