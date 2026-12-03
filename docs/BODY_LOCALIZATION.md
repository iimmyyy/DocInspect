# Body-only OCR and localized differences (v0.3 / schema 3)

This records the v0.3.0 rollout and its measured runs. The v0.3.1 sentence-first spacing policy and newer tests/results are in [SENTENCE_FLOW.md](SENTENCE_FLOW.md). The historical review-only replay below used v0.3.0 code; use the newer reconstruction replay when comparing text policies.

This extends the existing comparison pipeline. Binary verification, logical reconstruction, scoped clause alignment, source references, fine text diffs, exclusion evidence, manual pairing and independent visual comparison remain in place. There is no alternate comparison engine, backend, external AI API or additional layout model.

## Body segmentation before inference

`engine/layout/analyze.ts` runs in the existing engine worker on an annotation-disabled render with a maximum side of 1000 pixels. Connected components, horizontal/vertical rules, whitespace, native boxes, embedded-image bounds, color/continuous-tone tiles and document-wide margin consensus classify TITLE, HEADING, BODY_TEXT, TABLE, HEADER, FOOTER, PAGE_NUMBER, SIGNATURE, IMAGE, INFOGRAPHIC and UNKNOWN regions. A full-page raster is not itself classified as an image to discard: scanned text and rule-based/reversed-contrast tables remain eligible. First-page titles are protected. UNKNOWN remains included and reviewable.

`layout/browser.ts` filters native glyphs against included/excluded regions and packs overlapping OCR crops. `ocr/regions.ts` crops and masks excluded pixels **inside the OCR worker before invoking the provider**. Manual exclusions win; explicit manual inclusions can override automatic exclusions. Valid native content is retained in hybrid pages and masked from additional body OCR to avoid duplication. Excluded-only pages skip inference. Crop-to-render and render-to-PDF affine transforms are retained with the OCR results. The default body scope is independently selectable from whole-page text scope.

“Review body regions” uses the same page analyzer without running OCR. Users can draw body/include/exclude rectangles and change detected-region decisions. Edits are bound to document SHA-256, side and page, reset on file replacement/swap, stay in memory until a result is saved/exported, and are included in schema-3 evidence. Automatic margin consensus needs at least three pages and 60% agreement; the single-page preview cannot provide this document-wide consensus.

This is a heuristic segmenter. Gray drawings, uncommon signatures, changing headers, text over colored fills and irregular tables can be misclassified. Some running labels/page numbers can survive pre-OCR classification and require the existing reconstruction exclusions or manual override. A detected region is not a verified semantic label. Layout uncertainty is retained in logical coverage; excluded evidence remains inspectable.

## Raw offsets and measured source geometry

Logical nodes retain `textMap` slices from normalized UTF-16 offsets to raw span offsets. NFC composition, collapsed whitespace, inferred line joins and removed clause-label prefixes retain their mappings. `ContentAlignment.sourceText` defines the exact normalized strings used by localized operations; these include original identifiers so renumbering can also be inspected. Existing character/word/number/unit/identifier diffs remain available as text evidence.

`localization/differences.ts` aligns Thai/English word tokens in sequence, separates numeric tokens, pairs replacement tokens by category and refines changed tokens using Unicode grapheme clusters. Adjacent deletions/insertions stay contiguous. Scoped unique clause identifiers can preserve correspondence for short rewritten clauses, with weak matches marked ambiguous. Independent original/revised offsets map through nodes, raw source slices and measured localization. Repeated words use sequence context; indistinguishable repetition remains unresolved.

Each INSERT / DELETE / REPLACE / EQUAL operation contains both text ranges, source references, per-side page numbers, geometry, quality/confidence, uncertainty and review status. EQUAL operations have no highlight regions. Unsupported/missing geometry never borrows a whole fragment box as a precise substitute.

Localization evidence comes from:

