# Sentence-first document comparison (v0.3.1)

The previous word comparison could treat Thai spacing inside PDF text fragments as word boundaries. Version 0.3.1 first reconstructs continuous body requirements across lines/pages, normalizes Thai layout spaces with raw-offset provenance, matches sentence/requirement blocks and only then refines changed blocks into word/grapheme differences. This extends the existing logical alignment and localized source geometry.

## Text policy and UI

`sentence-first-thai-spacing-v1` collapses ordinary whitespace, ignores zero-width layout spaces/BOM and removes gaps between Thai text characters before reconstruction fingerprints and alignment. English word boundaries, distinct numeric tokens, decimal points, Thai/Arabic digits, units, signs and punctuation remain significant. For example, `อุปกรณ์ ต้อง รอง รับ` and `อุปกรณ์ต้องรองรับ` have the same comparison wording; `450`/`400`, `3.3`/`5`, `3.50`/`350`, `GB`/`MB`, `1 6`/`16` and `data base`/`database` remain different.

The source-flow map skips ignored raw spaces without inventing positions or losing original offsets. Raw PDF/OCR text remains available. Hierarchical scopes use the same spacing policy. A wrapped nested label such as `4.1 เครื่อง ...` remains a clause, while measurement-like decimal/unit strings retain their quantity guard.

`logical/sentences.ts` uses Unicode sentence segmentation within aligned requirements. A same-length segmentation view protects numbered labels, form-field dot leaders and common abbreviations; actual text/punctuation is never replaced. Equal sentences anchor the sequence first. Consecutive changed/added/deleted sentences can stay as a grouped window for the existing word/grapheme refinement, preserving split/merge and repeated-occurrence context. Each sentence pair retains normalized offsets and links to localized operations. Equal sentences have no difference regions.

The default viewer tab is **Sentence comparison**. It shows full sentence context with unchanged wording plain, baseline changes red and revised changes yellow. **Read reconstructed document text** displays both complete normalized documents in logical order with source-page references; each side can be downloaded as local UTF-8 text. Original PDFs, independent navigation, annotations and debug overlays remain available. Older saved results show a rerun notice rather than being silently reinterpreted. JSON retains sentence ranges/operation links and the text-policy version; imports validate these references.

This is text reconstruction, not semantic rewriting or a Thai language model. Thai requirements without reliable sentence punctuation stay whole. Thai meanings distinguished only by space placement are intentionally indistinguishable under this policy. Unusual abbreviations can still affect grouping. OCR substitutions, font-map errors, omitted text and ambiguous clause alignment remain reviewable; no punctuation, numeric value or spelling correction is silently inferred from a visual gap.

## Actual validation, 2026-12-03

- Strict TypeScript, ESLint and static build passed; 88 unit tests and 33 browser workflows passed.
- Regressions cover Thai gaps, NBSP/tabs/zero-width separators, cross-page wraps, raw numeric offsets after normalization, hierarchical scopes, repeated sentence insertion, equal-sentence anchors, punctuation-only boundary changes, numbered labels, dot leaders, abbreviations, decimals and actual character/recognition errors.
- Browser fixtures demonstrate zero operations/highlights for spacing-only Thai changes and number-only highlighting inside full sentence context. Screenshots with both source PDF canvases loaded are in ignored `benchmarks/results/sentence-thai-spacing.png`, `sentence-thai-numeric.png` and `sentence-context-numeric.png`.
- Production CSP/WASM, sentence-view rendering and source navigation passed on Chromium 159.0.8154.6 and Edge 158.0.4370.45. Firefox/Safari/mobile, low-memory suitability, WebGPU and official Python parity remain unverified.

The supplied Checked PDF was inspected locally: 31 pages, 98 annotations; its SHA-256 matched the private fixture copy. Annotated page 28 was rendered and inspected. Human notes remain separate review evidence and are not instructions to change application behavior or verified OCR transcripts.

### Same-source OCR replay

`scripts/validate-sentence-replay.mjs` reconstructs from identical saved native/OCR page evidence, avoiding inference/resampling differences when comparing text policies. Source reports and outputs remain private.

| Recorded measurement | Master / Release | Release / Checked |
| --- | ---: | ---: |
| Source pages | 36 / 31 | 31 / 31 |
| Candidate word/grapheme operations, v0.3.0 | 938 | 8 |
| Candidate operations, v0.3.1 | 875 | 8 |
| Equal normalized body groups, before / after | 265 / 268 | 506 / 506 |
| Sentence/requirement groups | 596 | 536 |
| EQUAL operations with highlight regions | 0 | 0 |
| Changed sentence groups with no changed operation | 0 | 0 |
| Conclusion | INCONCLUSIVE | INCONCLUSIVE |

Fewer candidate operations do not establish higher accuracy. Real revisions, OCR errors and pairing ambiguity remain mixed until human verification. This replay is not fresh OCR, an end-to-end timing measurement or a scored accuracy benchmark.

### Fresh production run on the supplied example

Master / Checked was compared afresh in the production browser application: 36 native Master pages, 31 Checked pages rejected as unreliable native text and processed with OpenThai WASM, 98 annotations retained separately. End-to-end time was **214.419 s**, including **5.061 s** for logical reconstruction/alignment/initial mapping. There were 596 sentence groups, 453 paired logical groups (237 across different source pages), 268 equal normalized body groups and 876 candidate operations (284 INSERT, 235 DELETE, 357 REPLACE). Localization was 271 exact / 566 aligned / 39 unavailable; 743 operations required review. EQUAL-highlight regions and OCR-line centers inside excluded regions were both zero. The conclusion remained **INCONCLUSIVE**. There were zero external/non-read requests and no browser errors.

Maximum sampled aggregate browser working set was **2077.1 MiB** (276 samples). This includes PDF/browser/worker/WASM memory, can double-count shared pages or miss brief peaks, excludes JSON export/the separate Node process, and was collected while development/test activity was present on the desktop. It is not an instantaneous inference-only peak or a statistical performance estimate. Full JSON remains large; low-memory/mobile suitability is not established.

The fresh report passed current schema-3 import validation and a same-evidence replay: 876 operations and 596 sentence groups reproduced, with zero equal-highlight or empty-change groups. These checks verify execution/mapping consistency, not OCR correctness. CER/WER, numeric/unit/clause accuracy and localization accuracy remain unscored pending verified transcripts and aligned passages.

The viewer, reconstructed-text preview and annotated source were visually inspected. Private artifacts include `sentence-master-checked.json`, `sentence-master-checked-summary.json`, `sentence-master-checked-viewer.png`, `sentence-master-checked-reconstructed-text.png`, `sentence-master-checked-sources.png`, `sentence-master-checked-baseline.txt`, `sentence-master-checked-revised.txt` and `*-sentence-replay.json` under `benchmarks/results/private`. Text downloads are reconstructed machine transcripts, not approved ground truth. They are excluded from GitHub and deployment assets.

To reproduce with the private corpus already configured:

```powershell
npm run build
node scripts/serve-dist.mjs
# Another terminal, without rebuilding during the run:
$env:BODY_PAIR='sentence-master-checked'
node scripts/validate-body-localization.mjs
# With the dev server at 127.0.0.1:5173:
node scripts/validate-sentence-replay.mjs
node scripts/validate-sentence-replay.mjs sentence-master-checked
```

The older `reassess-body-localization.mjs` compares geometry only within one text policy. It refuses pre-sentence archives under the current policy; use the reconstruction replay above for those records.
