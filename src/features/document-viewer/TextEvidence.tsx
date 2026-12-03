import { ConfigurationSection } from "../settings/Configuration";
import { useEffect, useState } from "react";
import type { ComparisonResult, PageMatch, TextChange } from "../../types";
import { EngineWorker } from "../../workers/client";
export function TextEvidence({
  result,
  match,
}: {
  result: ComparisonResult;
  match: PageMatch;
}) {
  const [normalized, setNormalized] = useState(true),
    [level, setLevel] = useState<
      "word" | "character" | "line" | "paragraph" | "clause"
    >("word"),
    [changes, setChanges] = useState<TextChange[]>([]),
    [error, setError] = useState("");
  const a = match.original ? result.original?.pages[match.original - 1] : null,
    b = match.revised ? result.revised?.pages[match.revised - 1] : null;
  useEffect(() => {
    const worker = new EngineWorker();
    let active = true;
    void worker
      .run<TextChange[]>({
        kind: "text",
        original: a?.text ?? "",
        revised: b?.text ?? "",
        level,
        normalize: normalized,
      })
      .then((value) => {
        if (active) setChanges(value);
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
      worker.terminate();
    };
  }, [a, b, normalized, level]);
  return (
    <div className="panel text-evidence">
      <div className="section-header">
        <div>
          <h2>Page text evidence</h2>
          <p>
            Raw extraction is preserved; normalization changes whitespace only.
          </p>
        </div>
        <ConfigurationSection title="การเปรียบเทียบข้อความในหน้า" advanced>
          <div className="inline">
            <label className="inline small">
              <input
                type="checkbox"
                checked={normalized}
                onChange={(e) => setNormalized(e.target.checked)}
              />
              Normalized
            </label>
            <select
              aria-label="Page text diff level"
              value={level}
              onChange={(e) => setLevel(e.target.value as typeof level)}
            >
              {["word", "character", "line", "paragraph", "clause"].map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </div>
        </ConfigurationSection>
      </div>
      <div className="text-provenance">
        {[a, b].map((p, i) => (
          <div key={i}>
            <b>
              {i ? "Revised" : "Baseline"}: {p?.textSource ?? "No page"}
            </b>
            {p?.ocr && (
              <>
                <p>
                  {p.ocr.modelVersion} · {(p.ocr.confidence * 100).toFixed(1)}%
                  mean confidence · {(p.ocr.durationMs / 1000).toFixed(2)}s
                </p>
                {p.ocr.fallbackReason && (
                  <p>Fallback: {p.ocr.fallbackReason}</p>
                )}
                <details>
                  <summary>
                    {p.ocr.warnings.length} review flags ·{" "}
                    {p.ocr.dropped.length} dropped regions
                  </summary>
                  {p.ocr.warnings.map((w, j) => (
                    <p key={j}>{w.reason}</p>
                  ))}
                </details>
                {p.nativeText && (
                  <details>
                    <summary>Original native text layer</summary>
                    <pre>{p.nativeText}</pre>
                  </details>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      <pre className="text-diff">
        {changes.map((c, i) => (
          <span
            key={i}
            className={c.added ? "diff-add" : c.removed ? "diff-remove" : ""}
          >
            {c.value}
          </span>
        ))}
      </pre>
    </div>
  );
}
