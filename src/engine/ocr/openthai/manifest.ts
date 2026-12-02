export const OPENTHAI_VERSION = "2.2.1";
export const OPENTHAI_REVISION = "5ba5795cb210029af4d4bec3497c62e5c2442d97";
export const MODEL_BASE = "/models/openthai-v2.2.1/";
export const RUNTIME_ASSETS = {
  "/vendor/ort/ort-wasm-simd-threaded.mjs":
    "90a557d15c02bac4504d95b67f431d8594635ed2a0a62a7f2cd83d090ff91d3e",
  "/vendor/ort/ort-wasm-simd-threaded.wasm":
    "45eaee27761ad883742a8d4b8fce1538d60ce43b51adf1726fafccc59b8c1a15",
};
export async function verifyRuntime() {
  for (const [path, expected] of Object.entries(RUNTIME_ASSETS)) {
    const response = await fetch(path, {
      credentials: "omit",
      redirect: "error",
    });
    if (!response.ok)
      throw new Error(`ONNX Runtime asset unavailable: ${path}`);
    const digest = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", await response.arrayBuffer()),
      ),
      (v) => v.toString(16).padStart(2, "0"),
    ).join("");
    if (digest !== expected)
      throw new Error(`ONNX Runtime checksum mismatch: ${path}`);
  }
}
export const OPENTHAI_ASSETS: Record<string, string> = {
  "det.onnx":
    "193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8",
  "rec.onnx":
    "82ec89533346faadcb30df96703dad2dd7521de65709e60d83fd9745b8968124",
  "rec2.onnx":
    "6ec0f96f5ade665fc7eb33a9800ed055bc220870cbf963cf97c4750e64cd27ce",
  "judge9.onnx":
    "8e421711f75ecdfa974677f0b76e0771af6cd64170bde0b299c7fe02343e242a",
  "rec_dict.txt":
    "259ef2636cec0eeae225ae9fd9a63fa9305285650c22d7ec34fe8a82b24c2f1a",
  "config.json":
    "1964a8bcbbb62fd471a8e5d518d460381e066374f33418731000439258d3ac8d",
  "det.yml": "3ac018be6f97499a08faa3bbdeb33640968d9307f6736d152902747a9f259593",
};
export async function verifiedAsset(name: string): Promise<Uint8Array> {
  const expected = OPENTHAI_ASSETS[name];
  if (!expected) throw new Error("Unpinned OpenThai asset");
  const url = new URL(MODEL_BASE + name, self.location.origin).href;
  const cache =
    typeof caches !== "undefined"
      ? await caches
          .open(`docinspect-openthai-${OPENTHAI_REVISION}`)
          .catch(() => null)
      : null;
  let response = await cache?.match(url),
    cached = !!response;
  if (!response) {
    response = await fetch(url, { credentials: "omit", redirect: "error" });
    if (!response.ok)
      throw new Error(
        `OpenThai asset unavailable: ${name} (${response.status})`,
      );
  }
  const bytes = await response.arrayBuffer();
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
  if (hash !== expected) {
    if (cached) await cache?.delete(url);
    throw new Error(`OpenThai checksum mismatch: ${name}`);
  }
  if (!cached) await cache?.put(url, new Response(bytes)).catch(() => {});
  cached = false;
  return new Uint8Array(bytes);
}
