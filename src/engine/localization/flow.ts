import type { LogicalNode } from "../logical/types";
import { clauseStart, joinFlow, thaiJoin } from "../logical/normalize";
import type { TextSourceSlice } from "./types";
import { graphemes } from "./text";
export function sourceFlow(spans: LogicalNode[], stripIdentifier = false) {
  let text = "";
  const map: TextSourceSlice[] = [];
  const add = (
    value: string,
    spanId: string,
    rawStart: number,
    rawEnd: number,
  ) => {
    const start = text.length;
    text += value;
    const linear = value.length === rawEnd - rawStart,
      previous = map.at(-1);
    if (
      previous &&
      linear &&
      previous.linear &&
      previous.spanId === spanId &&
      previous.end === start &&
      previous.rawEnd === rawStart
    ) {
      previous.end = text.length;
      previous.rawEnd = rawEnd;
    } else
      map.push({ start, end: text.length, spanId, rawStart, rawEnd, linear });
  };
  spans.forEach((span, i) => {
    const raw = span.rawText,
      start = stripIdentifier && i === 0 ? clauseStart(raw) : null,
      bodyOffset = start ? raw.indexOf(start.body) : 0,
      source = raw.slice(bodyOffset),
      trimmed = source.trim();
    if (!trimmed) return;
    const leading = source.indexOf(trimmed),
      visible = trimmed.replace(/[\u200b\ufeff]/g, ""),
      joined = joinFlow(text, visible);
    if (text && joined.length > text.length + visible.length) text += " ";
    let whitespace: { start: number; end: number } | null = null;
    for (const g of graphemes(trimmed)) {
      if (/^[\u200b\ufeff]+$/.test(g.text)) continue;
      if (/^\s+$/u.test(g.text)) {
        if (!whitespace) whitespace = { start: g.start, end: g.end };
        else whitespace.end = g.end;
        continue;
      }
      if (whitespace) {
        if (!thaiJoin(text, g.key))
          add(
            " ",
            span.id,
            bodyOffset + leading + whitespace.start,
            bodyOffset + leading + whitespace.end,
          );
        whitespace = null;
      }
      add(
        g.key,
        span.id,
        bodyOffset + leading + g.start,
        bodyOffset + leading + g.end,
      );
    }
  });
  return { text, map };
}
