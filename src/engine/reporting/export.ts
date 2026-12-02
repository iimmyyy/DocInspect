import type { ComparisonResult } from "../../types";
import { download } from "../../lib/utils";
export type ReportFormat = "json" | "csv" | "xlsx" | "pdf";
const columns = [
  "Clause",
  "Original clause",
  "Revised clause",
  "Change",
  "Original requirement",
  "Revised requirement",
  "Field",
  "Previous value",
  "Revised value",
  "Category",
  "Potential impact",
  "Severity",
  "Original pages",
  "Revised pages",
  "Confidence",
  "Review",
  "Notes",
  "Rule",
  "Content change",
  "Structural changes",
  "Alignment ID",
  "Original logical ID",
  "Revised logical ID",
  "Original source references",
  "Revised source references",
  "Numeric diff",
  "Unit diff",
  "Wording diff",
  "Alignment uncertainty",
];
export function reportRows(r: ComparisonResult) {
  return r.findings.map((f) => [
    f.revised?.id ?? f.original?.id ?? "",
    f.original?.id ?? "",
    f.revised?.id ?? "",
    f.type,
    f.original?.content ?? "",
    f.revised?.content ?? "",
    f.field,
    f.previousValue,
    f.revisedValue,
    f.category,
    f.impact,
    f.severity,
    f.original?.pages.join(", ") ?? "",
    f.revised?.pages.join(", ") ?? "",
    f.confidence,
    f.review,
    f.notes,
    f.rule,
    f.contentChange ?? f.type,
    (f.structuralChanges ?? []).join(" | "),
    f.alignmentId ?? "",
    f.original?.logicalId ?? "",
    f.revised?.logicalId ?? "",
    JSON.stringify(f.original?.sourceRefs ?? []),
    JSON.stringify(f.revised?.sourceRefs ?? []),
    JSON.stringify(
      r.logical?.alignments.find((e) => e.id === f.alignmentId)?.diffs
        .numbers ?? {},
    ),
    JSON.stringify(
      r.logical?.alignments.find((e) => e.id === f.alignmentId)?.diffs.units ??
        {},
    ),
    JSON.stringify(
      r.logical?.alignments.find((e) => e.id === f.alignmentId)?.diffs
        .wording ?? {},
    ),
    (
      r.logical?.alignments.find((e) => e.id === f.alignmentId)?.reasons ?? []
    ).join(" | "),
  ]);
}
const csvCell = (value: unknown) => {
  let s = String(value ?? "");
  if (/^[\s]*[=+\-@]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
export function toCSV(r: ComparisonResult): string {
  const summary = summaryLines(r);
  return (
    "\ufeff" +
    [...summary.map((s) => [s]), [], columns, ...reportRows(r)]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n")
  );
}
export function summaryLines(r: ComparisonResult): string[] {
  return [
    `DocInspect ${r.appVersion} / schema ${r.schemaVersion}`,
    `Comparison: ${r.id}`,
    `Date/time: ${r.timestamp}`,
    `Status: ${r.status}`,
    `Comparison basis: ${r.settings.comparisonBasis ?? "visual (legacy)"}`,
    `Logical content: ${r.logical ? JSON.stringify(r.logical.summary) : "not evaluated"}`,
    `Visual/layout: ${r.visual ? JSON.stringify(r.visual) : "not evaluated"}`,
    `Duration: ${(r.durationMs / 1000).toFixed(2)} seconds`,
    `Baseline: ${r.binary?.original.name ?? "Unavailable"} / ${r.binary?.original.size ?? "?"} bytes / SHA-256 ${r.binary?.original.hash ?? "unavailable"}`,
    `Revised: ${r.binary?.revised.name ?? "Unavailable"} / ${r.binary?.revised.size ?? "?"} bytes / SHA-256 ${r.binary?.revised.hash ?? "unavailable"}`,
    `Binary comparison: ${r.binary?.equal ? "equal" : "different or incomplete"} / different bytes: ${r.binary?.differentBytes ?? "?"} / first differing offset (zero based): ${r.binary?.firstDifference ?? "none"}`,
    "Methodology: direct bytes and SHA-256 first; reliable native text/local OCR before document reconstruction; distinctive exact anchors, grouped sequence alignment and global fuzzy recovery; deterministic fine diffs. Page raster diagnostics are independent of logical status. No cryptographic signature validation.",
    ...(r.logical?.alignments.map(
      (e) =>
        `Content ${e.id}: ${e.contentChange}; structure ${e.structuralChanges.join(",")}; ${e.topology}; pages ${e.originalPages.join(",")} -> ${e.revisedPages.join(",")}; score ${e.score}; review ${e.needsReview}; reasons ${e.reasons.join("; ")}`,
    ) ?? []),
    ...[r.logical?.original, r.logical?.revised].flatMap(
      (d) =>
        d?.excludedRegions.map(
          (e) =>
            `Excluded ${d.id} p.${e.page} [${e.rule}]: ${e.rawText}; ${e.reason}`,
        ) ?? [],
    ),
    ...r.stages.map((s) => `Stage ${s.name}: ${s.state}. ${s.detail}`),
    `Settings: ${JSON.stringify(r.settings)}`,
    ...r.metadata.map(
      (m) => `Metadata ${m.field}: ${m.original} -> ${m.revised}`,
    ),
    ...r.matches.map(
      (m) =>
        `Pages ${m.original ?? "-"} -> ${m.revised ?? "-"}: ${m.type}, matching score ${m.confidence.toFixed(4)}${m.ambiguous ? ", AMBIGUOUS" : ""}; exact pixels ${m.visual?.exactPixels ?? "not compared"} / ${m.visual?.totalPixels ?? "?"}; normalized text change ${m.textChanged ?? "not evaluated"}`,
    ),
    ...r.matches
      .filter((m) => m.textChanged)
      .flatMap((m) => [
        `Baseline text [page ${m.original}]: ${r.original?.pages[(m.original ?? 1) - 1]?.text ?? "unavailable"}`,
        `Revised text [page ${m.revised}]: ${r.revised?.pages[(m.revised ?? 1) - 1]?.text ?? "unavailable"}`,
      ]),
    ...[...(r.original?.pages ?? []), ...(r.revised?.pages ?? [])]
      .filter((p) => p.ocr)
      .map(
        (p) =>
          `OCR page ${p.page}: ${p.ocr!.modelVersion}, ${(p.ocr!.confidence * 100).toFixed(1)}% confidence, ${p.ocr!.durationMs.toFixed(0)}ms; ${p.ocr!.warnings.map((w) => w.reason).join("; ")}`,
      ),
    "Uncertainties and limitations (always included):",
    ...r.limitations,
    ...(r.error ? [r.error] : []),
    "Automated impact categories are deterministic review aids; they are not legal or professional verification.",
  ];
}
export async function exportReport(
  result: ComparisonResult,
  format: ReportFormat,
  selected = false,
) {
  const unresolved = result.findings.filter(
    (f) =>
      ((f.contentChange ?? f.type) !== "UNCHANGED" ||
        result.logical?.alignments.find((e) => e.id === f.alignmentId)
          ?.needsReview) &&
      (f.review === "pending" ||
        f.type === "NEEDS_REVIEW" ||
        f.type === "POSSIBLE_CHANGE"),
  );
  const r = {
    ...result,
    limitations: [
      ...result.limitations,
      ...unresolved.map(
        (f) =>
          `Unresolved finding ${f.id}, clause ${f.original?.id ?? "-"} -> ${f.revised?.id ?? "-"}, ${f.type}, review ${f.review}, score ${f.confidence.toFixed(4)}, baseline pages ${f.original?.pages.join(",") ?? "-"}, revised pages ${f.revised?.pages.join(",") ?? "-"}. ${f.rule}. Notes: ${f.notes}`,
      ),
    ],
    findings: selected
      ? result.findings.filter((f) => f.selected && f.review === "accepted")
      : result.findings,
  };
  const name = `docinspect-${r.id.slice(0, 8)}`;
  if (format === "json") {
    download(
      JSON.stringify(
        {
          ...r,
          exportScope: selected ? "accepted-and-selected" : "all",
          omittedFindings: result.findings.length - r.findings.length,
          unresolvedFindings: unresolved,
        },
        null,
        2,
      ),
      `${name}.json`,
    );
    return;
  }
  if (format === "csv") {
    download(toCSV(r), `${name}.csv`, "text/csv;charset=utf-8");
    return;
  }
  if (format === "xlsx") {
    const { Workbook } = await import("exceljs"),
      book = new Workbook();
    book.creator = "DocInspect";
    const summary = book.addWorksheet("Comparison");
    summary.addRow(["Comparison record"]);
    for (const line of summaryLines(r)) summary.addRow([line]);
    summary.getColumn(1).width = 120;
    summary.eachRow((row) => {
      row.alignment = { wrapText: true, vertical: "top" };
      row.font = { name: "Noto Sans Thai", size: 11 };
    });
    const sheet = book.addWorksheet("Requirements");
    sheet.addRow(columns);
    reportRows(r).forEach((row) => sheet.addRow(row));
    const unresolvedSheet = book.addWorksheet("Unresolved findings");
    unresolvedSheet.addRow(columns);
    reportRows({ ...result, findings: unresolved }).forEach((row) =>
      unresolvedSheet.addRow(row),
    );
    unresolvedSheet.columns.forEach((c) => {
      c.width = 35;
    });
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: columns.length },
    };
    sheet.columns.forEach((c, i) => {
      c.width = [4, 5, 10, 16, 17].includes(i) ? 65 : 22;
    });
    sheet.eachRow((row, n) => {
      row.font = {
        name: "Noto Sans Thai",
        size: 11,
        bold: n === 1,
        color: { argb: n === 1 ? "FFFFFFFF" : "FF1E293B" },
      };
      if (n === 1)
        row.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF183D39" },
        };
      row.alignment = { wrapText: true, vertical: "top" };
    });
    const bytes = await book.xlsx.writeBuffer();
    download(
      new Uint8Array(bytes),
      `${name}.xlsx`,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    return;
  }
  const [{ PDFDocument, rgb }, { default: fontkit }] = await Promise.all([
      import("pdf-lib"),
      import("@pdf-lib/fontkit"),
    ]),
    pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const response = await fetch("/fonts/NotoSansThai-Regular.ttf");
  if (!response.ok) throw new Error("Bundled Thai report font is unavailable");
  const font = await pdf.embedFont(await response.arrayBuffer(), {
    subset: true,
  });
  let page = pdf.addPage([595.28, 841.89]),
    y = 790;
  const lines = [
    ...summaryLines(r),
    `Findings included: ${r.findings.length} of ${result.findings.length} (${selected ? "accepted and selected" : "all"})`,
    ...r.findings.flatMap((f) => [
      `${f.contentChange ?? f.type} | ${(f.structuralChanges ?? []).join(", ")} | Clause ${f.original?.id ?? "-"} -> ${f.revised?.id ?? "-"} | ${f.severity}`,
      `Original [${f.original?.pages.join(",") ?? "-"}]: ${f.original?.content ?? ""}`,
      `Revised [${f.revised?.pages.join(",") ?? "-"}]: ${f.revised?.content ?? ""}`,
      `Category: ${f.category}. Field: ${f.field}. Values: ${f.previousValue} -> ${f.revisedValue}`,
      `Rule: ${f.rule}. Potential impact: ${f.impact}`,
      `Review: ${f.review}. Notes: ${f.notes}`,
    ]),
  ];
  const supported = new Set(font.getCharacterSet());
  for (const raw of lines)
    for (const paragraph of raw.split("\n")) {
      let line = "";
      const draw = () => {
        if (y < 52) {
          page = pdf.addPage([595.28, 841.89]);
          y = 790;
        }
        page.drawText(line, {
          x: 42,
          y,
          size: 10,
          font,
          color: rgb(0.1, 0.15, 0.2),
        });
        y -= 18;
        line = "";
      };
      for (const { segment: char } of new Intl.Segmenter("th", {
        granularity: "grapheme",
      }).segment(paragraph)) {
        if (
          Array.from(char).some(
            (codepoint) => !supported.has(codepoint.codePointAt(0)!),
          )
        )
          throw new Error(
            `Report font does not cover U+${char.codePointAt(0)!.toString(16)}. Export JSON or Excel to preserve this character.`,
          );
        if (line && font.widthOfTextAtSize(line + char, 10) > 510) draw();
        line += char;
      }
      draw();
      y -= 4;
    }
  const bytes = await pdf.save();
  download(new Uint8Array(bytes), `${name}.pdf`, "application/pdf");
}
