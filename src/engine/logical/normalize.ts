import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
export const fingerprint = (s: string) =>
  bytesToHex(sha256(new TextEncoder().encode(s)));
export const normalizeFlow = (s: string) =>
  s
    .normalize("NFC")
    .replace(/[\t\r\n \u00a0]+/g, " ")
    .trim();
export function joinFlow(a: string, b: string): string {
  a = a.trimEnd();
  b = b.trimStart();
  if (!a) return b;
  if (!b) return a;
  return a + (/[ก-๎]$/.test(a) && /^[ก-๎]/.test(b) ? "" : " ") + b;
}
export const clauseNumber = (s: string) =>
  s.replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0xe50));
export function clauseStart(s: string) {
  const m = s.match(/^\s*([0-9๐-๙]+(?:\.[0-9๐-๙]+)*)(?:[.)])?\s+(.+)$/);
  if (
    m &&
    /^(?:cores?\b|GHz\b|MHz\b|GB\b|TB\b|mm\b|cm\b|kg\b|V\b|W\b|%|เครื่อง(?:\s|$)|บาท(?:\s|$)|กิโลกรัม|เมตร)/i.test(
      m[2],
    )
  )
    return null;
  return m
    ? { original: m[1], canonical: clauseNumber(m[1]), body: m[2] }
    : null;
}
