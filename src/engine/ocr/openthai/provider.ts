// Browser port of iApp OpenThai 2.2.1. Apache-2.0; upstream source is retained in vendor/openthai.
import { env, InferenceSession, Tensor } from "onnxruntime-web/wasm";
import type { OCRInput, OCRLine, OCRProvider, OCRResult, Quad } from "../types";
import { reviewWarnings } from "../warnings";
import {
  MODEL_BASE,
  OPENTHAI_VERSION,
  verifiedAsset,
  verifyRuntime,
} from "./manifest";
import {
  baseText,
  canonical,
  decimalComma,
  decodeCTC,
  digits,
  dropReason,
  fixScripts,
  mixedCount,
  type Reading,
} from "./text";
import {
  boxScore,
  cropLine,
  extent,
  lineHeight,
  mean,
  median,
  miniBox,
  nineWindow,
  norm,
  pageSkew,
  prepCrop,
  resize,
  rotate,
  roundEven,
  splitOne,
  unclip,
  vertical,
  type CV,
  type Mat,
} from "./vision";
import { readingOrder } from "./order";
import { ctcLocations, forceAlignCTC } from "../../localization/ctc";
type Page = {
  boxes: Quad[];
  readings: Reading[];
  rows: number[][];
  angle: number;
};
type Matrix = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
const identity: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const multiply = (a: Matrix, b: Matrix) =>
  a.map((_, i) => {
    const row = Math.floor(i / 3),
      col = i % 3;
    return (
      a[row * 3] * b[col] +
      a[row * 3 + 1] * b[3 + col] +
      a[row * 3 + 2] * b[6 + col]
    );
  }) as Matrix;
function inverse(m: Matrix): Matrix {
  const det = m[0] * m[4] - m[1] * m[3];
  return [
    m[4] / det,
    -m[1] / det,
    (m[1] * m[5] - m[4] * m[2]) / det,
    -m[3] / det,
    m[0] / det,
    (m[3] * m[2] - m[0] * m[5]) / det,
    0,
    0,
    1,
  ];
}
const transform = (m: Matrix, b: Quad) =>
  b.map(([x, y]) => [
    m[0] * x + m[1] * y + m[2],
    m[3] * x + m[4] * y + m[5],
  ]) as Quad;
const rotationMatrix = (k: number, h: number, w: number): Matrix =>
  k === 1
    ? [0, 1, 0, -1, 0, w - 1, 0, 0, 1]
    : k === -1
      ? [0, -1, h - 1, 1, 0, 0, 0, 0, 1]
      : [-1, 0, w - 1, 0, -1, h - 1, 0, 0, 1];
