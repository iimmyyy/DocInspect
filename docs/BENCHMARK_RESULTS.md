# Actual OCR benchmark results

These are historical v0.2 isolated-engine measurements. Later pagination-independent runs are in [PAGINATION_REFACTOR.md](PAGINATION_REFACTOR.md); v0.3 body-only/localization validation is in [BODY_LOCALIZATION.md](BODY_LOCALIZATION.md). Their timing, image/crop inputs and memory scopes must not be conflated.

Run date: 2026-12-02 (Asia/Bangkok). Host: Windows, Node 24. Browser: **Chromium 159.0.8154.6**, headless, WASM execution provider, one OCR worker per engine. Each engine ran in a separate browser session with reused inference sessions. Source render scale: 1.5 (108 DPI). This is an initial single-run benchmark, not a statistical performance study.

## Real scanned corpus: all 31 release pages

| Measurement                                    | OpenThai 2.2.1 | Tesseract.js 6.0.1 tha+eng |
| ---------------------------------------------- | -------------: | -------------------------: |
| Pages completed                                |          31/31 |                      31/31 |
| Execution failures                             |              0 |                          0 |
| Mean recognition time/page                     |        4.133 s |                    4.269 s |
| Median recognition time/page                   |        4.091 s |                    4.166 s |
| Range                                          |  2.172–5.529 s |              1.972–7.093 s |
| Maximum observed aggregate browser working set |     1339.6 MiB |                  995.0 MiB |
| CER / WER                                      |     Not scored |                 Not scored |
| Numeric / unit / clause-ID accuracy            |     Not scored |                 Not scored |

All 31 source-pixel SHA-256 values matched across engines. Both received the same annotation-free source images. Recognition time excludes model initialization; cold wall time is recorded separately in the private JSON. The memory measure samples the sum of working sets for this browser's process tree using CDP process IDs and Windows Process APIs at approximately 0.5–1 second intervals. It includes rendering, browser/worker overhead, and WASM, may double-count shared pages, and can miss short peaks. It is not a precise instantaneous inference-only allocation peak. JavaScript heap size is also recorded separately and must not stand in for WASM/process memory.

Real accuracy is deliberately **unscored**: these are genuine revised documents, not a fully verified transcript dataset. The master, OCR outputs, and annotations are candidate evidence only. The private local review tool at benchmarks/private/ground-truth/review.html prepares pages 1, 28, and 31 for human correction/approval. Its initial flags are all false. After approval, scripts/score-ground-truth.mjs verifies source-image hashes before scoring. Unverified references still produce null metrics.

## Synthetic regression accuracy

Seven generated fixtures cover government-style prose, scanned TOR clauses, mixed Thai/English technical specifications, Thai/Arabic digits, decimals/units, hierarchical identifiers, and deliberately degraded scan noise. These are synthetic exact generator transcripts, not real-government-document accuracy. Each cell below is **OpenThai / Tesseract**. CER and WER are error rates (lower is better); token accuracies are higher-is-better. N/A means the reference contains no token in that category.

| Fixture               |             CER |             WER |  Numeric accuracy |     Unit accuracy | Clause-ID accuracy |
| --------------------- | --------------: | --------------: | ----------------: | ----------------: | -----------------: |
| government-synthetic  |   0.00% / 5.88% |  0.00% / 16.13% | 100.00% / 100.00% | 100.00% / 100.00% |          N/A / N/A |
| scanned-tor-synthetic |   0.00% / 4.09% |   0.00% / 7.89% | 100.00% / 100.00% | 100.00% / 100.00% |  100.00% / 100.00% |
| mixed-technical       |   0.66% / 3.29% |   2.94% / 2.94% | 100.00% / 100.00% | 100.00% / 100.00% |  100.00% / 100.00% |
| thai-arabic-digits    |  0.00% / 19.13% |  0.00% / 42.86% |  100.00% / 14.29% | 100.00% / 100.00% |          N/A / N/A |
| decimal-units         |  3.85% / 15.38% |  4.17% / 20.83% |  100.00% / 90.00% |   80.00% / 60.00% |  100.00% / 100.00% |
| hierarchical-clauses  |   2.90% / 6.52% | 15.38% / 19.23% |   77.78% / 77.78% |         N/A / N/A |    80.00% / 80.00% |
| low-quality           | 1.56% / 575.78% | 7.41% / 859.26% |    80.00% / 0.00% |  100.00% / 33.33% |     60.00% / 0.00% |

