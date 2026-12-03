import { describe, it, expect } from "vitest";
import { compareLogical } from "../engine/logical/align";
import { sentenceRanges } from "../engine/logical/sentences";
import { graphemes, alignLocalizedText } from "../engine/localization/text";
import { forceAlignCTC, ctcLocations } from "../engine/localization/ctc";
import type { LocatedText } from "../engine/localization/types";
import type { PageInfo } from "../types";
import { analyzeLayout, repeatedMargins } from "../engine/layout/analyze";
import type { RegionKind } from "../engine/layout/types";
import { recognizeRegions } from "../engine/ocr/regions";
import type { OCRProvider, OCRResult } from "../engine/ocr/types";
// Verified synthetic geometry with deliberately unequal glyph advances. Production never uses this fixture generator.
function page(
  number: number,
  text: string,
  quality: LocatedText["quality"] = "exact",
): PageInfo {
  let x = 40;
  const id = `fixture-${number}`,
    locations = graphemes(text).map((g, i) => {
      const width = [3, 9, 5, 12, 7][i % 5],
        left = x;
      x += width;
      return {
        start: g.start,
        end: g.end,
        text: g.text,
        polygon: [
          [left, 80],
          [x, 80],
          [x, 95],
          [left, 95],
        ] as LocatedText["polygon"],
        quality,
        confidence: quality === "exact" ? 1 : 0.9,
        method:
          quality === "exact"
            ? ("pdf-glyph-metrics" as const)
            : ("ctc-viterbi" as const),
        granularity: "grapheme" as const,
      };
    });
  return {
    page: number,
    width: 600,
    height: 800,
    rotation: 0,
    text,
    normalized: text,
    textSource: "native",
    confidence: null,
    boxes: [
      { id, text, x: 40, y: 80, width: x - 40, height: 15, source: "native" },
    ],
    localizations: { [id]: locations },
    fingerprint: text,
    perceptualHash: "0".repeat(256),
    annotations: 0,
    signatures: 0,
  };
}
const changed = (a: string, b: string) =>
  compareLogical([page(1, a)], [page(1, b)])
    .alignments.flatMap((e) => e.operations ?? [])
    .filter((o) => o.type !== "EQUAL");
