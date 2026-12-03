import { enableTechnical } from "./browser-controls.mjs";
// Replays only diff/source mapping on real saved evidence; never reuses timings as fresh inference measurements.
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import path from "node:path";
const origin = "http://127.0.0.1:5173",
  dir = "benchmarks/results/private";
const browser = await chromium.launch();
try {
  for (const name of ["body-master-release", "body-release-checked"]) {
    const context = await browser.newContext(),
      page = await context.newPage(),
      requests = [];
    await context.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      requests.push({ origin: url.origin, method: request.method() });
      return url.origin === origin && ["GET", "HEAD"].includes(request.method())
        ? route.continue()
        : route.abort();
    });
    await enableTechnical(page.context());
    await page.goto(origin);
    await page
      .getByRole("button", { name: "OCR validation lab", exact: true })
      .click();
    await page
      .locator("#benchmark-files")
      .setInputFiles(path.resolve(`${dir}/${name}.json`));
    const summary = await page.evaluate(async () => {
      const input = document.querySelector("#benchmark-files").files[0],
        { parseResults } = await import("/src/storage/history.ts"),
        r = parseResults(await input.text())[0];
      const { TEXT_POLICY } = await import("/src/engine/logical/normalize.ts");
      if (r.logical.textPolicy !== TEXT_POLICY)
        throw new Error(
          "This review-only replay cannot reuse an older text policy. Run scripts/validate-sentence-replay.mjs to reconstruct saved evidence under the current policy.",
        );
      const { EngineWorker } = await import("/src/workers/client.ts"),
        worker = new EngineWorker();
      try {
        const started = performance.now(),
          updates = await worker.run({
            kind: "differences",
            logical: r.logical,
            original: r.original.pages,
            revised: r.revised.pages,
          });
        const old = new Map(
            r.logical.alignments
              .flatMap((e) => e.operations ?? [])
              .map((o) => [o.id, o]),
          ),
          ops = updates.flatMap((e) => e.operations),
          changed = ops.filter((o) => o.type !== "EQUAL");
        const geometryChanged = ops.filter((o) => {
          const prior = old.get(o.id);
          return (
            !prior ||
            JSON.stringify([prior.originalRegions, prior.revisedRegions]) !==
              JSON.stringify([o.originalRegions, o.revisedRegions])
          );
        }).length;
        const invalid = changed.filter(
          (o) =>
            (o.localizationQuality === "unavailable" &&
              o.reviewStatus !== "NEEDS_REVIEW") ||
            (o.ocrUncertainty.length && o.reviewStatus !== "NEEDS_REVIEW"),
        ).length;
        if (
          geometryChanged ||
          invalid ||
          ops.filter(
            (o) =>
              o.type === "EQUAL" &&
              (o.originalRegions.length || o.revisedRegions.length),
          ).length
        )
          throw new Error("Real localization/review replay invariant failed");
        const counts = (field) =>
          Object.fromEntries(
            [...new Set(changed.map((o) => o[field]))].map((k) => [
              k,
              changed.filter((o) => o[field] === k).length,
            ]),
          );
        return {
          timestamp: new Date().toISOString(),
          appVersion: r.appVersion,
          sourceReport: input.name,
          replayDurationMs: performance.now() - started,
          changedOperations: changed.length,
          geometryChanged,
          invalidReviewFlags: invalid,
          review: counts("reviewStatus"),
          localization: counts("localizationQuality"),
          reviewStatusChanges: changed.filter(
            (o) => old.get(o.id)?.reviewStatus !== o.reviewStatus,
          ).length,
          scope:
            "Final diff/source mapping and review classification only; original full-run timing/memory and OCR evidence remain unchanged. No new OCR or accuracy measurement.",
        };
      } finally {
        worker.terminate();
      }
    });
    summary.network = {
      external: requests.filter((r) => r.origin !== origin).length,
      writes: requests.filter((r) => !["GET", "HEAD"].includes(r.method))
        .length,
    };
    if (summary.network.external || summary.network.writes)
      throw new Error("Privacy replay failed");
    await writeFile(
      `${dir}/${name}-localization-reassessment.json`,
      JSON.stringify(summary, null, 2),
    );
    console.log(JSON.stringify(summary));
    await context.close();
  }
} finally {
  await browser.close();
}
