import { readFile, writeFile } from "node:fs/promises";
const read = async (p) => JSON.parse(await readFile(p, "utf8"));
const real = {},
  synthetic = {};
for (const e of ["openthai", "tesseract"]) {
  real[e] = await read(`benchmarks/results/private/real-${e}.json`);
  synthetic[e] = await read(`benchmarks/results/synthetic-${e}.json`);
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length,
  median = (a) => {
    a = a.slice().sort((x, y) => x - y);
    return a[Math.floor(a.length / 2)];
  },
  percent = (n) => (n === null ? "N/A" : `${(100 * n).toFixed(2)}%`);
const stats = (data) => {
  const rows = data.results.filter((r) => r.result);
  return {
    completed: rows.length,
    failures: data.results.filter((r) => r.error).length,
    meanSeconds: mean(rows.map((r) => r.result.durationMs)) / 1000,
    medianSeconds: median(rows.map((r) => r.result.durationMs)) / 1000,
    minSeconds: Math.min(...rows.map((r) => r.result.durationMs)) / 1000,
    maxSeconds: Math.max(...rows.map((r) => r.result.durationMs)) / 1000,
    peakWorkingSetMiB:
      Math.max(
        ...rows.map((r) => r.memory?.observedPeakBrowserWorkingSetBytes ?? 0),
      ) / 1048576,
    network: data.network,
  };
};
let imageHashesMatch = true;
for (const a of real.openthai.results) {
  const b = real.tesseract.results.find((b) => b.page === a.page);
  if (!b || a.imageSHA256 !== b.imageSHA256) imageHashesMatch = false;
}
if (!imageHashesMatch)
  throw new Error(
    "Real benchmark source image hashes do not match across engines",
  );
const summary = {
  timestamp: new Date().toISOString(),
  browser: real.openthai.browser,
  real: {
    openthai: stats(real.openthai),
    tesseract: stats(real.tesseract),
    imageHashesMatch,
    groundTruthVerified: false,
  },
  synthetic: {
    openthai: stats(synthetic.openthai),
    tesseract: stats(synthetic.tesseract),
  },
};
await writeFile(
  "benchmarks/results/summary.json",
  JSON.stringify(summary, null, 2),
);
const a = summary.real.openthai,
  b = summary.real.tesseract;
const rows = synthetic.openthai.results
  .filter((r) => r.result)
  .map((x) => {
    const y = synthetic.tesseract.results.find((r) => r.name === x.name);
    return `| ${x.name} | ${percent(x.accuracy.cer)} / ${percent(y.accuracy.cer)} | ${percent(x.accuracy.wer)} / ${percent(y.accuracy.wer)} | ${percent(x.accuracy.numericAccuracy)} / ${percent(y.accuracy.numericAccuracy)} | ${percent(x.accuracy.unitAccuracy)} / ${percent(y.accuracy.unitAccuracy)} | ${percent(x.accuracy.clauseAccuracy)} / ${percent(y.accuracy.clauseAccuracy)} |`;
  });
const text = `# Actual OCR benchmark results

Run date: 2026-12-02 (Asia/Bangkok). Host: Windows, Node 24. Browser: **Chromium ${summary.browser}**, headless, WASM execution provider, one OCR worker per engine. Each engine ran in a separate browser session with reused inference sessions. Source render scale: 1.5 (108 DPI). This is an initial single-run benchmark, not a statistical performance study.

## Real scanned corpus: all 31 release pages

| Measurement | OpenThai 2.2.1 | Tesseract.js 6.0.1 tha+eng |
|---|---:|---:|
| Pages completed | ${a.completed}/31 | ${b.completed}/31 |
| Execution failures | ${a.failures} | ${b.failures} |
| Mean recognition time/page | ${a.meanSeconds.toFixed(3)} s | ${b.meanSeconds.toFixed(3)} s |
| Median recognition time/page | ${a.medianSeconds.toFixed(3)} s | ${b.medianSeconds.toFixed(3)} s |
| Range | ${a.minSeconds.toFixed(3)}–${a.maxSeconds.toFixed(3)} s | ${b.minSeconds.toFixed(3)}–${b.maxSeconds.toFixed(3)} s |
| Maximum observed aggregate browser working set | ${a.peakWorkingSetMiB.toFixed(1)} MiB | ${b.peakWorkingSetMiB.toFixed(1)} MiB |
| CER / WER | Not scored | Not scored |
| Numeric / unit / clause-ID accuracy | Not scored | Not scored |

All 31 source-pixel SHA-256 values matched across engines. Both received the same annotation-free source images. Recognition time excludes model initialization; cold wall time is recorded separately in the private JSON. The memory measure samples the sum of working sets for this browser's process tree using CDP process IDs and Windows Process APIs at approximately 0.5–1 second intervals. It includes rendering, browser/worker overhead, and WASM, may double-count shared pages, and can miss short peaks. It is not a precise instantaneous inference-only allocation peak. JavaScript heap size is also recorded separately and must not stand in for WASM/process memory.

Real accuracy is deliberately **unscored**: these are genuine revised documents, not a fully verified transcript dataset. The master, OCR outputs, and annotations are candidate evidence only. The private local review tool at benchmarks/private/ground-truth/review.html prepares pages 1, 28, and 31 for human correction/approval. Its initial flags are all false. After approval, scripts/score-ground-truth.mjs verifies source-image hashes before scoring. Unverified references still produce null metrics.

## Synthetic regression accuracy

Seven generated fixtures cover government-style prose, scanned TOR clauses, mixed Thai/English technical specifications, Thai/Arabic digits, decimals/units, hierarchical identifiers, and deliberately degraded scan noise. These are synthetic exact generator transcripts, not real-government-document accuracy. Each cell below is **OpenThai / Tesseract**. CER and WER are error rates (lower is better); token accuracies are higher-is-better. N/A means the reference contains no token in that category.

| Fixture | CER | WER | Numeric accuracy | Unit accuracy | Clause-ID accuracy |
|---|---:|---:|---:|---:|---:|
${rows.join("\n")}

CER uses NFC-normalized Unicode code points including whitespace. WER uses Thai Intl.Segmenter word-like tokens; punctuation-sensitive numeric checks are separate. Numeric/unit/clause accuracy is max(0, 1 − token edit distance / reference token count), with exact decimal punctuation, unit case, and Thai digits preserved. Insertion-heavy hallucinations can produce CER/WER above 100%; they are not clipped. The degraded synthetic Tesseract case exhibits this and is retained rather than hidden.

Synthetic mean recognition time: OpenThai ${summary.synthetic.openthai.meanSeconds.toFixed(3)} s, Tesseract ${summary.synthetic.tesseract.meanSeconds.toFixed(3)} s. These short fixtures and one noise construction cannot establish overall superiority. Both engines made meaningful numeric/unit/clause errors on at least one fixture.

## Asset size and compatibility

- Four OpenThai ONNX files total **8,255,621 bytes** (7.87 MiB), verified against official hashes. This excludes the 11,905,541-byte ONNX WASM runtime, MJS loader, OpenCV.js (~11.3 MB bundled with embedded WASM), dictionaries, and application code. Downloaded transfer bytes depend on HTTP compression/cache; file size is not a measured transfer total.
- Model/dictionary/config checksums and ONNX runtime hashes are pinned. Assets are same-origin and lazy-loaded. Model size is not an estimate of RAM use.
- Chromium WASM functional inference: passed on the corpus. Official Python output parity: **blocked/unverified**, because Windows application control denied the project-local Python interpreter (OS error 4551). No native benchmark was used as a browser-performance substitute.
- ONNX Runtime logged an “Unknown CPU vendor” warning on this host; inference still completed. Vite's OpenCV build emits dormant Node fs/path/crypto externalization notices. Production-CSP validation is recorded separately.
- WebGPU: disabled/unverified. Firefox, Safari, and mobile browsers: unverified. No compatibility result is inferred from Chromium alone.
- During both complete real runs: **zero external-origin requests, zero non-read requests, zero document paths in requests**. Only same-origin code/public assets were requested. This verifies the observed workflows, not arbitrary future changes.

## Independently verified private corpus properties

The two civil PDFs are equal by size, SHA-256, and direct byte comparison (25 pages each); the browser equality workflow skips PDF rendering/OCR. The master has 36 native-text pages. The release has 31 pages without native text. The checked document has 31 pages and a corrupted text layer; the final reliability rules flag all 31 for OCR. It has 98 annotations: 47 FreeText, 45 Highlight, 6 Square. Annotation-free release/checked rendering found 30/31 exact matches at scale 1; page 28 differs by 159,429 pixels under the initially tested PDF.js render. Page 28 also changes visibly when its 13 annotations are enabled. The similar-looking base pages remain an unresolved raster finding, not a confirmed wording change.

Private inspection JSON, OCR text/boxes, source-image hashes, images, and candidate transcripts are gitignored. Public records contain aggregate statistics and synthetic fixtures only.

## Release decision

**Keep Tesseract as the default/fallback and OpenThai as manually selectable experimental.** Browser execution works, but representative human-ground-truth accuracy, official Python parity, and wider browser/memory testing remain required before changing that default.
`;
await writeFile("docs/BENCHMARK_RESULTS.md", text);
console.log(JSON.stringify(summary, null, 2));
