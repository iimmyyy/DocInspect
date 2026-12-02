import { diffArrays, diffChars, diffLines } from "diff";
import type { TextChange } from "../../types";
export function normalizeText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\t \u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, " ")
    .trim();
}
export function usableText(text: string): boolean {
  const chars = Array.from(text.replace(/\s/g, ""));
  return (
    chars.length >= 12 &&
    chars.filter((c) => /[\p{L}\p{N}]/u.test(c)).length / chars.length > 0.55 &&
    chars.filter((c) => c === "�").length / chars.length < 0.05
  );
}
export function words(text: string): string[] {
  return Array.from(
    new Intl.Segmenter("th", { granularity: "word" }).segment(text),
    (p) => p.segment,
  );
}
export function similarity(a: string, b: string): number {
  a = normalizeText(a);
  b = normalizeText(b);
  if (a === b) return 1;
  if (!a || !b) return 0;
  const grams = (s: string) => {
    const set = new Set<string>();
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
    return set;
  };
  const x = grams(a),
    y = grams(b);
  let intersection = 0;
  for (const g of x) if (y.has(g)) intersection++;
  return (2 * intersection) / Math.max(1, x.size + y.size);
}
export function textDiff(
  a: string,
  b: string,
  level: "character" | "word" | "line" | "paragraph" | "clause",
  normalized = false,
): TextChange[] {
  if (normalized) {
    a = normalizeText(a);
    b = normalizeText(b);
  }
  if (level === "character") return diffChars(a, b);
  if (level === "line") return diffLines(a, b);
  const tokenize = (s: string) =>
    level === "word"
      ? words(s)
      : s.split(
          level === "paragraph"
            ? /\n\s*\n/
            : /(?=^\s*[\d๐-๙]+(?:\.[\d๐-๙]+)*[.)]?\s)/m,
        );
  return diffArrays(tokenize(a), tokenize(b)).map((c) => ({
    ...c,
    value: c.value.join(""),
  }));
}
