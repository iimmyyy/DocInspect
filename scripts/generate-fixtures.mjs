import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts, PDFName, PDFString, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
const dir = "fixtures/generated";
await mkdir(dir, { recursive: true });
async function make(name, lines, { thai = false, objectStreams = true } = {}) {
  const doc = await PDFDocument.create();
  doc.setCreationDate(new Date("2026-01-01"));
  doc.setModificationDate(new Date("2026-01-01"));
  doc.setTitle("Synthetic nonconfidential TOR regression fixture");
  doc.registerFontkit(fontkit);
  const font = thai
    ? await doc.embedFont(
        await readFile("public/fonts/NotoSansThai-Regular.ttf"),
      )
    : await doc.embedFont(StandardFonts.Helvetica);
  for (const text of lines) {
    const page = doc.addPage([595, 842]);
    text
      .split("\n")
      .forEach((line, i) =>
        page.drawText(line, { x: 50, y: 760 - i * 27, size: 14, font }),
      );
  }
  const bytes = await doc.save({ useObjectStreams: objectStreams });
  await writeFile(`${dir}/${name}.pdf`, bytes);
  return bytes;
}
const baseline = await make("baseline", [
  "4.1 CPU must have at least 8 cores\n4.1.1 RAM 16 GB\n4.2 Voltage -12.50 V",
  "5.1 Warranty 3 years\n5.2 Delivery 60 days",
]);
await writeFile(`${dir}/renamed-identical.pdf`, baseline);
await make("repaginated", [
  "4.1 CPU must",
  "have at least 8 cores\n4.1.1 RAM 16 GB\n4.2 Voltage -12.50 V",
  "5.1 Warranty 3 years\n5.2 Delivery 60 days",
]);
const annotated = await PDFDocument.load(baseline);
annotated
  .getPage(0)
  .node.set(
    PDFName.of("Annots"),
    annotated.context.obj([
      annotated.context.register(
        annotated.context.obj({
          Type: "Annot",
          Subtype: "Text",
          Rect: [25, 30, 45, 50],
          Contents: PDFString.of("Synthetic review note"),
          Name: "Comment",
          C: [1, 1, 0],
        }),
      ),
    ]),
  );
await writeFile(`${dir}/annotation-only.pdf`, await annotated.save());
const diagram = await PDFDocument.load(baseline);
diagram
  .getPage(0)
  .drawRectangle({
    x: 80,
    y: 450,
    width: 100,
    height: 80,
    color: rgb(0.2, 0.4, 0.8),
  });
