// Annotation/reference coverage is deliberately separate from OCR accuracy.
// All inputs and detailed outputs must stay in the ignored private benchmark tree.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
const privateRoot = path.resolve("benchmarks");
const local = (value) => {
  const resolved = path.resolve(value);
  const relative = path.relative(privateRoot, resolved);
  if (
    relative.startsWith("..") ||
    path.isAbsolute(relative) ||
    !relative.split(path.sep).includes("private")
  )
    throw new Error(
      "Reference validation inputs/outputs must be in a private benchmark directory.",
    );
  return resolved;
};
const [reportPath, annotationsPath, casesPath] = process.argv
  .slice(2)
  .map(local);
if (!reportPath || !annotationsPath || !casesPath)
  throw new Error(
    "Usage: node scripts/validate-review-reference.mjs <private-report.json> <private-annotations.json> <private-cases.json>",
  );
const read = async (p) =>
  JSON.parse((await readFile(p, "utf8")).replace(/^\uFEFF/, ""));
const report = await read(reportPath),
  annotations = await read(annotationsPath),
  manifest = await read(casesPath);
if (
  report.binary?.original.hash !== manifest.originalHash ||
  report.binary?.revised.hash !== manifest.revisedHash
)
  throw new Error("Reference document hashes do not match the report.");
const overlaps = (a, b) =>
  Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) &&
  Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);
const entries = report.logical?.alignments ?? [],
  operations = entries
    .flatMap((e) => e.operations ?? [])
    .filter((o) => o.type !== "EQUAL");
const marks = annotations
  .filter((a) => a.type === "Highlight" || a.type === "Square")
  .map((a, index) => {
    const page = report.revised.pages.find((p) => p.page === a.page),
      [x, y, right, top] = a.rect,
      box = { x, y: page.height - top, width: right - x, height: top - y };
    const direct = operations.filter((o) =>
      o.revisedRegions.some((r) => r.page === a.page && overlaps(box, r)),
    );
    return {
      index,
      page: a.page,
      type: a.type,
      box,
      localizedOperationIds: direct.map((o) => o.id),
    };
  });
const cases = manifest.cases.map((test) => {
  const pattern = (side) => new RegExp(test[`${side}Pattern`], "u");
  const inPage = (entry, side) =>
    entry[`${side}Pages`].includes(test[`${side}Page`]);
  const candidates = entries.filter(
    (e) =>
      inPage(e, "original") &&
      inPage(e, "revised") &&
      pattern("original").test(e.sourceText.original) &&
      pattern("revised").test(e.sourceText.revised),
  );
  const ranges = (e, side) => {
    const m = pattern(side).exec(e.sourceText[side]);
    return { start: m.index, end: m.index + m[0].length };
  };
  const intersects = (a, b) => a.start < b.end && a.end > b.start;
  const changes = candidates.flatMap((e) =>
    e.operations.filter(
      (o) =>
        o.type !== "EQUAL" &&
        (intersects(o.originalOffsets, ranges(e, "original")) ||
          intersects(o.revisedOffsets, ranges(e, "revised"))),
    ),
  );
  const state =
    test.kind === "shared-review"
      ? candidates.length && !changes.length
        ? "shared-issue-not-a-version-change"
        : "requires-inspection"
      : changes.length
        ? "detected"
        : candidates.length
          ? "missing-difference"
          : "not-aligned-or-not-read";
  return {
    id: test.id,
    kind: test.kind,
    state,
    referenceVerified: test.referenceVerified === true,
    alignmentIds: candidates.map((e) => e.id),
    operationIds: changes.map((o) => o.id),
    hasLocalizedEvidence: changes.some(
      (o) => o.originalRegions.length || o.revisedRegions.length,
    ),
  };
});
const summary = {
  timestamp: new Date().toISOString(),
  appVersion: report.appVersion,
  report: path.basename(reportPath),
  documentPages: [report.original.pages.length, report.revised.pages.length],
  annotations: {
    total: annotations.length,
    notes: annotations.filter((a) => a.type === "FreeText").length,
    markedRegions: marks.length,
    withRevisedHighlightOverlap: marks.filter(
      (m) => m.localizedOperationIds.length,
    ).length,
  },
  selectedRevisionCases: {
    total: cases.filter((c) => c.kind === "revision").length,
    detected: cases.filter(
      (c) => c.kind === "revision" && c.state === "detected",
    ).length,
  },
  sharedReviewCases: cases.filter((c) => c.kind === "shared-review").length,
  fullyVerifiedGroundTruth: false,
  CER: null,
  WER: null,
  numericAccuracy: null,
  limitation:
    "Marked-region overlap is a diagnostic, not recall or accuracy. A deletion can have geometry only in the baseline. Notes can describe shared proofreading issues, genuine revisions, OCR errors, or ambiguous clauses. Unscored passages require manual verification.",
  cases,
  marks,
};
await writeFile(
  local(
    path.join(path.dirname(reportPath), "review-reference-validation.json"),
  ),
  JSON.stringify(summary, null, 2),
);
console.log(
  JSON.stringify({ ...summary, cases: undefined, marks: undefined }, null, 2),
);
