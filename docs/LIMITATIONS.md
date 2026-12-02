# Limitations and incomplete release gates

## OpenThai

- Functional browser WASM inference has been exercised. Official native Python parity is **unverified**, because Windows application control rejected the downloaded project-local Python executable. No security controls were disabled.
- The real corpus has no manually verified transcript dataset. CER/WER/numeric/unit/clause accuracy for real PDFs remains **null**, even when master clauses or annotations seem relevant. Synthetic exact transcripts support regression scores, not representative claims.
- WebGPU, Firefox, Safari, mobile-browser performance, and optional phone-photo dewarping have not passed compatibility/accuracy gates. WebGPU is disabled. Chromium and Microsoft Edge WASM smoke tests are recorded in the benchmark report; they do not establish all-browser accuracy.
- OpenThai remains selectable experimental; Tesseract is retained as default/fallback.
- Browser confidence is model confidence, never a calibrated probability of correctness. Dropped regions and OCR corrections remain available. Numeric specifications always need visual review.
- Python and OpenCV.js interpolation, contour rounding, and tensor floating-point behavior may differ. Exact runtime reproduction has not been established solely by porting code.

## Comparison

- Pixel equality applies only to the configured PDF.js version, scale, annotation mode, and browser. It is not binary or semantic equivalence.
- Content comparison excludes annotations; viewer evidence can show them independently. The checked/release private pair has one unresolved base-raster difference on page 28; this is not automatically a confirmed wording revision.
- Native text can be corrupt while appearing syntactically valid. Checks detect the supplied mojibake/Thai corruption, but cannot verify all underlying font maps.
- Page matching is heuristic. Dense repeated layouts, blank pages, scanned page noise, unrelated rewrites, and many-to-many pagination can be ambiguous. Clause matching can span pages but does not solve arbitrary semantic equivalence or duplicate numbering perfectly.
- Repeated margin exclusions require conservative consensus and retain raw source spans for inspection. Numeric/technical/mandatory text is protected; bare page numbers require sequential position evidence. Unrecognized or changing headers/footers may still enter logical content. Geometry is not a complete semantic reading-order/table recognizer.
- Exact comparison counts small noise too. Optional tolerant preprocessing supports brightness/grayscale normalization; general visual-image registration, denoising, and deskew are not a separate production visual pipeline. OpenThai independently deskews for OCR only.
- Digital signature cryptographic verification is not implemented. Password-protected files need a locally unlocked copy. Corrupt files return processing errors rather than equality.
- Source coordinates for OCR are line boxes; native boxes derive from PDF.js viewport/text transforms, including page rotation. They remain approximate glyph-region bounds, not exact character selection.
- Manual re-pairing invalidates old equality/severity/decisions, recomputes diff evidence and exposes displaced/reused source content. Automatic grouped matching supports up to three units per side; arbitrary group sizes, full many-to-many manual editing, manual page alignment edits and complete table virtualization remain future work.
- Versioned JSON imports validate the top-level schema and binary-identity consistency, not authenticity or cryptographic provenance. Imported results are supplied records, not a fresh comparison.

## Reports and operation

- PDF export embeds a licensed Thai/Latin font; unsupported glyphs cause an explicit export error instead of silent replacement. Thai wrapping and long source texts should be reviewed in the rendered report. Excel is UTF-8 capable; recipient font availability determines display.
- 512 MiB/file, 600 pages/PDF, 24 million pixels/render. PDF parser and OCR memory can be large even with bounded page rendering. Recorded benchmark peak working sets are sampled process-tree resident memory, not exact instantaneous allocation peaks.
- Static build and Cloudflare Pages instructions are provided. No live Cloudflare deployment/account configuration has been performed in this workspace.
