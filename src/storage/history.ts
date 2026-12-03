import Dexie, { type Table } from "dexie";
import { DEFAULT_SETTINGS, type ComparisonResult } from "../types";
interface RetainedDocuments {
  id: string;
  original: File;
  revised: File;
}
class HistoryDB extends Dexie {
  results!: Table<ComparisonResult, string>;
  documents!: Table<RetainedDocuments, string>;
  constructor() {
    super("docinspect-v1");
    this.version(1).stores({ results: "id,timestamp,status", documents: "id" });
    this.version(2)
      .stores({ results: "id,timestamp,status", documents: "id" })
      .upgrade((tx) =>
        tx
          .table("results")
          .toCollection()
          .modify((value) => {
            Object.assign(value, migrateResult(value as ComparisonResult));
          }),
      );
  }
}
const db = new HistoryDB();
export const listHistory = () =>
  db.results
    .orderBy("timestamp")
    .reverse()
    .toArray()
    .then((items) => items.map(migrateResult));
export function migrateResult(value: ComparisonResult): ComparisonResult {
  if (value.schemaVersion === 2 || value.schemaVersion === 3) return value;
  return {
    ...value,
    schemaVersion: 2,
    legacyPageComparison: true,
    logical: undefined,
    visual: undefined,
    settings: {
      ...DEFAULT_SETTINGS,
      ...value.settings,
      comparisonBasis: "visual",
    },
    limitations: [
      ...value.limitations,
      "Legacy schema 1 archive: status comes from page-based comparison. Pagination-independent content alignment has not been run.",
    ],
  };
}
export async function saveHistory(
  result: ComparisonResult,
  files?: [File, File],
) {
  await db.results.put(result);
  if (result.settings.retainDocuments && files)
    await db.documents.put({
      id: result.id,
      original: files[0],
      revised: files[1],
    });
}
export const getRetainedDocuments = (id: string) => db.documents.get(id);
export async function deleteHistory(id: string) {
  await db.transaction("rw", [db.results, db.documents], async () => {
    await db.results.delete(id);
    await db.documents.delete(id);
  });
}
export async function clearLocalData() {
  await db.transaction("rw", [db.results, db.documents], async () => {
    await db.results.clear();
    await db.documents.clear();
  });
  localStorage.removeItem("docinspect-settings");
  localStorage.removeItem("docinspect-interface");
  for (const key of await caches.keys())
    if (key.startsWith("docinspect-")) await caches.delete(key);
}
export function parseResults(json: string): ComparisonResult[] {
  const data: unknown = JSON.parse(json),
    items = Array.isArray(data) ? data : [data];
  if (items.length > 500)
    throw new Error("Import supports up to 500 comparisons.");
  for (const value of items) {
    if (!value || typeof value !== "object") throw new Error("Invalid result");
    const v = value as Partial<ComparisonResult>;
    if (
      ![1, 2, 3].includes(v.schemaVersion ?? 0) ||
      typeof v.id !== "string" ||
      !v.settings ||
      !Array.isArray(v.findings) ||
      !Array.isArray(v.stages) ||
      !Array.isArray(v.matches) ||
      !Array.isArray(v.limitations)
    )
      throw new Error("Unsupported or incomplete comparison schema.");
    if (
      ![
        "BINARY_IDENTICAL",
        "VISUALLY_IDENTICAL",
        "NO_CONTENT_DIFFERENCES_DETECTED",
        "CONTENT_DIFFERENCES_DETECTED",
        "INCONCLUSIVE",
        "PROCESSING_ERROR",
      ].includes(v.status ?? "")
    )
      throw new Error("Invalid result status.");
    if (
      v.status === "BINARY_IDENTICAL" &&
      (!v.binary?.equal ||
        v.binary.differentBytes !== 0 ||
        v.binary.original.hash !== v.binary.revised.hash ||
        v.binary.original.size !== v.binary.revised.size)
    )
      throw new Error("Inconsistent binary identity claim in imported result.");
    if ((v.schemaVersion === 2 || v.schemaVersion === 3) && v.logical) {
      const l = v.logical;
      if (
        !Array.isArray(l.alignments) ||
        !l.summary ||
        !["UNCHANGED", "CHANGED", "INCONCLUSIVE"].includes(l.summary.status)
      )
        throw new Error("Invalid logical comparison schema.");
      for (const d of [l.original, l.revised]) {
        if (
          !d ||
          !d.nodes ||
          !Array.isArray(d.unitIds) ||
          !Array.isArray(d.sectionIds) ||
          !d.coverage ||
          !Array.isArray(d.coverage.missingPages) ||
          !Array.isArray(d.excludedRegions) ||
          !d.nodes[d.rootId]
        )
          throw new Error("Incomplete logical document model.");
        for (const n of Object.values(d.nodes)) {
          if (
            !n ||
            typeof n.rawText !== "string" ||
            typeof n.normalizedText !== "string" ||
            !Array.isArray(n.pages) ||
            !Array.isArray(n.spanIds) ||
            !Array.isArray(n.sourceRefs) ||
            !n.spanIds.every((id) => d.nodes[id])
          )
            throw new Error("Invalid logical source references.");
        }
        if (!d.unitIds.every((id) => d.nodes[id]))
          throw new Error("Unknown logical unit ID.");
      }
      for (const e of l.alignments) {
        if (
          !e ||
          !Array.isArray(e.originalIds) ||
          !Array.isArray(e.revisedIds) ||
          !e.originalIds.every((id) => l.original.nodes[id]) ||
          !e.revisedIds.every((id) => l.revised.nodes[id]) ||
          !Array.isArray(e.reasons) ||
          !Array.isArray(e.structuralChanges) ||
          !e.diffs ||
          !Array.isArray(e.diffs.characters) ||
          !Array.isArray(e.diffs.words)
        )
          throw new Error("Invalid content alignment references.");
        if (v.schemaVersion === 3) {
          const validQuad = (p: unknown) =>
            Array.isArray(p) &&
            p.length === 4 &&
            p.every(
              (q) =>
                Array.isArray(q) && q.length === 2 && q.every(Number.isFinite),
            );
          if (
            !Array.isArray(e.operations) ||
            e.operations.some(
              (o) =>
                !o ||
                typeof o.id !== "string" ||
                o.alignmentId !== e.id ||
                !["INSERT", "DELETE", "REPLACE", "EQUAL"].includes(o.type) ||
                typeof o.originalText !== "string" ||
                typeof o.revisedText !== "string" ||
                !Array.isArray(o.ocrUncertainty) ||
                !Array.isArray(o.originalSources) ||
                !Array.isArray(o.revisedSources) ||
                !Array.isArray(o.originalPages) ||
                !Array.isArray(o.revisedPages) ||
                !Array.isArray(o.originalRegions) ||
                !Array.isArray(o.revisedRegions) ||
                [...o.originalRegions, ...o.revisedRegions].some(
                  (r) =>
                    !r ||
                    !validQuad(r.polygon) ||
                    ![
                      r.x,
                      r.y,
                      r.width,
                      r.height,
                      r.start,
                      r.end,
                      r.page,
                      r.confidence,
                    ].every(Number.isFinite) ||
                    r.width < 0 ||
                    r.height < 0 ||
                    r.start > r.end,
                ) ||
                (o.type === "EQUAL" &&
                  (o.originalRegions.length || o.revisedRegions.length)),
            )
          )
            throw new Error("Invalid localized difference evidence.");
          if (e.sentences !== undefined) {
            const validRange = (
              range: import("../engine/logical/sentences").SentenceRange | null,
              side: "original" | "revised",
            ) =>
              range === null ||
              (!!range &&
                typeof range.text === "string" &&
                Number.isInteger(range.start) &&
                Number.isInteger(range.end) &&
                Number.isInteger(range.count) &&
                range.count > 0 &&
                range.start >= 0 &&
                range.end >= range.start &&
                typeof e.sourceText?.[side] === "string" &&
                e.sourceText[side].slice(range.start, range.end) ===
                  range.text);
            const ids = new Set(e.operations.map((o) => o.id));
            if (
              !Array.isArray(e.sentences) ||
              e.sentences.some(
                (s) =>
                  !s ||
                  typeof s.id !== "string" ||
                  !["EQUAL", "REPLACE", "INSERT", "DELETE"].includes(s.type) ||
                  !Array.isArray(s.operationIds) ||
                  !s.operationIds.every((id) => ids.has(id)) ||
                  !validRange(s.original, "original") ||
                  !validRange(s.revised, "revised"),
              )
            )
              throw new Error("Invalid reconstructed sentence evidence.");
          }
        }
      }
    }
  }
  return (items as ComparisonResult[]).map(migrateResult);
}
