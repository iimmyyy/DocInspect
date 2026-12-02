import {
  APP_VERSION,
  type BinaryResult,
  type ComparisonResult,
  type Finding,
  type PageMatch,
  type Progress,
  type Settings,
  type VisualResult,
} from "../types";
import { EngineWorker } from "../workers/client";
import { OCRClient } from "./ocr/client";
import { assessText } from "./pdf/reliability";
import { normalizeText } from "./text/diff";
export class ComparisonEngine {
  private worker = new EngineWorker();
  private ocr = new OCRClient();
  private abort = new AbortController();
  cancel() {
    this.abort.abort();
    this.worker.terminate();
    this.ocr.dispose();
  }
  async compare(
    originalFile: File,
    revisedFile: File,
    settings: Settings,
    onProgress: (p: Progress) => void,
  ): Promise<ComparisonResult> {
    const start = performance.now(),
      result: ComparisonResult = {
        schemaVersion: 1,
        appVersion: APP_VERSION,
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        durationMs: 0,
        status: "INCONCLUSIVE",
        settings: { ...settings },
        binary: null,
        original: null,
        revised: null,
        matches: [],
        metadata: [],
        findings: [],
        stages: [],
        limitations: [],
      };
    let a: Awaited<ReturnType<typeof import("./pdf/document").openPDF>> | null =
        null,
      b: import("./pdf/document").OpenPDF | null = null;
    try {
      result.binary = await this.worker.run<BinaryResult>(
        { kind: "binary", original: originalFile, revised: revisedFile },
        onProgress,
      );
      result.stages.push({
        name: "Binary verification",
        state: "complete",
        detail: `${result.binary.differentBytes.toLocaleString()} differing bytes; SHA-256 and direct byte comparison complete.`,
      });
      if (result.binary.equal) {
        result.status = "BINARY_IDENTICAL";
        result.stages.push({
          name: "PDF / visual / OCR / TOR analysis",
          state: "skipped",
          detail:
            "Direct binary equality confirmed. Further analysis is unnecessary.",
        });
        return result;
      }
      if (settings.mode === "quick") {
        result.stages.push({
          name: "Content analysis",
          state: "skipped",
          detail:
            "Quick Verify compares file bytes only. Different bytes do not establish a content change.",
        });
        result.limitations.push(
          "Content equivalence was not evaluated in Quick Verify.",
        );
        return result;
      }
      const pdf = await import("./pdf/document");
      this.abort.signal.throwIfAborted();
      a = await pdf.openPDF(originalFile, this.abort.signal);
      b = await pdf.openPDF(revisedFile, this.abort.signal);
      result.original = await pdf.extractPDF(
        a,
        onProgress,
        this.abort.signal,
        "Baseline",
      );
      result.revised = await pdf.extractPDF(
        b,
        onProgress,
        this.abort.signal,
        "Revised",
      );
      const keys = new Set([
        ...Object.keys(result.original.metadata),
        ...Object.keys(result.revised.metadata),
      ]);
      for (const field of keys)
        if (result.original.metadata[field] !== result.revised.metadata[field])
          result.metadata.push({
            field,
            original: result.original.metadata[field],
            revised: result.revised.metadata[field],
          });
      for (const field of [
        "forms",
        "encrypted",
        "signatures",
        "pdfVersion",
      ] as const)
        if (
          JSON.stringify(result.original[field]) !==
          JSON.stringify(result.revised[field])
        )
          result.metadata.push({
            field,
            original: JSON.stringify(result.original[field]),
            revised: JSON.stringify(result.revised[field]),
          });
      result.stages.push({
        name: "PDF structure & metadata",
        state: "complete",
        detail:
          "Annotations counted separately. Signature presence is inspected; validity is not verified.",
      });
      result.matches = await this.worker.run<PageMatch[]>({
        kind: "match",
        original: result.original.pages,
        revised: result.revised.pages,
        settings,
      });
      result.stages.push({
        name: "Page matching",
        state: "complete",
        detail:
          "Text, fingerprints, perceptual hashes, dimensions, and sequence alignment; ambiguous matches require review.",
      });
      for (let i = 0; i < result.matches.length; i++) {
        this.abort.signal.throwIfAborted();
        const m = result.matches[i];
        onProgress({
          stage: "Exact visual comparison",
          detail: `Page pair ${i + 1} of ${result.matches.length} · annotations excluded`,
          value: 38 + (30 * (i + 1)) / result.matches.length,
        });
        if (!m.original || !m.revised) continue;
        const ca = await pdf.renderPage(
            a.document,
            m.original,
            settings.renderScale,
            false,
            this.abort.signal,
          ),
          cb = await pdf.renderPage(
            b.document,
            m.revised,
            settings.renderScale,
            false,
            this.abort.signal,
          );
        try {
          const width = Math.max(ca.width, cb.width),
            height = Math.max(ca.height, cb.height);
          m.visual = await this.worker.run<VisualResult>({
            kind: "pixels",
            input: {
              original: pdf.paddedPixels(ca, width, height),
              revised: pdf.paddedPixels(cb, width, height),
              width,
              height,
              originalWidth: ca.width,
              originalHeight: ca.height,
              revisedWidth: cb.width,
              revisedHeight: cb.height,
              threshold: settings.tolerantThreshold,
              preprocessing: settings.preprocessing,
            },
          });
          const pa = result.original.pages[m.original - 1],
            pb = result.revised.pages[m.revised - 1];
          m.textChanged =
            pa.textSource === "native" && pb.textSource === "native"
              ? pa.normalized !== pb.normalized
              : undefined;
          m.type = m.moved
            ? "MOVED"
            : m.visual.exactPixels || m.visual.dimensionsDiffer || m.textChanged
              ? "MODIFIED"
              : "UNCHANGED";
        } finally {
          ca.width = ca.height = cb.width = cb.height = 1;
        }
      }
      result.stages.push({
        name: "Visual comparison",
        state: "complete",
        detail: `Exact RGBA pixels compared at scale ${settings.renderScale}; annotations excluded. Tolerant scores never suppress exact differences.`,
      });
      const missing = [
        ...result.original.pages,
        ...result.revised.pages,
      ].filter((p) => p.textSource === "unavailable").length;
      if (settings.mode === "deep") {
        const jobs = [
          ...result.original.pages.map((p) => ({
            page: p,
            document: a!.document,
            key: result.binary!.original.hash,
          })),
          ...result.revised.pages.map((p) => ({
            page: p,
            document: b!.document,
            key: result.binary!.revised.hash,
          })),
        ].filter((j) => j.page.textSource === "unavailable");
        jobs.sort((x, y) => {
          const changed = (n: number) =>
            result.matches.some(
              (m) =>
                m.type !== "UNCHANGED" && (m.original === n || m.revised === n),
            );
          return Number(changed(y.page.page)) - Number(changed(x.page.page));
        });
        for (let i = 0; i < jobs.length; i++) {
          const j = jobs[i];
          this.abort.signal.throwIfAborted();
          const recognize = async (scale: number) => {
            const canvas = await pdf.renderPage(
              j.document,
              j.page.page,
              scale,
              false,
              this.abort.signal,
            );
            try {
              return await this.ocr.recognize(
                {
                  rgba: canvas
                    .getContext("2d")!
                    .getImageData(0, 0, canvas.width, canvas.height).data,
                  width: canvas.width,
                  height: canvas.height,
                  page: j.page.page,
                },
                settings.ocrEngine,
                settings.ocrFallback,
                (detail) =>
                  onProgress({
                    stage: "Local OCR",
                    detail: `Page ${j.page.page} · ${detail}`,
                    value: 70 + (22 * i) / Math.max(1, jobs.length),
                  }),
                `${j.key}:${j.page.page}:${scale}`,
              );
            } finally {
              canvas.width = canvas.height = 1;
            }
          };
          let actualOCRScale = settings.ocrScale;
          let ocr = await recognize(settings.ocrScale);
          if (
            ocr.confidence * 100 < settings.ocrMinConfidence &&
            settings.ocrScale < 3
          ) {
            const retry = await recognize(Math.min(3, settings.ocrScale * 1.4));
            if (retry.confidence > ocr.confidence) {
              ocr = retry;
              actualOCRScale = Math.min(3, settings.ocrScale * 1.4);
            }
          }
          j.page.ocrAttempted = true;
          j.page.ocr = ocr;
          j.page.nativeText = j.page.text;
          j.page.text = ocr.text;
          j.page.normalized = normalizeText(ocr.text);
          j.page.confidence = ocr.confidence * 100;
          j.page.textSource = ocr.text.trim() ? "ocr" : "unavailable";
          j.page.boxes = ocr.lines.map((l) => ({
            text: l.text,
            x: Math.min(...l.box.map((p) => p[0])) / actualOCRScale,
            y: Math.min(...l.box.map((p) => p[1])) / actualOCRScale,
            width:
              (Math.max(...l.box.map((p) => p[0])) -
                Math.min(...l.box.map((p) => p[0]))) /
              actualOCRScale,
            height:
              (Math.max(...l.box.map((p) => p[1])) -
                Math.min(...l.box.map((p) => p[1]))) /
              actualOCRScale,
          }));
          if (
            ocr.experimental ||
            ocr.confidence * 100 < settings.ocrMinConfidence ||
            ocr.dropped.length
          )
            result.limitations.push(
              `OCR page ${j.page.page} (${ocr.engine}): ${ocr.experimental ? "experimental browser port; " : ""}${ocr.dropped.length} dropped regions; confidence ${(ocr.confidence * 100).toFixed(1)}%. Source review required.`,
            );
        }
        result.stages.push({
          name: "OCR",
          state: "complete",
          detail: `${jobs.length} pages required OCR. Native text reliability uses explicit Thai and glyph checks, not the presence of any text.`,
        });
        result.findings = await this.worker.run<Finding[]>({
          kind: "clauses",
          original: result.original.pages,
          revised: result.revised.pages,
        });
        result.stages.push({
          name: "TOR analysis",
          state: "complete",
          detail:
            "Hierarchical clause matching and deterministic impact rules. Review all numeric OCR findings.",
        });
      } else {
        result.stages.push({
          name: "OCR & TOR analysis",
          state: "skipped",
          detail: "Select Deep Analysis for scanned-page OCR and TOR findings.",
        });
        if (missing)
          result.limitations.push(
            `${missing} pages lack reliable native text. OCR was not run in Standard mode.`,
          );
      }
      for (const m of result.matches)
        if (m.original && m.revised) {
          const pa = result.original.pages[m.original - 1],
            pb = result.revised.pages[m.revised - 1];
          if (
            pa.textSource !== "unavailable" &&
            pb.textSource !== "unavailable"
          )
            m.textChanged = pa.normalized !== pb.normalized;
        }
      const reliable = [
          ...result.original.pages,
          ...result.revised.pages,
        ].every(
          (p) =>
            p.textSource === "native" ||
            (p.textSource === "ocr" &&
              (p.confidence ?? 0) >= settings.ocrMinConfidence &&
              !p.ocr?.experimental &&
              !p.ocr?.dropped.length),
        ),
        contentChange = result.matches.some(
          (m) =>
            m.type === "ADDED" ||
            m.type === "REMOVED" ||
            m.moved ||
            (m.visual?.exactPixels ?? 0) > 0 ||
            m.visual?.dimensionsDiffer ||
            m.textChanged,
        ),
        ambiguous = result.matches.some((m) => m.ambiguous);
      if (ambiguous)
        result.limitations.push(
          "Ambiguous page pairings require manual confirmation.",
        );
      result.limitations.push(
        "Signature cryptographic validity is not implemented. Visual equality is limited to the configured rasterization and excludes annotations.",
      );
      result.status = contentChange
        ? "CONTENT_DIFFERENCES_DETECTED"
        : !ambiguous &&
            result.matches.every(
              (m) => m.visual?.exactPixels === 0 && !m.visual.dimensionsDiffer,
            )
          ? "VISUALLY_IDENTICAL"
          : reliable && !ambiguous
            ? "NO_CONTENT_DIFFERENCES_DETECTED"
            : "INCONCLUSIVE";
      if (!reliable)
        result.limitations.push(
          "Text equivalence is not verified on every page; visual findings remain independent.",
        );
      return result;
    } catch (error) {
      result.cancelled = this.abort.signal.aborted;
      result.status = "PROCESSING_ERROR";
      result.error = result.cancelled
        ? "Comparison cancelled. Completed stages are preserved; analysis is incomplete."
        : error instanceof Error
          ? error.message
          : String(error);
      result.stages.push({
        name: "Processing",
        state: "error",
        detail: result.error,
      });
      return result;
    } finally {
      result.durationMs = performance.now() - start;
      await Promise.allSettled([a?.destroy(), b?.destroy()]);
      this.worker.terminate();
      this.ocr.dispose();
      onProgress({ stage: "Finished", detail: result.status, value: 100 });
    }
  }
}
export { assessText };
