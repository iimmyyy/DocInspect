import type { Finding, PageInfo, TextBox, TextChange } from "../../types";
export type NodeKind = "document" | "section" | "clause" | "paragraph" | "span";
export type LogicalChange =
  | "UNCHANGED"
  | "ADDED"
  | "REMOVED"
  | "MODIFIED"
  | "POSSIBLE_CHANGE"
  | "NEEDS_REVIEW";
export type StructuralChange =
  | "RENUMBERED"
  | "MOVED"
  | "REFLOWED"
  | "FORMATTING_CHANGED"
  | "ANNOTATION_CHANGED";
export interface SourceReference {
  page: number;
  box: TextBox | null;
  rawText: string;
  confidence: number | null;
  source: PageInfo["textSource"];
  spanId: string;
  offsetStart: number;
  offsetEnd: number;
}
export interface LogicalNode {
  textMap?: import("../localization/types").TextSourceSlice[];
  id: string;
  kind: NodeKind;
  parentId: string | null;
  sectionId: string;
  clauseIdentifier: string | null;
  canonicalIdentifier: string | null;
  scope: string;
  rawText: string;
  normalizedText: string;
  fingerprint: string;
  order: number;
  children: string[];
  spanIds: string[];
  pages: number[];
  sourceRefs: SourceReference[];
  confidence: number | null;
  issues: string[];
  table: boolean;
}
export interface ExcludedRegion {
  spanId: string;
  page: number;
  reason: string;
  rule: string;
  rawText: string;
  box: TextBox | null;
}
export interface LogicalDocument {
  id: string;
  rootId: string;
  nodes: Record<string, LogicalNode>;
  unitIds: string[];
  sectionIds: string[];
  rawText: string;
  normalizedText: string;
  excludedRegions: ExcludedRegion[];
  coverage: {
    totalPages: number;
    usablePages: number;
    missingPages: number[];
    uncertainPages: number[];
  };
  issues: string[];
}
export interface ValueDifference {
  original: string[];
  revised: string[];
  changes: TextChange[];
}
export interface FineDifferences {
  characters: TextChange[];
  words: TextChange[];
  numbers: ValueDifference;
  units: ValueDifference;
  wording: ValueDifference;
  identifiers: { original: string[]; revised: string[] };
  complete: boolean;
}
export interface ContentAlignment {
  sentences?: import("./sentences").SentencePair[];
  sourceText?: { original: string; revised: string };
  operations?: import("../localization/types").DiffOperation[];
  visual?: import("../visual/regions").RegionEvidence;
  id: string;
  originalIds: string[];
  revisedIds: string[];
  contentChange: LogicalChange;
  structuralChanges: StructuralChange[];
  topology:
    | "one-to-one"
    | "one-to-many"
    | "many-to-one"
    | "many-to-many"
    | "unmatched";
  method:
    | "exact-anchor"
    | "sequence"
    | "global-recovery"
    | "unmatched"
    | "manual";
  score: number;
  ambiguous: boolean;
  needsReview: boolean;
  reasons: string[];
  originalPages: number[];
  revisedPages: number[];
  diffs: FineDifferences;
}
export interface ContentComparison {
  textPolicy?: string;
  durationMs?: number;
  original: LogicalDocument;
  revised: LogicalDocument;
  alignments: ContentAlignment[];
  findings: Finding[];
  summary: {
    status: "UNCHANGED" | "CHANGED" | "INCONCLUSIVE";
    unchanged: number;
    modified: number;
    added: number;
    removed: number;
    reflowed: number;
    moved: number;
    renumbered: number;
    uncertain: number;
    complete: boolean;
  };
  limitations: string[];
}
export interface VisualAssessment {
  movedPagePairs?: number;
  unresolvedContentAlignments?: string[];
  status: "UNCHANGED" | "CHANGED" | "INCONCLUSIVE";
  changedPagePairs: number;
  ambiguousPagePairs: number;
  unpairedPages: number;
  annotationChanged: boolean;
  unresolvedPages: {
    side: "original" | "revised";
    page: number;
    reason: string;
  }[];
  scope: string;
}
export function sourcesFor(
  model: LogicalDocument,
  ids: string[],
): SourceReference[] {
  const seen = new Set<string>();
  return ids.flatMap((id) => {
    const n = model.nodes[id];
    if (!n) return [];
    const spans = n.kind === "span" ? [n.id] : n.spanIds;
    return spans.flatMap((s) => {
      if (seen.has(s)) return [];
      seen.add(s);
      return model.nodes[s]?.sourceRefs ?? [];
    });
  });
}
export function textFor(
  model: LogicalDocument,
  ids: string[],
  raw = false,
): string {
  return ids
    .map((id) =>
      raw
        ? (model.nodes[id]?.rawText ?? "")
        : (model.nodes[id]?.normalizedText ?? ""),
    )
    .join(raw ? "\n" : " ");
}
