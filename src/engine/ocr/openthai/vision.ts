// Adapted from iApp OpenThai v2.2.1 line_engine.py (Apache-2.0). See vendor/openthai/NOTICE.
import type * as OpenCV from "@techstark/opencv-js";
import Clipper from "clipper-lib";
import type { Quad } from "../types";
export type CV = typeof OpenCV;
export type Mat = OpenCV.Mat;
export const median = (values: number[]) => {
  const a = values.slice().sort((x, y) => x - y),
    n = a.length;
  return n ? (n % 2 ? a[n >> 1] : (a[(n >> 1) - 1] + a[n >> 1]) / 2) : 0;
};
export const mean = (v: number[]) =>
  v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
export const norm = (a: number[], b: number[]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);
export const roundEven = (x: number) => {
  const f = Math.floor(x),
    d = x - f;
  return d === 0.5 ? (f % 2 ? f + 1 : f) : Math.round(x);
};
export const extent = (b: Quad): [number, number, number, number] => [
  Math.min(...b.map((p) => p[0])),
  Math.max(...b.map((p) => p[0])),
  Math.min(...b.map((p) => p[1])),
  Math.max(...b.map((p) => p[1])),
];
export function orderPoints(points: number[][]): Quad {
  points = points.slice().sort((a, b) => a[0] - b[0]);
  const l = points.slice(0, 2).sort((a, b) => a[1] - b[1]),
    r = points.slice(2).sort((a, b) => a[1] - b[1]);
  return [l[0], r[0], r[1], l[1]] as Quad;
}
export function miniBox(cv: CV, contour: Mat): { box: Quad; side: number } {
  const r = cv.minAreaRect(contour);
  return {
    box: orderPoints(cv.RotatedRect.points(r).map((p) => [p.x, p.y])),
    side: Math.min(r.size.width, r.size.height),
  };
}
export function lineHeight(boxes: Quad[]): number {
  const hs = boxes.map((b) => Math.max(norm(b[0], b[3]), 1)),
    lines = hs.filter((h, i) => norm(boxes[i][0], boxes[i][1]) >= 2 * h);
  return boxes.length ? median(lines.length >= 3 ? lines : hs) : 1;
}
export function pageSkew(boxes: Quad[]): number {
  return median(
    boxes
      .filter((b) => norm(b[0], b[1]) >= 3 * Math.max(norm(b[0], b[3]), 1))
      .map(
        (b) =>
          (Math.atan2(b[1][1] - b[0][1], b[1][0] - b[0][0]) * 180) / Math.PI,
      ),
  );
}
export const vertical = (b: Quad, ratio = 2) =>
  norm(b[0], b[3]) >= ratio * Math.max(norm(b[0], b[1]), 1)
    ? 1
    : norm(b[0], b[1]) >= ratio * Math.max(norm(b[0], b[3]), 1)
      ? -1
      : 0;
