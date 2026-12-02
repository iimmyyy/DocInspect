# Pagination-independent comparison: implementation and measured validation

Root cause: v1 pairs pages before OCR, compares normalized text within those pairs, and treats page movement/pixel changes as content changes. OCR cannot repair earlier page pairing. Clause IDs are treated too globally and only the first source page is navigable.

1. Reconstruction: preserve spans/coordinates and raw text, reconstruct flow across pages, retain conservatively excluded repeated margins, scoped section/clause/paragraph nodes, and explicit coverage/layout uncertainty.
2. Global alignment: distinctive exact anchors, monotone anchor partitions, bounded grouped sequence alignment, global moved-content recovery, ambiguity checks, deterministic fine-grained diffs. Body changes and structural flags are independent. Page numbers are evidence, never candidate eligibility.
3. Integration: reconstruct after necessary OCR; version 2 results and v1 migration; verified image/settings/model cache keys; independent logical/visual assessments; content-linked viewer and exports.
4. Validation: all 18 requested synthetic cases, existing binary and browser regressions, actual private TOR corpus. No real-corpus accuracy or match correctness is treated as human verified.

Acceptance: repagination alone produces zero modified logical bodies; numbers/units/wording cannot normalize away; split/merge/moves retain every source span; duplicate local IDs are scoped; missing OCR/ambiguous layout cannot establish equivalence; image/annotation changes remain visible independently; equality still terminates before PDF/OCR processing.

Resource decisions: workers own reconstruction/alignment. Native parsing/rendering remains PDF.js with bounded canvases. Alignment uses exact anchors before dynamic programming; large unresolved gaps use a sequence band with explicit limitations and global candidate recovery. Hierarchy stores references to span nodes instead of duplicating all bounding boxes at every level. Complex tables/columns are retained and flagged when reading order cannot be established conservatively.

## Implemented behavior

Both Standard and Deep modes now collect reliable native text or run necessary OCR across **both entire documents before logical alignment**. Quick Verify and binary early termination are unchanged. The default comparison basis is logical content; users can select visual/layout explicitly.

The graph has document, section, clause, paragraph and span nodes. Clause bodies own their direct text; nested clauses are separate units. Internal identifiers incorporate content/scope/occurrence, never page numbers. Original clause labels, parent scopes, reading order, raw and normalized text, source pages, boxes, source type and confidence remain inspectable. Identical local numbers under different sections are separate nodes. Unnumbered content also participates in alignment.

Reconstruction joins wrapped Thai/English lines and page continuations. Geometry supplies reading order and conservative column/row grouping. Possible tables retain their cells/rows and uncertainty; this is not a complete table topology recognizer. Repeated margin text requires a minimum of three pages and 60% consensus; numeric/mandatory/technical text is protected. Bare page numbers additionally require position-consistent sequential labels. Excluded spans and every source reference remain in the graph and viewer. Sparse native captions/headers over images trigger OCR; syntactically plausible but incorrect text remains a heuristic limitation.

Alignment first finds globally distinctive exact hashes and scoped duplicate anchors. A patience/LIS backbone partitions the sequence; exact anchors outside it record relative-order movement. Gap DP supports up to three adjacent units per side, including one-to-many, many-to-one and many-to-many. Gaps over 180,000 candidate cells use a sequence band. Global remaining-candidate recovery uses character bigrams, hierarchy and neighboring content without a page-distance restriction. Similarity selects correspondence; **only exact conservative normalized text confirms body equality**. Repeated alternatives and uncertain grouping are exposed rather than silently accepted.

Body change and structural flags are independent. Character and Thai/English word diffs use deterministic jsdiff algorithms. Numeric signs/decimals/Thai digits, technical units, obligation/minimum/maximum wording and original identifiers have separate evidence. Expensive fine diffs have explicit size/time limits and become unresolved if incomplete. This is lexical alignment, not semantic paraphrase equivalence.

Version 2 results contain the graphs, alignments, coverage, fine diffs and independent visual assessment. Version 1 history/imports are migrated as **legacy page-based archives**, retaining their old status while explicitly stating that logical comparison has not run. Manual pairing invalidates prior equality/severity, recomputes its text evidence, exposes reused targets and retains displaced content as unresolved.

The content viewer selects an alignment, independently navigates baseline/revised pages, displays all relevant source fragments, and highlights their boxes. The original paired-PDF/pixel-mask viewer remains available. Automatic visual evidence crops bounding-box unions per source page, stacks multi-page fragments in reading order and compares their exact pixels; layout/reflow can still change those pixels. A four-canvas LRU and six-source-pages-per-side/24-million-pixel guards bound rendering. Unmatched, ambiguous, oversized or unbounded regions are explicitly unresolved. Full-page diagnostics retain outside-text image/diagram/signature evidence.

OCR cache keys include actual RGBA SHA-256, dimensions, app/provider implementation version, engine/model/runtime identity, rendering scale, preprocessing and fallback configuration. Page number is excluded. Hits clone/rebind the result's page and record zero new inference duration, preserving the original inference duration in cache provenance. Sessions remain reusable across pages.

## Actual tests, 2026-12-02

