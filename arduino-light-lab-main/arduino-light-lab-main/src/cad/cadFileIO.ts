import type { Object3D } from "three";
import occtWasmUrl from "occt-wasm/dist/occt-wasm.wasm?url";

export type CadFileFormat = "STEP" | "STL" | "OBJ" | "GLB" | "GLTF";
export type ImportedCadModel = {
  id: string;
  name: string;
  format: CadFileFormat;
  object: Object3D;
  dimensionsMm: [number, number, number];
  /** Original CAD source, retained for exact round-tripping to desktop CAD. */
  sourceFile?: File;
  transform: { x: number; y: number; z: number; rx: number; ry: number; rz: number; scale: number };
};

export type StepImportProgress = "starting-kernel" | "reading-step" | "building-mesh";

type StepGlbPayload = { bytes: ArrayBuffer };

function importStepOffMainThread(buffer: ArrayBuffer, onProgress?: (stage: StepImportProgress) => void): Promise<StepGlbPayload> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./stepImportWorker.ts", import.meta.url), { type: "module" });
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      callback();
    };
    worker.onmessage = (event: MessageEvent<{ type: "progress"; stage: StepImportProgress } | { type: "result"; model: StepGlbPayload } | { type: "error"; message: string }>) => {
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

async function mergeColoredAssemblyMeshes(THREE: typeof import("three"), source: Object3D, modelName: string) {
  const { mergeGeometries } = await import("three/examples/jsm/utils/BufferGeometryUtils.js");
  source.updateMatrixWorld(true);
  const mergedRoot = new THREE.Group();
  mergedRoot.name = modelName;
  const buckets = new Map<string, { material: import("three").Material; geometries: import("three").BufferGeometry[] }>();
  const multiMaterialMeshes: import("three").Mesh[] = [];

  source.traverse((child) => {
    const mesh = child as import("three").Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (materials.length !== 1) {
      multiMaterialMeshes.push(new THREE.Mesh(geometry, mesh.material));
      return;
    }
    geometry.clearGroups();
    const attributes = Object.entries(geometry.attributes)
      .map(([name, attribute]) => `${name}:${attribute.itemSize}:${attribute.normalized}`)
      .sort()
      .join(",");
    const key = `${materials[0].uuid}|${attributes}|${Boolean(geometry.index)}`;
    const bucket = buckets.get(key) ?? { material: materials[0], geometries: [] };
    bucket.geometries.push(geometry);
    buckets.set(key, bucket);
  });

  for (const bucket of buckets.values()) {
    const geometry = bucket.geometries.length === 1
      ? bucket.geometries[0]
      : mergeGeometries(bucket.geometries, false);
    if (!geometry) {
      bucket.geometries.forEach((partGeometry) => {
        const mesh = new THREE.Mesh(partGeometry, bucket.material);
        mesh.name = bucket.material.name || "Colored assembly part";
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mergedRoot.add(mesh);
      });
      continue;
    }
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, bucket.material);
    mesh.name = bucket.material.name || "Colored assembly part";
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mergedRoot.add(mesh);
  }
  multiMaterialMeshes.forEach((mesh) => mergedRoot.add(mesh));
  source.traverse((child) => {
    const mesh = child as import("three").Mesh;
    if (mesh.isMesh) mesh.geometry.dispose();
  });
  return mergedRoot;
}

function centerAssemblyOnGround(THREE: typeof import("three"), object: Object3D) {
  object.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(object);
  if (bounds.isEmpty()) throw new Error("The STEP assembly did not produce visible geometry.");
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  // CAD files often use an assembly origin far from the model and may leave
  // its lowest parts below the workbench floor. Normalize placement around the
  // assembly center and put its lowest point just above the bench.
  object.position.x -= center.x;
  object.position.y -= bounds.min.y - 0.02;
  object.position.z -= center.z;
  object.updateMatrixWorld(true);
  return [size.x * 100, size.y * 100, size.z * 100] as [number, number, number];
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
    const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
    const gltf = await new Promise<import("three/examples/jsm/loaders/GLTFLoader.js").GLTF>((resolve, reject) => {
      new GLTFLoader().parse(result.bytes, "", resolve, reject);
    });
    object = await mergeColoredAssemblyMeshes(THREE, gltf.scene, file.name);
    // The XCAF exporter is explicitly asked for millimeters. Three.js keeps
    // those numeric coordinates, while this workbench uses 100 mm per unit.
    // Convert mm to workbench units instead of treating them as glTF meters.
    object.scale.setScalar(0.01);
    dimensionsMm = centerAssemblyOnGround(THREE, object);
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
