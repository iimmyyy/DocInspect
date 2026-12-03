import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
export const fingerprint = (s: string) =>
  bytesToHex(sha256(new TextEncoder().encode(s)));
/** Thai layout spaces are not word boundaries. Numeric/Latin boundaries remain significant. */
export const thaiJoin = (before: string, after: string) =>
  /[\u0e01-\u0e4e]$/.test(before) && /^[\u0e01-\u0e4e]/.test(after);
export const TEXT_POLICY = "sentence-first-thai-spacing-v1";
export const normalizeFlow = (s: string) =>
  s
    .normalize("NFC")
    .replace(/[\u200b\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .replace(/(?<=[\u0e01-\u0e4e]) (?=[\u0e01-\u0e4e])/g, "")
    .trim();
export function joinFlow(a: string, b: string): string {
  a = a.trimEnd();
  b = b.trimStart();
  if (!a) return b;
  if (!b) return a;
  return a + (thaiJoin(a, b) ? "" : " ") + b;
}
export const clauseNumber = (s: string) =>
  s.replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0xe50));
export function clauseStart(s: string) {
  // OCR sometimes omits the gap after a hierarchical label. Accept that form
  // only before Thai prose; a decimal followed by a technical unit is a value.
  const m =
    s.match(/^\s*([0-9๐-๙]+(?:\.[0-9๐-๙]+)*)(?:[.)])?\s+(.+)$/) ??
    s.match(/^\s*([0-9๐-๙]+(?:\.[0-9๐-๙]+)+)[.)]?\s*(?=[ก-๎])(.+)$/);
  const unit =
    /^(?:cores?\b|GHz\b|MHz\b|GB\b|TB\b|mm\b|cm\b|kg\b|cd\/m|MPa\b|Pa\b|Hz\b|ms\b|V\b|W\b|%|เครื่อง(?:\s|$)|ชุด(?:\s|$)|ตัว(?:\s|$)|อัน(?:\s|$)|ชิ้น(?:\s|$)|จุด(?:\s|$|ทั้ง|พร้อม)|บาท(?:\s|$)|พันล้านสี|กิโลกรัม|มิลลิวินาที|มิลลิเมตร|เมตร)/i;
  if (
    m &&
    !(m[1].includes(".") && /^เครื่อง(?:\s|$)/.test(m[2])) &&
    unit.test(m[2])
  )
    return null;
  return m
    ? { original: m[1], canonical: clauseNumber(m[1]), body: m[2] }
    : null;
}
