# DocInspect

A browser-only PDF/TOR comparison MVP. Actual bytes are verified first; PDF structure, visual evidence, Thai/English text, OCR, clauses, and deterministic requirement rules follow only when needed. No backend, remote database, paid API, or document upload is used.

**Version 0.3.2 uses a simple Thai interface with one Settings popup.** Sentences/requirements are reconstructed before comparing words. Thai layout spaces and line wraps do not create word changes. Numbers, decimals, units and English word boundaries are preserved. The sentence viewer shows full context, original PDF sources and downloadable reconstructed document text. The existing body-only OCR and pagination-independent alignment remain in use; baseline deletions/replacements are red and revised insertions/replacements yellow. See [sentence flow and actual validation](docs/SENTENCE_FLOW.md) and [body/localization architecture](docs/BODY_LOCALIZATION.md).

**OpenThai 2.2.1 is primary; Tesseract remains selectable and an optional fallback.** This follows the requested v0.3 default. The browser port remains experimental: official Python parity and manually verified real-corpus accuracy are still unestablished. Reliable native PDF text is preferred to either OCR provider. See [OCR architecture](docs/OCR_ARCHITECTURE.md), [actual benchmark results](docs/BENCHMARK_RESULTS.md), and [limitations](docs/LIMITATIONS.md).

## Run locally

Requires Node.js 22.12+ (tested with Node 24) and a modern browser with Web Crypto, module workers, WebAssembly, OffscreenCanvas, and Intl.Segmenter.

```sh
npm ci
npm run models
npm run dev
```

Open the printed loopback URL. The default Thai screen asks for the original and revised PDFs and a single compare action. All customization lives under **ตั้งค่า**, including processing modes, OCR engine, export format and viewer overlays. Technical diagnostics are optional. Binary-identical files terminate before PDF parsing/rendering and OCR. Quick Verify with different bytes reports content equivalence as inconclusive. See [the simplified interface and actual reviewer-reference results](docs/SIMPLE_INTERFACE.md); complete reproduction of the checked document's findings has **not** passed.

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

Private body/localization validation against the existing local corpus:

```sh
npm run build
node scripts/serve-dist.mjs
# In another terminal:
node scripts/validate-body-localization.mjs
```

These tests use the static loopback preview on port 5174. Keep it running without rebuilding during a benchmark. Source PDFs, JSON results and rendered browser screenshots remain in gitignored private directories. Real findings remain unverified candidates; no accuracy score is calculated without approved ground truth. New reports use schema 3; older archives remain readable and require a rerun for localized evidence.

## Cloudflare Pages

1. Push this source **without private fixtures or benchmark outputs** to your own repository.
2. Create a Cloudflare Pages project using the Vite/static preset.
3. Use the standard npm dependency installation. The build lifecycle automatically prepares the pinned models and self-hosted processing assets.
4. Build command: **`npm run build`**. Output directory: **`dist`**.
5. Use Node 22.12+ or Node 24. No secrets, backend Functions, Cloudflare Workers, SSR, D1, or R2 are needed.

The `prebuild` lifecycle verifies/downloads the pinned public models and prepares self-hosted assets automatically, so the Pages build-command field can remain exactly `npm run build`. The GitHub Actions workflow demonstrates reproducible setup and verification. All individual assets are checked against Pages' 25 MiB file limit. Static hosting and bandwidth remain subject to the host's applicable free limits; there are no per-document API charges.

`public/_headers` adds same-origin CSP, no-referrer, no object embeds, no framing, and restrictive browser permissions. Test these headers on your host; Vite development does not apply Cloudflare's `_headers` file. No live Cloudflare project was created or deployed from this workspace.

## OCR and private benchmarks

The OCR validation lab runs the selected engine directly without fallback, displays engine/version/confidence/time, and exports line boxes plus measured localization evidence. OpenThai sessions use ONNX Runtime Web 1.23.2, single-thread WASM. WebGPU is disabled until validated. “Review body regions” previews the original PDF and allows body/include/exclude rectangles and individual region decisions. Overrides bind to the file hash and are exported with the result.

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
