import { sha256 } from "@noble/hashes/sha256";
import type { BinaryResult, Progress } from "../../types";
const CHUNK = 4 * 1024 * 1024;
const CRYPTO_LIMIT = 32 * 1024 * 1024;
const hex = (b: Uint8Array) =>
  Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export async function compareBinary(
  original: File,
  revised: File,
  progress: (p: Progress) => void = () => {},
): Promise<BinaryResult> {
  const max = Math.max(original.size, revised.size);
  const aHash = sha256.create(),
    bHash = sha256.create();
  let differentBytes = Math.abs(original.size - revised.size),
    firstDifference: number | null = null;
  for (let offset = 0; offset < max; offset += CHUNK) {
    const [a, b] = await Promise.all([
      original.slice(offset, offset + CHUNK).arrayBuffer(),
      revised.slice(offset, offset + CHUNK).arrayBuffer(),
    ]);
    const av = new Uint8Array(a),
      bv = new Uint8Array(b);
    aHash.update(av);
    bHash.update(bv);
    const overlap = Math.min(av.length, bv.length);
    for (let i = 0; i < overlap; i++)
      if (av[i] !== bv[i]) {
        differentBytes++;
        if (firstDifference === null) firstDifference = offset + i;
      }
    if (av.length !== bv.length && firstDifference === null)
      firstDifference = offset + overlap;
    progress({
      stage: "Binary verification",
      detail: `Compared ${Math.min(offset + CHUNK, max).toLocaleString()} of ${max.toLocaleString()} bytes`,
      value: Math.min(12, (12 * (offset + CHUNK)) / Math.max(1, max)),
    });
  }
  // Web Crypto has no streaming interface. Only bounded inputs use digest().
  const hash = async (file: File, fallback: Uint8Array) =>
    file.size <= CRYPTO_LIMIT
      ? hex(
          new Uint8Array(
            await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
          ),
        )
      : hex(fallback);
  const [ah, bh] = await Promise.all([
    hash(original, aHash.digest()),
    hash(revised, bHash.digest()),
  ]);
  return {
    equal: differentBytes === 0 && original.size === revised.size,
    differentBytes,
    firstDifference,
    original: { name: original.name, size: original.size, hash: ah },
    revised: { name: revised.name, size: revised.size, hash: bh },
    hashMethod:
      max <= CRYPTO_LIMIT
        ? "Web Crypto SHA-256"
        : "Web Crypto (≤32 MiB) / @noble/hashes incremental SHA-256 (>32 MiB)",
  };
}
