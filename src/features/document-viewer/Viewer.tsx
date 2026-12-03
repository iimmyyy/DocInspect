import {
  ConfigurationSection,
  useConfiguration,
} from "../settings/Configuration";
import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Layers,
  Columns2,
  ScanLine,
} from "lucide-react";
import { Button } from "../../components/ui/button";
import type { ComparisonResult } from "../../types";
import { EngineWorker } from "../../workers/client";
import { TextEvidence } from "./TextEvidence";
import { openPDF, renderPage, paddedPixels } from "../../engine/pdf/document";
import { ContentViewer } from "./ContentViewer";
export function Viewer(props: {
  result: ComparisonResult;
  files: [File, File] | null;
  initialPair?: number;
  initialAlignment?: string;
  initialView?: "logical" | "pages";
  onChange?: (result: ComparisonResult) => void;
}) {
  const [view, setView] = useState(
    props.initialView ?? (props.result.logical ? "logical" : "pages"),
  );
  return (
    <>
      <ConfigurationSection title="รูปแบบการดูเอกสาร" advanced>
        <div className="filterbar">
          <Button
            variant={view === "logical" ? "default" : "outline"}
            disabled={!props.result.logical}
            onClick={() => setView("logical")}
          >
            Sentence comparison
          </Button>
          <Button
            variant={view === "pages" ? "default" : "outline"}
            onClick={() => setView("pages")}
          >
            Original PDF views
          </Button>
        </div>
      </ConfigurationSection>
      {view === "logical" && props.result.logical ? (
        <ContentViewer
          result={props.result}
          files={props.files}
          initialAlignment={props.initialAlignment}
          onChange={props.onChange}
        />
      ) : (
        <PageViewer {...props} />
      )}
    </>
  );
}
function PageViewer({
  result,
  files,
  initialPair = 0,
}: {
  result: ComparisonResult;
  files: [File, File] | null;
  initialPair?: number;
}) {
  const { technical } = useConfiguration();
  const [pair, setPair] = useState(initialPair),
    [zoom, setZoom] = useState(1),
    [mode, setMode] = useState<"side" | "overlay" | "slider">("side"),
    [opacity, setOpacity] = useState(50),
    [highlight, setHighlight] = useState(true),
    [annotations, setAnnotations] = useState(false),
    [showMask, setShowMask] = useState(false),
    [error, setError] = useState(""),
    [region, setRegion] = useState(0),
    [filter, setFilter] = useState("all");
  const maskCanvas = useRef<HTMLDivElement>(null);
  const left = useRef<HTMLDivElement>(null),
    right = useRef<HTMLDivElement>(null),
    aCanvas = useRef<HTMLDivElement>(null),
    bCanvas = useRef<HTMLDivElement>(null);
  const m = result.matches[pair],
    regions = m?.visual?.regions ?? [];
  useEffect(() => {
    if (!files || !m) return;
    const abort = new AbortController();
    let oa: Awaited<ReturnType<typeof openPDF>> | null = null,
      ob: import("../../engine/pdf/document").OpenPDF | null = null;
    const worker = new EngineWorker();
    const rendered: HTMLCanvasElement[] = [];
    setError("");
    void (async () => {
      try {
        oa = await openPDF(files[0], abort.signal);
        ob = await openPDF(files[1], abort.signal);
        for (const [doc, n, target] of [
          [oa, m.original, aCanvas],
          [ob, m.revised, bCanvas],
        ] as const) {
          if (!target.current) continue;
          target.current.replaceChildren();
          if (n) {
            const canvas = await renderPage(
              doc.document,
              n,
              1.4,
              annotations,
              abort.signal,
            );
            if (abort.signal.aborted) {
              canvas.width = canvas.height = 1;
              break;
            }
            target.current.append(canvas);
            canvas.style.width = "100%";
            canvas.style.height = "auto";
            rendered.push(canvas);
          }
        }
        if (showMask && rendered.length === 2 && maskCanvas.current) {
          const [ca, cb] = rendered,
            width = Math.max(ca.width, cb.width),
            height = Math.max(ca.height, cb.height),
            mask = await worker.run<{
              data: Uint8ClampedArray;
              width: number;
              height: number;
            }>({
              kind: "mask",
              input: {
                original: paddedPixels(ca, width, height),
                revised: paddedPixels(cb, width, height),
                width,
                height,
                originalWidth: ca.width,
                originalHeight: ca.height,
                revisedWidth: cb.width,
                revisedHeight: cb.height,
                threshold: 0,
                preprocessing: false,
              },
            });
          if (!abort.signal.aborted) {
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            canvas
              .getContext("2d")!
              .putImageData(
                new ImageData(new Uint8ClampedArray(mask.data), width, height),
                0,
                0,
              );
            canvas.style.width = "100%";
            maskCanvas.current.replaceChildren(canvas);
          }
        }
      } catch (e) {
        if (!abort.signal.aborted)
          setError(e instanceof Error ? e.message : String(e));
      } finally {
        await oa?.destroy();
        await ob?.destroy();
      }
    })();
    return () => {
      abort.abort();
      worker.terminate();
      for (const ref of [aCanvas, bCanvas, maskCanvas])
        for (const canvas of ref.current?.querySelectorAll("canvas") ?? []) {
          canvas.width = canvas.height = 1;
        }
    };
  }, [files, m, annotations, showMask]);
  const navigate = (step: number) => {
    let next = pair + step;
    while (next >= 0 && next < result.matches.length) {
      if (filter === "all" || result.matches[next].type === filter) {
        setPair(next);
        setRegion(0);
        break;
      }
      next += step;
    }
  };
  if (!files)
    return (
      <div className="empty-panel">
        <ScanLine size={38} />
        <h2>Reattach documents to inspect evidence</h2>
        <p>
          History stores results only, unless document retention was explicitly
          enabled. Start a comparison with the original files.
        </p>
      </div>
    );
  if (!m)
    return (
      <div className="empty-panel">
        <h2>No page evidence was rendered</h2>
        <p>
          Binary-identical documents stop before PDF analysis. Quick Verify does
          not render pages.
        </p>
      </div>
    );
  const overlays = (
    <div
      className="region-layer"
      aria-label={`${regions.length} changed regions`}
    >
      {highlight &&
        regions.map((r, i) => (
          <button
            key={i}
            title={`Region ${i + 1}: ${r.pixels} exact changed pixels`}
            aria-label={`Changed region ${i + 1}`}
            className={`region ${region === i ? "active" : ""}`}
            onClick={() => setRegion(i)}
            style={{
              left: `${(100 * r.x) / (m.visual?.width ?? 1)}%`,
              top: `${(100 * r.y) / (m.visual?.height ?? 1)}%`,
              width: `${(100 * r.width) / (m.visual?.width ?? 1)}%`,
              height: `${(100 * r.height) / (m.visual?.height ?? 1)}%`,
            }}
          />
        ))}
    </div>
  );
  return (
    <>
      <ConfigurationSection title="ตัวเลือกภาพเอกสาร" advanced>
        <div className="viewer-toolbar">
          <div className="segmented">
            {[
              [Columns2, "side", "Side by side"],
              [Layers, "overlay", "Overlay"],
              [ScanLine, "slider", "Slider"],
            ].map(([Icon, value, label]) => {
              const I = Icon as typeof Layers;
              return (
                <button
                  key={String(value)}
                  className={mode === value ? "active" : ""}
                  onClick={() => setMode(value as typeof mode)}
                >
                  <I size={15} />
                  {String(label)}
                </button>
              );
            })}
          </div>
          <div className="inline">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
            >
              <Minus size={16} />
            </Button>
            <span>{Math.round(zoom * 100)}%</span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
            >
              <Plus size={16} />
            </Button>
          </div>
          <label className="inline">
            <input
              type="checkbox"
              checked={highlight}
              onChange={(e) => setHighlight(e.target.checked)}
            />
            Regions
          </label>
          <label className="inline">
            <input
              type="checkbox"
              checked={showMask}
              onChange={(e) => setShowMask(e.target.checked)}
            />
            Pixel mask
          </label>
          <label className="inline">
            <input
              type="checkbox"
              checked={annotations}
              onChange={(e) => setAnnotations(e.target.checked)}
            />
            Annotations
          </label>
        </div>
      </ConfigurationSection>
      <div className="pair-navigation">
        <Button
          variant="outline"
          size="sm"
          aria-label="Previous page pair"
          onClick={() => navigate(-1)}
          disabled={pair === 0}
        >
          <ChevronLeft size={16} />
        </Button>
        <select
          aria-label="Page pair"
          value={pair}
          onChange={(e) => setPair(Number(e.target.value))}
        >
          {result.matches.map((p, i) => (
            <option key={p.id} value={i}>
              Baseline {p.original ?? "—"} · Revised {p.revised ?? "—"} ·{" "}
              {p.type.toLowerCase()}
            </option>
          ))}
        </select>
        <Button
          variant="outline"
          size="sm"
          aria-label="Next page pair"
          onClick={() => navigate(1)}
          disabled={pair === result.matches.length - 1}
        >
          <ChevronRight size={16} />
        </Button>
        <ConfigurationSection title="ตัวกรองหน้าเอกสาร" advanced>
          <select
            aria-label="Filter page change"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All page types</option>
            {["MODIFIED", "MOVED", "ADDED", "REMOVED", "UNCHANGED"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </ConfigurationSection>
        {technical && (
          <span className="small muted">
            Pairing score {(m.confidence * 100).toFixed(1)}%
            {m.ambiguous ? " · ambiguous" : ""}
          </span>
        )}
      </div>
      <ConfigurationSection title="การซ้อนภาพ" advanced>
        {mode !== "side" && (
          <label className="opacity-control">
            {mode === "overlay" ? "Revised opacity" : "Reveal revised"}{" "}
            <input
              type="range"
              min="0"
              max="100"
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
            />
            {opacity}%
          </label>
        )}
      </ConfigurationSection>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className={`viewer-panes ${mode}`}>
        <div
          className="viewer-pane"
          ref={left}
          onScroll={() => {
            if (mode === "side" && left.current && right.current) {
              right.current.scrollTop = left.current.scrollTop;
              right.current.scrollLeft = left.current.scrollLeft;
            }
          }}
        >
          <div className="viewer-caption">
            BASELINE · PAGE {m.original ?? "REMOVED"}
          </div>
          <div className="page-evidence" style={{ width: `${zoom * 100}%` }}>
            <div ref={aCanvas} />
            {!m.original && (
              <div className="missing-page">No baseline page</div>
            )}
            {mode === "side" && overlays}
          </div>
        </div>
        <div
          className="viewer-pane"
          ref={right}
          style={
            mode === "side"
              ? undefined
              : mode === "overlay"
                ? { opacity: opacity / 100 }
                : { clipPath: `inset(0 0 0 ${100 - opacity}%)` }
          }
          onScroll={() => {
            if (mode === "side" && left.current && right.current) {
              left.current.scrollTop = right.current.scrollTop;
              left.current.scrollLeft = right.current.scrollLeft;
            }
          }}
        >
          <div className="viewer-caption">
            REVISED · PAGE {m.revised ?? "REMOVED"}
          </div>
          <div className="page-evidence" style={{ width: `${zoom * 100}%` }}>
            <div ref={bCanvas} />
            {showMask && <div className="pixel-mask-layer" ref={maskCanvas} />}
            {!m.revised && <div className="missing-page">No revised page</div>}
            {overlays}
          </div>
        </div>
      </div>
      <ConfigurationSection title="รายละเอียดพิกเซล" advanced>
        <div className="panel viewer-bottom">
          <span>
            <b>{m.visual?.exactPixels.toLocaleString() ?? "—"}</b> exact changed
            pixels · {m.visual?.percentage.toFixed(4) ?? "—"}%
          </span>
          <span>
            {regions.length} regions · tolerant pixels:{" "}
            {m.visual?.tolerantPixels.toLocaleString() ?? "—"}
          </span>
          <div className="inline">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setRegion((r) => Math.max(0, r - 1))}
              disabled={!region}
            >
              Previous region
            </Button>
            <span>
              {regions.length ? region + 1 : 0}/{regions.length}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setRegion((r) => Math.min(regions.length - 1, r + 1))
              }
              disabled={region >= regions.length - 1}
            >
              Next region
            </Button>
          </div>
        </div>
        <p className="small muted">
          Regions use the original exact-comparison raster. Annotation rendering
          is a separate evidence view and does not change the content
          comparison. Overlay scroll positions can differ on unequal page
          dimensions. The optional pixel mask is recomputed at viewer resolution
          and annotation settings.
        </p>
      </ConfigurationSection>
      <TextEvidence result={result} match={m} />
    </>
  );
}
