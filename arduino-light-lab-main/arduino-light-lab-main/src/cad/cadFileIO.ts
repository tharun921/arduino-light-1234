import type { Object3D } from "three";
import occtWasmUrl from "occt-wasm/dist/occt-wasm.wasm?url";

export type CadFileFormat = "STEP" | "STL" | "OBJ" | "GLB" | "GLTF";
export type ImportedCadModel = {
  id: string;
  name: string;
  format: CadFileFormat;
  object: Object3D;
  dimensionsMm: [number, number, number];
  transform: { x: number; y: number; z: number; rx: number; ry: number; rz: number; scale: number };
};

export type StepImportProgress = "starting-kernel" | "reading-step" | "building-mesh";

type StepMeshPayload = Pick<import("occt-wasm").Mesh, "positions" | "normals" | "indices"> & {
  dimensionsMm: [number, number, number];
};

function importStepOffMainThread(buffer: ArrayBuffer, onProgress?: (stage: StepImportProgress) => void): Promise<StepMeshPayload> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./stepImportWorker.ts", import.meta.url), { type: "module" });
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      callback();
    };
    worker.onmessage = (event: MessageEvent<{ type: "progress"; stage: StepImportProgress } | { type: "result"; model: StepMeshPayload } | { type: "error"; message: string }>) => {
      if (event.data.type === "progress") onProgress?.(event.data.stage);
      else if (event.data.type === "result") finish(() => resolve(event.data.model));
      else finish(() => reject(new Error(event.data.message)));
    };
    worker.onerror = (event) => {
      finish(() => reject(new Error(event.message || "The CAD worker failed while importing the STEP assembly.")));
    };
    worker.onmessageerror = () => finish(() => reject(new Error("The browser could not transfer the STEP mesh from the CAD worker.")));
    worker.postMessage(buffer, [buffer]);
  });
}

function componentBounds(THREE: typeof import("three"), object: Object3D) {
  object.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(object);
  if (bounds.isEmpty()) throw new Error("The file does not contain visible 3D geometry.");
  const size = bounds.getSize(new THREE.Vector3());
  return [size.x, size.y, size.z] as [number, number, number];
}

function materializeOcctMesh(THREE: typeof import("three"), meshData: Pick<import("occt-wasm").Mesh, "positions" | "normals" | "indices">, modelName: string) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(meshData.positions, 3));
  if (meshData.normals.length === meshData.positions.length) geometry.setAttribute("normal", new THREE.BufferAttribute(meshData.normals, 3));
  if (meshData.indices.length) geometry.setIndex(new THREE.BufferAttribute(meshData.indices, 1));
  if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: "#8e9ca5", metalness: 0.18, roughness: 0.62, side: THREE.DoubleSide }));
  mesh.name = modelName;
  const group = new THREE.Group();
  group.name = modelName;
  group.add(mesh);
  return group;
}

