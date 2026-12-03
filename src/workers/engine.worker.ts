import { compareBinary } from "../engine/binary/compare";
import { matchPages } from "../engine/page-matching/match";
import { comparePixels, differenceMask } from "../engine/visual/pixels";
import { analyzeClauses } from "../engine/clauses/parse";
import { textDiff } from "../engine/text/diff";
import { compareLogical } from "../engine/logical/align";
import { analyzeLayout } from "../engine/layout/analyze";
import { localizedDifferences } from "../engine/localization/differences";
import type { WorkerRequest, WorkerResponse } from "../types";
self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, task } = event.data;
  const send = (m: WorkerResponse) => self.postMessage(m);
  try {
    let value: unknown;
    switch (task.kind) {
      case "differences":
        value = task.logical.alignments.map((e) => ({
          id: e.id,
          operations: localizedDifferences(
            task.logical.original,
            task.logical.revised,
            e,
            task.original,
            task.revised,
          ),
          sourceText: e.sourceText,
          sentences: e.sentences,
        }));
        break;
      case "layout":
        value = analyzeLayout(task.input);
        break;
      case "logical":
        value = compareLogical(
          task.original,
          task.revised,
          task.minimumConfidence,
        );
        break;
      case "binary":
        value = await compareBinary(task.original, task.revised, (progress) =>
          send({ id, kind: "progress", progress }),
        );
        break;
      case "match":
        value = matchPages(task.original, task.revised, task.settings);
        break;
      case "pixels":
        value = comparePixels(task.input);
        break;
      case "mask":
        value = differenceMask(task.input);
        break;
      case "clauses":
        value = analyzeClauses(task.original, task.revised);
        break;
      case "text":
        value = textDiff(
          task.original,
          task.revised,
          task.level,
          task.normalize,
        );
        break;
    }
    send({ id, kind: "result", value });
  } catch (error) {
    send({
      id,
      kind: "error",
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
