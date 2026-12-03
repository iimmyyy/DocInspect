import {
  APP_VERSION,
  type BinaryResult,
  type ComparisonResult,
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
    options: {
      layoutOverrides?: import("./layout/types").LayoutOverride[];
    } = {},
  ): Promise<ComparisonResult> {
    const start = performance.now(),
      result: ComparisonResult = {
        schemaVersion: 3,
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
      const layoutTools = await import("./layout/browser");
      result.layoutOverrides = options.layoutOverrides ?? [];
      const layoutJobs = [
        ...result.original.pages.map((page) => ({ page, pdf: a!.document })),
        ...result.revised.pages.map((page) => ({ page, pdf: b!.document })),
      ];
      for (let i = 0; i < layoutJobs.length; i++) {
        this.abort.signal.throwIfAborted();
        const j = layoutJobs[i];
        onProgress({
          stage: "Body layout analysis",
          detail: `Page ${i + 1}/${layoutJobs.length}: text, tables, illustrations and ignored regions`,
          value: 25 + (10 * i) / layoutJobs.length,
        });
        j.page.layout = await layoutTools.pageLayout(
          j.pdf,
          j.page,
          this.worker,
          this.abort.signal,
        );
      }
      layoutTools.prepareLayouts(
        result.original.pages,
        result.binary.original.hash,
        "original",
        result.layoutOverrides,
        settings.processingScope === "all",
      );
      layoutTools.prepareLayouts(
        result.revised.pages,
        result.binary.revised.hash,
        "revised",
        result.layoutOverrides,
        settings.processingScope === "all",
      );
      result.stages.push({
        name: "Body layout analysis",
        state: layoutJobs.some((j) => j.page.layout?.needsReview)
          ? "incomplete"
          : "complete",
        detail: `${layoutJobs.filter((j) => j.page.layout?.skipOCR).length} excluded-only pages skip OCR. UNKNOWN regions stay included and reviewable. Scope: ${settings.processingScope ?? "body"}.`,
      });
      {
        const jobs = [
          ...result.original.pages.map((p) => ({
            page: p,
            document: a!.document,
          })),
          ...result.revised.pages.map((p) => ({
            page: p,
            document: b!.document,
          })),
        ].filter(
          (j) =>
            (j.page.textSource === "unavailable" || j.page.bodyOCRRequired) &&
            !j.page.layout?.skipOCR,
        );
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
                  ...layoutTools.regionInputs(j.page, scale, true),
                },
                settings.ocrEngine,
                settings.ocrFallback,
                (detail) =>
                  onProgress({
                    stage: "Local OCR",
                    detail: `Page ${j.page.page} · ${detail}`,
                    value: 35 + (35 * i) / Math.max(1, jobs.length),
                  }),
                JSON.stringify({
                  renderScale: scale,
                  preprocessing:
                    "annotation-disabled RGBA; provider defaults v1",
                }),
              );
            } finally {
              canvas.width = canvas.height = 1;
            }
          };
          try {
            const preservedNative =
              j.page.textSource === "native" ? j.page.boxes : [];
            let actualOCRScale = settings.ocrScale;
            let ocr = await recognize(settings.ocrScale);
            if (
              ocr.confidence * 100 < settings.ocrMinConfidence &&
              settings.ocrScale < 3
            ) {
              const retry = await recognize(
                Math.min(3, settings.ocrScale * 1.4),
              );
              if (retry.confidence > ocr.confidence) {
                ocr = retry;
                actualOCRScale = Math.min(3, settings.ocrScale * 1.4);
              }
            }
            j.page.ocrAttempted = true;
            j.page.ocr = ocr;
            j.page.ocrScale = actualOCRScale;
            j.page.nativeText ??= j.page.text;
            j.page.text = ocr.text;
            j.page.normalized = normalizeText(ocr.text);
            j.page.confidence = ocr.confidence * 100;
            j.page.textSource = ocr.text.trim() ? "ocr" : "unavailable";
            j.page.boxes = [
              ...preservedNative,
              ...ocr.lines.map((l, i) => ({
                source: "ocr" as const,
                confidence: l.confidence * 100,
                id: `ocr-${j.page.page}-${i}`,
                ocrLineIndex: i,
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
              })),
            ].sort((a, b) => a.y - b.y || a.x - b.x);
            j.page.text = j.page.boxes.map((b) => b.text).join("\n");
            j.page.normalized = normalizeText(j.page.text);
            j.page.bodyOCRIncomplete = !ocr.text.trim();
            if (!ocr.text.trim() && preservedNative.length)
              j.page.textSource = "native";
            if (
              ocr.experimental ||
              ocr.confidence * 100 < settings.ocrMinConfidence ||
              ocr.dropped.length
            )
              result.limitations.push(
                `OCR page ${j.page.page} (${ocr.engine}): ${ocr.experimental ? "experimental browser port; " : ""}${ocr.dropped.length} dropped regions; confidence ${(ocr.confidence * 100).toFixed(1)}%. Source review required.`,
              );
          } catch (error) {
            this.abort.signal.throwIfAborted();
            j.page.ocrAttempted = true;
            j.page.bodyOCRIncomplete = true;
            result.limitations.push(
              `OCR failed on page ${j.page.page}: ${error instanceof Error ? error.message : String(error)}. Text coverage remains unresolved.`,
            );
          }
        }
        result.stages.push({
          name: "OCR",
          state: jobs.some(
            (j) =>
              j.page.textSource === "unavailable" || j.page.bodyOCRIncomplete,
          )
            ? "incomplete"
            : "complete",
          detail: `${jobs.length} pages required OCR; ${jobs.filter((j) => j.page.textSource === "unavailable").length} remain unavailable. Native text reliability uses explicit Thai/glyph and sparse-image checks; failed coverage remains unresolved.`,
        });
      }
      onProgress({
        stage: "Global content alignment",
        detail:
          "Reconstructing document flow, exact anchors, grouped sequence alignment and global recovery",
        value: 75,
      });
      result.logical = await this.worker.run<
        import("./logical/types").ContentComparison
      >({
        kind: "logical",
        minimumConfidence: settings.ocrMinConfidence,
        original: result.original.pages,
        revised: result.revised.pages,
      });
      result.findings = result.logical.findings;
      const { recheckEvidence } = await import("./localization/recheck");
      await recheckEvidence(
        result,
        [a.document, b.document],
        this.ocr,
        this.worker,
        this.abort.signal,
        onProgress,
      );
      result.limitations.push(...result.logical.limitations);
      result.stages.push({
        name: "Logical content alignment",
        state: result.logical.summary.complete ? "complete" : "incomplete",
        detail:
          "OCR/reliable native text reconstructed before alignment. Page numbers are source references; content and structural changes are independent.",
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
          value: 78 + (10 * (i + 1)) / result.matches.length,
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
      const { SourceRegionComparator } = await import("./visual/regions");
      const { sourcesFor } = await import("./logical/types");
      const sourceComparator = new SourceRegionComparator(
        a.document,
        b.document,
        this.worker,
        this.abort.signal,
      );
      try {
        for (let i = 0; i < result.logical.alignments.length; i++) {
          const e = result.logical.alignments[i];
          this.abort.signal.throwIfAborted();
          if (!e.originalIds.length || !e.revisedIds.length || e.ambiguous) {
            e.visual = {
              state: "unresolved",
              scope: "Content-linked visual evidence",
              reason:
                "Content pairing is unmatched or ambiguous. Original page/non-text evidence remains unresolved.",
              scale: 1,
              durationMs: 0,
            };
            continue;
          }
          onProgress({
            stage: "Aligned source-region comparison",
            detail: `Logical unit ${i + 1} of ${result.logical.alignments.length}`,
            value: 88 + (10 * i) / result.logical.alignments.length,
          });
          e.visual = await sourceComparator.compare(
            sourcesFor(result.logical.original, e.originalIds),
            sourcesFor(result.logical.revised, e.revisedIds),
          );
          const ann = (side: "original" | "revised", pages: number[]) =>
            pages
              .map((n) => result[side]!.pages[n - 1])
              .filter((p) => p.annotations)
              .map((p) => p.annotationFingerprint ?? String(p.annotations));
          if (
            JSON.stringify(ann("original", e.originalPages)) !==
            JSON.stringify(ann("revised", e.revisedPages))
          )
            e.structuralChanges.push("ANNOTATION_CHANGED");
        }
      } finally {
        sourceComparator.dispose();
      }
      result.stages.push({
        name: "Aligned source-region comparison",
        state: "complete",
        detail: `${result.logical.alignments.filter((e) => e.visual?.state === "compared").length} source-region pairs rasterized independently of page pairing; unresolved regions remain explicit.`,
      });
      const { assessVisual, comparisonStatus } =
        await import("./logical/assessment");
      result.visual = assessVisual(
        result.original.pages,
        result.revised.pages,
        result.matches,
      );
      result.visual.unresolvedContentAlignments = result.logical.alignments
        .filter((e) => e.visual?.state === "unresolved")
        .map((e) => e.id);
      result.status = comparisonStatus(
        result.logical,
        result.visual,
        settings.comparisonBasis ?? "logical",
      );
      if (result.visual.unresolvedPages.length)
        result.limitations.push(
          "Unmatched/ambiguous visual regions remain unresolved; full-page pixel differences do not establish logical content changes.",
        );
      result.limitations.push(
        "Signature cryptographic validity is not implemented. OCR is evidence, not verified ground truth. Annotation-disabled renders are used for content analysis.",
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
