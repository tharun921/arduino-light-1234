import { OcctKernel } from "occt-wasm";
import occtWasmUrl from "occt-wasm/dist/occt-wasm.wasm?url";
import type { StepImportProgress } from "./cadFileIO";

type WorkerRequest = ArrayBuffer;
type WorkerResponse =
  | { type: "progress"; stage: StepImportProgress }
  | { type: "result"; model: { bytes: ArrayBuffer } }
  | { type: "error"; message: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
  close(): void;
};

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  void importAndExportAssembly(event.data);
};

async function importAndExportAssembly(buffer: ArrayBuffer) {
  let kernel: OcctKernel | undefined;
  let document: import("occt-wasm/dist/xcaf-document.js").XCAFDocument | undefined;

  try {
    scope.postMessage({ type: "progress", stage: "starting-kernel" });
    kernel = await OcctKernel.init({ wasm: occtWasmUrl });

    scope.postMessage({ type: "progress", stage: "reading-step" });
    const stepText = new TextDecoder().decode(buffer);
    document = kernel.importXCAFFromSTEP(stepText);

    scope.postMessage({ type: "progress", stage: "building-mesh" });
    // XCAF keeps the STEP assembly hierarchy, part colors and names. Export
    // that assembly as GLB so Three.js can render its original part materials.
    const glb = document.exportGLTF({
      unit: "mm",
      linearDeflection: 0.35,
      angularDeflection: 0.5,
      nodeNameFormat: "productAndInstance",
      meshNameFormat: "product",
    });
    const bytes = glb.byteOffset === 0 && glb.byteLength === glb.buffer.byteLength
      ? glb.buffer as ArrayBuffer
      : glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer;
    scope.postMessage({ type: "result", model: { bytes } }, [bytes]);
  } catch (error) {
    scope.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "Unknown STEP import error.",
    });
  } finally {
    if (document) document.close();
    if (kernel) kernel[Symbol.dispose]();
    scope.close();
  }
}
