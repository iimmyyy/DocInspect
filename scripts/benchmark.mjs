import { enableTechnical } from "./browser-controls.mjs";
import { chromium } from "playwright";
import { mkdir, writeFile, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const mode = process.argv[2] ?? "synthetic";
const engines = process.env.BENCHMARK_ENGINE
  ? [process.env.BENCHMARK_ENGINE]
  : ["openthai", "tesseract"];
if (engines.some((e) => !["openthai", "tesseract"].includes(e)))
  throw new Error("Invalid engine");
const privateMode = ["inspect", "real", "renders"].includes(mode),
  out = privateMode ? "benchmarks/results/private" : "benchmarks/results";
await mkdir(out, { recursive: true });
console.log(`Starting browser benchmark: ${mode}`);
const browser = await chromium.launch({ headless: true, timeout: 30000 });
console.log("Browser launched");
const cdp = await browser.newBrowserCDPSession();
const runFile = promisify(execFile);
async function sampleMemory() {
  if (process.platform !== "win32") return null;
  try {
    const info = await cdp.send("SystemInfo.getProcessInfo"),
      pids = info.processInfo
        .map((p) => Number(p.id))
        .filter(Number.isSafeInteger);
    const cmd = `$usageBytes=0; foreach($browserTaskPid in @(${pids.join(",")})){try{$usageBytes += [Diagnostics.Process]::GetProcessById($browserTaskPid).WorkingSet64}catch{}}; $usageBytes`;
    const { stdout } = await runFile(
      "powershell",
      ["-NoProfile", "-Command", cmd],
      { windowsHide: true },
    );
    return Number(stdout.trim()) || null;
  } catch {
    return null;
  }
}
const context = await browser.newContext({
    viewport: { width: 1440, height: 1050 },
  }),
  page = await context.newPage();
const network = [],
  errors = [];
await context.route("**/*", (route) => {
  const req = route.request(),
    url = new URL(req.url());
  network.push({
    url: req.url(),
    method: req.method(),
    bytes: req.postDataBuffer()?.length ?? 0,
  });
  if (
    url.origin !== "http://127.0.0.1:5173" ||
    !["GET", "HEAD"].includes(req.method())
  )
    return route.abort();
  return route.continue();
});
page.on("pageerror", (error) => {
  errors.push(String(error));
  console.log("Browser error:", String(error));
});
page.on("console", (msg) => {
  if (msg.type() === "error")
    console.log("Console error:", msg.text().slice(0, 500));
});
await enableTechnical(page.context());
await page.goto("http://127.0.0.1:5173/", {
  waitUntil: "networkidle",
  timeout: 90000,
});
console.log("Application loaded");
await page
  .getByRole("button", { name: "OCR validation lab", exact: true })
  .click();
await page.locator("#benchmark-files").waitFor();
console.log("OCR lab ready");
await page.evaluate(() => {
  window.__benchmarkMemory = {
    peakJSHeapBytes: 0,
    measurement:
      "Observed Chromium JS heap only; excludes complete WASM/process memory. Not true peak process memory.",
  };
  window.__benchmarkInterval = setInterval(() => {
    if (performance.memory)
      window.__benchmarkMemory.peakJSHeapBytes = Math.max(
        window.__benchmarkMemory.peakJSHeapBytes,
        performance.memory.usedJSHeapSize,
      );
  }, 100);
});
const call = async (name, args = []) =>
  page.evaluate(
    async ({ name, args }) => {
      const bridge = await import("/src/benchmarks/browser.ts");
      return bridge[name](...args);
    },
    { name, args },
  );
async function measuredCall(name, args) {
  let done = false,
    peak = 0,
    samples = 0,
    output;
  const sampler = (async () => {
    while (!done) {
      const value = await sampleMemory();
      if (value) {
        peak = Math.max(peak, value);
        samples++;
      }
      if (!done) await new Promise((resolve) => setTimeout(resolve, 500));
    }
  })();
  try {
    output = await call(name, args);
  } finally {
    done = true;
    await sampler;
  }
  output.memory = {
    observedPeakBrowserWorkingSetBytes: peak || null,
    samples,
    measurement:
      "Sampled sum of working sets for this browser process tree via CDP IDs and Windows Process API; ~0.5–1s sampling; includes full browser, renderers, and WASM; not an exact instantaneous peak.",
  };
  return output;
}
const attach = async (name) => {
  await page
    .locator("#benchmark-files")
    .setInputFiles(path.resolve("benchmarks/private/documents", name));
};
const results = {
  timestamp: new Date().toISOString(),
  browser: await browser.version(),
  platform: process.platform,
  mode,
  results: [],
  groundTruthPolicy:
    "Synthetic strings have exact generator transcripts. Real PDFs have no verified transcripts and accuracy metrics remain null.",
  nativeParity: {
    status: "blocked",
    reason:
      "Windows Application Control denied the project-local official Python interpreter (OS error 4551).",
  },
  webGPU: {
    status: "disabled",
    reason: "WASM only; WebGPU parity/performance not validated.",
  },
};
const corpus = privateMode
  ? JSON.parse(
      (await readFile("benchmarks/private/corpus.json", "utf8")).replace(
        /^\ufeff/,
        "",
      ),
    )
  : null;
const resultName = engines.length === 1 ? `${mode}-${engines[0]}` : mode;
try {
  if (mode === "synthetic") {
    const names = await page.evaluate(async () =>
      Object.keys((await import("/src/benchmarks/browser.ts")).SYNTHETIC_CASES),
    );
    await mkdir("benchmarks/generated", { recursive: true });
    for (const name of names) {
      const image = await call("syntheticImage", [name]);
      await writeFile(
        `benchmarks/generated/${name}.png`,
        Buffer.from(image.png.split(",")[1], "base64"),
      );
      await writeFile(`benchmarks/generated/${name}.txt`, image.truth, "utf8");
      for (const engine of engines) {
        console.log(`Running ${name} / ${engine}`);
        try {
          const data = await measuredCall("recognizeSynthetic", [name, engine]);
          results.results.push({ name, engine, ...data });
          console.log(
            JSON.stringify({
              name,
              engine,
              seconds: data.result.durationMs / 1000,
              wallSeconds: data.wallMs / 1000,
              lines: data.result.lines.length,
              ...data.accuracy,
            }),
          );
        } catch (error) {
          results.results.push({ name, engine, error: String(error) });
          console.log(String(error));
        }
        await writeFile(
          `${out}/${resultName}.json`,
          JSON.stringify(results, null, 2),
        );
      }
    }
  } else if (mode === "inspect") {
    for (const name of await readdir("benchmarks/private/documents")) {
      if (!name.endsWith(".pdf")) continue;
      console.log(`Inspecting ${name}`);
      await attach(name);
      const data = await call("inspectDocument");
      results.results.push(data);
      console.log(
        JSON.stringify({
          name,
          pages: data.numPages,
          annotations: data.annotationTypes,
          reliablePages: data.pages.filter((p) => p.nativeUsable).length,
        }),
      );
      await writeFile(
        `${out}/inspection.json`,
        JSON.stringify(results, null, 2),
      );
    }
    await attach(corpus.civilBaseline);
    await call("retainBaseline");
    await attach(corpus.civilRevised);
    results.binaryIdentity = await call("binaryCurrent");
    await writeFile(`${out}/inspection.json`, JSON.stringify(results, null, 2));
  } else if (mode === "real") {
    await mkdir("benchmarks/private/images", { recursive: true });
    await attach(corpus.release);
    const pages = (process.env.BENCHMARK_PAGES ?? "1,28,31")
      .split(",")
      .map(Number);
    for (const n of pages) {
      const png = await call("sourcePNG", [n]);
      await writeFile(
        `benchmarks/private/images/release-page-${n}.png`,
        Buffer.from(png.split(",")[1], "base64"),
      );
      for (const engine of engines) {
        console.log(`Running release page ${n} / ${engine}`);
        try {
          const data = await measuredCall("recognizePDF", [n, engine, 1.5]);
          results.results.push({ page: n, engine, ...data });
          console.log(
            JSON.stringify({
              page: n,
              engine,
              seconds: data.result.durationMs / 1000,
              wallSeconds: data.wallMs / 1000,
              lines: data.result.lines.length,
              confidence: data.result.confidence,
            }),
          );
        } catch (error) {
          results.results.push({ page: n, engine, error: String(error) });
          console.log(String(error));
        }
        await writeFile(
          `${out}/${resultName}.json`,
          JSON.stringify(results, null, 2),
        );
      }
    }
  } else if (mode === "renders") {
    await attach(corpus.release);
    await call("retainBaseline");
    await attach(corpus.checked);
    results.sourceRenders = await call("compareSourceRenders", [1]);
    results.annotationRenders = await call("annotationRenders", [28]);
    console.log(
      JSON.stringify({
        identicalBasePages: results.sourceRenders.pages.filter(
          (p) => p.identical,
        ).length,
        total: results.sourceRenders.pages.length,
        differentPages: results.sourceRenders.pages.filter((p) => !p.identical),
        annotationPage1: results.annotationRenders,
      }),
    );
    await writeFile(`${out}/renders.json`, JSON.stringify(results, null, 2));
  } else if (mode === "smoke") {
    await page.getByRole("button", { name: /^New comparison/ }).click();
    await page.screenshot({
      path: "benchmarks/results/app-desktop.png",
      fullPage: true,
    });
  }
} finally {
  results.memory = await page
    .evaluate(() => {
      clearInterval(window.__benchmarkInterval);
      return window.__benchmarkMemory;
    })
    .catch(() => null);
  results.errors = errors;
  results.network = {
    totalRequests: network.length,
    externalRequests: network.filter(
      (r) => !r.url.startsWith("http://127.0.0.1:5173/"),
    ),
    nonReadRequests: network.filter((r) => !["GET", "HEAD"].includes(r.method)),
    documentPathsInRequests: network.filter(
      (r) =>
        /benchmarks\/private/.test(r.url) ||
        Object.values(corpus ?? {}).some((name) =>
          decodeURIComponent(r.url).includes(name),
        ),
    ),
  };
  results.modelDownloadBytes = (
    await Promise.all(
      ["det", "rec", "rec2", "judge9"].map((name) =>
        readFile(`public/models/openthai-v2.2.1/${name}.onnx`),
      ),
    )
  ).reduce((a, b) => a + b.length, 0);
  await writeFile(
    `${out}/${mode === "inspect" ? "inspection" : resultName}.json`,
    JSON.stringify(results, null, 2),
  );
  await call("dispose").catch(() => {});
  await context.close();
  await browser.close();
}
