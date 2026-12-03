import type { PDFDocumentProxy } from "pdfjs-dist";
import type {
  ComparisonResult,
  PageInfo,
  Progress,
  Settings,
} from "../../types";
import type { EngineWorker } from "../../workers/client";
import { renderPage } from "../pdf/document";
import type { OCRClient } from "../ocr/client";
import { regionInputs } from "../layout/browser";
import { alignLocalizedText } from "./text";
import { sameTokens } from "./differences";
import type { LocatedText } from "./types";
import type { OCRResult } from "../ocr/types";
function mapped(result: OCRResult, authority: string, scale: number) {
  let text = "";
  const positions: LocatedText[] = [];
  for (const line of result.lines) {
    if (text) text += " ";
    const offset = text.length;
    text += line.text;
    positions.push(
      ...(line.localization ?? []).map((l) => ({
        ...l,
        start: l.start + offset,
        end: l.end + offset,
        polygon: l.polygon.map(([x, y]) => [
          x / scale,
          y / scale,
        ]) as LocatedText["polygon"],
      })),
    );
  }
  const locations = alignLocalizedText(authority, text, positions);
  const covered = new Set<number>();
  for (const l of locations)
    for (let i = l.start; i < l.end; i++)
      if (!/\s/.test(authority[i])) covered.add(i);
  return {
    text,
    locations,
    coverage: covered.size / Math.max(1, authority.replace(/\s/g, "").length),
    agrees: sameTokens(authority, text),
  };
}
/** Higher-resolution evidence never silently replaces authoritative extracted text. */
export async function recheckEvidence(
  result: ComparisonResult,
  documents: [PDFDocumentProxy, PDFDocumentProxy],
  ocr: OCRClient,
  worker: EngineWorker,
  signal: AbortSignal,
  progress: (p: Progress) => void,
  budget = 24,
  selectedId?: string,
) {
  if (!result.logical) return;
  const ops = result.logical.alignments
    .flatMap((e) => e.operations ?? [])
    .filter((o) => o.type !== "EQUAL" && (!selectedId || o.id === selectedId));
  const jobs = new Map<
    string,
    { side: 0 | 1; page: PageInfo; boxId: string }
  >();
  for (const op of ops)
    if (selectedId || op.reviewStatus === "NEEDS_REVIEW") {
      for (const [index, refs] of [
        [0, op.originalSources],
        [1, op.revisedSources],
      ] as const)
        for (const ref of refs) {
          const p = (index ? result.revised : result.original)?.pages.find(
              (p) => p.page === ref.page,
            ),
            box = p?.boxes.find((b) => b.id === ref.boxId);
          if (
            !p ||
            !box ||
            ref.start === ref.end ||
            (box.source === "native" && op.localizationQuality === "exact")
          )
            continue;
          if (box.source === "native") {
            const locs = p.localizations?.[ref.boxId] ?? [],
              required = Array.from(
                { length: ref.end - ref.start },
                (_, i) => ref.start + i,
              ).filter((i) => !/\s/.test(box.text[i] ?? " "));
            if (
              required.every((i) =>
                locs.some(
                  (l) => l.quality === "exact" && l.start <= i && l.end > i,
                ),
              )
            )
              continue;
          }
          if (!selectedId && p.ocrRechecks?.some((r) => r.boxId === ref.boxId))
            continue;
          jobs.set(`${index}:${ref.page}:${ref.boxId}`, {
            side: index,
            page: p,
            boxId: ref.boxId,
          });
        }
    }
  const queue = [...jobs.values()].sort(
      (a, b) => a.side - b.side || a.page.page - b.page.page,
    ),
    cache = new Map<string, HTMLCanvasElement>();
  const scale = 3;
  if (!queue.length) {
    result.stages.push({
      name: "Targeted OCR evidence review",
      state: "skipped",
      detail: "No uncertain changed source regions required OCR reprocessing.",
    });
    return;
  }
  let completed = 0;
  try {
    for (const job of queue.slice(0, budget)) {
      signal.throwIfAborted();
      const box = job.page.boxes.find((b) => b.id === job.boxId)!;
      if (box.width <= 0 || box.height <= 0) continue;
      progress({
        stage: "Targeted OCR evidence review",
        detail: `Higher-resolution region ${completed + 1}/${Math.min(queue.length, budget)}; authoritative text retained`,
        value: 76,
      });
      const key = `${job.side}:${job.page.page}`;
      let canvas = cache.get(key);
      if (!canvas) {
        canvas = await renderPage(
          documents[job.side],
          job.page.page,
          scale,
          false,
          signal,
        );
        cache.set(key, canvas);
        if (cache.size > 2) {
          const first = cache.keys().next().value!,
            c = cache.get(first)!;
          c.width = c.height = 1;
          cache.delete(first);
        }
      }
      const input = {
        rgba: canvas
          .getContext("2d")!
          .getImageData(0, 0, canvas.width, canvas.height).data,
        width: canvas.width,
        height: canvas.height,
        page: job.page.page,
        ...regionInputs(job.page, scale),
        regions: [
          {
            id: job.boxId,
            box: {
              x: Math.max(0, box.x - 3) * scale,
              y: Math.max(0, box.y - 3) * scale,
              width:
                Math.min(job.page.width - box.x + 3, box.width + 6) * scale,
              height:
                Math.min(job.page.height - box.y + 3, box.height + 6) * scale,
            },
          },
        ],
      };
      const start = performance.now();
      try {
        let recognized = await ocr.recognize(
            input,
            result.settings.ocrEngine,
            false,
            undefined,
            "targeted-high-resolution-v1",
          ),
          candidate = mapped(recognized, box.text, scale);
        if (
          result.settings.ocrFallback &&
          result.settings.ocrEngine !== "tesseract" &&
          (!candidate.agrees ||
            candidate.coverage < 0.95 ||
            recognized.confidence * 100 < result.settings.ocrMinConfidence)
        ) {
          const alternate = await ocr.recognize(
              input,
              "tesseract",
              false,
              undefined,
              "targeted-symbol-localization-v1",
            ),
            alternative = mapped(alternate, box.text, scale);
          if (
            alternative.coverage > candidate.coverage ||
            (alternative.agrees && !candidate.agrees)
          ) {
            recognized = alternate;
            candidate = alternative;
          }
        }
        job.page.localizations ??= {};
        if (candidate.locations.length)
          job.page.localizations[job.boxId] = candidate.locations;
        job.page.ocrRechecks ??= [];
        job.page.ocrRechecks.push({
          boxId: job.boxId,
          scale,
          engine: recognized.engine,
          modelVersion: recognized.modelVersion,
          text: candidate.text,
          confidence: recognized.confidence,
          agrees: candidate.agrees,
          durationMs: performance.now() - start,
          localizationCoverage: candidate.coverage,
          pixelSha256: recognized.cache?.pixelSha256 ?? "",
          reason: candidate.agrees
            ? "Higher-resolution transcript agrees; localization is still OCR-aligned, not verified ground truth."
            : "Recognition disagreement retained. Only unchanged aligned graphemes supply locations; authoritative text was not replaced.",
        });
        completed++;
      } catch (e) {
        signal.throwIfAborted();
        job.page.ocrRechecks ??= [];
        job.page.ocrRechecks.push({
          boxId: job.boxId,
          scale,
          engine: result.settings.ocrEngine,
          modelVersion: "unavailable",
          text: "",
          confidence: 0,
          agrees: false,
          durationMs: performance.now() - start,
          localizationCoverage: 0,
          pixelSha256: "",
          reason: `Targeted recheck failed: ${String(e)}. Difference remains unresolved.`,
        });
      }
    }
  } finally {
    for (const c of cache.values()) c.width = c.height = 1;
  }
  const updates = await worker.run<
    {
      id: string;
      operations: NonNullable<
        import("../logical/types").ContentAlignment["operations"]
      >;
      sourceText: import("../logical/types").ContentAlignment["sourceText"];
      sentences: import("../logical/types").ContentAlignment["sentences"];
    }[]
  >({
    kind: "differences",
    logical: result.logical,
    original: result.original!.pages,
    revised: result.revised!.pages,
  });
  for (const update of updates) {
    const e = result.logical.alignments.find((e) => e.id === update.id)!;
    const previous = new Map(e.operations?.map((o) => [o.id, o]));
    if (selectedId)
      for (const op of update.operations) {
        const touched = [
          ...op.originalSources.map((r) => `0:${r.page}:${r.boxId}`),
          ...op.revisedSources.map((r) => `1:${r.page}:${r.boxId}`),
        ].some((key) => jobs.has(key));
        const old = previous.get(op.id);
        if (old && !touched && op.id !== selectedId)
          op.reviewStatus = old.reviewStatus;
      }
    e.operations = update.operations;
    e.sourceText = update.sourceText;
    e.sentences = update.sentences;
    for (const op of e.operations)
      if (op.reviewStatus === "NEEDS_REVIEW" && queue.length > budget)
        op.ocrUncertainty.push(
          `Targeted automatic rechecks are limited to ${budget} source regions per run. Unchecked evidence stays NEEDS_REVIEW; selected regions can be rechecked manually.`,
        );
  }
  result.stages.push({
    name: selectedId
      ? "Selected difference OCR recheck"
      : "Targeted OCR evidence review",
    state: queue.length > budget ? "incomplete" : "complete",
    detail: `${completed} source regions reprocessed at scale ${scale}; ${Math.max(0, queue.length - budget)} beyond the automatic budget. Recognition disagreements never replace authoritative text.`,
  });
}
export async function manualRecheck(
  result: ComparisonResult,
  files: [File, File],
  selected: string,
  progress: (p: Progress) => void,
) {
  const [{ openPDF }, { OCRClient }, { EngineWorker }] = await Promise.all([
    import("../pdf/document"),
    import("../ocr/client"),
    import("../../workers/client"),
  ]);
  const clone = structuredClone(result),
    ocr = new OCRClient(),
    worker = new EngineWorker();
  let a: Awaited<ReturnType<typeof openPDF>> | null = null,
    b: Awaited<ReturnType<typeof openPDF>> | null = null;
  try {
    a = await openPDF(files[0]);
    b = await openPDF(files[1]);
    await recheckEvidence(
      clone,
      [a.document, b.document],
      ocr,
      worker,
      new AbortController().signal,
      progress,
      6,
      selected,
    );
    return clone;
  } finally {
    ocr.dispose();
    worker.terminate();
    await Promise.allSettled([a?.destroy(), b?.destroy()]);
  }
}
export type RecheckSettings = Settings;
