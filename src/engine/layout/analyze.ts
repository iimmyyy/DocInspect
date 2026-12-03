import type { Bounds } from "../localization/types";
import { fingerprint, clauseStart, normalizeFlow } from "../logical/normalize";
import {
  area,
  inside,
  intersection,
  union,
  type LayoutInput,
  type LayoutRegion,
  type PageLayout,
  type RegionKind,
  type LayoutOverride,
} from "./types";
interface Component extends Bounds {
  ink: number;
  color: number;
}
const median = (a: number[]) =>
  a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 10;
function components(
  mask: Uint8Array,
  width: number,
  height: number,
  color?: Uint8Array,
) {
  const seen = new Uint8Array(mask.length),
    queue = new Int32Array(mask.length),
    out: Component[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let head = 0,
      tail = 1;
    queue[0] = start;
    seen[start] = 1;
    let left = start % width,
      right = left,
      top = Math.floor(start / width),
      bottom = top,
      ink = 0,
      colored = 0;
    while (head < tail) {
      const i = queue[head++],
        x = i % width,
        y = Math.floor(i / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      ink++;
      colored += color?.[i] ?? 0;
      for (const j of [
        x ? i - 1 : -1,
        x < width - 1 ? i + 1 : -1,
        y ? i - width : -1,
        y < height - 1 ? i + width : -1,
      ])
        if (j >= 0 && mask[j] && !seen[j]) {
          seen[j] = 1;
          queue[tail++] = j;
        }
    }
    out.push({
      x: left,
      y: top,
      width: right - left + 1,
      height: bottom - top + 1,
      ink,
      color: colored / ink,
    });
  }
  return out;
}
function rules(mask: Uint8Array, w: number, h: number, vertical = false) {
  const length = vertical ? h : w,
    rows = vertical ? w : h,
    found: Bounds[] = [];
  for (let row = 0; row < rows; row++) {
    let run = 0,
      best = 0,
      end = 0;
    for (let x = 0; x < length; x++) {
      const i = vertical ? x * w + row : row * w + x;
      run = mask[i] ? run + 1 : 0;
      if (run > best) {
        best = run;
        end = x + 1;
      }
    }
    if (best < length * (vertical ? 0.12 : 0.24)) continue;
    const b = vertical
      ? { x: row, y: end - best, width: 1, height: best }
      : { x: end - best, y: row, width: best, height: 1 };
    const prev = found.at(-1);
    if (
      prev &&
      (vertical
        ? b.x <= prev.x + prev.width + 1 &&
          Math.abs(b.y - prev.y) < 3 &&
          Math.abs(b.height - prev.height) < 5
        : b.y <= prev.y + prev.height + 1 &&
          Math.abs(b.x - prev.x) < 3 &&
          Math.abs(b.width - prev.width) < 5)
    ) {
      if (vertical) prev.width = b.x - prev.x + 1;
      else prev.height = b.y - prev.y + 1;
    } else found.push(b);
  }
  return found.filter(
    (b) =>
      (vertical ? b.width : b.height) <=
      Math.max(4, (vertical ? w : h) * 0.007),
  );
}
/** Lightweight, conservative CPU segmentation. UNKNOWN stays included and explicitly reviewable. */
export function analyzeLayout(input: LayoutInput): PageLayout {
  const started = performance.now(),
    { width: w, height: h } = input,
    sx = input.pdfWidth / w,
    sy = input.pdfHeight / h,
    gray = new Uint8Array(w * h),
    color = new Uint8Array(w * h),
    mask = new Uint8Array(w * h);
  for (let i = 0; i < gray.length; i++) {
    const r = input.rgba[i * 4],
      g = input.rgba[i * 4 + 1],
      b = input.rgba[i * 4 + 2];
    gray[i] = (r * 77 + g * 150 + b * 29) >> 8;
    color[i] =
      Math.max(r, g, b) - Math.min(r, g, b) > 35 && Math.min(r, g, b) < 225
        ? 1
        : 0;
    mask[i] = gray[i] < 185 ? 1 : 0;
  }
  const cc = components(mask, w, h, color),
    hr = rules(mask, w, h),
    vr = rules(mask, w, h, true),
    regions: LayoutRegion[] = [],
    toPDF = (b: Bounds): Bounds => ({
      x: b.x * sx,
      y: b.y * sy,
      width: b.width * sx,
      height: b.height * sy,
    }),
    toImage = (b: Bounds): Bounds => ({
      x: b.x / sx,
      y: b.y / sy,
      width: b.width / sx,
      height: b.height / sy,
    });
  const add = (
    kind: RegionKind,
    box: Bounds,
    included: boolean,
    confidence: number,
    reason: string,
    text?: string,
  ) => {
    const pdf = toPDF(box),
      id = `roi-${fingerprint(`${kind}:${Math.round(pdf.x)}:${Math.round(pdf.y)}:${Math.round(pdf.width)}:${Math.round(pdf.height)}`).slice(0, 16)}`;
    regions.push({
      id,
      kind,
      box: pdf,
      included,
      confidence,
      needsReview: kind === "UNKNOWN" || confidence < 0.8,
      reason,
      text,
    });
  };
  const tables: Bounds[] = [];
  const whiteShare = (b: Bounds) => {
    let white = 0,
      total = 0;
    for (
      let y = Math.max(0, Math.floor(b.y));
      y < Math.min(h, b.y + b.height);
      y += 2
    )
      for (
        let x = Math.max(0, Math.floor(b.x));
        x < Math.min(w, b.x + b.width);
        x += 2
      ) {
        total++;
        if (gray[y * w + x] > 215) white++;
      }
    return white / Math.max(1, total);
  };
  for (const big of cc.filter(
    (c) => c.width > w * 0.16 && c.height > h * 0.035,
  )) {
    const horizontal = hr.filter(
        (r) => area(intersection(r, big)) / Math.max(1, area(r)) > 0.8,
      ),
      vertical = vr.filter(
        (r) => area(intersection(r, big)) / Math.max(1, area(r)) > 0.8,
      );
    if (
      horizontal.filter((r) => r.width > big.width * 0.7).length >= 2 &&
      vertical.filter((r) => r.height > big.height * 0.6).length >= 2 &&
      (horizontal.filter((r) => r.width > big.width * 0.7).length >= 3 ||
        vertical.filter((r) => r.height > big.height * 0.6).length >= 3) &&
      whiteShare(big) > 0.35
    ) {
      if (!tables.some((t) => area(intersection(t, big)) > 0.8 * area(big)))
        tables.push(big);
    }
  }
  // Disconnected rules are common in noisy scans: cluster intersections into table candidates.
  if (!tables.length && hr.length >= 3 && vr.length >= 2) {
    const interacting = hr.filter(
      (r) =>
        vr.filter((v) =>
          inside(v.x, r.y, {
            x: r.x - 2,
            y: v.y - 2,
            width: r.width + 4,
            height: v.height + 4,
          }),
        ).length >= 2,
    );
    if (interacting.length >= 3) {
      const candidate = union([
        ...interacting,
        ...vr.filter((v) =>
          interacting.some(
            (r) =>
              r.y >= v.y &&
              r.y <= v.y + v.height &&
              v.x >= r.x &&
              v.x <= r.x + r.width,
          ),
        ),
      ]);
      if (
        whiteShare(candidate) > 0.65 &&
        interacting.filter((r) => r.width > candidate.width * 0.7).length >= 3
      )
        tables.push(candidate);
    }
  }
  for (const b of tables)
    add(
      "TABLE",
      b,
      true,
      0.91,
      "Intersecting horizontal/vertical rules; scanned textual/numeric table retained.",
    );
  const inTable = (b: Bounds) =>
    tables.some((t) => area(intersection(t, b)) > 0.65 * area(b));
  const tile = 16,
    tw = Math.ceil(w / tile),
    th = Math.ceil(h / tile),
    photo = new Uint8Array(tw * th);
  for (let ty = 0; ty < th; ty++)
    for (let tx = 0; tx < tw; tx++) {
      let n = 0,
        saturated = 0,
        dark = 0,
        tones = 0,
        previous = -1;
      for (let y = ty * tile; y < Math.min(h, (ty + 1) * tile); y++)
        for (let x = tx * tile; x < Math.min(w, (tx + 1) * tile); x++) {
          const i = y * w + x;
          n++;
          saturated += color[i];
          dark += gray[i] < 205 ? 1 : 0;
          const tone = gray[i] >> 4;
          if (tone !== previous) {
            tones++;
            previous = tone;
          }
        }
      if (saturated / n > 0.2 || (dark / n > 0.48 && tones / n > 0.17))
        photo[ty * tw + tx] = 1;
    }
  const pictures = components(photo, tw, th)
    .map((c) => ({
      x: c.x * tile,
      y: c.y * tile,
      width: Math.min(w - c.x * tile, c.width * tile),
      height: Math.min(h - c.y * tile, c.height * tile),
    }))
    .filter(
      (b) =>
        area(b) > w * h * 0.012 &&
        b.width > w * 0.08 &&
        b.height > h * 0.055 &&
        !inTable(b),
    );
  for (const img of input.images.map(toImage)) {
    if (area(img) > w * h * 0.85 || inTable(img)) continue;
    const colored = pictures.find(
      (p) => area(intersection(p, img)) > 0.25 * area(img),
    );
    if (
      colored &&
      !pictures.some((p) => area(intersection(p, img)) > 0.8 * area(img))
    )
      pictures.push(img);
  }
  for (const p of pictures) {
    const iw = Math.ceil(p.width),
      ih = Math.ceil(p.height),
      white = new Uint8Array(iw * ih);
    for (let yy = 0; yy < ih; yy++)
      for (let xx = 0; xx < iw; xx++)
        white[yy * iw + xx] =
          gray[(Math.floor(p.y) + yy) * w + Math.floor(p.x) + xx] > 215 ? 1 : 0;
    const gh = rules(white, iw, ih).filter((r) => r.width > iw * 0.7),
      gv = rules(white, iw, ih, true).filter((r) => r.height > ih * 0.6);
    if (
      gh.length >= 2 &&
      gv.length >= 2 &&
      (gh.length >= 3 || gv.length >= 3)
    ) {
      tables.push(p);
      add(
        "TABLE",
        p,
        true,
        0.86,
        "Regular reversed-contrast table grid; colored scanned requirements retained.",
      );
    }
  }
  for (const p of pictures.filter((p) => !inTable(p)))
    add(
      "INFOGRAPHIC",
      p,
      false,
      0.9,
      "Large continuous-tone/colored graphic region; textual labels inside are outside body scope.",
    );
  const heights = cc
    .filter(
      (c) =>
        c.height >= 3 && c.height < h * 0.04 && c.width < w * 0.1 && c.ink >= 3,
    )
    .map((c) => c.height)
    .sort((a, b) => a - b);
  const typical = Math.max(5, heights[Math.floor(heights.length * 0.75)] ?? 10);
  const separator = hr
    .filter((r) => r.y > h * 0.8 && r.width > w * 0.6)
    .sort((a, b) => a.y - b.y)[0];
  if (separator) {
    const below = cc.filter(
      (c) =>
        c.y > separator.y + typical &&
        c.width < w * 0.25 &&
        c.height > typical * 1.2 &&
        c.width > typical * 1.5 &&
        c.height < h * 0.09,
    );
    if (below.some((c) => c.color > 0.06 || c.width / c.height > 2.5))
      add(
        "SIGNATURE",
        { x: 0, y: separator.y, width: w, height: h - separator.y },
        false,
        0.91,
        "Isolated signature-like strokes below a footer separator; retained for manual inspection.",
      );
  }
  const excluded = (b: Bounds) =>
    regions.some(
      (r) =>
        !r.included &&
        inside((b.x + b.width / 2) * sx, (b.y + b.height / 2) * sy, r.box),
    );
  const rows: { box: Bounds; text: string; parts: number; native: boolean }[] =
    [];
  if (input.nativeReliable) {
    for (const b of input.nativeBoxes) {
      if (!b.text.trim()) continue;
      const im = toImage(b);
      if (excluded(im) || inTable(im)) continue;
      const row = rows.find(
        (r) => Math.abs(r.box.y - im.y) < Math.max(2, im.height * 0.45),
      );
      if (row) {
        row.box = union([row.box, im]);
        row.text += " " + b.text;
        row.parts++;
      } else rows.push({ box: im, text: b.text, parts: 1, native: true });
    }
  }
  const rasterRows: typeof rows = input.nativeReliable ? [] : rows;
  for (const c of cc) {
    if (input.nativeReliable) {
      const px = (c.x + c.width / 2) * sx,
        py = (c.y + c.height / 2) * sy;
      if (
        !input.images.some((b) => inside(px, py, b)) ||
        input.nativeBoxes.some((b) =>
          inside(px, py, {
            x: b.x - 2,
            y: b.y - b.height * 0.3,
            width: b.width + 4,
            height: b.height * 1.6,
          }),
        )
      )
        continue;
    }
    if (
      c.ink < 2 ||
      c.height > Math.max(typical * 3.5, h * 0.045) ||
      c.width > w * 0.2 ||
      c.height < 2 ||
      excluded(c) ||
      inTable(c) ||
      hr.some((r) => area(intersection(r, c)) > 0.7 * area(c))
    )
      continue;
    const row = rasterRows.find(
      (r) =>
        Math.abs(r.box.y + r.box.height / 2 - (c.y + c.height / 2)) <
        Math.max(3, typical * 0.95),
    );
    if (row) {
      row.box = union([row.box, c]);
      row.parts++;
    } else rasterRows.push({ box: c, text: "", parts: 1, native: false });
  }
  if (input.nativeReliable) rows.push(...rasterRows);
  rows.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const bodyRows = rows.filter(
      (r) => r.native || r.parts >= 3 || r.box.width > w * 0.018,
    ),
    medianHeight = median(bodyRows.map((r) => r.box.height));
  const pending: {
    kind: RegionKind;
    box: Bounds;
    text: string;
    confidence: number;
    reason: string;
  }[] = [];
  for (let i = 0; i < bodyRows.length; i++) {
    const row = bodyRows[i],
      b = row.box,
      text = normalizeFlow(row.text),
      technical =
        !!clauseStart(text) ||
        /[0-9๐-๙]|ต้อง|ไม่น้อยกว่า|ไม่เกิน|shall|must|GHz|GB/i.test(text),
      signature =
        /^(?:ลงชื่อ|ลงนาม|ผู้ลงนาม|\(\s*(?:นาย|นาง|นางสาว)|signature\b|signed by\b)/i.test(
          text,
        ) && b.y > h * 0.78;
    if (excluded(b)) continue;
    if (signature) {
      add(
        "SIGNATURE",
        separator && separator.y < b.y
          ? { x: 0, y: separator.y, width: w, height: h - separator.y }
          : b,
        false,
        0.95,
        "Explicit signature field outside body requirements; a supporting footer separator excludes the complete multi-line signature strip.",
        text,
      );
      continue;
    }
    const explicitNumber =
      /^(?:หน้า|page)\s*[0-9๐-๙]+(?:\s*(?:\/|of|จาก)\s*[0-9๐-๙]+)?$/i.test(
        text,
      );
    const isolatedNumber =
      /^[0-9๐-๙]+$/.test(text) && b.y > h * 0.94 && b.width < w * 0.12;
    const scannedPageNumber =
      !row.native &&
      b.y > h * 0.96 &&
      b.width < w * 0.06 &&
      b.height < medianHeight * 1.8 &&
      b.x + b.width / 2 > w * 0.3 &&
      b.x + b.width / 2 < w * 0.7 &&
      row.parts <= 4;
    if (
      (explicitNumber && b.y > h * 0.9) ||
      isolatedNumber ||
      scannedPageNumber
    ) {
      add(
        "PAGE_NUMBER",
        b,
        false,
        scannedPageNumber ? 0.76 : 0.98,
        scannedPageNumber
          ? "Isolated central bottom-margin number-like cluster; verify in the layout preview."
          : "Standalone bottom-margin page-number label.",
        text,
      );
      continue;
    }
    const title =
        input.page === 1 && i < 4 && b.y < h * 0.23 && b.width > w * 0.15,
      heading = !!clauseStart(text) && text.length < 110;
    const uncertain = !row.native && row.parts < 3 && !inTable(b);
    const kind: RegionKind = title
      ? "TITLE"
      : heading
        ? "HEADING"
        : uncertain
          ? "UNKNOWN"
          : "BODY_TEXT";
    const previous = pending.at(-1);
    if (
      previous &&
      previous.kind === kind &&
      kind === "BODY_TEXT" &&
      b.y - (previous.box.y + previous.box.height) <
        Math.max(8, medianHeight * 1.6) &&
      area(
        intersection(
          {
            x: b.x,
            y: previous.box.y,
            width: b.width,
            height: previous.box.height,
          },
          previous.box,
        ),
      ) >
        area(previous.box) * 0.12 &&
      !regions.some(
        (r) =>
          !r.included &&
          area(intersection(toPDF(union([previous.box, b])), r.box)) > 1,
      )
    ) {
      previous.box = union([previous.box, b]);
      previous.text += "\n" + text;
    } else
      pending.push({
        kind,
        box: b,
        text,
        confidence: uncertain ? 0.5 : row.native ? 0.98 : 0.84,
        reason: uncertain
          ? "Sparse marks may be relevant text; included pending manual review."
          : technical
            ? "Textual/numeric requirement retained."
            : title
              ? "First-page title/project heading retained regardless of top margin."
              : "Text-line clusters with whitespace separation retained as body content.",
      });
  }
  for (const p of pending)
    add(p.kind, p.box, true, p.confidence, p.reason, p.text || undefined);
  // Large grayscale drawings without text-like rows remain reviewable unless a known image is confidently photographic.
  for (const img of input.images.map(toImage)) {
    if (
      area(img) > w * h * 0.85 ||
      inTable(img) ||
      pictures.some((p) => area(intersection(p, img)) > 0.5 * area(img))
    )
      continue;
    const letters = cc.filter(
      (c) =>
        inside(c.x + c.width / 2, c.y + c.height / 2, img) &&
        c.height <= typical * 2.5 &&
        c.width < typical * 8 &&
        c.ink > 3,
    ).length;
    if (letters < 5 && img.width > w * 0.12 && img.height > h * 0.05)
      add(
        "IMAGE",
        img,
        false,
        0.85,
        "Embedded illustration with no regular text-line evidence.",
      );
  }
  const included = regions.filter((r) => r.included),
    layout: PageLayout = {
      version: "body-layout-1",
      width: input.pdfWidth,
      height: input.pdfHeight,
      regions,
      skipOCR: !included.length && regions.some((r) => !r.included),
      needsReview: regions.some((r) => r.needsReview),
      issues: [],
      analysisMs: performance.now() - started,
      imageToPDF: [sx, 0, 0, sy, 0, 0],
      annotationMode: "excluded",
      exclusions: [],
      inclusions: [],
    };
  if (!regions.length) {
    layout.regions.push({
      id: "unknown-page",
      kind: "UNKNOWN",
      box: { x: 0, y: 0, width: input.pdfWidth, height: input.pdfHeight },
      included: true,
      confidence: 0.2,
      needsReview: true,
      reason:
        "No confident layout segmentation; retain page for OCR/manual review.",
    });
    layout.needsReview = true;
    layout.issues.push("Page layout could not be classified confidently.");
  }
  for (const r of layout.regions) {
    if (
      r.box.y < layout.height * 0.065 ||
      r.box.y + r.box.height > layout.height * 0.945
    ) {
      const b = toImage(r.box);
      let bits = "";
      for (let yy = 0; yy < 8; yy++)
        for (let xx = 0; xx < 32; xx++) {
          const x = Math.min(
              w - 1,
              Math.max(0, Math.floor(b.x + ((xx + 0.5) * b.width) / 32)),
            ),
            y = Math.min(
              h - 1,
              Math.max(0, Math.floor(b.y + ((yy + 0.5) * b.height) / 8)),
            );
          bits += mask[y * w + x] ? "1" : "0";
        }
      r.fingerprint = bits;
    }
  }
  return layout;
}
export function applyLayoutOverride(
  layout: PageLayout,
  edit?: LayoutOverride,
  all = false,
): PageLayout {
  const out = structuredClone(layout);
  if (all) for (const r of out.regions) r.included = true;
  if (edit) {
    out.bodyOverride = edit.body;
    out.exclusions = edit.exclusions;
    out.inclusions = edit.inclusions;
    for (const r of out.regions)
      if (edit.decisions && r.id in edit.decisions) {
        r.included = edit.decisions[r.id];
        r.manual = true;
        r.needsReview = false;
        r.reason += " Manual region decision.";
      }
    if (edit.body) {
      for (const r of out.regions)
        if (r.included) {
          const clipped = intersection(r.box, edit.body);
          if (area(clipped) > 0) r.box = clipped;
          else {
            r.included = false;
            r.reason += " Outside manually selected body.";
          }
        }
      out.regions.push({
        id: "manual-body",
        kind: "BODY_TEXT",
        box: edit.body,
        included: true,
        confidence: 1,
        needsReview: false,
        manual: true,
        reason: "Manually selected body region.",
      });
    }
    for (const [i, b] of edit.exclusions.entries())
      out.regions.push({
        id: `manual-exclude-${i}`,
        kind: "UNKNOWN",
        box: b,
        included: false,
        confidence: 1,
        needsReview: false,
        manual: true,
        reason: "Manual exclusion rectangle.",
      });
    for (const [i, b] of edit.inclusions.entries())
      out.regions.push({
        id: `manual-include-${i}`,
        kind: "BODY_TEXT",
        box: b,
        included: true,
        confidence: 1,
        needsReview: false,
        manual: true,
        reason: "Manual inclusion rectangle.",
      });
  }
  out.skipOCR = !out.regions.some((r) => r.included);
  out.needsReview = out.regions.some((r) => r.needsReview);
  return out;
}
export function repeatedMargins(
  pages: { layout?: PageLayout; page: number }[],
) {
  const key = (r: LayoutRegion) =>
    r.text ? normalizeFlow(r.text) : r.fingerprint;
  for (const p of pages)
    for (const r of p.layout?.regions ?? []) {
      if (!r.included || r.kind === "TITLE" || r.kind === "TABLE" || r.manual)
        continue;
      const text = r.text ?? "",
        margin =
          r.box.y < p.layout!.height * 0.065 ||
          r.box.y + r.box.height > p.layout!.height * 0.945;
      if (
        !margin ||
        /[0-9๐-๙]|must|shall|ต้อง|ไม่เกิน|ไม่น้อยกว่า|GHz|GB/i.test(text) ||
        !key(r)
      )
        continue;
      const repeated = pages.filter((q) =>
        (q.layout?.regions ?? []).some(
          (s) =>
            key(s) === key(r) &&
            Math.abs(s.box.y / q.layout!.height - r.box.y / p.layout!.height) <
              0.025,
        ),
      ).length;
      if (repeated >= Math.max(3, Math.ceil(pages.length * 0.6))) {
        r.kind = r.box.y < p.layout!.height * 0.1 ? "HEADER" : "FOOTER";
        r.included = false;
        r.confidence = 0.92;
        r.needsReview = false;
        r.reason =
          "Repeated running margin across at least 60% (minimum three) source pages; raw evidence retained.";
      }
    }
}
