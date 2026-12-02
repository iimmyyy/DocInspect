import type {
  Progress,
  WorkerRequest,
  WorkerResponse,
  WorkerTask,
} from "../types";
export class EngineWorker {
  private worker: Worker;
  private sequence = 0;
  private jobs = new Map<
    number,
    {
      resolve: (value: unknown) => void;
      reject: (error: Error) => void;
      progress?: (p: Progress) => void;
    }
  >();
  constructor() {
    this.worker = new Worker(new URL("./engine.worker.ts", import.meta.url), {
      type: "module",
    });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const m = event.data,
        j = this.jobs.get(m.id);
      if (!j) return;
      if (m.kind === "progress") j.progress?.(m.progress);
      else {
        this.jobs.delete(m.id);
        if (m.kind === "error") j.reject(new Error(m.error));
        else j.resolve(m.value);
      }
    };
    this.worker.onerror = (event) => {
      for (const j of this.jobs.values())
        j.reject(new Error(event.message || "Processing worker failed"));
      this.jobs.clear();
    };
  }
  run<T>(task: WorkerTask, progress?: (p: Progress) => void): Promise<T> {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.jobs.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        progress,
      });
      this.worker.postMessage({ id, task } satisfies WorkerRequest);
    });
  }
  terminate() {
    this.worker.terminate();
    for (const j of this.jobs.values())
      j.reject(new DOMException("Comparison cancelled", "AbortError"));
    this.jobs.clear();
  }
}
