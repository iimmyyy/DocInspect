# Architecture and decisions

DocInspect is a static React 19 / TypeScript strict / Vite 7 application. There is no application backend, server-side rendering, remote database, API secret, or document upload endpoint. Development and benchmark HTTP servers serve code and public models only. They do not process documents.

## Processing domains

- `engine/binary`: first-stage chunked byte comparison and SHA-256. Files up to 32 MiB use Web Crypto digest; larger files use the audited, pinned-by-lockfile @noble/hashes incremental implementation. Digest is not a streaming Web Crypto API. Different bytes include unequal trailing bytes. Offsets are zero-based.
- `workers/engine.worker.ts`: binary verification, whole-document reconstruction/global logical alignment, independent page diagnostics, exact/tolerant pixel differencing and text diff tasks. Cancellation terminates the worker, rejecting pending work.
- `engine/pdf`: locally hosted PDF.js parser worker and single-page canvas rendering. The main thread orchestrates bounded rendering because PDF.js canvas support is more portable there. Original renders are re-created on demand, not retained as a full-document image array.
- `engine/page-matching`: dimensions, normalized native text similarity, low-resolution exact SHA fingerprints, differential image hashes, dynamic-programming sequence alignment, then moved-page recovery. Confidence is a similarity score, not a calibrated probability. Competing matches flag ambiguity. A regression test covers Float32 DP rounding.
- `engine/visual`: all RGBA differences are counted, including one-pixel changes. Connected tile regions retain small evidence. Pixelmatch provides a separate configurable tolerant score; optional grayscale/brightness normalization changes only that tolerant score. Exact images are never aligned or altered silently.
- `engine/ocr`: common `OCRProvider` interface, browser worker client, session-local cache, Tesseract fallback, and an experimental TypeScript OpenThai port. See [OCR_ARCHITECTURE.md](OCR_ARCHITECTURE.md).
- `engine/layout`: lightweight CPU analysis in the existing engine worker, included body/table/title crops, ignored-region masks, document margin consensus and hash-bound manual overrides. `engine/localization`: actual native glyph metrics, CTC/Tesseract alignment, normalized/raw offset maps, localized operations and bounded targeted rechecks. These extend existing logical reconstruction and alignment; see [schema-3 details](BODY_LOCALIZATION.md).
- `engine/logical`: span-preserving document/section/clause/paragraph reconstruction across pages, scoped identifiers, conservative margin exclusions, exact-hash anchors, LIS partitions, bounded grouped DP, global recovery, ambiguity/coverage checks and fine diffs. Text-body and structural changes are independent. `engine/clauses` now delegates to this common implementation. See [implementation/measurements](PAGINATION_REFACTOR.md).
- Since v0.3.1, normalized Thai flow ignores layout spaces between Thai characters before reconstruction fingerprints/alignment. Mapped raw offsets remain unchanged. Sentence/requirement blocks anchor unchanged text before word/grapheme refinement; clause labels, decimals, dot leaders and common abbreviations are protected during segmentation using a same-length view. See [sentence policy and validation](SENTENCE_FLOW.md).
- `engine/text`, `rules`: conservative whitespace/NFC comparison, Thai Intl.Segmenter tokens and deterministic impact rules. Similarity proposes correspondence; it never confirms equivalence.
- `storage/history`: optional Dexie IndexedDB result history and a separate explicitly opted-in PDF retention table. Version 2 stores logical graphs/independent visual assessments; v1 archives migrate with explicit legacy status/scope, without inventing logical evidence. History is disabled by default.
- New result schema 3 adds layout/localized differences without changing the existing IndexedDB store layout. Versions 1/2 remain readable; their missing localized evidence requires a rerun. Native/CTC geometry and per-operation provenance can substantially increase JSON/history size.
- `engine/reporting`: lazy JSON/CSV/ExcelJS/pdf-lib exports. All scopes preserve stage completeness and uncertainty. Noto Sans Thai is embedded into PDF reports. CSV formula prefixes are escaped.

## Correctness boundaries

Binary equality returns immediately before importing PDF processing or creating OCR workers. A hash mismatch alone never produces a content-change claim. Quick Verify with different bytes returns INCONCLUSIVE about content. Any processing failure or cancellation returns PROCESSING_ERROR with completed stages preserved; cleanup failure cannot override the result.

Content rendering excludes annotations. Their counts are reported separately; the viewer can enable them without changing the original comparison evidence. Digital signature presence is not cryptographic validation. Password-protected files require a locally unlocked copy; passwords are not collected.

After binary verification, both Standard and Deep modes finish necessary OCR across both documents before logical alignment. Page matching follows as visual diagnostics. The default logical conclusion uses aligned bodies/coverage, never page movement or pixel change. Users can select visual/layout as the report basis. Content-linked source-region rasters are compared automatically; unresolved pairings/boxes remain explicit. The viewer offers independent source-page selection and the existing original-PDF mask view.

Native text reliability checks printable letter/number share, replacement glyphs, legacy private-use mapping, invalid Thai mark order, C1 controls, and suspicious extended-Latin characters inside Thai words. These checks detected the private checked-PDF corruption. Valid-looking substituted Thai words can still evade heuristics.

## Dependency decisions

PDF.js is pinned to **5.4.449**, including its corresponding worker/assets. The initially resolved 5.4.624 patch used shared PagesMapper state across open documents, producing invalid page requests for different page counts. The regression workflow now compares 1/2/3-page fixtures and the real 36/31-page pair.

The official WebAssembly Rollup/esbuild distributions are selected through npm overrides because Windows application control rejected native extension binaries on this host. No machine security policy was disabled. A project-local Python interpreter was also rejected; official Python parity remains a release gate, not a claimed test pass.

All inference runs in one OCR worker per selected provider. Sessions are reused within a comparison/benchmark. There is no WebGPU path enabled; default inference is single-thread WASM, requiring neither SharedArrayBuffer nor cross-origin isolation headers.

Production CSP permits same-origin scripts plus unsafe-eval/wasm-unsafe-eval because the pinned OpenCV Emscripten/Embind binding layer generates JavaScript wrappers. A strict wasm-only policy was tested and failed on that binding layer; it was not silently declared compatible. Document strings are never evaluated or injected as HTML. External scripts/connections, frames, forms, and object embeds remain blocked. Replacing OpenCV with a DYNAMIC_EXECUTION=0 build would allow tightening this directive after validation.

## Memory and limits

512 MiB/file, 600 pages/document, 24 million pixels/render. Binary buffers use 4 MiB chunks; bounded Web Crypto hashing may additionally hold 32 MiB/file. PDF.js requires document buffers/parser caches. Full-page comparison holds a pair of renders; source-region comparison uses a four-canvas LRU, temporary crops/pixels, and a six-source-pages-per-side guard. Graphs preserve text and source evidence rather than all page rasters. OCR has its own substantial WASM heap. Retried OCR scale is recorded when mapping coordinates back to page space. OCR cache hits require matching actual RGBA SHA-256, dimensions, implementation/engine/model/runtime and rendering/preprocessing/fallback configuration; page identity is not a key.

The findings UI uses browser `content-visibility` to avoid layout/paint for offscreen rows; it is not complete DOM-window virtualization. No production claim of constant total result-memory usage is made.
