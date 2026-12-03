import { useConfiguration } from "../settings/Configuration";
import { useEffect, useRef, useState } from "react";
import type { PageInfo } from "../../types";
import type { DiffOperation } from "../../engine/localization/types";
import type { SourceReference } from "../../engine/logical/types";
import { openPDF, renderPage, type OpenPDF } from "../../engine/pdf/document";
import { Button } from "../../components/ui/button";
export interface OverlayOptions {
  differences: boolean;
  annotations: boolean;
  ignored: boolean;
  ocr: boolean;
  fragments: boolean;
}
function Paper({
  pdf,
  page,
  operations,
  side,
  options,
  refs,
  zoom,
  selected,
}: {
  pdf: OpenPDF;
  page: PageInfo;
  operations: DiffOperation[];
  side: "original" | "revised";
  options: OverlayOptions;
  refs: SourceReference[];
  zoom: number;
  selected?: string;
}) {
  const { technical } = useConfiguration();
  const target = useRef<HTMLDivElement>(null),
    [rendered, setRendered] = useState(0),
    [error, setError] = useState("");
  useEffect(() => {
    if (!selected) return;
    const frame = requestAnimationFrame(() => {
      const polygon = target.current?.parentElement?.querySelector(
          `[data-operation-id="${CSS.escape(selected)}"]`,
        ),
        scroller = target.current?.closest(".source-pages");
      if (!polygon || !scroller) return;
      const p = polygon.getBoundingClientRect(),
        s = scroller.getBoundingClientRect();
      scroller.scrollTo({
        top: scroller.scrollTop + p.top - s.top - scroller.clientHeight * 0.35,
        left: Math.max(
          0,
          scroller.scrollLeft + p.left - s.left - scroller.clientWidth * 0.3,
        ),
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected, page.page, zoom, rendered]);
  useEffect(() => {
    const abort = new AbortController();
    let canvas: HTMLCanvasElement | null = null;
    setError("");
    void renderPage(
      pdf.document,
      page.page,
      Math.min(3, 1.5 * zoom),
      options.annotations,
      abort.signal,
    )
      .then((c) => {
        canvas = c;
        if (abort.signal.aborted) {
          c.width = c.height = 1;
          return;
        }
        c.style.width = "100%";
        c.style.height = "auto";
        target.current?.replaceChildren(c);
        setRendered((n) => n + 1);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(String(e));
      });
    return () => {
      abort.abort();
      if (canvas) canvas.width = canvas.height = 1;
    };
  }, [pdf, page.page, options.annotations, zoom]);
  const changed = operations
    .filter((op) => op.type !== "EQUAL")
    .flatMap((op) =>
      (side === "original" ? op.originalRegions : op.revisedRegions)
        .filter(
          (r) =>
            r.page === page.page &&
            (r.quality === "exact" || r.quality === "aligned"),
        )
        .map((r) => ({ op, r })),
    );
  return (
    <div className="source-page">
      <p>
        {technical
          ? `${side === "original" ? "Baseline" : "Revised"} · page ${page.page} · ${refs.filter((r) => r.page === page.page).length} source fragments`
          : `หน้า ${page.page}`}
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="source-page-inner" style={{ width: `${zoom * 100}%` }}>
        <div ref={target} />
        <svg
          className="source-overlay"
          viewBox={`0 0 ${page.width} ${page.height}`}
          aria-label={`${side} page ${page.page} difference overlays`}
        >
          {options.ignored &&
            page.layout?.regions
              .filter((r) => !r.included)
              .map((r) => (
                <g key={r.id} className="ignored-region">
                  <rect
                    x={r.box.x}
                    y={r.box.y}
                    width={r.box.width}
                    height={r.box.height}
                    fill="rgba(100,116,139,.2)"
                    stroke="#64748b"
                    strokeDasharray="3 2"
                  />
                  <title>
                    {r.kind}: {r.reason}
                  </title>
                </g>
              ))}
          {options.ocr &&
            page.boxes
              .filter((b) => b.source === "ocr" || b.ocrLineIndex !== undefined)
              .map((b, i) => (
                <rect
                  key={i}
                  className="ocr-debug-box"
                  x={b.x}
                  y={b.y}
                  width={b.width}
                  height={b.height}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth=".6"
                />
              ))}
          {options.fragments &&
            refs
              .filter((r) => r.page === page.page && r.box)
              .map((r, i) => (
                <rect
                  key={i}
                  className="matched-fragment-box"
                  x={r.box!.x}
                  y={r.box!.y}
                  width={r.box!.width}
                  height={r.box!.height}
                  fill="rgba(56,189,248,.15)"
                  stroke="#0284c7"
                  strokeWidth=".6"
                />
              ))}
          {options.differences &&
            changed.map(({ op, r }, i) => (
              <polygon
                key={`${op.id}:${i}`}
                className={`diff-highlight ${side}`}
                data-operation-id={op.id}
                data-operation={op.type}
                data-box-id={r.boxId}
                data-start={r.start}
                data-end={r.end}
                data-localization={r.quality}
                data-review={op.reviewStatus}
                points={r.polygon.map((p) => p.join(",")).join(" ")}
                fill={
                  side === "original"
                    ? "rgba(239, 68, 68, 0.35)"
                    : "rgba(250, 204, 21, 0.45)"
                }
                stroke={
                  op.id === selected
                    ? side === "original"
                      ? "#dc2626"
                      : "#ca8a04"
                    : "none"
                }
                strokeWidth=".5"
              >
                <title>
                  {op.type}:{" "}
                  {side === "original" ? op.originalText : op.revisedText} ·{" "}
                  {r.quality} ({r.method}) · {op.reviewStatus}
                </title>
              </polygon>
            ))}
        </svg>
      </div>
    </div>
  );
}
export function PDFSource({
  file,
  pages,
  refs,
  operations,
  side,
  focusPages,
  focusKey,
  options,
  zoom,
  selected,
}: {
  file: File | null;
  pages: PageInfo[];
  refs: SourceReference[];
  operations: DiffOperation[];
  side: "original" | "revised";
  focusPages: number[];
  focusKey: string;
  options: OverlayOptions;
  zoom: number;
  selected?: string;
}) {
  const { technical } = useConfiguration();
  const label = technical
      ? side === "original"
        ? "Baseline"
        : "Revised"
      : side === "original"
        ? "ฉบับเดิม"
        : "ฉบับใหม่",
    focusPageKey = focusPages.join(","),
    [pdf, setPDF] = useState<OpenPDF | null>(null),
    [error, setError] = useState(""),
    [page, setPage] = useState(
      focusPages.length > 1 ? "all" : String(focusPages[0] ?? 1),
    );
  useEffect(() => {
    const values = focusPageKey.split(",").filter(Boolean);
    setPage(values.length > 1 ? "all" : (values[0] ?? "1"));
  }, [focusKey, focusPageKey]);
  useEffect(() => {
    if (!file) return;
    const abort = new AbortController();
    let opened: OpenPDF | null = null;
    setPDF(null);
    setError("");
    void openPDF(file, abort.signal)
      .then((p) => {
        opened = p;
        if (!abort.signal.aborted) setPDF(p);
        else void p.destroy();
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(String(e));
      });
    return () => {
      abort.abort();
      void opened?.destroy();
    };
  }, [file]);
  const shown =
      page === "all"
        ? pages.filter((p) => focusPages.includes(p.page))
        : pages.filter((p) => p.page === Number(page)),
    at = page === "all" ? (focusPages[0] ?? 1) : Number(page);
  return (
    <section className="content-source">
      <h3>
        {label} · {technical ? "pages" : "หน้า"}{" "}
        {shown.map((p) => p.page).join(", ") || "—"}
      </h3>
      <div className="source-navigation">
        <Button
          variant="outline"
          size="sm"
          aria-label={`Previous ${label} page`}
          disabled={at <= 1}
          onClick={() => setPage(String(at - 1))}
        >
          ‹
        </Button>
        <label>
          {technical ? "Source page" : "เลือกหน้า"}{" "}
          <select
            aria-label={`${label} source page`}
            value={page}
            onChange={(e) => setPage(e.target.value)}
          >
            <option value="all">
              {technical ? "All linked source pages" : "ทุกหน้าที่เกี่ยวข้อง"}
            </option>
            {pages.map((p) => (
              <option value={p.page} key={p.page}>
                {technical ? "Page" : "หน้า"} {p.page}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="outline"
          size="sm"
          aria-label={`Next ${label} page`}
          disabled={at >= pages.length}
          onClick={() => setPage(String(at + 1))}
        >
          ›
        </Button>
      </div>
      {!file && <p>Reattach the original PDFs to inspect source pages.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="source-pages">
        {pdf &&
          shown.map((p) => (
            <Paper
              key={p.page}
              pdf={pdf}
              page={p}
              refs={refs}
              operations={operations}
              side={side}
              options={options}
              zoom={zoom}
              selected={selected}
            />
          ))}
      </div>
    </section>
  );
}
