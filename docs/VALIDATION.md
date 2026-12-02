# Validation record

Local validation on 2026-12-02:

- TypeScript strict build: passed.
- ESLint: passed.
- Vitest: 33 tests passed, covering binary reads/errors/chunks, preservation of numeric signs/decimals/units/Thai numerals, insertion/removal/reordering and float-rounding regression, hierarchical clauses, renumbering/reordering, multi-page continuation, low OCR confidence, CTC/canonical rules, corrupt native text, and ground-truth gating.
- Playwright: 16 complete workflows passed. These cover binary-identical early termination with no PDF/OCR requests, Quick Verify inconclusiveness, metadata/compression-only differences, changed numeric requirements and reviewed JSON export, page insertion/removal/reordering, real encrypted/corrupt generated fixtures, cancellation, mobile overflow, OpenThai failure with actual Tesseract fallback provenance, Thai PDF/Excel round trips, pixel-mask/text evidence, and result-only local history/deletion.
- Production static build and required self-hosted assets: passed. Every output file fits the 25 MiB per-asset guard. The build contains no private PDFs, private benchmark results, or server functions.
- Production CSP smoke: Chromium 159 and Microsoft Edge 158 execute OpenThai WASM and download structured results from self-hosted assets. Same-origin HTTP request checks and runtime diagnostics are recorded under benchmarks/results. Browser-internal Edge download-panel URLs are classified as browser UI, not remote network requests.
- Dependency installation audit after patched Vitest/UUID selection: zero reported vulnerabilities. This is the observed registry audit, not a guarantee against future advisories.
- Five private PDF fixtures were independently inspected. Their actual counts, annotation types, binary equality, corrupt text, base-raster comparison, and generated candidate clause matches are under ignored private result paths.
- Complete real OCR benchmark: 31/31 pages on each provider, matched source-image hashes, no execution failures, observed request audits empty for external/write/document-path requests. CER/WER/token metrics remain null on real documents.
- Synthetic benchmark: 7/7 fixtures on each provider; actual imperfect accuracy is retained. These are regression fixtures, not evidence of general government-document accuracy.

Not executed or not established:

- Official Python runtime parity: blocked by Windows application control, OS error 4551. The comparison runner is ready; no successful parity run is claimed.
- Human-verified real transcripts: not yet supplied. Private candidate review pages exist, all initially unverified.
- Firefox/Safari/mobile browser compatibility, WebGPU, phone-photo dewarping, and exact instantaneous inference memory: not verified.
- A GitHub-hosted CI run or live Cloudflare Pages deployment: not performed. The workflow and static deployment output/instructions are provided.

The source matcher flags all 31 standard master/release page pairs ambiguous across reflowed native/scanned pagination. Candidate clause alignment across the full master and OpenThai release OCR was executed separately; these candidates are not verified change labels and cannot serve as automatic OCR ground truth.
