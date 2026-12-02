import { it, expect } from "vitest";
import { compareLogical } from "../engine/logical/align";
import { manualPair } from "../engine/logical/manual";
import { parseResults } from "../storage/history";
import {
  DEFAULT_SETTINGS,
  type ComparisonResult,
  type PageInfo,
} from "../types";
const page = (text: string): PageInfo => ({
  page: 1,
  text,
  normalized: text,
  width: 600,
  height: 800,
  rotation: 0,
  textSource: "native",
  confidence: null,
  boxes: [],
  fingerprint: "",
  perceptualHash: "",
  annotations: 0,
  signatures: 0,
});
it("manual correction invalidates prior equality and preserves displaced/reused source evidence for review", () => {
  const logical = compareLogical(
    [page("1 CPU minimum 12 cores\n2 Warranty minimum 3 years")],
    [page("1 CPU minimum 12 cores\n2 Warranty minimum 3 years")],
  );
  const result: ComparisonResult = {
    schemaVersion: 2,
    appVersion: "test",
    id: "test",
    timestamp: "test",
    durationMs: 0,
    status: "NO_CONTENT_DIFFERENCES_DETECTED",
    settings: DEFAULT_SETTINGS,
    binary: null,
    original: null,
    revised: null,
    matches: [],
    metadata: [],
    findings: logical.findings.map((f) => ({ ...f, review: "accepted" })),
    stages: [],
    limitations: [],
    logical,
  };
  const revised = manualPair(
    result,
    result.findings[0].id,
    result.findings[1].revised!,
  );
  expect(result.logical?.summary.status).toBe("UNCHANGED");
  expect(revised.status).toBe("INCONCLUSIVE");
  expect(revised.findings.every((f) => f.review === "pending")).toBe(true);
  expect(revised.logical?.alignments).toHaveLength(3);
  expect(
    revised.logical?.alignments[0].diffs.words.some(
      (d) => d.added && d.value.includes("Warranty"),
    ),
  ).toBe(true);
  expect(revised.logical?.alignments[1].ambiguous).toBe(true);
  expect(revised.logical?.alignments[2].revisedIds).toEqual(
    result.logical?.alignments[0].revisedIds,
  );
  expect(revised.findings[0].severity).toBe("Unknown");
  expect(
    parseResults(JSON.stringify(revised))[0].logical?.alignments,
  ).toHaveLength(3);
  const invalid = structuredClone(revised);
  invalid.logical!.alignments[0].revisedIds = ["unknown-node"];
  expect(() => parseResults(JSON.stringify(invalid))).toThrow(
    "Invalid content alignment references",
  );
});
