import type { ComparisonResult } from "../../types";
export function OCRSummary({ result }: { result: ComparisonResult }) {
  const pages = [
      ...(result.original?.pages ?? []),
      ...(result.revised?.pages ?? []),
    ],
    ocr = pages.flatMap((p) => (p.ocr ? [p.ocr] : []));
  if (!pages.length) return null;
  return (
    <div className="panel ocr-summary">
      <div>
        <span>Reliable native text</span>
        <b>
          {pages.filter((p) => p.textSource === "native").length} /{" "}
          {pages.length} pages
        </b>
      </div>
      <div>
        <span>OCR pages</span>
        <b>{ocr.length ? `${ocr.length} processed` : "Not run"}</b>
        <p>{[...new Set(ocr.map((o) => o.modelVersion))].join(" · ")}</p>
      </div>
      <div>
        <span>OCR mean confidence · not accuracy</span>
        <b>
          {ocr.length
            ? `${((100 * ocr.reduce((sum, o) => sum + o.confidence, 0)) / ocr.length).toFixed(1)}%`
            : "Not available"}
        </b>
        <p>
          {pages.filter((p) => p.textSource === "unavailable").length} pages
          without reliable text
        </p>
      </div>
    </div>
  );
}
