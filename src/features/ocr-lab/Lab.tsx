import { useRef, useState } from "react";
import { FlaskConical, Play, Download, LoaderCircle } from "lucide-react";
import { Button } from "../../components/ui/button";
import { OCRClient } from "../../engine/ocr/client";
import type { OCREngine, OCRResult } from "../../engine/ocr/types";
import { download } from "../../lib/utils";
export function Lab() {
  const [file, setFile] = useState<File | null>(null),
    [engine, setEngine] = useState<OCREngine>("openthai"),
    [page, setPage] = useState(1),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(""),
    [result, setResult] = useState<OCRResult | null>(null),
    [error, setError] = useState("");
  const client = useRef<OCRClient | null>(null),
    preview = useRef<HTMLDivElement>(null);
  async function run() {
    if (!file) return;
    setBusy(true);
    setResult(null);
    setError("");
    client.current = new OCRClient();
    let canvas: HTMLCanvasElement | null = null;
    try {
      canvas = document.createElement("canvas");
      if (file.name.toLowerCase().endsWith(".pdf")) {
        const { openPDF, renderPage } =
            await import("../../engine/pdf/document"),
          doc = await openPDF(file);
        try {
          canvas = await renderPage(doc.document, page, 2, false);
        } finally {
          await doc.destroy();
        }
      } else {
        const bitmap = await createImageBitmap(file);
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
        bitmap.close();
      }
      if (canvas.width * canvas.height > 24_000_000)
        throw new Error("Choose an image under 24 million pixels.");
      const ctx = canvas.getContext("2d")!,
        pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      if (preview.current) {
        preview.current.replaceChildren(canvas);
        canvas.style.width = "100%";
      }
      const output = await client.current.recognize(
        { rgba: pixels, width: canvas.width, height: canvas.height, page },
        engine,
        false,
        setProgress,
      );
      setResult(output);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      client.current?.dispose();
      setBusy(false);
    }
  }
  return (
    <>
      <div className="notice amber">
        <FlaskConical size={19} />
        <div>
          <b>OpenThai browser proof of concept</b>
          <p>
            OpenThai 2.2.1 is experimental. Python parity and representative
            ground-truth accuracy remain unverified. OpenThai is the primary
            provider; optional Tesseract fallback is available in comparisons.
            This lab runs the selected engine directly, without fallback.
          </p>
        </div>
      </div>
      <div className="panel lab-controls">
        <label className="field">
          Local image or PDF
          <input
            id="benchmark-files"
            type="file"
            accept=".pdf,image/png,image/jpeg"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setResult(null);
            }}
          />
        </label>
        <label className="field">
          Engine
          <select
            value={engine}
            onChange={(e) => setEngine(e.target.value as OCREngine)}
          >
            <option value="openthai">OpenThai 2.2.1 · experimental WASM</option>
            <option value="tesseract">Tesseract.js · Thai + English</option>
          </select>
        </label>
        <label className="field">
          PDF page
          <input
            aria-label="OCR page"
            type="number"
            min="1"
            value={page}
            onChange={(e) => setPage(Math.max(1, Number(e.target.value)))}
          />
        </label>
        <Button onClick={() => void run()} disabled={!file || busy}>
          {busy ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Play size={16} />
          )}
          Run local OCR
        </Button>
        {busy && (
          <Button
            variant="outline"
            onClick={() => {
              client.current?.dispose();
              setBusy(false);
            }}
          >
            Cancel
          </Button>
        )}
      </div>
      {busy && (
        <p role="status" className="muted">
          {progress}
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="lab-grid">
        <div className="panel lab-evidence">
          <div className="section-header">
            <h3>Original source image</h3>
            <span className="badge">Annotations excluded</span>
          </div>
          <div ref={preview} className="lab-image" />
          {!file && (
            <div className="empty-panel">
              <FlaskConical size={32} />
              <p>Select a local source to begin.</p>
            </div>
          )}
        </div>
        <div className="panel lab-output">
          <div className="section-header">
            <h3>OCR output</h3>
            {result && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  download(
                    JSON.stringify(result, null, 2),
                    "docinspect-ocr-evidence.json",
                  )
                }
              >
                <Download size={15} />
                JSON
              </Button>
            )}
          </div>
          {result ? (
            <>
              <p className="badge">{result.modelVersion}</p>
              <div className="stat-row">
                <span>
                  {(result.confidence * 100).toFixed(1)}% mean confidence
                </span>
                <span>{(result.durationMs / 1000).toFixed(2)}s</span>
                <span>{result.lines.length} lines</span>
              </div>
              <pre>{result.text}</pre>
              <details>
                <summary>
                  {result.warnings.length} review flags ·{" "}
                  {result.dropped.length} dropped regions
                </summary>
                {result.warnings.map((w, i) => (
                  <p className="small" key={i}>
                    <b>{w.kind}</b> {w.reason}
                  </p>
                ))}
              </details>
              <details>
                <summary>Bounding boxes and raw readings</summary>
                <pre>{JSON.stringify(result.lines, null, 2)}</pre>
              </details>
            </>
          ) : (
            <p className="muted">
              Results are computed from your selected file. Model downloads and
              initialization are separate from per-page recognition timing.
            </p>
          )}
        </div>
      </div>
      <p className="small muted">
        Model files, runtime assets, and dictionaries are pinned and
        self-hosted. No source files or OCR text leave this device. WebGPU is
        disabled until verified. Recognition confidence is not an accuracy
        score.
      </p>
    </>
  );
}