CER uses NFC-normalized Unicode code points including whitespace. WER uses Thai Intl.Segmenter word-like tokens; punctuation-sensitive numeric checks are separate. Numeric/unit/clause accuracy is max(0, 1 − token edit distance / reference token count), with exact decimal punctuation, unit case, and Thai digits preserved. Insertion-heavy hallucinations can produce CER/WER above 100%; they are not clipped. The degraded synthetic Tesseract case exhibits this and is retained rather than hidden.

Synthetic mean recognition time: OpenThai 1.045 s, Tesseract 1.391 s. These short fixtures and one noise construction cannot establish overall superiority. Both engines made meaningful numeric/unit/clause errors on at least one fixture.

## Asset size and compatibility

- Four OpenThai ONNX files total **8,255,621 bytes** (7.87 MiB), verified against official hashes. This excludes the 11,905,541-byte ONNX WASM runtime, MJS loader, OpenCV.js (~11.3 MB bundled with embedded WASM), dictionaries, and application code. Downloaded transfer bytes depend on HTTP compression/cache; file size is not a measured transfer total.
- Model/dictionary/config checksums and ONNX runtime hashes are pinned. Assets are same-origin and lazy-loaded. Model size is not an estimate of RAM use.
- Chromium WASM functional inference: passed on the corpus. Official Python output parity: **blocked/unverified**, because Windows application control denied the project-local Python interpreter (OS error 4551). No native benchmark was used as a browser-performance substitute.
- ONNX Runtime logged an “Unknown CPU vendor” warning on this host; inference still completed. Vite's OpenCV build emits dormant Node fs/path/crypto externalization notices. Production-CSP validation is recorded separately.
- Production-CSP smoke tests additionally passed on Microsoft Edge **158.0.4370.45** and Chromium **159.0.8154.6**, including actual OpenThai WASM inference and local result download. The pinned OpenCV binding layer requires unsafe-eval in addition to wasm-unsafe-eval; same-origin-only script/network restrictions remain. Edge's built-in download-panel URLs are browser-internal, not external HTTP requests. The previously missing favicon was fixed and the clean smoke test rerun.
- WebGPU: disabled/unverified. Firefox, Safari, and mobile browsers: unverified. Edge smoke coverage does not establish accuracy or compatibility on other engines.
- During both complete real runs: **zero external-origin requests, zero non-read requests, zero document paths in requests**. Only same-origin code/public assets were requested. This verifies the observed workflows, not arbitrary future changes.

## Independently verified private corpus properties

The two civil PDFs are equal by size, SHA-256, and direct byte comparison (25 pages each); the browser equality workflow skips PDF rendering/OCR. The master has 36 native-text pages. The release has 31 pages without native text. The checked document has 31 pages and a corrupted text layer; the final reliability rules flag all 31 for OCR. It has 98 annotations: 47 FreeText, 45 Highlight, 6 Square. Annotation-free release/checked rendering found 30/31 exact matches at scale 1; page 28 differs by 159,429 pixels under the initially tested PDF.js render. Page 28 also changes visibly when its 13 annotations are enabled. The similar-looking base pages remain an unresolved raster finding, not a confirmed wording change.

Private inspection JSON, OCR text/boxes, source-image hashes, images, and candidate transcripts are gitignored. Public records contain aggregate statistics and synthetic fixtures only.

## Release decision

The original v0.2 recommendation was to keep Tesseract as default/fallback. The explicit v0.3 request superseded that default: OpenThai is now primary and Tesseract remains selectable/optional fallback. Browser execution works, but representative human-ground-truth accuracy and official Python parity remain unverified. The default change is not an accuracy certification.
