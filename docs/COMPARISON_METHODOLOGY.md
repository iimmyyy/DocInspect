# Comparison methodology

## 1. Binary verification

Compare sizes, read both inputs in 4 MiB chunks, compare every overlapping byte, count unequal trailing bytes, and calculate SHA-256. Filenames are irrelevant. The first offset is zero-based. Only a completed direct-byte comparison can establish `BINARY_IDENTICAL` and 100% file identity. This immediately skips PDF/OCR work.

Web Crypto is used for bounded files. Large-file hashing uses incremental @noble/hashes; no streaming Web Crypto digest is claimed. Read/hash errors are processing errors, never differences.

## 2. Structure and native evidence

PDF.js extracts title/author/creator/producer/dates/version, dimensions, rotations, annotations, accessible forms, encryption filter information, and signature presence. Signature validation is not implemented. Annotation counts are metadata; annotation-free content rasters are compared. Enabling annotations in the viewer is a distinct evidence view.

Keep native raw text, canonical/normalized text, boxes, and page references. Heuristic integrity checks identify insufficient or corrupt text, including Thai mojibake, embedded accented Latin substitutions, unmapped private glyphs, replacement characters, and invalid marks. Presence of any text is insufficient. Well-formed incorrect words may evade these checks.

## 3. Page pairing

A low-resolution rendering yields an exact SHA fingerprint and a differential perceptual hash. Normalized native text similarity and page dimensions add evidence. Dynamic programming handles sequence gaps; high-similarity unmatched pairs are recovered as potential moves. Thresholds and ambiguity margins are configurable. Inserting a page does not shift the identity of every later page. Ambiguous repeated layouts require human review.

## 4. Visual evidence

Render a matched pair with the same PDF.js settings and scale, annotations disabled. Pad only missing canvas area white. Compare exact RGBA bytes, retaining every changed pixel, dimension changes, and connected-region bounding boxes. Tolerant Pixelmatch results are separate and cannot erase exact changes. Optional normalization only affects the tolerant score.

The viewer re-renders source evidence and can generate an exact pixel mask at its own viewing resolution. Its annotation toggle and zoom do not mutate recorded comparison results. Raster equality is conditional on rendering settings, not semantic or binary equivalence.

## 5. Local OCR

Deep Analysis OCRs only pages without reliable native text, prioritizing changed/unmatched pages. One worker/session per selected provider is reused, with progress/cancellation, local models, per-page confidence, retained dropped evidence, and a higher-resolution retry when confidence is low. No external inference endpoint is used. OpenThai is experimental and manually selectable; actual fallback provenance is recorded.

Original native text is retained when replaced by OCR. Confidence is model-reported and uncalibrated. Numeric tokens, Thai numerals, technical units, and hierarchical identifiers are flagged for source review. OCR uncertainty cannot invalidate independent pixel evidence.

## 6. Text and TOR review

NFC and repeated-whitespace normalization preserve digits, decimals, signs, unit case, dates, and model numbers. Raw and normalized diffs are available at character, Thai-aware word, line, paragraph, and clause levels. Header/footer removal is not silently applied.

Clause parsing supports arbitrary-depth Arabic/Thai numeric identifiers and page continuations. Matching uses identifier, content similarity, parent context, and order; same numbers alone do not prove the same requirement. Low-confidence or unrelated same-ID content is reviewable. Users can correct pairings, accept/dismiss findings, select them, and add notes. Corrected matches are not silently verified.

Explicit financial, mandatory-obligation, technical, quantity, eligibility, delivery/warranty, and service rules explain impact/severity. They are review aids, not verified procurement/legal opinions.

## 7. Final classification

| Status                          | Meaning                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------- |
| BINARY_IDENTICAL                | Completed direct binary equality; only status displaying 100% file identity                 |
| VISUALLY_IDENTICAL              | All relevant matched rasters equal under configured conditions; not absolute equivalence    |
| NO_CONTENT_DIFFERENCES_DETECTED | Completed content analysis found none; no absolute-equivalence guarantee                    |
| CONTENT_DIFFERENCES_DETECTED    | Visible/textual differences, added/removed/moved pages detected; uncertainty still reported |
| INCONCLUSIVE                    | Insufficient completed evidence or ambiguous matching to establish content equivalence      |
| PROCESSING_ERROR                | Failed or cancelled processing; completed stages retained; no equality claim                |

Exports include method, version/settings, inputs/hashes, page references, stages, metadata, findings, OCR provenance, and uncertainty. Selecting only accepted findings does not turn a partially reviewed document into verified equivalence.
