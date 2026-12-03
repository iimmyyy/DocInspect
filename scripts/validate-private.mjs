import { enableTechnical, configure } from "./browser-controls.mjs";
import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
const root = "benchmarks/results/private",
  corpus = JSON.parse(
    (await readFile("benchmarks/private/corpus.json", "utf8")).replace(
      /^\ufeff/,
      "",
    ),
  );
await mkdir(root, { recursive: true });
const browser = await chromium.launch(),
  context = await browser.newContext(),
  page = await context.newPage(),
  requests = [];
context.on("request", (r) =>
  requests.push({ url: r.url(), method: r.method() }),
);
const attach = async (a, b) => {
  await page
    .getByLabel("Baseline document", { exact: true })
    .setInputFiles(path.resolve("benchmarks/private/documents", corpus[a]));
  await page
    .getByLabel("Revised document", { exact: true })
    .setInputFiles(path.resolve("benchmarks/private/documents", corpus[b]));
};
const result = async (name) => {
  await configure(page, async () => {
    await page.getByLabel("Report format").selectOption("json");
  });
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report", exact: true }).click(),
  ]);
  await d.saveAs(`${root}/${name}.json`);
  return JSON.parse(await readFile(`${root}/${name}.json`, "utf8"));
};
try {
  await enableTechnical(page.context());
  await page.goto("http://127.0.0.1:5173/");
  await attach("civilBaseline", "civilRevised");
  await page.getByRole("button", { name: /Deep Analysis/ }).click();
  const start = requests.length;
  await page
    .getByRole("button", { name: "Compare documents", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "BINARY IDENTICAL", exact: true })
    .waitFor({ timeout: 30000 });
  const equal = await result("civil-equality");
  const expensive = requests
    .slice(start)
    .filter((r) => /pdf.worker|traineddata|\.onnx|opencv/.test(r.url));
  if (
    expensive.length ||
    !equal.binary.equal ||
    equal.binary.differentBytes !== 0
  )
    throw new Error("Real equality short-circuit failed");
  console.log(
    "Private civil pair: direct equality and no rendering/OCR requests passed.",
  );
  await page.getByRole("button", { name: /^New comparison/ }).click();
  await attach("master", "release");
  await page.getByRole("button", { name: /Standard Comparison/ }).click();
  await page
    .getByRole("button", { name: "Compare documents", exact: true })
    .click();
  await page
    .getByRole("heading", {
      name: /CONTENT DIFFERENCES DETECTED|PROCESSING ERROR/,
    })
    .waitFor({ timeout: 180000 });
  const standard = await result("master-release-standard");
  if (standard.status === "PROCESSING_ERROR") throw new Error(standard.error);
  if (
    standard.original.pages.length !== 36 ||
    standard.revised.pages.length !== 31
  )
    throw new Error("Private page-count regression failed");
  console.log(
    JSON.stringify({
      status: standard.status,
      originalPages: 36,
      revisedPages: 31,
      pairedPages: standard.matches.filter((m) => m.original && m.revised)
        .length,
      ambiguous: standard.matches.filter((m) => m.ambiguous).length,
    }),
  );
  const ocr = JSON.parse(await readFile(`${root}/real-openthai.json`, "utf8"));
  const findings = await page.evaluate(
    async ({ standard, ocr }) => {
      const { analyzeClauses } = await import("/src/engine/clauses/parse.ts"),
        { normalizeText } = await import("/src/engine/text/diff.ts");
      const revised = standard.revised.pages.map((p) => {
        const r = ocr.results.find((r) => r.page === p.page)?.result;
        if (!r) throw new Error("Missing OCR page for candidate alignment");
        return {
          ...p,
          nativeText: p.text,
          text: r.text,
          normalized: normalizeText(r.text),
          textSource: "ocr",
          confidence: r.confidence * 100,
          ocr: r,
        };
      });
      return analyzeClauses(standard.original.pages, revised);
    },
    { standard, ocr },
  );
  await writeFile(
    `${root}/candidate-clause-alignments.json`,
    JSON.stringify(
      {
        schemaVersion: 1,
        provenance:
          "Actual master native text versus actual release OpenThai browser OCR. Candidate requirement matches only; not ground truth or human-verified revision labels.",
        originalSHA256: standard.binary.original.hash,
        revisedSHA256: standard.binary.revised.hash,
        ocrModel: "OpenThai 2.2.1 experimental",
        findings,
      },
      null,
      2,
    ),
  );
  console.log(
    "Candidate clause alignment counts:",
    findings.reduce((counts, f) => {
      counts[f.type] = (counts[f.type] ?? 0) + 1;
      return counts;
    }, {}),
  );
  await writeFile(
    `${root}/workflow-network.json`,
    JSON.stringify(
      {
        external: requests.filter(
          (r) => !r.url.startsWith("http://127.0.0.1:5173/"),
        ),
        writes: requests.filter((r) => !["GET", "HEAD"].includes(r.method)),
        documentPaths: requests.filter((r) =>
          Object.values(corpus).some((n) =>
            decodeURIComponent(r.url).includes(n),
          ),
        ),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
