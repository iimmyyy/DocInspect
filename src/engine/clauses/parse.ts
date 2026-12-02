import { analyzeRequirement } from "../rules/analyze";
import { normalizeText, similarity } from "../text/diff";
import type { Clause, Finding, PageInfo } from "../../types";
import { canonical } from "../ocr/openthai/text";
export const arabicDigits = (s: string) =>
  s.replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0x0e50));
export function parseClauses(pages: PageInfo[]): Clause[] {
  const out: Clause[] = [];
  let current: Clause | undefined;
  for (const page of pages)
    for (const line of canonical(page.text).split("\n")) {
      const m = line.match(/^\s*([0-9๐-๙]+(?:\.[0-9๐-๙]+)*)(?:[.)])?\s+(.+)$/);
      if (m) {
        const id = arabicDigits(m[1]);
        current = {
          id,
          parent: id.includes(".") ? id.slice(0, id.lastIndexOf(".")) : null,
          title: m[2].slice(0, 140),
          content: m[2],
          pages: [page.page],
          confidence: page.confidence,
          boxes: page.boxes.filter((b) => b.text.includes(m[1])),
        };
        out.push(current);
      } else if (current && line.trim()) {
        current.content += `\n${line}`;
        if (!current.pages.includes(page.page)) current.pages.push(page.page);
        if (page.confidence !== null)
          current.confidence = Math.min(
            current.confidence ?? 100,
            page.confidence,
          );
      }
    }
  return out;
}
export function analyzeClauses(
  original: PageInfo[],
  revised: PageInfo[],
): Finding[] {
  const a = parseClauses(original),
    b = parseClauses(revised),
    used = new Set<number>();
  const findings: Finding[] = [];
  const add = (
    x: Clause | null,
    y: Clause | null,
    type: Finding["type"],
    confidence: number,
  ) => {
    const info = analyzeRequirement(x?.content ?? "", y?.content ?? "");
    findings.push({
      id: `c-${findings.length + 1}`,
      original: x,
      revised: y,
      type,
      ...info,
      ...(type === "UNCHANGED"
        ? {
            severity: "Informational" as const,
            rule: "UNCHANGED: normalized clause text is equal",
            impact: "No normalized requirement text change detected.",
          }
        : {}),
      ...(type === "RENUMBERED"
        ? {
            category: "Clause numbering",
            severity: "Low" as const,
            rule: "NUMBERING-01: matching clause text with a different identifier",
            impact:
              "Update cross-references and verify the surrounding clause context.",
          }
        : {}),
      confidence,
      review: "pending",
      notes: "",
      selected: true,
    });
  };
  for (const x of a) {
    let best = -1,
      score = 0;
    for (let i = 0; i < b.length; i++) {
      if (used.has(i)) continue;
      const raw = similarity(x.content, b[i].content);
      const candidate =
        raw +
        (x.id === b[i].id ? 0.12 : 0) +
        (x.parent === b[i].parent ? 0.03 : 0);
      if (candidate > score) {
        score = candidate;
        best = i;
      }
    }
    if (best < 0 || score < 0.4) {
      add(x, null, "REMOVED", 1);
      continue;
    }
    const y = b[best],
      sim = similarity(x.content, y.content);
    if (x.id !== y.id && sim < 0.78) {
      add(x, null, "REMOVED", 1);
      continue;
    }
    used.add(best);
    const low =
      (x.confidence !== null && x.confidence < 75) ||
      (y.confidence !== null && y.confidence < 75);
    const equal = normalizeText(x.content) === normalizeText(y.content);
    const type =
      low || sim < 0.35
        ? "NEEDS_REVIEW"
        : equal
          ? x.id !== y.id
            ? "RENUMBERED"
            : "UNCHANGED"
          : "MODIFIED";
    add(x, y, type, Math.min(1, Math.max(0, sim)));
  }
  b.forEach((y, i) => {
    if (!used.has(i)) add(null, y, "ADDED", 1);
  });
  // Relative-order inversion, rather than pagination changes, is evidence of a move.
  const paired = findings.filter((f) => f.original && f.revised),
    lengths = paired.map(() => 1),
    previous = paired.map(() => -1);
  for (let i = 0; i < paired.length; i++)
    for (let j = 0; j < i; j++)
      if (
        b.indexOf(paired[j].revised!) < b.indexOf(paired[i].revised!) &&
        lengths[j] + 1 > lengths[i]
      ) {
        lengths[i] = lengths[j] + 1;
        previous[i] = j;
      }
  const ordered = new Set<number>();
  let at = lengths.indexOf(Math.max(...lengths));
  while (at >= 0) {
    ordered.add(at);
    at = previous[at];
  }
  paired.forEach((f, i) => {
    if (!ordered.has(i) && f.type === "UNCHANGED" && f.confidence >= 0.9) {
      f.type = "MOVED";
      f.category = "Clause order";
      f.severity = "Low";
      f.rule =
        "ORDER-01: exact clause text has changed order relative to other matched clauses";
      f.impact = "Verify the new context and cross-references.";
    }
  });
  return findings;
}
