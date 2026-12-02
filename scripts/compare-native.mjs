import { readFile, writeFile } from "node:fs/promises";
const nativePath =
    process.argv[2] ?? "benchmarks/results/native-synthetic.json",
  browserPath = process.argv[3] ?? "benchmarks/results/synthetic-openthai.json",
  output = process.argv[4] ?? "benchmarks/results/native-parity.json";
const native = JSON.parse(await readFile(nativePath, "utf8")),
  browser = JSON.parse(await readFile(browserPath, "utf8")),
  rows = [];
for (const n of native) {
  const stem = n.image.replace(/\.png$/, ""),
    b = browser.results.find(
      (r) => r.name === stem || `release-page-${r.page}` === stem,
    );
  if (!b?.result) {
    rows.push({
      image: n.image,
      passed: false,
      reason: "No successful browser result",
    });
    continue;
  }
  let maxBoxError = 0,
    maxConfidenceError = 0;
  const lineCountMatches = n.result.lines.length === b.result.lines.length;
  for (
    let i = 0;
    i < Math.min(n.result.lines.length, b.result.lines.length);
    i++
  ) {
    const a = n.result.lines[i],
      c = b.result.lines[i];
    maxConfidenceError = Math.max(
      maxConfidenceError,
      Math.abs(a.confidence - c.confidence),
    );
    for (let j = 0; j < 4; j++)
      for (let k = 0; k < 2; k++)
        maxBoxError = Math.max(
          maxBoxError,
          Math.abs(a.box[j][k] - c.box[j][k]),
        );
  }
  const imageMatches = !b.imageSHA256 || b.imageSHA256 === n.imageSHA256,
    textMatches = n.result.text === b.result.text,
    droppedMatches =
      JSON.stringify(n.result.dropped.map((l) => [l.text, l.reason])) ===
      JSON.stringify(b.result.dropped.map((l) => [l.text, l.reason]));
  rows.push({
    image: n.image,
    passed:
      imageMatches &&
      textMatches &&
      lineCountMatches &&
      droppedMatches &&
      maxBoxError <= 1 &&
      maxConfidenceError <= 0.01,
    imageMatches,
    textMatches,
    lineCountMatches,
    droppedMatches,
    maxBoxError,
    maxConfidenceError,
  });
}
const report = {
  nativePath,
  browserPath,
  passed: rows.length > 0 && rows.every((r) => r.passed),
  tolerances: { boxPixels: 1, confidence: 0.01 },
  rows,
};
await writeFile(output, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (!report.passed) process.exitCode = 1;
