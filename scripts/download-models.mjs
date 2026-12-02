import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const revision = "5ba5795cb210029af4d4bec3497c62e5c2442d97",
  dir = "public/models/openthai-v2.2.1";
const sums = (await readFile("vendor/openthai/SHA256SUMS", "utf8")).split("\n");
await mkdir(dir, { recursive: true });
for (const name of ["det.onnx", "rec.onnx", "rec2.onnx", "judge9.onnx"]) {
  const expected = sums
    .find((l) => l.trim().endsWith(`./${name}`))
    ?.split(/\s+/)[0];
  let bytes;
  try {
    bytes = await readFile(`${dir}/${name}`);
  } catch {
    const response = await fetch(
      `https://huggingface.co/iapp/OpenThai2.2-OCR-Text-20261127/resolve/${revision}/${name}`,
    );
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  if (createHash("sha256").update(bytes).digest("hex") !== expected)
    throw new Error(`Checksum mismatch: ${name}`);
  await writeFile(`${dir}/${name}`, bytes);
  console.log(`Verified ${name}: ${bytes.length.toLocaleString()} bytes`);
}
