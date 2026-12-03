import type { PageInfo, TextBox } from "../../types";
import { sourceFlow } from "../localization/flow";
import type { LogicalDocument, LogicalNode, SourceReference } from "./types";
import {
  clauseStart,
  clauseNumber,
  fingerprint,
  joinFlow,
  normalizeFlow,
} from "./normalize";
interface Line {
  text: string;
  page: PageInfo;
  boxes: TextBox[];
  blank: boolean;
  table: boolean;
  issue?: string;
  position: number;
}
function median(a: number[]) {
  a = a.slice().sort((x, y) => x - y);
  return a[Math.floor(a.length / 2)] ?? 12;
}
function linesOnPage(page: PageInfo): Line[] {
  const usable = page.boxes.filter(
    (b) =>
      b.text.trim() &&
      Number.isFinite(b.x) &&
      Number.isFinite(b.y) &&
      b.width >= 0 &&
      b.height >= 0,
  );
  if (!usable.length)
    return page.text.split(/\r?\n/).map((text, i) => ({
      text,
      page,
      boxes: [],
      blank: !text.trim(),
      table: /\t|\|/.test(text),
      issue: /\t|\|/.test(text)
        ? "Table cells retained; cross-page table structure requires review."
        : undefined,
      position: i,
    }));
  const h = median(usable.map((b) => b.height).filter((h) => h > 0)),
    rows: { boxes: TextBox[]; y: number }[] = [];
  for (const b of usable.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find(
      (r) => Math.abs(r.y - b.y) <= Math.max(1.5, h * 0.35),
    );
    if (row) row.boxes.push(b);
    else rows.push({ boxes: [b], y: b.y });
  }
  const segments: Line[] = [];
  for (const row of rows) {
    const sorted = row.boxes.sort((a, b) => a.x - b.x);
    let group: TextBox[] = [];
    const finish = () => {
      if (!group.length) return;
      let text = "";
      for (let i = 0; i < group.length; i++) {
        const b = group[i],
          prev = group[i - 1];
        text +=
          (prev &&
          b.x - prev.x - prev.width > h * 0.16 &&
          !text.endsWith(" ") &&
          !b.text.startsWith(" ")
            ? " "
            : "") + b.text;
      }
      segments.push({
        text,
        page,
        boxes: group,
        blank: false,
        table: false,
        position: row.y,
      });
      group = [];
    };
    for (const b of sorted) {
      const prev = group[group.length - 1];
      if (
        prev &&
        b.x - prev.x - prev.width > Math.max(2.5 * h, page.width * 0.045)
      )
        finish();
      group.push(b);
    }
    finish();
  }
  const e = (l: Line) => ({
    left: Math.min(...l.boxes.map((b) => b.x)),
    right: Math.max(...l.boxes.map((b) => b.x + b.width)),
  });
  const left = segments.filter((l) => e(l).right < page.width * 0.53),
    right = segments.filter((l) => e(l).left > page.width * 0.47),
    digits = (ls: Line[]) => {
      const text = ls.map((l) => l.text).join("");
      return (text.match(/[0-9๐-๙]/g)?.length ?? 0) / Math.max(1, text.length);
    };
  const columns =
    left.length >= 3 &&
    right.length >= 3 &&
    median(left.map((l) => e(l).right - e(l).left)) > page.width * 0.22 &&
    median(right.map((l) => e(l).right - e(l).left)) > page.width * 0.22 &&
    digits([...left, ...right]) < 0.22 &&
    Math.max(...left.map((l) => e(l).right)) <
      Math.min(...right.map((l) => e(l).left));
  if (columns) {
    const rest = segments.filter(
      (l) => !left.includes(l) && !right.includes(l),
    );
    const start = Math.min(
        ...left.map((l) => l.position),
        ...right.map((l) => l.position),
      ),
      end = Math.max(
        ...left.map((l) => l.position),
        ...right.map((l) => l.position),
      );
    return [
      ...rest.filter((l) => l.position < start),
      ...left,
      ...right,
      ...rest
        .filter((l) => l.position >= start && l.position <= end)
        .map((l) => ({
          ...l,
          issue:
            "A spanning line intersects detected columns; reading order needs review.",
        })),
      ...rest.filter((l) => l.position > end),
    ];
  }
  const out: Line[] = [];
  for (const row of rows) {
    if (out.length && row.y - out.at(-1)!.position > h * 2.2)
      out.push({
        text: "",
        page,
        boxes: [],
        blank: true,
        table: false,
        position: row.y - h,
      });
    const same = segments.filter((l) => l.position === row.y);
    if (
      same.length === 2 &&
      /^[0-9๐-๙]+(?:\.[0-9๐-๙]+)*[.)]?$/.test(same[0].text.trim()) &&
      Math.min(...same[1].boxes.map((b) => b.x)) < page.width * 0.35
    ) {
      out.push({
        ...same[0],
        text: same.map((l) => l.text).join(" "),
        boxes: same.flatMap((l) => l.boxes),
      });
      continue;
    }
    if (same.length > 1) {
      const text = same.map((l) => l.text).join(" | ");
      out.push({
        text,
        page,
        boxes: same.flatMap((l) => l.boxes),
        blank: false,
        table: true,
        position: row.y,
        issue:
          "Multiple cells/columns retained in row order; table structure requires review.",
      });
    } else if (same[0]) out.push(same[0]);
  }
  return out;
}
export function reconstructDocument(
  pages: PageInfo[],
  documentId = "document",
  minimumConfidence = 75,
): LogicalDocument {
  const model: LogicalDocument = {
    id: documentId,
    rootId: `${documentId}:document`,
    nodes: {},
    unitIds: [],
    sectionIds: [],
    rawText: pages.map((p) => p.text).join("\n\f\n"),
    normalizedText: "",
    excludedRegions: [],
    coverage: {
      totalPages: pages.length,
      usablePages: pages.filter(
        (p) => p.textSource !== "unavailable" || p.layout?.skipOCR,
      ).length,
      missingPages: pages
        .filter(
          (p) =>
            (p.textSource === "unavailable" && !p.layout?.skipOCR) ||
            p.bodyOCRIncomplete,
        )
        .map((p) => p.page),
      uncertainPages: pages
        .filter(
          (p) =>
            (p.confidence !== null && p.confidence < minimumConfidence) ||
            p.ocr?.experimental ||
            p.ocr?.dropped.length ||
            p.layout?.needsReview,
        )
        .map((p) => p.page),
    },
    issues: [],
  };
  const occurrences = new Map<string, number>();
  let order = 0;
  const make = (
    kind: LogicalNode["kind"],
    parentId: string | null,
    scope: string,
    text = "",
    identifier: string | null = null,
  ): LogicalNode => {
    const key = `${kind}:${scope}:${identifier ?? ""}:${normalizeFlow(text)}`,
      occ = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, occ);
    const id =
      kind === "document"
        ? model.rootId
        : `${documentId}:${kind}:${fingerprint(key).slice(0, 20)}:${occ}`;
    const n: LogicalNode = {
      id,
      kind,
      parentId,
      sectionId: "",
      clauseIdentifier: identifier,
      canonicalIdentifier: identifier
        ? (clauseStart(`${identifier} placeholder`)?.canonical ?? identifier)
        : null,
      scope,
      rawText: text,
      normalizedText: normalizeFlow(text),
      fingerprint: fingerprint(normalizeFlow(text)),
      order: order++,
      children: [],
      spanIds: [],
      pages: [],
      sourceRefs: [],
      confidence: null,
      issues: [],
      table: false,
    };
    model.nodes[id] = n;
    if (parentId) model.nodes[parentId].children.push(id);
    return n;
  };
  const root = make("document", null, "document");
  let section = make("section", root.id, "root", "Unsectioned content");
  section.sectionId = section.id;
  model.sectionIds.push(section.id);
  let clause: LogicalNode | null = null,
    paragraph: LogicalNode | null = null;
  const clauseStack: LogicalNode[] = [];
  const all = pages.flatMap(linesOnPage),
    marginKeys = new Map<string, Set<number>>();
  function margin(line: Line) {
    if (!line.boxes.length) return false;
    const y = Math.min(...line.boxes.map((b) => b.y)),
      bottom = Math.max(...line.boxes.map((b) => b.y + b.height));
    return y < line.page.height * 0.09 || bottom > line.page.height * 0.9;
  }
  for (const line of all) {
    if (!margin(line) || clauseStart(line.text)) continue;
    const key = normalizeFlow(line.text);
    if (!key) continue;
    const set = marginKeys.get(key) ?? new Set();
    set.add(line.page.page);
    marginKeys.set(key, set);
  }
  function addSpan(line: Line, exclude?: { rule: string; reason: string }) {
    const parent = paragraph ?? clause ?? section,
      span = make(
        "span",
        exclude ? root.id : parent.id,
        parent.scope,
        line.text,
      );
    span.sectionId = section.id;
    span.pages = [line.page.page];
    span.confidence = line.page.confidence;
    span.table = line.table;
    span.issues = line.issue ? [line.issue] : [];
    span.spanIds = [span.id];
    const parts = line.boxes.length ? line.boxes : [null];
    let offset = 0;
    span.sourceRefs = parts.map((box) => {
      const rawText = box?.text ?? line.text;
      const found = line.text.indexOf(rawText, offset);
      if (found >= 0) offset = found;
      const ref: SourceReference = {
        spanId: span.id,
        page: line.page.page,
        box,
        rawText,
        confidence:
          box?.source === "native"
            ? null
            : (box?.confidence ?? line.page.confidence),
        source: box?.source ?? line.page.textSource,
        offsetStart: offset,
        offsetEnd: offset + rawText.length,
      };
      offset += rawText.length;
      return ref;
    });
    if (exclude) {
      model.excludedRegions.push({
        spanId: span.id,
        page: line.page.page,
        box: line.boxes[0] ?? null,
        rawText: line.text,
        ...exclude,
      });
      return;
    }
    for (const n of [paragraph, clause, section, root])
      if (n) {
        n.spanIds.push(span.id);
        if (!n.pages.includes(line.page.page)) n.pages.push(line.page.page);
        if (line.page.confidence !== null)
          n.confidence = Math.min(n.confidence ?? 100, line.page.confidence);
        if (line.issue && !n.issues.includes(line.issue))
          n.issues.push(line.issue);
        if (
          line.page.textSource === "unavailable" &&
          !n.issues.includes("Unusable/missing text source.")
        )
          n.issues.push("Unusable/missing text source.");
        n.table ||= line.table;
      }
  }
  for (const line of all) {
    const text = line.text.trim();
    if (line.page.textSource === "unavailable") {
      if (text)
        addSpan(line, {
          rule: "UNRELIABLE-TEXT",
          reason:
            "Text source was unusable and OCR did not recover it. Retained as raw evidence, excluded from equivalence claims.",
        });
      continue;
    }
    if (!text) {
      paragraph = null;
      continue;
    }
    const key = normalizeFlow(text),
      number =
        /^(?:[-–—]\s*)?(?:page\s+|หน้า\s*)?[0-9๐-๙]+(?:\s*(?:of|จาก|\/)\s*[0-9๐-๙]+)?\s*[-–—]?$/i.test(
          text,
        ),
      strongPage =
        /^(?:[-–—]\s*[0-9๐-๙]+\s*[-–—]|(?:page|หน้า)\s+[0-9๐-๙]+(?:\s*(?:of|จาก|\/)\s*[0-9๐-๙]+)?)$/i.test(
          text,
        );
    const sequentialPageNumber =
      number &&
      margin(line) &&
      Number(clauseNumber(text).match(/[0-9]+/)?.[0]) === line.page.page &&
      all.filter(
        (other) =>
          margin(other) &&
          other.boxes.length &&
          /^[0-9๐-๙]+(?:\s*\/\s*[0-9๐-๙]+)?$/.test(other.text.trim()) &&
          Number(clauseNumber(other.text).match(/[0-9]+/)?.[0]) ===
            other.page.page &&
          Math.abs(
            other.boxes[0].x / other.page.width -
              line.boxes[0].x / line.page.width,
          ) < 0.04 &&
          Math.abs(
            other.boxes[0].y / other.page.height -
              line.boxes[0].y / line.page.height,
          ) < 0.04,
      ).length >= 3;
    if (
      (margin(line) && number && (strongPage || sequentialPageNumber)) ||
      (!line.boxes.length && strongPage)
    ) {
      addSpan(line, {
        rule: "PAGE-NUMBER-MARGIN",
        reason:
          "Explicit page marker or a margin number with at least three position-consistent sequential page labels. Raw evidence retained.",
      });
      continue;
    }
    const repeated =
      (marginKeys.get(key)?.size ?? 0) >=
      Math.max(3, Math.ceil(pages.length * 0.6));
    if (
      margin(line) &&
      repeated &&
      !clauseStart(text) &&
      !/[0-9๐-๙]|must|shall|ต้อง|ไม่น้อยกว่า|ไม่เกิน|GHz|GB|kg/i.test(text)
    ) {
      addSpan(line, {
        rule: "REPEATED-MARGIN-CONSENSUS",
        reason: /ลงชื่อ|signature|signed by/i.test(text)
          ? "Repeated signature-area boilerplate retained outside logical flow."
          : "Repeated margin text across at least 60% (minimum 3) pages. Excluded conservatively; evidence retained.",
      });
      continue;
    }
    const heading =
      /^(?:section|chapter|part|หมวด(?:ที่)?|ส่วนที่|บทที่|ภาค(?:ที่)?)\s*[0-9๐-๙IVXก-ฮ]*[.:\s]+\S/i.test(
        text,
      );
    if (heading) {
      clause = null;
      paragraph = null;
      clauseStack.length = 0;
      section = make("section", root.id, key, text);
      section.sectionId = section.id;
      model.sectionIds.push(section.id);
      const p = make("paragraph", section.id, key);
      p.sectionId = section.id;
      paragraph = p;
      addSpan(line);
      model.unitIds.push(p.id);
      paragraph = null;
      continue;
    }
    const start = line.table ? null : clauseStart(text);
    if (start) {
      paragraph = null;
      const parentNumber = start.canonical.includes(".")
        ? start.canonical.slice(0, start.canonical.lastIndexOf("."))
        : null;
      const parent = parentNumber
        ? clauseStack
            .slice()
            .reverse()
            .find((n) => n.canonicalIdentifier === parentNumber)
        : null;
      const scope =
        section.normalizedText +
        " / " +
        (parent?.canonicalIdentifier ?? "root") +
        " / " +
        normalizeFlow(
          parent?.spanIds.map((id) => model.nodes[id].rawText).join(" ") ?? "",
        ).slice(0, 100);
      clause = make(
        "clause",
        parent?.id ?? section.id,
        scope,
        "",
        start.original,
      );
      clause.sectionId = section.id;
      clause.canonicalIdentifier = start.canonical;
      clauseStack.push(clause);
      model.unitIds.push(clause.id);
      paragraph = make("paragraph", clause.id, scope);
      paragraph.sectionId = section.id;
      addSpan(line);
      continue;
    }
    if (!paragraph || line.table !== paragraph.table) {
      paragraph = make(
        "paragraph",
        clause?.id ?? section.id,
        clause?.scope ?? section.normalizedText,
      );
      paragraph.sectionId = section.id;
      if (!clause) model.unitIds.push(paragraph.id);
    }
    addSpan(line);
  }
  for (const n of Object.values(model.nodes)) {
    if (n.kind === "span") continue;
    const spans = n.spanIds.map((id) => model.nodes[id]);
    n.rawText = spans.map((s) => s.rawText).join("\n");
    let flow = "";
    for (let i = 0; i < spans.length; i++) {
      let text = spans[i].rawText;
      if (n.kind === "clause" && i === 0)
        text = clauseStart(text)?.body ?? text;
      flow = joinFlow(flow, text);
    }
    n.normalizedText = normalizeFlow(flow);
    if (model.unitIds.includes(n.id)) {
      const sourced = sourceFlow(spans, n.kind === "clause");
      n.normalizedText = sourced.text;
      n.textMap = sourced.map;
    }
    n.fingerprint = fingerprint(n.normalizedText);
  }
  // Parent clauses contain their own body only; child clauses remain independent units.
  model.normalizedText = model.unitIds
    .map((id) => model.nodes[id].normalizedText)
    .join(" ");
  if (model.coverage.missingPages.length)
    model.issues.push(
      "Logical reconstruction has missing/unreliable text pages.",
    );
  if (all.some((l) => l.issue))
    model.issues.push(
      "Complex table/column reading order is retained but requires manual inspection.",
    );
  return model;
}
