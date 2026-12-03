// TypeScript port of iApp OpenThai v2.2.1 runtime/thai_norm.py and line_engine.py text rules. Apache-2.0.
const pua = [
  0x0e10, 0x0e34, 0x0e35, 0x0e36, 0x0e37, 0x0e48, 0x0e49, 0x0e4a, 0x0e4b,
  0x0e4c, 0x0e48, 0x0e49, 0x0e4a, 0x0e4b, 0x0e4c, 0x0e0d, 0x0e31, 0x0e4d,
  0x0e47, 0x0e48, 0x0e49, 0x0e4a, 0x0e4b, 0x0e4c, 0x0e38, 0x0e39, 0x0e3a,
];
const vowels = "ัิีึืฺุู็",
  tones = "่้๊๋์๎";
export function canonical(text: string): string {
  text = Array.from(text, (c) => {
    const n = c.charCodeAt(0);
    return n >= 0xf700 && n <= 0xf71a
      ? String.fromCharCode(pua[n - 0xf700])
      : c;
  })
    .filter((c) => !"\u200b\u200c\u200d\u2060\u00ad\ufeff".includes(c))
    .join("")
    .replace(/\u00a0/g, " ")
    .normalize("NFC");
  text = text.replace(/[ัิีึืฺุู็่้๊๋์๎ํ]{2,}/g, (run) =>
    Array.from(run)
      .sort(
        (a, b) =>
          (vowels.includes(a) ? 0 : tones.includes(a) ? 1 : 2) -
          (vowels.includes(b) ? 0 : tones.includes(b) ? 1 : 2),
      )
      .filter((c, i, a) => !i || c !== a[i - 1])
      .join(""),
  );
  return text
    .replace(/([่-๋]?)ํ([่-๋]?)า/g, "$1$2ำ")
    .replace(/เเ/g, "แ")
    .replace(/ำำ/g, "ำ")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t\f\v]+/g, " ").trim())
    .join("\n")
    .trim();
}
export const fixScripts = (text: string) =>
  text
    .replace(/(?<![A-Za-z])[Ww](?=\.?[\u0e01-\u0e2e\u0e40-\u0e44])/g, "พ")
    .replace(/(?<=[๐-๙])[Oo0]|[Oo0](?=[๐-๙])/g, "๐");
export const decimalComma = (s: string) =>
  s.replace(/(?<![\d.,])(\d{1,3}(?:,\d{3})*),(\d{2})(?![\d.,])/g, "$1.$2");
export const mixedCount = (s: string) =>
  s
    .split(/\s+/)
    .reduce(
      (n, t) =>
        n +
        (/[\u0e01-\u0e4e]/.test(t) ? (t.match(/[A-Za-z]/g)?.length ?? 0) : 0),
      0,
    );
export const digits = (s: string) => s.match(/[0-9๐-๙]/g)?.join("") ?? "";
export const baseText = (s: string) =>
  s.replace(/ำ/g, "า").replace(/[ัิ-ฺ็-๎\s]/g, "");
export function invalidShare(s: string): number {
  let thai = 0,
    bad = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c < "\u0e00" || c > "\u0e7f") continue;
    thai++;
    const prev = s[i - 1] ?? " ",
      cons = (v: string) => v >= "ก" && v <= "ฮ",
      marks = "ัิีึืฺุู็่้๊๋์ํ๎";
    if (
      marks.includes(c) &&
      !(cons(prev) || (marks.includes(prev) && i >= 2 && cons(s[i - 2])))
    )
      bad++;
    else if ("เแโใไ".includes(c) && !(i + 1 < s.length && cons(s[i + 1])))
      bad++;
  }
  return thai ? bad / thai : 0;
}
export function dropReason(
  text: string,
  confidence: number,
  heightRatio: number | null,
): string | null {
  if (!text) return "empty";
  if (confidence < 0.8) return "low_confidence";
  const bare = text.replace(/ /g, "");
  const short =
    /^[0-9๐-๙A-Za-z]+$/.test(bare) &&
    heightRatio !== null &&
    heightRatio >= 0.62
      ? 1
      : 2;
  if (bare.length < short) return "too_short";
  if (confidence < 0.9 && invalidShare(text) > 0.05) return "invalid_thai";
  return null;
}
export type CharPosition = [string, number, number, number];
export interface Reading {
  alignmentMethod?: "ctc-runs" | "ctc-viterbi";
  text: string;
  confidence: number;
  chars: CharPosition[] | null;
}
export function decodeCTC(
  prob: Float32Array,
  time: number,
  classes: number,
  chars: string[],
  stride: number,
  width: number,
): Reading {
  const ids = new Int32Array(time),
    conf = new Float32Array(time);
  for (let t = 0; t < time; t++) {
    let best = -Infinity,
      id = 0;
    for (let c = 0; c < classes; c++) {
      const value = prob[t * classes + c];
      if (value > best) {
        best = value;
        id = c;
      }
    }
    ids[t] = id;
    conf[t] = best;
  }
  const positions: CharPosition[] = [];
  for (let t = 0; t < time; ) {
    let end = t + 1;
    while (end < time && ids[end] === ids[t]) end++;
    if (ids[t])
      positions.push([
        chars[ids[t]] ?? "",
        Math.min(1, (t * stride) / width),
        Math.min(1, (end * stride) / width),
        conf[t],
      ]);
    t = end;
  }
  return {
    text: positions.map((c) => c[0]).join(""),
    confidence: positions.length
      ? positions.reduce((a, c) => a + c[3], 0) / positions.length
      : 0,
    chars: positions,
  };
}
