import { similarity, usableText } from "../text/diff";
import type { PageInfo, PageMatch, Settings } from "../../types";
export function pageSimilarity(a: PageInfo, b: PageInfo): number {
  if (
    a.fingerprint === b.fingerprint &&
    a.width === b.width &&
    a.height === b.height
  )
    return 1;
  const text = usableText(a.text) && usableText(b.text);
  let same = 0;
  const n = Math.min(a.perceptualHash.length, b.perceptualHash.length);
  for (let i = 0; i < n; i++)
    if (a.perceptualHash[i] === b.perceptualHash[i]) same++;
  const visual = n ? same / n : 0,
    dimension =
      ((Math.min(a.width, b.width) / Math.max(a.width, b.width)) *
        Math.min(a.height, b.height)) /
      Math.max(a.height, b.height);
  return text
    ? 0.62 * similarity(a.text, b.text) + 0.3 * visual + 0.08 * dimension
    : 0.9 * visual + 0.1 * dimension;
}
export function matchPages(
  a: PageInfo[],
  b: PageInfo[],
  s: Settings,
): PageMatch[] {
  const n = a.length,
    m = b.length,
    w = m + 1,
    dp = new Float32Array((n + 1) * w),
    directions = new Uint8Array(dp.length),
    scores = a.map((x) => b.map((y) => pageSimilarity(x, y)));
  const gap = -0.22;
  for (let i = 1; i <= n; i++) {
    dp[i * w] = i * gap;
    directions[i * w] = 1;
  }
  for (let j = 1; j <= m; j++) {
    dp[j] = j * gap;
    directions[j] = 2;
  }
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const score = scores[i - 1][j - 1];
      const pair =
        dp[(i - 1) * w + j - 1] +
        (score >= s.matchThreshold ? score - 0.35 : -2);
      const remove = dp[(i - 1) * w + j] + gap,
        add = dp[i * w + j - 1] + gap;
      const k = i * w + j,
        best = Math.max(pair, remove, add);
      directions[k] = best === pair ? 0 : best === remove ? 1 : 2;
      dp[k] = best;
    }
  const pairs: { i: number; j: number; moved: boolean }[] = [],
    ua = new Set<number>(),
    ub = new Set<number>();
  let i = n,
    j = m;
  while (i || j) {
    const d = directions[i * w + j];
    if (!d && i && j) {
      pairs.push({ i: --i, j: --j, moved: false });
    } else if (d === 1 && i) ua.add(--i);
    else ub.add(--j);
  }
  // Recover moved pages after sequence alignment, rather than shifting every page after an insertion.
  const candidates = Array.from(ua)
    .flatMap((x) =>
      Array.from(ub).map((y) => ({ i: x, j: y, score: scores[x][y] })),
    )
    .sort((x, y) => y.score - x.score);
  for (const c of candidates)
    if (
      c.score >= Math.max(s.matchThreshold, 0.78) &&
      ua.has(c.i) &&
      ub.has(c.j)
    ) {
      pairs.push({ ...c, moved: true });
      ua.delete(c.i);
      ub.delete(c.j);
    }
  const result: PageMatch[] = pairs.map((p) => {
    const confidence = scores[p.i][p.j],
      alternatives = [
        ...scores[p.i].filter((_, k) => k !== p.j),
        ...scores.filter((_, k) => k !== p.i).map((row) => row[p.j]),
      ];
    const ambiguous = alternatives.some(
      (v) => v >= confidence - s.ambiguityMargin,
    );
    return {
      id: `p-${p.i + 1}-${p.j + 1}`,
      original: p.i + 1,
      revised: p.j + 1,
      type: p.moved
        ? "MOVED"
        : a[p.i].fingerprint === b[p.j].fingerprint
          ? "UNCHANGED"
          : "MODIFIED",
      confidence,
      ambiguous,
      moved: p.moved,
    };
  });
  for (const x of ua)
    result.push({
      id: `p-${x + 1}-none`,
      original: x + 1,
      revised: null,
      type: "REMOVED",
      confidence: 1,
      ambiguous: false,
      moved: false,
    });
  for (const y of ub)
    result.push({
      id: `p-none-${y + 1}`,
      original: null,
      revised: y + 1,
      type: "ADDED",
      confidence: 1,
      ambiguous: false,
      moved: false,
    });
  return result.sort(
    (x, y) =>
      (x.revised ?? (x.original ?? 0) + 0.5) -
      (y.revised ?? (y.original ?? 0) + 0.5),
  );
}
