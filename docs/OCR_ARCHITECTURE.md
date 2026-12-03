# OCR architecture and OpenThai proof of concept

Source: [iApp official model/runtime repository](https://huggingface.co/iapp/OpenThai2.2-OCR-Text-20261127/tree/5ba5795cb210029af4d4bec3497c62e5c2442d97), Apache-2.0. Version **2.2.1**, revision `5ba5795cb210029af4d4bec3497c62e5c2442d97`. Unmodified reference Python files, dictionary, config, NOTICE, and official SHA256SUMS are in `vendor/openthai`. The browser implementation is an adaptation, not an official iApp browser release.

## Providers and rollout gate

`OCRProvider.initialize / recognize / dispose` is implemented by OpenThai and Tesseract. `OCRClient` owns reusable module workers, a comparison-session cache, progress, cancellation, and optional fallback. The validation lab disables fallback so a failing engine cannot be hidden by another engine's successful output.

Schema 2 schedules all necessary OCR across both documents before pagination-independent reconstruction/alignment in Standard and Deep modes. Cache keys verify actual RGBA SHA-256/dimensions plus app/provider implementation, selected engine/model/runtime, rendering scale, preprocessing and fallback configuration. Page numbers are excluded; a hit clones/rebinds page provenance, records zero fresh inference time and retains the reused inference duration. Failed/empty OCR leaves explicit missing coverage and an incomplete stage, rather than implying equality. See [full-pipeline measurements](PAGINATION_REFACTOR.md).

**OpenThai is primary in v0.3, as explicitly requested; Tesseract remains selectable and an optional fallback.** This supersedes the earlier Tesseract-default policy. It does not imply an accuracy/parity pass: Windows application control blocked the local Python executable, and the supplied real corpus is not a verified transcript dataset. An inference success or high confidence is not an accuracy pass.

OpenThai failure, unavailable/checksum-invalid model assets, no recognized lines, or average confidence below 0.65 can trigger the selected Tesseract fallback. The result records the actual engine, model version, runtime, and fallback reason. Cancellation does not trigger fallback. An empty model output on a blank page can also invoke fallback; this is conservative, not evidence that blank content changed.

## TypeScript port mapping

| Official behavior      | Browser port                                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Detector white border  | `pad=max(8,int(.05*min(H,W)))`, BGR border 255                                                                                                                                               |
| Detector resize        | Long side 1280, upsample cap 4, dimensions multiples of 32, Python ties-to-even rounding                                                                                                     |
| Detector normalization | **BGR** channels retained, /255, means .485/.456/.406, std .229/.224/.225, NCHW `[1,3,H,W]`                                                                                                  |
| DB processing          | Official det.yml thresholds .2 / .4 / unclip 1.4; OpenCV RETR_LIST contours, min-area rects, mask mean scores, Clipper round offsets, clipping to source coordinates                         |
| Crops                  | Perspective rectification, cubic interpolation, replicate border; tall crops tried upright and both rotations                                                                                |
| Recognizer             | Height 48; aspect-preserving width capped 3200; ratio-sorted batches up to 16; zero tensor padding; BGR grayscale flattening with top/bottom background median; normalization /127.5−1; NCHW |
| Character dictionary   | Official `rec_dict.txt`, blank class 0, dictionary characters, then appended space; no invented charset                                                                                      |
| CTC                    | Greedy argmax, repeated-frame collapse, blank separation; first-frame run probability and source-relative character positions                                                                |
| rec2                   | Re-read words containing mixed Thai/Latin letters, keep secondary result only when mixed-letter count decreases                                                                              |
| judge9                 | Source crop window resized 96×48, center 80 columns, `[N,1,48,80]` normalized /127.5−1; only ๕→๙ at probability ≥.95; preserve raw reading/correction provenance                             |
| Reading order          | Skew-adjusted rows, recursive XY cuts, prose-column tests, list and numbered-across guards, banded columns                                                                                   |
| Orientation            | Vertical-line confidence votes; 90/270 correction; deskew ≥2.5 degrees; weak upside-down pages retried with .15 confidence margin                                                            |
| Floating marks         | Fragment detection, neighboring-line attachment, re-recognition, digit/base-preservation guards                                                                                              |
| Text rules             | NFC, legacy Thai PUA mapping, mark ordering, sara am composition, script look-alike fixes, official decimal-comma rule                                                                       |
| Filtering              | Official .8 drop threshold, short digit/Latin height exceptions, invalid-Thai filter; dropped evidence retained                                                                              |
| Coordinates            | Inverse orientation/deskew transform back to source image coordinates                                                                                                                        |

Phone-photo dewarping is disabled, matching upstream defaults. Optional dewarp models are not included. Version 0.3 retains line quads, raw/final text and actual CTC frame positions, then performs bounded Viterbi alignment on recognition probabilities for grapheme localization. Neighboring frame boundaries and measured pitch project through rectified line quads and inverse image transforms; these are **aligned**, never exact glyph/ink bounds. Corrections without matching recognition evidence have unavailable geometry. No uniform line-width/character-count subdivision is used. Native PDF localization uses actual glyph advances, TJ kerning, font metrics and text/graphics matrices. Tesseract supplies actual symbol boxes when present, otherwise whole-word boxes, which are never split to pretend subword geometry is known. OpenCV.js interpolation/rounding and Float32 intermediates can differ from Python/NumPy; parity is still unverified. See [body/localization details](BODY_LOCALIZATION.md).

## Runtime and assets

onnxruntime-web **1.23.2**, WASM execution provider, one thread. OpenCV.js **4.11.0-release.1**. Four models total **8,255,621 bytes**, excluding dictionary, image processing, runtime, and Tesseract assets. Initialization checks the official model/dictionary/config/det.yml hashes and pinned runtime WASM/MJS SHA-256 values. Build checks enforce the Cloudflare Pages 25 MiB per-file limit. Models cache in same-origin CacheStorage keyed by exact revision, after verification. No document pixels or recognition results are cached there.

Every OCR result includes text, raw per-line readings, source-image quadrilaterals, uncalibrated confidence, page number, recognition duration, engine/model/runtime provenance, dropped regions, corrections, and review flags. Numbers, Thai numerals, units, and clause identifiers are flagged even at high confidence. Original visual comparison remains independent and unchanged.

## Validation commands

```
npm run assets
npm run models
node scripts/benchmark.mjs synthetic
node scripts/benchmark.mjs inspect
node scripts/benchmark.mjs renders
node scripts/benchmark.mjs real
```

On Windows PowerShell, isolate engines and optionally process every scanned page:

```powershell
$env:BENCHMARK_ENGINE='openthai'
$env:BENCHMARK_PAGES=(1..31) -join ','
node scripts/benchmark.mjs real
$env:BENCHMARK_ENGINE='tesseract'
node scripts/benchmark.mjs real
```

Use `benchmarks/private/corpus.json` to map role names (`civilBaseline`, `civilRevised`, `master`, `release`, `checked`) to local filenames. Private PDFs, OCR outputs, rendered pages, annotations, candidate alignments, and transcripts stay in ignored directories. Never copy them to `public`, deployment output, CI artifacts, or source control.

Once an approved Python environment is available, install the official dependencies and run:

```
python scripts/benchmark-native.py --images benchmarks/generated --output benchmarks/results/native-synthetic.json
python scripts/benchmark-native.py --images benchmarks/private/images --output benchmarks/results/private/native-real.json
```

These are the exact PNGs given to the browser providers, not separately resampled approximations. Native results must be compared for text, per-line quads/confidence, kept/dropped regions, ordering, corrections, and transformed coordinates. No native CPU timing is substituted for browser timing. See BENCHMARK_RESULTS.md for actual measurements and remaining gates.

Use `node scripts/compare-native.mjs <native-json> <browser-json> <output-json>` for a fail-closed comparison of source-image hashes, exact text/line/drop decisions, and box/confidence tolerances. This runner does not manufacture a pass when native outputs are absent.

For human ground truth, run `node scripts/prepare-ground-truth.mjs`, open `benchmarks/private/ground-truth/review.html` locally, edit/verify the transcripts against the source, and save the exported `approved.json` to that directory. Run `node scripts/score-ground-truth.mjs` only afterward. Proposed transcripts start unverified; editing one revokes its previous verification flag. The scorer requires the actual source-image hash and leaves unverified accuracy null.
