import { useMemo, useState } from "react";
import type { ComparisonResult } from "../../types";
import { sourcesFor, textFor } from "../../engine/logical/types";
import { openPDF } from "../../engine/pdf/document";
import { SourceRegionComparator } from "../../engine/visual/regions";
import { EngineWorker } from "../../workers/client";
import { Button } from "../../components/ui/button";
import { PDFSource, type OverlayOptions } from "./PDFSource";
import {
  SentenceComparison,
  ReconstructedDocumentText,
} from "./SentenceComparison";
import { TEXT_POLICY } from "../../engine/logical/normalize";
import {
  ConfigurationSection,
  useConfiguration,
} from "../settings/Configuration";
export function ContentViewer({
  result,
  files,
  initialAlignment,
  onChange,
}: {
  result: ComparisonResult;
  files: [File, File] | null;
  initialAlignment?: string;
  onChange?: (result: ComparisonResult) => void;
}) {
  const { technical } = useConfiguration();
  const model = result.logical!,
    all = useMemo(
      () =>
        model.alignments
          .flatMap((e) => e.operations ?? [])
          .filter((o) => o.type !== "EQUAL"),
      [model],
    );
  const [id, setId] = useState(
      initialAlignment ?? all[0]?.alignmentId ?? model.alignments[0]?.id ?? "",
    ),
    [selected, setSelected] = useState<string | null>(
      initialAlignment
        ? (model.alignments
            .find((e) => e.id === initialAlignment)
            ?.operations?.find((o) => o.type !== "EQUAL")?.id ?? null)
        : (all[0]?.id ?? null),
    ),
    [options, setOptions] = useState<OverlayOptions>({
      differences: true,
      annotations: false,
      ignored: false,
      ocr: false,
      fragments: false,
    }),
    [zoom, setZoom] = useState(1),
    [regions, setRegions] = useState(""),
    [busy, setBusy] = useState(false);
  const entry =
      model.alignments.find((e) => e.id === id) ?? model.alignments[0],
    active = all.find((o) => o.id === selected),
    activeIndex = all.findIndex((o) => o.id === selected);
  if (!entry)
    return (
      <p>
        No comparable body text is available. Inspect layout exclusions and
        unresolved OCR coverage in the overview.
      </p>
    );
  const groups = model.alignments.filter((e) =>
      e.operations?.some((o) => o.type !== "EQUAL"),
    ),
    groupIndex = groups.findIndex((e) => e.id === entry.id);
  const chooseGroup = (index: number) => {
    const group = groups[index];
    if (group) {
      setId(group.id);
      setSelected(
        group.operations?.find((o) => o.type !== "EQUAL")?.id ?? null,
      );
      setRegions("");
    }
  };
  const ar = sourcesFor(model.original, entry.originalIds),
    br = sourcesFor(model.revised, entry.revisedIds),
    choose = (i: number) => {
      const op = all[i];
      if (op) {
        setSelected(op.id);
        setId(op.alignmentId);
        setRegions("");
      }
    };
  const compareRegions = async () => {
    if (!files) return;
    setBusy(true);
    const worker = new EngineWorker(),
      abort = new AbortController();
    let a: Awaited<ReturnType<typeof openPDF>> | null = null,
      b: Awaited<ReturnType<typeof openPDF>> | null = null;
    try {
      a = await openPDF(files[0]);
      b = await openPDF(files[1]);
      const comparator = new SourceRegionComparator(
        a.document,
        b.document,
        worker,
        abort.signal,
      );
      try {
        const evidence = await comparator.compare(ar, br);
        setRegions(
          evidence.result
            ? `${evidence.result.exactPixels.toLocaleString()} / ${evidence.result.totalPixels.toLocaleString()} exact pixels differ. Source-region rasters are independent of lexical body changes.`
            : `Unresolved: ${evidence.reason}`,
        );
      } finally {
        comparator.dispose();
      }
    } catch (e) {
      setRegions(String(e));
    } finally {
      worker.terminate();
      await Promise.allSettled([a?.destroy(), b?.destroy()]);
      setBusy(false);
    }
  };
  const review = (status: "accepted" | "dismissed") => {
    if (!active || !onChange) return;
    onChange({
      ...result,
      logical: {
        ...model,
        alignments: model.alignments.map((e) =>
          e.id === active.alignmentId
            ? {
                ...e,
                operations: e.operations?.map((op) =>
                  op.id === active.id ? { ...op, reviewStatus: status } : op,
                ),
              }
            : e,
        ),
      },
    });
  };
  const recheck = async () => {
    if (!active || !files || !onChange) return;
    setBusy(true);
    try {
      const { manualRecheck } =
        await import("../../engine/localization/recheck");
      const updated = await manualRecheck(result, files, active.id, (p) =>
        setRegions(p.detail),
      );
      onChange(updated);
      setRegions(
        "Selected source regions reprocessed. Authoritative text was retained; review any recognition disagreement.",
      );
    } catch (e) {
      setRegions(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <section className="panel logical-detail">
        <h2>
          {technical ? "Content-linked comparison" : "ดูข้อความที่เปลี่ยน"}
        </h2>
        {technical && (
          <p className="small">
            Compare reconstructed sentences and requirements first, then inspect
            changed words and their PDF sources.
          </p>
        )}
        {model.textPolicy !== TEXT_POLICY && (
          <p className="notice amber">
            This saved result predates sentence-first Thai spacing
            normalization. Re-run with the original PDFs to compare
            reconstructed sentences.
          </p>
        )}
        <ConfigurationSection title="เลือกข้อและข้อมูลการจับคู่" advanced>
          {" "}
          <label>
            Logical alignment{" "}
            <select
              aria-label="Logical alignment"
              value={entry.id}
              onChange={(e) => {
                setId(e.target.value);
                setSelected(
                  model.alignments
                    .find((a) => a.id === e.target.value)
                    ?.operations?.find((o) => o.type !== "EQUAL")?.id ?? null,
                );
                setRegions("");
              }}
            >
              {model.alignments.map((e, i) => (
                <option value={e.id} key={e.id}>
                  {i + 1}. {e.contentChange} ·{" "}
                  {(
                    textFor(model.original, e.originalIds) ||
                    textFor(model.revised, e.revisedIds)
                  ).slice(0, 90)}{" "}
                  · pages {e.originalPages.join(",") || "−"} →{" "}
                  {e.revisedPages.join(",") || "−"}
                </option>
              ))}
            </select>
          </label>
          <p>
            <b>{entry.contentChange}</b> ·{" "}
            {entry.structuralChanges.join(" · ") ||
              "No structural changes detected"}{" "}
            · {entry.topology} · {entry.method} · score {entry.score.toFixed(3)}
          </p>
        </ConfigurationSection>
        {!technical && (
          <p>
            รายการ {Math.max(1, groupIndex + 1)} จาก {groups.length || 1} ข้อ ·
            หน้าเดิม {entry.originalPages.join(", ") || "ไม่มี"} → หน้าใหม่{" "}
            {entry.revisedPages.join(", ") || "ไม่มี"}
          </p>
        )}
        <div className="difference-navigation">
          <Button
            variant="outline"
            size="sm"
            aria-label={technical ? "Previous difference" : "ข้อก่อนหน้า"}
            disabled={technical ? activeIndex <= 0 : groupIndex <= 0}
            onClick={() =>
              technical ? choose(activeIndex - 1) : chooseGroup(groupIndex - 1)
            }
          >
            {technical ? "Previous difference" : "← ข้อก่อนหน้า"}
          </Button>
          <ConfigurationSection title="เลือกผลต่างแบบละเอียด" advanced>
            {" "}
            <label>
              Difference{" "}
              <select
                aria-label="Selected difference"
                value={active?.id ?? ""}
                onChange={(e) =>
                  choose(all.findIndex((o) => o.id === e.target.value))
                }
              >
                <option value="" disabled>
                  {all.length
                    ? "Select a difference"
                    : result.schemaVersion === 3
                      ? "No body text differences"
                      : "Archive has no localized differences"}
                </option>
                {all.map((op, i) => (
                  <option key={op.id} value={op.id}>
                    {i + 1}. {op.type}: {op.originalText.slice(0, 40) || "∅"} →{" "}
                    {op.revisedText.slice(0, 40) || "∅"} · {op.reviewStatus}
                  </option>
                ))}
              </select>
            </label>
          </ConfigurationSection>{" "}
          <Button
            variant="outline"
            size="sm"
            aria-label={technical ? "Next difference" : "ข้อถัดไป"}
            disabled={
              technical
                ? !all.length || activeIndex >= all.length - 1
                : !groups.length || groupIndex >= groups.length - 1
            }
            onClick={() =>
              technical
                ? choose(activeIndex < 0 ? 0 : activeIndex + 1)
                : chooseGroup(groupIndex < 0 ? 0 : groupIndex + 1)
            }
          >
            {technical ? "Next difference" : "ข้อถัดไป →"}
          </Button>
        </div>
        {result.schemaVersion !== 3 && (
          <p className="notice amber">
            This archive predates localized difference evidence. Re-run
            comparison with the original PDFs to obtain precise highlights.
          </p>
        )}
        <ConfigurationSection title="การแสดงผลเอกสาร" advanced>
          {" "}
          <div className="overlay-options">
            {(
              [
                ["differences", "Show differences"],
                ["annotations", "Show original annotations"],
                ["ignored", "Show ignored regions"],
                ["ocr", "Show OCR bounding boxes"],
                ["fragments", "Show matched source fragments"],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={options[key]}
                  onChange={(e) =>
                    setOptions({ ...options, [key]: e.target.checked })
                  }
                />
                {label}
              </label>
            ))}
            <label>
              Zoom{" "}
              <select
                aria-label="Viewer zoom"
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((z) => (
                  <option key={z} value={z}>
                    {Math.round(z * 100)}%
                  </option>
                ))}
              </select>
            </label>
          </div>
        </ConfigurationSection>
        <ConfigurationSection title="รายละเอียดและการตรวจซ้ำ" advanced>
          {" "}
          <p className="small muted">
            Red: deleted/replaced baseline text. Yellow: inserted/replaced
            revised text. Equal text is never highlighted. PDF glyph metrics are
            exact source positions; CTC/Tesseract alignment is labeled aligned
            and still requires OCR/source review.
          </p>
          {options.fragments && (
            <p className="notice amber">
              Debug evidence mode: blue matching-fragment boxes include
              unchanged text. They are not difference highlights.
            </p>
          )}
          {active ? (
            <>
              <div className="filterbar">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || !files || !onChange}
                  onClick={() => void recheck()}
                >
                  Recheck selected difference
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!onChange}
                  onClick={() => review("accepted")}
                >
                  Mark difference reviewed
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!onChange}
                  onClick={() => review("dismissed")}
                >
                  Dismiss difference
                </Button>
              </div>
              <p>
                <b>{active.type}</b> · localization{" "}
                <b>{active.localizationQuality}</b> · {active.reviewStatus} ·
                pages {active.originalPages.join(",") || "−"} →{" "}
                {active.revisedPages.join(",") || "−"}
              </p>
              <pre className="precise-text">
                {active.originalText && (
                  <span className="precise-delete">{active.originalText}</span>
                )}
                {active.originalText && active.revisedText ? " → " : ""}
                {active.revisedText && (
                  <span className="precise-insert">{active.revisedText}</span>
                )}
              </pre>
              {active.ocrUncertainty.map((reason, i) => (
                <p className="small" key={i}>
                  Review: {reason}
                </p>
              ))}
              {active.localizationQuality === "unavailable" && (
                <p className="notice amber">
                  Precise localization is unavailable for some changed text. No
                  line-width subdivision or whole-line replacement highlight is
                  shown. Any available aligned pieces remain provisional.
                </p>
              )}
            </>
          ) : (
            <p>
              No non-equal operation in this alignment. Unchanged source text
              has no colored overlay.
            </p>
          )}
          {entry.reasons.map((r) => (
            <p className="small" key={r}>
              Review: {r}
            </p>
          ))}
        </ConfigurationSection>
        {!technical &&
          (entry.needsReview || active?.reviewStatus === "NEEDS_REVIEW") && (
            <p className="simple-review-note">
              เอกสารบางส่วนอ่านจากภาพสแกน กรุณาตรวจต้นฉบับก่อนยืนยัน
            </p>
          )}
        <SentenceComparison
          entry={entry}
          selected={active?.id}
          simple={!technical}
        />
        {model.textPolicy === TEXT_POLICY && (
          <ReconstructedDocumentText model={model} />
        )}
        <ConfigurationSection title="หลักฐานทางเทคนิค" advanced>
          {" "}
          <details>
            <summary>Fine text evidence and raw source provenance</summary>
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
        </ConfigurationSection>
      </section>
      <div className="content-columns">
        <PDFSource
          file={files?.[0] ?? null}
          pages={result.original?.pages ?? []}
          refs={ar}
          operations={all}
          side="original"
          focusPages={
            active?.originalPages.length
              ? active.originalPages
              : entry.originalPages
          }
          focusKey={active?.id ?? entry.id}
          options={options}
          zoom={zoom}
          selected={active?.id}
        />
        <PDFSource
          file={files?.[1] ?? null}
          pages={result.revised?.pages ?? []}
          refs={br}
          operations={all}
          side="revised"
          focusPages={
            active?.revisedPages.length
              ? active.revisedPages
              : entry.revisedPages
          }
          focusKey={active?.id ?? entry.id}
          options={options}
          zoom={zoom}
          selected={active?.id}
        />
      </div>
      <ConfigurationSection title="บริเวณที่ไม่นำมาเทียบ" advanced>
        <details className="panel logical-detail">
          <summary>Layout exclusions and retained evidence</summary>
          {[result.original, result.revised].map((d, i) => (
            <div key={i}>
              <h3>{i ? "Revised" : "Baseline"}</h3>
              {d?.pages.flatMap((p) =>
                (p.layout?.regions ?? [])
                  .filter((r) => !r.included || r.needsReview)
                  .map((r) => (
                    <p key={`${p.page}:${r.id}`}>
                      Page {p.page} · {r.kind} ·{" "}
                      {r.included ? "included for review" : "excluded"} ·{" "}
                      {r.reason}
                    </p>
                  )),
              )}
            </div>
          ))}
        </details>
      </ConfigurationSection>
    </>
  );
}
