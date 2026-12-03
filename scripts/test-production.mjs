import { enableTechnical, configure } from "./browser-controls.mjs";
import { chromium } from "playwright";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
const artifactPrefix = process.env.BROWSER_CHANNEL
  ? `production-${process.env.BROWSER_CHANNEL}`
  : "production";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL }),
  context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
  }),
  page = await context.newPage(),
  errors = [],
  warnings = [],
  requests = [];
let internalBrowserRequests = 0;
context.on("request", (r) => {
  if (/^https?:/.test(r.url()))
    requests.push({ url: r.url(), method: r.method() });
  else internalBrowserRequests++;
});
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error") {
    if (m.location().url.startsWith("edge://"))
      warnings.push(`Browser-internal download UI diagnostic: ${m.text()}`);
    else if (m.text().includes("[W:onnxruntime:")) warnings.push(m.text());
    else errors.push(`${m.text()} [${m.location().url}]`);
  }
});
await mkdir("benchmarks/results", { recursive: true });
const report = {
  origin: "http://127.0.0.1:5174",
  browser: await browser.version(),
  errors,
  warnings,
  requests,
};
try {
  await enableTechnical(page.context());
  await page.goto(report.origin);
  await page.screenshot({
    path: `benchmarks/results/${artifactPrefix}-desktop.png`,
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "OCR validation lab", exact: true })
    .click();
  await page
    .locator("#benchmark-files")
    .setInputFiles(path.resolve("fixtures/scanned-tor.png"));
  await page
    .getByRole("button", { name: "Run local OCR", exact: true })
    .click();
  await page
    .getByRole("button", { name: "JSON", exact: true })
    .waitFor({ timeout: 120000 });
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "JSON", exact: true }).click(),
  ]);
  await d.saveAs(`benchmarks/results/${artifactPrefix}-ocr.json`);
  report.passed = true;
  report.internalBrowserRequests = internalBrowserRequests;
  report.externalRequests = requests.filter(
    (r) => !r.url.startsWith(report.origin + "/"),
  );
  report.writeRequests = requests.filter(
    (r) => !["GET", "HEAD"].includes(r.method),
  );
  await page.screenshot({
    path: `benchmarks/results/${artifactPrefix}-ocr.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: /^New comparison/ }).click();
  await page
    .getByLabel("Baseline document", { exact: true })
    .setInputFiles(path.resolve("fixtures/generated/baseline.pdf"));
  await page
    .getByLabel("Revised document", { exact: true })
    .setInputFiles(path.resolve("fixtures/generated/repaginated.pdf"));
  await page
    .getByRole("button", { name: "Compare documents", exact: true })
    .click();
  await page
    .getByRole("heading", {
      name: "NO CONTENT DIFFERENCES DETECTED",
      exact: true,
    })
    .waitFor({ timeout: 120000 });
  await configure(page, async () => {
    await page.getByLabel("Report format").selectOption("json");
  });
  const [logicalDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report", exact: true }).click(),
  ]);
  const logical = JSON.parse(
    await readFile(await logicalDownload.path(), "utf8"),
  );
  const entry = logical.logical.alignments.find(
    (e) =>
      logical.logical.original.nodes[e.originalIds[0]]?.clauseIdentifier ===
      "4.1",
  );
  if (
    logical.logical.summary.status !== "UNCHANGED" ||
    logical.logical.textPolicy !== "sentence-first-thai-spacing-v1" ||
    !entry?.sentences?.length ||
    entry?.visual?.state !== "compared" ||
    entry.revisedPages.length !== 2
  )
    throw new Error("Production logical/region comparison failed");
  await page
    .getByRole("button", { name: "Document viewer", exact: true })
    .click();
  await configure(page, async () => {
    await page
      .getByLabel("Logical alignment", { exact: true })
      .selectOption(entry.id);
  });
  await page.waitForFunction(
    () => document.querySelectorAll(".content-source canvas").length === 3,
  );
  await page
    .getByRole("region", {
      name: "Reconstructed sentence comparison",
      exact: true,
    })
    .waitFor();
  report.logical = {
    summary: logical.logical.summary,
    sourceRegionPairs: logical.logical.alignments.filter(
      (e) => e.visual?.state === "compared",
    ).length,
    crossPageNavigation: true,
    sentenceComparison: true,
    textPolicy: logical.logical.textPolicy,
  };
  await page.screenshot({
    path: `benchmarks/results/${artifactPrefix}-logical.png`,
    fullPage: true,
  });
  report.externalRequests = requests.filter(
    (r) => !r.url.startsWith(report.origin + "/"),
  );
  report.writeRequests = requests.filter(
    (r) => !["GET", "HEAD"].includes(r.method),
  );
  if (
    errors.length ||
    report.externalRequests.length ||
    report.writeRequests.length
  )
    throw new Error(
      "Production runtime/network errors; inspect production.json",
    );
  console.log(
    "Production CSP, OpenThai WASM, logical/region alignment, cross-page viewer, same-origin assets and downloads passed.",
  );
} catch (e) {
  report.passed = false;
  report.error = String(e);
  console.log(String(e));
  process.exitCode = 1;
} finally {
  await writeFile(
    `benchmarks/results/${artifactPrefix}.json`,
    JSON.stringify(report, null, 2),
  );
  await browser.close();
}
