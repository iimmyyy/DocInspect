import type { Severity } from "../../types";
const rules: {
  pattern: RegExp;
  category: string;
  severity: Severity;
  rule: string;
  impact: string;
}[] = [
  {
    pattern: /budget|price|baht|THB|งบประมาณ|ราคา|วงเงิน/i,
    category: "Budget / price",
    severity: "Critical",
    rule: "FINANCIAL-01: changed financial clause or value",
    impact:
      "Review pricing, budget approval, and the proposed financial offer.",
  },
  {
    pattern: /must|shall|mandatory|obligat|ต้อง|จำเป็น|บังคับ/i,
    category: "Mandatory obligation",
    severity: "High",
    rule: "OBLIGATION-01: mandatory wording changed",
    impact:
      "Review whether the proposed solution still meets the stated obligation.",
  },
  {
    pattern:
      /CPU|GHz|MHz|GB|TB|cores?|processor|specification|ไม่น้อยกว่า|ไม่เกิน|คุณลักษณะ|ความจุ/i,
    category: "Technical specification",
    severity: "High",
    rule: "TECH-01: changed technical requirement",
    impact:
      "Review the equipment specification and minimum/maximum requirements.",
  },
  {
    pattern: /quantity|units?|จำนวน|ชิ้น|เครื่อง|ชุด/i,
    category: "Product quantity",
    severity: "High",
    rule: "QUANTITY-01: quantity-related clause changed",
    impact: "Review the bill of quantities and delivery scope.",
  },
  {
    pattern: /qualification|certif|ISO|bidder|ผู้เสนอราคา|คุณสมบัติ|รับรอง/i,
    category: "Bidder qualifications / certification",
    severity: "High",
    rule: "ELIGIBILITY-01: eligibility or certification clause changed",
    impact: "Review bidder eligibility and supporting documentation.",
  },
  {
    pattern:
      /deliver|warranty|days?|months?|years?|ส่งมอบ|ประกัน|วัน|เดือน|ปี/i,
    category: "Delivery / warranty period",
    severity: "Medium",
    rule: "TIME-01: delivery, warranty, or time clause changed",
    impact: "Review schedule, delivery commitments, and warranty coverage.",
  },
  {
    pattern: /install|training|acceptance|ติดตั้ง|อบรม|ตรวจรับ/i,
    category: "Installation / training / acceptance",
    severity: "Medium",
    rule: "SCOPE-01: service or acceptance clause changed",
    impact: "Review installation, training, and acceptance plans.",
  },
];
export function analyzeRequirement(original: string, revised: string) {
  const text = `${original}\n${revised}`;
  // Domain-specific rules take precedence over generic mandatory wording.
  const rule = [
    ...rules.filter((r) => r.category !== "Mandatory obligation"),
    ...rules.filter((r) => r.category === "Mandatory obligation"),
  ].find((r) => r.pattern.test(text));
  const values = (s: string) =>
    s
      .match(
        /[-−]?[0-9๐-๙]+(?:[.,][0-9๐-๙]+)*(?:\s*(?:GHz|MHz|GB|TB|MB|mm|cm|kg|kW|%|cores?|บาท|วัน|เดือน|ปี))?/gi,
      )
      ?.join("; ") ?? "";
  return {
    category: rule?.category ?? "General requirement",
    field:
      rule?.category === "Technical specification" && /CPU|cores?/i.test(text)
        ? "CPU / core specification"
        : (rule?.category ?? "Clause content"),
    previousValue: values(original),
    revisedValue: values(revised),
    severity: rule?.severity ?? ("Unknown" as Severity),
    rule:
      rule?.rule ??
      "GENERAL-00: no category rule matched; reviewer judgement required",
    impact:
      rule?.impact ??
      "Review the source evidence to determine the practical impact.",
  };
}
