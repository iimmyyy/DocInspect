# DocInspect

A browser-only PDF/TOR comparison MVP. Actual bytes are verified first; PDF structure, visual evidence, Thai/English text, OCR, clauses, and deterministic requirement rules follow only when needed. No backend, remote database, paid API, or document upload is used.

**Version 0.2 uses pagination-independent logical content alignment by default.** Standard and Deep comparisons reconstruct reliable native/OCR text across both documents before matching sections, clauses and paragraphs. Reflow/movement/renumbering are separate from body changes; visual/layout and annotations remain independent evidence. The content viewer links source regions across different page numbers and multi-page clauses. See [implementation and actual TOR validation](docs/PAGINATION_REFACTOR.md).

**OpenThai 2.2.1 has a working WASM browser proof of concept and is manually selectable. Tesseract remains the default/fallback until official Python parity and verified real-corpus accuracy gates pass.** See [OCR architecture](docs/OCR_ARCHITECTURE.md), [actual benchmark results](docs/BENCHMARK_RESULTS.md), and [limitations](docs/LIMITATIONS.md).

## Run locally

Requires Node.js 22.12+ (tested with Node 24) and a modern browser with Web Crypto, module workers, WebAssembly, OffscreenCanvas, and Intl.Segmenter.

```sh
npm ci
npm run models
npm run dev
```

Open the printed loopback URL. Select baseline/revised PDFs, choose Quick Verify, Standard Comparison, or Deep Analysis, and compare. Binary-identical files terminate before PDF parsing/rendering and OCR. Quick Verify with different bytes reports content equivalence as inconclusive.

The initial dependency installation obtains **public** software/font assets. `npm run models` downloads only the four public models from an immutable revision and verifies official SHA-256 checksums. No document is involved. At runtime every asset is self-hosted on the app's origin. Models are lazy-loaded only if OpenThai is selected and OCR is needed.

## Validate

```sh
npm run typecheck
npm run lint
npm test
node scripts/generate-fixtures.mjs
npx playwright install chromium
npm run test:e2e
npm run build
```

The installed browser can be reused; browser installation is needed only once. Tests use synthetic nonconfidential PDFs, including a generated encrypted PDF. Unit coverage includes exact byte comparison, Thai normalization/CTC rules, meaningful numeric/decimal/unit changes, insertion/removal/reordering, clause continuation/renumbering, small-pixel preservation, corrupted native text, and benchmark ground-truth gating. Browser workflows cover equality short-circuit/network behavior, metadata/compression-only changes, viewer masks, review/export, cancellation, damaged/protected PDFs, fallback provenance, Thai PDF/Excel output, and responsive layout.

Production output is `dist/`. No server process is part of the application.

Private pagination validation against the existing local corpus:

```sh
npm run build
node scripts/serve-dist.mjs
# In another terminal:
node scripts/validate-pagination.mjs
node scripts/validate-annotation-pagination.mjs
```

These tests use the static loopback preview on port 5174. Keep it running without rebuilding during a benchmark. Real findings remain unverified candidates; no accuracy score is calculated without approved ground truth. Version 1 history records are explicitly labeled legacy rather than reinterpreted as new logical results.

## Cloudflare Pages

1. Push this source **without private fixtures or benchmark outputs** to your own repository.
2. Create a Cloudflare Pages project using the Vite/static preset.
3. Use the standard npm dependency installation. The build lifecycle automatically prepares the pinned models and self-hosted processing assets.
4. Build command: **`npm run build`**. Output directory: **`dist`**.
5. Use Node 22.12+ or Node 24. No secrets, backend Functions, Cloudflare Workers, SSR, D1, or R2 are needed.

The `prebuild` lifecycle verifies/downloads the pinned public models and prepares self-hosted assets automatically, so the Pages build-command field can remain exactly `npm run build`. The GitHub Actions workflow demonstrates reproducible setup and verification. All individual assets are checked against Pages' 25 MiB file limit. Static hosting and bandwidth remain subject to the host's applicable free limits; there are no per-document API charges.

`public/_headers` adds same-origin CSP, no-referrer, no object embeds, no framing, and restrictive browser permissions. Test these headers on your host; Vite development does not apply Cloudflare's `_headers` file. No live Cloudflare project was created or deployed from this workspace.

## OCR and private benchmarks

The OCR validation lab runs the selected engine directly without fallback, displays engine/version/confidence/time, and exports full line-box evidence. OpenThai sessions use ONNX Runtime Web 1.23.2, single-thread WASM. WebGPU is disabled until validated.

```sh
node scripts/benchmark.mjs synthetic
node scripts/benchmark.mjs inspect
node scripts/benchmark.mjs renders
node scripts/benchmark.mjs real
```

Benchmark commands require the dev server at `127.0.0.1:5173`. Real-document commands read `benchmarks/private/corpus.json` and private PDFs attached through the local file picker. These directories are gitignored and denied by the dev HTTP server. See [OCR_ARCHITECTURE.md](docs/OCR_ARCHITECTURE.md) for isolated-engine/full-page commands and the official Python comparison runner.

Real-document CER, WER, numeric accuracy, unit accuracy, and clause-ID accuracy remain null until human-verified transcripts exist. Master/release clauses and annotations are candidate evidence, not automatic ground truth. Actual measured timings and request audits are saved locally, with private content under ignored paths.

## Project map

```
src/app/                      Navigation, settings, comparison workflow
src/components/ui/            shadcn-style Radix/variant components
src/features/                 Upload, evidence viewer, TOR review, OCR lab
src/engine/                   Binary, PDF, matching, pixels, text, OCR, rules, exports
src/workers/                  Typed comparison and OCR worker protocols
src/storage/                  Dexie history and opt-in document retention
src/benchmarks/               Local browser bridge and accuracy metrics
src/tests/                    Engine regression tests
e2e/                          Playwright workflows
vendor/openthai/              Pinned reference runtime, dictionary, config, notices
docs/                         Decisions, methodology, privacy, limits, benchmark record
```

History is disabled by default; retaining original PDFs requires a separate opt-in. Review decisions and notes can be saved locally and exported. Reports never omit processing limitations when findings are filtered.

Dependency versions are locked in `package-lock.json`; OCR model/runtime versions are explicitly pinned and checksum-verified. Official WASM build-tool distributions avoid native-extension requirements on locked-down Windows hosts. [DEPENDENCY_LICENSES.md](docs/DEPENDENCY_LICENSES.md) records licensing and asset provenance.
