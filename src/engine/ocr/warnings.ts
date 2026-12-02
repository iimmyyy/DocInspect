import type { OCRLine, OCRWarning } from "./types";
export function reviewWarnings(lines: OCRLine[]): OCRWarning[] {
  return lines.flatMap((line, i) => {
    const out: OCRWarning[] = [];
    const add = (kind: OCRWarning["kind"], reason: string) =>
      out.push({ kind, text: line.text, line: i, reason });
    if (line.confidence < 0.9)
      add(
        "low-confidence",
        "OCR confidence is below 90%; verify against the original page.",
      );
    if (/[0-9๐-๙]/.test(line.text))
      add(
        "numeric",
        "OCR numeric values and decimal punctuation require source verification.",
      );
    if (/[๐-๙]/.test(line.text))
      add(
        "thai-numeral",
        "Thai digits, including ๕/๙ look-alikes, require manual review.",
      );
    if (
      /\b(?:GHz|MHz|GB|TB|MB|mm|cm|kg|kW|ms|mV)\b|บาท|มิลลิเมตร|กิโลกรัม/.test(
        line.text,
      )
    )
      add("unit", "Verify technical units and case against source evidence.");
    if (/^\s*[0-9๐-๙]+(?:\.[0-9๐-๙]+)+(?:[.)])?\s/.test(line.text))
      add("clause", "Verify every level of the OCR clause identifier.");
    return out;
  });
}
