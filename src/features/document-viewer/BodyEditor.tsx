import { useEffect, useRef, useState } from "react";
import type { BinaryResult, DocumentInfo } from "../../types";
import type { Bounds } from "../../engine/localization/types";
import { EngineWorker } from "../../workers/client";
import {
  extractPDF,
  openPDF,
  renderPage,
  type OpenPDF,
} from "../../engine/pdf/document";
import { pageLayout } from "../../engine/layout/browser";
import { applyLayoutOverride } from "../../engine/layout/analyze";
import type { LayoutOverride, PageLayout } from "../../engine/layout/types";
import { Button } from "../../components/ui/button";
export function BodyEditor({
  files,
  edits,
  onChange,
}: {
  files: [File, File];
  edits: LayoutOverride[];
  onChange: (edits: LayoutOverride[]) => void;
}) {
  const [side, setSide] = useState<"original" | "revised">("original"),
    [number, setNumber] = useState(1),
    [info, setInfo] = useState<DocumentInfo | null>(null),
    [hash, setHash] = useState(""),
    [layout, setLayout] = useState<PageLayout | null>(null),
    [pdf, setPDF] = useState<OpenPDF | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [mode, setMode] = useState<"inspect" | "body" | "exclude" | "include">(
      "inspect",
    ),
    [draft, setDraft] = useState<Bounds | null>(null);
  const paper = useRef<HTMLDivElement>(null),
    drag = useRef<{ x: number; y: number } | null>(null);
  const file = files[side === "original" ? 0 : 1],
    worker = useRef<EngineWorker | null>(null);
  useEffect(() => {
    const abort = new AbortController(),
      engine = new EngineWorker();
    worker.current = engine;
    let opened: OpenPDF | null = null;
    setBusy(true);
    setError("");
    setInfo(null);
    setLayout(null);
    setPDF(null);
    void (async () => {
      try {
        const binary = await engine.run<BinaryResult>({
          kind: "binary",
          original: file,
          revised: file,
        });
        opened = await openPDF(file, abort.signal);
        const result = await extractPDF(
          opened,
          () => {},
          abort.signal,
          "Layout preview",
        );
        if (abort.signal.aborted) return;
        setHash(binary.original.hash);
        setInfo(result);
        setPDF(opened);
        setNumber(1);
      } catch (e) {
        if (!abort.signal.aborted) setError(String(e));
      } finally {
        if (!abort.signal.aborted) setBusy(false);
      }
    })();
    return () => {
      abort.abort();
      engine.terminate();
      void opened?.destroy();
    };
  }, [file]);
  useEffect(() => {
    if (!pdf || !info) return;
    const abort = new AbortController();
    let canvas: HTMLCanvasElement | null = null;
    setBusy(true);
    void (async () => {
      try {
        const page = info.pages[number - 1];
        const result = await pageLayout(
          pdf.document,
          page,
          worker.current!,
          abort.signal,
        );
        canvas = await renderPage(
          pdf.document,
          number,
          1.25,
          false,
          abort.signal,
        );
        if (abort.signal.aborted) return;
        canvas.style.width = "100%";
        canvas.style.height = "auto";
        paper.current?.replaceChildren(canvas);
        setLayout(result);
      } catch (e) {
        if (!abort.signal.aborted) setError(String(e));
      } finally {
        if (!abort.signal.aborted) setBusy(false);
      }
    })();
    return () => {
      abort.abort();
      if (canvas) canvas.width = canvas.height = 1;
    };
  }, [pdf, info, number]);
  const edit = edits.find(
      (e) => e.side === side && e.documentHash === hash && e.page === number,
    ),
    shown = layout ? applyLayoutOverride(layout, edit) : null;
  const update = (patch: Partial<LayoutOverride>) => {
    if (!hash) return;
    const value: LayoutOverride = {
      documentHash: hash,
      side,
      page: number,
      exclusions: [],
      inclusions: [],
      ...edit,
      ...patch,
    };
    onChange([
      ...edits.filter(
        (e) =>
          !(e.side === side && e.documentHash === hash && e.page === number),
      ),
      value,
    ]);
  };
  const position = (event: React.PointerEvent<SVGSVGElement>) => {
    const b = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(
        0,
        Math.min(
          shown!.width,
          ((event.clientX - b.left) * shown!.width) / b.width,
        ),
      ),
      y: Math.max(
        0,
        Math.min(
          shown!.height,
          ((event.clientY - b.top) * shown!.height) / b.height,
        ),
      ),
    };
  };
  return (
    <section className="panel logical-detail body-editor">
      <h2>Body region preview</h2>
      <p>
        Green regions are included; gray/red regions are ignored. UNKNOWN
        content stays included for review. Titles and scanned requirement tables
        remain eligible. Edits affect this file's pixels and body text when you
        compare; source PDFs remain unchanged.
      </p>
      <div className="filterbar">
        <select
          aria-label="Layout document"
          value={side}
          onChange={(e) => setSide(e.target.value as typeof side)}
        >
          <option value="original">Baseline</option>
          <option value="revised">Revised</option>
        </select>
        <label>
          Page{" "}
          <select
            aria-label="Layout page"
            value={number}
            onChange={(e) => setNumber(Number(e.target.value))}
          >
            {info?.pages.map((p) => (
              <option value={p.page} key={p.page}>
                {p.page}
              </option>
            ))}
          </select>
        </label>
        <select
          aria-label="Draw layout region"
          value={mode}
          onChange={(e) => setMode(e.target.value as typeof mode)}
        >
          <option value="inspect">Inspect regions</option>
          <option value="body">Draw body rectangle</option>
          <option value="exclude">Draw exclusion rectangle</option>
          <option value="include">Draw inclusion rectangle</option>
        </select>
        <Button
          variant="outline"
          size="sm"
          disabled={!edit}
          onClick={() => onChange(edits.filter((e) => e !== edit))}
        >
          Reset this page
        </Button>
      </div>
      {busy && <p role="status">Analyzing layout locally…</p>}
      {error && <p role="alert">{error}</p>}
      <div className="layout-editor-grid">
        <div className="layout-paper">
          <div ref={paper} />
          {shown && (
            <svg
              className={`source-overlay layout-overlay ${mode !== "inspect" ? "drawing" : ""}`}
              viewBox={`0 0 ${shown.width} ${shown.height}`}
              aria-label="Editable body regions"
              onPointerDown={(e) => {
                if (mode === "inspect") return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = position(e);
                setDraft({ ...drag.current, width: 0, height: 0 });
              }}
              onPointerMove={(e) => {
                if (!drag.current) return;
                const p = position(e),
                  a = drag.current;
                setDraft({
                  x: Math.min(a.x, p.x),
                  y: Math.min(a.y, p.y),
                  width: Math.abs(p.x - a.x),
                  height: Math.abs(p.y - a.y),
                });
              }}
              onPointerUp={() => {
                if (draft && draft.width > 3 && draft.height > 3) {
                  if (mode === "body") update({ body: draft });
                  else if (mode === "exclude")
                    update({
                      exclusions: [...(edit?.exclusions ?? []), draft],
                    });
                  else if (mode === "include")
                    update({
                      inclusions: [...(edit?.inclusions ?? []), draft],
                    });
                }
                drag.current = null;
                setDraft(null);
              }}
            >
              {shown.regions.map((r) => (
                <g key={r.id}>
                  <rect
                    x={r.box.x}
                    y={r.box.y}
                    width={r.box.width}
                    height={r.box.height}
                    className={
                      r.included ? "included-region" : "excluded-region"
                    }
                    fill={
                      r.included
                        ? "rgba(34,197,94,.12)"
                        : "rgba(100,116,139,.25)"
                    }
                    stroke={r.included ? "#16a34a" : "#dc2626"}
                    strokeWidth=".7"
                  />
                  <title>
                    {r.kind}: {r.reason}
                  </title>
                </g>
              ))}
              {draft && (
                <rect
                  x={draft.x}
                  y={draft.y}
                  width={draft.width}
                  height={draft.height}
                  fill="rgba(37,99,235,.12)"
                  stroke="#2563eb"
                />
              )}
            </svg>
          )}
        </div>
        <div className="layout-region-list">
          {shown?.regions.map((r) => (
            <label key={r.id}>
              <input
                type="checkbox"
                aria-label={`Include ${r.kind} ${r.id}`}
                checked={r.included}
                onChange={(e) =>
                  update({
                    decisions: { ...edit?.decisions, [r.id]: e.target.checked },
                  })
                }
              />
              <span>
                <b>{r.kind}</b> · {(r.confidence * 100).toFixed(0)}%
                {r.needsReview ? " · NEEDS_REVIEW" : ""}
                <small>{r.reason}</small>
              </span>
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}
