import type { PageInfo, PageMatch, Status } from "../../types";
import type { ContentComparison, VisualAssessment } from "./types";
export function assessVisual(
  a: PageInfo[],
  b: PageInfo[],
  matches: PageMatch[],
): VisualAssessment {
  const unresolvedPages: VisualAssessment["unresolvedPages"] = [];
  for (const m of matches)
    if (m.ambiguous || !m.original || !m.revised) {
      if (m.original)
        unresolvedPages.push({
          side: "original",
          page: m.original,
          reason:
            "Full-page mapping is ambiguous/unpaired. Images, diagrams, signatures and other non-text regions require inspection.",
        });
      if (m.revised)
        unresolvedPages.push({
          side: "revised",
          page: m.revised,
          reason:
            "Full-page mapping is ambiguous/unpaired. Images, diagrams, signatures and other non-text regions require inspection.",
        });
    }
  const annotationKey = (p: PageInfo) =>
      p.annotationFingerprint ?? String(p.annotations),
    annotationChanged =
      JSON.stringify(a.filter((p) => p.annotations > 0).map(annotationKey)) !==
      JSON.stringify(b.filter((p) => p.annotations > 0).map(annotationKey));
  const changedPagePairs = matches.filter(
    (m) => m.visual && (m.visual.exactPixels > 0 || m.visual.dimensionsDiffer),
  ).length;
  const movedPagePairs = matches.filter((m) => m.moved).length;
  return {
    status: unresolvedPages.length
      ? "INCONCLUSIVE"
      : changedPagePairs || annotationChanged || movedPagePairs
        ? "CHANGED"
        : "UNCHANGED",
    changedPagePairs,
    movedPagePairs,
    ambiguousPagePairs: matches.filter((m) => m.ambiguous).length,
    unpairedPages: matches.filter((m) => !m.original || !m.revised).length,
    annotationChanged,
    unresolvedPages,
    scope:
      "Annotation-disabled full-page raster diagnostics plus content-linked source-region inspection. Unmapped non-text visual evidence is unresolved.",
  };
}
export function comparisonStatus(
  logical: ContentComparison,
  visual: VisualAssessment,
  basis: "logical" | "visual",
): Status {
  if (basis === "visual")
    return visual.status === "CHANGED"
      ? "CONTENT_DIFFERENCES_DETECTED"
      : visual.status === "UNCHANGED"
        ? "VISUALLY_IDENTICAL"
        : "INCONCLUSIVE";
  return logical.summary.status === "CHANGED"
    ? "CONTENT_DIFFERENCES_DETECTED"
    : logical.summary.status === "INCONCLUSIVE"
      ? "INCONCLUSIVE"
      : visual.status === "UNCHANGED"
        ? "VISUALLY_IDENTICAL"
        : "NO_CONTENT_DIFFERENCES_DETECTED";
}
