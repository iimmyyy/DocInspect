import { ConfigurationSection } from "../settings/Configuration";
import { useMemo, useState } from "react";
import { Check, ChevronDown, Search, X, ExternalLink } from "lucide-react";
import type { ComparisonResult, Finding } from "../../types";
import { Button } from "../../components/ui/button";
import { textDiff } from "../../engine/text/diff";
import { manualPair } from "../../engine/logical/manual";
export function Requirements({
  result,
  onChange,
  onSource,
}: {
  result: ComparisonResult;
  onChange: (result: ComparisonResult) => void;
  onSource: (
    page: number,
    side: "original" | "revised",
    alignmentId?: string,
  ) => void;
}) {
  const [query, setQuery] = useState(""),
    [severity, setSeverity] = useState("all"),
    [review, setReview] = useState("all"),
    [sort, setSort] = useState("document"),
    [expanded, setExpanded] = useState<string | null>(null),
    [normalized, setNormalized] = useState(true),
    [level, setLevel] = useState<
      "word" | "character" | "line" | "paragraph" | "clause"
    >("word");
  const filtered = useMemo(() => {
    const found = result.findings.filter(
      (f) =>
        (severity === "all" || f.severity === severity) &&
        (review === "all" || f.review === review) &&
        `${f.original?.id} ${f.revised?.id} ${f.original?.content} ${f.revised?.content} ${f.category}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    );
    return sort === "severity"
      ? found.sort(
          (a, b) =>
            [
              "Critical",
              "High",
              "Medium",
              "Low",
              "Unknown",
              "Informational",
            ].indexOf(a.severity) -
            [
              "Critical",
              "High",
              "Medium",
              "Low",
              "Unknown",
              "Informational",
            ].indexOf(b.severity),
        )
      : found;
  }, [result.findings, query, severity, review, sort]);
  const update = (id: string, patch: Partial<Finding>) =>
    onChange({
      ...result,
      findings: result.findings.map((f) =>
        f.id === id ? { ...f, ...patch } : f,
      ),
    });
  return (
    <>
      <ConfigurationSection title="การกรองและเรียงข้อกำหนด" advanced>
        {" "}
        <div className="filterbar">
          <label className="search">
            <Search size={17} />
            <input
              aria-label="Search requirement changes"
              placeholder="Search clauses, requirements, or categories…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <select
            aria-label="Severity filter"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
          >
            <option value="all">All severities</option>
            {[
              "Critical",
              "High",
              "Medium",
              "Low",
              "Unknown",
              "Informational",
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="Review filter"
            value={review}
            onChange={(e) => setReview(e.target.value)}
          >
            <option value="all">All review states</option>
            {["pending", "accepted", "dismissed"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="Sort findings"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="document">Document order</option>
            <option value="severity">Severity</option>
          </select>
        </div>
      </ConfigurationSection>{" "}
      <div
        className="findings-list"
        style={{ maxHeight: "70vh", overflow: "auto" }}
      >
        {filtered.length ? (
          filtered.map((f) => (
            <div
              className="finding panel"
              key={f.id}
              style={{
                contentVisibility: "auto",
                containIntrinsicSize: "auto 140px",
              }}
            >
              <div className="finding-header">
                <label className="inline">
                  <input
                    type="checkbox"
                    checked={f.selected}
                    onChange={(e) =>
                      update(f.id, { selected: e.target.checked })
                    }
                  />
                  <b>
                    Clause {f.original?.id ?? "—"}{" "}
                    {f.original?.id !== f.revised?.id
                      ? ` → ${f.revised?.id ?? "—"}`
                      : ""}
                  </b>
                </label>
                <span className={`badge ${f.type.toLowerCase()}`}>
                  {(f.contentChange ?? f.type).replaceAll("_", " ")}
                </span>
                {f.structuralChanges?.map((s) => (
                  <span className="badge" key={s}>
                    {s.replaceAll("_", " ")}
                  </span>
                ))}
                <span className={`badge severity-${f.severity.toLowerCase()}`}>
                  {f.severity}
                </span>
                <span className="muted small">{f.category}</span>
                <button
                  className="expand-button"
                  aria-label={`Expand clause ${f.revised?.id ?? f.original?.id}`}
                  onClick={() => setExpanded(expanded === f.id ? null : f.id)}
                >
                  <ChevronDown size={18} />
                </button>
              </div>
              <div className="requirement-columns">
                <p className="removed-text">
                  {f.original?.content ?? "No original clause"}
                </p>
                <p className="added-text">
                  {f.revised?.content ?? "No revised clause"}
                </p>
              </div>
              <div className="finding-actions">
                <span className="small muted">
                  Match score {(f.confidence * 100).toFixed(0)}% · {f.review}
                </span>
                {f.original && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      onSource(f.original!.pages[0], "original", f.alignmentId)
                    }
                  >
                    <ExternalLink size={13} />
                    Baseline p. {f.original.pages.join(", ")}
                  </Button>
                )}
                {f.revised && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      onSource(f.revised!.pages[0], "revised", f.alignmentId)
                    }
                  >
                    <ExternalLink size={13} />
                    Revised p. {f.revised.pages.join(", ")}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => update(f.id, { review: "accepted" })}
                >
                  <Check size={14} />
                  Accept
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => update(f.id, { review: "dismissed" })}
                >
                  <X size={14} />
                  Dismiss
                </Button>
              </div>
              {expanded === f.id && (
                <div className="finding-details">
                  <p>
                    <b>Detected field:</b> {f.field} · {f.previousValue || "—"}{" "}
                    → {f.revisedValue || "—"}
                  </p>
                  <p>
                    <b>Why flagged:</b> {f.rule}
                  </p>
                  <p>
                    <b>Potential impact:</b> {f.impact}
                  </p>
                  <ConfigurationSection title="รูปแบบการตรวจข้อความ" advanced>
                    {" "}
                    <label className="inline">
                      <input
                        type="checkbox"
                        checked={normalized}
                        onChange={(e) => setNormalized(e.target.checked)}
                      />
                      Normalize whitespace
                    </label>
                    <select
                      aria-label="Diff granularity"
                      value={level}
                      onChange={(e) => setLevel(e.target.value as typeof level)}
                    >
                      {["word", "character", "line", "paragraph", "clause"].map(
                        (l) => (
                          <option key={l}>{l}</option>
                        ),
                      )}
                    </select>
                  </ConfigurationSection>{" "}
                  <pre className="text-diff">
                    {textDiff(
                      f.original?.content ?? "",
                      f.revised?.content ?? "",
                      level,
                      normalized,
                    ).map((c, i) => (
                      <span
                        key={i}
                        className={
                          c.added ? "diff-add" : c.removed ? "diff-remove" : ""
                        }
                      >
                        {c.value}
                      </span>
                    ))}
                  </pre>
                  <label className="field">
                    Reviewer notes
                    <textarea
                      value={f.notes}
                      onChange={(e) => update(f.id, { notes: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    Correct revised clause match
                    <select
                      value={f.revised?.logicalId ?? f.revised?.id ?? ""}
                      onChange={(e) => {
                        const candidate = result.findings.find(
                          (x) =>
                            (x.revised?.logicalId ?? x.revised?.id) ===
                            e.target.value,
                        )?.revised;
                        if (candidate)
                          onChange(manualPair(result, f.id, candidate));
                      }}
                    >
                      <option value="">No revised clause</option>
                      {result.findings
                        .filter((x) => x.revised)
                        .map((x) => (
                          <option
                            key={x.id}
                            value={x.revised!.logicalId ?? x.revised!.id}
                          >
                            {x.revised!.id} · {x.revised!.title.slice(0, 80)}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
              )}
            </div>
          ))
        ) : (
          <div className="empty-panel">
            <h2>No requirement findings to display</h2>
            <p>
              {result.settings.mode === "deep"
                ? "No hierarchical clauses matched these filters. Use the page evidence to review unstructured content."
                : "Run Standard Comparison or Deep Analysis to reconstruct content and apply deterministic impact rules."}
            </p>
          </div>
        )}
      </div>
      <p className="small muted">
        Severity is a rule-based review aid. Matching scores are similarity
        scores, not calibrated probabilities. OCR numbers, units, and clause
        identifiers require source verification.
      </p>
    </>
  );
}
