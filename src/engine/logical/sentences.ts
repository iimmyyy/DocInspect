import { diffArrays } from "diff";
export interface SentenceRange {
  text: string;
  start: number;
  end: number;
  count: number;
}
export interface SentencePair {
  id: string;
  type: "EQUAL" | "REPLACE" | "INSERT" | "DELETE";
  original: SentenceRange | null;
  revised: SentenceRange | null;
  operationIds: string[];
}
/** Sentence boundaries are punctuation/Unicode based, not inferred semantic Thai parsing.
 * Unpunctuated Thai requirements remain whole; decimals/identifiers retain every character. */
export function sentenceRanges(text: string): SentenceRange[] {
  // Protect clause labels, form-field dot leaders and common abbreviations only
  // in a same-length segmentation view. Original punctuation/offsets stay intact.
  const view = text
    .replace(/(^|\s)[0-9๐-๙]+(?:\.[0-9๐-๙]+)*[.)](?=\s+\S)/gu, (m) =>
      m.replace(/\./g, "\u2060"),
    )
    .replace(/\.(?:[ \t\u00a0]*\.)+/g, (m) => m.replace(/\./g, "\u2060"))
    .replace(
      /\b(?:e\.g|i\.e|Mr|Mrs|Dr|Prof)\.|(?:พ\.ศ|ค\.ศ|ผศ|รศ|ศ)\./giu,
      (m) => m.replace(/\./g, "\u2060"),
    );
  return Array.from(
    new Intl.Segmenter("th", { granularity: "sentence" }).segment(view),
  ).flatMap((s) => {
    const raw = text.slice(s.index, s.index + s.segment.length),
      trimmed = raw.trim();
    if (!trimmed) return [];
    const start = s.index + raw.indexOf(trimmed);
    return [{ text: trimmed, start, end: start + trimmed.length, count: 1 }];
  });
}
export function sentenceBlocks(
  a: string,
  b: string,
  key: (text: string) => string,
): Omit<SentencePair, "id" | "operationIds">[] {
  const ar = sentenceRanges(a),
    br = sentenceRanges(b);
  const range = (
    rs: SentenceRange[],
    start: number,
    end: number,
    text: string,
  ): SentenceRange | null =>
    end > start
      ? {
          start: rs[start].start,
          end: rs[end - 1].end,
          text: text.slice(rs[start].start, rs[end - 1].end),
          count: end - start,
        }
      : null;
  const changes = diffArrays(
    ar.map((s) => key(s.text)),
    br.map((s) => key(s.text)),
    { timeout: 1000 },
  );
  if (!changes)
    return [
      {
        type: a && b ? "REPLACE" : a ? "DELETE" : "INSERT",
        original: range(ar, 0, ar.length, a),
        revised: range(br, 0, br.length, b),
      },
    ];
  const out: Omit<SentencePair, "id" | "operationIds">[] = [];
  let ai = 0,
    bi = 0,
    pa = -1,
    pb = -1;
  const flush = () => {
    if (pa < 0) return;
    out.push({
      type: ai > pa ? (bi > pb ? "REPLACE" : "DELETE") : "INSERT",
      original: range(ar, pa, ai, a),
      revised: range(br, pb, bi, b),
    });
    pa = pb = -1;
  };
  for (const change of changes) {
    const n = change.count ?? change.value.length;
    if (change.added || change.removed) {
      if (pa < 0) {
        pa = ai;
        pb = bi;
      }
      if (change.removed) ai += n;
      else bi += n;
    } else {
      flush();
      for (let i = 0; i < n; i++)
        out.push({ type: "EQUAL", original: ar[ai + i], revised: br[bi + i] });
      ai += n;
      bi += n;
    }
  }
  flush();
  return out;
}
