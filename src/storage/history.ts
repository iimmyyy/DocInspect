import Dexie, { type Table } from "dexie";
import type { ComparisonResult } from "../types";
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
  }
}
const db = new HistoryDB();
export const listHistory = () =>
  db.results.orderBy("timestamp").reverse().toArray();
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
      v.schemaVersion !== 1 ||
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
  }
  return items as ComparisonResult[];
}
