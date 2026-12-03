import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageInfo, TextBox } from "../../types";
import type { EngineWorker } from "../../workers/client";
import { renderPage } from "../pdf/document";
import { graphemes } from "../localization/text";
import {
  polygonBounds,
  type Bounds,
  type LocatedText,
} from "../localization/types";
import {
  area,
  includedPoint,
  intersection,
  union,
  type PageLayout,
  type LayoutOverride,
} from "./types";
import { applyLayoutOverride, repeatedMargins } from "./analyze";
export async function pageLayout(
  pdf: PDFDocumentProxy,
  page: PageInfo,
  worker: EngineWorker,
  signal: AbortSignal,
) {
  const canvas = await renderPage(
    pdf,
    page.page,
    Math.min(1.5, 1000 / Math.max(page.width, page.height)),
    false,
    signal,
  );
  try {
    return await worker.run<PageLayout>({
      kind: "layout",
      input: {
        rgba: canvas
          .getContext("2d")!
          .getImageData(0, 0, canvas.width, canvas.height).data,
        width: canvas.width,
        height: canvas.height,
        pdfWidth: page.width,
        pdfHeight: page.height,
        page: page.page,
        nativeBoxes: page.boxes,
        nativeReliable:
          page.textSource === "native" || !!page.nativeGlyphsReliable,
        images: page.imageBounds ?? [],
      },
    });
  } finally {
    canvas.width = canvas.height = 1;
  }
}
export function prepareLayouts(
  pages: PageInfo[],
  hash: string,
  side: "original" | "revised",
  edits: LayoutOverride[],
  all = false,
) {
  repeatedMargins(pages);
  for (const page of pages) {
    if (!page.layout) continue;
    page.layout = applyLayoutOverride(
      page.layout,
      edits.find(
        (e) =>
          e.documentHash === hash && e.side === side && e.page === page.page,
      ),
      all,
    );
    page.allBoxes = page.boxes;
    page.nativeText ??= page.text;
    if (page.textSource !== "native" && !page.nativeGlyphsReliable) continue;
    page.textSource = "native";
    const boxes: TextBox[] = [],
      locations: Record<string, LocatedText[]> = {};
    for (const box of page.boxes) {
      const original = page.localizations?.[box.id ?? ""] ?? [],
        segments = graphemes(box.text);
      let start = -1,
        end = 0;
      const finish = () => {
        if (start < 0) return;
        const text = box.text.slice(start, end),
          mapped = original.filter((l) => l.start >= start && l.end <= end);
        const bounds = mapped.length
            ? union(mapped.map((l) => polygonBounds(l.polygon)))
            : box,
          id =
            start === 0 && end === box.text.length
              ? box.id!
              : `${box.id}:body:${start}-${end}`;
        boxes.push({ ...box, ...bounds, id, text, source: "native" });
        locations[id] = mapped.map((l) => ({
          ...l,
          start: l.start - start,
          end: l.end - start,
        }));
        start = -1;
      };
      if (!original.length) {
        if (
          includedPoint(
            page.layout,
            box.x + box.width / 2,
            box.y + box.height / 2,
          )
        )
          boxes.push({ ...box, source: "native" });
        continue;
      }
      for (const g of segments) {
        const loc = original.filter((l) => l.start < g.end && l.end > g.start),
          b = loc.length
            ? union(loc.map((l) => polygonBounds(l.polygon)))
            : box,
          keep = !g.text.trim()
            ? start >= 0
            : includedPoint(page.layout, b.x + b.width / 2, b.y + b.height / 2);
        if (keep) {
          if (start < 0) start = g.start;
          end = g.end;
        } else finish();
      }
      finish();
    }
    page.boxes = boxes;
    page.localizations = locations;
    page.text = boxes.map((b) => b.text).join("\n");
    page.normalized = page.text.normalize("NFC").replace(/\s+/g, " ").trim();
    for (const r of page.layout.regions)
      if (r.included) {
        const chars = boxes
          .filter((b) => area(intersection(b, r.box)) > area(b) * 0.5)
          .reduce((n, b) => n + b.text.trim().length, 0);
        const coverage =
          boxes.reduce((n, b) => n + area(intersection(b, r.box)), 0) /
          Math.max(1, area(r.box));
        r.nativeCovered =
          chars >= 2 &&
          (r.kind !== "TABLE" || (chars >= 6 && coverage > 0.025));
      }
    page.bodyOCRRequired = page.layout.regions.some(
      (r) => r.included && !r.nativeCovered,
    );
  }
}
export function regionInputs(
  page: PageInfo,
  scale: number,
  maskNative = false,
) {
  const layout = page.layout;
  if (!layout) return {};
  const scaled = (b: Bounds): Bounds => ({
    x: b.x * scale,
    y: b.y * scale,
    width: b.width * scale,
    height: b.height * scale,
  });
  const packed: { id: string; box: Bounds }[] = [];
  for (const r of layout.regions
    .filter(
      (r) => r.included && (page.textSource !== "native" || !r.nativeCovered),
    )
    .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)) {
    const existing = packed.find((p) => area(intersection(p.box, r.box)) > 0);
    if (existing) {
      existing.box = union([existing.box, r.box]);
      existing.id += "+" + r.id;
    } else packed.push({ id: r.id, box: r.box });
  }
  return {
    regions: packed.map((r) => ({
      id: r.id,
      box: scaled({
        x: Math.max(0, r.box.x - 2),
        y: Math.max(0, r.box.y - 2),
        width: Math.min(page.width - Math.max(0, r.box.x - 2), r.box.width + 4),
        height: Math.min(
          page.height - Math.max(0, r.box.y - 2),
          r.box.height + 4,
        ),
      }),
    })),
    exclusions: layout.regions
      .filter((r) => !r.included)
      .map((r) => scaled(r.box)),
    includeMasks: layout.inclusions.map(scaled),
    mandatoryExclusions: [
      ...layout.exclusions,
      ...(maskNative && page.textSource === "native"
        ? page.boxes.filter((b) => b.source === "native" && b.text.trim())
        : []),
    ].map(scaled),
    renderScale: scale,
  };
}
