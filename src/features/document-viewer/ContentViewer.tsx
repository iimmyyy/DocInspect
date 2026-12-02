import { useEffect, useRef, useState } from "react";
import type { ComparisonResult } from "../../types";
import {
  sourcesFor,
  textFor,
  type SourceReference,
} from "../../engine/logical/types";
import { openPDF, renderPage } from "../../engine/pdf/document";
import { Button } from "../../components/ui/button";
function Source({
  file,
  refs,
  side,
}: {
  file: File | null;
  refs: SourceReference[];
  side: string;
}) {
  const [selected, setSelected] = useState("all"),
    [annotations, setAnnotations] = useState(false),
    [error, setError] = useState("");
  const target = useRef<HTMLDivElement>(null),
    pages = [...new Set(refs.map((r) => r.page))];
  const key = JSON.stringify(refs);
  useEffect(() => {
    if (!file) return;
    const abort = new AbortController();
    let pdf: Awaited<ReturnType<typeof openPDF>> | null = null;
    const canvases: HTMLCanvasElement[] = [];
    target.current?.replaceChildren();
    setError("");
    void (async () => {
      try {
        pdf = await openPDF(file, abort.signal);
        for (const page of [...new Set(refs.map((r) => r.page))].filter(
          (p) => selected === "all" || String(p) === selected,
        )) {
          const canvas = await renderPage(
            pdf.document,
            page,
            1.25,
            annotations,
            abort.signal,
          );
          canvases.push(canvas);
          if (abort.signal.aborted) break;
          const ctx = canvas.getContext("2d")!;
          for (const r of refs.filter((r) => r.page === page && r.box)) {
            const b = r.box!;
            ctx.fillStyle = "rgba(255,190,20,.23)";
            ctx.fillRect(
              b.x * 1.25,
              b.y * 1.25,
              b.width * 1.25,
              b.height * 1.25,
            );
            ctx.strokeStyle = "#b86b00";
            ctx.lineWidth = 1;
            ctx.strokeRect(
              b.x * 1.25,
              b.y * 1.25,
              b.width * 1.25,
              b.height * 1.25,
            );
          }
          const wrapper = document.createElement("div"),
            label = document.createElement("p");
          label.textContent = `${side} · page ${page} · ${refs.filter((r) => r.page === page).length} source fragments`;
          wrapper.append(label, canvas);
          canvas.style.width = "100%";
          canvas.style.height = "auto";
          target.current?.append(wrapper);
        }
      } catch (e) {
        if (!abort.signal.aborted) setError(String(e));
      } finally {
        await pdf?.destroy();
      }
    })();
    return () => {
      abort.abort();
      for (const c of canvases) c.width = c.height = 1;
    };
    // refs are serialized so a new render does not reopen PDFs for unchanged evidence.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, key, selected, annotations, side]);
  return (
    <section className="content-source">
      <h3>
        {side} · pages {pages.join(", ") || "none"}
      </h3>
      <label>
        Source page{" "}
        <select
          aria-label={`${side} source page`}
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
        >
          <option value="all">All source pages</option>
          {pages.map((p) => (
            <option key={p} value={p}>
              Page {p}
            </option>
          ))}
        </select>
      </label>
      <label className="inline">
        <input
          type="checkbox"
          checked={annotations}
          onChange={(e) => setAnnotations(e.target.checked)}
        />
        Show annotations
      </label>
      {!file && <p>Reattach source PDFs to inspect highlighted regions.</p>}
      {error && <p role="alert">{error}</p>}
      <div ref={target} />
      {refs.some((r) => !r.box) && (
        <p className="small muted">
          Some source spans have no bounding box; their page and raw text remain
          available.
        </p>
      )}
    </section>
  );
}
export function ContentViewer({
  result,
  files,
  initialAlignment,
}: {
  result: ComparisonResult;
  files: [File, File] | null;
  initialAlignment?: string;
}) {
  const model = result.logical!;
  const [id, setId] = useState(
      initialAlignment ?? model.alignments[0]?.id ?? "",
    ),
    [level, setLevel] = useState<"words" | "characters">("words"),
    [regions, setRegions] = useState(""),
    [busy, setBusy] = useState(false);
  const entry =
    model.alignments.find((e) => e.id === id) ?? model.alignments[0];
  if (!entry)
    return (
      <p>
        No usable logical content was reconstructed. Inspect missing OCR
        coverage and the original PDFs.
      </p>
    );
  const manual = result.findings.find(
      (f) => f.alignmentId === entry.id && f.manuallyMatched,
    ),
    ar =
      manual?.original?.sourceRefs ??
      sourcesFor(model.original, entry.originalIds),
    br =
      manual?.revised?.sourceRefs ??
      sourcesFor(model.revised, entry.revisedIds);
  const compareRegions = async () => {
    if (!files) return;
    setBusy(true);
    setRegions("");
    const canvases: HTMLCanvasElement[] = [];
    try {
      const crop = async (file: File, refs: SourceReference[]) => {
        const pdf = await openPDF(file);
        const pieces: HTMLCanvasElement[] = [];
        try {
          for (const page of [...new Set(refs.map((r) => r.page))]) {
            const boxes = refs
              .filter((r) => r.page === page)
              .flatMap((r) => (r.box ? [r.box] : []));
            if (!boxes.length) continue;
            const image = await renderPage(pdf.document, page, 1, false);
            canvases.push(image);
            const x = Math.max(
                0,
                Math.floor(Math.min(...boxes.map((b) => b.x)) - 2),
              ),
              y = Math.max(
                0,
                Math.floor(Math.min(...boxes.map((b) => b.y)) - 2),
              ),
              right = Math.min(
                image.width,
                Math.ceil(Math.max(...boxes.map((b) => b.x + b.width)) + 2),
              ),
              bottom = Math.min(
                image.height,
                Math.ceil(Math.max(...boxes.map((b) => b.y + b.height)) + 2),
              );
            const piece = document.createElement("canvas");
            piece.width = Math.max(1, right - x);
            piece.height = Math.max(1, bottom - y);
            piece
              .getContext("2d")!
              .drawImage(
                image,
                x,
                y,
                piece.width,
                piece.height,
                0,
                0,
                piece.width,
                piece.height,
              );
            pieces.push(piece);
            canvases.push(piece);
          }
          const out = document.createElement("canvas");
          out.width = Math.max(1, ...pieces.map((c) => c.width));
          out.height = Math.max(
            1,
            pieces.reduce((s, c) => s + c.height, 0),
          );
          if (out.width * out.height > 24000000)
            throw new Error("Aligned region exceeds raster memory guard");
          const ctx = out.getContext("2d")!;
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, out.width, out.height);
          let y = 0;
          for (const piece of pieces) {
            ctx.drawImage(piece, 0, y);
            y += piece.height;
          }
          canvases.push(out);
          return out;
        } finally {
          await pdf.destroy();
        }
      };
      const a = await crop(files[0], ar),
        b = await crop(files[1], br);
      if (!ar.some((r) => r.box) || !br.some((r) => r.box))
        throw new Error("Both sides require bounded source regions");
      const width = Math.max(a.width, b.width),
        height = Math.max(a.height, b.height);
      if (width * height > 24000000)
        throw new Error("Aligned region exceeds raster memory guard");
      const pixels = (c: HTMLCanvasElement) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvases.push(canvas);
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(c, 0, 0);
        return ctx.getImageData(0, 0, width, height).data;
      };
      const aa = pixels(a),
        bb = pixels(b);
      let changed = 0;
      for (let i = 0; i < aa.length; i += 4)
        if (
          aa[i] !== bb[i] ||
          aa[i + 1] !== bb[i + 1] ||
          aa[i + 2] !== bb[i + 2] ||
          aa[i + 3] !== bb[i + 3]
        )
          changed++;
      setRegions(
        `${changed.toLocaleString()} / ${(width * height).toLocaleString()} exact pixels differ in stacked source-region crops at scale 1. Whitespace outside crops is excluded; line wrapping, table layout and pagination can still change these pixels. This is visual evidence, independent of logical equivalence.`,
      );
    } catch (e) {
      setRegions(`Region comparison unresolved: ${String(e)}`);
    } finally {
      for (const c of canvases) c.width = c.height = 1;
      setBusy(false);
    }
  };
  return (
    <>
      <div className="panel logical-detail">
        <h2>Content-linked comparison</h2>
        <label>
          Logical alignment{" "}
          <select
            aria-label="Logical alignment"
            value={entry.id}
            onChange={(e) => {
              setId(e.target.value);
              setRegions("");
            }}
          >
            {model.alignments.map((e, i) => (
              <option value={e.id} key={e.id}>
                {i + 1}. {e.contentChange} ·{" "}
                {textFor(model.original, e.originalIds).slice(0, 70) ||
                  textFor(model.revised, e.revisedIds).slice(0, 70)}{" "}
                · pages {e.originalPages.join(",") || "−"} →{" "}
                {e.revisedPages.join(",") || "−"}
              </option>
            ))}
          </select>
        </label>
        <p>
          <b>{entry.contentChange}</b> ·{" "}
          {entry.structuralChanges.join(" · ") ||
            "No structural change detected"}{" "}
          · {entry.topology} · {entry.method} · score {entry.score.toFixed(3)}
        </p>
        {entry.reasons.map((r) => (
          <p className="small" key={r}>
            Review: {r}
          </p>
        ))}
        {entry.visual && (
          <p className="small">
            Aligned source-region raster:{" "}
            {entry.visual.state === "compared"
              ? `${entry.visual.result!.exactPixels.toLocaleString()} differing pixels / ${entry.visual.result!.totalPixels.toLocaleString()}`
              : `unresolved — ${entry.visual.reason}`}
            . {entry.visual.scope}
          </p>
        )}
        {manual && (
          <p>
            Manual pairing override. Automatic alignment and status require
            re-review.
          </p>
        )}
        <label>
          Diff granularity{" "}
          <select
            aria-label="Logical diff granularity"
            value={level}
            onChange={(e) => setLevel(e.target.value as typeof level)}
          >
            <option value="words">Thai / English words</option>
            <option value="characters">Characters</option>
          </select>
        </label>
        <pre className="text-diff">
          {entry.diffs[level].map((d, i) => (
            <span
              key={i}
              className={d.added ? "diff-add" : d.removed ? "diff-remove" : ""}
            >
              {d.value}
            </span>
          ))}
        </pre>
        <div className="logical-value-grid">
          {(["numbers", "units", "wording", "identifiers"] as const).map(
            (k) => (
              <div key={k}>
                <b>{k}</b>
                <p>
                  {entry.diffs[k].original.join(" | ") || "−"} →{" "}
                  {entry.diffs[k].revised.join(" | ") || "−"}
                </p>
              </div>
            ),
          )}
        </div>
        <details>
          <summary>Raw source text and provenance</summary>
          <div className="content-columns">
            {[ar, br].map((refs, i) => (
              <pre key={i}>
                {refs
                  .map(
                    (r) =>
                      `Page ${r.page} · ${r.source} · confidence ${r.confidence ?? "native"}\n${r.rawText}`,
                  )
                  .join("\n\n")}
              </pre>
            ))}
          </div>
        </details>
        <Button
          variant="outline"
          disabled={!files || busy}
          onClick={() => void compareRegions()}
        >
          {busy ? "Comparing source regions…" : "Compare aligned regions"}
        </Button>
        {regions && <p role="status">{regions}</p>}
      </div>
      <div className="content-columns">
        <Source
          key={`a-${entry.id}`}
          file={files?.[0] ?? null}
          refs={ar}
          side="Baseline"
        />
        <Source
          key={`b-${entry.id}`}
          file={files?.[1] ?? null}
          refs={br}
          side="Revised"
        />
      </div>
      <details className="panel">
        <summary>
          Excluded regions retained for inspection (
          {model.original.excludedRegions.length} /{" "}
          {model.revised.excludedRegions.length})
        </summary>
        {[model.original, model.revised].map((d) => (
          <div key={d.id}>
            <h3>{d.id}</h3>
            {d.excludedRegions.map((e) => (
              <p key={e.spanId}>
                Page {e.page} · {e.rule} · {e.rawText} · {e.reason}
              </p>
            ))}
          </div>
        ))}
      </details>
    </>
  );
}
