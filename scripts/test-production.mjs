import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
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
  if (
    errors.length ||
    report.externalRequests.length ||
    report.writeRequests.length
  )
    throw new Error(
      "Production runtime/network errors; inspect production.json",
    );
  console.log(
    "Production CSP, OpenThai WASM, same-origin assets, and download passed.",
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
