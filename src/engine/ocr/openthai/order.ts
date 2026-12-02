// Port of OpenThai v2.2.1 reading-order rules; Apache-2.0.
import type { Quad } from "../types";
import { extent, lineHeight, mean, median, norm, pageSkew } from "./vision";
type Ext = [number, number, number, number];
const gaps = (intervals: [number, number][], min: number) => {
  intervals.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let reach = intervals[0]?.[1] ?? 0;
  for (const [lo, hi] of intervals.slice(1)) {
    if (lo - reach >= min) out.push([reach, lo]);
    reach = Math.max(reach, hi);
  }
  return out;
};
const enumId = (s: string) => {
  const m = s.match(/^\s*\(?([0-9๐-๙]{1,4})\s*[.)]/);
  return m
    ? Number(m[1].replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0xe50)))
    : null;
};
function prose(col: number[], e: Ext[], h: number, texts: string[]): boolean {
  if (col.length < 12) return false;
  const widths = col.map((i) => e[i][1] - e[i][0]),
    span =
      Math.max(...col.map((i) => e[i][1])) -
      Math.min(...col.map((i) => e[i][0]));
  if (
    median(widths) < 7 * h ||
    mean(widths.map((w) => (w >= 0.75 * span ? 1 : 0))) < 0.35
  )
    return false;
  const chars = col
    .map((i) => texts[i])
    .join("")
    .replace(/\s/g, "");
  return (
    (chars.match(/[0-9๐-๙]/g)?.length ?? 0) <= 0.3 * chars.length &&
    new Set(col.map((i) => texts[i].trim())).size >= 0.8 * col.length
  );
}
function startRep(lines: string[]): number {
  const st = lines
      .filter((s) => s.trim())
      .map((s) =>
        s
          .trim()
          .replace(/[0-9๐-๙]+/g, "D")
          .slice(0, 3),
      ),
    counts = new Map<string, number>();
  for (const s of st) counts.set(s, (counts.get(s) ?? 0) + 1);
  return st.length
    ? Array.from(counts.values())
        .sort((a, b) => b - a)
        .slice(0, 2)
        .reduce((a, b) => a + b, 0) / st.length
    : 0;
}
function listPair(l: number[], r: number[], texts: string[]): boolean {
  return (
    mean([
      startRep(l.map((i) => texts[i])),
      startRep(r.map((i) => texts[i])),
    ]) >= 0.6
  );
}
function numberedAcross(
  l: number[],
  r: number[],
  e: Ext[],
  h: number,
  texts: string[],
): boolean {
  return (
    l.filter((i) => {
      const a = enumId(texts[i]);
      return (
        a !== null &&
        r.some(
          (j) =>
            enumId(texts[j]) === a + 1 &&
            Math.abs((e[i][2] + e[i][3] - e[j][2] - e[j][3]) / 2) <= 0.5 * h,
        )
      );
    }).length >=
    0.5 * Math.min(l.length, r.length)
  );
}
function nextTo(side: number[], e: Ext[], h: number, right: boolean): number[] {
  if (!side.length) return side;
  const g = gaps(
    side.map((i) => [e[i][0], e[i][1]]),
    0.8 * h,
  );
  return !g.length
    ? side
    : side.filter((i) =>
        right ? e[i][0] >= g[g.length - 1][1] : e[i][1] <= g[0][0],
      );
}
function columnsOK(
  l: number[],
  r: number[],
  e: Ext[],
  h: number,
  texts: string[],
) {
  return (
    prose(l, e, h, texts) &&
    prose(r, e, h, texts) &&
    !numberedAcross(l, r, e, h, texts) &&
    !listPair(l, r, texts)
  );
}
function blocks(
  idx: number[],
  e: Ext[],
  h: number,
  texts: string[],
  depth = 0,
): number[][] {
  if (idx.length < 6 || depth > 12) return [idx];
  const cuts: { width: number; l: number[]; r: number[] }[] = [];
  for (const [g0, g1] of gaps(
    idx.map((i) => [e[i][0], e[i][1]]),
    0.8 * h,
  )) {
    const l = idx.filter((i) => e[i][1] <= g0),
      r = idx.filter((i) => e[i][0] >= g1);
    if (columnsOK(nextTo(l, e, h, true), nextTo(r, e, h, false), e, h, texts))
      cuts.push({ width: g1 - g0, l, r });
  }
  if (cuts.length) {
    const c = cuts.sort((a, b) => b.width - a.width)[0];
    return [
      ...blocks(c.l, e, h, texts, depth + 1),
      ...blocks(c.r, e, h, texts, depth + 1),
    ];
  }
  const hg = gaps(
    idx.map((i) => [e[i][2], e[i][3]]),
    0.8 * h,
  );
  if (hg.length) {
    const [g0, g1] = hg.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
    return [
      ...blocks(
        idx.filter((i) => e[i][3] <= g0),
        e,
        h,
        texts,
        depth + 1,
      ),
      ...blocks(
        idx.filter((i) => e[i][2] >= g1),
        e,
        h,
        texts,
        depth + 1,
      ),
    ];
  }
  return banded(idx, e, h, texts, depth) ?? [idx];
}
function banded(
  idx: number[],
  e: Ext[],
  h: number,
  texts: string[],
  depth: number,
): number[][] | null {
  const x0 = Math.min(...idx.map((i) => e[i][0])),
    x1 = Math.max(...idx.map((i) => e[i][1])),
    wide = idx.filter((i) => e[i][1] - e[i][0] >= 0.55 * (x1 - x0));
  if (wide.length > 0.15 * idx.length) return null;
  const rest = idx.filter((i) => !wide.includes(i));
  if (rest.length < 24) return null;
  const lo = Math.trunc(x0 + 0.15 * (x1 - x0)),
    n = Math.trunc(0.7 * (x1 - x0)) + 1,
    cover = new Int32Array(n);
  for (const i of rest) {
    const a = Math.max(0, Math.trunc(e[i][0]) - lo),
      b = Math.min(n, Math.ceil(e[i][1]) - lo);
    for (let x = a; x < b; x++) cover[x]++;
  }
  const runs: [number, number][] = [];
  let start: number | null = null;
  for (let x = 0; x <= n; x++) {
    const free =
      x < n && cover[x] <= Math.max(1, Math.trunc(0.03 * rest.length));
    if (free && start === null) start = x;
    else if (!free && start !== null) {
      if (x - start >= 0.4 * h) runs.push([lo + start, lo + x]);
      start = null;
    }
  }
  let best: [number, number] | null = null;
  for (let k = 0; k < runs.length; k++) {
    const [g0, g1] = runs[k],
      l = rest.filter(
        (i) => e[i][1] <= g0 && (k === 0 || e[i][0] >= runs[k - 1][1]),
      ),
      r = rest.filter(
        (i) =>
          e[i][0] >= g1 && (k === runs.length - 1 || e[i][1] <= runs[k + 1][0]),
      );
    if (columnsOK(l, r, e, h, texts) && (!best || g1 - g0 > best[1] - best[0]))
      best = [g0, g1];
  }
  if (!best) return null;
  const [g0, g1] = best,
    mid = rest.filter((i) => e[i][0] < g0 && e[i][1] > g1),
    cy = (i: number) => (e[i][2] + e[i][3]) / 2,
    cx = (i: number) => (e[i][0] + e[i][1]) / 2,
    seps = [...wide, ...mid].sort((a, b) => cy(a) - cy(b)),
    out: number[][] = [];
  for (let b = 0; b <= seps.length; b++) {
    const bottom = b ? cy(seps[b - 1]) : -Infinity,
      top = b < seps.length ? cy(seps[b]) : Infinity,
      band = rest.filter(
        (i) => !mid.includes(i) && bottom < cy(i) && cy(i) <= top,
      );
    for (const side of [
      band.filter((i) => cx(i) < (g0 + g1) / 2),
      band.filter((i) => cx(i) >= (g0 + g1) / 2),
    ])
      if (side.length) out.push(...blocks(side, e, h, texts, depth + 1));
    if (b < seps.length) out.push([seps[b]]);
  }
  return out;
}
export function readingOrder(boxes: Quad[], texts: string[]): number[][] {
  if (!boxes.length) return [];
  const angle = (-pageSkew(boxes) * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle),
    e = boxes.map((b) =>
      extent(b.map(([x, y]) => [c * x - s * y, s * x + c * y]) as Quad),
    ),
    flat = boxes.map(extent),
    h = lineHeight(boxes),
    idx = boxes.map((_, i) => i);
  let bs = blocks(idx, e, h, texts);
  if (angle) {
    const alt = blocks(idx, flat, h, texts);
    if (alt.length > bs.length) bs = alt;
  }
  const cy = e.map((b) => (b[2] + b[3]) / 2),
    cx = e.map((b) => (b[0] + b[1]) / 2),
    hs = boxes.map((b) => Math.max(norm(b[0], b[3]), 1)),
    tol = 0.5 * h,
    out: number[][] = [];
  for (const blk of bs) {
    let full = blk.filter((i) => hs[i] >= 0.6 * h);
    if (!full.length) full = blk.slice();
    const small = blk.filter((i) => !full.includes(i)),
      rows: number[][] = [];
    for (const i of full.sort((a, b) => cy[a] - cy[b])) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(cy[i] - mean(last.map((j) => cy[j]))) <= tol)
        last.push(i);
      else rows.push([i]);
    }
    const centres = rows.map((r) => mean(r.map((i) => cy[i])));
    for (const i of small) {
      const distances = centres.map((v) => Math.abs(cy[i] - v)),
        min = Math.min(...distances);
      if (distances.length && min <= tol + 0.5 * hs[i])
        rows[distances.indexOf(min)].push(i);
      else {
        rows.push([i]);
        centres.push(cy[i]);
      }
    }
    out.push(
      ...rows
        .map((r, i) => ({ r, i }))
        .sort((a, b) => centres[a.i] - centres[b.i])
        .map(({ r }) => r.sort((a, b) => cx[a] - cx[b])),
    );
  }
  return out;
}
