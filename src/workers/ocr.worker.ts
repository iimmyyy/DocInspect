import type {
  OCRProvider,
  OCRWorkerMessage,
  OCRWorkerResponse,
} from "../engine/ocr/types";
const send = (message: OCRWorkerResponse) => self.postMessage(message);
let provider: OCRProvider | null = null;
self.onmessage = async (event: MessageEvent<OCRWorkerMessage>) => {
  const { id, kind, input, engine } = event.data;
  const progress = (message: string) => send({ id, kind: "progress", message });
  try {
    if (!provider || provider.engine !== engine) {
      await provider?.dispose();
      provider =
        engine === "openthai"
          ? new (
              await import("../engine/ocr/openthai/provider")
            ).OpenThaiProvider()
          : new (await import("../engine/ocr/tesseract")).TesseractProvider();
    }
    if (kind === "initialize") {
      await provider.initialize(progress);
      send({ id, kind: "result", result: null });
    } else {
      if (!input) throw new Error("Missing OCR image");
      const result = await provider.recognize(input, progress);
      send({ id, kind: "result", result });
    }
  } catch (error) {
    send({
      id,
      kind: "error",
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
