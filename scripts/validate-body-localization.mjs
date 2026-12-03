import { enableTechnical, configure } from "./browser-controls.mjs";
// Private local fixtures enter through browser file pickers, never a server route.
import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const origin = process.env.DOCINSPECT_ORIGIN ?? "http://127.0.0.1:5174";
const dir = "benchmarks/results/private";
const corpus = JSON.parse(
  (await readFile("benchmarks/private/corpus.json", "utf8")).replace(
    /^\uFEFF/,
    "",
  ),
);
await mkdir(dir, { recursive: true });
const browser = await chromium.launch();
const cdp = await browser.newBrowserCDPSession(),
  runFile = promisify(execFile);
async function sampleMemory() {
  if (process.platform !== "win32") return null;
  try {
    const info = await cdp.send("SystemInfo.getProcessInfo");
    const pids = info.processInfo
      .map((p) => Number(p.id))
      .filter(Number.isSafeInteger);
    const cmd = `$usageBytes=0; foreach($browserTaskPid in @(${pids.join(",")})){try{$usageBytes += [Diagnostics.Process]::GetProcessById($browserTaskPid).WorkingSet64}catch{}}; $usageBytes`;
    const { stdout } = await runFile(
      "powershell",
      ["-NoProfile", "-Command", cmd],
      { windowsHide: true },
    );
    return Number(stdout.trim()) || null;
  } catch {
    return null;
  }
}
const summaries = [];
const countBy = (items, field) =>
  Object.fromEntries(
    [...new Set(items.map((x) => x[field]))].map((k) => [
      k,
      items.filter((x) => x[field] === k).length,
    ]),
  );
