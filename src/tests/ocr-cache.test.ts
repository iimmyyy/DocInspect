import { it, expect, vi } from "vitest";
import { OCRClient } from "../engine/ocr/client";
import type { OCRInput, OCRResult } from "../engine/ocr/types";
const result: OCRResult = {
  text: "4.1 CPU 12 cores",
  lines: [],
  dropped: [],
  confidence: 0.9,
  page: 1,
  durationMs: 75,
  engine: "tesseract",
  modelVersion: "test",
  runtime: "wasm",
  executionProvider: "wasm",
  rotation: 0,
  textAngle: 0,
  warnings: [],
  experimental: false,
  peakMemoryBytes: null,
  memoryMeasurement: "unavailable",
};
it("OCR cache verifies actual pixels, dimensions, engine, fallback, resolution and preprocessing; page numbers are rebound", async () => {
  const client = new OCRClient(),
    execute = vi
      .spyOn(
        client as unknown as {
          execute: (i: OCRInput, e: string) => Promise<OCRResult>;
        },
        "execute",
      )
      .mockImplementation(async (i, e) => ({
        ...structuredClone(result),
        page: i.page,
        engine: e as OCRResult["engine"],
      }));
  const input: OCRInput = {
    rgba: new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]),
    width: 2,
    height: 1,
    page: 1,
  };
  const a = await client.recognize(
    input,
    "tesseract",
    false,
    undefined,
    "scale=2;none",
  );
  const b = await client.recognize(
    { ...input, page: 17 },
    "tesseract",
    false,
    undefined,
    "scale=2;none",
  );
  expect(execute).toHaveBeenCalledTimes(1);
  expect(b.page).toBe(17);
  expect(a.page).toBe(1);
  expect(b.cache?.hit).toBe(true);
  expect(b.durationMs).toBe(0);
  expect(b.cache?.inferenceDurationMs).toBe(75);
  b.text = "local mutation";
  expect(
    (
      await client.recognize(
        input,
        "tesseract",
        false,
        undefined,
        "scale=2;none",
      )
    ).text,
  ).toBe(result.text);
  await client.recognize(
    { ...input, rgba: new Uint8ClampedArray(8) },
    "tesseract",
    false,
    undefined,
    "scale=2;none",
  );
  await client.recognize(
    { ...input, width: 1, height: 2 },
    "tesseract",
    false,
    undefined,
    "scale=2;none",
  );
  await client.recognize(input, "openthai", false, undefined, "scale=2;none");
  await client.recognize(input, "tesseract", true, undefined, "scale=2;none");
  await client.recognize(input, "tesseract", false, undefined, "scale=3;none");
  await client.recognize(input, "tesseract", false, undefined, "scale=2;gray");
  expect(execute).toHaveBeenCalledTimes(7);
  client.dispose();
});
