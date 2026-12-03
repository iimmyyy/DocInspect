import type { Bounds } from "../localization/types";
import type { TextBox } from "../../types";
export type RegionKind =
  | "TITLE"
  | "HEADING"
  | "BODY_TEXT"
  | "TABLE"
  | "HEADER"
  | "FOOTER"
  | "PAGE_NUMBER"
  | "SIGNATURE"
  | "IMAGE"
  | "INFOGRAPHIC"
  | "UNKNOWN";
export interface LayoutRegion {
  id: string;
  kind: RegionKind;
  box: Bounds;
  included: boolean;
  confidence: number;
  needsReview: boolean;
  reason: string;
  manual?: boolean;
  fingerprint?: string;
  text?: string;
  nativeCovered?: boolean;
}
export interface PageLayout {
  version: "body-layout-1";
  width: number;
  height: number;
  regions: LayoutRegion[];
  skipOCR: boolean;
  needsReview: boolean;
  issues: string[];
  analysisMs: number;
  imageToPDF: [number, number, number, number, number, number];
  annotationMode: "excluded";
  bodyOverride?: Bounds;
  exclusions: Bounds[];
  inclusions: Bounds[];
}
export interface LayoutInput {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  pdfWidth: number;
  pdfHeight: number;
  page: number;
  nativeBoxes: TextBox[];
  nativeReliable: boolean;
  images: Bounds[];
}
export interface LayoutOverride {
  documentHash: string;
  side: "original" | "revised";
  page: number;
  body?: Bounds;
  exclusions: Bounds[];
  inclusions: Bounds[];
  decisions?: Record<string, boolean>;
}
export const inside = (x: number, y: number, b: Bounds) =>
  x >= b.x && y >= b.y && x <= b.x + b.width && y <= b.y + b.height;
export const area = (b: Bounds) => Math.max(0, b.width) * Math.max(0, b.height);
export function intersection(a: Bounds, b: Bounds): Bounds {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}
export function union(boxes: Bounds[]): Bounds {
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}
export function includedPoint(layout: PageLayout, x: number, y: number) {
  if (layout.exclusions.some((b) => inside(x, y, b))) return false;
  if (layout.inclusions.some((b) => inside(x, y, b))) return true;
  if (layout.bodyOverride && !inside(x, y, layout.bodyOverride)) return false;
  if (layout.regions.some((r) => !r.included && inside(x, y, r.box)))
    return false;
  return layout.regions.some((r) => r.included && inside(x, y, r.box));
}
