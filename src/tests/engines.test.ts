import { describe, it, expect } from "vitest";
import { normalizeText, textDiff } from "../engine/text/diff";
import {
  canonical,
  decodeCTC,
  decimalComma,
  dropReason,
  fixScripts,
  mixedCount,
} from "../engine/ocr/openthai/text";
import { accuracy } from "../benchmarks/metrics";
import { assessText } from "../engine/pdf/reliability";
import { analyzeClauses, parseClauses } from "../engine/clauses/parse";
import { matchPages } from "../engine/page-matching/match";
import { comparePixels } from "../engine/visual/pixels";
import { DEFAULT_SETTINGS, type PageInfo } from "../types";
const page = (n: number, text: string, hash = text): PageInfo => ({
  page: n,
  width: 600,
  height: 800,
  rotation: 0,
  text,
  normalized: normalizeText(text),
  textSource: "native",
  confidence: null,
  boxes: [],
  fingerprint: hash,
  perceptualHash: Array.from(hash)
    .flatMap((c) => c.charCodeAt(0).toString(2).padStart(8, "0").split(""))
    .join("")
    .padEnd(256, "0")
    .slice(0, 256),
  annotations: 0,
  signatures: 0,
});
describe("preservation of meaningful specifications", () => {
  for (const [a, b] of [
    ["8 cores", "12 cores"],
    ["3.5 GHz", "35 GHz"],
    ["10 mm", "10 cm"],
    ["-12.5 V", "12.5 V"],
    ["๕๙ บาท", "๙๕ บาท"],
  ])
    it(`preserves ${a} -> ${b}`, () => {
      expect(normalizeText(a)).not.toBe(normalizeText(b));
      expect(
        textDiff(a, b, "word", true).some((c) => c.added || c.removed),
      ).toBe(true);
    });
  it("segments Thai mixed text and handles line and character differences", () => {
    for (const level of [
      "word",
      "line",
      "paragraph",
      "character",
      "clause",
    ] as const)
      expect(
        textDiff("4.1 จำนวน ๘ เครื่อง", "4.1 จำนวน ๑๒ เครื่อง", level).some(
          (c) => c.added,
        ),
      ).toBe(true);
  });
});
describe("page sequence alignment", () => {
  const a = [
    page(1, "First requirement 12 cores"),
    page(2, "Warranty required 3 years"),
    page(3, "Delivery required 60 days"),
  ];
  it("handles an inserted page without modifying or moving following pages", () => {
    const b = [
      a[0],
      page(2, "New unrelated appendix budget"),
      { ...a[1], page: 3 },
      { ...a[2], page: 4 },
    ];
    const m = matchPages(a, b, DEFAULT_SETTINGS);
    expect(m.filter((p) => p.type === "ADDED")).toHaveLength(1);
    expect(m.find((p) => p.original === 2)?.revised).toBe(3);
    expect(m.filter((p) => p.type === "MODIFIED")).toHaveLength(0);
    expect(m.some((p) => p.moved)).toBe(false);
  });
  it("does not falsely mark metadata-only page matches as moved due to float rounding", () => {
    expect(
      matchPages(a, a, DEFAULT_SETTINGS).every(
        (m) => !m.moved && m.type === "UNCHANGED",
      ),
    ).toBe(true);
  });
  it("detects removed pages", () => {
    const m = matchPages(a, [a[0], { ...a[2], page: 2 }], DEFAULT_SETTINGS);
    expect(m.find((p) => p.type === "REMOVED")?.original).toBe(2);
  });
  it("recovers moved pages after alignment", () => {
    const m = matchPages(
      a,
      [
        { ...a[2], page: 1 },
        { ...a[0], page: 2 },
        { ...a[1], page: 3 },
      ],
      DEFAULT_SETTINGS,
    );
    expect(m.some((p) => p.moved)).toBe(true);
    expect(m.every((p) => p.original && p.revised)).toBe(true);
  });
  it("flags duplicate page ambiguity", () => {
    const m = matchPages(
      [a[0], { ...a[0], page: 2 }],
      [a[0]],
      DEFAULT_SETTINGS,
    );
    expect(m.find((p) => p.original && p.revised)?.ambiguous).toBe(true);
  });
});
describe("hierarchical TOR extraction", () => {
  it("detects clause reordering without treating repagination as movement", () => {
    const f = analyzeClauses(
      [page(1, "4.1 CPU 8 cores\n4.2 Warranty 3 years")],
      [page(1, "4.2 Warranty 3 years\n4.1 CPU 8 cores")],
    );
    expect(f.some((x) => x.type === "MOVED")).toBe(true);
  });
  it("continues a clause over page boundaries and recognizes Thai identifiers", () => {
    const parsed = parseClauses([
      page(1, "๔.๓.๒.๑.๕ CPU must have at least 8 cores\nAnd 16 GB RAM"),
      page(2, "Warranty 3 years\n4.4 New requirement"),
    ]);
    expect(parsed[0].id).toBe("4.3.2.1.5");
    expect(parsed[0].parent).toBe("4.3.2.1");
    expect(parsed[0].pages).toEqual([1, 2]);
    expect(parsed[0].content).toContain("Warranty");
  });
  it("finds a renumbered but unchanged requirement", () => {
    const f = analyzeClauses(
      [page(1, "4.1 CPU must have 8 cores")],
      [page(1, "4.2 CPU must have 8 cores")],
    );
    expect(f[0].type).toBe("RENUMBERED");
  });
  it("finds changed numbers under the same ID and explains severity", () => {
    const f = analyzeClauses(
      [page(1, "4.1 CPU must have at least 8 cores")],
      [page(1, "4.1 CPU must have at least 12 cores")],
    );
    expect(f[0].type).toBe("MODIFIED");
    expect(f[0].category).toBe("Technical specification");
    expect(f[0].rule).toContain("01");
    expect(f[0].previousValue).toContain("8");
    expect(f[0].revisedValue).toContain("12");
  });
  it("marks low confidence OCR as needing review", () => {
    const f = analyzeClauses(
      [{ ...page(1, "4.1 CPU must have 8 cores"), confidence: 40 }],
      [page(1, "4.1 CPU must have 12 cores")],
    );
    expect(f[0].contentChange).toBe("POSSIBLE_CHANGE");
  });
});
describe("exact and tolerant visual evidence", () => {
  it("retains a single changed pixel and bounding box regardless of tolerance", () => {
    const a = new Uint8ClampedArray(40 * 40 * 4).fill(255),
      b = a.slice();
    b[(31 * 40 + 17) * 4] = 254;
    const r = comparePixels({
      original: a,
      revised: b,
      width: 40,
      height: 40,
      originalWidth: 40,
      originalHeight: 40,
      revisedWidth: 40,
      revisedHeight: 40,
      threshold: 0.3,
      preprocessing: false,
    });
    expect(r.exactPixels).toBe(1);
    expect(r.regions).toEqual([
      { x: 17, y: 31, width: 1, height: 1, pixels: 1 },
    ]);
    expect(r.tolerantPixels).toBe(0);
  });
});
describe("OpenThai official text and decoding rules", () => {
  it("composes sara am, orders marks, maps legacy PUA, preserves Thai digits", () => {
    expect(canonical("นํ้า  เเ  ๕๙\u200b")).toBe("น้ำ แ ๕๙");
    expect(canonical("\uf700")).toBe("ฐ");
  });
  it("preserves one copy of identical marks in a run", () =>
    expect(canonical("ก้้")).toBe("ก้"));
  it("matches official script and decimal-comma rules without broad numeric replacement", () => {
    expect(fixScripts("W.ศ. ๗o.๘๒")).toBe("พ.ศ. ๗๐.๘๒");
    expect(decimalComma("88,226,21 1,000 280,00")).toBe(
      "88,226.21 1,000 280.00",
    );
  });
  it("greedy CTC collapses repeated frames, preserves blank-separated repeats and first-frame confidence", () => {
    const p = new Float32Array([
      0.01, 0.9, 0.09, 0.01, 0.8, 0.19, 0.99, 0.005, 0.005, 0.01, 0.85, 0.14,
      0.01, 0.05, 0.94,
    ]);
    const r = decodeCTC(p, 5, 3, ["", "ก", "๕"], 2, 10);
    expect(r.text).toBe("กก๕");
    expect(r.chars).toHaveLength(3);
    expect(r.chars![0].slice(1, 3)).toEqual([0, 0.4]);
    expect(r.confidence).toBeCloseTo((0.9 + 0.85 + 0.94) / 3);
  });
  it("uses secondary recognition only for mixed-script words", () => {
    expect(mixedCount("CPU เครื่อง")).toBe(0);
    expect(mixedCount("เครื่oง")).toBe(1);
  });
  it("keeps digit-height exceptions and preserves low-confidence dropped evidence", () => {
    expect(dropReason("๙", 0.96, 0.8)).toBeNull();
    expect(dropReason("๙", 0.96, 0.3)).toBe("too_short");
    expect(dropReason("4.1 CPU", 0.5, 1)).toBe("low_confidence");
  });
});
describe("native text integrity", () => {
  it("does not trust a mojibake Latin character map as Thai text", () =>
    expect(assessText("ÃÂâÊöØÁé°µ×ÑèÄìÅÖêãÚÁÕ´ÊöØÁé°µ×Ñè").usable).toBe(false));
  it("detects Thai words with embedded damaged accented glyphs", () =>
    expect(
      assessText("ตัวอย่างทดสอบÉข้อความภาษาไทยที่สร้างขึ้นสำหรับการทดสอบ")
        .usable,
    ).toBe(false));
  it("accepts well-formed Thai/English and marks empty scans unusable", () => {
    expect(assessText("4.1 หน่วยประมวลผล CPU 12 cores").usable).toBe(true);
    expect(assessText("").usable).toBe(false);
  });
});
describe("benchmark integrity", () => {
  it("refuses to calculate accuracy against an unverified master transcript", () => {
    const m = accuracy(
      { text: "same", verified: false, provenance: "Master candidate" },
      "same",
    );
    expect(m.cer).toBeNull();
    expect(m.numericAccuracy).toBeNull();
  });
  it("scores exact numeric punctuation, units, Thai digits, and hierarchical IDs", () => {
    const m = accuracy(
      {
        text: "4.1 จำนวน ๙ ชุด 3.50 GHz",
        verified: true,
        provenance: "synthetic",
      },
      "4.2 จำนวน ๕ ชุด 35 GHz",
    );
    expect(m.cer).toBeGreaterThan(0);
    expect(m.numericAccuracy).toBe(0);
    expect(m.unitAccuracy).toBe(1);
    expect(m.clauseAccuracy).toBe(0);
  });
});
