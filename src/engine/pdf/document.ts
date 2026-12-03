import {
  getDocument,
  GlobalWorkerOptions,
  AnnotationMode,
  AnnotationType,
  OPS,
  Util,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import pdfWorkerURL from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { normalizeText } from "../text/diff";
import { assessText } from "./reliability";
import { nativeEvidence } from "../localization/native";
import { fingerprint as textFingerprint } from "../logical/normalize";
import type { DocumentInfo, PageInfo, Progress, TextBox } from "../../types";
GlobalWorkerOptions.workerSrc = pdfWorkerURL;
export interface OpenPDF {
  document: PDFDocumentProxy;
  destroy: () => Promise<void>;
}
export async function openPDF(
  file: File,
  signal?: AbortSignal,
): Promise<OpenPDF> {
  const loading = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: "/vendor/pdf/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/vendor/pdf/standard_fonts/",
    wasmUrl: "/vendor/pdf/wasm/",
    isEvalSupported: false,
    useSystemFonts: false,
  });
  const abort = () => {
    void loading.destroy();
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const document = await loading.promise;
    return {
      document,
      destroy: async () => {
        signal?.removeEventListener("abort", abort);
        await loading.destroy();
      },
    };
  } catch (e) {
    signal?.removeEventListener("abort", abort);
    if (signal?.aborted)
      throw new DOMException("Comparison cancelled", "AbortError");
    if (e instanceof Error && e.name === "PasswordException")
      throw new Error(
        "This PDF is password-protected. Export an unlocked copy locally and try again.",
      );
    throw new Error(
      `PDF could not be opened: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}
export async function renderPage(
  document: PDFDocumentProxy,
  pageNumber: number,
  scale: number,
  annotations = false,
  signal?: AbortSignal,
): Promise<HTMLCanvasElement> {
  signal?.throwIfAborted();
  const page = await document.getPage(pageNumber),
    viewport = page.getViewport({ scale }),
    canvas = window.document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  if (canvas.width * canvas.height > 24_000_000) {
    canvas.width = canvas.height = 1;
    throw new Error(
      "Page render exceeds the 24 million pixel memory guard. Reduce the rendering resolution.",
    );
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas context unavailable");
  const task = page.render({
      canvas,
      canvasContext: ctx,
      viewport,
      annotationMode: annotations
        ? AnnotationMode.ENABLE
        : AnnotationMode.DISABLE,
      background: "rgb(255,255,255)",
    }),
    cancel = () => task.cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    await task.promise;
    return canvas;
  } catch (e) {
    canvas.width = canvas.height = 1;
    if (signal?.aborted)
      throw new DOMException("Comparison cancelled", "AbortError");
    throw e;
  } finally {
    signal?.removeEventListener("abort", cancel);
    page.cleanup();
  }
}
export async function extractPDF(
  open: OpenPDF,
  progress: (p: Progress) => void,
  signal: AbortSignal,
  label: string,
): Promise<DocumentInfo> {
  const pdf = open.document;
  if (pdf.numPages > 600)
    throw new Error(
      "The MVP supports up to 600 pages per PDF. Split this document locally before comparison.",
    );
  const meta = await pdf.getMetadata(),
    info = meta.info as Record<string, unknown>,
    fields = await pdf.getFieldObjects(),
    pages: PageInfo[] = [];
  let signatures = 0;
  for (let n = 1; n <= pdf.numPages; n++) {
    signal.throwIfAborted();
    const page = await pdf.getPage(n),
      viewport = page.getViewport({ scale: 1 }),
      content = await page.getTextContent(),
      boxes: TextBox[] = [];
    let text = "",
      lastY: number | null = null;
    for (const item of content.items) {
      if (!("str" in item)) continue;
      const y = item.transform[5];
      if (
        lastY !== null &&
        Math.abs(lastY - y) > Math.max(2, item.height * 0.4) &&
        text &&
        !text.endsWith("\n")
      )
        text += "\n";
      text += item.str + (item.hasEOL ? "\n" : " ");
      lastY = y;
      const tx = Util.transform(viewport.transform, item.transform),
        length = Math.hypot(tx[0], tx[1]) || 1,
        fh = Math.hypot(tx[2], tx[3]) || item.height,
        ux = tx[0] / length,
        uy = tx[1] / length,
        vx = tx[2] / (fh || 1),
        vy = tx[3] / (fh || 1),
        corners = [
          [tx[4], tx[5]],
          [tx[4] + ux * item.width, tx[5] + uy * item.width],
          [tx[4] + vx * fh, tx[5] + vy * fh],
          [
            tx[4] + ux * item.width + vx * fh,
            tx[5] + uy * item.width + vy * fh,
          ],
        ],
        xs = corners.map((p) => p[0]),
        ys = corners.map((p) => p[1]);
      boxes.push({
        id: `native-${n}-${boxes.length}`,
        source: "native",
        confidence: null,
        text: item.str,
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      });
    }
    const native = await nativeEvidence(page, boxes);
    const reliability = assessText(text),
      annotations = await page.getAnnotations(),
      sigs = annotations.filter(
        (a) =>
          a.fieldType === "Sig" ||
          (a.annotationType === AnnotationType.WIDGET && a.fieldType === "Sig"),
      ).length;
    const nativeMapped = Object.values(native.localizations)
      .flat()
      .reduce((n, l) => n + l.text.replace(/\s/g, "").length, 0);
    if (
      !reliability.usable &&
      !native.images.length &&
      reliability.reasons.every((r) => r.startsWith("Fewer than 12")) &&
      nativeMapped >= text.replace(/\s/g, "").length * 0.9
    ) {
      reliability.usable = true;
      reliability.reasons = [];
    }
    // A small valid caption/header over an image can be an incomplete text layer.
    // Presence of any valid text alone does not exempt an image-heavy page from OCR.
    if (reliability.usable && text.trim().length < 220) {
      const operators = await page.getOperatorList();
      if (
        operators.fnArray.some(
          (op) =>
            op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject,
        )
      ) {
        reliability.usable = false;
        reliability.reasons.push(
          "Sparse native text over raster images; potentially incomplete text layer requires OCR.",
        );
      }
    }
    signatures += sigs;
    page.cleanup();
    const canvas = await renderPage(
        pdf,
        n,
        Math.min(0.35, 180 / Math.max(viewport.width, viewport.height)),
        false,
        signal,
      ),
      ctx = canvas.getContext("2d")!,
      image = ctx.getImageData(0, 0, canvas.width, canvas.height),
      fingerprint = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", image.data)),
        (v) => v.toString(16).padStart(2, "0"),
      ).join("");
    const tiny = window.document.createElement("canvas");
    tiny.width = 17;
    tiny.height = 16;
    const tc = tiny.getContext("2d")!;
    tc.drawImage(canvas, 0, 0, 17, 16);
    const p = tc.getImageData(0, 0, 17, 16).data;
    let perceptualHash = "";
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const a = (y * 17 + x) * 4,
          b = a + 4;
        perceptualHash +=
          p[a] + p[a + 1] + p[a + 2] > p[b] + p[b + 1] + p[b + 2] ? "1" : "0";
      }
    canvas.width = canvas.height = tiny.width = tiny.height = 1;
    pages.push({
      page: n,
      width: viewport.width,
      height: viewport.height,
      rotation: page.rotate,
      text,
      normalized: normalizeText(reliability.canonical),
      textSource: reliability.usable ? "native" : "unavailable",
      textReliability: reliability,
      confidence: null,
      boxes,
      localizations: native.localizations,
      nativeGlyphsReliable:
        reliability.usable ||
        (nativeMapped > 0 &&
          nativeMapped >= text.replace(/\s/g, "").length * 0.9 &&
          reliability.reasons.every(
            (r) => r.startsWith("Fewer") || r.startsWith("Sparse native"),
          )),
      imageBounds: native.images,
      localizationIssues: native.issues,
      fingerprint,
      perceptualHash,
      annotations: annotations.length,
      annotationFingerprint: textFingerprint(
        JSON.stringify(
          annotations.map((a) => ({
            type: a.annotationType,
            rect: a.rect,
            contents: a.contentsObj,
            color: a.color,
            quadPoints: a.quadPoints,
            appearance: a.appearance,
          })),
        ),
      ),
      signatures: sigs,
    });
    progress({
      stage: "PDF structure & page fingerprints",
      detail: `${label} · page ${n} of ${pdf.numPages}`,
      value: 15 + (20 * n) / pdf.numPages,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const metadata: Record<string, string> = {
    AnnotationCounts: JSON.stringify(pages.map((p) => p.annotations)),
    AnnotationRendering: "Excluded from content comparison",
    FormFields: JSON.stringify(fields ?? {}),
  };
  for (const key of [
    "Title",
    "Author",
    "Creator",
    "Producer",
    "CreationDate",
    "ModDate",
    "PDFFormatVersion",
    "IsAcroFormPresent",
    "IsXFAPresent",
    "IsSignaturesPresent",
  ])
    metadata[key] = String(info[key] ?? "Not supplied");
  return {
    pages,
    metadata,
    forms: Object.keys(fields ?? {}),
    encrypted: !!info.EncryptFilterName,
    signatures,
    signatureValidation: "not-implemented",
    pdfVersion: String(info.PDFFormatVersion ?? "Unavailable"),
  };
}
export function paddedPixels(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): Uint8ClampedArray {
  const copy = window.document.createElement("canvas");
  copy.width = width;
  copy.height = height;
  const ctx = copy.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(canvas, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  copy.width = copy.height = 1;
  return pixels;
}
