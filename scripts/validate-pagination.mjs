import { enableTechnical, configure } from "./browser-controls.mjs";
// Reads local fixtures through file pickers. Saves all document-derived evidence under gitignored private/.
import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
const origin = process.env.DOCINSPECT_ORIGIN ?? "http://127.0.0.1:5174";
const dir = "benchmarks/results/private",
  corpus = JSON.parse(
    (await readFile("benchmarks/private/corpus.json", "utf8")).replace(
      /^\uFEFF/,
      "",
    ),
  );
await mkdir(dir, { recursive: true });
const browser = await chromium.launch(),
  context = await browser.newContext(),
  page = await context.newPage(),
  network = [];
await context.route("**/*", (route) => {
  const r = route.request(),
    u = new URL(r.url());
  network.push({ origin: u.origin, method: r.method() });
  return u.origin === origin && ["GET", "HEAD"].includes(r.method())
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
  const attach = async (a, b) => {
    await page
      .getByLabel("Baseline document", { exact: true })
      .setInputFiles(path.resolve("benchmarks/private/documents", corpus[a]));
    await page
      .getByLabel("Revised document", { exact: true })
      .setInputFiles(path.resolve("benchmarks/private/documents", corpus[b]));
  };
  const exported = async (name) => {
    await configure(page, async () => {
      await page.getByLabel("Report format").selectOption("json");
    });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export report", exact: true }).click(),
    ]);
    await download.saveAs(`${dir}/${name}.json`);
    return JSON.parse(await readFile(`${dir}/${name}.json`, "utf8"));
  };
  await attach("civilBaseline", "civilRevised");
  await page
    .getByRole("button", { name: "Compare documents", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "BINARY IDENTICAL", exact: true })
    .waitFor();
  const binary = await exported("pagination-binary");
  if (!binary.binary.equal || binary.logical || binary.original)
    throw new Error("Binary short-circuit regression");
  console.log(
    "Civil binary short-circuit passed; SHA-256 " + binary.binary.original.hash,
  );
  await page.getByRole("button", { name: /^New comparison/ }).click();
  await attach("master", "release");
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
      /* The progress panel can disappear when the result replaces it. */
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
  const r = await exported("pagination-master-release");
  if (r.error) throw new Error(r.error);
  if (
    r.original.pages.length !== 36 ||
    r.revised.pages.length !== 31 ||
    !r.logical
  )
    throw new Error("Real reconstruction missing");
  if (r.revised.pages.some((p) => !p.ocr))
    throw new Error("OCR did not precede reconstruction on all scanned pages");
  const names = r.stages.map((s) => s.name);
  if (
    !(
      names.indexOf("OCR") < names.indexOf("Logical content alignment") &&
      names.indexOf("Logical content alignment") <
        names.indexOf("Page matching")
    )
  )
    throw new Error("OCR/alignment scheduling regression");
  const previous = JSON.parse(
    await readFile(`${dir}/real-openthai.json`, "utf8"),
  );
  const shaMatches = r.revised.pages.map((p) => ({
    page: p.page,
    matches:
      p.ocr.cache.pixelSha256 ===
      previous.results.find((o) => o.page === p.page)?.imageSHA256,
  }));
  const paired = r.logical.alignments.filter(
      (e) => e.originalIds.length && e.revisedIds.length,
    ),
    summary = {
      timestamp: new Date().toISOString(),
      browser: browser.version(),
      status: r.status,
      durationMs: r.durationMs,
      logicalDurationMs: r.logical.durationMs,
      originalPages: 36,
      revisedPages: 31,
      originalUnits: r.logical.original.unitIds.length,
      revisedUnits: r.logical.revised.unitIds.length,
      logical: r.logical.summary,
      paired: paired.length,
      crossPage: paired.filter(
        (e) =>
          JSON.stringify(e.originalPages) !== JSON.stringify(e.revisedPages),
      ).length,
      topologies: Object.fromEntries(
        [
          "one-to-one",
          "one-to-many",
          "many-to-one",
          "many-to-many",
          "unmatched",
        ].map((k) => [
          k,
          r.logical.alignments.filter((e) => e.topology === k).length,
        ]),
      ),
      ambiguous: r.logical.alignments.filter((e) => e.ambiguous).length,
      unmatched: r.logical.alignments.filter(
        (e) => !e.originalIds.length || !e.revisedIds.length,
      ).length,
      visual: r.visual,
      ocrPages: r.revised.pages.length,
      ocrOriginalInputSHA256Matches: shaMatches.filter((p) => p.matches).length,
      verifiedGroundTruth: false,
      network: {
        external: network.filter((r) => r.origin !== origin).length,
        writes: network.filter((r) => !["GET", "HEAD"].includes(r.method))
          .length,
      },
    };
  await writeFile(
    `${dir}/pagination-summary.json`,
    JSON.stringify(summary, null, 2),
  );
  console.log(
    JSON.stringify(
      {
        ...summary,
        visual: {
          status: r.visual.status,
          ambiguousPagePairs: r.visual.ambiguousPagePairs,
          unresolvedPages: r.visual.unresolvedPages.length,
        },
      },
      null,
      2,
    ),
  );
  if (summary.network.external || summary.network.writes)
    throw new Error("Privacy audit failed");
  const first = paired.find(
    (e) => e.originalPages.length && e.revisedPages.length,
  );
  await page
    .getByRole("button", { name: "Document viewer", exact: true })
    .click();
  await configure(page, async () => {
    await page
      .getByLabel("Logical alignment", { exact: true })
      .selectOption(first.id);
  });
  await page
    .getByRole("heading", { name: /Content-linked comparison/ })
    .waitFor();
  await page.locator(".content-source canvas").first().waitFor();
  console.log("Real content-linked viewer opened successfully.");
} finally {
  await browser.close();
}