| Source | Method | Quality and boundary |
| --- | --- | --- |
| Native PDF | Actual glyph advances, TJ kerning, font metrics, text/graphics/form matrices and viewport transform | `exact` source metric positions, not measured ink outlines. Unsupported font/direction cases are approximate/unavailable. PDF.js packed typed-array matrices are handled. |
| OpenThai | Actual recognition probabilities, bounded CTC Viterbi alignment (or measured greedy runs), Unicode grapheme grouping, neighboring frame boundaries/measured pitch and inverse line/page transforms | `aligned`; CTC frames are not verified word or ink boundaries. No uniform character-width division. Corrected characters without matching raw evidence remain unavailable. |
| Tesseract | Returned symbol polygons/bounds when available; otherwise returned whole-word boxes | `aligned`; a whole word shared with unchanged text is not split to invent a subword highlight. |

Higher-resolution rechecks render uncertain changed source regions at scale 3, reuse provider sessions and retain the authoritative transcript. Optional Tesseract evidence can be considered when OpenThai disagrees or localization coverage is insufficient. Only sequence-equal recognized graphemes can supply additional coordinates. Disagreements, provider/model version, confidence, duration and coverage are recorded. Automatic work is capped at 24 source regions; selected manual rechecks at six. Unchecked/unsupported evidence remains NEEDS_REVIEW. Rechecking is not approval of a transcription.

## Viewer, reports and retained behavior

The default content viewer shows original baseline/revised PDF canvases with separate SVG overlays. Baseline DELETE/REPLACE is `rgba(239, 68, 68, 0.35)`; revised INSERT/REPLACE is `rgba(250, 204, 21, 0.45)`. Only exact/aligned changed pieces are drawn. Missing pieces retain review warnings. No EQUAL operation is painted; original PDF/canvas pixels are not modified.

Only “Show differences” starts enabled. Original annotations, ignored regions, OCR boxes and matched source fragments each have a separate off-by-default toggle. Source fragments are blue debug evidence and are explicitly distinguished from changes. Previous/next difference selects the corresponding alignment and source pages independently on each side, scrolls to localized evidence and supports zoom. The existing original-PDF overlay/slider/pixel-mask viewer remains available. Source-region raster comparisons remain independent evidence and do not certify text equality.

Schema 3 JSON retains full maps, localization, layouts, overrides and rechecks. CSV/XLSX include a separate localized-difference section/sheet; XLSX also includes layout decisions. PDF summaries include localized text/review limitations. Older schema-1/2 records remain importable; absent localized data is labeled as requiring a rerun. Manual re-pairing regenerates localized operations and invalidates affected review/equality claims.

OpenThai is the explicitly requested primary OCR choice in v0.3; Tesseract remains selectable and an optional fallback. Existing preferences migrate once to the new default, then manual choices persist. The providers still run in reusable workers with pinned same-origin models/runtime assets. OCR cache keys now also cover ROI geometry, masks and render scale; reused results rebind page/region provenance. Binary-identical files terminate before layout/PDF/OCR imports. No document bytes or extracted strings enter network requests.

## Validation and remaining accuracy work

Local validation on 2026-12-03 uses strict TypeScript, ESLint, 75 passing unit tests and 30 browser workflows. Added regressions cover Thai word insertion/deletion/replacement, repeated occurrences, short rewritten clauses, numeric/decimal-only changes, tone/grapheme clusters, long OCR lines, missing geometry, CTC repetitions/nonuniform alignment, native form transforms, cross-page differences/reflow, full-page scans with infographics/signatures, multi-line native signature strips, scanned tables, excluded-only pages, actual worker cropping/masks, unreliable native layers that must not mask scan pixels, recheck disagreements/low-confidence glyph review flags, manual layout edits, zoom registration and unchanged PDF canvas pixels. Existing binary, fallback, corruption, annotation, pixel-mask, history/export and pagination workflows remain covered.

Actual browser screenshots are generated and inspected locally, including `benchmarks/results/body-numeric-highlights.png`, `body-numeric-zoom.png` and `body-thai-highlights.png`. They show number-only highlighting with GB left clear, the decimal-point deletion, the correct inserted Thai occurrence, default debug boxes absent and independent original PDF sources. The three screenshots referenced in the original pasted request were not available in the attachment directory; no claim is made to have reviewed missing images.

