import { readFile, writeFile } from "node:fs/promises";
import { accuracy } from "../src/benchmarks/metrics.ts";
const root = "benchmarks/private/ground-truth";
const truth = JSON.parse(await readFile(`${root}/approved.json`, "utf8"));
const results = [];
for (const engine of ["openthai", "tesseract"]) {
  const data = JSON.parse(
    await readFile(`benchmarks/results/private/real-${engine}.json`, "utf8"),
  );
  for (const row of data.results) {
    const ref = truth.pages.find((p) => p.page === row.page);
    if (!ref || !row.result) continue;
    if (ref.sourceImageSHA256 !== row.imageSHA256)
      throw new Error(
        `Ground truth source-image hash mismatch on page ${row.page}`,
      );
    results.push({
      page: row.page,
      engine,
      imageSHA256: row.imageSHA256,
      accuracy: accuracy(ref, row.result.text),
      reviewedAt: ref.reviewedAt ?? null,
    });
  }
}
await writeFile(`${root}/scores.json`, JSON.stringify({ results }, null, 2));
console.log(
  `Scored ${results.length} image/engine pairs; unverified transcripts retain null accuracy.`,
);
