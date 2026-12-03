import { diffArrays } from "diff";
import type { PageInfo } from "../../types";
import type { ContentAlignment, LogicalDocument } from "../logical/types";
import { fingerprint, joinFlow, normalizeFlow } from "../logical/normalize";
import { sentenceBlocks } from "../logical/sentences";
import { graphemes } from "./text";
import { sourceFlow } from "./flow";
import {
  polygonBounds,
  type DiffOperation,
  type DiffSourceReference,
  type DifferenceRegion,
  type LocatedText,
  type LocalizationQuality,
  type TextSourceSlice,
} from "./types";
interface Token {
  key: string;
  start: number;
  end: number;
}
export function meaningfulTokens(text: string): Token[] {
  return Array.from(
    new Intl.Segmenter("th", { granularity: "word" }).segment(text),
  ).flatMap((s) =>
    Array.from(
      s.segment.matchAll(/[0-9๐-๙]+(?:[.,][0-9๐-๙]+)*|[^\s0-9๐-๙]+/gu),
      (m) => ({
        key: m[0].normalize("NFC"),
        start: s.index + m.index!,
        end: s.index + m.index! + m[0].length,
      }),
    ),
  );
}
export const sameTokens = (a: string, b: string) => {
  const x = meaningfulTokens(normalizeFlow(a)),
    y = meaningfulTokens(normalizeFlow(b));
  return x.length === y.length && x.every((t, i) => t.key === y[i].key);
};
function flow(d: LogicalDocument, ids: string[]) {
  let text = "";
  const map: TextSourceSlice[] = [];
  for (const id of ids) {
    const n = d.nodes[id];
    if (!n) continue;
    const full =
      n.kind === "clause"
        ? sourceFlow(n.spanIds.map((id) => d.nodes[id]).filter(Boolean), false)
        : null;
    const content = full?.text ?? n.normalizedText;
    const joined = joinFlow(text, content),
      shift = joined.length - content.length;
    const fallback = n.textMap
      ? null
      : sourceFlow(
          n.spanIds.map((id) => d.nodes[id]).filter(Boolean),
          n.kind === "clause",
        );
    const parts =
      full?.map ??
      n.textMap ??
      (fallback?.text === n.normalizedText ? fallback.map : []);
    map.push(
      ...parts.map((m) => ({
        ...m,
        start: m.start + shift,
        end: m.end + shift,
      })),
    );
    text = joined;
  }
  return { text, map };
}
function sourceRange(
  d: LogicalDocument,
  source: ReturnType<typeof flow>,
  pages: PageInfo[],
  start: number,
  end: number,
  geometry: boolean,
) {
  const refs: DiffSourceReference[] = [],
    regions: DifferenceRegion[] = [],
    pageNumbers = new Set<number>(),
    issues = new Set<string>();
  let expected = 0,
    covered = 0;
  const byPage = new Map(pages.map((p) => [p.page, p]));
  let slices = source.map.filter((m) => m.start < end && m.end > start);
  if (start === end) {
    const next = source.map.find((m) => m.end >= start) ?? source.map.at(-1);
    slices = next ? [next] : [];
  }
  for (const m of slices) {
    const lo = Math.max(start, m.start),
      hi = Math.min(end, m.end),
      raw0 = m.linear ? m.rawStart + Math.max(0, lo - m.start) : m.rawStart,
      raw1 = m.linear ? m.rawStart + Math.max(0, hi - m.start) : m.rawEnd;
    const span = d.nodes[m.spanId];
    if (!span) continue;
    for (const ref of span.sourceRefs) {
      if (start !== end && (ref.offsetStart >= raw1 || ref.offsetEnd <= raw0))
        continue;
      pageNumbers.add(ref.page);
      const box = ref.box,
        id = box?.id ?? `${m.spanId}:${ref.offsetStart}`,
        a = Math.max(0, raw0 - ref.offsetStart),
        b = Math.min(ref.rawText.length, raw1 - ref.offsetStart);
      if (b < a) continue;
      refs.push({
        page: ref.page,
        boxId: id,
        spanId: m.spanId,
        start: a,
        end: b,
      });
      if (!geometry || start === end) continue;
      const content = ref.rawText.slice(a, b),
        required = content.replace(/\s/g, "").length;
      expected += required;
      const p = byPage.get(ref.page);
      if (
        p?.ocrRechecks?.some(
          (r) => r.boxId === id && (!r.agrees || r.localizationCoverage < 0.95),
        )
      )
        issues.add(
          "Targeted recognition disagrees with authoritative text or leaves incomplete localization. Source verification is required.",
        );
      let locations: LocatedText[] = p?.localizations?.[id] ?? [];
      if (!locations.length && p?.ocr && box?.ocrLineIndex !== undefined) {
        const scale = p.ocrScale ?? 1;
        locations = (p.ocr.lines[box.ocrLineIndex]?.localization ?? []).map(
          (l) => ({
            ...l,
            polygon: l.polygon.map(([x, y]) => [
              x / scale,
              y / scale,
            ]) as LocatedText["polygon"],
          }),
        );
      }
      const coverage = new Uint8Array(Math.max(0, b - a));
      for (const loc of locations) {
        if (loc.start < a || loc.end > b || loc.end <= a || loc.start >= b)
          continue;
        if (loc.quality !== "exact" && loc.quality !== "aligned") {
          issues.add(
            "Only approximate geometry is available for part of this difference.",
          );
          continue;
        }
        if (loc.confidence < 0.75)
          issues.add(
            "Low-confidence character localization requires source verification.",
          );
        for (let i = Math.max(a, loc.start); i < Math.min(b, loc.end); i++)
          coverage[i - a] = 1;
        regions.push({
          ...polygonBounds(loc.polygon),
          polygon: loc.polygon,
          page: ref.page,
          quality: loc.quality,
          confidence: loc.confidence,
          method: loc.method,
          boxId: id,
          start: loc.start,
          end: loc.end,
        });
      }
      for (let i = 0; i < coverage.length; i++)
        if (coverage[i] && !/\s/.test(ref.rawText[a + i])) covered++;
      if (required && !locations.length)
        issues.add(
          "Precise localization is unavailable; the source fragment is retained without a broad default highlight.",
        );
      if (p?.textSource === "ocr") {
        if ((p.confidence ?? 0) < 75) issues.add("Low-confidence OCR text.");
        if (p.ocr?.experimental)
          issues.add("Experimental OCR is not verified document ground truth.");
        if (p.ocr?.dropped.length)
          issues.add("OCR dropped candidate text regions.");
        if (/[0-9๐-๙]/.test(content))
          issues.add(
            "OCR numeric/clause/unit evidence requires source verification.",
          );
      }
    }
  }
  if (geometry && covered < expected)
    issues.add(
      "Some changed graphemes have no trustworthy position, or share a glyph/word box with unchanged text.",
    );
  const quality: LocalizationQuality = !geometry
    ? "unavailable"
    : !expected
      ? "exact"
      : covered < expected
        ? "unavailable"
        : regions.some((r) => r.quality === "aligned")
          ? "aligned"
          : "exact";
  return {
    refs,
    regions,
    pages: [...pageNumbers],
    quality,
    confidence: expected
      ? (covered / expected) * Math.min(1, ...regions.map((r) => r.confidence))
      : 1,
    issues: [...issues],
  };
}
export function localizedDifferences(
  original: LogicalDocument,
  revised: LogicalDocument,
  entry: ContentAlignment,
  originalPages: PageInfo[] = [],
  revisedPages: PageInfo[] = [],
): DiffOperation[] {
  const a = flow(original, entry.originalIds),
    b = flow(revised, entry.revisedIds);
  entry.sourceText = { original: a.text, revised: b.text };
  const operations: DiffOperation[] = [];
  const add = (
    type: DiffOperation["type"],
    a0: number,
    a1: number,
    b0: number,
    b1: number,
  ) => {
    if (
      type !== "EQUAL" &&
      !a.text.slice(a0, a1).trim() &&
      !b.text.slice(b0, b1).trim()
    )
      return;
    const ar = sourceRange(
        original,
        a,
        originalPages,
        a0,
        a1,
        type !== "EQUAL",
      ),
      br = sourceRange(revised, b, revisedPages, b0, b1, type !== "EQUAL"),
      originalText = a.text.slice(a0, a1),
      revisedText = b.text.slice(b0, b1);
    const issues = [
      ...new Set([
        ...ar.issues,
        ...br.issues,
        ...(entry.ambiguous ? ["Logical content pairing is ambiguous."] : []),
      ]),
    ];
    let quality: LocalizationQuality =
      type === "EQUAL"
        ? "unavailable"
        : ar.quality === "unavailable" || br.quality === "unavailable"
          ? "unavailable"
          : ar.quality === "aligned" || br.quality === "aligned"
            ? "aligned"
            : "exact";
    if (
      (type !== "EQUAL" && !a.map.length && entry.originalIds.length) ||
      (type !== "EQUAL" && !b.map.length && entry.revisedIds.length)
    ) {
      issues.push(
        "Source offset map is unavailable in this archive. Re-run comparison for localized evidence.",
      );
      quality = "unavailable";
    }
    const only = (t: string) => meaningfulTokens(t).map((t) => t.key);
    const changed = only(originalText || revisedText);
    if (type !== "EQUAL" && changed.length === 1) {
      const key = changed[0],
        left = only(a.text),
        right = only(b.text);
      if (
        left.filter((t) => t === key).length > 1 &&
        right.filter((t) => t === key).length > 1 &&
        [...new Set([...left, ...right])].length === 1
      ) {
        issues.push(
          "Indistinguishable repeated occurrences have no unique context; candidate position is unresolved.",
        );
        ar.regions = [];
        br.regions = [];
        quality = "unavailable";
      }
    }
    operations.push({
      id: `diff-${fingerprint(`${entry.id}:${type}:${a0}:${a1}:${b0}:${b1}`).slice(0, 24)}`,
      alignmentId: entry.id,
      type,
      originalText,
      revisedText,
      originalOffsets: { start: a0, end: a1 },
      revisedOffsets: { start: b0, end: b1 },
      originalSources: ar.refs,
      revisedSources: br.refs,
      originalRegions: ar.regions,
      revisedRegions: br.regions,
      originalPages: ar.pages.length ? ar.pages : entry.originalPages,
      revisedPages: br.pages.length ? br.pages : entry.revisedPages,
      localizationQuality: quality,
      localizationConfidence: Math.min(ar.confidence, br.confidence),
      ocrUncertainty: issues,
      reviewStatus:
        type !== "EQUAL" && (issues.length || quality === "unavailable")
          ? "NEEDS_REVIEW"
          : "pending",
    });
  };
  const refine = (a0: number, a1: number, b0: number, b1: number) => {
    const ag = graphemes(a.text.slice(a0, a1)).filter((g) => g.text.trim()),
      bg = graphemes(b.text.slice(b0, b1)).filter((g) => g.text.trim()),
      diff = diffArrays(
        ag.map((g) => g.key),
        bg.map((g) => g.key),
        { timeout: 1000 },
      );
    if (!diff) {
      add("REPLACE", a0, a1, b0, b1);
      return;
    }
    let ai = 0,
      bi = 0,
      pa = -1,
      pb = -1;
    const flush = () => {
      if (pa < 0) return;
      const as = ag[pa]?.start ?? a1 - a0,
        ae = ai > pa ? ag[ai - 1].end : as,
        bs = bg[pb]?.start ?? b1 - b0,
        be = bi > pb ? bg[bi - 1].end : bs;
      add(
        ai > pa ? (bi > pb ? "REPLACE" : "DELETE") : "INSERT",
        a0 + as,
        a0 + ae,
        b0 + bs,
        b0 + be,
      );
      pa = pb = -1;
    };
    for (const c of diff) {
      const count = c.count ?? c.value.length;
      if (c.added || c.removed) {
        if (pa < 0) {
          pa = ai;
          pb = bi;
        }
        if (c.removed) ai += count;
        else bi += count;
      } else {
        flush();
        if (count)
          add(
            "EQUAL",
            a0 + ag[ai].start,
            a0 + ag[ai + count - 1].end,
            b0 + bg[bi].start,
            b0 + bg[bi + count - 1].end,
          );
        ai += count;
        bi += count;
      }
    }
    flush();
  };
  const compareWords = (
    aStart: number,
    aEnd: number,
    bStart: number,
    bEnd: number,
  ) => {
    const at = meaningfulTokens(a.text.slice(aStart, aEnd)).map((t) => ({
        ...t,
        start: t.start + aStart,
        end: t.end + aStart,
      })),
      bt = meaningfulTokens(b.text.slice(bStart, bEnd)).map((t) => ({
        ...t,
        start: t.start + bStart,
        end: t.end + bStart,
      }));
    const changes = diffArrays(
      at.map((t) => t.key),
      bt.map((t) => t.key),
      { timeout: 2000 },
    );
    if (!changes) {
      add(
        aEnd > aStart ? (bEnd > bStart ? "REPLACE" : "DELETE") : "INSERT",
        aStart,
        aEnd,
        bStart,
        bEnd,
      );
      return;
    }
    let ai = 0,
      bi = 0,
      pa = -1,
      pb = -1;
    const flush = () => {
      if (pa < 0) return;
      const a0 = at[pa]?.start ?? aEnd,
        a1 = ai > pa ? at[ai - 1].end : a0,
        b0 = bt[pb]?.start ?? bEnd,
        b1 = bi > pb ? bt[bi - 1].end : b0;
      const left = at.slice(pa, ai),
        right = bt.slice(pb, bi);
      if (!left.length || !right.length || left.length * right.length > 20000) {
        refine(a0, a1, b0, b1);
      } else {
        // Pair like token categories before character refinement. A removed word
        // beside a changed number must not become one misleading replacement.
        const category = (t: Token) =>
          /^\p{N}/u.test(t.key)
            ? "number"
            : /\p{L}/u.test(t.key)
              ? "word"
              : "punctuation";
        const width = right.length + 1;
        const costs = new Float64Array((left.length + 1) * width);
        const trace = new Uint8Array(costs.length);
        for (let i = 1; i <= left.length; i++) {
          costs[i * width] = i;
          trace[i * width] = 1;
        }
        for (let j = 1; j <= right.length; j++) {
          costs[j] = j;
          trace[j] = 2;
        }
        for (let i = 1; i <= left.length; i++)
          for (let j = 1; j <= right.length; j++) {
            const k = i * width + j;
            const pair =
              costs[k - width - 1] +
              (category(left[i - 1]) === category(right[j - 1]) ? 0.6 : 2.1);
            const del = costs[k - width] + 1,
              ins = costs[k - 1] + 1;
            costs[k] = Math.min(pair, del, ins);
            trace[k] = pair <= del && pair <= ins ? 0 : del <= ins ? 1 : 2;
          }
        const steps: { x: number; y: number; kind: number }[] = [];
        let x = left.length,
          y = right.length;
        while (x || y) {
          const kind = trace[x * width + y];
          steps.push({ x, y, kind });
          if (kind !== 2) x--;
          if (kind !== 1) y--;
        }
        const ordered = steps.reverse();
        for (let index = 0; index < ordered.length; index++) {
          const step = ordered[index];
          const l = left[step.x - 1],
            r = right[step.y - 1];
          const ls = left[step.x]?.start ?? a1,
            rs = right[step.y]?.start ?? b1;
          if (step.kind === 1) {
            let end = l.end;
            while (ordered[index + 1]?.kind === 1)
              end = left[ordered[++index].x - 1].end;
            add("DELETE", l.start, end, rs, rs);
          } else if (step.kind === 2) {
            let end = r.end;
            while (ordered[index + 1]?.kind === 2)
              end = right[ordered[++index].y - 1].end;
            add("INSERT", ls, ls, r.start, end);
          } else refine(l.start, l.end, r.start, r.end);
        }
      }
      pa = pb = -1;
    };
    for (const c of changes) {
      const count = c.count ?? c.value.length;
      if (c.added || c.removed) {
        if (pa < 0) {
          pa = ai;
          pb = bi;
        }
        if (c.removed) ai += count;
        else bi += count;
      } else {
        flush();
        if (count)
          add(
            "EQUAL",
            at[ai].start,
            at[ai + count - 1].end,
            bt[bi].start,
            bt[bi + count - 1].end,
          );
        ai += count;
        bi += count;
      }
    }
    flush();
  };
  let aCursor = 0,
    bCursor = 0;
  entry.sentences = sentenceBlocks(a.text, b.text, (text) =>
    JSON.stringify(meaningfulTokens(text).map((t) => t.key)),
  ).map((pair, index) => {
    const a0 = pair.original?.start ?? aCursor,
      a1 = pair.original?.end ?? a0,
      b0 = pair.revised?.start ?? bCursor,
      b1 = pair.revised?.end ?? b0;
    const first = operations.length;
    if (pair.type === "EQUAL") add("EQUAL", a0, a1, b0, b1);
    else compareWords(a0, a1, b0, b1);
    aCursor = a1;
    bCursor = b1;
    return {
      ...pair,
      id: `${entry.id}:sentence:${index}`,
      operationIds: operations.slice(first).map((o) => o.id),
    };
  });
  return operations;
}
