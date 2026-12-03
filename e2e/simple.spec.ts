import { test, expect } from "@playwright/test";
import path from "node:path";
test("default screen has two PDF inputs and no customization controls", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "เลือกเอกสาร 2 ฉบับ" }),
  ).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveCount(2);
  await expect(
    page.locator(
      'main select,main input[type="checkbox"],main input[type="number"]',
    ),
  ).toHaveCount(0);
  await expect(page.getByTestId("compare-documents")).toBeDisabled();
  await page.getByRole("button", { name: "ตั้งค่า", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "ปิดการตั้งค่า" }),
  ).toBeFocused();
  await page
    .getByText("วิธีเปรียบเทียบและการอ่านเอกสาร", { exact: true })
    .first()
    .click();
  await expect(page.getByLabel("Comparison OCR engine")).toHaveValue(
    "openthai",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "ตั้งค่า", exact: true }),
  ).toBeFocused();
  await page.screenshot({
    path: "benchmarks/results/simple-home.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("aside.sidebar")).not.toBeVisible();
  await page
    .getByRole("button", { name: "Toggle navigation", exact: true })
    .click();
  await expect(page.locator("aside.sidebar")).toBeVisible();
  await page
    .locator("aside")
    .getByRole("button", { name: /เริ่มเปรียบเทียบ/ })
    .click();
  await expect(page.locator("aside.sidebar")).not.toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "benchmarks/results/simple-mobile.png",
    animations: "disabled",
    fullPage: true,
  });
});
test("simple numeric result shows sentence context and only the changed numbers", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByLabel("เอกสารต้นฉบับ", { exact: true })
    .setInputFiles(path.resolve("fixtures/generated/word-numeric-base.pdf"));
  await page
    .getByLabel("เอกสารฉบับใหม่", { exact: true })
    .setInputFiles(path.resolve("fixtures/generated/word-numeric-revised.pdf"));
  await page.getByTestId("compare-documents").click();
  await expect(page.getByTestId("comparison-status")).toBeVisible();
  await expect(
    page.locator(".simple-change-list .sentence-text mark"),
  ).toHaveText(["16", "32", "."]);
  await expect(
    page.locator("main select,main input[type=checkbox]"),
  ).toHaveCount(0);
  await page.screenshot({
    path: "benchmarks/results/simple-numeric-result.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "เปิดดูในเอกสาร", exact: true })
    .first()
    .click();
  await expect(page.locator(".content-source canvas")).toHaveCount(2);
  await expect(page.locator(".matched-fragment-box")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "ข้อถัดไป" })).toBeVisible();
  await page.screenshot({
    path: "benchmarks/results/simple-numeric-viewer.png",
    fullPage: true,
  });
});
test("identical files end with a clear Thai result without PDF or OCR loading", async ({
  page,
  context,
}) => {
  const inference: string[] = [];
  context.on("request", (r) => {
    if (/pdf.worker|ocr.worker|\.onnx|traineddata/.test(r.url()))
      inference.push(r.url());
  });
  await page.goto("/");
  await page
    .getByLabel("เอกสารต้นฉบับ", { exact: true })
    .setInputFiles(path.resolve("fixtures/generated/baseline.pdf"));
  await page
    .getByLabel("เอกสารฉบับใหม่", { exact: true })
    .setInputFiles(path.resolve("fixtures/generated/renamed-identical.pdf"));
  await page.getByTestId("compare-documents").click();
  await expect(page.getByTestId("comparison-status")).toHaveAttribute(
    "data-status",
    "BINARY_IDENTICAL",
  );
  await expect(
    page.getByRole("heading", { name: "ไม่พบความต่าง", exact: true }),
  ).toBeVisible();
  expect(inference).toEqual([]);
});
