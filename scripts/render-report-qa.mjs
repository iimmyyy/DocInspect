import { enableTechnical } from "./browser-controls.mjs";
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import path from "node:path";
const browser = await chromium.launch(),
  page = await browser.newPage();
await enableTechnical(page.context());
await page.goto("http://127.0.0.1:5173/");
await page
  .getByRole("button", { name: "OCR validation lab", exact: true })
  .click();
await page
  .locator("#benchmark-files")
  .setInputFiles(path.resolve("benchmarks/results/synthetic-thai-report.pdf"));
try {
  const images = await page.evaluate(async () => {
    const b = await import("/src/benchmarks/browser.ts"),
      data = await b.inspectDocument(),
      pages = data.pages.filter((p) => /[ก-๙]/.test(p.text)).map((p) => p.page),
      out = [];
    for (const page of pages.slice(0, 2))
      out.push({ page, png: await b.sourcePNG(page, 1.3) });
    return out;
  });
  for (const image of images) {
    await writeFile(
      `benchmarks/results/report-page-${image.page}.png`,
      Buffer.from(image.png.split(",")[1], "base64"),
    );
    console.log(`Rendered report page ${image.page}`);
  }
} finally {
  await browser.close();
}
