import { diffArrays, diffChars } from "diff";
import type { Clause, Finding, PageInfo } from "../../types";
import { similarity, words } from "../text/diff";
import { analyzeRequirement } from "../rules/analyze";
import { reconstructDocument } from "./reconstruct";
import { localizedDifferences, sameTokens } from "../localization/differences";
import { fingerprint, joinFlow, normalizeFlow, TEXT_POLICY } from "./normalize";
import {
  sourcesFor,
  textFor,
  type ContentAlignment,
  type ContentComparison,
  type LogicalDocument,
  type LogicalNode,
  type ValueDifference,
} from "./types";

const combined = (d: LogicalDocument, ids: string[]) =>
  normalizeFlow(
    ids.reduce((s, id) => joinFlow(s, d.nodes[id].normalizedText), ""),
  );
const values = (a: string[], b: string[]): ValueDifference => ({
  original: a,
  revised: b,
  changes: diffArrays(a, b).map((c) => ({ ...c, value: c.value.join(" ") })),
});
const tokens = (s: string, re: RegExp) => s.match(re) ?? [];
export function fineDifferences(
  a: string,
  b: string,
  x: LogicalNode[],
  y: LogicalNode[],
) {
  // Bound pathological OCR output; truncation is explicit and makes the alignment unresolved.
  const complete = a.length + b.length <= 60000,
    aa = a.slice(0, 30000),
    bb = b.slice(0, 30000);
  const number = /[+−-]?[0-9๐-๙]+(?:[.,][0-9๐-๙]+)*(?:\s*[%‰])?/g;
  const unit =
    /\b(?:GHz|MHz|kHz|Hz|TB|GB|MB|KB|Gbps|Mbps|mm|cm|km|m²|m³|kg|mg|kW|kVA|V|W|A|dB|dpi|rpm|ms|s|°C)\b|มิลลิเมตร|เซนติเมตร|กิโลเมตร|เมตร|กิโลกรัม|วัตต์|โวลต์|ลิตร/gi;
  const wording =
    /must|shall|should|may|at least|at most|not less than|not more than|minimum|maximum|ต้อง|ไม่น้อยกว่า|ไม่เกิน|อย่างน้อย|ห้าม|ควร|สามารถ/gi;
  const characters = diffChars(aa, bb, { timeout: 1000 }),
    segmented = diffArrays(words(aa), words(bb), { timeout: 1000 });
  return {
    characters: characters ?? [],
    words: (segmented ?? []).map((c) => ({ ...c, value: c.value.join("") })),
    numbers: values(tokens(a, number), tokens(b, number)),
    units: values(tokens(a, unit), tokens(b, unit)),
    wording: values(tokens(a, wording), tokens(b, wording)),
    identifiers: {
      original: x.flatMap((n) =>
        n.clauseIdentifier ? [n.clauseIdentifier] : [],
      ),
      revised: y.flatMap((n) =>
        n.clauseIdentifier ? [n.clauseIdentifier] : [],
      ),
    },
    complete: complete && !!characters && !!segmented,
  };
}
function lis(pairs: { i: number; j: number }[]) {
  const tails: number[] = [],
    prev = pairs.map(() => -1);
  pairs.forEach((p, i) => {
    let lo = 0,
      hi = tails.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (pairs[tails[m]].j < p.j) lo = m + 1;
      else hi = m;
    }
    prev[i] = lo ? tails[lo - 1] : -1;
    tails[lo] = i;
  });
  const out = new Set<number>();
  let k = tails.at(-1) ?? -1;
  while (k >= 0) {
    out.add(k);
    k = prev[k];
  }
  return out;
}
function context(a: LogicalNode, b: LogicalNode) {
  return (
    (a.scope === b.scope ? 0.05 : 0) +
    (a.canonicalIdentifier && a.canonicalIdentifier === b.canonicalIdentifier
      ? 0.04
      : 0)
  );
}
export function alignDocuments(
  original: LogicalDocument,
  revised: LogicalDocument,
): ContentComparison {
  const a = original.unitIds,
    b = revised.unitIds,
    usedA = new Set<string>(),
    usedB = new Set<string>(),
    alignments: ContentAlignment[] = [],
    limitations: string[] = [];
  const neighborContext = (x: string, y: string) => {
    const ai = a.indexOf(x),
      bi = b.indexOf(y);
    let score = context(original.nodes[x], revised.nodes[y]);
    for (const offset of [-1, 1])
      if (
        a[ai + offset] &&
        b[bi + offset] &&
        original.nodes[a[ai + offset]].fingerprint ===
          revised.nodes[b[bi + offset]].fingerprint
      )
        score += 0.03;
    return score;
  };
  const node = (d: LogicalDocument, ids: string[]) =>
    ids.map((id) => d.nodes[id]);
  const create = (
    ai: string[],
    bi: string[],
    method: ContentAlignment["method"],
    score: number,
    ambiguous = false,
  ) => {
    const x = node(original, ai),
      y = node(revised, bi),
      at = combined(original, ai),
      bt = combined(revised, bi),
      eq = at === bt || sameTokens(at, bt);
    const originalPages = [...new Set(x.flatMap((n) => n.pages))],
      revisedPages = [...new Set(y.flatMap((n) => n.pages))];
    const reasons = [...new Set([...x, ...y].flatMap((n) => n.issues))];
    const uncertainSource = (d: LogicalDocument, ns: LogicalNode[]) =>
      ns.some((n) =>
        n.pages.some((p) => d.coverage.uncertainPages.includes(p)),
      );
    if (uncertainSource(original, x) || uncertainSource(revised, y))
      reasons.push(
        "OCR confidence, dropped regions or experimental engine requires source verification.",
      );
    if (
      (!ai.length || !bi.length) &&
      (original.coverage.missingPages.length ||
        revised.coverage.missingPages.length ||
        (!ai.length && original.coverage.uncertainPages.length) ||
        (!bi.length && revised.coverage.uncertainPages.length))
    )
      reasons.push(
        "Unmatched content may be caused by incomplete text coverage.",
      );
    if (ambiguous)
      reasons.push(
        "Multiple plausible content matches; selected mapping is provisional.",
      );
    const diffs = fineDifferences(at, bt, x, y);
    if (!diffs.complete)
      reasons.push("Fine diff exceeded the safe text size limit.");
    const structuralChanges: ContentAlignment["structuralChanges"] = [];
    if (ai.length && bi.length) {
      if (
        JSON.stringify(diffs.identifiers.original) !==
        JSON.stringify(diffs.identifiers.revised)
      )
        structuralChanges.push("RENUMBERED");
      if (
        JSON.stringify(originalPages) !== JSON.stringify(revisedPages) ||
        ai.length !== bi.length ||
        x.reduce((s, n) => s + n.spanIds.length, 0) !==
          y.reduce((s, n) => s + n.spanIds.length, 0)
      )
        structuralChanges.push("REFLOWED");
      const ar = sourcesFor(original, ai),
        br = sourcesFor(revised, bi),
        ab = ar.find((r) => r.box)?.box,
        bb = br.find((r) => r.box)?.box;
      if (
        ab &&
        bb &&
        (Math.abs(ab.height - bb.height) > 1 || Math.abs(ab.x - bb.x) > 3)
      )
        structuralChanges.push("FORMATTING_CHANGED");
    }
    const needsReview = reasons.length > 0;
    const contentChange = ambiguous
      ? "NEEDS_REVIEW"
      : needsReview && !eq
        ? "POSSIBLE_CHANGE"
        : !ai.length
          ? "ADDED"
          : !bi.length
            ? "REMOVED"
            : eq
              ? "UNCHANGED"
              : "MODIFIED";
    const entry: ContentAlignment = {
      id: `alignment-${fingerprint(ai.join("|") + "->" + bi.join("|")).slice(0, 20)}`,
      originalIds: ai,
      revisedIds: bi,
      contentChange,
      structuralChanges,
      topology:
        !ai.length || !bi.length
          ? "unmatched"
          : ai.length === 1
            ? bi.length === 1
              ? "one-to-one"
              : "one-to-many"
            : bi.length === 1
              ? "many-to-one"
              : "many-to-many",
      method,
      score: Math.min(1, score),
      ambiguous,
      needsReview,
      reasons,
      originalPages,
      revisedPages,
      diffs,
    };
    alignments.push(entry);
    ai.forEach((id) => usedA.add(id));
    bi.forEach((id) => usedB.add(id));
    return entry;
  };
  const index = (d: LogicalDocument, scoped = false) => {
    const m = new Map<string, string[]>();
    for (const id of d.unitIds) {
      const n = d.nodes[id],
        k = (scoped ? n.scope + "|" : "") + n.fingerprint;
      if (!n.normalizedText) continue;
      const list = m.get(k) ?? [];
      list.push(id);
      m.set(k, list);
    }
    return m;
  };
  // Distinctive exact anchors first; repeated boilerplate can anchor only within its hierarchy.
  for (const scoped of [false, true]) {
    const ix = index(original, scoped),
      iy = index(revised, scoped);
    for (const [k, ids] of ix) {
      const targets = iy.get(k);
      if (
        ids.length === 1 &&
        targets?.length === 1 &&
        !usedA.has(ids[0]) &&
        !usedB.has(targets[0])
      )
        create(ids, targets, "exact-anchor", 1);
    }
  }
  // Distinctive revised prose may have a new clause number and may cross an
  // exact anchor. Recover mutual best content matches before sequence gaps
  // can consume them through a coincidentally unchanged number. Repeated or
  // near-tied wording stays with the existing provisional sequence matcher.
  const remainingA = a.filter((id) => !usedA.has(id)),
    remainingB = b.filter((id) => !usedB.has(id));
  if (remainingA.length * remainingB.length <= 2500000) {
    const ranks = (
      doc: LogicalDocument,
      id: string,
      other: LogicalDocument,
      ids: string[],
    ) =>
      ids
        .map((target) => ({
          id: target,
          score: similarity(
            doc.nodes[id].normalizedText,
            other.nodes[target].normalizedText,
          ),
        }))
        .sort((x, y) => y.score - x.score);
    const forward = new Map(
        remainingA.map((id) => [id, ranks(original, id, revised, remainingB)]),
      ),
      reverse = new Map(
        remainingB.map((id) => [id, ranks(revised, id, original, remainingA)]),
      );
    for (const [x, ranked] of forward) {
      const best = ranked[0],
        back = best && reverse.get(best.id);
      if (
        best?.score >= 0.55 &&
        best.score - (ranked[1]?.score ?? 0) >= 0.12 &&
        back?.[0]?.id === x &&
        back[0].score - (back[1]?.score ?? 0) >= 0.12 &&
        !usedA.has(x) &&
        !usedB.has(best.id) &&
        alignments.some((e) => {
          const ai = a.indexOf(x),
            bi = b.indexOf(best.id),
            anchorA = a.indexOf(e.originalIds[0]),
            anchorB = b.indexOf(e.revisedIds[0]);
          return (
            (ai < anchorA && bi > anchorB) || (ai > anchorA && bi < anchorB)
          );
        })
      )
        create([x], [best.id], "global-recovery", best.score);
    }
  }
  const anchors = alignments
      .map((e) => ({
        i: a.indexOf(e.originalIds[0]),
        j: b.indexOf(e.revisedIds[0]),
        entry: e,
      }))
      .sort((x, y) => x.i - y.i),
    ordered = lis(anchors);
  anchors.forEach((p, k) => {
    if (!ordered.has(k)) p.entry.structuralChanges.push("MOVED");
  });
  const sequence = anchors.filter((_, k) => ordered.has(k));
  const boundaries = [
    { i: -1, j: -1 },
    ...sequence,
    { i: a.length, j: b.length },
  ];
  function alignGap(aa: string[], bb: string[]) {
    if (!aa.length || !bb.length) return;
    const clauseKey = (node: LogicalNode) =>
      node.canonicalIdentifier
        ? `${node.scope}|${node.canonicalIdentifier}`
        : null;
    const scopedCounts = (doc: LogicalDocument, ids: string[]) => {
      const counts = new Map<string, number>();
      for (const id of ids) {
        const key = clauseKey(doc.nodes[id]);
        if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return counts;
    };
    const ac = scopedCounts(original, aa),
      bc = scopedCounts(revised, bb);
    const sameClause = (x: string[], y: string[]) => {
      if (x.length !== 1 || y.length !== 1) return false;
      const key = clauseKey(original.nodes[x[0]]);
      return (
        !!key &&
        key === clauseKey(revised.nodes[y[0]]) &&
        ac.get(key) === 1 &&
        bc.get(key) === 1
      );
    };
    const n = aa.length,
      m = bb.length,
      band = Math.max(32, Math.abs(n - m) + 12),
      bounded = n * m > 180000;
    if (bounded)
      limitations.push(
        `Banded sequence alignment used for a ${n} × ${m} gap; distant candidates remain available to global recovery.`,
      );
    const costs = new Map<number, number>(),
      trace = new Map<number, [number, number]>(),
      key = (i: number, j: number) => i * (m + 1) + j;
    costs.set(0, 0);
    const get = (i: number, j: number) => costs.get(key(i, j)) ?? Infinity;
    for (let i = 0; i <= n; i++) {
      const center = n ? (i * m) / n : 0;
      for (
        let j = bounded ? Math.max(0, Math.floor(center - band)) : 0;
        j <= (bounded ? Math.min(m, Math.ceil(center + band)) : m);
        j++
      ) {
        if (!i && !j) continue;
        let best = Infinity,
          step: [number, number] = [0, 0];
        if (i && get(i - 1, j) + 0.66 < best) {
          best = get(i - 1, j) + 0.66;
          step = [1, 0];
        }
        if (j && get(i, j - 1) + 0.66 < best) {
          best = get(i, j - 1) + 0.66;
          step = [0, 1];
        }
        for (let u = 1; u <= Math.min(3, i); u++)
          for (let v = 1; v <= Math.min(3, j); v++) {
            const xs = aa.slice(i - u, i),
              ys = bb.slice(j - v, j),
              x = combined(original, xs),
              y = combined(revised, ys),
              sim = similarity(x, y),
              eq = x === y;
            if (
              (u > 1 || v > 1) &&
              !eq &&
              (sim < 0.91 ||
                x.length / y.length < 0.72 ||
                x.length / y.length > 1.4)
            )
              continue;
            const identifierMatch = sameClause(xs, ys);
            if (!eq && sim < 0.48 && !identifierMatch) continue;
            const cost =
              get(i - u, j - v) +
              (1 - (identifierMatch ? Math.max(sim, 0.6) : sim)) * 1.5 +
              0.1 * (u + v - 2) -
              neighborContext(xs[0], ys[0]);
            if (cost < best) {
              best = cost;
              step = [u, v];
            }
          }
        if (Number.isFinite(best)) {
          costs.set(key(i, j), best);
          trace.set(key(i, j), step);
        }
      }
    }
    const groups: { x: string[]; y: string[] }[] = [];
    let i = n,
      j = m;
    while (i || j) {
      const step = trace.get(key(i, j));
      if (!step) break;
      const [u, v] = step;
      if (u && v) groups.push({ x: aa.slice(i - u, i), y: bb.slice(j - v, j) });
      i -= u;
      j -= v;
    }
    for (const { x, y } of groups.reverse()) {
      const score = similarity(combined(original, x), combined(revised, y));
      // Short, substantially rewritten clauses can retain their scoped ID.
      // Keep that correspondence reviewable rather than inventing deletion/addition.
      let ambiguous = score < 0.48 && sameClause(x, y);
      if (x.length === 1 && y.length === 1) {
        const target = original.nodes[x[0]],
          chosenScore = score + neighborContext(x[0], y[0]);
        ambiguous = b.some(
          (id) =>
            id !== y[0] &&
            !usedB.has(id) &&
            similarity(
              target.normalizedText,
              revised.nodes[id].normalizedText,
            ) +
              neighborContext(x[0], id) >=
              chosenScore - 0.025,
        );
      }
      if (x.length === 1 && y.length === 1)
        ambiguous ||= a.some(
          (id) =>
            id !== x[0] &&
            !usedA.has(id) &&
            similarity(
              original.nodes[id].normalizedText,
              revised.nodes[y[0]].normalizedText,
            ) +
              neighborContext(id, y[0]) >=
              similarity(
                original.nodes[x[0]].normalizedText,
                revised.nodes[y[0]].normalizedText,
              ) +
                neighborContext(x[0], y[0]) -
                0.025,
        );
      create(
        x,
        y,
        "sequence",
        score,
        ambiguous ||
          ((x.length > 1 || y.length > 1) &&
            combined(original, x) !== combined(revised, y)),
      );
    }
  }
  for (let k = 1; k < boundaries.length; k++) {
    const prev = boundaries[k - 1],
      next = boundaries[k];
    alignGap(
      a.slice(prev.i + 1, next.i).filter((id) => !usedA.has(id)),
      b.slice(prev.j + 1, next.j).filter((id) => !usedB.has(id)),
    );
  }
  // Global recovery has no page-distance restriction. Similarity selects candidates, never proves equality.
  const candidates: {
    x: string;
    y: string;
    score: number;
    ambiguous: boolean;
  }[] = [];
  for (const x of a.filter((id) => !usedA.has(id))) {
    const ranked = b
      .filter((id) => !usedB.has(id))
      .map((y) => ({
        y,
        raw: similarity(
          original.nodes[x].normalizedText,
          revised.nodes[y].normalizedText,
        ),
        score:
          similarity(
            original.nodes[x].normalizedText,
            revised.nodes[y].normalizedText,
          ) + neighborContext(x, y),
      }))
      .sort((x, y) => y.score - x.score);
    if (ranked[0]?.raw >= 0.78)
      candidates.push({
        x,
        y: ranked[0].y,
        score: ranked[0].raw,
        ambiguous: !!ranked[1] && ranked[0].score - ranked[1].score < 0.04,
      });
  }
  for (const c of candidates.sort((x, y) => y.score - x.score))
    if (!usedA.has(c.x) && !usedB.has(c.y)) {
      const e = create([c.x], [c.y], "global-recovery", c.score, c.ambiguous);
      e.structuralChanges.push("MOVED");
    }
  a.filter((id) => !usedA.has(id)).forEach((id) =>
    create([id], [], "unmatched", 1),
  );
  b.filter((id) => !usedB.has(id)).forEach((id) =>
    create([], [id], "unmatched", 1),
  );
  alignments.sort(
    (x, y) =>
      (x.originalIds.length
        ? a.indexOf(x.originalIds[0])
        : b.indexOf(x.revisedIds[0]) + 0.5) -
      (y.originalIds.length
        ? a.indexOf(y.originalIds[0])
        : b.indexOf(y.revisedIds[0]) + 0.5),
  );
  const clause = (d: LogicalDocument, ids: string[]): Clause | null => {
    if (!ids.length) return null;
    const ns = node(d, ids),
      refs = sourcesFor(d, ids);
    return {
      id: ns.map((n) => n.clauseIdentifier ?? "paragraph").join(" + "),
      logicalId: ids.join("|"),
      sourceRefs: refs,
      parent: ns[0].scope,
      title: ns[0].normalizedText.slice(0, 140),
      content: combined(d, ids),
      pages: [...new Set(refs.map((r) => r.page))],
      confidence: Math.min(...ns.map((n) => n.confidence ?? 100)),
      boxes: refs.flatMap((r) => (r.box ? [r.box] : [])),
    };
  };
  const findings: Finding[] = alignments.map((e) => {
    const x = clause(original, e.originalIds),
      y = clause(revised, e.revisedIds),
      info = analyzeRequirement(x?.content ?? "", y?.content ?? "");
    return {
      id: e.id,
      alignmentId: e.id,
      original: x,
      revised: y,
      type:
        e.contentChange === "UNCHANGED"
          ? (e.structuralChanges.find(
              (s) => s === "MOVED" || s === "RENUMBERED",
            ) ?? "UNCHANGED")
          : e.contentChange,
      contentChange: e.contentChange,
      structuralChanges: e.structuralChanges,
      ...info,
      ...(e.contentChange === "UNCHANGED"
        ? {
            severity: "Informational" as const,
            rule: "LOGICAL-EXACT: conservative normalized content is equal",
            impact: "Source pagination and layout are reported independently.",
          }
        : {}),
      confidence: e.score,
      review: "pending",
      notes: "",
      selected: true,
    };
  });
  const count = (s: ContentAlignment["contentChange"]) =>
      alignments.filter((e) => e.contentChange === s).length,
    uncertain = alignments.filter((e) => e.needsReview).length,
    complete =
      !original.coverage.missingPages.length &&
      !revised.coverage.missingPages.length;
  const confirmed = count("MODIFIED") + count("ADDED") + count("REMOVED");
  const emptyScope = !a.length && !b.length;
  return {
    original,
    revised,
    alignments,
    findings,
    summary: {
      status: emptyScope
        ? "INCONCLUSIVE"
        : confirmed
          ? "CHANGED"
          : uncertain || !complete
            ? "INCONCLUSIVE"
            : "UNCHANGED",
      unchanged: count("UNCHANGED"),
      modified: count("MODIFIED"),
      added: count("ADDED"),
      removed: count("REMOVED"),
      reflowed: alignments.filter((e) =>
        e.structuralChanges.includes("REFLOWED"),
      ).length,
      moved: alignments.filter((e) => e.structuralChanges.includes("MOVED"))
        .length,
      renumbered: alignments.filter((e) =>
        e.structuralChanges.includes("RENUMBERED"),
      ).length,
      uncertain,
      complete,
    },
    limitations: [
      ...new Set(limitations),
      ...original.issues,
      ...revised.issues,
      "Split/merge search is bounded to three adjacent logical units per side. Unmatched and ambiguous units remain reviewable.",
    ],
  };
}
export const compareLogical = (
  a: PageInfo[],
  b: PageInfo[],
  minimumConfidence = 75,
) => {
  const start = performance.now();
  const result = alignDocuments(
    reconstructDocument(a, "original", minimumConfidence),
    reconstructDocument(b, "revised", minimumConfidence),
  );
  for (const entry of result.alignments)
    entry.operations = localizedDifferences(
      result.original,
      result.revised,
      entry,
      a,
      b,
    );
  return {
    ...result,
    textPolicy: TEXT_POLICY,
    durationMs: performance.now() - start,
  };
};
export { textFor };