await writeFile(`${dir}/diagram-only.pdf`, await diagram.save());
await make("changed-number", [
  "4.1 CPU must have at least 12 cores\n4.1.1 RAM 16 GB\n4.2 Voltage -12.50 V",
  "5.1 Warranty 3 years\n5.2 Delivery 60 days",
]);
await make("changed-decimal", [
  "4.1 CPU must have at least 8 cores\n4.1.1 RAM 16 GB\n4.2 Voltage -1250 V",
  "5.1 Warranty 3 years\n5.2 Delivery 60 days",
]);
await make("inserted", [
  "4.1 CPU must have at least 8 cores\n4.1.1 RAM 16 GB\n4.2 Voltage -12.50 V",
  "4.3 New installation requirement 30 days",
  "5.1 Warranty 3 years\n5.2 Delivery 60 days",
]);
await make("removed", [
  "4.1 CPU must have at least 8 cores\n4.1.1 RAM 16 GB\n4.2 Voltage -12.50 V",
]);
await make("reordered", [
  "5.1 Warranty 3 years\n5.2 Delivery 60 days",
  "4.1 CPU must have at least 8 cores\n4.1.1 RAM 16 GB\n4.2 Voltage -12.50 V",
]);
await make(
  "thai",
  [
    "๔.๑ หน่วยประมวลผล CPU ไม่น้อยกว่า ๘ cores\n๔.๑.๑ ความเร็ว 3.50 GHz\n๔.๒ รับประกัน 3 ปี",
  ],
  { thai: true },
);
const meta = await PDFDocument.load(baseline);
meta.setAuthor("Changed metadata only");
await writeFile(`${dir}/metadata.pdf`, await meta.save());
const compressed = await PDFDocument.load(baseline);
await writeFile(
  `${dir}/compression.pdf`,
  await compressed.save({ useObjectStreams: false }),
);
await writeFile(
  `${dir}/corrupted.pdf`,
  "%PDF-1.7\nThis is deliberately invalid PDF data.",
);
try {
  const png = await readFile("fixtures/scanned-tor.png"),
    doc = await PDFDocument.create(),
    image = await doc.embedPng(png),
    page = doc.addPage([550, 300]);
  page.drawImage(image, { x: 0, y: 0, width: 550, height: 300 });
  await writeFile(`${dir}/scanned.pdf`, await doc.save());
  const partial = await PDFDocument.load(await doc.save()),
    font = await partial.embedFont(StandardFonts.Helvetica);
  partial
    .getPage(0)
    .drawText("Synthetic native header", { x: 10, y: 280, size: 10, font });
  await writeFile(`${dir}/partial-text.pdf`, await partial.save());
} catch {
  console.log(
    "Generate synthetic benchmark images first for the optional scanned PDF fixture.",
  );
}
// A real Standard Security Handler R2 (40-bit RC4) encrypted PDF. Regression fixture only.
const md5 = (b) => createHash("md5").update(b).digest();
function rc4(key, input) {
  const s = Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  let i = 0;
  j = 0;
  return Buffer.from(
    input.map((v) => {
      i = (i + 1) & 255;
      j = (j + s[i]) & 255;
      [s[i], s[j]] = [s[j], s[i]];
      return v ^ s[(s[i] + s[j]) & 255];
    }),
  );
}
const padding = Buffer.from(
    "28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a",
    "hex",
  ),
  pad = (s) => Buffer.concat([Buffer.from(s), padding]).subarray(0, 32),
  id = Buffer.alloc(16, 42),
  permissions = Buffer.from([252, 255, 255, 255]),
  O = rc4(md5(pad("owner")).subarray(0, 5), pad("secret")),
  key = md5(Buffer.concat([pad("secret"), O, permissions, id])).subarray(0, 5),
  U = rc4(key, padding),
  stream = Buffer.from(
    "BT /F1 18 Tf 50 750 Td (Protected synthetic fixture) Tj ET",
  ),
  objectKey = md5(Buffer.concat([key, Buffer.from([5, 0, 0, 0, 0])])).subarray(
    0,
    10,
  ),
  encrypted = rc4(objectKey, stream);
const objects = [
  Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
  Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
  Buffer.from(
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
  ),
  Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
  Buffer.concat([
    Buffer.from(`<< /Length ${encrypted.length} >>\nstream\n`),
    encrypted,
    Buffer.from("\nendstream"),
  ]),
  Buffer.from(
    `<< /Filter /Standard /V 1 /R 2 /Length 40 /O <${O.toString("hex")}> /U <${U.toString("hex")}> /P -4 >>`,
  ),
];
const chunks = [Buffer.from("%PDF-1.4\n")],
  offsets = [0];
let offset = chunks[0].length;
for (let n = 0; n < objects.length; n++) {
  offsets.push(offset);
  const part = Buffer.concat([
    Buffer.from(`${n + 1} 0 obj\n`),
    objects[n],
    Buffer.from("\nendobj\n"),
  ]);
  chunks.push(part);
  offset += part.length;
}
const xref = `xref\n0 7\n0000000000 65535 f \n${offsets
  .slice(1)
  .map((n) => `${String(n).padStart(10, "0")} 00000 n \n`)
  .join(
    "",
  )}trailer\n<< /Size 7 /Root 1 0 R /Encrypt 6 0 R /ID [<${id.toString("hex")}> <${id.toString("hex")}>] >>\nstartxref\n${offset}\n%%EOF\n`;
chunks.push(Buffer.from(xref));
await writeFile(`${dir}/protected.pdf`, Buffer.concat(chunks));
console.log(
  "Generated nonconfidential PDF fixtures, including encrypted and damaged PDFs.",
);
