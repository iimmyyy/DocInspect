import { configure, openSettings, closeSettings } from "./fixtures";
import { test, expect, type Page } from "./fixtures";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ComparisonResult } from "../src/types";
import { PDFDocument, StandardFonts } from "pdf-lib";
const fixture = (name: string) =>
  path.resolve(`fixtures/generated/${name}.pdf`);
async function attach(page: Page, a: string, b: string) {
  await page.goto("/");
  await page
    .getByLabel("Baseline document", { exact: true })
    .setInputFiles(fixture(a));
  await page
    .getByLabel("Revised document", { exact: true })
    .setInputFiles(fixture(b));
}
async function run(page: Page) {
  await closeSettings(page);
  await page
    .getByRole("button", { name: "Compare documents", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: /^(CONTENT DIFFERENCES DETECTED|NO CONTENT DIFFERENCES DETECTED|INCONCLUSIVE|PROCESSING ERROR)$/,
    }),
  ).toBeVisible({ timeout: 120000 });
  await configure(page, async () => {
    await page.getByLabel("Report format").selectOption("json");
  });
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report", exact: true }).click(),
  ]);
  const r: ComparisonResult = JSON.parse(
    await readFile((await d.path())!, "utf8"),
  );
  expect(r.error).toBeUndefined();
  return r;
}
test("numeric overlays paint only 16/32, preserve GB, and stay registered across zoom without changing PDF canvas pixels", async ({
  page,
}) => {
  await attach(page, "word-numeric-base", "word-numeric-revised");
  await configure(page, async () => {
    await expect(page.getByLabel("Comparison OCR engine")).toHaveValue(
      "openthai",
    );
  });
  const r = await run(page),
    ops = r.logical!.alignments.flatMap((e) => e.operations ?? []),
    op = ops.find((o) => o.originalText === "16" && o.revisedText === "32")!;
  expect(op).toBeTruthy();
  expect(op.localizationQuality).toBe("exact");
  expect(
    ops
      .filter((o) => o.type === "EQUAL")
      .every((o) => !o.originalRegions.length && !o.revisedRegions.length),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Document viewer", exact: true })
    .click();
  await configure(page, async () => {
    await page.getByLabel("Selected difference").selectOption(op.id);
  });
  await expect(page.locator(".content-source canvas")).toHaveCount(2);
  await configure(page, async () => {
    await expect(
      page.getByRole("checkbox", { name: "Show differences", exact: true }),
    ).toBeChecked();
  });
  await openSettings(page);
  for (const label of [
    "Show original annotations",
    "Show ignored regions",
    "Show OCR bounding boxes",
    "Show matched source fragments",
  ])
    await expect(
      page.getByRole("checkbox", { name: label, exact: true }),
    ).not.toBeChecked();
  await closeSettings(page);
  expect(
    await page
      .locator(".matched-fragment-box,.ocr-debug-box,.ignored-region")
      .count(),
  ).toBe(0);
  expect(
    await page.locator('.diff-highlight[data-operation="EQUAL"]').count(),
  ).toBe(0);
  const left = page.locator(
    `.diff-highlight.original[data-operation-id="${op.id}"]`,
  );
  await expect(left).toHaveCount(op.originalRegions.length);
  expect(await left.first().getAttribute("fill")).toBe(
    "rgba(239, 68, 68, 0.35)",
  );
  expect(
    await page
      .locator(`.diff-highlight.revised[data-operation-id="${op.id}"]`)
      .first()
      .getAttribute("fill"),
  ).toBe("rgba(250, 204, 21, 0.45)");
  const normalized = async () =>
    left.first().evaluate((el) => {
      const p = el.getBoundingClientRect(),
        c = el
          .closest(".source-page-inner")!
          .querySelector("canvas")!
          .getBoundingClientRect();
      return {
        x: (p.x - c.x) / c.width,
        y: (p.y - c.y) / c.height,
        width: p.width / c.width,
      };
    });
  const before = await normalized();
  await page.screenshot({
    path: "benchmarks/results/body-numeric-highlights.png",
    fullPage: true,
  });
  const pixelHash = () =>
    page
      .locator(".content-source canvas")
      .first()
      .evaluate(async (c) =>
        Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              (c as HTMLCanvasElement)
                .getContext("2d")!
                .getImageData(
                  0,
                  0,
                  (c as HTMLCanvasElement).width,
                  (c as HTMLCanvasElement).height,
                ).data,
            ),
          ),
          (b) => b.toString(16).padStart(2, "0"),
        ).join(""),
      );
  const originalHash = await pixelHash();
  await configure(page, async () => {
    await page
      .getByRole("checkbox", { name: "Show differences", exact: true })
      .uncheck();
  });
  expect(await pixelHash()).toBe(originalHash);
  await expect(page.locator(".diff-highlight")).toHaveCount(0);
  await configure(page, async () => {
    await page
      .getByRole("checkbox", { name: "Show differences", exact: true })
      .check();
  });
  await configure(page, async () => {
    await page.getByLabel("Viewer zoom").selectOption("1.5");
  });
  await expect(page.locator(".content-source canvas").first()).toHaveJSProperty(
    "width",
    Math.ceil(r.original!.pages[0].width * 2.25),
  );
  const after = await normalized();
  expect(after.x).toBeCloseTo(before.x, 2);
  expect(after.y).toBeCloseTo(before.y, 2);
  expect(after.width).toBeCloseTo(before.width, 2);
  await page.screenshot({
    path: "benchmarks/results/body-numeric-zoom.png",
    fullPage: true,
  });
});
test("native glyph localization follows nested PDF form transforms", async ({
  page,
}) => {
  await attach(page, "form-numeric-base", "form-numeric-revised");
  const r = await run(page),
    op = r
      .logical!.alignments.flatMap((e) => e.operations ?? [])
      .find((o) => o.originalText === "16" && o.revisedText === "32")!;
  expect(op.localizationQuality).toBe("exact");
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica);
  const expectedX = 85 + 0.7 * (50 + font.widthOfTextAtSize("4.1 RAM ", 14));
  expect(op.originalRegions[0].x).toBeCloseTo(expectedX, 1);
  expect(op.originalRegions[0].y).toBeGreaterThan(220);
  expect(r.original!.pages[0].ocr).toBeUndefined();
});
test("Thai edits use the removed word and inserted repeated occurrence, with no source-fragment boxes by default", async ({
  page,
}) => {
  await attach(page, "body-thai-base", "body-thai-revised");
  const r = await run(page),
    ops = r
      .logical!.alignments.flatMap((e) => e.operations ?? [])
      .filter((o) => o.type !== "EQUAL");
  expect(
    // This PDF font's ToUnicode mapping expands sara-am with an extra sara-aa.
    // Assert the whole extracted word is deleted, while retaining raw offsets.
    ops.some(
      (o) =>
        o.originalText.replace("ำา", "ำ") === "จำนวน" && o.type === "DELETE",
    ),
  ).toBe(true);
  const inserted = ops.find(
    (o) => o.type === "INSERT" && o.revisedText === "พิษณุโลก",
  )!;
  expect(inserted).toBeTruthy();
  const source = r.revised!.pages[0].boxes.find(
    (b) => b.id === inserted.revisedSources[0].boxId,
  )!;
  expect(inserted.revisedSources[0].start).toBeGreaterThanOrEqual(
    source.text.lastIndexOf("พิษณุโลก"),
  );
  await page
    .getByRole("button", { name: "Document viewer", exact: true })
    .click();
  await configure(page, async () => {
    await page.getByLabel("Selected difference").selectOption(inserted.id);
  });
  await expect(page.locator(".content-source canvas")).toHaveCount(2);
  await expect(page.locator(".matched-fragment-box")).toHaveCount(0);
  await page.screenshot({
    path: "benchmarks/results/body-thai-highlights.png",
    fullPage: true,
  });
});
test("native text inside an infographic is ignored while body text is retained", async ({
  page,
}) => {
  await attach(page, "baseline", "infographic-label");
  const r = await run(page),
    p = r.revised!.pages[0];
  expect(p.nativeText).toContain("SYNTHETIC INFOGRAPHIC LABEL");
  expect(p.text).not.toContain("SYNTHETIC INFOGRAPHIC LABEL");
  expect(p.text).toContain("CPU");
  expect(
    p.layout?.regions.some((r) => r.kind === "INFOGRAPHIC" && !r.included),
  ).toBe(true);
  expect(r.logical?.summary.status).toBe("UNCHANGED");
});
test("an unreliable native layer never masks scanned body pixels before OCR", async ({
  page,
}) => {
  await attach(page, "word-numeric-base", "corrupt-text-scan");
  const r = await run(page),
    p = r.revised!.pages[0];
  expect(p.textReliability?.usable).toBe(false);
  expect(p.nativeGlyphsReliable).toBe(false);
  expect(p.ocr?.engine).toBe("openthai");
  const configuration = JSON.parse(p.ocr!.cache!.configuration);
  expect(configuration.mandatoryExclusions).toEqual([]);
  expect(p.ocr!.lines.some((l) => /GB/.test(l.text))).toBe(true);
});
test("manual body rectangles bind to the file hash and alter actual native body extraction", async ({
  page,
}) => {
  await attach(page, "baseline", "changed-number");
  await openSettings(page);
  await page
    .getByRole("button", { name: "Review body regions", exact: true })
    .click();
  await expect(page.locator(".layout-paper canvas")).toHaveCount(1, {
    timeout: 30000,
  });
  await page.getByLabel("Draw layout region").selectOption("body");
  const svg = page.getByLabel("Editable body regions");
  await svg.evaluate((el) => el.scrollIntoView({ block: "start" }));
  const b = (await svg.boundingBox())!;
  await page.mouse.move(
    b.x + (b.width * 40) / 595,
    b.y + (b.height * 60) / 842,
  );
  await page.mouse.down();
  await page.mouse.move(
    b.x + (b.width * 470) / 595,
    b.y + (b.height * 98) / 842,
  );
  await page.mouse.up();
  await expect(page.locator(".layout-region-list")).toContainText(
    "Manually selected body region.",
  );
  const r = await run(page);
  expect(r.layoutOverrides?.[0].documentHash).toBe(r.binary?.original.hash);
  expect(r.original!.pages[0].layout?.bodyOverride).toBeTruthy();
  expect(r.original!.pages[0].text).toContain("CPU");
  expect(r.original!.pages[0].text).not.toContain("RAM");
});
test("illustration-only scans skip inference instead of OCRing artwork labels", async ({
  page,
  context,
}) => {
  const inference: string[] = [];
  context.on("request", (r) => {
    if (/\.onnx|traineddata|opencv/.test(r.url())) inference.push(r.url());
  });
  await attach(page, "baseline", "illustration-only");
  const r = await run(page);
  expect(r.revised!.pages[0].layout?.skipOCR).toBe(true);
  expect(r.revised!.pages[0].ocrAttempted).not.toBe(true);
  expect(inference).toEqual([]);
});
test("a scanned requirement table is retained and OpenThai supplies measured CTC alignment", async ({
  page,
}) => {
  await attach(page, "baseline", "scanned-table");
  const r = await run(page),
    p = r.revised!.pages[0];
  expect(p.layout?.regions.some((r) => r.kind === "TABLE" && r.included)).toBe(
    true,
  );
  expect(p.ocrAttempted).toBe(true);
  expect(p.ocr?.engine).toBe("openthai");
  expect(p.ocr?.regionTransforms?.length).toBeGreaterThan(0);
  expect(
    p.ocr?.lines.some((l) =>
      l.localization?.some(
        (g) => g.method === "ctc-viterbi" && g.quality === "aligned",
      ),
    ),
  ).toBe(true);
});
