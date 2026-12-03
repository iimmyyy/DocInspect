import { useConfiguration } from "../settings/Configuration";
import { useState } from "react";
import type {
  ContentAlignment,
  ContentComparison,
} from "../../engine/logical/types";
import {
  sentenceRanges,
  type SentenceRange,
} from "../../engine/logical/sentences";
import { download } from "../../lib/utils";
export function ReconstructedDocumentText({
  model,
}: {
  model: ContentComparison;
}) {
  const { technical } = useConfiguration();
  const [open, setOpen] = useState(false);
  const paragraphs = (side: "original" | "revised") =>
    model[side].unitIds.flatMap((id) => {
      const node = model[side].nodes[id];
      return sentenceRanges(node.normalizedText).map((s, index) => ({
        id: `${id}:${index}`,
        text:
          (index === 0 && node.clauseIdentifier
            ? node.clauseIdentifier + " "
            : "") + s.text,
        pages: node.pages,
      }));
    });
  return (
    <details
      className="reconstructed-documents"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        {technical
          ? "Read reconstructed document text"
          : "อ่านข้อความที่จัดเรียงแล้วทั้งฉบับ"}
      </summary>
      {open && (
        <div className="sentence-columns">
          {(["original", "revised"] as const).map((side) => (
            <section
              key={side}
              aria-label={`${side === "original" ? "Baseline" : "Revised"} reconstructed document`}
            >
              <h3>
                {technical
                  ? side === "original"
                    ? "Baseline"
                    : "Revised"
                  : side === "original"
                    ? "ฉบับเดิม"
                    : "ฉบับใหม่"}
              </h3>
              <button
                className="text-link"
                onClick={() =>
                  download(
                    paragraphs(side)
                      .map((p) => p.text)
                      .join("\n\n"),
                    `docinspect-${side}-sentences.txt`,
                    "text/plain;charset=utf-8",
                  )
                }
              >
                {technical ? "Download reconstructed text" : "บันทึกข้อความ"}
              </button>
              <div className="sentence-document-flow">
                {paragraphs(side).map((p) => (
                  <p key={p.id} className="sentence-text">
                    <small className="muted">p. {p.pages.join(",")} · </small>
                    {p.text}
                  </p>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </details>
  );
}
function Sentence({
  range,
  entry,
  side,
}: {
  range: SentenceRange | null;
  entry: ContentAlignment;
  side: "original" | "revised";
}) {
  if (!range) return <p className="muted">—</p>;
  const changes = (entry.operations ?? [])
    .filter((o) => o.type !== "EQUAL")
    .map((o) => ({
      op: o,
      ...(side === "original" ? o.originalOffsets : o.revisedOffsets),
    }))
    .filter(
      (o) => o.end > o.start && o.start < range.end && o.end > range.start,
    )
    .sort((a, b) => a.start - b.start);
  let cursor = range.start;
  const pieces = [];
  for (const change of changes) {
    const start = Math.max(cursor, range.start, change.start),
      end = Math.min(range.end, change.end);
    if (end <= start) continue;
    if (start > cursor)
      pieces.push(
        <span key={`equal-${cursor}`}>
          {range.text.slice(cursor - range.start, start - range.start)}
        </span>,
      );
    pieces.push(
      <mark
        key={change.op.id}
        className={side === "original" ? "precise-delete" : "precise-insert"}
        data-sentence-operation={change.op.type}
      >
        {range.text.slice(start - range.start, end - range.start)}
      </mark>,
    );
    cursor = end;
  }
  if (cursor < range.end)
    pieces.push(
      <span key={`equal-${cursor}`}>
        {range.text.slice(cursor - range.start)}
      </span>,
    );
  return <p className="sentence-text">{pieces}</p>;
}
export function SentenceComparison({
  entry,
  selected,
  simple = false,
  preview = false,
}: {
  entry: ContentAlignment;
  selected?: string | null;
  simple?: boolean;
  preview?: boolean;
}) {
  if (!entry.sentences) return null;
  const pairs = preview
    ? entry.sentences.filter((p) => p.type !== "EQUAL").slice(0, 1)
    : entry.sentences;
  const previewRange = (
    range: SentenceRange | null,
    side: "original" | "revised",
  ) => {
    if (!preview || !range || range.text.length <= 180) return range;
    const op = entry.operations?.find(
      (o) =>
        o.type !== "EQUAL" &&
        (side === "original"
          ? o.originalOffsets.end > o.originalOffsets.start
          : o.revisedOffsets.end > o.revisedOffsets.start),
    );
    const change = op
        ? side === "original"
          ? op.originalOffsets
          : op.revisedOffsets
        : null,
      start = Math.max(
        range.start,
        Math.min(range.end - 150, (change?.start ?? range.start) - 45),
      ),
      end = Math.min(range.end, start + 180);
    return {
      ...range,
      start,
      end,
      text: range.text.slice(start - range.start, end - range.start),
    };
  };
  return (
    <section
      className="sentence-comparison"
      aria-label="Reconstructed sentence comparison"
    >
      {!preview && (
        <h3>
          {simple
            ? "ข้อความเดิมและข้อความใหม่"
            : "Reconstructed sentences / requirements"}
        </h3>
      )}
      {!simple && (
        <p className="small muted">
          Wrapped lines are joined before comparison. Layout spaces between Thai
          characters are ignored; numbers, decimals, units and English word
          boundaries are preserved. Thai requirements without sentence
          punctuation stay together.
        </p>
      )}
      <div className="sentence-pairs">
        {pairs.map((pair, index) => (
          <article
            key={pair.id}
            className={`sentence-pair ${pair.operationIds.includes(selected ?? "") ? "selected" : ""}`}
            data-sentence-status={pair.type}
          >
            {!simple && (
              <p className="small">
                <b>
                  {index + 1}.{" "}
                  {pair.type === "EQUAL"
                    ? "Same wording"
                    : pair.type === "REPLACE"
                      ? "Changed wording"
                      : pair.type === "INSERT"
                        ? "Added wording"
                        : "Removed wording"}
                </b>{" "}
                · {pair.original?.count ?? 0} → {pair.revised?.count ?? 0}{" "}
                sentence/requirement blocks
              </p>
            )}
            <div className="sentence-columns">
              <div aria-label="Baseline reconstructed sentence">
                <b>{simple ? "เดิม" : "Baseline"}</b>
                <Sentence
                  entry={entry}
                  range={previewRange(pair.original, "original")}
                  side="original"
                />
              </div>
              <div aria-label="Revised reconstructed sentence">
                <b>{simple ? "ใหม่" : "Revised"}</b>
                <Sentence
                  entry={entry}
                  range={previewRange(pair.revised, "revised")}
                  side="revised"
                />
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
