import pixelmatch from "pixelmatch";
import type { PixelInput, Region, VisualResult } from "../../types";
export function differenceMask(input: PixelInput): {
  data: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const data = new Uint8ClampedArray(input.width * input.height * 4);
  for (let i = 0; i < data.length; i += 4)
    if (
      input.original[i] !== input.revised[i] ||
      input.original[i + 1] !== input.revised[i + 1] ||
      input.original[i + 2] !== input.revised[i + 2] ||
      input.original[i + 3] !== input.revised[i + 3]
    ) {
      data[i] = 240;
      data[i + 1] = 70;
      data[i + 2] = 30;
      data[i + 3] = 210;
    }
  return { data, width: input.width, height: input.height };
}
function gray(data: Uint8ClampedArray): Uint8ClampedArray {
  const out = data.slice();
  let sum = 0;
  for (let i = 0; i < out.length; i += 4)
    sum += 0.299 * out[i] + 0.587 * out[i + 1] + 0.114 * out[i + 2];
  const mean = sum / (out.length / 4);
  for (let i = 0; i < out.length; i += 4) {
    const g = Math.min(
      255,
      Math.max(
        0,
        0.299 * out[i] + 0.587 * out[i + 1] + 0.114 * out[i + 2] + 240 - mean,
      ),
    );
    out[i] = out[i + 1] = out[i + 2] = g;
  }
  return out;
}
export function comparePixels(input: PixelInput): VisualResult {
  const { original: a, revised: b, width, height } = input;
  let exactPixels = 0;
  const tiles = new Map<string, Region>();
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (
        a[i] !== b[i] ||
        a[i + 1] !== b[i + 1] ||
        a[i + 2] !== b[i + 2] ||
        a[i + 3] !== b[i + 3]
      ) {
        exactPixels++;
        const tx = Math.floor(x / 24),
          ty = Math.floor(y / 24),
          key = `${tx},${ty}`,
          box = tiles.get(key);
        if (box) {
          const right = Math.max(box.x + box.width, x + 1),
            bottom = Math.max(box.y + box.height, y + 1);
          box.x = Math.min(box.x, x);
          box.y = Math.min(box.y, y);
          box.width = right - box.x;
          box.height = bottom - box.y;
          box.pixels++;
        } else tiles.set(key, { x, y, width: 1, height: 1, pixels: 1 });
      }
    }
  // Connected tile components retain even a single changed pixel; no area filtering.
  const regions: Region[] = [];
  while (tiles.size) {
    const key = tiles.keys().next().value!;
    const seed = tiles.get(key)!;
    tiles.delete(key);
    const stack = [key],
      r = { ...seed };
    while (stack.length) {
      const [x, y] = stack.pop()!.split(",").map(Number);
      for (const [dx, dy] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const next = `${x + dx},${y + dy}`,
          t = tiles.get(next);
        if (!t) continue;
        tiles.delete(next);
        stack.push(next);
        const right = Math.max(r.x + r.width, t.x + t.width),
          bottom = Math.max(r.y + r.height, t.y + t.height);
        r.x = Math.min(r.x, t.x);
        r.y = Math.min(r.y, t.y);
        r.width = right - r.x;
        r.height = bottom - r.y;
        r.pixels += t.pixels;
      }
    }
    regions.push(r);
  }
  const tolerantPixels = pixelmatch(
    input.preprocessing ? gray(a) : a,
    input.preprocessing ? gray(b) : b,
    undefined,
    width,
    height,
    { threshold: input.threshold, includeAA: true },
  );
  return {
    width,
    height,
    exactPixels,
    totalPixels: width * height,
    percentage: (100 * exactPixels) / (width * height),
    tolerantPixels,
    regions: regions.sort((x, y) => x.y - y.y || x.x - y.x),
    dimensionsDiffer:
      input.originalWidth !== input.revisedWidth ||
      input.originalHeight !== input.revisedHeight,
    preprocessingApplied: input.preprocessing,
  };
}
