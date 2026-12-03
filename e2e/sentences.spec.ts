import { configure } from "./fixtures";
import { test, expect, type Page } from "./fixtures";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ComparisonResult } from "../src/types";
async function compare(page: Page, a: string, b: string) {
  await page.goto("/");
  await page
    .getByLabel("Baseline document", { exact: true })
    .setInputFiles(path.resolve(`fixtures/generated/${a}.pdf`));
  await page
    .getByLabel("Revised document", { exact: true })
    .setInputFiles(path.resolve(`fixtures/generated/${b}.pdf`));
  await page
    .getByRole("button", { name: "Compare documents", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: /^(CONTENT DIFFERENCES DETECTED|NO CONTENT DIFFERENCES DETECTED|INCONCLUSIVE)$/,
    }),
  ).toBeVisible();
  await configure(page, async () => {
    await page.getByLabel("Report format").selectOption("json");
  });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report", exact: true }).click(),
  ]);
  const r: ComparisonResult = JSON.parse(
    await readFile((await download.path())!, "utf8"),
  );
  await page
    .getByRole("button", { name: "Document viewer", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Reconstructed sentence comparison" }),
  ).toBeVisible();
  await expect(page.locator(".content-source canvas")).toHaveCount(2);
  return r;
}
test("Thai spacing and wrapped lines compare as the same reconstructed requirement", async ({
  page,
}) => {
  const r = await compare(page, "thai-flow-spaced", "thai-flow-joined");
  expect(r.logical!.summary.status).toBe("UNCHANGED");
  expect(r.logical!.textPolicy).toBe("sentence-first-thai-spacing-v1");
  expect(
    r
      .logical!.alignments.flatMap((e) => e.operations ?? [])
      .filter((o) => o.type !== "EQUAL"),
  ).toHaveLength(0);
  await expect(page.locator(".sentence-text mark")).toHaveCount(0);
  await expect(page.locator(".diff-highlight")).toHaveCount(0);
  await page
    .getByText("Read reconstructed document text", { exact: true })
    .click();
  await expect(
    page.getByRole("region", {
      name: "Baseline reconstructed document",
      exact: true,
    }),
  ).toContainText("อุปกรณ์ต้องรองรับระบบเครือข่าย");
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page
      .getByRole("button", { name: "Download reconstructed text", exact: true })
      .first()
      .click(),
  ]);
  expect(await readFile((await d.path())!, "utf8")).toContain("RAM 16 GB");
  await page.screenshot({
    path: "benchmarks/results/sentence-thai-spacing.png",
    fullPage: true,
  });
});
test("changed numeric wording is highlighted inside its complete sentence context", async ({
  page,
}) => {
  const r = await compare(
    page,
    "sentence-context-base",
    "sentence-context-revised",
  );
  const entry = r.logical!.alignments[0];
  expect(entry.sentences!.map((s) => s.type)).toEqual([
    "EQUAL",
    "REPLACE",
    "EQUAL",
  ]);
  await expect(page.locator(".sentence-text mark")).toHaveText(["16", "32"]);
  await expect(
    page.getByLabel("Baseline reconstructed sentence").nth(1),
  ).toContainText("RAM 16 GB required.");
  await page.screenshot({
    path: "benchmarks/results/sentence-context-numeric.png",
    fullPage: true,
  });
});
test("Thai spacing differences do not hide a real RAM value change or move raw source offsets", async ({
  page,
}) => {
  const r = await compare(page, "thai-flow-spaced", "thai-flow-changed");
  const changed = r
    .logical!.alignments.flatMap((e) => e.operations ?? [])
    .filter((o) => o.type !== "EQUAL");
  expect(changed.map((o) => [o.originalText, o.revisedText])).toEqual([
    ["16", "32"],
  ]);
  const ref = changed[0].originalSources[0],
    source = r.original!.pages[0].boxes.find((b) => b.id === ref.boxId)!;
  expect(source.text.slice(ref.start, ref.end)).toBe("16");
  await expect(page.locator(".sentence-text mark")).toHaveText(["16", "32"]);
  await page.screenshot({
    path: "benchmarks/results/sentence-thai-numeric.png",
    fullPage: true,
  });
});
