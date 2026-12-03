import type {
  OCREngine,
  OCRInput,
  OCRResult,
  OCRWorkerMessage,
  OCRWorkerResponse,
} from "./types";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
import { OPENTHAI_REVISION } from "./openthai/manifest";
import { APP_VERSION } from "../../types";
export class OCRClient {
  private workers = new Map<OCREngine, Worker>();
  private sequence = 0;
  private pending = new Map<
    number,
    {
      resolve: (r: OCRResult) => void;
      reject: (e: Error) => void;
      progress?: (s: string) => void;
    }
  >();
  private cache = new Map<string, OCRResult>();
  private unavailableOpenThai: string | null = null;
  private worker(engine: OCREngine) {
    let worker = this.workers.get(engine);
    if (!worker) {
      worker = new Worker(
        new URL("../../workers/ocr.worker.ts", import.meta.url),
        { type: "module" },
      );
      worker.onmessage = (event: MessageEvent<OCRWorkerResponse>) => {
        const m = event.data,
          p = this.pending.get(m.id);
        if (!p) return;
        if (m.kind === "progress") p.progress?.(m.message);
        else {
          this.pending.delete(m.id);
          if (m.kind === "error") p.reject(new Error(m.error));
          else if (m.result) p.resolve(m.result);
          else
            p.reject(new Error("OCR worker returned no recognition result."));
        }
      };
      worker.onerror = (e) => {
        for (const p of this.pending.values())
          p.reject(new Error(e.message || `${engine} worker failed`));
        this.pending.clear();
      };
      this.workers.set(engine, worker);
    }
    return worker;
  }
  async recognize(
    input: OCRInput,
    engine: OCREngine,
    fallback: boolean,
    progress?: (s: string) => void,
    cacheKey?: string,
  ): Promise<OCRResult> {
    const pixelSha256 = bytesToHex(
      sha256(
        new Uint8Array(
          input.rgba.buffer,
          input.rgba.byteOffset,
          input.rgba.byteLength,
        ),
      ),
    );
    const configuration = JSON.stringify({
      implementation: APP_VERSION,
      engine,
      model:
        engine === "openthai"
          ? OPENTHAI_REVISION
          : "tesseract.js6.0.1-core6.0.0-tha+eng1.0.0",
      runtime: engine === "openthai" ? "ort1.23.2-wasm" : "wasm",
      width: input.width,
      height: input.height,
      regions: input.regions?.map((r) => r.box),
      exclusions: input.exclusions,
      includeMasks: input.includeMasks,
      mandatoryExclusions: input.mandatoryExclusions,
      renderScale: input.renderScale,
      settings: cacheKey ?? "RGBA-provider-defaults-v1",
      fallback,
    });
    const key = `${pixelSha256}:${configuration}`;
    const cached = this.cache.get(key);
    if (cached) {
      const copy = structuredClone(cached);
      copy.page = input.page;
      const ids = new Map<string, string>();
      for (const transform of copy.regionTransforms ?? []) {
        const region = input.regions?.find(
          (r) =>
            Math.floor(r.box.x) === transform.crop.x &&
            Math.floor(r.box.y) === transform.crop.y &&
            Math.min(input.width - transform.crop.x, Math.ceil(r.box.width)) ===
              transform.crop.width &&
            Math.min(
              input.height - transform.crop.y,
              Math.ceil(r.box.height),
            ) === transform.crop.height,
        );
        if (region) {
          ids.set(transform.regionId, region.id);
          transform.regionId = region.id;
        }
      }
      for (const line of [...copy.lines, ...copy.dropped]) {
        line.page = input.page;
        if (line.regionId)
          line.regionId = ids.get(line.regionId) ?? line.regionId;
      }
      copy.durationMs = 0;
      if (copy.cache) copy.cache.hit = true;
      return copy;
    }
    const remember = (result: OCRResult) => {
      result.cache = {
        key,
        pixelSha256,
        configuration,
        hit: false,
        inferenceDurationMs: result.durationMs,
      };
      this.cache.set(key, structuredClone(result));
      return result;
    };
    if (engine === "openthai" && fallback && this.unavailableOpenThai) {
      const result = await this.execute(input, "tesseract", progress);
      result.fallbackReason = this.unavailableOpenThai;
      result.warnings.push({
        kind: "runtime",
        line: null,
        text: "",
        reason: this.unavailableOpenThai,
      });
      return remember(result);
    }
    try {
      const result = await this.execute(input, engine, progress);
      if (
        engine === "openthai" &&
        fallback &&
        (!result.lines.length || result.confidence < 0.65)
      ) {
        const next = await this.execute(input, "tesseract", progress);
        next.fallbackReason = `OpenThai returned ${result.lines.length} lines at ${(result.confidence * 100).toFixed(1)}% average confidence.`;
        next.warnings.push({
          kind: "runtime",
          line: null,
          text: "",
          reason: next.fallbackReason,
        });
        return remember(next);
      }
      return remember(result);
    } catch (error) {
      if (
        engine !== "openthai" ||
        !fallback ||
        (error instanceof DOMException && error.name === "AbortError")
      )
        throw error;
      this.unavailableOpenThai = `OpenThai could not execute: ${error instanceof Error ? error.message : String(error)}. Tesseract is used for the remainder of this session.`;
      this.workers.get("openthai")?.terminate();
      this.workers.delete("openthai");
      const result = await this.execute(input, "tesseract", progress);
      result.fallbackReason = this.unavailableOpenThai;
      result.warnings.push({
        kind: "runtime",
        line: null,
        text: "",
        reason: result.fallbackReason,
      });
      return remember(result);
    }
  }
  private execute(
    input: OCRInput,
    engine: OCREngine,
    progress?: (s: string) => void,
  ): Promise<OCRResult> {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, progress });
      this.worker(engine).postMessage({
        id,
        kind: "recognize",
        engine,
        input,
      } satisfies OCRWorkerMessage);
    });
  }
  dispose() {
    for (const w of this.workers.values()) w.terminate();
    this.workers.clear();
    for (const p of this.pending.values())
      p.reject(new DOMException("OCR cancelled", "AbortError"));
    this.pending.clear();
    this.cache.clear();
    this.unavailableOpenThai = null;
  }
}
