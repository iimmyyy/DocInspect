# Simple interface and reviewer-reference validation

Version 0.3.2, locally validated on 2026-12-03.

The default interface is Thai: choose the original and revised PDFs, press **เปรียบเทียบเอกสาร**, then read paired sentence/requirement previews. The ordinary screen contains no mode, OCR, normalization, threshold, overlay, zoom, report-format or filtering controls. **ตั้งค่า** opens one native modal dialog for these controls, including viewer-specific settings. Advanced groups are collapsed initially. The optional technical interface retains detailed analysis tools. Escape, keyboard focus containment and focus restoration are supported.

Results show filenames, changed sentence context, a source-PDF action and the actual OCR engine/model version when used. Red marks baseline deletions/replacements; yellow marks revised insertions/replacements. Source-fragment rectangles remain an optional debug setting. Ordinary previous/next navigation moves between requirements rather than individual character operations. PDF page selectors remain visible as navigation. Reconstructed text downloads and existing review/export/history functions remain available.

No usability study with the requested age group was conducted. Desktop and emulated mobile screenshots were actually inspected. A screenshot check exposed an offscreen sidebar during resize; closed mobile navigation now also uses `visibility:hidden`, and the browser test opens/closes the menu and verifies the closed state.

## Reconstruction

OCR sometimes omits a gap after a hierarchical Thai clause identifier. Those labels are now recognized conservatively. Measurement continuations such as luminance and touch-point counts must remain in their parent requirement rather than becoming numbered clauses. Numeric values are not silently repaired or joined. Raw-to-normalized source mappings remain intact.

Mutual-best, distinctive content correspondence can cross an anchor before sequence matching consumes it through a reused clause number. Near ties retain the existing provisional matcher. Grouped pagination-independent matching, independent pixel comparison, native glyph positions, OCR localization, exclusions and binary early exit remain in use. Substantially rewritten, split or merged requirements remain a material limitation.

## Actual checks

- Strict TypeScript, ESLint, 90 unit tests, 36 browser workflows and the static build passed.
- Tests cover the default Thai UI without customization controls, modal focus/Escape, mobile navigation, numbers/decimal punctuation, unchanged Thai spacing, precise overlays, OCR/fallback, body selection, exports and pagination regressions.
- Production WASM/CSP, same-origin assets, downloads and cross-page viewing passed Chromium 159.0.8154.6 and Edge 158.0.4370.45 smoke checks. Firefox, Safari, actual mobile inference and low-memory devices remain unverified.
- The five supplied original PDF hashes were independently rechecked against private copies. Private PDFs, source text, OCR JSON, reviewer-note contents and screenshots are excluded from Git and static deployment assets.

### CR Civil

The actual supplied pair produced **BINARY_IDENTICAL** in **400.2 ms** in the ordinary Thai UI. SHA-256 matched the independently supplied expected digest. There were zero PDF-worker, OCR-worker or model requests. The exported result contained no parsed documents or logical comparison. The browser displayed **ไม่พบความต่าง**. This acceptance case passed.

### Fresh Master / Checked production run

| Measurement | Observed |
| --- | ---: |
| Pages | 36 / 31 |
| Reliable native Master pages | 36 |
| Checked pages rejected as unreliable native text and OCRed | 31 |
| Checked annotations, separate from content | 98 |
| End-to-end processing | 249.737 s |
| Logical reconstruction/alignment/mapping | 14.174 s |
| Paired groups / groups spanning different source pages | 460 / 240 |
| Equal normalized body groups | 271 |
| Sentence/requirement groups | 632 |
| Candidate operations | 921 |
| Exact / aligned / unavailable localization | 302 / 580 / 39 |
| Operations requiring review | 751 |
| EQUAL operations with highlight regions | 0 |
| OCR line centers inside excluded regions | 0 |
| External requests / write requests / browser errors | 0 / 0 / 0 |
| Conclusion | INCONCLUSIVE |

Maximum sampled aggregate browser working set was approximately **2142.6 MiB**, across 299 samples. This includes browser/PDF/worker/WASM overhead, can double-count shared pages or miss brief peaks, and excludes report export and Node. Other desktop/test activity was present. These single-run numbers are not controlled comparisons with earlier releases or native Python timings.

### Reviewer-reference acceptance remains incomplete

The checked PDF has 47 note annotations and 51 highlighted/boxed regions. Some notes describe genuine revisions; others describe proofreading problems present in both versions. The latter must not be invented as version changes. Four selected shared issues remained unchanged in both reconstructed sources.

Five selected numeric revisions were checked for **both expected source values in the same alignment and an operation intersecting those values**, rather than broad source-box overlap. **Three were detected; two were not correctly aligned.** The unresolved cases involve touch-response wording and speaker specifications redistributed among rewritten requirements. The earlier recorded pipeline detected two of these five selected cases. This diagnostic is not numeric accuracy, precision, recall, CER or WER.

Actual revised highlight geometry overlaps 34 of the 51 marked reference regions (the earlier report had 35). This is **not an accuracy score**: some marks concern shared issues, a deletion can have geometry only on the baseline, and a broad mark can overlap an unrelated operation. Candidate counts or overlapping marks do not establish improvement.

**Reproducing all reviewer findings has not passed.** Split/merged correspondence, shared proofreading errors and OCR substitutions still need manual review. The UI and binary case passed; the full reviewer-reference accuracy gate remains open. No general OCR-accuracy or official Python-parity pass is claimed, and Tesseract remains available. CER/WER, unit/clause/numeric accuracy remain unscored without approved aligned transcripts.

## Reproduction

Inputs stay under ignored `benchmarks/private`; detailed outputs stay under ignored `benchmarks/results/private`.

```powershell
npm run build
node scripts/serve-dist.mjs
# Another terminal; do not rebuild during a production benchmark:
$env:BODY_PAIR='sentence-master-checked'
node scripts/validate-body-localization.mjs
node scripts/validate-review-reference.mjs benchmarks/results/private/sentence-master-checked.json benchmarks/results/private/checked-sentence-annotations.json benchmarks/private/review-reference-cases.json
# Dev server at 127.0.0.1:5173:
node scripts/validate-simple-private.mjs
node scripts/validate-sentence-replay.mjs body-master-release body-release-checked
```

The reference runner verifies document hashes, retains actual operation IDs/localization evidence and rejects paths outside private benchmark directories. It reports misses without forging a passing accuracy gate. Private case patterns are selected reference checks, not approved full-page ground truth.

The ordinary-interface runner compares the actual Civil files, then restores the freshly measured Master/Checked report and PDFs into an isolated local QA history to test the real reader/viewer. Restoration is not new OCR or timing. Its browser context is discarded afterwards. Private screenshots include `simple-civil-identical.png`, `simple-rmutl-results.png`, `simple-rmutl-pressure.png` and `simple-rmutl-annotated-page-28.png`.

Same-source replay on older Master/Release OCR evidence produced 919 candidate operations, 633 sentence groups and 271 equal groups. Release/Checked replay produced 8 candidate operations and 512 equal groups. Both remained INCONCLUSIVE with zero EQUAL highlights and zero external/write requests. These are reconstruction checks on saved evidence, not fresh inference or accuracy measurements. Annotated page 28 still requires investigation independently of OCR.
