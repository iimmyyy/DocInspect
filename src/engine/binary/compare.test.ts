import { describe, it, expect } from "vitest";
import { compareBinary } from "./compare";
const file = (bytes: number[], name = "a.pdf") =>
  new File([new Uint8Array(bytes)], name);
describe("binary verification", () => {
  it("ignores filenames and confirms actual bytes", async () => {
    const r = await compareBinary(
      file([1, 2, 3]),
      file([1, 2, 3], "renamed.pdf"),
    );
    expect(r.equal).toBe(true);
    expect(r.differentBytes).toBe(0);
    expect(r.firstDifference).toBeNull();
    expect(r.original.hash).toBe(r.revised.hash);
  });
  it("finds a one-byte difference in equal size files", async () => {
    const r = await compareBinary(file([1, 2, 3]), file([1, 9, 3]));
    expect(r.equal).toBe(false);
    expect(r.firstDifference).toBe(1);
    expect(r.differentBytes).toBe(1);
    expect(r.original.hash).not.toBe(r.revised.hash);
  });
  it("counts trailing bytes and reports first zero-based offset", async () => {
    const r = await compareBinary(file([1, 2]), file([1, 2, 3, 4]));
    expect(r.differentBytes).toBe(2);
    expect(r.firstDifference).toBe(2);
  });
  it("compares across chunk boundaries", async () => {
    const a = new Uint8Array(4 * 1024 * 1024 + 2),
      b = a.slice();
    b[4 * 1024 * 1024] = 1;
    const r = await compareBinary(new File([a], "a"), new File([b], "b"));
    expect(r.firstDifference).toBe(4 * 1024 * 1024);
  });
  it("propagates read errors instead of reporting differences", async () => {
    const broken = {
      size: 1,
      name: "bad",
      slice: () => ({
        arrayBuffer: () => Promise.reject(new Error("read failed")),
      }),
    } as unknown as File;
    await expect(compareBinary(broken, file([1]))).rejects.toThrow(
      "read failed",
    );
  });
});
