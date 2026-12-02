import {
  mkdir,
  cp,
  copyFile,
  access,
  writeFile,
  readFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
const root = process.cwd();
const out = path.join(root, "public/vendor");
await mkdir(out, { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm"])
  await cp(`node_modules/pdfjs-dist/${dir}`, `${out}/pdf/${dir}`, {
    recursive: true,
  });
await mkdir(`${out}/ocr/core`, { recursive: true });
await copyFile(
  "node_modules/tesseract.js/dist/worker.min.js",
  `${out}/ocr/worker.min.js`,
);
await cp("node_modules/tesseract.js-core", `${out}/ocr/core`, {
  recursive: true,
  filter: (p) => !p.endsWith(".md") && !p.endsWith("package.json"),
});
await mkdir(`${out}/ocr/lang`, { recursive: true });
for (const lang of ["eng", "tha"])
  await copyFile(
    `node_modules/@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`,
    `${out}/ocr/lang/${lang}.traineddata.gz`,
  );
await mkdir("public/fonts", { recursive: true });
const font = "public/fonts/NotoSansThai-Regular.ttf";
try {
  await access(font);
} catch {
  const response = await fetch(
    "https://raw.githubusercontent.com/google/fonts/main/ofl/notosansthai/NotoSansThai%5Bwdth,wght%5D.ttf",
  );
  if (!response.ok)
    throw new Error(`Thai font download failed: ${response.status}`);
  await writeFile(font, new Uint8Array(await response.arrayBuffer()));
}
if (
  createHash("sha256")
    .update(await readFile(font))
    .digest("hex") !==
  "5a1c559bb539583c8a1fd99d1c5b9491e5e14478c9cd2bd0970d5c3096cc9ef8"
)
  throw new Error(
    "Thai/Latin font checksum mismatch. Restore the pinned Google Fonts Noto Sans Thai variable font.",
  );
console.log(
  "Prepared same-origin PDF, OCR (Thai + English), WASM, and Thai font assets.",
);
await mkdir(`${out}/ort`, { recursive: true });
for (const suffix of ["mjs", "wasm"])
  await copyFile(
    `node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.${suffix}`,
    `${out}/ort/ort-wasm-simd-threaded.${suffix}`,
  );
const modelOut = "public/models/openthai-v2.2.1";
await mkdir(modelOut, { recursive: true });
for (const f of [
  "config.json",
  "rec_dict.txt",
  "det.yml",
  "NOTICE",
  "SHA256SUMS",
  "LICENSE",
])
  await copyFile(`vendor/openthai/${f}`, `${modelOut}/${f}`);
const sums = (await readFile("vendor/openthai/SHA256SUMS", "utf8"))
  .trim()
  .split("\n");
const required = [
  "det.onnx",
  "rec.onnx",
  "rec2.onnx",
  "judge9.onnx",
  "config.json",
  "rec_dict.txt",
  "det.yml",
];
for (const name of required) {
  const entry = sums.find((l) => l.trim().endsWith(`./${name}`));
  const expected = entry?.split(/\s+/)[0];
  let bytes;
  try {
    bytes = await readFile(`${modelOut}/${name}`);
  } catch {
    console.log(`OpenThai optional model absent: ${name}. Run npm run models.`);
    continue;
  }
  if (createHash("sha256").update(bytes).digest("hex") !== expected)
    throw new Error(`OpenThai checksum mismatch: ${name}`);
}
const runtime = { version: "onnxruntime-web 1.23.2", files: {} };
for (const name of [
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
])
  runtime.files[name] = createHash("sha256")
    .update(await readFile(`${out}/ort/${name}`))
    .digest("hex");
await writeFile(`${out}/ort/checksums.json`, JSON.stringify(runtime, null, 2));
