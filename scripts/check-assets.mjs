import { stat, readdir } from "node:fs/promises";
import path from "node:path";
async function check(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) await check(p);
    else if ((await stat(p)).size > 25 * 1024 * 1024)
      throw new Error(`Cloudflare Pages 25 MiB file limit exceeded: ${p}`);
  }
}
await check("dist");
for (const f of [
  "fonts/NotoSansThai-Regular.ttf",
  "vendor/ocr/lang/tha.traineddata.gz",
  "vendor/ocr/lang/eng.traineddata.gz",
  "vendor/ocr/worker.min.js",
  "models/openthai-v2.2.1/det.onnx",
  "models/openthai-v2.2.1/rec.onnx",
  "models/openthai-v2.2.1/rec2.onnx",
  "models/openthai-v2.2.1/judge9.onnx",
])
  await stat(`dist/${f}`);
console.log(
  "Required local assets present; all files fit the 25 MiB Pages asset limit.",
);
