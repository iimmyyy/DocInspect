import { enableTechnical } from "./browser-controls.mjs";
// Isolate sentence reconstruction changes using identical, locally saved OCR/source evidence.
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import path from "node:path";
const browser = await chromium.launch(),
  origin = "http://127.0.0.1:5173",
  dir = "benchmarks/results/private";
try {
  for (const name of process.argv.length > 2
    ? process.argv.slice(2)
    : ["body-master-release", "body-release-checked"]) {
    const context = await browser.newContext(),
      page = await context.newPage(),
      requests = [];
    await context.route("**/*", (route) => {
      const r = route.request(),
        u = new URL(r.url());
      requests.push({ origin: u.origin, method: r.method() });
      return u.origin === origin && ["GET", "HEAD"].includes(r.method())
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
      const file = document.querySelector("#benchmark-files").files[0],
        { parseResults } = await import("/src/storage/history.ts"),
        r = parseResults(await file.text())[0],
        { EngineWorker } = await import("/src/workers/client.ts"),
        { APP_VERSION } = await import("/src/types/index.ts");
      const worker = new EngineWorker(),
        started = performance.now();
      try {
        const next = await worker.run({
          kind: "logical",
          original: r.original.pages,
          revised: r.revised.pages,
          minimumConfidence: r.settings.ocrMinConfidence,
        });
        const before = r.logical.alignments
            .flatMap((e) => e.operations ?? [])
            .filter((o) => o.type !== "EQUAL"),
          after = next.alignments
            .flatMap((e) => e.operations ?? [])
            .filter((o) => o.type !== "EQUAL");
        const equalWithRegions = next.alignments
          .flatMap((e) => e.operations ?? [])
          .filter(
            (o) =>
              o.type === "EQUAL" &&
              (o.originalRegions.length || o.revisedRegions.length),
          ).length;
        const emptyChangedSentenceGroups = next.alignments.flatMap((e) =>
          (e.sentences ?? []).filter(
            (s) =>
              s.type !== "EQUAL" &&
              !s.operationIds.some((id) =>
                e.operations?.some((o) => o.id === id && o.type !== "EQUAL"),
              ),
          ),
        ).length;
        if (
          equalWithRegions ||
          next.original.coverage.totalPages !== r.original.pages.length ||
          next.revised.coverage.totalPages !== r.revised.pages.length
        )
          throw new Error("Sentence replay coverage/geometry invariant failed");
        return {
          appVersion: APP_VERSION,
          textPolicy: next.textPolicy,
          timestamp: new Date().toISOString(),
          sourceReport: file.name,
          sourcePages: [r.original.pages.length, r.revised.pages.length],
          annotationCounts: [
            r.original.pages.reduce((n, p) => n + p.annotations, 0),
            r.revised.pages.reduce((n, p) => n + p.annotations, 0),
          ],
          before: {
            appVersion: r.appVersion,
            operations: before.length,
            summary: r.logical.summary,
          },
          after: {
            operations: after.length,
            summary: next.summary,
            sentenceGroups: next.alignments.reduce(
              (n, e) => n + (e.sentences?.length ?? 0),
              0,
            ),
            equalWithRegions,
            emptyChangedSentenceGroups,
            localization: Object.fromEntries(
              ["exact", "aligned", "unavailable"].map((k) => [
                k,
                after.filter((o) => o.localizationQuality === k).length,
              ]),
            ),
          },
          durationMs: performance.now() - started,
          freshOCR: false,
          verifiedGroundTruth: false,
          accuracy: null,
          scope:
            "Reconstruction, sentence matching and localized diff replay on the same saved page/OCR/glyph evidence. Not a new OCR, end-to-end timing or accuracy measurement.",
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
      throw new Error("Privacy invariant failed");
    await writeFile(
      `${dir}/${name}-sentence-replay.json`,
      JSON.stringify(summary, null, 2),
    );
    console.log(JSON.stringify(summary, null, 2));
    await context.close();
  }
} finally {
  await browser.close();
}
