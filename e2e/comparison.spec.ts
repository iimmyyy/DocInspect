import { configure, openSettings } from "./fixtures";
import { test, expect, type Page } from "./fixtures";
import path from "node:path";
const fixture = (name: string) =>
  path.resolve(`fixtures/generated/${name}.pdf`);
async function upload(page: Page, a: string, b: string) {
  await page
    .getByLabel("Baseline document", { exact: true })
    .setInputFiles(fixture(a));
  await page
    .getByLabel("Revised document", { exact: true })
    .setInputFiles(fixture(b));
}
async function start(page: Page) {
  await page
    .getByRole("button", { name: "Compare documents", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: /BINARY IDENTICAL|VISUALLY IDENTICAL|NO CONTENT DIFFERENCES DETECTED|CONTENT DIFFERENCES DETECTED|PROCESSING ERROR|INCONCLUSIVE/,
    }),
  ).toBeVisible({ timeout: 120000 });
}
test.beforeEach(async ({ page }) => {
  await page.goto("/");
});
test("renamed identical PDFs stop before PDF rendering and OCR with no document transmission", async ({
  page,
  context,
}) => {
  const requests: string[] = [],
    writes: string[] = [];
  context.on("request", (req) => {
    requests.push(req.url());
    if (!["GET", "HEAD"].includes(req.method())) writes.push(req.url());
  });
  await upload(page, "baseline", "renamed-identical");
  await configure(page, async () => {
    await page.getByRole("button", { name: /Deep Analysis/ }).click();
  });
  await start(page);
  await expect(
    page.getByText(
      "100% file identity · 0 differing bytes · Further analysis required: No",
    ),
  ).toBeVisible();
  expect(
    requests.filter((u) =>
      /pdf.worker|ocr.worker|tesseract|opencv|openthai\/provider|\.onnx|traineddata/.test(
        u,
      ),
    ),
  ).toEqual([]);
  expect(
    requests.filter((u) => new URL(u).origin !== "http://127.0.0.1:5173"),
  ).toEqual([]);
  expect(writes).toEqual([]);
});
test("same-size actual byte modification remains inconclusive in Quick Verify", async ({
  page,
}) => {
  await upload(page, "baseline", "changed-number");
  await configure(page, async () => {
    await page.getByRole("button", { name: /Quick Verify/ }).click();
  });
  await start(page);
  await expect(
    page.getByRole("heading", { name: "INCONCLUSIVE", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Content equivalence was not evaluated in Quick Verify."),
  ).toBeVisible();
});
for (const name of ["metadata", "compression"])
  test(`${name} differences do not imply visible content changes`, async ({
    page,
  }) => {
    await upload(page, "baseline", name);
    await start(page);
    await expect(
      page.getByRole("heading", { name: "VISUALLY IDENTICAL", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("100% file identity", { exact: false }),
    ).toHaveCount(0);
  });
test("changed numeric requirements produce source evidence, review decisions, and accurate exports", async ({
  page,
}) => {
  await upload(page, "baseline", "changed-number");
  await configure(page, async () => {
    await page.getByRole("button", { name: /Deep Analysis/ }).click();
  });
  await start(page);
  await expect(
    page.getByRole("heading", { name: "CONTENT DIFFERENCES DETECTED" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Requirement changes/ }).click();
  await expect(
    page.getByText("CPU must have at least 12 cores", { exact: false }).first(),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Accept", exact: true })
    .first()
    .click();
  await configure(page, async () => {
    await page.getByLabel("Report format").selectOption("json");
  });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report", exact: true }).click(),
  ]);
  const downloadPath = await download.path();
  const { readFile } = await import("node:fs/promises");
  const result = JSON.parse(await readFile(downloadPath!, "utf8"));
  expect(
    result.findings.some(
      (f: { previousValue: string; revisedValue: string; review: string }) =>
        f.previousValue === "8 cores" &&
        f.revisedValue === "12 cores" &&
        f.review === "accepted",
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Document viewer", exact: true })
    .click();
  await expect(page.locator("canvas")).toHaveCount(2);
});
for (const name of ["inserted", "removed", "reordered"])
  test(`matches ${name} pages`, async ({ page }) => {
    await upload(page, "baseline", name);
    await start(page);
    await expect(
      page.getByRole("heading", {
        name:
          name === "reordered"
            ? "NO CONTENT DIFFERENCES DETECTED"
            : "CONTENT DIFFERENCES DETECTED",
        exact: true,
      }),
    ).toBeVisible();
    const wanted =
      name === "inserted" ? "added" : name === "removed" ? "removed" : "moved";
    await expect(page.locator(`.page-tile.${wanted}`)).toHaveCount(1);
  });
for (const name of ["protected", "corrupted"])
  test(`handles ${name} PDF as processing error`, async ({ page }) => {
    await upload(page, "baseline", name);
    await start(page);
    await expect(
      page.getByRole("heading", { name: "PROCESSING ERROR", exact: true }),
    ).toBeVisible();
  });
test("cancellation preserves incomplete state instead of equality", async ({
  page,
}) => {
  await upload(page, "baseline", "changed-number");
  await page
    .getByRole("button", { name: "Compare documents", exact: true })
    .click();
  const cancel = page.getByRole("button", {
    name: "Cancel comparison",
    exact: true,
  });
  await cancel.click();
  await expect(
    page.getByRole("heading", { name: "PROCESSING ERROR", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Comparison cancelled.", { exact: false }).first(),
  ).toBeVisible();
});
test("responsive upload screen does not overflow at mobile width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "benchmarks/results/app-mobile.png",
    fullPage: true,
  });
});
test("OpenThai initialization failure falls back locally and records the actual Tesseract engine", async ({
  page,
  context,
}) => {
  await context.route("**/models/openthai-v2.2.1/det.onnx", (route) =>
    route.fulfill({
      status: 503,
      body: "Model unavailable for regression test",
    }),
  );
  await upload(page, "baseline", "scanned");
  await configure(page, async () => {
    await page.getByRole("button", { name: /Deep Analysis/ }).click();
  });
  await configure(page, async () => {
    await page.getByLabel("Comparison OCR engine").selectOption("openthai");
  });
  await start(page);
  await configure(page, async () => {
    await page.getByLabel("Report format").selectOption("json");
  });
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report", exact: true }).click(),
  ]);
  const { readFile } = await import("node:fs/promises"),
    r = JSON.parse(await readFile((await d.path())!, "utf8"));
  expect(r.status).toBe("CONTENT_DIFFERENCES_DETECTED");
  expect(r.revised.pages[0].ocr.engine).toBe("tesseract");
  expect(r.revised.pages[0].ocr.fallbackReason).toContain(
    "OpenThai could not execute",
  );
});
test("Thai requirement PDF and Excel reports preserve source text", async ({
  page,
}) => {
  await upload(page, "baseline", "thai");
  await configure(page, async () => {
    await page.getByRole("button", { name: /Deep Analysis/ }).click();
  });
  await start(page);
  for (const format of ["pdf", "xlsx"]) {
    await configure(page, async () => {
      await page.getByLabel("Report format").selectOption(format);
    });
    const [d] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export report", exact: true }).click(),
    ]);
    const output = (await d.path())!;
    if (format === "pdf") {
      await d.saveAs("benchmarks/results/synthetic-thai-report.pdf");
      await page
        .getByRole("button", { name: "OCR validation lab", exact: true })
        .click();
      await page.locator("#benchmark-files").setInputFiles(output);
      const text = await page.evaluate(async () => {
        const { openPDF } = await import("/src/engine/pdf/document.ts"),
          doc = await openPDF(
            document.querySelector<HTMLInputElement>("#benchmark-files")!
              .files![0],
          );
        try {
          let text = "";
          for (let n = 1; n <= doc.document.numPages; n++) {
            const p = await doc.document.getPage(n),
              c = await p.getTextContent();
            text += c.items.map((i) => ("str" in i ? i.str : "")).join("");
          }
          return text;
        } finally {
          await doc.destroy();
        }
      });
      expect(text).toContain("หน่วยประมวลผล");
      await page.getByRole("button", { name: "Overview", exact: true }).click();
    } else {
      const { default: ExcelJS } = await import("exceljs"),
        book = new ExcelJS.Workbook();
      await book.xlsx.readFile(output);
      expect(
        JSON.stringify(book.getWorksheet("Requirements")!.getSheetValues()),
      ).toContain("หน่วยประมวลผล");
    }
  }
});
test("the evidence viewer exposes a real pixel mask and text differences", async ({
  page,
}) => {
  await upload(page, "baseline", "changed-number");
  await start(page);
  await page
    .getByRole("button", { name: "Document viewer", exact: true })
    .click();
  await configure(page, async () => {
    await page
      .getByRole("button", { name: "Original PDF views", exact: true })
      .click();
  });
  await expect(page.locator("canvas")).toHaveCount(2);
  await configure(page, async () => {
    await page
      .getByRole("checkbox", { name: "Pixel mask", exact: true })
      .check();
  });
  await expect(page.locator(".pixel-mask-layer canvas")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Page text evidence" }),
  ).toBeVisible();
  await expect(page.locator(".text-evidence .diff-add")).not.toHaveCount(0);
});
test("local history retains result records and keeps original PDFs absent by default", async ({
  page,
}) => {
  await openSettings(page);
  await configure(page, async () => {
    await page
      .getByRole("checkbox", { name: /Save comparison history/ })
      .check();
  });
  await page.getByRole("button", { name: /^New comparison/ }).click();
  await upload(page, "baseline", "renamed-identical");
  await start(page);
  await page
    .getByRole("button", { name: "Comparison history", exact: true })
    .click();
  await expect(page.locator(".history-row")).toHaveCount(1);
  const state = await page.evaluate(async () => {
    const db = await import("/src/storage/history.ts"),
      r = await db.listHistory();
    return {
      count: r.length,
      documents: !!(await db.getRetainedDocuments(r[0].id)),
    };
  });
  expect(state).toEqual({ count: 1, documents: false });
  await page
    .getByRole("button", { name: "Delete comparison", exact: true })
    .click();
  await expect(page.locator(".history-row")).toHaveCount(0);
});