export class OpenThaiProvider implements OCRProvider {
  readonly engine = "openthai" as const;
  private cv!: CV;
  private sessions = new Map<string, InferenceSession>();
  private chars: string[] = [];
  private initialized = false;
  async initialize(progress: (message: string) => void = () => {}) {
    if (this.initialized) return;
    progress("Loading OpenThai 2.2.1 image processor");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      this.cv = await Promise.race([
        import("@techstark/opencv-js").then(
          (module) => (module as unknown as { default: Promise<CV> }).default,
        ),
        new Promise<CV>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  "OpenCV initialization exceeded 45 seconds; check browser WASM/CSP compatibility.",
                ),
              ),
            45000,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    await verifyRuntime();
    env.wasm.numThreads = 1;
    env.wasm.proxy = false;
    env.wasm.wasmPaths = {
      mjs: new URL(
        "/vendor/ort/ort-wasm-simd-threaded.mjs",
        self.location.origin,
      ).href,
      wasm: new URL(
        "/vendor/ort/ort-wasm-simd-threaded.wasm",
        self.location.origin,
      ).href,
    };
    this.chars = [
      "",
      ...new TextDecoder()
        .decode(await verifiedAsset("rec_dict.txt"))
        .split("\n")
        .filter(Boolean),
      " ",
    ];
    await verifiedAsset("config.json");
    await verifiedAsset("det.yml");
    for (const name of ["det", "rec", "rec2", "judge9"]) {
      progress(`Verifying and initializing ${name}.onnx`);
      const bytes = await verifiedAsset(`${name}.onnx`);
      this.sessions.set(
        name,
        await InferenceSession.create(bytes, {
          executionProviders: ["wasm"],
          graphOptimizationLevel: "all",
          enableCpuMemArena: false,
          enableMemPattern: false,
        }),
      );
    }
    this.initialized = true;
  }
  private async run(
    name: string,
    data: Float32Array,
    dims: number[],
  ): Promise<{ data: Float32Array; dims: readonly number[] }> {
    const session = this.sessions.get(name);
    if (!session) throw new Error(`Session ${name} is unavailable`);
    const input = new Tensor("float32", data, dims);
    try {
      const outputs = await session.run({ [session.inputNames[0]]: input }),
        tensor = outputs[session.outputNames[0]];
      try {
        return {
          data: (tensor.data as Float32Array).slice(),
          dims: tensor.dims,
        };
      } finally {
        for (const output of Object.values(outputs)) output.dispose();
      }
    } finally {
      input.dispose();
    }
  }
  private async detect(img: Mat): Promise<Quad[]> {
    const cv = this.cv,
      H = img.rows,
      W = img.cols,
      pad = Math.max(8, Math.trunc(0.05 * Math.min(H, W))),
      padded = new cv.Mat();
    cv.copyMakeBorder(
      img,
      padded,
      pad,
      pad,
      pad,
      pad,
      cv.BORDER_CONSTANT,
      new cv.Scalar(255, 255, 255),
    );
    const h = padded.rows,
      w = padded.cols,
      s = Math.min(1280 / Math.max(h, w), 4),
      rh = Math.max(32, roundEven((h * s) / 32) * 32),
      rw = Math.max(32, roundEven((w * s) / 32) * 32),
      scaled = resize(cv, padded, rw, rh);
    padded.delete();
    try {
      const data = new Float32Array(3 * rh * rw),
        means = [0.485, 0.456, 0.406],
        std = [0.229, 0.224, 0.225];
      for (let y = 0; y < rh; y++)
        for (let x = 0; x < rw; x++)
          for (let c = 0; c < 3; c++)
            data[c * rh * rw + y * rw + x] =
              (scaled.data[(y * rw + x) * 3 + c] / 255 - means[c]) / std[c];
      const result = await this.run("det", data, [1, 3, rh, rw]),
        ph = result.dims[2],
        pw = result.dims[3],
        bitmap = new cv.Mat(ph, pw, cv.CV_8UC1),
        contours = new cv.MatVector(),
        hierarchy = new cv.Mat();
      try {
        for (let i = 0; i < ph * pw; i++)
          bitmap.data[i] = result.data[i] > 0.2 ? 1 : 0;
        cv.findContours(
          bitmap,
          contours,
          hierarchy,
          cv.RETR_LIST,
          cv.CHAIN_APPROX_SIMPLE,
        );
        const boxes: Quad[] = [];
        for (let i = 0; i < Math.min(contours.size(), 3000); i++) {
          const cnt = contours.get(i);
          try {
            const mini = miniBox(cv, cnt);
            if (
              mini.side < 3 ||
              boxScore(cv, result.data, pw, ph, mini.box) < 0.4
            )
              continue;
            const big = unclip(cv, mini.box, 1.4);
            if (
              !big ||
              Math.min(norm(big[0], big[1]), norm(big[0], big[3])) < 5
            )
              continue;
            const box = big.map(([x, y]) => [
              Math.max(0, Math.min(W - 1, (x * w) / pw - pad)),
              Math.max(0, Math.min(H - 1, (y * h) / ph - pad)),
            ]) as Quad;
            const e = extent(box);
            if (e[1] - e[0] >= 2 && e[3] - e[2] >= 2) boxes.push(box);
          } finally {
            cnt.delete();
          }
        }
        return boxes;
      } finally {
        bitmap.delete();
        contours.delete();
        hierarchy.delete();
      }
    } finally {
      scaled.delete();
    }
  }
  private async recognizeCrops(
    crops: Mat[],
    model = "rec",
  ): Promise<Reading[]> {
    const cv = this.cv,
      prepared = crops.map((c) => prepCrop(cv, c));
    try {
      const ratios = prepared.map((c) => c.cols / Math.max(c.rows, 1)),
        order = prepared.map((_, i) => i).sort((a, b) => ratios[a] - ratios[b]),
        out: Reading[] = prepared.map(() => ({
          text: "",
          confidence: 0,
          chars: [],
        }));
      for (let start = 0; start < order.length; start += 16) {
        const idx = order.slice(start, start + 16),
          W = Math.min(
            3200,
            Math.max(
              16,
              Math.ceil(48 * Math.max(...idx.map((i) => ratios[i]))),
            ),
          ),
          batch = new Float32Array(idx.length * 3 * 48 * W),
          widths: number[] = [];
        for (let n = 0; n < idx.length; n++) {
          const i = idx[n],
            rw = Math.min(W, Math.max(1, Math.ceil(48 * ratios[i])));
          widths.push(rw);
          const im = resize(cv, prepared[i], rw, 48);
          try {
            for (let c = 0; c < 3; c++)
              for (let y = 0; y < 48; y++)
                for (let x = 0; x < rw; x++)
                  batch[((n * 3 + c) * 48 + y) * W + x] =
                    im.data[y * rw + x] / 127.5 - 1;
          } finally {
            im.delete();
          }
        }
        const p = await this.run(model, batch, [idx.length, 3, 48, W]),
          T = p.dims[1],
          C = p.dims[2];
        for (let n = 0; n < idx.length; n++) {
          const reading = decodeCTC(
            p.data.subarray(n * T * C, (n + 1) * T * C),
            T,
            C,
            this.chars,
            W / T,
            widths[n],
          );
          const aligned = forceAlignCTC(
            p.data.subarray(n * T * C, (n + 1) * T * C),
            T,
            C,
            this.chars,
            reading.text,
            W / T,
            widths[n],
          );
          out[idx[n]] = {
            ...reading,
            chars: aligned ?? reading.chars,
            alignmentMethod: aligned ? "ctc-viterbi" : "ctc-runs",
          };
        }
      }
      return out;
    } finally {
      prepared.forEach((c) => c.delete());
    }
  }
  private async readBoxes(img: Mat, boxes: Quad[]): Promise<Reading[]> {
    const raw = boxes.map((b) => cropLine(this.cv, img, b)),
      tall = raw
        .map((c, i) => (c.rows >= 1.5 * c.cols ? i : -1))
        .filter((i) => i >= 0),
      rotated = [1, -1].flatMap((k) =>
        tall.map((i) => rotate(this.cv, raw[i], k)),
      );
    try {
      const readings = await this.recognizeCrops([...raw, ...rotated]),
        out = readings.slice(0, raw.length);
      for (let j = 0; j < tall.length; j++)
        for (const alt of [
          readings[raw.length + j],
          readings[raw.length + tall.length + j],
        ])
          if (alt.confidence > out[tall[j]].confidence)
            out[tall[j]] = { ...alt, chars: null };
      const suspects = out
        .map((r, i) => (r.chars && mixedCount(r.text) >= 1 ? i : -1))
        .filter((i) => i >= 0);
      if (suspects.length) {
        const alternatives = await this.recognizeCrops(
          suspects.map((i) => raw[i]),
          "rec2",
        );
        suspects.forEach((n, i) => {
          if (mixedCount(alternatives[i].text) < mixedCount(out[n].text))
            out[n] = alternatives[i];
        });
      }
      return out;
    } finally {
      raw.forEach((c) => c.delete());
      rotated.forEach((c) => c.delete());
    }
  }
  private async page(img: Mat, boxes: Quad[]): Promise<Page> {
    const groups = boxes.map((b) => splitOne(this.cv, img, b)),
      changed = groups.map((g, i) => g.length > 1 || g[0] !== boxes[i]),
      pieces = groups.flat(),
      whole = boxes.filter((_, i) => changed[i]),
      res = await this.readBoxes(img, [...pieces, ...whole]),
      final: Quad[] = [],
      out: Reading[] = [];
    let k = 0,
      e = pieces.length;
    for (let i = 0; i < boxes.length; i++) {
      const g = groups[i],
        r = res.slice(k, k + g.length);
      k += g.length;
      if (changed[i]) {
        const alt = res[e++],
          n = r.reduce((a, x) => a + x.text.replace(/ /g, "").length, 0);
        if (
          Math.min(...r.map((x) => x.confidence)) < 0.8 ||
          n < 0.9 * alt.text.replace(/ /g, "").length
        ) {
          final.push(boxes[i]);
          out.push(alt);
          continue;
        }
      }
      final.push(...g);
      out.push(...r);
    }
    return {
      boxes: final,
      readings: out,
      rows: readingOrder(
        final,
        out.map((r) => r.text),
      ),
      angle: pageSkew(final),
    };
  }
  private fragments(page: Page): Set<number> {
    const boxes = page.boxes,
      h = lineHeight(boxes),
      out = new Set<number>();
    if (boxes.length < 3) return out;
    for (let i = 0; i < boxes.length; i++) {
      if (
        norm(boxes[i][0], boxes[i][3]) >= 0.35 * h ||
        page.readings[i].text.replace(/ /g, "").length > 3
      )
        continue;
      const [x0, x1, y0, y1] = extent(boxes[i]);
      if (
        boxes.some((c, j) => {
          if (i === j || norm(c[0], c[3]) < 0.6 * h) return false;
          const [l, r, t, b] = extent(c);
          return (
            l <= x1 &&
            x0 <= r &&
            Math.min(Math.abs(y0 - b), Math.abs(t - y1)) <= 0.5 * h
          );
        })
      )
        out.add(i);
    }
    return out;
  }
  private async attachMarks(
    img: Mat,
    page: Page,
    frag: Set<number>,
  ): Promise<Set<number>> {
    const boxes = page.boxes,
      rec = page.readings,
      h = lineHeight(boxes),
      junk = boxes.map(
        (b, i) =>
          frag.has(i) ||
          dropReason(
            fixScripts(canonical(rec[i].text)),
            rec[i].confidence,
            norm(b[0], b[3]) / h,
          ) !== null,
      );
    if (!junk.some(Boolean) || junk.every(Boolean)) return new Set();
    const hmed = lineHeight(boxes.filter((_, i) => !junk[i])),
      frames = new Map<
        number,
        { o: number[]; u: number[]; v: number[]; w: number; h: number }
      >();
    for (let i = 0; i < boxes.length; i++) {
      if (junk[i]) continue;
      const b = boxes[i],
        w = norm(b[1], b[0]),
        h = norm(b[3], b[0]);
      if (w >= 1 && h >= 0.5 * hmed)
        frames.set(i, {
          o: b[0],
          u: [(b[1][0] - b[0][0]) / w, (b[1][1] - b[0][1]) / w],
          v: [(b[3][0] - b[0][0]) / h, (b[3][1] - b[0][1]) / h],
          w,
          h,
        });
    }
    if (!frames.size) return new Set();
    const project = (a: number, j: number) => {
        const f = frames.get(a)!,
          s = boxes[j].map(
            (p) => (p[0] - f.o[0]) * f.u[0] + (p[1] - f.o[1]) * f.u[1],
          ),
          t = boxes[j].map(
            (p) => (p[0] - f.o[0]) * f.v[0] + (p[1] - f.o[1]) * f.v[1],
          );
        return [Math.min(...s), Math.max(...s), Math.min(...t), Math.max(...t)];
      },
      reach = new Map(Array.from(frames.keys(), (a) => [a, [0, 0]])),
      owners = new Map<number, number>();
    for (let j = 0; j < boxes.length; j++) {
      if (!junk[j]) continue;
      let best: { gap: number; side: number; ext: number; a: number } | null =
        null;
      for (const [a, f] of frames) {
        const [s0, s1, t0, t1] = project(a, j);
        if (
          t1 - t0 > 0.9 * f.h ||
          Math.min(s1, f.w) - Math.max(s0, 0) < 0.5 * (s1 - s0)
        )
          continue;
        let gap: number, side: number, ext: number;
        if (t1 <= 0.5 * f.h) {
          gap = Math.max(0, -t1);
          side = 0;
          ext = -t0;
        } else if (t0 >= 0.5 * f.h) {
          gap = Math.max(0, t0 - f.h);
          side = 1;
          ext = t1 - f.h;
        } else continue;
        if (gap > 0.35 * f.h || ext > 0.9 * f.h) continue;
        if (!best || gap < best.gap || (gap === best.gap && side < best.side))
          best = { gap, side, ext, a };
      }
      if (best) {
        owners.set(j, best.a);
        const r = reach.get(best.a)!;
        r[best.side] = Math.max(r[best.side], best.ext);
      }
    }
    if (!owners.size) return new Set();
    let floating = false;
    for (const side of [0, 1]) {
      const lifted = Array.from(frames.keys()).filter(
        (a) => reach.get(a)![side] > 0,
      );
      if (lifted.length < Math.max(3, 0.25 * frames.size)) continue;
      floating = true;
      const typ = median(
        lifted.map((a) => reach.get(a)![side] / frames.get(a)!.h),
      );
      for (const [a, f] of frames) {
        if (reach.get(a)![side] > 0) continue;
        let room = typ * f.h;
        for (const b of frames.keys()) {
          if (b === a) continue;
          const [s0, s1, t0, t1] = project(a, b);
          if (Math.min(s1, f.w) - Math.max(s0, 0) <= 0) continue;
          if (side === 0 && t1 <= 0.5 * f.h)
            room = Math.min(room, Math.max(0, -t1 * 0.9));
          else if (side === 1 && t0 >= 0.5 * f.h)
            room = Math.min(room, Math.max(0, (t0 - f.h) * 0.9));
        }
        reach.get(a)![side] = room;
      }
    }
    const grown: number[] = [],
      newBoxes: Quad[] = [];
    for (const [a, f] of frames) {
      const [up, down] = reach.get(a)!;
      if (up <= 0 && down <= 0) continue;
      grown.push(a);
      newBoxes.push(
        boxes[a].map(([x, y], i) => [
          Math.max(
            0,
            Math.min(img.cols - 1, x + f.v[0] * (i < 2 ? -up : down)),
          ),
          Math.max(
            0,
            Math.min(img.rows - 1, y + f.v[1] * (i < 2 ? -up : down)),
          ),
        ]) as Quad,
      );
    }
    const res = await this.readBoxes(img, newBoxes),
      done = new Set<number>();
    for (let i = 0; i < grown.length; i++) {
      const a = grown[i],
        r = res[i],
        text = fixScripts(canonical(r.text)),
        old = fixScripts(canonical(rec[a].text));
      if (
        dropReason(text, r.confidence, null) !== null ||
        (floating
          ? digits(text) !== digits(old)
          : baseText(text) !== baseText(old))
      )
        continue;
      boxes[a] = newBoxes[i];
      rec[a] = r;
      done.add(a);
    }
    return new Set(
      Array.from(owners)
        .filter(([, a]) => done.has(a))
        .map(([j]) => j),
    );
  }
  private async ninePass(
    img: Mat,
    page: Page,
    frag: Set<number>,
  ): Promise<Map<number, Reading>> {
    const at: { i: number; k: number }[] = [],
      wins: Mat[] = [],
      out = new Map<number, Reading>();
    for (let i = 0; i < page.boxes.length; i++) {
      const r = page.readings[i];
      if (
        frag.has(i) ||
        !r.text.includes("๕") ||
        !r.chars ||
        r.chars.map((c) => c[0]).join("") !== r.text
      )
        continue;
      const line = cropLine(this.cv, img, page.boxes[i]);
      try {
        if (line.rows >= 1.5 * line.cols) continue;
        for (let k = 0; k < r.chars.length; k++)
          if (r.chars[k][0] === "๕") {
            at.push({ i, k });
            wins.push(nineWindow(this.cv, line, r.chars[k][1], r.chars[k][2]));
          }
      } finally {
        line.delete();
      }
    }
    try {
      for (let b = 0; b < at.length; b += 64) {
        const group = at.slice(b, b + 64),
          data = new Float32Array(group.length * 48 * 80);
        for (let n = 0; n < group.length; n++)
          for (let p = 0; p < 48 * 80; p++)
            data[n * 48 * 80 + p] = wins[b + n].data[p] / 127.5 - 1;
        const pred = await this.run("judge9", data, [group.length, 1, 48, 80]);
        group.forEach(({ i, k }, n) => {
          if (pred.data[n] < 0.95) return;
          const old = out.get(i) ?? page.readings[i],
            chars = old.chars!.map((c) => [...c] as typeof c);
          chars[k][0] = "๙";
          out.set(i, { ...old, text: chars.map((c) => c[0]).join(""), chars });
        });
      }
      return out;
    } finally {
      wins.forEach((w) => w.delete());
    }
  }
  private async sideways(img: Mat, boxes: Quad[]): Promise<number> {
    const votes = boxes.map((b) => vertical(b)),
      vert = boxes.filter((_, i) => votes[i] === 1);
    if (vert.length < 3 || vert.length <= votes.filter((v) => v === -1).length)
      return 0;
    vert.sort((a, b) => norm(b[0], b[3]) - norm(a[0], a[3]));
    const raw = vert.slice(0, 8).map((b) => cropLine(this.cv, img, b)),
      turned = [1, -1].flatMap((k) => raw.map((c) => rotate(this.cv, c, k)));
    try {
      const r = await this.recognizeCrops(turned);
      return r.slice(0, raw.length).reduce((a, x) => a + x.confidence, 0) >
        r.slice(raw.length).reduce((a, x) => a + x.confidence, 0)
        ? 1
        : -1;
    } finally {
      raw.forEach((c) => c.delete());
      turned.forEach((c) => c.delete());
    }
  }
  private deskew(img: Mat, angle: number): { img: Mat; matrix: Matrix } {
    const cv = this.cv,
      h = img.rows,
      w = img.cols,
      m = cv.getRotationMatrix2D(new cv.Point(w / 2, h / 2), angle, 1),
      d = m.data64F,
      c = Math.abs(d[0]),
      s = Math.abs(d[1]),
      nw = roundEven(h * s + w * c),
      nh = roundEven(h * c + w * s);
    d[2] += nw / 2 - w / 2;
    d[5] += nh / 2 - h / 2;
    const edges: number[][] = [[], [], []];
    for (let y = 0; y < h; y++)
      for (const x of [0, w - 1])
        for (let k = 0; k < 3; k++)
          edges[k].push(img.data[(y * w + x) * 3 + k]);
    for (let x = 0; x < w; x++)
      for (const y of [0, h - 1])
        for (let k = 0; k < 3; k++)
          edges[k].push(img.data[(y * w + x) * 3 + k]);
    const out = new cv.Mat();
    try {
      cv.warpAffine(
        img,
        out,
        m,
        new cv.Size(nw, nh),
        cv.INTER_CUBIC,
        cv.BORDER_CONSTANT,
        new cv.Scalar(...edges.map((e) => Math.trunc(median(e)))),
      );
      return {
        img: out,
        matrix: [d[0], d[1], d[2], d[3], d[4], d[5], 0, 0, 1],
      };
    } finally {
      m.delete();
    }
  }
  async recognize(
    input: OCRInput,
    progress: (message: string) => void = () => {},
  ): Promise<OCRResult> {
    await this.initialize(progress);
    const start = performance.now(),
      cv = this.cv,
      rgba = cv.matFromArray(input.height, input.width, cv.CV_8UC4, input.rgba);
    let img = new cv.Mat();
    cv.cvtColor(rgba, img, cv.COLOR_RGBA2BGR);
    rgba.delete();
    let tf = identity.slice() as Matrix,
      rotation = 0,
      skew = 0;
    try {
      progress("Detecting printed Thai and English text");
      let boxes = await this.detect(img);
      if (!boxes.length && img.rows <= 200 && img.cols >= 1.5 * img.rows)
        boxes = [
          [
            [0, 0],
            [img.cols - 1, 0],
            [img.cols - 1, img.rows - 1],
            [0, img.rows - 1],
          ],
        ];
      const k = await this.sideways(img, boxes);
      if (k) {
        tf = multiply(rotationMatrix(k, img.rows, img.cols), tf);
        const next = rotate(cv, img, k);
        img.delete();
        img = next;
        boxes = await this.detect(img);
        rotation = k === -1 ? 90 : 270;
      }
      skew = pageSkew(boxes);
      if (Math.abs(skew) >= 2.5) {
        const next = this.deskew(img, skew);
        tf = multiply(next.matrix, tf);
        img.delete();
        img = next.img;
        boxes = await this.detect(img);
      }
      progress(`Recognizing ${boxes.length} detected regions`);
      let page = await this.page(img, boxes);
      const confs = page.readings
        .filter((r) => r.text.length >= 2)
        .map((r) => r.confidence);
      if (!rotation && confs.length >= 3 && median(confs) < 0.8) {
        const idx = page.boxes
          .map((b, i) => ({ b, i }))
          .filter(({ b }) => vertical(b) === -1)
          .sort((a, b) => norm(b.b[0], b.b[1]) - norm(a.b[0], a.b[1]))
          .slice(0, 8)
          .map((x) => x.i);
        if (idx.length >= 3) {
          const flipped = idx.map((i) => {
            const raw = cropLine(cv, img, page.boxes[i]);
            try {
              return rotate(cv, raw, 2);
            } finally {
              raw.delete();
            }
          });
          let readings: Reading[];
          try {
            readings = await this.recognizeCrops(flipped);
          } finally {
            flipped.forEach((c) => c.delete());
          }
          if (
            mean(readings.map((r) => r.confidence)) >
            mean(idx.map((i) => page.readings[i].confidence)) + 0.15
          ) {
            tf = multiply(rotationMatrix(2, img.rows, img.cols), tf);
            const next = rotate(cv, img, 2);
            img.delete();
            img = next;
            page = await this.page(img, await this.detect(img));
            rotation = 180;
          }
        }
      }
      const fragments = this.fragments(page),
        absorbed = await this.attachMarks(img, page, fragments);
      for (const i of absorbed) fragments.add(i);
      const nine = await this.ninePass(img, page, fragments),
        back = inverse(tf),
        h = lineHeight(page.boxes),
        lines: OCRLine[] = [],
        dropped: OCRResult["dropped"] = [],
        rows: string[] = [];
      for (let row = 0; row < page.rows.length; row++) {
        const parts: string[] = [];
        for (const i of page.rows[row]) {
          if (fragments.has(i)) continue;
          const r = page.readings[i],
            original = fixScripts(canonical(r.text)),
            before = decimalComma(original),
            reason = dropReason(
              before,
              r.confidence,
              norm(page.boxes[i][0], page.boxes[i][3]) / h,
            );
          let text = before;
          const corrections: string[] = [];
          if (before !== original)
            corrections.push("Official decimal-comma correction");
          if (nine.has(i)) {
            const next = decimalComma(fixScripts(canonical(nine.get(i)!.text)));
            if (
              next.length === before.length &&
              Array.from(before).every(
                (c, j) => c === next[j] || (c === "๕" && next[j] === "๙"),
              )
            ) {
              text = next;
              if (next !== before)
                corrections.push("judge9: ๕ → ๙ (probability ≥0.95)");
            }
          }
          const line: OCRLine = {
            page: input.page,
            localization: ctcLocations(
              r.text,
              text,
              r.chars,
              transform(back, page.boxes[i]),
              r.alignmentMethod,
            ),
            text,
            rawText: r.text,
            confidence: Math.round(r.confidence * 10000) / 10000,
            box: transform(back, page.boxes[i]).map(([x, y]) => [
              Math.round(x * 10) / 10,
              Math.round(y * 10) / 10,
            ]) as Quad,
            row,
            corrections,
          };
          if (reason) {
            dropped.push({ ...line, reason });
            continue;
          }
          lines.push(line);
          parts.push(text);
        }
        if (parts.length) rows.push(parts.join(" "));
      }
      const warnings = reviewWarnings(lines);
      if (dropped.length)
        warnings.push({
          kind: "dropped",
          line: null,
          text: "",
          reason: `${dropped.length} regions excluded by official recognition filters; retained in dropped evidence.`,
        });
      warnings.push({
        kind: "runtime",
        line: null,
        text: "",
        reason:
          "Experimental browser port. Official Python parity and representative-corpus accuracy gates have not passed.",
      });
      return {
        text: rows.join("\n"),
        lines,
        dropped,
        confidence: mean(lines.map((l) => l.confidence)),
        page: input.page,
        durationMs: performance.now() - start,
        engine: "openthai",
        modelVersion: `OpenThai ${OPENTHAI_VERSION}`,
        runtime: "onnxruntime-web 1.23.2 / OpenCV.js 4.11.0",
        executionProvider: "wasm",
        rotation,
        textAngle:
          Math.round((page.angle + (Math.abs(skew) >= 2.5 ? skew : 0)) * 100) /
          100,
        warnings,
        experimental: true,
        peakMemoryBytes: null,
        memoryMeasurement:
          "Process peak memory is measured externally by the benchmark harness, not inferred from model size.",
      };
    } finally {
      img.delete();
    }
  }
  async dispose() {
    for (const session of this.sessions.values()) await session.release();
    this.sessions.clear();
    this.initialized = false;
  }
}
export { MODEL_BASE };
