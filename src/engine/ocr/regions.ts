import type { OCRInput, OCRProvider, OCRResult, Quad } from "./types";
import { inside } from "../layout/types";
export async function recognizeRegions(
  provider: OCRProvider,
  input: OCRInput,
  progress: (s: string) => void,
): Promise<OCRResult> {
  if (!input.regions) return provider.recognize(input, progress);
  const started = performance.now(),
    results: OCRResult[] = [],
    transforms: NonNullable<OCRResult["regionTransforms"]> = [];
  let rowOffset = 0;
  for (const region of input.regions) {
    const x = Math.max(0, Math.floor(region.box.x)),
      y = Math.max(0, Math.floor(region.box.y)),
      w = Math.max(0, Math.min(input.width - x, Math.ceil(region.box.width))),
      h = Math.max(0, Math.min(input.height - y, Math.ceil(region.box.height)));
    if (!w || !h) continue;
    const rgba = new Uint8ClampedArray(w * h * 4);
    let ink = 0;
    for (let yy = 0; yy < h; yy++)
      for (let xx = 0; xx < w; xx++) {
        const px = x + xx,
          py = y + yy,
          source = (py * input.width + px) * 4,
          dest = (yy * w + xx) * 4,
          excluded =
            input.mandatoryExclusions?.some((b) => inside(px, py, b)) ||
            (input.exclusions?.some((b) => inside(px, py, b)) &&
              !input.includeMasks?.some((b) => inside(px, py, b)));
        if (excluded) {
          rgba[dest] = rgba[dest + 1] = rgba[dest + 2] = rgba[dest + 3] = 255;
        } else {
          rgba.set(input.rgba.subarray(source, source + 4), dest);
          if (rgba[dest] + rgba[dest + 1] + rgba[dest + 2] < 690) ink++;
        }
      }
    if (!ink) continue;
    progress(`Body region ${results.length + 1}/${input.regions.length}`);
    const r = await provider.recognize(
        { rgba, width: w, height: h, page: input.page },
        progress,
      ),
      map = (q: Quad) => q.map(([a, b]) => [a + x, b + y]) as Quad;
    for (const line of [...r.lines, ...r.dropped]) {
      line.box = map(line.box);
      line.localization = line.localization?.map((l) => ({
        ...l,
        polygon: map(l.polygon),
      }));
      line.page = input.page;
      line.regionId = region.id;
      line.row += rowOffset;
    }
    rowOffset = Math.max(rowOffset, ...r.lines.map((l) => l.row + 1));
    results.push(r);
    transforms.push({
      regionId: region.id,
      crop: { x, y, width: w, height: h },
      cropToRendered: [1, 0, 0, 1, x, y],
      renderedToPDF: [
        1 / (input.renderScale ?? 1),
        0,
        0,
        1 / (input.renderScale ?? 1),
        0,
        0,
      ],
    });
  }
  const lines = results.flatMap((r) => r.lines),
    total = lines.reduce((n, l) => n + l.text.length, 0),
    first = results[0];
  if (!first)
    return {
      text: "",
      lines: [],
      dropped: [],
      confidence: 0,
      page: input.page,
      durationMs: performance.now() - started,
      engine: provider.engine,
      modelVersion: "No included ink regions; inference skipped",
      runtime: "not executed",
      executionProvider: "wasm",
      rotation: 0,
      textAngle: 0,
      warnings: [],
      experimental: provider.engine === "openthai",
      peakMemoryBytes: null,
      memoryMeasurement: "not measured",
      regionTransforms: transforms,
    };
  return {
    ...first,
    text: lines.map((l) => l.text).join("\n"),
    lines,
    dropped: results.flatMap((r) => r.dropped),
    confidence: total
      ? lines.reduce((n, l) => n + l.confidence * l.text.length, 0) / total
      : 0,
    durationMs: performance.now() - started,
    warnings: results.flatMap((r) => r.warnings),
    regionTransforms: transforms,
  };
}
