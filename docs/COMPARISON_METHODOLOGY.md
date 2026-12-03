# Comparison methodology (schema 3)

## Binary verification

File size, SHA-256 and completed direct byte comparison are first and unchanged. Read overlapping bytes in 4 MiB chunks, count unequal trailing bytes and retain the first zero-based offset. Only direct equality establishes `BINARY_IDENTICAL` and 100% file identity. It immediately skips PDF/rendering/OCR imports. Different bytes alone never establish a content change; Quick Verify returns INCONCLUSIVE. Read/hash failures are processing errors, not differences.

## Source text and reconstruction

PDF.js locally extracts metadata, forms, dimensions/rotations, annotations, native strings and viewport-transformed boxes. Annotations have independent fingerprints; content/OCR renders disable annotations. Digital signature presence is not cryptographic validation.

Both Standard and Deep modes reconstruct the necessary text across **both entire documents before matching content**. Native reliability checks detect insufficient text, replacement/private glyphs, C1/extended-Latin mojibake and invalid Thai marks. Sparse valid captions/headers over images also require OCR. Syntactically plausible wrong words or other incomplete layers can evade these heuristics.

Local OCR runs sequentially in provider workers, reusing sessions across pages. Low confidence can trigger a higher-resolution retry. Native raw text, OCR lines/dropped regions/confidence, actual engine/model version and fallback reasons remain available. Actual pixel hashes/dimensions and implementation/engine/model/runtime/rendering/preprocessing/fallback configuration govern cache reuse; page number alone is insufficient. Cache hits clone/rebind page evidence and distinguish reused inference duration from zero new inference time.

Before inference, lightweight layout analysis includes body/title/table regions and masks detected artwork/signatures/margins. UNKNOWN remains eligible and reviewable. Hash-bound manual rectangles/decisions can override classification. Raw/normalized text slices survive reconstruction and map fine differences to actual native glyph metrics or measured OCR alignment. The default viewer paints changed pieces only, with separate debug fragment boxes. See [body segmentation, geometry, actual browser validation and limits](BODY_LOCALIZATION.md).

The hierarchy is document → section → clause → paragraph → span. Nodes retain original labels, scoped stable IDs, parents/order, raw and normalized text, confidence and all source references. A clause can span multiple pages; local labels are not globally unique. Wrapped lines are joined without removing meaningful digits, decimals, punctuation, operators, units or wording. Column/row geometry is heuristic; uncertain tables/layouts remain reviewable.

Repeated margin exclusions require minimum-three-page/60% consensus and protect numeric, technical and mandatory content. Bare page numbers additionally require position-consistent sequential labels. Excluded raw spans/boxes remain inspectable; proximity to a page edge alone does not remove a requirement.

## Global alignment and fine differences

Version 0.3.1 uses `sentence-first-thai-spacing-v1`: join wrapped body flow, normalize layout gaps between Thai characters, preserve normalized-to-raw source slices, align logical requirements, then anchor equal reconstructed sentences before refining changed sentence groups into word/grapheme operations. English word boundaries, distinct numbers, decimals, units and punctuation stay significant. Numbered labels and form-field dot leaders stay attached during sentence segmentation. The full normalized document text can be inspected/downloaded alongside original PDFs. This is conservative text reconstruction, not semantic rewriting or a Thai language model. See [actual validation and limits](SENTENCE_FLOW.md).

Distinctive normalized hashes and scoped exact anchors form an LIS/patience-style sequence backbone. Exact anchors outside it represent relative-order movement rather than page shifts. Grouped gap DP supports up to three adjacent units per side (all four paired topologies); large gaps use a band and record its limit. Global remaining-candidate recovery uses character n-grams, hierarchy and neighboring content, without page proximity as a condition.

Similarity proposes correspondence, not equality. Only exact conservative normalized bodies can confirm a lexical body match. Competing duplicates, uncertain group boundaries, incomplete coverage, low-confidence/dropped or experimental OCR and truncated/timed-out fine diffs remain unresolved. Fine diffs retain character, Thai/English word, numeric, unit, identifier and requirement-wording evidence.

`contentChange` is independent of `structuralChanges`. A body can be MODIFIED, RENUMBERED and REFLOWED together; unchanged content can move or reflow. Page shifts never establish body changes. Structural flags on uncertain matches require review. Manual pairing invalidates old equality/severity, recomputes evidence and exposes displaced/reused targets. Deterministic impact/severity rules are review aids.

## Independent visual evidence

Page matching follows logical reconstruction as full-page raster diagnostics. Exact RGBA comparison retains every changed pixel/dimension; tolerant Pixelmatch and optional brightness/grayscale preprocessing never erase exact changes. Full-page changes do not determine logical status.

Matched units also receive cropped source-region evidence: bounding-box unions per source page are stacked in reading order and compared at scale 1. Reflow/layout can still change these pixels; this is not image registration or semantic verification. Four cached canvases, six source pages per side and 24-million-pixel guards bound rendering. Missing boxes, ambiguous/unmatched content and oversized regions are explicitly unresolved. Outside-text diagrams, images, stamps and signatures remain covered by page diagnostics or unresolved page entries.

The content-linked viewer independently navigates baseline/revised original source pages and exposes provenance/fine diffs. It paints only localized DELETE/REPLACE baseline pieces in red and INSERT/REPLACE revised pieces in yellow. EQUAL has no overlay. Whole source-fragment rectangles are a separate off-by-default debug option. The original paired-PDF overlay/slider/pixel-mask view remains available. Annotation-enabled/disabled views are distinct from underlying content evidence.

## Classification and records

The default logical basis uses the logical summary: confirmed body additions/removals/modifications yield CHANGED; missing/uncertain evidence without a confirmed change yields INCONCLUSIVE; complete exact content yields UNCHANGED. Visual/layout and annotation assessments are independent. Users can select visual/layout as the primary basis.

| Result status | Meaning |
|---|---|
| BINARY_IDENTICAL | Completed direct-byte equality; further analysis skipped |
| VISUALLY_IDENTICAL | Complete matched raster/layout/annotation evidence unchanged; not binary identity or absolute equivalence |
| NO_CONTENT_DIFFERENCES_DETECTED | Logical bodies unchanged; visual/layout/annotation evidence can still differ or be unresolved |
| CONTENT_DIFFERENCES_DETECTED | Confirmed body changes under logical basis, or changed raster/layout/annotations under explicitly selected visual basis |
| INCONCLUSIVE | Selected scope lacks sufficient reliable/complete correspondence |
| PROCESSING_ERROR | Failure/cancellation; completed evidence retained and no equality claim |

Schema 3 reports/history include graphs, offset maps, layouts, localized differences, references, coverage, content/structure/visual evidence, OCR provenance and limitations. Schema 1 archives retain legacy page-based status with a warning that logical comparison was not run; schema 2 lacks localized difference evidence. Imports are supplied records, not authenticated fresh comparisons. Accepted-only exports preserve unresolved evidence and do not certify whole-document equality.

See [actual synthetic/browser/private TOR results and limits](PAGINATION_REFACTOR.md). Real matches, annotations and master text are candidate evidence until manually verified; no accuracy is calculated from unverified references.
