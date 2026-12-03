import { enableTechnical } from "./browser-controls.mjs";
import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
const corpus = JSON.parse(
  (await readFile("benchmarks/private/corpus.json", "utf8")).replace(
    /^\ufeff/,
    "",
  ),
);
const browser = await chromium.launch({ headless: true }),
  page = await browser.newPage();
await enableTechnical(page.context());
await page.goto("http://127.0.0.1:5173/");
await page
  .getByRole("button", { name: "OCR validation lab", exact: true })
  .click();
await page.locator("#benchmark-files").waitFor();
await mkdir("benchmarks/private/investigation", { recursive: true });
try {
  for (const key of ["release", "checked"]) {
    await page
      .locator("#benchmark-files")
      .setInputFiles(path.resolve("benchmarks/private/documents", corpus[key]));
    const data = await page.evaluate(async () => {
      const b = await import("/src/benchmarks/browser.ts");
      return {
        png: await b.sourcePNG(28, 1),
        annotations: await b.annotationRenders(28),
      };
    });
    await writeFile(
      `benchmarks/private/investigation/${key}-28.png`,
      Buffer.from(data.png.split(",")[1], "base64"),
    );
    await writeFile(
      `benchmarks/private/investigation/${key}-28-annotations.json`,
      JSON.stringify(data.annotations, null, 2),
    );
    console.log(key, data.annotations);
  }
} finally {
  await browser.close();
}
