import { OcctKernel } from "occt-wasm";
import occtWasmUrl from "occt-wasm/dist/occt-wasm.wasm?url";
import type { StepImportProgress } from "./cadFileIO";

type WorkerRequest = ArrayBuffer;
type WorkerResponse =
  | { type: "progress"; stage: StepImportProgress }
  | {
      type: "result";
      model: {
        dimensionsMm: [number, number, number];
        positions: Float32Array;
        normals: Float32Array;
        indices: Uint32Array;
      };
    }
  | { type: "error"; message: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
  close(): void;
};

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  void importAndMesh(event.data);
};

async function importAndMesh(buffer: ArrayBuffer) {
  let kernel: OcctKernel | undefined;
  let shape: import("occt-wasm").ShapeHandle | undefined;

  try {
    scope.postMessage({ type: "progress", stage: "starting-kernel" } satisfies WorkerResponse);
    kernel = await OcctKernel.init({ wasm: occtWasmUrl });

    scope.postMessage({ type: "progress", stage: "reading-step" } satisfies WorkerResponse);
    shape = kernel.importStep(buffer);

    // STEP dimensions are usually easier to read than scanning every B-spline
    // extremum before tessellation on a detailed assembly.
    const bounds = kernel.getBoundingBox(shape, { precise: false });
    const dimensionsMm: [number, number, number] = [
      bounds.xmax - bounds.xmin,
      bounds.ymax - bounds.ymin,
      bounds.zmax - bounds.zmin,
    ];

    scope.postMessage({ type: "progress", stage: "building-mesh" } satisfies WorkerResponse);
    // A 0.35 mm chord deviation keeps robot-sized assemblies readable while
    // avoiding the oversized triangle buffers produced by very fine meshing.
    const mesh = kernel.meshShape(shape, { linearDeflection: 0.35, angularDeflection: 0.5 });
    const model = { dimensionsMm, positions: mesh.positions, normals: mesh.normals, indices: mesh.indices };
    const transferables = [model.positions.buffer, model.normals.buffer, model.indices.buffer] as ArrayBuffer[];
    scope.postMessage({ type: "result", model } satisfies WorkerResponse, transferables);
  } catch (error) {
    scope.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "Unknown STEP import error.",
    } satisfies WorkerResponse);
  } finally {
    if (shape && kernel) kernel.release(shape);
    if (kernel) kernel[Symbol.dispose]();
    scope.close();
  }
}