describe("sentence-first comparison and Thai layout spacing", () => {
  it("keeps numbered clause labels attached to their sentence", () => {
    const ranges = sentenceRanges("3. Equipment required. RAM 16 GB required.");
    expect(ranges.map((s) => s.text)).toEqual([
      "3. Equipment required.",
      "RAM 16 GB required.",
    ]);
    expect(ranges[0].start).toBe(0);
  });
  it("does not create sentences from dot leaders, decimals or protected abbreviations", () => {
    const text = "4.1 จำนวน......... 1 ชุด ระดับ....... 2 ใช้ภายใน 30 วัน";
    expect(sentenceRanges(text).map((s) => s.text)).toEqual([text]);
    const ranges = sentenceRanges(
      "4.1 Use e.g. RAM 16 GB at 3.50 V. Delivery 30 days.",
    );
    expect(ranges.map((s) => s.text)).toEqual([
      "4.1 Use e.g. RAM 16 GB at 3.50 V.",
      "Delivery 30 days.",
    ]);
    expect(ranges[1].start).toBe("4.1 Use e.g. RAM 16 GB at 3.50 V. ".length);
  });
  it("ignores Thai word gaps, intra-word gaps, NBSP and repeated spaces", () => {
    expect(
      changed(
        "4.1 หน่วย ความ จำ ต้อง มี RAM 16 GB",
        "4.1 หน่วยความจำต้องมี RAM 16 GB",
      ),
    ).toHaveLength(0);
    expect(
      changed("4.1 ประ\u00a0สิทธิ\tภาพ ต้อง ดี", "4.1 ประสิทธิภาพต้องดี"),
    ).toHaveLength(0);
  });
  it("joins Thai line wraps across different pages before comparison", () => {
    const r = compareLogical(
      [page(1, "4.1 เครื่อง ต้อง"), page(2, "มี ความเร็ว 3.50 GHz")],
      [page(8, "4.1 เครื่องต้องมีความเร็ว 3.50 GHz")],
    );
    expect(r.summary.status).toBe("UNCHANGED");
    expect(
      r.alignments
        .flatMap((e) => e.operations ?? [])
        .filter((o) => o.type !== "EQUAL"),
    ).toHaveLength(0);
  });
  it("retains raw numeric offsets after ignoring Thai spaces", () => {
    const a = "4.1 หน่วย ความ จำ RAM 16 GB",
      b = "4.1 หน่วยความจำ RAM 32 GB";
    const ops = changed(a, b);
    expect(ops).toHaveLength(1);
    expect(ops[0].originalText).toBe("16");
    expect(ops[0].revisedText).toBe("32");
    expect(ops[0].originalSources[0].start).toBe(a.indexOf("16"));
    expect(
      ops[0].originalRegions.every(
        (r) => r.start >= a.indexOf("16") && r.end <= a.indexOf("16") + 2,
      ),
    ).toBe(true);
  });
  it("preserves meaningful English word boundaries and separate numbers", () => {
    expect(
      changed("4.1 data base service", "4.1 database service").length,
    ).toBeGreaterThan(0);
    expect(
      changed("4.1 จำนวน 1 6 ชุด", "4.1 จำนวน 16 ชุด").length,
    ).toBeGreaterThan(0);
  });
  it("retains punctuation/character recognition errors as reviewable differences", () => {
    expect(
      changed("4.1 การเชื,อมต่อ", "4.1 การเชื่อมต่อ").length,
    ).toBeGreaterThan(0);
  });
  it("preserves decimal points, values, units and Thai numerals", () => {
    for (const [a, b] of [
      ["450 cd/m²", "400 cd/m²"],
      ["3.3 ms", "5 ms"],
      ["3.50 GHz", "350 GHz"],
      ["16 GB", "16 MB"],
      ["๓.๓ วินาที", "๕ วินาที"],
    ])
      expect(changed("4.1 " + a, "4.1 " + b).length).toBeGreaterThan(0);
  });
  it("anchors equal sentences before refining the changed sentence", () => {
    const r = compareLogical(
      [
        page(
          1,
          "4.1 Equipment is required. RAM 16 GB is required. Delivery 30 days.",
        ),
      ],
      [
        page(
          1,
          "4.1 Equipment is required. RAM 32 GB is required. Delivery 30 days.",
        ),
      ],
    );
    const entry = r.alignments[0];
    expect(entry.sentences?.map((s) => s.type)).toEqual([
      "EQUAL",
      "REPLACE",
      "EQUAL",
    ]);
    expect(
      entry.operations
        ?.filter((o) => o.type !== "EQUAL")
        .map((o) => [o.originalText, o.revisedText]),
    ).toEqual([["16", "32"]]);
  });
  it("localizes an inserted repeated sentence using sequence context", () => {
    const a = "4.1 Alpha text. Repeat this sentence. Omega sentence.",
      b =
        "4.1 Alpha text. Repeat this sentence. Repeat this sentence. Omega sentence.";
    const ops = changed(a, b);
    expect(
      ops.every((o) => o.type === "INSERT" && !o.originalRegions.length),
    ).toBe(true);
    expect(ops.map((o) => o.revisedText).join("")).toContain(
      "Repeat this sentence.",
    );
    expect(ops[0].revisedSources[0].start).toBe(b.lastIndexOf("Repeat"));
  });
  it("keeps punctuation changes visible when sentence boundaries merge", () => {
    const ops = changed(
      "4.1 Equipment is required. Delivery is included.",
      "4.1 Equipment is required Delivery is included.",
    );
    expect(ops.map((o) => o.originalText).join("")).toBe(".");
  });
  it("ignores zero-width layout spaces while retaining source offsets", () => {
    expect(
      changed(
        "4.1 เครื่อง\u200bคอมพิวเตอร์ RAM 16 GB",
        "4.1 เครื่องคอมพิวเตอร์ RAM 16 GB",
      ),
    ).toHaveLength(0);
    const wrapped = compareLogical(
      [page(1, "4.1 เครื่อง\u200b"), page(2, "\u200bคอมพิวเตอร์ RAM 16 GB")],
      [page(1, "4.1 เครื่องคอมพิวเตอร์ RAM 16 GB")],
    );
    expect(
      wrapped.alignments
        .flatMap((e) => e.operations ?? [])
        .filter((o) => o.type !== "EQUAL"),
    ).toHaveLength(0);
  });
  it("keeps hierarchical scopes stable across Thai spacing variations", () => {
    const r = compareLogical(
      [page(1, "4.1 เครื่อง คอมพิวเตอร์\n4.1.1 หน่วย ความ จำ RAM 16 GB")],
      [page(1, "4.1 เครื่องคอมพิวเตอร์\n4.1.1 หน่วยความจำ RAM 16 GB")],
    );
    expect(r.summary.status).toBe("UNCHANGED");
    expect(r.alignments.every((e) => e.contentChange === "UNCHANGED")).toBe(
      true,
    );
  });
});
describe("precise diff/source offset regressions", () => {
  it("inserts one Thai word and gives no baseline highlight", () => {
    const ops = changed("4.1 ต้องส่งเอกสาร", "4.1 ต้องส่งสำเนาเอกสาร");
    expect(ops.map((o) => o.revisedText).join("")).toBe("สำเนา");
    expect(
      ops.every((o) => o.type === "INSERT" && !o.originalRegions.length),
    ).toBe(true);
  });
  it("deletes a Thai word without coloring unchanged numbers or units", () => {
    const ops = changed("4.1 จำนวน 1 ชุด", "4.1 1 ชุด");
    expect(ops.map((o) => o.originalText).join("")).toBe("จำนวน");
    expect(ops.every((o) => !o.revisedRegions.length)).toBe(true);
  });
  it("replaces Thai text and preserves equal operations without regions", () => {
    const r = compareLogical(
      [page(1, "4.1 ต้องส่งของสีแดง")],
      [page(1, "4.1 ต้องส่งของสีดำ")],
    );
    const ops = r.alignments.flatMap((e) => e.operations ?? []);
    expect(ops.some((o) => o.type === "REPLACE" || o.type === "DELETE")).toBe(
      true,
    );
    expect(
      ops
        .filter((o) => o.type === "EQUAL")
        .every((o) => !o.originalRegions.length && !o.revisedRegions.length),
    ).toBe(true);
  });
  it("keeps a short rewritten clause paired by its unique scoped identifier and separates deleted words from numeric replacements", () => {
    const ops = changed("4.1 จำนวน 16 GB", "4.1 32 GB");
    expect(
      ops.some((o) => o.type === "DELETE" && o.originalText === "จำนวน"),
    ).toBe(true);
    expect(
      ops.some(
        (o) =>
          o.type === "REPLACE" &&
          o.originalText === "16" &&
          o.revisedText === "32",
      ),
    ).toBe(true);
    expect(
      ops.every(
        (o) => !o.originalText.includes("GB") && !o.revisedText.includes("GB"),
      ),
    ).toBe(true);
  });
  it("16 GB -> 32 GB localizes only the numeric token at its measured source offsets", () => {
    const a = "4.1 RAM 16 GB",
      b = "4.1 RAM 32 GB",
      ops = changed(a, b);
    expect(ops).toHaveLength(1);
    expect(ops[0].originalText).toBe("16");
    expect(ops[0].revisedText).toBe("32");
    expect(
      ops[0].originalRegions.every(
        (r) => r.start >= a.indexOf("16") && r.end <= a.indexOf("16") + 2,
      ),
    ).toBe(true);
    expect(ops[0].localizationQuality).toBe("exact");
  });
  it("single digit and decimal-point edits do not color their equal prefix/suffix", () => {
    const digit = changed("4.1 RAM 16 GB", "4.1 RAM 18 GB");
    expect(digit.map((o) => o.originalText).join("")).toBe("6");
    expect(digit.map((o) => o.revisedText).join("")).toBe("8");
    const decimal = changed("4.1 Speed 3.50 GHz", "4.1 Speed 350 GHz");
    expect(decimal.map((o) => o.originalText).join("")).toBe(".");
    expect(decimal.every((o) => !o.revisedRegions.length)).toBe(true);
  });
  it("Thai tone/vowel edits preserve complete Unicode grapheme clusters", () => {
    const ops = changed("4.1 สีขาว", "4.1 สีข่าว");
    expect(ops.some((o) => o.revisedText.includes("ข่"))).toBe(true);
    expect(ops.every((o) => !/^\p{M}/u.test(o.revisedText))).toBe(true);
  });
  it("repeated words use surrounding context and the correct source occurrence", () => {
    const a = "4.1 แดง น้ำเงิน แดง เขียว",
      ops = changed(a, "4.1 แดง น้ำเงิน ส้ม เขียว");
    expect(
      ops
        .flatMap((o) => o.originalRegions)
        .every((r) => r.start >= a.lastIndexOf("แดง")),
    ).toBe(true);
  });
  it("long OCR lines and unavailable geometry keep uncertainty instead of painting an entire line", () => {
    const a =
        "4.1 Equipment must support a long list of unchanged requirements including RAM 16 GB and network 10 Gbps",
      b = a.replace("16", "32"),
      pa = page(1, a, "aligned"),
      pb = page(1, b, "aligned");
    pa.textSource = pb.textSource = "ocr";
    pa.confidence = pb.confidence = 60;
    const ops = compareLogical([pa], [pb])
      .alignments.flatMap((e) => e.operations ?? [])
      .filter((o) => o.type !== "EQUAL");
    expect(ops[0].reviewStatus).toBe("NEEDS_REVIEW");
    expect(ops[0].originalText).toBe("16");
    delete pa.localizations;
    delete pb.localizations;
    const uncertain = compareLogical([pa], [pb])
      .alignments.flatMap((e) => e.operations ?? [])
      .filter((o) => o.type !== "EQUAL");
    expect(uncertain[0].localizationQuality).toBe("unavailable");
    expect(uncertain[0].originalRegions).toEqual([]);
    expect(uncertain[0].revisedRegions).toEqual([]);
  });
  it("one changed phrase keeps independent references across different page boundaries", () => {
    const r = compareLogical(
      [page(1, "4.1 RAM"), page(2, "16 GB")],
      [page(7, "4.1 RAM 32 GB")],
    );
    const ops = r.alignments
      .flatMap((e) => e.operations ?? [])
      .filter((o) => o.type !== "EQUAL");
    expect(ops[0].originalPages).toEqual([2]);
    expect(ops[0].revisedPages).toEqual([7]);
    const same = compareLogical(
      [page(1, "4.1 RAM"), page(2, "16 GB")],
      [page(7, "4.1 RAM 16 GB")],
    );
    expect(
      same.alignments
        .flatMap((e) => e.operations ?? [])
        .filter((o) => o.type !== "EQUAL"),
    ).toHaveLength(0);
  });
  it("recognition disagreements cannot borrow geometry from unchanged neighboring tokens", () => {
    const p = page(1, "RAM 16 GB"),
      loc = p.localizations![p.boxes[0].id!];
    const mapped = alignLocalizedText("RAM 32 GB", "RAM 16 GB", loc);
    expect(
      mapped.some((l) => l.text.includes("3") || l.text.includes("2")),
    ).toBe(false);
    expect(
      mapped
        .filter((l) => l.text.trim())
        .map((l) => l.text)
        .join(""),
    ).toBe("RAMGB");
  });
  it("retains review flags for native recheck disagreements and low-confidence aligned characters", () => {
    const a = page(1, "4.1 RAM 16 GB"),
      b = page(1, "4.1 RAM 32 GB");
    a.ocrRechecks = [
      {
        boxId: a.boxes[0].id!,
        scale: 3,
        engine: "openthai",
        modelVersion: "fixture",
        text: "4.1 RAM 18 GB",
        confidence: 0.99,
        agrees: false,
        durationMs: 1,
        localizationCoverage: 1,
        pixelSha256: "fixture",
        reason: "Recognition disagreement",
      },
    ];
    b.localizations![b.boxes[0].id!].forEach((l) => {
      l.quality = "aligned";
      l.confidence = 0.2;
    });
    const ops = compareLogical([a], [b])
      .alignments.flatMap((e) => e.operations ?? [])
      .filter((o) => o.type !== "EQUAL");
    expect(ops.every((o) => o.reviewStatus === "NEEDS_REVIEW")).toBe(true);
    expect(ops[0].ocrUncertainty.some((s) => s.includes("disagrees"))).toBe(
      true,
    );
    expect(
      ops[0].ocrUncertainty.some((s) => s.includes("Low-confidence character")),
    ).toBe(true);
  });
  it("actual CTC probabilities support non-uniform forced alignment including repeated characters", () => {
    const prob = new Float32Array([
      0.99, 0.01, 0.1, 0.9, 0.1, 0.9, 0.99, 0.01, 0.99, 0.01, 0.1, 0.9, 0.1,
      0.9, 0.99, 0.01,
    ]);
    const positions = forceAlignCTC(prob, 8, 2, ["", "ก"], "กก", 1, 8)!;
    expect(positions).toHaveLength(2);
    expect(positions[0][1]).toBeCloseTo(1 / 8);
    expect(positions[1][1]).toBeCloseTo(5 / 8);
    const locations = ctcLocations(
      "กก",
      "กก",
      positions,
      [
        [10, 20],
        [170, 20],
        [170, 40],
        [10, 40],
      ],
      "ctc-viterbi",
    );
    expect(locations).toHaveLength(2);
    expect(locations[1].polygon[0][0]).toBeGreaterThanOrEqual(
      locations[0].polygon[1][0],
    );
  });
});
function raster() {
  const width = 700,
    height = 900,
    rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  const rect = (x: number, y: number, w: number, h: number, c = [0, 0, 0]) => {
    for (let yy = y; yy < Math.min(height, y + h); yy++)
      for (let xx = x; xx < Math.min(width, x + w); xx++) {
        const i = (yy * width + xx) * 4;
        rgba[i] = c[0];
        rgba[i + 1] = c[1];
        rgba[i + 2] = c[2];
      }
  };
  const line = (y: number) => {
    for (let x = 50; x < 600; x += 12) {
      rect(x, y, 5, 9);
      rect(x + 3, y + 2, 4, 3);
    }
  };
  const input = {
    rgba,
    width,
    height,
    pdfWidth: 700,
    pdfHeight: 900,
    page: 1,
    nativeBoxes: [],
    nativeReliable: false,
    images: [{ x: 0, y: 0, width, height }],
  };
  return { input, rect, line };
}
describe("body-only raster layout and cropping", () => {
  it("keeps text/title on a full-page scan while excluding a colored infographic and signatures", () => {
    const { input, rect, line } = raster();
    [80, 110, 160, 185].forEach(line);
    rect(330, 400, 280, 300, [45, 80, 145]);
    rect(40, 800, 620, 2);
    for (let i = 0; i < 55; i++)
      rect(200 + i, 835 + (i % 15), 2, 2, [20, 30, 200]);
    const r = analyzeLayout(input);
    expect(r.regions.some((r) => r.kind === "TITLE" && r.included)).toBe(true);
    expect(r.regions.some((r) => r.kind === "INFOGRAPHIC" && !r.included)).toBe(
      true,
    );
    expect(r.regions.some((r) => r.kind === "SIGNATURE" && !r.included)).toBe(
      true,
    );
    expect(r.skipOCR).toBe(false);
  });
  it("keeps scanned requirement tables, even though the PDF image covers the entire page", () => {
    const { input, rect } = raster();
    for (const y of [200, 260, 320, 380]) rect(50, y, 600, 2);
    for (const x of [50, 250, 450, 650]) rect(x, 200, 2, 182);
    for (const y of [220, 280, 340])
      for (let x = 70; x < 620; x += 24) rect(x, y, 6, 10);
    const r = analyzeLayout(input);
    expect(r.regions.some((r) => r.kind === "TABLE" && r.included)).toBe(true);
    expect(r.skipOCR).toBe(false);
  });
  it("excludes an entire native multi-line signature strip below its separator", () => {
    const { input, rect } = raster();
    rect(40, 800, 620, 2);
    const result = analyzeLayout({
      ...input,
      nativeReliable: true,
      nativeBoxes: [
        { text: "4.1 RAM 16 GB", x: 50, y: 100, width: 300, height: 14 },
        {
          text: "ลงชื่อ ........ ประธานกรรมการ",
          x: 70,
          y: 825,
          width: 480,
          height: 14,
        },
        { text: "........ กรรมการ", x: 70, y: 850, width: 300, height: 14 },
      ],
    });
    const signatures = result.regions.filter(
      (r) => r.kind === "SIGNATURE" && !r.included,
    );
    expect(
      signatures.some((r) => r.box.y <= 825 && r.box.y + r.box.height >= 864),
    ).toBe(true);
    expect(result.regions.some((r) => r.included && r.box.y >= 825)).toBe(
      false,
    );
    expect(
      result.regions.some((r) => r.included && r.text?.includes("16 GB")),
    ).toBe(true);
  });
  it("skips a confidently excluded illustration-only page and keeps repeated margins inspectable", () => {
    const { input, rect } = raster();
    rect(90, 200, 500, 550, [45, 85, 130]);
    const r = analyzeLayout(input);
    expect(r.skipOCR).toBe(true);
    const pages = Array.from({ length: 3 }, (_, i) => ({
      page: i + 1,
      layout: {
        ...structuredClone(r),
        regions: [
          {
            id: "footer",
            kind: "BODY_TEXT" as RegionKind,
            box: { x: 30, y: 870, width: 200, height: 12 },
            included: true,
            confidence: 0.95,
            needsReview: false,
            reason: "fixture",
            text: "Procurement Office",
          },
        ],
      },
    }));
    repeatedMargins(pages);
    expect(
      pages.every(
        (p) =>
          p.layout.regions[0].kind === "FOOTER" &&
          !p.layout.regions[0].included,
      ),
    ).toBe(true);
  });
  it("crops and masks before OCR, then correctly maps line/character polygons back to page coordinates", async () => {
    let calls = 0;
    const provider: OCRProvider = {
      engine: "openthai",
      initialize: async () => {},
      dispose: async () => {},
      recognize: async (input) => {
        calls++;
        expect(input.width).toBe(40);
        expect(input.rgba[(5 * 40 + 10) * 4]).toBe(255);
        return {
          text: "8",
          lines: [
            {
              text: "8",
              rawText: "8",
              confidence: 0.9,
              row: 0,
              corrections: [],
              box: [
                [3, 4],
                [9, 4],
                [9, 14],
                [3, 14],
              ],
              localization: [
                {
                  text: "8",
                  start: 0,
                  end: 1,
                  polygon: [
                    [3, 4],
                    [9, 4],
                    [9, 14],
                    [3, 14],
                  ],
                  quality: "aligned",
                  confidence: 0.9,
                  method: "ctc-viterbi",
                  granularity: "grapheme",
                },
              ],
            },
          ],
          dropped: [],
          confidence: 0.9,
          page: input.page,
          durationMs: 1,
          engine: "openthai",
          modelVersion: "fixture",
          runtime: "fixture",
          executionProvider: "wasm",
          rotation: 0,
          textAngle: 0,
          warnings: [],
          experimental: true,
          peakMemoryBytes: null,
          memoryMeasurement: "not measured",
        } satisfies OCRResult;
      },
    };
    const input = {
      rgba: new Uint8ClampedArray(100 * 80 * 4),
      width: 100,
      height: 80,
      page: 4,
      renderScale: 2,
      regions: [{ id: "body", box: { x: 20, y: 10, width: 40, height: 30 } }],
      exclusions: [{ x: 30, y: 15, width: 5, height: 5 }],
    };
    const result = await recognizeRegions(provider, input, () => {});
    expect(result.lines[0].box[0]).toEqual([23, 14]);
    expect(result.lines[0].localization![0].polygon[0]).toEqual([23, 14]);
    expect(result.regionTransforms![0].renderedToPDF[0]).toBe(0.5);
    await recognizeRegions(provider, { ...input, regions: [] }, () => {});
    expect(calls).toBe(1);
  });
});