/** Loads a real model file into a Three.js object without converting its source geometry to a placeholder. */
export async function importPhysicalModel(file: File, onStepProgress?: (stage: StepImportProgress) => void): Promise<Omit<ImportedCadModel, "transform">> {
  const THREE = await import("three");
  const extension = file.name.split(".").pop()?.toLowerCase();
  const id = crypto.randomUUID();
  let object: Object3D;
  let format: CadFileFormat;
  let dimensionsMm: [number, number, number];

  if (extension === "step" || extension === "stp") {
    const result = await importStepOffMainThread(await file.arrayBuffer(), onStepProgress);
    dimensionsMm = result.dimensionsMm;
    object = materializeOcctMesh(THREE, result, file.name);
    // OCCT STEP coordinates are millimeters; the existing workbench is in decimeters.
    object.scale.setScalar(0.01);
    format = "STEP";
  } else if (extension === "stl") {
    const { STLLoader } = await import("three/examples/jsm/loaders/STLLoader.js");
    const geometry = new STLLoader().parse(await file.arrayBuffer());
    geometry.computeVertexNormals();
    dimensionsMm = componentBounds(THREE, new THREE.Mesh(geometry));
    object = new THREE.Group();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: "#aebbc1", metalness: 0.16, roughness: 0.58, side: THREE.DoubleSide }));
    mesh.name = file.name;
    object.add(mesh);
    object.scale.setScalar(0.01);
    format = "STL";
  } else if (extension === "obj") {
    const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
    object = new OBJLoader().parse(await file.text());
    dimensionsMm = componentBounds(THREE, object);
    object.scale.setScalar(0.01);
    format = "OBJ";
  } else if (extension === "glb" || extension === "gltf") {
    const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
    const buffer = await file.arrayBuffer();
    const gltf = await new Promise<import("three/examples/jsm/loaders/GLTFLoader.js").GLTF>((resolve, reject) => {
      new GLTFLoader().parse(buffer, "", resolve, reject);
    });
    object = gltf.scene;
    // glTF uses meters; convert to the workbench's 10 cm per world unit.
    dimensionsMm = componentBounds(THREE, object).map((value) => value * 1000) as [number, number, number];
    object.scale.multiplyScalar(10);
    format = extension.toUpperCase() as "GLB" | "GLTF";
  } else {
    throw new Error("Supported formats: STEP, STP, STL, OBJ, GLB and GLTF.");
  }

  object.name = file.name;
  object.traverse((child) => {
    const mesh = child as import("three").Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
  return { id, name: file.name, format, object, dimensionsMm };
}

export type StepExportProgress = "collecting" | "kernel" | "converting";

type ExportMesh = {
  positions: Float32Array;
  indices: Uint32Array | null;
  matrix: number[];
  drawStart: number;
  drawCount: number;
};

/** Exports visible mesh geometry through OCCT as a faceted B-Rep STEP AP214 file. */
export async function exportObjectAsStep(source: Object3D, onProgress?: (progress: StepExportProgress) => void) {
  const meshes: ExportMesh[] = [];
  const transferable: ArrayBuffer[] = [];
  onProgress?.("collecting");
  source.updateMatrixWorld(true);
  source.traverse((child) => {
    const mesh = child as import("three").Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const position = mesh.geometry.getAttribute("position");
    if (!position || position.count < 3) return;

    const positions = new Float32Array(position.count * 3);
    for (let vertex = 0; vertex < position.count; vertex += 1) {
      const offset = vertex * 3;
      positions[offset] = position.getX(vertex);
      positions[offset + 1] = position.getY(vertex);
      positions[offset + 2] = position.getZ(vertex);
    }
    const index = mesh.geometry.getIndex();
    const indices = index ? Uint32Array.from({ length: index.count }, (_, i) => index.getX(i)) : null;
    const sourceCount = indices?.length ?? position.count;
    const drawStart = Math.max(0, Math.floor(mesh.geometry.drawRange.start));
    const requestedCount = Number.isFinite(mesh.geometry.drawRange.count) ? mesh.geometry.drawRange.count : sourceCount;
    const drawCount = Math.max(0, Math.min(sourceCount - drawStart, Math.floor(requestedCount / 3) * 3));
    if (drawCount < 3) return;

    meshes.push({
      positions,
      indices,
      matrix: Array.from(mesh.matrixWorld.elements),
      drawStart,
      drawCount,
    });
    transferable.push(positions.buffer as ArrayBuffer);
    if (indices) transferable.push(indices.buffer as ArrayBuffer);
  });
  if (!meshes.length) throw new Error("This assembly has no triangle geometry to export.");

  const worker = new Worker(new URL("./stepExportWorker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<string>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<{ type: "progress"; progress: StepExportProgress } | { type: "result"; step: string } | { type: "error"; message: string }>) => {
        const message = event.data;
        if (message.type === "progress") onProgress?.(message.progress);
        else if (message.type === "result") resolve(message.step);
        else reject(new Error(message.message));
      };
      worker.onerror = (event) => reject(new Error(event.message || "The CAD worker failed during STEP export."));
      worker.postMessage({ meshes }, transferable);
    });
  } finally {
    worker.terminate();
  }
}
