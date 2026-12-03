// Real documents enter exclusively through local browser file pickers.
import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { configure } from "./browser-controls.mjs";
const origin = "http://127.0.0.1:5173",
  dir = "benchmarks/results/private",
  corpus = JSON.parse(
    (await readFile("benchmarks/private/corpus.json", "utf8")).replace(
      /^\uFEFF/,
      "",
    ),
  ),
  file = (key) => path.resolve("benchmarks/private/documents", corpus[key]),
  browser = await chromium.launch(),
  context = await browser.newContext({
    viewport: { width: 1600, height: 1100 },
  }),
  page = await context.newPage(),
  requests = [],
  errors = [];
await context.route("**/*", (route) => {
  const req = route.request(),
    url = new URL(req.url());
  requests.push({ url: req.url(), method: req.method() });
  return url.origin === origin && ["GET", "HEAD"].includes(req.method())
    ? route.continue()
    : route.abort();
});
page.on("pageerror", (e) => errors.push(String(e)));
try {
  await page.goto(origin);
  await page
    .getByLabel("เอกสารต้นฉบับ", { exact: true })
    .setInputFiles(file("civilBaseline"));
  await page
    .getByLabel("เอกสารฉบับใหม่", { exact: true })
    .setInputFiles(file("civilRevised"));
  await page.getByTestId("compare-documents").click();
  await page.getByTestId("comparison-status").waitFor();
  if (
    (await page
      .getByTestId("comparison-status")
      .getAttribute("data-status")) !== "BINARY_IDENTICAL"
  )
    throw new Error("Civil identity regression");
  const unexpected = requests.filter((r) =>
    /pdf.worker|ocr.worker|\.onnx|traineddata/.test(r.url),
  );
  if (unexpected.length)
    throw new Error("Civil loaded PDF/OCR despite byte equality");
  await page.screenshot({
    path: `${dir}/simple-civil-identical.png`,
    fullPage: true,
  });
  await configure(page, async () => {
    await page.getByLabel("Report format").selectOption("json");
  });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "ดาวน์โหลดรายงาน", exact: true }).click(),
  ]);
  await download.saveAs(`${dir}/simple-civil-identical.json`);
  const civil = JSON.parse(
    await readFile(`${dir}/simple-civil-identical.json`, "utf8"),
  );
  if (
    civil.original ||
    civil.logical ||
    civil.binary.original.hash !==
      "597c450e7b7e9996f7d9423267fedef2b809e1efe41676a0c5d43a8856fec8da"
  )
    throw new Error("Civil binary proof failed");
  // Restore the freshly measured result and its PDFs to an isolated local QA
  // history. This exercises the actual reader/viewer without rerunning OCR.
  await configure(page, async () => {
    await page
      .getByRole("checkbox", {
        name: "แสดงข้อมูลทางเทคนิคสำหรับผู้ตรวจขั้นสูง",
      })
      .check();
  });
  await page
    .getByRole("button", { name: "OCR validation lab", exact: true })
    .click();
  const handles = [];
  for (const fixture of [
    path.resolve(`${dir}/sentence-master-checked.json`),
    file("master"),
    file("checked"),
  ]) {
    await page.locator("#benchmark-files").setInputFiles(fixture);
    handles.push(
      await page
        .locator("#benchmark-files")
        .evaluateHandle((input) => input.files[0]),
    );
  }
  const restored = await page.evaluate(async (files) => {
    const { parseResults, saveHistory } =
        await import("/src/storage/history.ts"),
      r = parseResults(await files[0].text())[0];
    if (r.appVersion !== "0.3.2")
      throw new Error("A fresh v0.3.2 report is required");
    await saveHistory(
      { ...r, settings: { ...r.settings, retainDocuments: true } },
      [files[1], files[2]],
    );
    const pressure = r.logical.alignments.find(
      (e) =>
        e.originalPages.includes(15) &&
        e.revisedPages.includes(14) &&
        e.sourceText.original.includes("60 MPa") &&
        e.sourceText.revised.includes("6 MPa"),
    );
    localStorage.setItem(
      "docinspect-interface",
      JSON.stringify({ technical: false }),
    );
    return {
      id: r.id,
      alignment: pressure?.id,
      operations: r.logical.alignments
        .flatMap((e) => e.operations ?? [])
        .filter((o) => o.type !== "EQUAL").length,
    };
  }, handles);
  for (const handle of handles) await handle.dispose();
  await page.reload();
  await page.getByRole("button", { name: "ประวัติ", exact: true }).click();
  await page.locator(".history-row>button").first().click();
  await page.getByTestId("comparison-status").waitFor();
  await page.screenshot({
    path: `${dir}/simple-rmutl-results.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "ดูจุดที่ต่าง", exact: true }).click();
  if (!restored.alignment)
    throw new Error("Annotated pressure case was not aligned");
  await configure(page, async () => {
    await page
      .locator("summary")
      .filter({ hasText: "เลือกข้อและข้อมูลการจับคู่" })
      .click();
    await page
      .getByLabel("Logical alignment", { exact: true })
      .selectOption(restored.alignment);
  });
  await page.locator(".content-source canvas").nth(1).waitFor();
  await page.screenshot({
    path: `${dir}/simple-rmutl-pressure.png`,
    fullPage: true,
  });
  await configure(page, async () => {
    await page
      .locator("summary")
      .filter({ hasText: "การแสดงผลเอกสาร" })
      .click();
    await page
      .getByRole("checkbox", { name: "Show original annotations", exact: true })
      .check();
  });
  await page
    .getByLabel("ฉบับเดิม source page", { exact: true })
    .selectOption("29");
  await page
    .getByLabel("ฉบับใหม่ source page", { exact: true })
    .selectOption("28");
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll(".content-source canvas")).length ===
      2,
  );
  // Wait for the displayed page captions and the new canvases, not a fixed delay.
  await page
    .locator(".source-page>p")
    .filter({ hasText: /^หน้า 28$/ })
    .waitFor();
  await page.screenshot({
    path: `${dir}/simple-rmutl-annotated-page-28.png`,
    fullPage: true,
  });
  const summary = {
    timestamp: new Date().toISOString(),
    browser: browser.version(),
    civil: {
      status: civil.status,
      hash: civil.binary.original.hash,
      durationMs: civil.durationMs,
      pdfOrOCRRequests: unexpected.length,
    },
    restored,
    externalRequests: requests.filter((r) => new URL(r.url).origin !== origin)
      .length,
    writeRequests: requests.filter((r) => !["GET", "HEAD"].includes(r.method))
      .length,
    errors,
  };
  await writeFile(
    `${dir}/simple-private-validation.json`,
    JSON.stringify(summary, null, 2),
  );
  if (summary.externalRequests || summary.writeRequests || errors.length)
    throw new Error("Privacy/browser invariant failed");
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await browser.close();
}
