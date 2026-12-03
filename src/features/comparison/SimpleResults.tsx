import type { ComparisonResult } from "../../types";
import { SentenceComparison } from "../document-viewer/SentenceComparison";
import { Button } from "../../components/ui/button";
import { useState } from "react";
export function SimpleResults({
  result,
  onSelect,
  onNew,
  onPages,
}: {
  result: ComparisonResult;
  onSelect: (id: string) => void;
  onNew: () => void;
  onPages: (pair: number) => void;
}) {
  const [visible, setVisible] = useState(10);
  const groups =
      result.logical?.alignments.filter((e) =>
        e.operations?.some((o) => o.type !== "EQUAL"),
      ) ?? [],
    equal = result.status === "BINARY_IDENTICAL",
    error = result.status === "PROCESSING_ERROR",
    unchanged = result.logical?.summary.status === "UNCHANGED",
    visualEqual = result.status === "VISUALLY_IDENTICAL",
    visualOnly = !result.logical && !equal && !error;
  const engines = [
    ...new Set(
      [result.original, result.revised].flatMap((d) =>
        (d?.pages ?? []).flatMap((p) =>
          p.ocr
            ? [
                `${p.ocr.engine === "openthai" ? "OpenThai" : "Tesseract"} · ${p.ocr.modelVersion}`,
              ]
            : [],
        ),
      ),
    ),
  ];
  const hasNativeText = [result.original, result.revised].some((d) =>
    d?.pages.some((p) => p.textSource === "native"),
  );
  return (
    <section className="simple-results" aria-label="ผลเปรียบเทียบเอกสาร">
      <div
        className={`simple-status ${equal || unchanged ? "is-equal" : error ? "is-error" : "is-review"}`}
        data-testid="comparison-status"
        data-status={result.status}
      >
        <h2>
          {equal
            ? "ไม่พบความต่าง"
            : error
              ? "เปรียบเทียบไม่สำเร็จ"
              : visualOnly
                ? visualEqual
                  ? "ภาพเอกสารตรงกัน"
                  : "ตรวจภาพเอกสารเพิ่มเติม"
                : groups.length
                  ? `พบจุดที่อาจต่าง ${groups.length} ข้อ`
                  : unchanged
                    ? "ไม่พบข้อความที่เปลี่ยน"
                    : "ยังยืนยันผลไม่ได้"}
        </h2>
        <p>
          {equal
            ? "ไฟล์ทั้งสองฉบับเหมือนกันทุกไบต์ จึงไม่จำเป็นต้องอ่านหรือเทียบซ้ำ"
            : error
              ? "โปรดตรวจสอบว่าไฟล์ PDF เปิดอ่านได้ แล้วลองอีกครั้ง"
              : visualOnly
                ? visualEqual
                  ? "ภาพที่แสดงตรงกัน แต่รายละเอียดภายในไฟล์อาจแตกต่างกัน"
                  : "ยังไม่มีผลเทียบข้อความ เปิดภาพเอกสารเพื่อตรวจรายละเอียด หรือเปลี่ยนวิธีเปรียบเทียบในการตั้งค่า"
                : groups.length
                  ? "ดูข้อความเดิมและข้อความใหม่คู่กัน แล้วตรวจจุดที่ทำสีไว้"
                  : unchanged
                    ? "ข้อความที่อ่านและจัดเรียงแล้วตรงกัน รูปแบบหน้ากระดาษอาจแตกต่างกัน"
                    : "เอกสารบางส่วนอ่านไม่ชัด ควรตรวจต้นฉบับก่อนสรุปว่าเหมือนกัน"}
        </p>
        {equal ? (
          <Button onClick={onNew}>เปรียบเทียบไฟล์อื่น</Button>
        ) : (
          groups.length > 0 && (
            <Button onClick={() => onSelect(groups[0].id)}>ดูจุดที่ต่าง</Button>
          )
        )}
      </div>
      <div className="simple-file-pair">
        <p>
          <b>ฉบับเดิม</b>
          <br />
          {result.binary?.original.name}
        </p>
        <p>
          <b>ฉบับใหม่</b>
          <br />
          {result.binary?.revised.name}
        </p>
      </div>
      {!equal && (
        <p className="simple-provenance">
          วิธีอ่านข้อความ:{" "}
          {engines.length
            ? engines.join(" / ")
            : hasNativeText
              ? "ข้อความจาก PDF"
              : "ยังไม่ได้อ่านข้อความ"}{" "}
          · ใช้เวลา {(result.durationMs / 1000).toFixed(1)} วินาที
        </p>
      )}
      {!equal && !error && groups.length > 0 && (
        <div className="simple-change-list">
          <h3>รายการที่ควรตรวจ</h3>
          {groups.slice(0, visible).map((entry, index) => {
            const node =
                result.logical!.original.nodes[entry.originalIds[0]] ??
                result.logical!.revised.nodes[entry.revisedIds[0]],
              changed = entry.operations!.filter((o) => o.type !== "EQUAL");
            return (
              <article className="simple-change-card" key={entry.id}>
                <div>
                  <h3>
                    {index + 1}.{" "}
                    {node?.clauseIdentifier
                      ? `ข้อ ${node.clauseIdentifier}`
                      : "ข้อความในเอกสาร"}
                  </h3>
                  <p className="muted">
                    หน้าเดิม {entry.originalPages.join(", ") || "ไม่มี"} →
                    หน้าใหม่ {entry.revisedPages.join(", ") || "ไม่มี"}
                  </p>
                </div>
                <SentenceComparison entry={entry} simple preview />
                <Button variant="outline" onClick={() => onSelect(entry.id)}>
                  เปิดดูในเอกสาร
                </Button>
                <span className="small muted">
                  {changed.some((o) => o.reviewStatus === "NEEDS_REVIEW")
                    ? "ควรตรวจต้นฉบับก่อนยืนยัน"
                    : "ตรวจพบข้อความที่เปลี่ยน"}
                </span>
              </article>
            );
          })}
          {visible < groups.length && (
            <Button variant="outline" onClick={() => setVisible((n) => n + 10)}>
              แสดงเพิ่มอีก 10 ข้อ
            </Button>
          )}
        </div>
      )}
      {visualOnly && result.matches.length > 0 && (
        <Button variant="outline" onClick={() => onPages(0)}>
          เปิดดูภาพเอกสาร
        </Button>
      )}
    </section>
  );
}