Strict TypeScript, ESLint and the production static build passed. **57 unit tests and 22 Playwright workflows passed**, including all 18 requested synthetic scenarios plus grouped many-to-many alignment, cache invalidation, manual collision/displacement and legacy migration. Browser tests exercise genuine PDF rendering, source navigation across pages, automatic cropped evidence, annotations, non-text diagram changes, sparse valid headers over scans, exports, fallback and incomplete coverage after OCR initialization failure. Reordered content is no longer asserted to be a textual modification. Production CSP/OpenThai WASM/repagination/source-region/navigation/download smoke tests also passed in Chromium 159 and Microsoft Edge 158; Firefox/Safari/mobile/WebGPU remain unverified.

The private corpus ran locally in Chromium **159.0.8154.6**, using the production static build/CSP, OpenThai WASM at scale **1.5 (108 DPI)**, annotation-disabled OCR/renders, and full-page visual scale **1.25**. These are measured browser runs, not native CPU benchmark estimates.

| Measurement | Master → Release | Release → Checked |
|---|---:|---:|
| Pages | 36 → 31 | 31 → 31 |
| Total pipeline time | 142.316 s | 141.936 s |
| Reconstruction + global alignment | 5.030 s | 0.277 s |
| Logical units | 564 → 512 | 512 → 512 |
| Aligned content groups | 418 | 512 |
| Groups with different source pages | 225 | 0 |
| Exact normalized bodies (still reviewable OCR) | 231 | 507 |
| Ambiguous groups | 109 | 0 |
| Unmatched groups | 164 | 0 |
| Compared source-region pairs | 309 | 512 |
| Unresolved source-region groups | 273 | 0 |
| Same-pixel OCR cache hits in revised document | 0 | 30 |
| Logical conclusion | INCONCLUSIVE | INCONCLUSIVE |
| External HTTP requests / write requests | 0 / 0 | 0 / 0 |

Master/release topology was 351 one-to-one, 64 many-to-one and 3 many-to-many groups; no one-to-many group was selected in this particular real run. Synthetic tests cover all four paired topologies. Of 582 total master/release groups, 109 were NEEDS_REVIEW and 242 POSSIBLE_CHANGE; 231 had equal normalized bodies. All groups retain review requirements because OpenThai remains an experimental port without official Python parity or verified real transcripts. Structural flags (277 reflows and 183 candidate numbering changes) are **unverified parser/alignment proposals**, not validated revisions. Twenty full-page mappings remained ambiguous and 45 source-page entries had unresolved visual coverage.

All 31 newly rendered release OCR image hashes matched the earlier isolated-engine benchmark inputs. Release/checked independently detected **31/31 unreliable native text layers**, **98 annotations**, and **30 OCR cache hits based on actual pixels**, not page identity. Annotation-disabled full-page pixels differed only on page **28**: **241,231 pixels at scale 1.25**. This count differs from earlier scale-1 measurements because raster resolution differs. Annotation changes are reported independently. The five remaining unequal logical bodies are proposals requiring source review, not proven wording changes.

A final regression fixed annotation assessment treating different counts of unannotated pages as annotation edits. Replaying the corrected assessment on the saved real source evidence confirmed no annotation change for master/release (0 → 0 annotations) and a genuine annotation-layer change for release/checked (0 → 98). This replay did not rerun OCR/rendering or replace the original timings; its before/after evidence is saved privately as `pagination-visual-reassessment.json`.

The civil pair again stopped at binary equality with SHA-256 `597c450e7b7e9996f7d9423267fedef2b809e1efe41676a0c5d43a8856fec8da`; no logical/PDF model was created. No documents or extracted text were sent to external servers.

## Reproduce and inspect privately

After `npm run build`, run `node scripts/serve-dist.mjs` (loopback port 5174), then:

```sh
node scripts/validate-pagination.mjs
node scripts/validate-annotation-pagination.mjs
```

These read the existing gitignored `benchmarks/private/corpus.json` and attach local PDFs through browser file pickers. `DOCINSPECT_ORIGIN` can select another loopback static preview. Full results, spans, candidates and provenance are saved under `benchmarks/results/private/pagination-*.json`; aggregate summaries are separate private files. Neither fixtures nor derived private text is included in source, public assets or deployment output.

## Limits and remaining review

No real matching precision/recall, CER/WER or numeric/unit/clause accuracy is claimed: the corpus has no approved ground-truth passages. Verify candidate correspondences, genuine revisions, table reading order and clause boundaries before approving transcripts or scoring accuracy. Existing annotations and the master document remain candidate evidence. Page 28 needs human investigation.

The bounded grouped search cannot solve arbitrarily large split/merge groups or unrelated rewrites. Column/table geometry, OCR noise and ambiguous/reused boilerplate can produce provisional matches. A long-running gap DP adds CPU work; real master/release alignment took about 5 seconds versus 0.277 seconds for the much more similar OCR pair. The region renderer keeps four canvases, while PDF parsers, graph/source evidence, reports and OCR sessions still consume additional memory. **Peak memory was not measured for these new complete pipelines**; earlier isolated OCR memory measurements must not be presented as these pipelines' peak usage. Firefox, Safari, mobile and WebGPU are unverified; WASM remains the enabled path.
