import { canonical, invalidShare } from "../ocr/openthai/text";
export interface TextReliability {
  usable: boolean;
  reasons: string[];
  canonical: string;
}
export function assessText(text: string): TextReliability {
  const normalized = canonical(text),
    chars = Array.from(normalized.replace(/\s/g, "")),
    reasons: string[] = [];
  if (chars.length < 12)
    reasons.push("Fewer than 12 non-whitespace characters");
  const ratio = (r: RegExp) =>
    chars.filter((c) => r.test(c)).length / Math.max(1, chars.length);
  if (ratio(/[\p{L}\p{N}]/u) < 0.55)
    reasons.push("Insufficient usable letters or numbers");
  if (ratio(/�/) > 0.02)
    reasons.push("Replacement characters in native extraction");
  if (ratio(/[\ue000-\uf8ff]/) > 0.01)
    reasons.push("Unmapped private-use glyphs");
  if (ratio(/[\u0080-\u009f]/) > 0.001)
    reasons.push("C1 controls suggest a damaged font character map");
  if (ratio(/[\u00c0-\u02ff]/) > 0.15)
    reasons.push("High extended-Latin share suggests Thai font mojibake");
  if (/[ก-๙][\u00c0-\u02ff]|[\u00c0-\u02ff][ก-๙]/.test(normalized))
    reasons.push("Extended-Latin glyphs embedded in Thai words");
  if (invalidShare(normalized) > 0.08)
    reasons.push("Invalid Thai vowel or tone-mark sequences");
  if (/([ก-๙])\1{8}/.test(normalized))
    reasons.push("Implausible repeated Thai glyphs");
  return { usable: !reasons.length, reasons, canonical: normalized };
}
