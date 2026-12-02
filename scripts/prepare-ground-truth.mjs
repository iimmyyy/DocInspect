import { readFile, mkdir, writeFile } from "node:fs/promises";
const root = "benchmarks/private/ground-truth";
await mkdir(root, { recursive: true });
const read = async (p) =>
  JSON.parse((await readFile(p, "utf8")).replace(/^\ufeff/, ""));
const outputs = [];
for (const engine of ["openthai", "tesseract"]) {
  try {
    outputs.push(
      ...(await read(`benchmarks/results/private/real-${engine}.json`)).results,
    );
  } catch {
    /* A single-engine run can still prepare a candidate pack. */
  }
}
if (!outputs.length)
  outputs.push(...(await read("benchmarks/results/private/real.json")).results);
const selected = [1, 28, 31],
  pages = selected.map((page) => {
    const rows = outputs.filter((r) => r.page === page && !r.error),
      a = rows.find((r) => r.engine === "openthai"),
      b = rows.find((r) => r.engine === "tesseract");
    return {
      page,
      sourceImageSHA256: a?.imageSHA256 ?? b?.imageSHA256 ?? "",
      verified: false,
      reviewedAt: null,
      provenance:
        "Machine-proposed transcript. Pending human source verification; master revisions and annotations are not ground truth.",
      text: a?.result.text ?? "",
      openthai: a?.result.text ?? "",
      tesseract: b?.result.text ?? "",
    };
  });
await writeFile(
  `${root}/candidates.json`,
  JSON.stringify({ schemaVersion: 1, role: "release", pages }, null, 2),
);
const payload = JSON.stringify(pages).replace(/</g, "\\u003c");
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>Private OCR ground-truth review</title><style>body{font:16px/1.6 'Segoe UI',sans-serif;margin:30px;color:#26343d;background:#f5f8f9}main{display:grid;grid-template-columns:1fr 1fr;gap:25px}img{width:100%;border:1px solid #ccd6db}textarea{width:100%;min-height:65vh;font:16px/1.8 'Segoe UI',sans-serif;box-sizing:border-box;padding:15px}button,select{font:inherit;padding:10px;margin:8px}details{white-space:pre-wrap}aside{position:sticky;top:15px;max-height:90vh;overflow:auto}label{display:block;margin-top:15px}.warning{background:#fff4d5;padding:15px;border:1px solid #e7d293}</style><h1>Private ground-truth review</h1><p class="warning">All transcripts below are machine proposals, not verified ground truth. Check every character, number, decimal, unit, and clause identifier against the image. Existing annotations and master clauses are candidate evidence only. Keep this file and its export private.</p><select id="page"></select><button id="export">Export reviewed dataset JSON</button><main><aside><img id="source" alt="Original scanned source page"></aside><section><label>Reference transcript, edited and checked against source<textarea id="truth"></textarea></label><label><input id="verified" type="checkbox"> I have manually verified this transcript against this source image</label><p id="hash"></p><details><summary>OpenThai machine proposal</summary><p id="open"></p></details><details><summary>Tesseract machine proposal</summary><p id="tess"></p></details></section></main><script>const pages=${payload};const select=document.querySelector('#page'),truth=document.querySelector('#truth'),verified=document.querySelector('#verified');for(const p of pages){const option=document.createElement('option');option.value=p.page;option.textContent='Release page '+p.page;select.append(option);}function current(){return pages.find(p=>p.page===Number(select.value));}function show(){const p=current();document.querySelector('#source').src='../images/release-page-'+p.page+'.png';truth.value=p.text;verified.checked=p.verified;document.querySelector('#open').textContent=p.openthai;document.querySelector('#tess').textContent=p.tesseract;document.querySelector('#hash').textContent='Source pixel SHA-256: '+p.sourceImageSHA256;}select.onchange=show;truth.oninput=()=>{current().text=truth.value;current().verified=false;verified.checked=false;};verified.onchange=()=>{const p=current();p.verified=verified.checked;p.reviewedAt=p.verified?new Date().toISOString():null;p.provenance=p.verified?'Human-confirmed in private local source review tool':'Machine proposal pending human verification';};document.querySelector('#export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({schemaVersion:1,role:'release',pages},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='approved.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};show();</script></html>`;
await writeFile(`${root}/review.html`, html);
console.log(
  `Prepared ${pages.length} candidate pages. Human verification remains required. Open ${root}/review.html locally; save the exported approved.json in this directory.`,
);
