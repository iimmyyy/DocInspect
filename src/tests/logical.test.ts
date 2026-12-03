import { describe, it, expect } from "vitest";
import { compareLogical, alignDocuments } from "../engine/logical/align";
import { reconstructDocument } from "../engine/logical/reconstruct";
import { assessVisual, comparisonStatus } from "../engine/logical/assessment";
import { normalizeFlow, clauseStart } from "../engine/logical/normalize";
import type { PageInfo, PageMatch } from "../types";
const p = (
  page: number,
  text: string,
  extra: Partial<PageInfo> = {},
): PageInfo => ({
  page,
  text,
  normalized: normalizeFlow(text),
  width: 600,
  height: 800,
  rotation: 0,
  textSource: "native",
  confidence: null,
  boxes: [],
  fingerprint: text,
  perceptualHash: "0".repeat(256),
  annotations: 0,
  signatures: 0,
  ...extra,
});
const c = (a: string[], b: string[]) =>
  compareLogical(
    a.map((s, i) => p(i + 1, s)),
    b.map((s, i) => p(i + 1, s)),
  );
describe("pagination-independent regression corpus", () => {
  it("distinctive revised content crosses an exact anchor instead of matching a reused clause number", () => {
    const r = c(
      [
        "1.1 Display brightness maximum 450 cd/m²\n1.2 Unchanged warranty coverage of three years\n1.3 Network adapter Ethernet 1 Gbps",
      ],
      [
        "1.1 Network adapter Ethernet 2 Gbps\n1.2 Unchanged warranty coverage of three years\n1.3 Display brightness maximum 400 cd/m²",
      ],
    );
    const brightness = r.alignments.find((e) =>
      e.sourceText?.original.includes("brightness"),
    )!;
    expect(brightness.sourceText?.revised).toContain("brightness maximum 400");
    expect(brightness.structuralChanges).toContain("RENUMBERED");
    expect(brightness.diffs.numbers.original).toContain("450");
    expect(brightness.diffs.numbers.revised).toContain("400");
  });
  it("OCR labels without a gap preserve hierarchy, while quantity continuations remain body text", () => {
    expect(clauseStart("1.39.10สามารถบันทึกไฟล์")).toMatchObject({
      canonical: "1.39.10",
      body: "สามารถบันทึกไฟล์",
    });
    expect(clauseStart("๒.๒๗.๑๐มีช่องสำหรับอ่านข้อมูล")).toMatchObject({
      canonical: "2.27.10",
    });
    for (const quantity of [
      "400 cd/m²",
      "20 จุดทั้งบนระบบปฏิบัติการ",
      "1.07 พันล้านสี",
      "3.50 GHz",
      "5 เครื่อง",
      "1 ชุด",
    ])
      expect(clauseStart(quantity), quantity).toBeNull();
    const doc = reconstructDocument([
      p(
        1,
        "5. มีความสว่างไม่น้อยกว่า\n400 cd/m²\n6. รองรับจุดสัมผัส\n20 จุดทั้งบนระบบปฏิบัติการ",
      ),
    ]);
    expect(doc.unitIds.map((id) => doc.nodes[id].clauseIdentifier)).toEqual([
      "5",
      "6",
    ]);
    expect(doc.nodes[doc.unitIds[0]].normalizedText).toContain("400 cd/m²");
  });
  it("grouped alignment supports exact many-to-many redistribution", () => {
    const r = c(
      [
        "1 Alpha paragraph contains common words\n2 Beta continuation with distinct technical detail",
      ],
      [
        "1 Alpha paragraph contains\n2 common words Beta continuation with distinct technical detail",
      ],
    );
    expect(r.summary.status).toBe("UNCHANGED");
    expect(r.alignments.some((e) => e.topology === "many-to-many")).toBe(true);
  });
  it("a numeric value near the page boundary is not discarded as a page number without sequence evidence", () => {
    const d = reconstructDocument([
      p(1, "12", {
        boxes: [{ text: "12", x: 430, y: 780, width: 20, height: 12 }],
      }),
    ]);
    expect(d.excludedRegions).toHaveLength(0);
    expect(d.normalizedText).toBe("12");
  });
  it("01 identical text with different pagination", () => {
    const r = c(
      ["4.1 The equipment shall support", "12 cores and 32 GB memory."],
      ["4.1 The equipment shall support 12 cores and 32 GB memory."],
    );
    expect(r.summary.status).toBe("UNCHANGED");
    expect(r.alignments[0].structuralChanges).toContain("REFLOWED");
  });
  it("02 paragraph insertion shifts subsequent pages", () => {
    const r = c(
      ["1 First requirement", "2 Second requirement", "3 Third requirement"],
      [
        "1 First requirement",
        "7 A wholly new budget approval requirement",
        "2 Second requirement",
        "3 Third requirement",
      ],
    );
    expect(r.summary.added).toBe(1);
    expect(r.summary.modified).toBe(0);
    expect(r.summary.moved).toBe(0);
  });
  it("03 cross-page clause references both source pages", () => {
    const r = c(
      ["4.3.1 Processor must have", "12 cores."],
      ["4.3.1 Processor must have 12 cores."],
    );
    expect(r.alignments[0].originalPages).toEqual([1, 2]);
    expect(r.alignments[0].revisedPages).toEqual([1]);
    expect(r.findings[0].original?.sourceRefs).toHaveLength(2);
  });
  it("04 36 to 31 pages uses content, not page proximity", () => {
    const lines = Array.from(
      { length: 72 },
      (_, i) =>
        `${i + 1}.1 Requirement feature ${i + 1} must support configuration number ${i + 100}.`,
    );
    const pack = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        lines
          .slice(Math.floor((i * 72) / n), Math.floor(((i + 1) * 72) / n))
          .join("\n"),
      );
    const r = c(pack(36), pack(31));
    expect(r.summary.status).toBe("UNCHANGED");
    expect(r.summary.unchanged).toBe(72);
  });
  it("05 font and margin changes are structural only", () => {
    const a = p(1, "1 CPU shall have 12 cores", {
        boxes: [
          {
            text: "1 CPU shall have 12 cores",
            x: 30,
            y: 70,
            width: 250,
            height: 12,
          },
        ],
      }),
      b = p(1, a.text, {
        boxes: [{ text: a.text, x: 70, y: 100, width: 300, height: 18 }],
      });
    const r = compareLogical([a], [b]);
    expect(r.summary.status).toBe("UNCHANGED");
    expect(r.alignments[0].structuralChanges).toContain("FORMATTING_CHANGED");
  });
  it("06 numeric change survives pagination shifts", () => {
    const r = c(
      ["4.1 CPU must support", "12 cores at 3.5 GHz"],
      ["4.1 CPU must support 16 cores at 3.5 GHz"],
    );
    expect(r.summary.modified).toBe(1);
    expect(
      r.alignments[0].diffs.numbers.changes.some(
        (x) => x.added && x.value.includes("16"),
      ),
    ).toBe(true);
  });
  it("07 renumbered unchanged body", () => {
    const r = c(
      ["4.1 Warranty must cover 3 years"],
      ["7.5 Warranty must cover 3 years"],
    );
    expect(r.summary.status).toBe("UNCHANGED");
    expect(r.alignments[0].structuralChanges).toContain("RENUMBERED");
  });
  it("08 moved sections preserve content", () => {
    const r = c(
      [
        "Section 1 Hardware\n1.1 CPU minimum 12 cores\nSection 2 Service\n1.1 Warranty 3 years",
      ],
      [
        "Section 2 Service\n1.1 Warranty 3 years\nSection 1 Hardware\n1.1 CPU minimum 12 cores",
      ],
    );
    expect(r.summary.status).toBe("UNCHANGED");
    expect(r.summary.moved).toBeGreaterThan(0);
  });
  it("09 repeated local IDs retain parent context and unique IDs", () => {
    const r = c(
      [
        "Section 1 Hardware\n1.1 CPU 12 cores\nSection 2 Service\n1.1 Warranty 3 years",
      ],
      [
        "Section 1 Hardware\n1.1 CPU 16 cores\nSection 2 Service\n1.1 Warranty 3 years",
      ],
    );
    const clauses = Object.values(r.original.nodes).filter(
      (n) => n.kind === "clause",
    );
    expect(new Set(clauses.map((n) => n.id)).size).toBe(2);
    expect(new Set(clauses.map((n) => n.scope)).size).toBe(2);
    expect(r.summary.modified).toBe(1);
    expect(
      r.findings.find((f) => f.contentChange === "MODIFIED")?.original?.content,
    ).toContain("CPU");
  });
  it("10 repeated margins excluded conservatively with raw evidence", () => {
    const pages = Array.from({ length: 3 }, (_, i) =>
      p(
        i + 1,
        `Procurement Office\n${i + 1}.1 Must retain 12 GB\nPage ${i + 1}`,
        {
          boxes: [
            {
              text: "Procurement Office",
              x: 50,
              y: 20,
              width: 160,
              height: 12,
            },
            {
              text: `${i + 1}.1 Must retain 12 GB`,
              x: 40,
              y: 650,
              width: 200,
              height: 12,
            },
            { text: `Page ${i + 1}`, x: 280, y: 775, width: 40, height: 12 },
          ],
        },
      ),
    );
    const d = reconstructDocument(pages);
    expect(d.excludedRegions).toHaveLength(6);
    expect(d.normalizedText).toContain("12 GB");
    expect(d.rawText).toContain("Procurement Office");
    expect(d.excludedRegions.every((e) => d.nodes[e.spanId])).toBe(true);
  });
  it("11 Thai OCR substitutions are possible changes, never exact equality", () => {
    const r = compareLogical(
      [p(1, "๔.๑ ต้องมีหน่วยความจำไม่น้อยกว่า ๓๒ GB")],
      [
        p(8, "๔.๑ ต้องมีหน่วยความจําไม่น้อยกว่า ๓๗ GB", {
          textSource: "ocr",
          confidence: 58,
        }),
      ],
    );
    expect(r.summary.status).toBe("INCONCLUSIVE");
    expect(r.alignments[0].contentChange).toBe("POSSIBLE_CHANGE");
    expect(r.alignments[0].diffs.numbers.original).toContain("๓๒");
  });
  it("12 table cells and cross-page continuation retained with review", () => {
    const a = [
        p(1, "4.1 Required equipment\nCPU | 12 cores"),
        p(2, "Memory | 32 GB"),
      ],
      b = [p(1, "4.1 Required equipment\nCPU | 12 cores\nMemory | 32 GB")];
    const r = compareLogical(a, b);
    expect(r.summary.modified).toBe(0);
    expect(r.original.normalizedText).toContain("Memory | 32 GB");
    expect(r.alignments[0].originalPages).toEqual([1, 2]);
  });
  it("13 annotation-only edits leave logical content unchanged", () => {
    const a = [p(1, "1 CPU minimum 12 cores")],
      b = [
        p(1, a[0].text, { annotations: 2, annotationFingerprint: "comment" }),
      ];
    const r = compareLogical(a, b),
      v = assessVisual(a, b, []);
    expect(r.summary.status).toBe("UNCHANGED");
    expect(v.annotationChanged).toBe(true);
    expect(
      assessVisual(a, [...a, p(2, "Extra pagination without annotations")], [])
        .annotationChanged,
    ).toBe(false);
  });
  it("14 simultaneous additions/deletions retain exact neighbors", () => {
    const r = c(
      [
        "1 CPU 12 cores\n2 Delivery by sea freight\n3 Warranty 3 years\n4 Annual training seminar",
      ],
      [
        "1 CPU 12 cores\n8 Budget approval by procurement committee\n3 Warranty 3 years\n9 Security clearance required",
      ],
    );
    expect(r.summary.unchanged).toBe(2);
    expect(r.summary.added).toBe(2);
    expect(r.summary.removed).toBe(2);
  });
  it("15 indistinguishable duplicate candidates remain ambiguous", () => {
    const r = c(
      ["1 Common warranty 3 years"],
      ["2 Common warranty 3 years\n3 Common warranty 3 years"],
    );
    expect(r.alignments.some((e) => e.ambiguous)).toBe(true);
  });
  it("16 incomplete OCR coverage prohibits equality claim", () => {
    const r = compareLogical(
      [p(1, "1 CPU minimum 12 cores")],
      [p(1, "", { textSource: "unavailable" })],
    );
    expect(r.summary.status).toBe("INCONCLUSIVE");
    expect(r.summary.complete).toBe(false);
    expect(r.alignments[0].needsReview).toBe(true);
  });
  it("17 image changes are independent visual evidence", () => {
    const pages = [p(1, "1 CPU minimum 12 cores")],
      r = compareLogical(pages, pages),
      m: PageMatch = {
        id: "p",
        original: 1,
        revised: 1,
        type: "MODIFIED",
        confidence: 1,
        moved: false,
        ambiguous: false,
        visual: {
          width: 600,
          height: 800,
          exactPixels: 250,
          totalPixels: 480000,
          percentage: 0.05,
          tolerantPixels: 250,
          regions: [],
          dimensionsDiffer: false,
          preprocessingApplied: false,
        },
      };
    const v = assessVisual(pages, pages, [m]);
    expect(v.status).toBe("CHANGED");
    expect(r.summary.status).toBe("UNCHANGED");
    expect(comparisonStatus(r, v, "logical")).toBe(
      "NO_CONTENT_DIFFERENCES_DETECTED",
    );
    expect(comparisonStatus(r, v, "visual")).toBe(
      "CONTENT_DIFFERENCES_DETECTED",
    );
  });
  it("18 modified, renumbered and reflowed flags can coexist", () => {
    const r = c(
      ["4.1 CPU must provide", "12 cores\n4.2 Warranty 3 years"],
      ["7.1 CPU must provide 16 cores\n4.2 Warranty 3 years"],
    );
    const e = r.alignments.find((e) => e.contentChange === "MODIFIED");
    expect(e?.structuralChanges).toEqual(
      expect.arrayContaining(["RENUMBERED", "REFLOWED"]),
    );
    expect(r.summary.unchanged).toBe(1);
  });
  it("grouped DP supports one-to-many and many-to-one", () => {
    for (const [a, b] of [
      [
        [
          "1 Alpha requirement has two independent parts and a long continuation",
        ],
        [
          "1 Alpha requirement has two independent parts\n2 and a long continuation",
        ],
      ],
      [
        [
          "1 Alpha requirement has two independent parts\n2 and a long continuation",
        ],
        [
          "1 Alpha requirement has two independent parts and a long continuation",
        ],
      ],
    ]) {
      const r = c(a, b);
      expect(r.summary.status).toBe("UNCHANGED");
      expect(r.alignments[0].topology).not.toBe("one-to-one");
    }
  });
  it("stable internal IDs survive page renumbering", () => {
    const a = reconstructDocument([p(1, "4.1 Hardware required")], "doc"),
      b = reconstructDocument([p(21, "4.1 Hardware required")], "doc");
    expect(a.unitIds).toEqual(b.unitIds);
    expect(alignDocuments(a, b).summary.status).toBe("UNCHANGED");
  });
});
