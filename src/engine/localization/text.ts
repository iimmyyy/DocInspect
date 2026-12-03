import { diffArrays } from "diff";
import type { LocatedText } from "./types";
export const graphemes = (text: string) =>
  Array.from(
    new Intl.Segmenter("th", { granularity: "grapheme" }).segment(text),
    (s) => ({
      text: s.segment,
      start: s.index,
      end: s.index + s.segment.length,
      key: s.segment.normalize("NFC"),
    }),
  );
/** Align in sequence. Recognition disagreements never borrow another word's geometry. */
export function alignLocalizedText(
  authoritative: string,
  source: string,
  locations: LocatedText[],
): LocatedText[] {
  const a = graphemes(source),
    b = graphemes(authoritative),
    changes = diffArrays(
      a.map((g) => g.key),
      b.map((g) => g.key),
      { timeout: 1000 },
    );
  if (!changes) return [];
  const spans: { a0: number; a1: number; b0: number; b1: number }[] = [];
  let ai = 0,
    bi = 0;
  for (const c of changes) {
    const count = c.count ?? c.value.length;
    if (c.added) {
      bi += count;
      continue;
    }
    if (c.removed) {
      ai += count;
      continue;
    }
    for (let k = 0; k < count; k++)
      spans.push({
        a0: a[ai + k].start,
        a1: a[ai + k].end,
        b0: b[bi + k].start,
        b1: b[bi + k].end,
      });
    ai += count;
    bi += count;
  }
  const out: LocatedText[] = [];
  for (const loc of locations) {
    const hit = spans.filter((s) => s.a0 < loc.end && s.a1 > loc.start);
    if (!hit.length) continue;
    const first = hit[0],
      last = hit.at(-1)!;
    if (first.a0 !== loc.start || last.a1 !== loc.end) continue;
    if (
      !hit.every(
        (s, i) => !i || (s.a0 === hit[i - 1].a1 && s.b0 === hit[i - 1].b1),
      )
    )
      continue;
    out.push({
      ...loc,
      start: first.b0,
      end: last.b1,
      text: authoritative.slice(first.b0, last.b1),
    });
  }
  return out;
}
