# Dependency and asset licenses

This is an inventory, not legal advice. Exact installed versions and transitive integrity hashes are recorded in `package-lock.json`. License texts shipped by packages remain in the dependency distributions. The app embeds a Noto Sans Thai font with its OFL text and distributes the OpenThai NOTICE/Apache license with model assets.

| Dependency / asset                                             | License                                                | Purpose                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------- |
| React / React DOM                                              | MIT                                                    | UI                                                          |
| Vite, TypeScript, Tailwind CSS                                 | MIT / Apache-2.0 / MIT                                 | Static build and styling                                    |
| shadcn-style components, Radix Slot, CVA, clsx, tailwind-merge | MIT                                                    | Accessible UI primitives and variants                       |
| Lucide                                                         | ISC                                                    | Icons                                                       |
| @noble/hashes                                                  | MIT                                                    | Audited incremental SHA-256                                 |
| PDF.js / pdfjs-dist                                            | Apache-2.0                                             | Local PDF parser/renderer and worker                        |
| Tesseract.js and Tesseract.js-core                             | Apache-2.0                                             | Local OCR / WASM                                            |
| @tesseract.js-data/tha, /eng                                   | MIT packages; upstream traineddata provenance retained | Self-hosted public OCR language data                        |
| ONNX Runtime Web 1.23.2                                        | MIT                                                    | OpenThai WASM inference                                     |
| OpenThai 2.2.1 det / rec / rec2 / judge9, dictionary, runtime  | Apache-2.0                                             | iApp/PaddlePaddle OCR; upstream NOTICE retained             |
| OpenCV.js 4.11                                                 | Apache-2.0                                             | Detection/cropping/deskew preprocessing                     |
| clipper-lib                                                    | Boost Software License 1.0                             | Official DB polygon unclip behavior                         |
| jsdiff                                                         | BSD-3-Clause                                           | Deterministic text differences                              |
| Pixelmatch                                                     | ISC                                                    | Separate tolerant pixel score                               |
| Dexie                                                          | Apache-2.0                                             | Optional local IndexedDB                                    |
| pdf-lib                                                        | MIT                                                    | Browser PDF reports                                         |
| @pdf-lib/fontkit                                               | MIT                                                    | Thai font embedding/layout                                  |
| ExcelJS                                                        | MIT                                                    | Local XLSX reports                                          |
| Noto Sans Thai Regular                                         | SIL Open Font License 1.1                              | Embedded Thai/Latin PDF and UI font; `public/fonts/OFL.txt` |
| Vitest, Playwright, ESLint, Prettier                           | MIT / Apache-2.0 / MIT / MIT                           | Tests, lint, formatting                                     |
| @rollup/wasm-node, esbuild-wasm                                | MIT                                                    | Official non-native build-tool variants                     |

OpenThai source/model pin: `iapp/OpenThai2.2-OCR-Text-20261127`, tag v2.2.1, revision `5ba5795cb210029af4d4bec3497c62e5c2442d97`. Official file checksums are retained in `vendor/openthai/SHA256SUMS` and enforced at preparation and runtime. Four ONNX files total 8,255,621 bytes.

The combined Thai/Latin font SHA-256 is `5a1c559bb539583c8a1fd99d1c5b9491e5e14478c9cd2bd0970d5c3096cc9ef8`. Font source: Google Fonts' official NotoSansThai[wdth,wght].ttf, self-hosted at the stable NotoSansThai-Regular.ttf application path. The initially tried Thai-only hinted font was rejected by export tests because it lacked English glyphs. No proprietary font is included.

Real user PDFs and derived evidence are private local validation inputs, not licensed public test assets. They are ignored, never bundled into deployment output, and must not be committed. The tracked scan regression PNG was generated by this project's synthetic text renderer and contains no real document content.
