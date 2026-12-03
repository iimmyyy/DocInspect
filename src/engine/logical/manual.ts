import type { Clause, ComparisonResult, Finding } from "../../types";
import { fineDifferences } from "./align";
import { localizedDifferences } from "../localization/differences";
import { textFor, type ContentAlignment } from "./types";
export function manualPair(
  result: ComparisonResult,
  findingId: string,
  revised: Clause,
): ComparisonResult {
  const originalFinding = result.findings.find((f) => f.id === findingId);
  if (!originalFinding) return result;
  const finding: Finding = {
    ...originalFinding,
    revised,
    manuallyMatched: true,
    type: "NEEDS_REVIEW",
    contentChange: "NEEDS_REVIEW",
    review: "pending",
    confidence: 0,
    severity: "Unknown",
    structuralChanges: [],
    rule: "MANUAL-PAIR: source pairing changed; prior severity and automatic equality are invalidated.",
    notes:
      originalFinding.notes +
      "\nManual pairing correction; source context and collisions require review.",
  };
  const copy: ComparisonResult = {
    ...result,
    status: "INCONCLUSIVE",
    findings: result.findings.map((f) => (f.id === findingId ? finding : f)),
    limitations: [
      ...result.limitations,
      "Manual content pairing is provisional. Displaced and multiply assigned source content remains unresolved.",
    ],
  };
  if (!result.logical) return copy;
  const logical = structuredClone(result.logical),
    entry = logical.alignments.find(
      (e) => e.id === originalFinding.alignmentId,
    );
  if (!entry) return copy;
  const ids = (revised.logicalId ?? "")
    .split("|")
    .filter((id) => logical.revised.nodes[id]);
  if (!ids.length) return copy;
  const old = entry.revisedIds.filter((id) => !ids.includes(id)),
    reason =
      "Manual pairing override; automatic correspondence/severity is invalidated. Verify all sources and any reused targets.";
  for (const other of logical.alignments)
    if (
      other.id !== entry.id &&
      other.revisedIds.some((id) => ids.includes(id))
    ) {
      other.ambiguous = true;
      other.needsReview = true;
      other.contentChange = "NEEDS_REVIEW";
      other.reasons.push(
        "Revised source is also selected in another manual pairing. Resolve the collision.",
      );
      copy.findings = copy.findings.map((f) =>
        f.alignmentId === other.id
          ? {
              ...f,
              type: "NEEDS_REVIEW",
              contentChange: "NEEDS_REVIEW",
              review: "pending",
            }
          : f,
      );
    }
  entry.revisedIds = ids;
  entry.revisedPages = revised.pages;
  entry.method = "manual";
  entry.needsReview = true;
  entry.contentChange = "NEEDS_REVIEW";
  entry.score = 0;
  entry.structuralChanges = [];
  entry.reasons = [reason];
  entry.diffs = fineDifferences(
    textFor(logical.original, entry.originalIds),
    textFor(logical.revised, ids),
    entry.originalIds.map((id) => logical.original.nodes[id]),
    ids.map((id) => logical.revised.nodes[id]),
  );
  entry.visual = {
    state: "unresolved",
    reason,
    scope: "Manual source pairing",
    scale: 1,
    durationMs: 0,
  };
  entry.topology =
    entry.originalIds.length === 1
      ? ids.length === 1
        ? "one-to-one"
        : "one-to-many"
      : ids.length === 1
        ? "many-to-one"
        : "many-to-many";
  if (old.length) {
    const orphan: ContentAlignment = {
      ...structuredClone(entry),
      id: `${entry.id}-displaced-${logical.alignments.length}`,
      originalIds: [],
      revisedIds: old,
      originalPages: [],
      revisedPages: [
        ...new Set(old.flatMap((id) => logical.revised.nodes[id].pages)),
      ],
      topology: "unmatched",
      method: "unmatched",
      diffs: fineDifferences(
        "",
        textFor(logical.revised, old),
        [],
        old.map((id) => logical.revised.nodes[id]),
      ),
      reasons: [
        "Previous revised content was displaced by a manual pairing. It remains unresolved, not discarded.",
      ],
    };
    logical.alignments.push(orphan);
    copy.findings.push({
      ...finding,
      id: orphan.id,
      alignmentId: orphan.id,
      original: null,
      revised: originalFinding.revised,
      manuallyMatched: false,
      selected: false,
      notes: orphan.reasons[0],
    });
  }
  const count = (type: ContentAlignment["contentChange"]) =>
    logical.alignments.filter((e) => e.contentChange === type).length;
  logical.summary = {
    ...logical.summary,
    status: "INCONCLUSIVE",
    unchanged: count("UNCHANGED"),
    modified: count("MODIFIED"),
    added: count("ADDED"),
    removed: count("REMOVED"),
    uncertain: logical.alignments.filter((e) => e.needsReview).length,
    reflowed: logical.alignments.filter((e) =>
      e.structuralChanges.includes("REFLOWED"),
    ).length,
    moved: logical.alignments.filter((e) =>
      e.structuralChanges.includes("MOVED"),
    ).length,
    renumbered: logical.alignments.filter((e) =>
      e.structuralChanges.includes("RENUMBERED"),
    ).length,
  };
  logical.findings = copy.findings;
  for (const changed of logical.alignments) {
    changed.operations = localizedDifferences(
      logical.original,
      logical.revised,
      changed,
      result.original?.pages ?? [],
      result.revised?.pages ?? [],
    );
    if (changed.needsReview)
      for (const op of changed.operations)
        if (op.type !== "EQUAL") {
          op.reviewStatus = "NEEDS_REVIEW";
          op.ocrUncertainty = [
            ...new Set([...op.ocrUncertainty, ...changed.reasons]),
          ];
        }
  }
  copy.logical = logical;
  return copy;
}
