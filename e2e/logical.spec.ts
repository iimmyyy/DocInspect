import { configure, openSettings } from "./fixtures";
import { test, expect, type Page } from "./fixtures";
import path from "node:path";
import { readFile } from "node:fs/promises";
import type { ComparisonResult } from "../src/types";
async function compare(page: Page, name: string) {
  await page.goto("/");
  await page
    .getByLabel("Baseline document", { exact: true })
    .setInputFiles(path.resolve("fixtures/generated/baseline.pdf"));
  await page
    .getByLabel("Revised document", { exact: true })
    .setInputFiles(path.resolve(`fixtures/generated/${name}.pdf`));
  await page
    .getByRole("button", { name: "Compare documents", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: /^(NO CONTENT DIFFERENCES DETECTED|CONTENT DIFFERENCES DETECTED|INCONCLUSIVE|PROCESSING ERROR)$/,
    }),
  ).toBeVisible({ timeout: 120000 });
  await configure(page, async () => {
    await page.getByLabel("Report format").selectOption("json");
  });
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report", exact: true }).click(),
  ]);
  const r: ComparisonResult = JSON.parse(
    await readFile((await d.path())!, "utf8"),
  );
  expect(r.error).toBeUndefined();
  return r;
}
test("repagination keeps content unchanged and links all source pages independently", async ({
  page,
}) => {
  const r = await compare(page, "repaginated");
  expect(r.schemaVersion).toBe(3);
  expect(r.logical?.summary.status).toBe("UNCHANGED");
  expect(r.logical?.summary.modified).toBe(0);
  expect(r.visual?.annotationChanged).toBe(false);
  const e = r.logical!.alignments.find(
    (e) =>
      r.logical!.original.nodes[e.originalIds[0]]?.clauseIdentifier === "4.1",
  )!;
  expect(e.originalPages).toEqual([1]);
  expect(e.revisedPages).toEqual([1, 2]);
  expect(e.visual?.state).toBe("compared");
  expect(e.visual?.result?.exactPixels).toBeGreaterThan(0);
  await page
    .getByRole("button", { name: "Document viewer", exact: true })
    .click();
  await configure(page, async () => {
    await page
      .getByLabel("Logical alignment", { exact: true })
      .selectOption(e.id);
  });
  await expect(page.locator(".content-source canvas")).toHaveCount(3);
  await page
    .getByLabel("Revised source page", { exact: true })
    .selectOption("2");
  await expect(page.locator(".content-source canvas")).toHaveCount(2);
  await expect(
    page.getByText("Revised · page 2 · 1 source fragments", { exact: true }),
  ).toBeVisible();
  await configure(page, async () => {
    await page
      .getByRole("button", { name: "Compare aligned regions", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("exact pixels differ");
  });
});
test("annotations have independent evidence with unchanged underlying regions", async ({
  page,
}) => {
  const r = await compare(page, "annotation-only");
  expect(r.logical!.summary.status).toBe("UNCHANGED");
  expect(r.visual!.annotationChanged).toBe(true);
  expect(r.visual!.status).toBe("CHANGED");
  expect(
    r.logical!.alignments.some((e) =>
      e.structuralChanges.includes("ANNOTATION_CHANGED"),
    ),
  ).toBe(true);
  expect(
    r.logical!.alignments.every((e) => e.visual?.result?.exactPixels === 0),
  ).toBe(true);
});
test("diagram-only edits are visible without becoming textual modifications", async ({
  page,
}) => {
  const r = await compare(page, "diagram-only");
  expect(r.logical!.summary.status).toBe("UNCHANGED");
  expect(r.visual!.status).toBe("CHANGED");
  expect(r.visual!.changedPagePairs).toBe(1);
  expect(r.status).toBe("NO_CONTENT_DIFFERENCES_DETECTED");
  expect(
    r.logical!.alignments.every((e) => e.visual?.result?.exactPixels === 0),
  ).toBe(true);
});
test("a valid but sparse native header over a scan triggers document-wide OCR before alignment", async ({
  page,
}) => {
  const r = await compare(page, "partial-text"),
    p = r.revised!.pages[0];
  expect(p.nativeText).toContain("Synthetic native header");
  expect(p.textReliability?.usable).toBe(false);
  expect(p.textReliability?.reasons.join(" ")).toContain(
    "incomplete text layer",
  );
  expect(["openthai", "tesseract"]).toContain(p.ocr?.engine);
  expect(p.ocr?.cache?.pixelSha256).toMatch(/^[a-f0-9]{64}$/);
  expect(r.stages.findIndex((s) => s.name === "OCR")).toBeLessThan(
    r.stages.findIndex((s) => s.name === "Logical content alignment"),
  );
});
test("schema 1 imports are explicitly legacy and cannot claim a logical reconstruction", async ({
  page,
}) => {
  const r = await compare(page, "changed-number");
  const imported = await page.evaluate(async (r) => {
    const { parseResults } = await import("/src/storage/history.ts");
    const old = { ...r, schemaVersion: 1 };
    return parseResults(JSON.stringify(old))[0];
  }, r);
  expect(imported.schemaVersion).toBe(2);
  expect(imported.legacyPageComparison).toBe(true);
  expect(imported.logical).toBeUndefined();
  expect(imported.settings.comparisonBasis).toBe("visual");
  expect(imported.limitations.join(" ")).toContain("has not been run");
});
test("an unavailable OCR engine preserves incomplete coverage and never claims equality", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await openSettings(page);
  await configure(page, async () => {
    await page
      .getByRole("checkbox", { name: /Allow Tesseract fallback/ })
      .uncheck();
  });
  await context.route("**/models/openthai-v2.2.1/det.onnx", (route) =>
    route.fulfill({ status: 503, body: "Unavailable model regression" }),
  );
  await page.getByRole("button", { name: /^New comparison/ }).click();
  await page
    .getByLabel("Baseline document", { exact: true })
    .setInputFiles(path.resolve("fixtures/generated/baseline.pdf"));
  await page
    .getByLabel("Revised document", { exact: true })
    .setInputFiles(path.resolve("fixtures/generated/scanned.pdf"));
  await configure(page, async () => {
    await page.getByLabel("Comparison OCR engine").selectOption("openthai");
  });
  await page
    .getByRole("button", { name: "Compare documents", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "INCONCLUSIVE", exact: true })
    .waitFor({ timeout: 30000 });
  await configure(page, async () => {
    await page.getByLabel("Report format").selectOption("json");
  });
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report", exact: true }).click(),
  ]);
  const r: ComparisonResult = JSON.parse(
    await readFile((await d.path())!, "utf8"),
  );
  expect(r.stages.find((s) => s.name === "OCR")?.state).toBe("incomplete");
  expect(r.logical?.revised.coverage.missingPages).toEqual([1]);
  expect(r.limitations.join(" ")).toContain("OCR failed");
  expect(r.logical?.summary.status).toBe("INCONCLUSIVE");
});