try {
  for (const [a, b, name] of process.env.BODY_PAIR === "sentence-master-checked"
    ? [["master", "checked", "sentence-master-checked"]]
    : [
        ["civilBaseline", "civilRevised", "body-binary"],
        ["master", "release", "body-master-release"],
        ["release", "checked", "body-release-checked"],
      ]) {
    if (process.env.BODY_PAIR && name !== process.env.BODY_PAIR) continue;
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1100 },
    });
    const network = [],
      errors = [];
    await context.route("**/*", (route) => {
      const r = route.request();
      const u = new URL(r.url());
      network.push({ origin: u.origin, method: r.method() });
      return u.origin === origin && ["GET", "HEAD"].includes(r.method())
        ? route.continue()
        : route.abort();
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    await context.addInitScript(() =>
      localStorage.setItem(
        "docinspect-settings",
        JSON.stringify({
          mode: "standard",
          comparisonBasis: "logical",
          ocrEngine: "openthai",
          ocrFallback: false,
          ocrScale: 1.5,
          processingScope: "body",
          preferenceVersion: 3,
        }),
      ),
    );
    await enableTechnical(page.context());
    await page.goto(origin);
    await page
      .getByLabel("Baseline document", { exact: true })
      .setInputFiles(path.resolve("benchmarks/private/documents", corpus[a]));
    await page
      .getByLabel("Revised document", { exact: true })
      .setInputFiles(path.resolve("benchmarks/private/documents", corpus[b]));
    let sampling = true,
      peak = 0,
      samples = 0;
    const sampler = (async () => {
      while (sampling) {
        const n = await sampleMemory();
        if (n) {
          peak = Math.max(peak, n);
          samples++;
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    })();
    await page
      .getByRole("button", { name: "Compare documents", exact: true })
      .click();
    const timer = setInterval(async () => {
      try {
        console.log(
          name +
            ": " +
            (
              await page.locator(".progress-block").innerText({ timeout: 500 })
            ).replace(/\s+/g, " "),
        );
      } catch {
        /*Result replaces progress.*/
      }
    }, 20000);
    try {
      await page
        .getByRole("heading", {
          name: /^(BINARY IDENTICAL|INCONCLUSIVE|CONTENT DIFFERENCES DETECTED|NO CONTENT DIFFERENCES DETECTED|PROCESSING ERROR)$/,
        })
        .waitFor({ timeout: 1200000 });
    } finally {
      clearInterval(timer);
      sampling = false;
      await sampler;
    }
    await configure(page, async () => {
      await page.getByLabel("Report format").selectOption("json");
    });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export report", exact: true }).click(),
    ]);
    await download.saveAs(`${dir}/${name}.json`);
    const r = JSON.parse(await readFile(`${dir}/${name}.json`, "utf8"));
    if (r.error) throw new Error(r.error);
    const privacy = {
      external: network.filter((x) => x.origin !== origin).length,
      writes: network.filter((x) => !["GET", "HEAD"].includes(x.method)).length,
    };
    if (r.binary.equal) {
      if (r.original || r.logical)
        throw new Error("Binary short-circuit regressed");
      const s = {
        name,
        browser: browser.version(),
        status: r.status,
        durationMs: r.durationMs,
        hash: r.binary.original.hash,
        privacy,
        errors,
      };
      summaries.push(s);
      console.log(JSON.stringify(s));
      await context.close();
      continue;
    }
    const ops = r.logical.alignments.flatMap((e) => e.operations ?? []),
      changed = ops.filter((o) => o.type !== "EQUAL");
    const allPages = [...r.original.pages, ...r.revised.pages],
      regions = allPages.flatMap((p) => p.layout?.regions ?? []);
    const pageSummary = (doc) => ({
      pages: doc.pages.length,
      native: doc.pages.filter((p) => p.textSource === "native").length,
      ocr: doc.pages.filter((p) => p.ocr).length,
      unreliableNative: doc.pages.filter(
        (p) => p.textReliability && !p.textReliability.usable,
      ).length,
      annotations: doc.pages.reduce((s, p) => s + p.annotations, 0),
      skipOCR: doc.pages.filter((p) => p.layout.skipOCR).length,
      layoutReviewPages: doc.pages.filter((p) => p.layout.needsReview).length,
      regions: countBy(
        doc.pages.flatMap((p) => p.layout.regions),
        "kind",
      ),
      rechecks: doc.pages.reduce((s, p) => s + (p.ocrRechecks?.length ?? 0), 0),
      cacheHits: doc.pages.filter((p) => p.ocr?.cache?.hit).length,
    });
    const outside = [];
    for (const [side, doc] of [
      ["original", r.original],
      ["revised", r.revised],
    ])
      for (const p of doc.pages)
        for (const box of p.boxes) {
          if (box.source !== "ocr") continue;
          const x = box.x + box.width / 2,
            y = box.y + box.height / 2;
          if (
            p.layout.regions.some(
              (q) =>
                !q.included &&
                x >= q.box.x &&
                x <= q.box.x + q.box.width &&
                y >= q.box.y &&
                y <= q.box.y + q.box.height,
            )
          )
            outside.push({ side, page: p.page, boxId: box.id });
        }
    const summary = {
      name,
      timestamp: new Date().toISOString(),
      browser: browser.version(),
      appVersion: r.appVersion,
      schema: r.schemaVersion,
      textPolicy: r.logical.textPolicy,
      sentenceGroups: r.logical.alignments.reduce(
        (n, e) => n + (e.sentences?.length ?? 0),
        0,
      ),
      status: r.status,
      durationMs: r.durationMs,
      logicalDurationMs: r.logical.durationMs,
      original: pageSummary(r.original),
      revised: pageSummary(r.revised),
      logical: r.logical.summary,
      paired: r.logical.alignments.filter(
        (e) => e.originalIds.length && e.revisedIds.length,
      ).length,
      crossPage: r.logical.alignments.filter(
        (e) =>
          e.originalIds.length &&
          e.revisedIds.length &&
          JSON.stringify(e.originalPages) !== JSON.stringify(e.revisedPages),
      ).length,
      operations: countBy(changed, "type"),
      localization: countBy(changed, "localizationQuality"),
      review: countBy(changed, "reviewStatus"),
      equalWithRegions: ops.filter(
        (o) =>
          o.type === "EQUAL" &&
          (o.originalRegions.length || o.revisedRegions.length),
      ).length,
      excludedRegions: regions.filter((q) => !q.included).length,
      layoutAnalysisMs: allPages.reduce((s, p) => s + p.layout.analysisMs, 0),
      ocrLineCentersInsideIgnoredRegions: outside,
      changedRasterPages: r.matches
        .filter((m) => m.visual?.exactPixels > 0)
        .map((m) => ({
          original: m.original,
          revised: m.revised,
          pixels: m.visual.exactPixels,
        })),
      annotationChanged: r.visual.annotationChanged,
      privacy,
      errors,
      verifiedGroundTruth: false,
      CER: null,
      WER: null,
      localizationAccuracy: null,
      peakMemoryBytes: peak || null,
      memorySamples: samples,
      memoryMeasurement:
        "Sampled aggregate working sets for this browser's CDP-reported process IDs at approximately 0.5-1 second intervals, from compare start through completion. Includes PDF/worker/WASM/browser overhead, may double-count shared pages or miss short peaks; excludes JSON export and external Node process. Not exact instantaneous inference allocations.",
    };
    if (
      summary.equalWithRegions ||
      privacy.external ||
      privacy.writes ||
      errors.length
    )
      throw new Error("Highlight/privacy/browser invariant failed");
    if (
      name === "body-master-release" &&
      (summary.original.pages !== 36 ||
        summary.original.native !== 36 ||
        summary.revised.pages !== 31 ||
        summary.revised.ocr !== 31)
    )
      throw new Error("Master/release native/OCR coverage regression");
    if (
      name === "sentence-master-checked" &&
      (summary.original.pages !== 36 ||
        summary.original.native !== 36 ||
        summary.revised.pages !== 31 ||
        summary.revised.ocr !== 31 ||
        summary.revised.unreliableNative !== 31 ||
        summary.revised.annotations !== 98 ||
        !summary.sentenceGroups ||
        summary.textPolicy !== "sentence-first-thai-spacing-v1")
    )
      throw new Error("Sentence pipeline / checked corpus regression");
    if (
      name === "body-release-checked" &&
      (summary.original.pages !== 31 ||
        summary.revised.pages !== 31 ||
        summary.revised.unreliableNative !== 31 ||
        summary.revised.annotations !== 98 ||
        summary.revised.cacheHits !== 30 ||
        summary.changedRasterPages.length !== 1 ||
        summary.changedRasterPages[0].original !== 28 ||
        summary.changedRasterPages[0].revised !== 28)
    )
      throw new Error(
        "Checked text reliability / annotation / same-image cache regression",
      );
    await page
      .getByRole("button", { name: "Document viewer", exact: true })
      .click();
    const chosen =
      changed.find(
        (o) =>
          o.originalRegions.length &&
          o.revisedRegions.length &&
          JSON.stringify(o.originalPages) !== JSON.stringify(o.revisedPages),
      ) ??
      changed.find(
        (o) => o.originalRegions.length && o.revisedRegions.length,
      ) ??
      changed[0];
    if (chosen)
      await configure(page, async () => {
        await page.getByLabel("Selected difference").selectOption(chosen.id);
      });
    await page
      .locator(".content-source canvas")
      .first()
      .waitFor({ timeout: 30000 });
    await page.screenshot({
      path: `${dir}/${name}-viewer.png`,
      fullPage: true,
    });
    await writeFile(
      `${dir}/${name}-summary.json`,
      JSON.stringify(summary, null, 2),
    );
    await page
      .locator(".content-columns:has(.content-source)")
      .screenshot({ path: `${dir}/${name}-sources.png` });
    await page.getByLabel("Baseline source page").selectOption("1");
    await page.getByLabel("Revised source page").selectOption("1");
    await configure(page, async () => {
      await page
        .getByRole("checkbox", { name: "Show ignored regions", exact: true })
        .check();
    });
    await page.locator(".content-source canvas").nth(1).waitFor();
    await page
      .locator(".content-columns:has(.content-source)")
      .screenshot({ path: `${dir}/${name}-layout-page-1.png` });
    summary.inspectedDifferenceId = chosen?.id;
    if (name === "sentence-master-checked") {
      await page
        .getByText("Read reconstructed document text", { exact: true })
        .click();
      const buttons = page.getByRole("button", {
        name: "Download reconstructed text",
        exact: true,
      });
      summary.reconstructedTextFiles = [];
      for (const [index, side] of ["baseline", "revised"].entries()) {
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          buttons.nth(index).click(),
        ]);
        const output = `${dir}/${name}-${side}.txt`;
        await download.saveAs(output);
        summary.reconstructedTextFiles.push(output);
      }
      await page.screenshot({
        path: `${dir}/${name}-reconstructed-text.png`,
        fullPage: true,
      });
    }
    await writeFile(
      `${dir}/${name}-summary.json`,
      JSON.stringify(summary, null, 2),
    );
    summaries.push(summary);
    console.log(JSON.stringify(summary, null, 2));
    await context.close();
  }
  await writeFile(
    `${dir}/body-validation-summary.json`,
    JSON.stringify(summaries, null, 2),
  );
} finally {
  await browser.close();
}
