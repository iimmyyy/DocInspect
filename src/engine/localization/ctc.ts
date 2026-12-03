import type { CharPosition } from "../ocr/openthai/text";
import type { Quad } from "../ocr/types";
import type { LocatedText } from "./types";
import { alignLocalizedText, graphemes } from "./text";
/** Viterbi on actual [time,vocabulary] probabilities; bounded scratch storage, no saved logits. */
export function forceAlignCTC(
  prob: Float32Array,
  time: number,
  classes: number,
  dict: string[],
  target: string,
  stride: number,
  width: number,
): CharPosition[] | null {
  const symbols = Array.from(target),
    lookup = new Map(dict.map((s, i) => [s, i])),
    ids = symbols.map((c) => lookup.get(c) ?? -1);
  if (
    !ids.length ||
    ids.some((i) => i <= 0) ||
    time * (ids.length * 2 + 1) > 2_000_000
  )
    return null;
  const labels = [0, ...ids.flatMap((id) => [id, 0])],
    states = labels.length,
    trace = new Uint8Array(time * states);
  let previous = new Float64Array(states).fill(-Infinity);
  previous[0] = Math.log(Math.max(1e-12, prob[0]));
  previous[1] = Math.log(Math.max(1e-12, prob[ids[0]]));
  for (let t = 1; t < time; t++) {
    const next = new Float64Array(states).fill(-Infinity);
    for (let s = 0; s < states; s++) {
      let best = previous[s],
        step = 0;
      if (s && previous[s - 1] > best) {
        best = previous[s - 1];
        step = 1;
      }
      if (
        s > 1 &&
        labels[s] &&
        labels[s] !== labels[s - 2] &&
        previous[s - 2] > best
      ) {
        best = previous[s - 2];
        step = 2;
      }
      next[s] = best + Math.log(Math.max(1e-12, prob[t * classes + labels[s]]));
      trace[t * states + s] = step;
    }
    previous = next;
  }
  let state =
    previous[states - 1] > previous[states - 2] ? states - 1 : states - 2;
  if (!Number.isFinite(previous[state])) return null;
  const first = ids.map(() => Infinity),
    last = ids.map(() => -1),
    confidence = ids.map(() => 0),
    counts = ids.map(() => 0);
  for (let t = time - 1; t >= 0; t--) {
    if (state % 2) {
      const i = (state - 1) >> 1;
      first[i] = Math.min(first[i], t);
      last[i] = Math.max(last[i], t);
      confidence[i] += prob[t * classes + ids[i]];
      counts[i]++;
    }
    if (t) state -= trace[t * states + state];
  }
  if (counts.some((n) => !n)) return null;
  return symbols.map((c, i) => [
    c,
    Math.min(1, (first[i] * stride) / width),
    Math.min(1, ((last[i] + 1) * stride) / width),
    confidence[i] / counts[i],
  ]);
}
/** Fractional x positions come from measured CTC frames, never uniform character counts. */
export function ctcLocations(
  raw: string,
  text: string,
  chars: CharPosition[] | null,
  box: Quad,
  method: "ctc-viterbi" | "ctc-runs" = "ctc-runs",
): LocatedText[] {
  if (!chars?.length) return [];
  let offset = 0;
  const frames = chars.map((c) => {
    const start = offset;
    offset += c[0].length;
    return {
      text: c[0],
      start,
      end: offset,
      x0: c[1],
      x1: c[2],
      confidence: c[3],
    };
  });
  const pitches = frames
      .flatMap((f, i) =>
        i && f.x0 > frames[i - 1].x0 && !/^\p{M}+$/u.test(f.text)
          ? [f.x0 - frames[i - 1].x0]
          : [],
      )
      .sort((a, b) => a - b),
    pitch = pitches[Math.floor(pitches.length / 2)] ?? 0;
  const locations: LocatedText[] = [];
  for (const g of graphemes(raw)) {
    if (!g.text.trim()) continue;
    const part = frames.filter((f) => f.start < g.end && f.end > g.start);
    if (!part.length) continue;
    let x0 = Math.max(0, part[0].x0 - pitch * 0.5),
      x1 = Math.min(1, part.at(-1)!.x1 + pitch * 0.5);
    const before = frames.filter((f) => f.end <= g.start).at(-1),
      after = frames.find((f) => f.start >= g.end);
    if (before?.text.trim()) x0 = Math.max(x0, (before.x1 + part[0].x0) / 2);
    if (after?.text.trim()) x1 = Math.min(x1, (part.at(-1)!.x1 + after.x0) / 2);
    if (before?.text.trim() === "")
      x0 = Math.max(x0, (before.x0 + before.x1) / 2 + pitch * 0.15);
    if (after?.text.trim() === "")
      x1 = Math.min(x1, (after.x0 + after.x1) / 2 - pitch * 0.15);
    if (x1 <= x0) continue;
    const at = (u: number, lower = false): [number, number] => {
      const a = box[lower ? 3 : 0],
        b = box[lower ? 2 : 1];
      return [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])];
    };
    locations.push({
      start: g.start,
      end: g.end,
      text: g.text,
      polygon: [at(x0), at(x1), at(x1, true), at(x0, true)],
      quality: "aligned",
      confidence: Math.min(...part.map((f) => f.confidence)),
      method,
      granularity: "grapheme",
    });
  }
  return alignLocalizedText(text, raw, locations);
}
