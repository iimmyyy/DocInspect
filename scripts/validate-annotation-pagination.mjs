import { enableTechnical, configure } from "./browser-controls.mjs";
import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
const origin = process.env.DOCINSPECT_ORIGIN ?? "http://127.0.0.1:5174",
  dir = "benchmarks/results/private",
  corpus = JSON.parse(
    (await readFile("benchmarks/private/corpus.json", "utf8")).replace(
      /^\uFEFF/,
      "",
    ),
  );
const browser = await chromium.launch(),
  context = await browser.newContext(),
  page = await context.newPage(),
  network = [];
await context.route("**/*", (route) => {
  const r = route.request();
  network.push({ origin: new URL(r.url()).origin, method: r.method() });
  return new URL(r.url()).origin === origin &&
    ["GET", "HEAD"].includes(r.method())
    ? route.continue()
    : route.abort();
});
await context.addInitScript(() =>
  localStorage.setItem(
    "docinspect-settings",
    JSON.stringify({
      mode: "standard",
      comparisonBasis: "logical",
      ocrEngine: "openthai",
      ocrFallback: false,
      ocrScale: 1.5,
    }),
  ),
);
try {
  await enableTechnical(page.context());
  await page.goto(origin);
  await page
    .getByLabel("Baseline document", { exact: true })
    .setInputFiles(
      path.resolve("benchmarks/private/documents", corpus.release),
    );
  await page
    .getByLabel("Revised document", { exact: true })
    .setInputFiles(
      path.resolve("benchmarks/private/documents", corpus.checked),
    );
  await page
    .getByRole("button", { name: "Compare documents", exact: true })
    .click();
  const timer = setInterval(async () => {
    try {
      console.log(
        (await page.locator(".progress-block").innerText()).replace(
          /\s+/g,
          " ",
        ),
      );
    } catch {
      /* Result can replace progress panel. */
    }
  }, 20000);
  try {
    await page
      .getByRole("heading", {
        name: /^(INCONCLUSIVE|CONTENT DIFFERENCES DETECTED|NO CONTENT DIFFERENCES DETECTED|PROCESSING ERROR)$/,
      })
      .waitFor({ timeout: 900000 });
  } finally {
    clearInterval(timer);
  }
  await configure(page, async () => {
    await page.getByLabel("Report format").selectOption("json");
  });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report", exact: true }).click(),
  ]);
  await download.saveAs(`${dir}/pagination-release-checked.json`);
  const r = JSON.parse(
    await readFile(`${dir}/pagination-release-checked.json`, "utf8"),
  );
  if (r.error) throw new Error(r.error);
  const summary = {
    timestamp: new Date().toISOString(),
    browser: browser.version(),
    status: r.status,
    durationMs: r.durationMs,
    logicalDurationMs: r.logical.durationMs,
    logical: r.logical.summary,
    originalPages: r.original.pages.length,
    revisedPages: r.revised.pages.length,
    checkedUnreliableText: r.revised.pages.filter(
      (p) => p.textReliability && !p.textReliability.usable,
    ).length,
    annotationCount: r.revised.pages.reduce((s, p) => s + p.annotations, 0),
    annotationChanged: r.visual.annotationChanged,
    cacheHits: r.revised.pages.filter((p) => p.ocr.cache?.hit).length,
    changedRasterPages: r.matches
      .filter((m) => m.visual?.exactPixels > 0)
      .map((m) => ({
        original: m.original,
        revised: m.revised,
        pixels: m.visual.exactPixels,
      })),
    comparedSourceRegions: r.logical.alignments.filter(
      (e) => e.visual?.state === "compared",
    ).length,
    unresolvedSourceRegions: r.logical.alignments.filter(
      (e) => e.visual?.state === "unresolved",
    ).length,
    verifiedGroundTruth: false,
    network: {
      external: network.filter((r) => r.origin !== origin).length,
      writes: network.filter((r) => !["GET", "HEAD"].includes(r.method)).length,
    },
  };
  await writeFile(
    `${dir}/pagination-release-checked-summary.json`,
    JSON.stringify(summary, null, 2),
  );
  console.log(JSON.stringify(summary, null, 2));
  if (
    summary.originalPages !== 31 ||
    summary.revisedPages !== 31 ||
    summary.checkedUnreliableText !== 31 ||
    summary.annotationCount !== 98 ||
    !summary.annotationChanged ||
    summary.cacheHits !== 30 ||
    summary.network.external ||
    summary.network.writes
  )
    throw new Error("Real annotation/corrupt-layer/pixel-cache regression");
} finally {
  await browser.close();
}