export function unclip(cv: CV, b: Quad, ratio: number): Quad | null {
  const contour = cv.matFromArray(4, 1, cv.CV_32FC2, b.flat());
  try {
    const area = cv.contourArea(contour, false),
      length = cv.arcLength(contour, true);
    if (!length) return null;
    const offset = new Clipper.ClipperOffset(),
      out: { X: number; Y: number }[][] = [];
    offset.AddPath(
      b.map((p) => ({ X: Math.trunc(p[0]), Y: Math.trunc(p[1]) })),
      Clipper.JoinType.jtRound,
      Clipper.EndType.etClosedPolygon,
    );
    offset.Execute(out, (area * ratio) / length);
    if (!out.length) return null;
    const poly = cv.matFromArray(
      out[0].length,
      1,
      cv.CV_32FC2,
      out[0].flatMap((p) => [p.X, p.Y]),
    );
    try {
      return miniBox(cv, poly).box;
    } finally {
      poly.delete();
    }
  } finally {
    contour.delete();
  }
}
export function boxScore(
  cv: CV,
  prob: Float32Array,
  w: number,
  h: number,
  b: Quad,
): number {
  const [l, r, t, bt] = extent(b),
    x0 = Math.max(0, Math.min(w - 1, Math.floor(l))),
    x1 = Math.max(0, Math.min(w - 1, Math.ceil(r))),
    y0 = Math.max(0, Math.min(h - 1, Math.floor(t))),
    y1 = Math.max(0, Math.min(h - 1, Math.ceil(bt))),
    rw = x1 - x0 + 1,
    rh = y1 - y0 + 1;
  const mask = cv.Mat.zeros(rh, rw, cv.CV_8UC1),
    poly = cv.matFromArray(
      4,
      1,
      cv.CV_32SC2,
      b.flatMap((p) => [Math.trunc(p[0] - x0), Math.trunc(p[1] - y0)]),
    ),
    vec = new cv.MatVector();
  try {
    vec.push_back(poly);
    cv.fillPoly(mask, vec, new cv.Scalar(1));
    let sum = 0,
      n = 0;
    for (let y = 0; y < rh; y++)
      for (let x = 0; x < rw; x++)
        if (mask.data[y * rw + x]) {
          sum += prob[(y + y0) * w + x + x0];
          n++;
        }
    return n ? sum / n : 0;
  } finally {
    mask.delete();
    poly.delete();
    vec.delete();
  }
}
export function cropLine(cv: CV, img: Mat, b: Quad): Mat {
  const w = Math.max(
      1,
      Math.trunc(Math.max(norm(b[0], b[1]), norm(b[2], b[3]))),
    ),
    h = Math.max(1, Math.trunc(Math.max(norm(b[0], b[3]), norm(b[1], b[2]))));
  const src = cv.matFromArray(4, 1, cv.CV_32FC2, b.flat()),
    dst = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w, 0, w, h, 0, h]),
    m = cv.getPerspectiveTransform(src, dst),
    out = new cv.Mat();
  try {
    cv.warpPerspective(
      img,
      out,
      m,
      new cv.Size(w, h),
      cv.INTER_CUBIC,
      cv.BORDER_REPLICATE,
    );
    return out;
  } finally {
    src.delete();
    dst.delete();
    m.delete();
  }
}
export function resize(
  cv: CV,
  img: Mat,
  w: number,
  h: number,
  interpolation = cv.INTER_LINEAR,
): Mat {
  const out = new cv.Mat();
  cv.resize(img, out, new cv.Size(w, h), 0, 0, interpolation);
  return out;
}
export function rotate(cv: CV, img: Mat, k: number): Mat {
  const out = new cv.Mat();
  cv.rotate(
    img,
    out,
    k === 1
      ? cv.ROTATE_90_COUNTERCLOCKWISE
      : k === -1
        ? cv.ROTATE_90_CLOCKWISE
        : cv.ROTATE_180,
  );
  return out;
}
export function flatten(cv: CV, gray: Mat): Mat {
  const h = gray.rows,
    w = gray.cols,
    k = Math.max(2, Math.floor(h / 6)),
    bg = new Uint8Array(w),
    win = Math.max(3, Math.min(h | 1, 255));
  for (let x = 0; x < w; x++) {
    const vals: number[] = [];
    for (let y = 0; y < Math.min(k, h); y++) vals.push(gray.data[y * w + x]);
    for (let y = Math.max(0, h - k); y < h; y++)
      vals.push(gray.data[y * w + x]);
    bg[x] = Math.trunc(median(vals));
  }
  const source = cv.matFromArray(3, w, cv.CV_8UC1, [...bg, ...bg, ...bg]),
    smooth = new cv.Mat();
  try {
    cv.medianBlur(source, smooth, win);
    const diff = new Float32Array(h * w),
      hist = new Uint32Array(256);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        diff[i] = Math.abs(gray.data[i] - smooth.data[w + x]);
        hist[Math.trunc(diff[i])]++;
      }
    let cumulative = 0,
      hi = 255;
    for (let i = 0; i < 256; i++) {
      cumulative += hist[i];
      if (cumulative >= 0.98 * h * w) {
        hi = Math.max(i, 24);
        break;
      }
    }
    const out = new cv.Mat(h, w, cv.CV_8UC1);
    for (let i = 0; i < diff.length; i++)
      out.data[i] = Math.trunc(255 - Math.min(255, (diff[i] * 255) / hi));
    return out;
  } finally {
    source.delete();
    smooth.delete();
  }
}
export function prepCrop(cv: CV, crop: Mat): Mat {
  const scaled = resize(
      cv,
      crop,
      Math.max(1, Math.ceil((48 * crop.cols) / Math.max(crop.rows, 1))),
      48,
    ),
    gray = new cv.Mat();
  try {
    cv.cvtColor(scaled, gray, cv.COLOR_BGR2GRAY);
    return flatten(cv, gray);
  } finally {
    scaled.delete();
    gray.delete();
  }
}
export function splitOne(cv: CV, img: Mat, b: Quad, ratio = 1.2): Quad[] {
  const c = cropLine(cv, img, b);
  try {
    const h = c.rows,
      w = c.cols;
    if (w < 4 * h || h < 4) return [b];
    const g = new cv.Mat();
    cv.cvtColor(c, g, cv.COLOR_BGR2GRAY);
    const flat = flatten(cv, g);
    g.delete();
    try {
      const segs: [number, number][] = [];
      let start: number | null = null,
        blank = 0;
      for (let x = 0; x < w; x++) {
        let on = false;
        for (let y = 0; y < h; y++)
          if (flat.data[y * w + x] < 128) {
            on = true;
            break;
          }
        if (on) {
          if (start === null) start = x;
          else if (blank >= ratio * h) {
            segs.push([start, x - blank]);
            start = x;
          }
          blank = 0;
        } else if (start !== null) blank++;
      }
      if (start !== null) segs.push([start, w - blank]);
      if (
        !segs.length ||
        (segs.length === 1 &&
          segs[0][0] < ratio * h &&
          w - segs[0][1] < ratio * h)
      )
        return [b];
      return segs.map(([x0, x1]) => {
        const t0 = Math.max(0, (x0 - 0.15 * h) / w),
          t1 = Math.min(1, (x1 + 0.15 * h) / w);
        const point = (
          a: number[],
          c: number[],
          t: number,
        ): [number, number] => [
          a[0] + t * (c[0] - a[0]),
          a[1] + t * (c[1] - a[1]),
        ];
        return [
          point(b[0], b[1], t0),
          point(b[0], b[1], t1),
          point(b[3], b[2], t1),
          point(b[3], b[2], t0),
        ];
      });
    } finally {
      flat.delete();
    }
  } finally {
    c.delete();
  }
}
export function nineWindow(cv: CV, line: Mat, x0: number, x1: number): Mat {
  const gray = new cv.Mat();
  cv.cvtColor(line, gray, cv.COLOR_BGR2GRAY);
  const h = gray.rows,
    w = gray.cols,
    cx = ((x0 + x1) / 2) * w,
    a = roundEven(cx - h),
    b = roundEven(cx + h),
    left = Math.max(0, -a),
    right = Math.max(0, b - w);
  const roi = gray.roi(
      new cv.Rect(
        Math.max(0, a),
        0,
        Math.max(1, Math.min(w, b) - Math.max(0, a)),
        h,
      ),
    ),
    padded = new cv.Mat();
  try {
    cv.copyMakeBorder(roi, padded, 0, 0, left, right, cv.BORDER_REPLICATE);
    const scaled = resize(
      cv,
      padded,
      96,
      48,
      h > 48 ? cv.INTER_AREA : cv.INTER_LINEAR,
    );
    try {
      const center = scaled.roi(new cv.Rect(8, 0, 80, 48));
      try {
        return center.clone();
      } finally {
        center.delete();
      }
    } finally {
      scaled.delete();
    }
  } finally {
    gray.delete();
    roi.delete();
    padded.delete();
  }
}
