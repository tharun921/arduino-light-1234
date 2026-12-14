import { OcctKernel } from "occt-wasm";
import occtWasmUrl from "occt-wasm/dist/occt-wasm.wasm?url";

type ExportMesh = {
  positions: Float32Array;
  indices: Uint32Array | null;
  matrix: number[];
  drawStart: number;
  drawCount: number;
};

type ExportRequest = { meshes: ExportMesh[] };
type ExportResponse =
  | { type: "progress"; progress: "kernel" | "converting" }
  | { type: "result"; step: string }
  | { type: "error"; message: string };

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ExportRequest>) => void) | null;
  postMessage(message: ExportResponse): void;
};

function vertexAt(mesh: ExportMesh, sourceIndex: number): [number, number, number] {
  const positionIndex = mesh.indices ? mesh.indices[sourceIndex] : sourceIndex;
  const offset = positionIndex * 3;
  const x = mesh.positions[offset];
  const y = mesh.positions[offset + 1];
  const z = mesh.positions[offset + 2];
  const m = mesh.matrix;
  // Scene units are decimeters; convert world-space positions to millimeters.
  return [
    (m[0] * x + m[4] * y + m[8] * z + m[12]) * 100,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) * 100,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) * 100,
  ];
}

function writeBinaryStl(meshes: ExportMesh[]) {
  const triangleCount = meshes.reduce((total, mesh) => total + Math.floor(mesh.drawCount / 3), 0);
  const output = new ArrayBuffer(84 + triangleCount * 50);
  const view = new DataView(output);
  const label = new TextEncoder().encode("Arduino Light Lab faceted assembly in millimeters");
  new Uint8Array(output, 0, label.length).set(label);
  view.setUint32(80, triangleCount, true);

  let cursor = 84;
  for (const mesh of meshes) {
    const end = mesh.drawStart + mesh.drawCount;
    for (let index = mesh.drawStart; index + 2 < end; index += 3) {
      const a = vertexAt(mesh, index);
      const b = vertexAt(mesh, index + 1);
      const c = vertexAt(mesh, index + 2);
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const normal = [
        ab[1] * ac[2] - ab[2] * ac[1],
        ab[2] * ac[0] - ab[0] * ac[2],
        ab[0] * ac[1] - ab[1] * ac[0],
      ];
      const length = Math.hypot(normal[0], normal[1], normal[2]) || 1;
      for (let axis = 0; axis < 3; axis += 1) view.setFloat32(cursor + axis * 4, normal[axis] / length, true);
      cursor += 12;
      for (const vertex of [a, b, c]) {
        for (const coordinate of vertex) {
          view.setFloat32(cursor, coordinate, true);
          cursor += 4;
        }
      }
      view.setUint16(cursor, 0, true);
      cursor += 2;
    }
  }
  return new Uint8Array(output);
}

workerScope.onmessage = async (event: MessageEvent<ExportRequest>) => {
  let kernel: OcctKernel | undefined;
  let shape: import("occt-wasm").ShapeHandle | undefined;
  try {
    workerScope.postMessage({ type: "progress", progress: "kernel" } satisfies ExportResponse);
    kernel = await OcctKernel.init({ wasm: occtWasmUrl });
    workerScope.postMessage({ type: "progress", progress: "converting" } satisfies ExportResponse);
    const stl = writeBinaryStl(event.data.meshes);
    shape = kernel.importStl(stl);
    const step = kernel.exportStep(shape, { unit: "mm", schema: "AP214" });
    workerScope.postMessage({ type: "result", step } satisfies ExportResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CAD conversion error.";
    workerScope.postMessage({ type: "error", message } satisfies ExportResponse);
  } finally {
    if (shape !== undefined) kernel?.release(shape);
  }
};

export {};
