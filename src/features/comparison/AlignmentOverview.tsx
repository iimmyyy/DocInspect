import { ConfigurationSection } from "../settings/Configuration";
import { useState } from "react";
import type { ComparisonResult } from "../../types";
import { textFor } from "../../engine/logical/types";
export function AlignmentOverview({
  result,
  onSelect,
}: {
  result: ComparisonResult;
  onSelect: (id: string) => void;
}) {
  const [filter, setFilter] = useState("all");
  const logical = result.logical;
  if (!logical)
    return result.legacyPageComparison ? (
      <div className="notice amber">
        Legacy page-based archive. Run a new comparison for
        pagination-independent alignment.
      </div>
    ) : null;
  const s = logical.summary,
    entries = logical.alignments.filter((e) =>
      filter === "all" || filter === "review"
        ? filter !== "review" || e.needsReview
        : e.contentChange !== "UNCHANGED",
    );
  return (
    <section className="panel logical-overview">
      <h2>Content alignment overview</h2>
      <p>
        Logical content: <b>{s.status}</b> · Visual / layout:{" "}
        <b>{result.visual?.status ?? "not evaluated"}</b> · Annotations:{" "}
        <b>
          {result.visual?.annotationChanged
            ? "ANNOTATION_CHANGED"
            : "no annotation changes detected"}
        </b>
      </p>
      <p>
        {s.unchanged} unchanged · {s.modified} modified · {s.added} added ·{" "}
        {s.removed} removed · {s.reflowed} reflowed · {s.renumbered} renumbered
        · {s.moved} moved · {s.uncertain} need review
      </p>
      <p className="small muted">
        Pages are evidence references. Reflow, movement and pixel differences do
        not establish a logical content change. Missing text pages: baseline{" "}
        {logical.original.coverage.missingPages.join(", ") || "none"}; revised{" "}
        {logical.revised.coverage.missingPages.join(", ") || "none"}.
      </p>
      <ConfigurationSection title="การกรองรายการข้อกำหนด" advanced>
        <label>
          Alignment filter{" "}
          <select
            aria-label="Alignment filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All content</option>
            <option value="changes">Content changes</option>
            <option value="review">Needs review</option>
          </select>
        </label>
      </ConfigurationSection>
      <div className="alignment-scroll">
        <table className="alignment-table">
          <thead>
            <tr>
              <th>Section / clause / content</th>
              <th>Baseline pages</th>
              <th>Revised pages</th>
              <th>Content</th>
              <th>Structure</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => {
              const a = logical.original.nodes[e.originalIds[0]],
                b = logical.revised.nodes[e.revisedIds[0]],
                n = a ?? b,
                d = a ? logical.original : logical.revised;
              return (
                <tr key={e.id}>
                  <td>
                    <button onClick={() => onSelect(e.id)}>
                      <small>
                        {d.nodes[n?.sectionId]?.rawText
                          .split("\n")[0]
                          ?.slice(0, 90)}{" "}
                        · {a?.clauseIdentifier ?? "paragraph"} →{" "}
                        {b?.clauseIdentifier ?? "paragraph"}
                      </small>
                      <br />
                      {(
                        textFor(logical.original, e.originalIds) ||
                        textFor(logical.revised, e.revisedIds)
                      ).slice(0, 130)}
                    </button>
                  </td>
                  <td>{e.originalPages.join(", ") || "−"}</td>
                  <td>{e.revisedPages.join(", ") || "−"}</td>
                  <td>
                    {e.contentChange}
                    {e.needsReview ? " · review" : ""}
                  </td>
                  <td>{e.structuralChanges.join(", ") || "−"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!!result.visual?.unresolvedPages.length && (
        <details>
          <summary>
            Unresolved visual evidence ({result.visual.unresolvedPages.length}{" "}
            pages)
          </summary>
          {result.visual.unresolvedPages.map((p, i) => (
            <p key={i}>
              {p.side} p. {p.page}: {p.reason}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}
