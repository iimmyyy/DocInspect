# DocInspect implementation plan

Historical MVP implementation record. Current schema-3 body segmentation/localization is in [BODY_LOCALIZATION.md](BODY_LOCALIZATION.md), architecture in [ARCHITECTURE.md](ARCHITECTURE.md), and historical pagination measurements in [PAGINATION_REFACTOR.md](PAGINATION_REFACTOR.md).

The workspace was empty on 2026-12-02. The target is a static React application with no application server and no document network requests.

| Phase        | Acceptance criteria                                                                                                                      | Status                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1 Foundation | Two PDF inputs, modes, worker-based SHA-256 and chunked byte comparison, binary equality short circuit, truthful dashboard, binary tests | Implemented and tested                                                                                |
| 2 PDF        | Local PDF.js assets, metadata and native text, bounded page rendering, insertion-aware matching and movement evidence                    | Implemented; ambiguity remains explicit                                                               |
| 3 Visual     | Exact pixel evidence, separate tolerant comparison, masks, bounds, paired viewer, zoom/overlay/slider                                    | Implemented and browser-tested                                                                        |
| 4 OCR/text   | Locally bundled Thai/English OCR only for unusable text, confidence, retry, cancel, raw and normalized differences                       | Tesseract implemented; OpenThai browser PoC works, native/accuracy gates pending                      |
| 5 TOR        | Hierarchical Thai/Arabic clauses, multi-page continuation, semantic/sequence matching, explicit rules, notes/review/correction           | Deterministic MVP implemented; real clause alignments remain review candidates                        |
| 6 Release    | Optional IndexedDB history, retention opt-in, local reports, tests, docs, static build and CI                                            | Local features/build verified; hosting deployment, Python parity, verified real accuracy not complete |

Validation: typecheck, ESLint, relevant Vitest suites after each engine increment; Playwright workflows against generated nonconfidential fixtures; a production build with same-origin asset verification. Results must say when stages are skipped, unavailable, uncertain, cancelled, or failed. Browser screenshots are design QA, not evidence that all algorithms work.

Trade-offs: PDF.js parses in its own worker; page rendering uses one bounded main-thread canvas at a time for browser compatibility. Binary, page matching, pixel differencing and clause analysis run in dedicated workers. Native Web Crypto hashes bounded files; audited @noble/hashes incremental SHA-256 handles larger inputs without claiming Web Crypto streams. Original evidence is re-rendered on demand, never stored for every page. OCR uses one reusable Tesseract worker. No AI inference or network document submission.