Private real-document validation uses `scripts/validate-body-localization.mjs` on the production static build. It attaches the supplied PDFs through file pickers, denies external/write requests, exports schema-3 evidence and captures actual viewer/layout screenshots under gitignored `benchmarks/results/private`. Exact counts/timing and sampled process memory are recorded there. Full-pipeline body timings/memory must not be substituted for the historical isolated full-page provider benchmark in [BENCHMARK_RESULTS.md](BENCHMARK_RESULTS.md).

Recorded full runs, Chromium 159.0.8154.6 / Windows / OpenThai WASM, no fallback, body scope, scan render scale 1.5:

| Measurement | Master / Release | Release / Checked |
| --- | ---: | ---: |
| Source pages | 36 / 31 | 31 / 31 |
| Native / OCR pages | 36 native / 31 OCR | 31 OCR / 31 OCR |
| End-to-end comparison time | 199.388 s | 198.248 s |
| Logical reconstruction/alignment/initial mapping | 5.382 s | 0.589 s |
| Layout worker analysis total (excludes rendering) | 1.600 s | 1.156 s |
| Paired logical groups | 461 | 511 |
| Paired groups across different source pages | 237 | 0 |
| Equal normalized body groups | 265 | 506 |
| Non-equal text operations (candidates) | 938 | 8 |
| Localization: exact / aligned / unavailable | 295 / 604 / 39 | 0 / 1 / 7 |
| Excluded regions, both sides | 69 | 64 |
| OCR line centers inside excluded regions | 0 | 0 |
| EQUAL operations with highlight regions | 0 | 0 |
| Verified actual-pixel OCR cache hits on revised side | 0 | 30 |
| Annotations baseline / revised | 0 / 0 | 0 / 98 |
| External / non-read network requests | 0 / 0 | 0 / 0 |
| Maximum sampled aggregate browser working set | 2138.3 MiB | 2217.9 MiB |
| Logical conclusion | INCONCLUSIVE | INCONCLUSIVE |

These are individual local runs, with development/test activity on the same desktop; they are not statistical performance estimates. Memory samples (~0.5-1 s) use CDP-reported browser process IDs and Windows working sets from comparison start through completion. They include browser/PDF/worker/WASM overhead, may count shared pages twice, can miss short peaks, and exclude the JSON export and separate Node process. The measured multi-gigabyte demand has not passed a mobile/low-memory compatibility gate. Full pretty-printed evidence JSON was approximately 126.5 / 139.4 MiB; results/history can consume substantial memory/storage.

Civil binary identity returned in 0.290 s with the independently verified SHA-256 `597c450e7b7e9996f7d9423267fedef2b809e1efe41676a0c5d43a8856fec8da`, without a PDF/logical result. All 31 Checked text layers were rejected and OCRed. With annotations disabled, 30 Release/Checked page rasters were identical; only page 28 differed (241,231 pixels at scale 1.25), which is not automatically a verified wording revision. Final screenshots confirm both native and scanned multi-line signature strips excluded, original titles/body retained, infographic labels excluded from OCR and baseline/revised source navigation across pages 3/2. Gray ignored-region shading is an explicitly enabled debug view, not a difference highlight.

The final low-confidence/recheck-disagreement review guard was additionally replayed in the browser against these same saved real source maps with `node scripts/reassess-body-localization.mjs`. Both schema-3 records passed import validation. Mapping/geometry changed for **zero** operations; all unavailable or explicitly uncertain operations required review. Final NEEDS_REVIEW counts were 787/938 and 8/8 (one additional Master/Release review flag). This is mapping/review regression validation, not a fresh OCR, timing, memory or accuracy run. Private outputs are `body-*-summary.json`, `body-*-localization-reassessment.json`, `body-*-viewer.png`, `body-*-sources.png`, and `body-*-layout-page-1.png` under `benchmarks/results/private`.

Real segmentation/localization accuracy, CER/WER and numeric/unit/clause accuracy are **not scored**. The master text contains extraction/spacing artifacts and genuine revisions; it is a candidate reference, not ground truth. A high-resolution private crop was checked against the selected native glyph polygons: the selected source substring was located correctly, while the corresponding OCR/token alignment remained provisional. Existing annotations are candidate review evidence only. Human-verified matching regions/transcripts and official Python parity remain required. Firefox/Safari/mobile and WebGPU remain unverified; WASM is the default.
