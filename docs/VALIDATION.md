# Validation record

Current v0.3.2: 90 unit tests and 36 browser workflows pass. The simplified Thai interface, modal settings, actual Civil early exit and production Chrome/Edge checks pass. Reviewer-reference completeness does **not** pass: three of five selected numeric revisions were correctly aligned/detected; two remain unresolved. See [measurements and remaining acceptance failures](SIMPLE_INTERFACE.md). Historical records below are retained as dated evidence.

Current v0.3.1 validation on 2026-12-03: strict TypeScript, ESLint, static build, 88 unit tests and 33 browser workflows pass. Actual sentence/PDF screenshots were inspected; spacing-only Thai has zero changed operations, while numeric/decimal/unit and English boundary changes remain visible. Same-OCR policy replay reduced Master/Release candidate operations from 938 to 875. A fresh Master/Checked 36/31-page production run completed with 98 separate annotations, zero external/write requests and an INCONCLUSIVE content conclusion. Measured scope, private artifacts and limitations are in [SENTENCE_FLOW.md](SENTENCE_FLOW.md).

## Historical v0.3.0 validation

Current v0.3 validation on 2026-12-03: strict TypeScript, ESLint, 75 unit tests, 30 browser workflows and the static build pass. Actual synthetic and private TOR browser screenshots were inspected; native form transforms, number-only overlays, Thai repeated words, body masks, multi-line signature exclusions, corrupt-native-layer OCR and zoom/canvas invariants are covered. OpenThai WASM/CSP and cross-page source navigation also passed production smoke checks on Chromium 159 and Edge 158. Full body-pipeline measurements, final review-flag replay, concrete limitations and private artifact locations are recorded in [BODY_LOCALIZATION.md](BODY_LOCALIZATION.md). No real CER/WER/localization accuracy or official Python parity pass is claimed.

The following is the historical v0.2 record:

Local validation on 2026-12-02:

- TypeScript strict build: passed.
- ESLint: passed.
- Vitest: 57 tests passed, including all 18 requested pagination scenarios, grouped split/merge/many-to-many alignment, scoped labels, conservative margins, actual-pixel OCR cache invalidation, manual collision/displacement and prior regressions.
- Playwright: 22 complete workflows passed. Existing binary, cancellation, fallback, exports, history and pixel-mask flows remain covered. New rendered-PDF tests exercise multi-page content navigation, automatic region rasters, annotation-only/diagram-only edits, valid sparse headers over scans, schema-1 migration and incomplete coverage after OCR failure without fallback.
- Production static build and required self-hosted assets: passed. Every output file fits the 25 MiB per-asset guard. The build contains no private PDFs, private benchmark results, or server functions.
- Production CSP smoke: Chromium 159 and Microsoft Edge 158 execute OpenThai WASM, compare repaginated synthetic content/source regions, navigate three independently linked source canvases and download structured results from self-hosted assets. Network checks/diagnostics are local under benchmarks/results. Browser-internal Edge download-panel URLs are classified as browser UI, not remote network requests.
- Dependency installation audit after patched Vitest/UUID selection: zero reported vulnerabilities. This is the observed registry audit, not a guarantee against future advisories.
- Five private PDF fixtures were independently inspected. Their actual counts, annotation types, binary equality, corrupt text, base-raster comparison, and generated candidate clause matches are under ignored private result paths.
- Complete real OCR benchmark: 31/31 pages on each provider, matched source-image hashes, no execution failures, observed request audits empty for external/write/document-path requests. CER/WER/token metrics remain null on real documents.
- Synthetic benchmark: 7/7 fixtures on each provider; actual imperfect accuracy is retained. These are regression fixtures, not evidence of general government-document accuracy.

Not executed or not established:

- Official Python runtime parity: blocked by Windows application control, OS error 4551. The comparison runner is ready; no successful parity run is claimed.
- Human-verified real transcripts: not yet supplied. Private candidate review pages exist, all initially unverified.
- Firefox/Safari/mobile browser compatibility, WebGPU, phone-photo dewarping, and exact instantaneous inference memory: not verified.
- Original MVP GitHub CI passed ([run 46907965038](https://github.com/iimmyyy/DocInspect/actions/runs/46907965038)). No live Cloudflare deployment was performed. Refactor validation is separate from that earlier CI run.

Before schema 2, all 31 standard master/release page pairs were ambiguous and page diagnostics drove content status. The new production browser pipeline ran on the real civil, master/release and release/checked pairs: 418 master/release content groups (225 across different pages), 109 ambiguous/164 unmatched groups retained, 30 verified actual-pixel cache hits for release/checked, all 31 checked text layers flagged unreliable, 98 annotations and the annotation-disabled raster difference isolated to page 28. Both OCR-based logical conclusions remain INCONCLUSIVE. Timings, topologies, source-region counts, privacy checks and limits are in [PAGINATION_REFACTOR.md](PAGINATION_REFACTOR.md); raw private evidence stays gitignored.
