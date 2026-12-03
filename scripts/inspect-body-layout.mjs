import { enableTechnical } from "./browser-controls.mjs";
// Private local image diagnostics; no fixture bytes are served over HTTP or committed.
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import path from "node:path";
const browser = await chromium.launch(),
  page = await browser.newPage();
try {
  await enableTechnical(page.context());
  await page.goto("http://127.0.0.1:5173");
  await page
    .getByRole("button", { name: "OCR validation lab", exact: true })
    .click();
  await page
    .locator("#benchmark-files")
    .setInputFiles(
      path.resolve(
        process.argv[2] ?? "benchmarks/private/images/release-page-1.png",
      ),
    );
  const result = await page.evaluate(async () => {
    const file = document.querySelector("#benchmark-files").files[0],
      bitmap = await createImageBitmap(file),
      scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height)),
      canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const { EngineWorker } = await import("/src/workers/client.ts"),
      worker = new EngineWorker();
    try {
      const layout = await worker.run({
        kind: "layout",
        input: {
          rgba: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
          width: canvas.width,
          height: canvas.height,
          pdfWidth: bitmap.width / 1.5,
          pdfHeight: bitmap.height / 1.5,
          page: 1,
          nativeBoxes: [],
          nativeReliable: false,
          images: [
            {
              x: 0,
              y: 0,
              width: bitmap.width / 1.5,
              height: bitmap.height / 1.5,
            },
          ],
        },
      });
      for (const r of layout.regions) {
        ctx.strokeStyle = r.included ? "#10a040" : "#e02030";
        ctx.fillStyle = r.included ? "rgba(20,200,70,.12)" : "rgba(255,0,0,.2)";
        ctx.fillRect(
          r.box.x * 1.5 * scale,
          r.box.y * 1.5 * scale,
          r.box.width * 1.5 * scale,
          r.box.height * 1.5 * scale,
        );
        ctx.strokeRect(
          r.box.x * 1.5 * scale,
          r.box.y * 1.5 * scale,
          r.box.width * 1.5 * scale,
          r.box.height * 1.5 * scale,
        );
        ctx.fillStyle = "#111";
        ctx.font = "11px sans-serif";
        ctx.fillText(r.kind, r.box.x * 1.5 * scale, r.box.y * 1.5 * scale + 11);
      }
      return { layout, png: canvas.toDataURL("image/png") };
    } finally {
      worker.terminate();
      bitmap.close();
    }
  });
  await writeFile(
    "benchmarks/results/private/body-layout-page-1.json",
    JSON.stringify(result.layout, null, 2),
  );
  await writeFile(
    "benchmarks/results/private/body-layout-page-1.png",
    Buffer.from(result.png.split(",")[1], "base64"),
  );
  console.log(
    JSON.stringify(
      {
        ms: result.layout.analysisMs,
        skip: result.layout.skipOCR,
        regions: result.layout.regions.map((r) => ({
          kind: r.kind,
          included: r.included,
          box: r.box,
        })),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
