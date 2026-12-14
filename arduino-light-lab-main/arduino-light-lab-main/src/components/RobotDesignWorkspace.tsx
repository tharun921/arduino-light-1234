import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import {
  ArrowLeft, Bot, Cable, ChevronDown, CircuitBoard, Code2, Cpu,
  Dog, Gauge, Grid2X2, Hand, Layers3, Lightbulb, Move3D, Pause,
  Download, Play, Plus, Rotate3D, Save, Search, Settings2, Sparkles, Trash2, Upload, Wrench,
  ZoomIn, ZoomOut, LocateFixed,
} from "lucide-react";
import { toast } from "sonner";
import { COMPONENT_DATA, getComponentIcon } from "@/config/componentsData";
import type { ComponentConfig } from "@/types/components";
import { calculateLegPose, createPca9685GaitHeader, DEFAULT_DOG_GAIT, DOG_LINK_LENGTH_CM, DOG_SERVO_CHANNELS, legPhaseOffset } from "@/simulation/QuadrupedGait";
import type { DogGaitSettings } from "@/simulation/QuadrupedGait";
import { exportObjectAsStep, importPhysicalModel } from "@/cad/cadFileIO";
import type { ImportedCadModel } from "@/cad/cadFileIO";
import { EXTRA_PHYSICAL_PARTS, getPhysicalPartSpec } from "@/config/physicalParts";
import type { PhysicalPartSpec } from "@/config/physicalParts";
import { createPhysicalPartModel } from "@/components/PhysicalPartModel";

type RobotModel = "Robot dog" | "2-wheel car" | "4-wheel rover" | "Mars rover" | "Robot arm" | "Humanoid robot";
type WorkspaceTab = "Design" | "Electronics" | "Simulate" | "Code";
type ElectronicsPane = "Parts" | "Wiring";
type PreviewPart = { id: string; instanceId?: string; name: string; imagePath?: string; category: string; description: string; physicalSpec: PhysicalPartSpec; transform?: ImportedTransform };
type ProjectDraft = { name: string; model: RobotModel; parts: string[]; partTransforms?: Record<string, ImportedTransform>; gait?: DogGaitSettings };
type MotionTarget = { object: import("three").Object3D; phase: number; amount: number };
type DogJointSet = {
  name: string;
  abduction: import("three").Group;
  hip: import("three").Group;
  knee: import("three").Group;
  isFront: boolean;
  isRight: boolean;
};
type ServoReadings = { leg: string; abduction: number; hip: number; knee: number }[];
type ImportedTransform = ImportedCadModel["transform"];

function defaultPartTransform(index: number): ImportedTransform {
  return { x: 1.5 + (index % 2) * 0.35, y: 0, z: -0.5 - Math.floor(index / 2) * 0.55, rx: 0, ry: 0, rz: 0, scale: 1 };
}

const STORAGE_KEY = "arduino-light-lab-3d-project";
const MODEL_CHOICES: { name: RobotModel; detail: string; icon: typeof Dog; tint: string }[] = [
  { name: "Robot dog", detail: "Quadruped · 12 servo joints", icon: Dog, tint: "from-cyan-100 to-teal-50" },
  { name: "2-wheel car", detail: "Differential drive · caster", icon: Bot, tint: "from-sky-100 to-blue-50" },
  { name: "4-wheel rover", detail: "Mobile base · sensor mast", icon: Bot, tint: "from-amber-100 to-orange-50" },
  { name: "Mars rover", detail: "6-wheel rocker · instrument mast", icon: Move3D, tint: "from-orange-100 to-rose-50" },
  { name: "Robot arm", detail: "3-axis arm · gripper ready", icon: Wrench, tint: "from-violet-100 to-indigo-50" },
  { name: "Humanoid robot", detail: "Two legs · articulated arms", icon: Bot, tint: "from-fuchsia-100 to-violet-50" },
];
function readDraft(): ProjectDraft {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const draft = JSON.parse(saved) as Partial<ProjectDraft>;
      const models: RobotModel[] = MODEL_CHOICES.map((choice) => choice.name);
      if (models.includes(draft.model as RobotModel)) {
        return { name: draft.name || "Robot playground", model: draft.model as RobotModel, parts: Array.isArray(draft.parts) ? draft.parts : [], partTransforms: draft.partTransforms && typeof draft.partTransforms === "object" ? draft.partTransforms : {}, gait: readGaitSettings(draft.gait) };
      }
    }
  } catch { /* Keep the starter design if the saved draft is unreadable. */ }
  return { name: "Robot playground", model: "Robot dog", parts: [] };
}

function readGaitSettings(value: unknown): DogGaitSettings {
  const candidate = value && typeof value === "object" ? value as Partial<DogGaitSettings> : {};
  const bounded = (value: number | undefined, fallback: number, min: number, max: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
  const servoMinDeg = bounded(candidate.servoMinDeg, DEFAULT_DOG_GAIT.servoMinDeg, 0, 179);
  const servoMaxDeg = Math.max(servoMinDeg + 1, bounded(candidate.servoMaxDeg, DEFAULT_DOG_GAIT.servoMaxDeg, 1, 180));
  return {
    pattern: candidate.pattern === "Walk" ? "Walk" : "Trot",
    frequencyHz: bounded(candidate.frequencyHz, DEFAULT_DOG_GAIT.frequencyHz, 0.2, 2.5),
    strideCm: bounded(candidate.strideCm, DEFAULT_DOG_GAIT.strideCm, 0.5, 8),
    liftCm: bounded(candidate.liftCm, DEFAULT_DOG_GAIT.liftCm, 0.25, 4),
    servoCenterDeg: bounded(candidate.servoCenterDeg, DEFAULT_DOG_GAIT.servoCenterDeg, 0, 180),
    servoMinDeg,
    servoMaxDeg: Math.min(180, servoMaxDeg),
  };
}

function getDogServoReadings(settings: DogGaitSettings, seconds: number): ServoReadings {
  return DOG_SERVO_CHANNELS.map(({ leg }) => {
    const isFront = leg.startsWith("Front");
    const isRight = leg.endsWith("right");
    const pose = calculateLegPose(settings, seconds, legPhaseOffset(settings.pattern, isFront, isRight));
    return { leg, abduction: pose.abductionDeg, hip: pose.hipDeg, knee: pose.kneeDeg };
  });
}

function downloadTextFile(filename: string, content: string, contentType: string) {
  const url = URL.createObjectURL(new Blob([content], { type: contentType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function downloadSourceFile(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function modelObjectName(model: RobotModel) {
  if (model === "Robot dog") return "Robot dog chassis";
  if (model === "2-wheel car") return "Two-wheel differential drive robot";
  if (model === "4-wheel rover") return "4-wheel rover chassis";
  if (model === "Mars rover") return "Mars exploration rover";
  if (model === "Humanoid robot") return "Humanoid robot";
  return "3-axis robot arm";
}

function addBox(THREE: typeof import("three"), parent: import("three").Object3D, name: string, size: [number, number, number], position: [number, number, number], color: string) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(...size),
    new THREE.MeshStandardMaterial({ color, roughness: 0.43, metalness: 0.2 }),
  );
  mesh.name = name;
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addCylinder(THREE: typeof import("three"), parent: import("three").Object3D, name: string, radius: number, height: number, position: [number, number, number], color: string, radialSegments = 18) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.88, radius, height, radialSegments),
    new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.42 }),
  );
  mesh.name = name;
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addRod(THREE: typeof import("three"), parent: import("three").Object3D, name: string, start: [number, number, number], end: [number, number, number], radius: number, color: string) {
  const a = new THREE.Vector3(...start);
  const b = new THREE.Vector3(...end);
  const direction = new THREE.Vector3().subVectors(b, a);
  const rod = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.78, radius, direction.length(), 14),
    new THREE.MeshStandardMaterial({ color, roughness: 0.34, metalness: 0.58 }),
  );
  rod.name = name;
  rod.position.copy(a).add(b).multiplyScalar(0.5);
  rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  rod.castShadow = true;
  parent.add(rod);
  return rod;
}

function addWire(THREE: typeof import("three"), parent: import("three").Object3D, points: [number, number, number][], color: number) {
  const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
  const wire = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 28, 0.018, 7, false),
    new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.04 }),
  );
  wire.name = "Wiring detail";
  parent.add(wire);
  return wire;
}

function makeRobotDog(THREE: typeof import("three"), root: import("three").Group, motion: MotionTarget[], dogJoints: DogJointSet[]) {
  const frame = new THREE.Group();
  frame.name = "Robot dog chassis";
  root.add(frame);
  const spec = (id: string) => getPhysicalPartSpec({ id, name: id, category: "modules", description: id })!;
  const placeModule = (id: string, name: string, position: [number, number, number], rotation?: [number, number, number]) => {
    const model = createPhysicalPartModel(THREE, spec(id));
    model.name = name;
    model.position.set(...position);
    if (rotation) model.rotation.set(...rotation);
    frame.add(model);
    return model;
  };
  const aluminum = new THREE.MeshStandardMaterial({ color: "#aab5b9", metalness: 0.78, roughness: 0.31 });
  const darkAluminum = new THREE.MeshStandardMaterial({ color: "#48565b", metalness: 0.7, roughness: 0.36 });
  const nylon = new THREE.MeshStandardMaterial({ color: "#252d32", roughness: 0.58 });
  const addFastener = (name: string, x: number, y: number, z: number) => {
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.018, 12), aluminum);
    bolt.name = name;
    bolt.position.set(x, y, z);
    bolt.castShadow = true;
    frame.add(bolt);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.002, 0.003), darkAluminum);
    slot.name = `${name} drive slot`;
    slot.position.set(x, y + 0.01, z);
    frame.add(slot);
  };
  const addRail = (name: string, size: [number, number, number], position: [number, number, number]) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(...size), aluminum);
    rail.name = name;
    rail.position.set(...position);
    rail.castShadow = true;
    rail.receiveShadow = true;
    frame.add(rail);
    return rail;
  };

  // A compact plate-and-standoff chassis: the electronics are exposed for assembly and service.
  addBox(THREE, frame, "6061 aluminium lower chassis plate", [1.98, 0.075, 1.08], [0, 1.46, 0], "#738188");
  addBox(THREE, frame, "6061 aluminium electronics deck", [1.88, 0.045, 0.96], [-0.02, 1.72, 0], "#c0c8c9");
  for (const x of [-0.82, 0.78]) for (const z of [-0.39, 0.39]) {
    addCylinder(THREE, frame, "M3 aluminium electronics standoff", 0.026, 0.20, [x, 1.60, z], "#95a1a4", 12);
    addFastener("M3 deck screw", x, 1.756, z);
    const spacer = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.035, 16), nylon);
    spacer.name = "Nylon PCB spacer";
    spacer.position.set(x, 1.77, z);
    frame.add(spacer);
  }
  // Board outlines and mounting holes follow the reference dimensions in the parts library.
  placeModule("esp32-devkit-v1", "ESP32 DevKit V1 · control board", [-0.58, 1.80, 0.01]);
  placeModule("pca9685-16ch", "PCA9685 16-channel servo controller", [0.43, 1.80, 0]);
  placeModule("battery-pack-2s", "2S protected battery pack", [0.10, 1.96, -0.32], [0, 0, Math.PI / 2]);
  placeModule("converter-lm2596", "LM2596 servo-rail regulator reference · verify current rating", [-0.15, 1.80, 0.34]);
  placeModule("converter-mp1584", "MP1584 controller-rail regulator reference", [0.68, 1.80, 0.32]);
  placeModule("fuse-holder-inline", "Inline blade fuse holder", [0.78, 1.80, 0.05]);
  placeModule("rocker-switch", "Main battery switch", [0.74, 1.80, -0.27]);
  const mountBoard = (centerX: number, centerZ: number, holeX: number, holeZ: number) => {
    for (const hx of [-holeX, holeX]) for (const hz of [-holeZ, holeZ]) {
      const x = centerX + hx, z = centerZ + hz;
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.052, 12), new THREE.MeshStandardMaterial({ color: "#424d51", metalness: 0.64, roughness: 0.34 }));
      stand.name = "M2.5 board mounting standoff";
      stand.position.set(x, 1.773, z);
      frame.add(stand);
      addFastener("M2.5 board mounting screw", x, 1.818, z);
    }
  };
  mountBoard(-0.58, 0.01, 0.112, 0.24);
  mountBoard(0.43, 0, 0.095, 0.28);
  // Two reusable straps retain the pack without covering its leads or cell pouch.
  for (const x of [-0.12, 0.28]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.018, 0.24), new THREE.MeshStandardMaterial({ color: "#222b30", roughness: 0.9 }));
    strap.name = "Battery hook-and-loop retention strap";
    strap.position.set(x, 1.94, -0.32);
    frame.add(strap);
  }
  addBox(THREE, frame, "Perforated electronics guard rail left", [0.04, 0.11, 0.82], [-0.93, 1.83, 0], "#637279");
  addBox(THREE, frame, "Perforated electronics guard rail right", [0.04, 0.11, 0.82], [0.91, 1.83, 0], "#637279");
  for (const x of [-0.92, 0.90]) for (let i = 0; i < 6; i++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.018, 0.045), darkAluminum);
    slot.name = "Chassis rail lightening slot";
    slot.position.set(x, 1.84, -0.27 + i * 0.108);
    frame.add(slot);
  }
  // Low front sensor bracket with actual round transducer cans instead of decorative eyes.
  const sensorBracket = addBox(THREE, frame, "Front sensor aluminium mounting bracket", [0.045, 0.25, 0.48], [0.94, 1.62, 0], "#879499");
  sensorBracket.rotation.z = -0.13;
  for (const z of [-0.13, 0.13]) {
    const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 24), new THREE.MeshStandardMaterial({ color: "#bdc7c9", metalness: 0.76, roughness: 0.23 }));
    eye.name = "Ultrasonic transducer, metal can";
    eye.rotation.z = Math.PI / 2;
    eye.position.set(0.986, 1.66, z);
    frame.add(eye);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.056, 24), new THREE.MeshStandardMaterial({ color: "#dce5e5", metalness: 0.36, roughness: 0.2 }));
    face.name = "Ultrasonic transducer ceramic face";
    face.rotation.y = Math.PI / 2;
    face.position.set(1.006, 1.66, z);
    frame.add(face);
  }

  // Each animated joint is a mounted micro servo, horn, bracket, linkage and rubber foot.
  const servoSpec = spec("servo-mg90s");
  let legIndex = 0;
  for (const x of [-0.68, 0.68]) for (const z of [-0.43, 0.43]) {
    const leg = new THREE.Group();
    const isFront = x > 0;
    const isRight = z > 0;
    const legName = `${isFront ? "Front" : "Rear"} ${isRight ? "right" : "left"}`;
    leg.name = `${legName} 3-axis leg assembly`;
    const upperLength = DOG_LINK_LENGTH_CM.upper / 10;
    const lowerLength = DOG_LINK_LENGTH_CM.lower / 10;
    leg.position.set(x, 1.30, z);
    frame.add(leg);

    const coxaBracket = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.13), aluminum);
    coxaBracket.name = `${legName} shoulder servo angle bracket`;
    coxaBracket.position.set(0, -0.02, 0);
    leg.add(coxaBracket);
    const abductionServo = createPhysicalPartModel(THREE, servoSpec);
    abductionServo.name = `${legName} abduction MG90S servo`;
    abductionServo.rotation.z = Math.PI / 2;
    abductionServo.position.set(0, -0.10, 0);
    leg.add(abductionServo);
    for (const side of [-1, 1]) addRod(THREE, leg, `${legName} shoulder M2.5 mounting screw`, [0, -0.09, side * 0.075], [0, -0.13, side * 0.075], 0.009, "#c2c9c8");

    const hip = new THREE.Group();
    hip.name = `${legName} hip pitch joint`;
    hip.position.set(0, -0.16, 0);
    leg.add(hip);
    const hipServo = createPhysicalPartModel(THREE, servoSpec);
    hipServo.name = `${legName} hip MG90S servo`;
    hipServo.rotation.x = Math.PI / 2;
    hipServo.position.set(0, 0.045, z > 0 ? -0.055 : 0.055);
    leg.add(hipServo);
    const hipSidePlate = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.045, 0.16), aluminum);
    hipSidePlate.name = `${legName} hip clevis mounting plate`;
    hipSidePlate.position.set(0, -0.16, 0);
    leg.add(hipSidePlate);
    const sideOffset = z > 0 ? 0.075 : -0.075;
    addRod(THREE, hip, `${legName} upper 6061 link outer rail`, [0, -0.08, sideOffset], [0, -upperLength, sideOffset], 0.026, "#aeb9bc");
    addRod(THREE, hip, `${legName} upper 6061 link inner rail`, [0, -0.08, -sideOffset], [0, -upperLength, -sideOffset], 0.026, "#89979c");
    addRod(THREE, hip, `${legName} upper link pivot crossbar`, [0, -0.14, -sideOffset], [0, -0.14, sideOffset], 0.013, "#c1c9ca");

    const knee = new THREE.Group();
    knee.name = `${legName} knee pitch joint`;
    knee.position.set(0, -upperLength, 0);
    hip.add(knee);
    const kneeServo = createPhysicalPartModel(THREE, servoSpec);
    kneeServo.name = `${legName} knee MG90S servo`;
    kneeServo.rotation.x = Math.PI / 2;
    kneeServo.position.set(0, 0.035, z > 0 ? -0.052 : 0.052);
    hip.add(kneeServo);
    const kneeBracket = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.13), aluminum);
    kneeBracket.name = `${legName} knee servo clevis`;
    kneeBracket.position.set(0, 0, 0);
    knee.add(kneeBracket);
    addRod(THREE, knee, `${legName} lower 6061 link outer rail`, [0, -0.07, sideOffset], [0, -lowerLength, sideOffset], 0.023, "#869398");
    addRod(THREE, knee, `${legName} lower 6061 link inner rail`, [0, -0.07, -sideOffset], [0, -lowerLength, -sideOffset], 0.023, "#b1bbbd");
    addRod(THREE, knee, `${legName} knee pivot crossbar`, [0, -0.09, -sideOffset], [0, -0.09, sideOffset], 0.012, "#c1c9ca");
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.045, 24), new THREE.MeshStandardMaterial({ color: "#252c30", roughness: 0.82 }));
    foot.name = `${legName} rubber sole foot pad`;
    foot.position.set(0, -lowerLength - 0.022, 0);
    knee.add(foot);
    dogJoints.push({ name: legName, abduction: leg, hip, knee, isFront, isRight });

    // Three-wire harness from the joint stack to the servo controller board.
    const harnessColor = [0xe2ad3c, 0xe2463d, 0x202b31];
    for (let conductor = 0; conductor < 3; conductor++) {
      const side = (conductor - 1) * 0.018;
      addWire(THREE, frame, [
        [0.43, 1.88, z > 0 ? 0.26 : -0.26],
        [0.20, 1.87, z * 0.55 + side],
        [x * 0.66, 1.63, z + side],
        [x, 1.37, z + side],
      ], harnessColor[conductor]);
    }
    legIndex++;
  }
  // Protected power loom; red/black lead pairs visibly run from the battery to the controller deck.
  addWire(THREE, frame, [[-0.16, 1.90, -0.28], [0.02, 1.92, -0.18], [0.25, 1.91, -0.08], [0.42, 1.89, -0.03]], 0xd64238);
  addWire(THREE, frame, [[-0.17, 1.88, -0.29], [0.00, 1.90, -0.19], [0.24, 1.89, -0.09], [0.41, 1.87, -0.04]], 0x222d33);
  void motion;
  void legIndex;
}

function makeRover(THREE: typeof import("three"), root: import("three").Group, motion: MotionTarget[]) {
  const chassis = new THREE.Group();
  chassis.name = "4-wheel rover chassis";
  root.add(chassis);
  addBox(THREE, chassis, "Rover aluminium deck", [2.35, 0.24, 1.65], [0, 0.77, 0], "#d98440");
  addBox(THREE, chassis, "Rover top plate", [2.04, 0.16, 1.35], [0, 0.96, 0], "#253b49");
  addBox(THREE, chassis, "Controller board", [0.85, 0.09, 0.58], [-0.08, 1.1, 0], "#187557");
  addBox(THREE, chassis, "Battery enclosure", [0.54, 0.22, 0.6], [-0.67, 1.15, 0], "#e6e2d3");
  addCylinder(THREE, chassis, "Sensor mast", 0.055, 0.76, [0.78, 1.38, 0], "#899da7", 14);
  addBox(THREE, chassis, "Range sensor", [0.48, 0.25, 0.3], [0.78, 1.78, 0], "#0f9ba8");
  const wheels: import("three").Group[] = [];
  for (const x of [-0.78, 0.78]) for (const z of [-0.91, 0.91]) {
    const wheel = new THREE.Group();
    wheel.name = "Driven rubber wheel";
    wheel.position.set(x, 0.48, z);
    chassis.add(wheel);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.2, 28), new THREE.MeshStandardMaterial({ color: "#26323a", roughness: 0.7 }));
    tire.rotation.x = Math.PI / 2;
    tire.name = "Rubber wheel";
    tire.castShadow = true;
    wheel.add(tire);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.22, 20), new THREE.MeshStandardMaterial({ color: "#20a6a9", metalness: 0.55, roughness: 0.3 }));
    hub.rotation.x = Math.PI / 2;
    hub.name = "Wheel hub";
    wheel.add(hub);
    wheels.push(wheel);
  }
  wheels.forEach((wheel, index) => motion.push({ object: wheel, phase: index % 2 ? Math.PI : 0, amount: 0.22 }));
}

function makeTwoWheelCar(THREE: typeof import("three"), root: import("three").Group, motion: MotionTarget[]) {
  const chassis = new THREE.Group();
  chassis.name = "Two-wheel differential drive robot";
  root.add(chassis);
  addBox(THREE, chassis, "Robot car acrylic deck", [2.05, 0.15, 1.23], [0, 0.65, 0], "#e9edf0");
  addBox(THREE, chassis, "Blue chassis plate", [1.75, 0.11, 1.02], [0, 0.78, 0], "#168bb0");
  addBox(THREE, chassis, "Microcontroller board", [0.84, 0.09, 0.56], [0, 0.9, 0], "#166844");
  addBox(THREE, chassis, "AA battery pack", [0.9, 0.22, 0.42], [-0.38, 1.03, 0], "#334653");
  addBox(THREE, chassis, "Ultrasonic sensor bracket", [0.4, 0.08, 0.45], [0.86, 0.8, 0], "#d9dfe1");
  addBox(THREE, chassis, "Ultrasonic module", [0.46, 0.24, 0.3], [0.94, 0.96, 0], "#167bb7");
  for (const z of [-0.09, 0.09]) {
    const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.07, 20), new THREE.MeshStandardMaterial({ color: "#c9d7dc", metalness: 0.72, roughness: 0.2 }));
    eye.name = "Ultrasonic transducer";
    eye.rotation.z = Math.PI / 2;
    eye.position.set(1.18, 0.97, z);
    chassis.add(eye);
  }
  for (const z of [-0.73, 0.73]) {
    const motor = addBox(THREE, chassis, "Yellow geared DC motor", [0.49, 0.34, 0.37], [-0.26, 0.48, z], "#e8b93f");
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.43, 0.19, 28), new THREE.MeshStandardMaterial({ color: "#27333a", roughness: 0.75 }));
    tire.rotation.x = Math.PI / 2;
    tire.name = "65 mm robot wheel";
    tire.position.set(-0.26, 0.44, z + (z > 0 ? 0.15 : -0.15));
    tire.castShadow = true;
    chassis.add(tire);
    motion.push({ object: tire, phase: z > 0 ? Math.PI : 0, amount: 0.75 });
    void motor;
  }
  const caster = new THREE.Mesh(new THREE.SphereGeometry(0.19, 20, 14), new THREE.MeshStandardMaterial({ color: "#687a84", metalness: 0.42, roughness: 0.34 }));
  caster.name = "Ball caster";
  caster.position.set(-0.84, 0.28, 0);
  caster.castShadow = true;
  chassis.add(caster);
}

function makeMarsRover(THREE: typeof import("three"), root: import("three").Group, motion: MotionTarget[]) {
  const chassis = new THREE.Group();
  chassis.name = "Mars exploration rover";
  root.add(chassis);
  addBox(THREE, chassis, "Rover aluminium frame", [2.6, 0.2, 1.52], [0, 0.98, 0], "#bd633a");
  addBox(THREE, chassis, "Instrument deck", [2.22, 0.36, 1.28], [0, 1.28, 0], "#d7d8d0");
  addBox(THREE, chassis, "Onboard computer", [0.76, 0.12, 0.6], [-0.22, 1.53, 0], "#276c57");
  addBox(THREE, chassis, "Battery module", [0.6, 0.27, 0.62], [-0.84, 1.51, 0], "#384550");
  addBox(THREE, chassis, "Instrument camera", [0.4, 0.3, 0.38], [0.8, 1.59, 0], "#283d4b");
  const mast = new THREE.Group();
  mast.name = "Pan-tilt camera mast";
  mast.position.set(0.8, 1.76, 0);
  chassis.add(mast);
  addCylinder(THREE, mast, "Camera mast", 0.06, 0.9, [0, 0.45, 0], "#9aaab0", 14);
  addBox(THREE, mast, "Stereo camera housing", [0.48, 0.29, 0.35], [0, 0.91, 0], "#314b58");
  for (const z of [-0.12, 0.12]) {
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.045, 20), new THREE.MeshStandardMaterial({ color: "#46b4bf", metalness: 0.55, roughness: 0.2 }));
    lens.name = "Stereo camera lens";
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0.22, 0.92, z);
    mast.add(lens);
  }
  for (const side of [-1, 1]) {
    const rocker = new THREE.Group();
    rocker.name = side > 0 ? "Right rocker bogie" : "Left rocker bogie";
    rocker.position.set(0, 0.7, side * 0.84);
    chassis.add(rocker);
    addRod(THREE, rocker, "Rocker arm", [-0.93, 0.1, 0], [0.93, 0.1, 0], 0.09, "#b6c0c2");
    for (const x of [-0.99, 0, 0.99]) {
      const wheel = new THREE.Group();
      wheel.name = "Six-wheel rocker rover tire";
      wheel.position.set(x, -0.16, side * 0.16);
      rocker.add(wheel);
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.22, 28), new THREE.MeshStandardMaterial({ color: "#34434b", roughness: 0.72 }));
      tire.rotation.x = Math.PI / 2;
      tire.castShadow = true;
      tire.name = "Rover wheel";
      wheel.add(tire);
      const axleCap = addCylinder(THREE, wheel, "Wheel axle cap", 0.14, 0.25, [0, 0, 0], "#d58850", 18);
      axleCap.rotation.x = Math.PI / 2;
      motion.push({ object: wheel, phase: (x + side) * Math.PI / 2, amount: 0.2 });
    }
  }
  motion.push({ object: mast, phase: 0, amount: 0.08 });
}

function makeHumanoid(THREE: typeof import("three"), root: import("three").Group, motion: MotionTarget[]) {
  const body = new THREE.Group();
  body.name = "Humanoid robot";
  root.add(body);
  addCylinder(THREE, body, "Round waist joint", 0.34, 0.28, [0, 1.76, 0], "#ed9250");
  addBox(THREE, body, "Torso electronics enclosure", [0.9, 1.02, 0.54], [0, 2.32, 0], "#e5ecee");
  addBox(THREE, body, "Chest panel", [0.62, 0.44, 0.08], [0, 2.42, 0.31], "#14717d");
  addBox(THREE, body, "Display face", [0.62, 0.56, 0.44], [0, 3.25, 0], "#273c49");
  addBox(THREE, body, "Face display", [0.48, 0.35, 0.035], [0, 3.27, 0.23], "#46c8c1");
  for (const x of [-0.13, 0.13]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), new THREE.MeshBasicMaterial({ color: "#e3fff8" }));
    eye.name = "LED eyes";
    eye.position.set(x, 3.3, 0.26);
    body.add(eye);
  }
  for (const x of [-0.62, 0.62]) {
    const arm = new THREE.Group();
    arm.name = x < 0 ? "Left articulated arm" : "Right articulated arm";
    arm.position.set(x, 2.7, 0);
    body.add(arm);
    addCylinder(THREE, arm, "Shoulder servo", 0.2, 0.27, [0, 0, 0], "#ef9250");
    addRod(THREE, arm, "Upper arm link", [0, -0.12, 0], [x < 0 ? -0.14 : 0.14, -0.7, 0], 0.12, "#8ca4ac");
    const elbow = new THREE.Group();
    elbow.position.set(x < 0 ? -0.14 : 0.14, -0.7, 0);
    arm.add(elbow);
    addCylinder(THREE, elbow, "Elbow servo", 0.13, 0.24, [0, 0, 0], "#19a3a7");
    addRod(THREE, elbow, "Forearm link", [0, -0.1, 0], [x < 0 ? -0.1 : 0.1, -0.57, 0], 0.09, "#c7d2d4");
    addBox(THREE, elbow, "Robot hand", [0.24, 0.2, 0.24], [x < 0 ? -0.1 : 0.1, -0.67, 0], "#344b58");
    motion.push({ object: arm, phase: x < 0 ? 0 : Math.PI, amount: 0.23 });
  }
  for (const x of [-0.26, 0.26]) {
    const leg = new THREE.Group();
    leg.name = x < 0 ? "Left servo leg" : "Right servo leg";
    leg.position.set(x, 1.62, 0);
    body.add(leg);
    addCylinder(THREE, leg, "Hip servo", 0.18, 0.27, [0, 0, 0], "#ee9656");
    addRod(THREE, leg, "Thigh link", [0, -0.12, 0], [0, -0.62, 0], 0.14, "#97aab0");
    const knee = new THREE.Group();
    knee.position.set(0, -0.62, 0);
    leg.add(knee);
    addCylinder(THREE, knee, "Knee servo", 0.14, 0.26, [0, 0, 0], "#19a3a7");
    addRod(THREE, knee, "Shin link", [0, -0.1, 0], [0, -0.65, 0], 0.11, "#c6d3d5");
    addBox(THREE, knee, "Robot foot", [0.38, 0.12, 0.5], [0, -0.67, 0.1], "#344b58");
    motion.push({ object: leg, phase: x < 0 ? 0 : Math.PI, amount: 0.18 });
  }
  motion.push({ object: body, phase: 0, amount: 0 });
}

function makeRobotArm(THREE: typeof import("three"), root: import("three").Group, motion: MotionTarget[]) {
  const arm = new THREE.Group();
  arm.name = "3-axis robot arm";
  root.add(arm);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.67, 0.78, 0.28, 40), new THREE.MeshStandardMaterial({ color: "#0e7180", metalness: 0.4, roughness: 0.42 }));
  base.name = "Aluminium turntable";
  base.position.y = 0.16;
  base.castShadow = true;
  arm.add(base);
  addCylinder(THREE, arm, "Rotary shoulder", 0.3, 0.36, [0, 0.47, 0], "#ef9052");
  const shoulder = new THREE.Group();
  shoulder.position.set(0, 0.58, 0);
  arm.add(shoulder);
  addRod(THREE, shoulder, "First arm link", [0, 0, 0], [0.2, 1.22, 0], 0.19, "#b5c5cd");
  addCylinder(THREE, shoulder, "Shoulder servo", 0.24, 0.33, [0, 0, 0], "#ef9052");
  const elbow = new THREE.Group();
  elbow.position.set(0.2, 1.22, 0);
  shoulder.add(elbow);
  addCylinder(THREE, elbow, "Elbow servo", 0.18, 0.3, [0, 0, 0], "#14a1a7");
  addRod(THREE, elbow, "Second arm link", [0, 0, 0], [0.9, 0.68, 0], 0.14, "#d7e1e4");
  addBox(THREE, elbow, "Gripper palm", [0.35, 0.23, 0.28], [1.02, 0.73, 0], "#293d49");
  addRod(THREE, elbow, "Gripper finger one", [1.12, 0.7, -0.1], [1.42, 0.94, -0.1], 0.055, "#ec9857");
  addRod(THREE, elbow, "Gripper finger two", [1.12, 0.7, 0.1], [1.42, 0.94, 0.1], 0.055, "#ec9857");
  motion.push({ object: shoulder, phase: 0, amount: 0.12 });
  motion.push({ object: elbow, phase: Math.PI / 2, amount: 0.18 });
}

function makeAccessory(THREE: typeof import("three"), root: import("three").Group, part: PreviewPart, index: number) {
  const group = new THREE.Group();
  group.name = part.name;
  group.userData.selectable = true;
  group.userData.placedPartId = part.instanceId;
  group.userData.physicalDimensionsMm = part.physicalSpec.dimensionsMm;
  group.userData.pinLabels = part.physicalSpec.pinLabels;
  const transform = part.transform ?? defaultPartTransform(index);
  group.position.set(transform.x, transform.y, transform.z);
  group.rotation.set(transform.rx * Math.PI / 180, transform.ry * Math.PI / 180, transform.rz * Math.PI / 180);
  group.scale.setScalar(transform.scale);
  group.userData.designPosition = group.position.clone();
  const physicalModel = createPhysicalPartModel(THREE, part.physicalSpec ?? getPhysicalPartSpec(part)!);
  group.add(physicalModel);
  root.add(group);
}

function applyAssemblyView(root: import("three").Group, exploded: boolean, transparent: boolean) {
  root.children.filter((child) => child.userData.selectable).forEach((child) => {
    child.userData.designPosition ??= child.position.clone();
    const base = child.userData.designPosition as import("three").Vector3;
    if (exploded) {
      const length = Math.hypot(base.x, base.z);
      const directionX = length > 0.1 ? base.x / length : 0;
      const directionZ = length > 0.1 ? base.z / length : 1;
      child.position.set(base.x + directionX * 0.45, base.y + 0.42, base.z + directionZ * 0.45);
    } else child.position.copy(base);
  });
  root.traverse((node) => {
    const mesh = node as import("three").Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((material) => {
      const saved = material.userData.inspectionStyle as { transparent: boolean; opacity: number; depthWrite: boolean } | undefined;
      if (transparent) {
        material.userData.inspectionStyle ??= { transparent: material.transparent, opacity: material.opacity, depthWrite: material.depthWrite };
        material.transparent = true;
        material.opacity = 0.28;
        material.depthWrite = false;
      } else if (saved) {
        material.transparent = saved.transparent;
        material.opacity = saved.opacity;
        material.depthWrite = saved.depthWrite;
      }
      material.needsUpdate = true;
    });
  });
}

function disposeObject(root: import("three").Object3D) {
  root.traverse((node) => {
    const mesh = node as import("three").Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const disposeMaterial = (material: import("three").Material) => {
      (material as import("three").Material & { map?: import("three").Texture | null }).map?.dispose();
      material.dispose();
    };
    if (Array.isArray(mesh.material)) mesh.material.forEach(disposeMaterial);
    else if (mesh.material) disposeMaterial(mesh.material);
  });
}

function cloneSceneObject(source: import("three").Object3D) {
  const clone = source.clone(true);
  const textureSlots = ["map", "alphaMap", "aoMap", "bumpMap", "displacementMap", "emissiveMap", "envMap", "lightMap", "metalnessMap", "normalMap", "roughnessMap"] as const;
  clone.traverse((node) => {
    const mesh = node as import("three").Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry = mesh.geometry.clone();
    const copyMaterial = (material: import("three").Material) => {
      const result = material.clone() as import("three").Material & Record<string, unknown>;
      for (const slot of textureSlots) {
        const texture = (material as import("three").Material & Record<string, unknown>)[slot] as import("three").Texture | null | undefined;
        if (texture?.isTexture) result[slot] = texture.clone();
      }
      return result;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copyMaterial) : copyMaterial(mesh.material);
  });
  return clone;
}

function ThreeWorkbench({ model, parts, running, gait, importedModels, onSelect, onSelectPlacedPart, onSelectImportedModel, onPlacedPartTransformChange, onImportedTransformChange, onServoReadings, onPartOverlap, onRegisterStepExport, exploded, transparent }: {
  model: RobotModel;
  parts: PreviewPart[];
  running: boolean;
  gait: DogGaitSettings;
  importedModels: ImportedCadModel[];
  onSelect: (name: string) => void;
  onSelectPlacedPart: (instanceId: string) => void;
  onSelectImportedModel: (id: string) => void;
  onPlacedPartTransformChange: (instanceId: string, transform: Partial<ImportedTransform>) => void;
  onImportedTransformChange: (id: string, transform: Partial<ImportedTransform>) => void;
  onServoReadings: (readings: ServoReadings) => void;
  onPartOverlap: (name: string) => void;
  onRegisterStepExport: (exporter: (filename: string) => void) => () => void;
  exploded: boolean;
  transparent: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const assemblyRootRef = useRef<import("three").Group>();
  const motionRef = useRef<MotionTarget[]>([]);
  const dogJointsRef = useRef<DogJointSet[]>([]);
  const importedObjectsRef = useRef(new Map<string, import("three").Object3D>());
  const importedModelsRef = useRef(importedModels);
  const runningRef = useRef(running);
  const gaitRef = useRef(gait);
  const explodedRef = useRef(exploded);
  const transparentRef = useRef(transparent);
  const importedSignature = importedModels.map((item) => `${item.id}:${item.object.uuid}`).join("|");
  const [rendererReady, setRendererReady] = useState(false);
  const [rendererError, setRendererError] = useState<string | null>(null);

  useEffect(() => { runningRef.current = running; }, [running]);
  useEffect(() => { gaitRef.current = gait; }, [gait]);
  useEffect(() => { explodedRef.current = exploded; }, [exploded]);
  useEffect(() => { transparentRef.current = transparent; }, [transparent]);
  useEffect(() => {
    importedModelsRef.current = importedModels;
    importedModels.forEach((item) => {
      const object = importedObjectsRef.current.get(item.id);
      if (!object) return;
      object.position.set(item.transform.x, item.transform.y, item.transform.z);
      object.rotation.set(item.transform.rx * Math.PI / 180, item.transform.ry * Math.PI / 180, item.transform.rz * Math.PI / 180);
      object.scale.setScalar(item.transform.scale);
      object.userData.designPosition = object.position.clone();
    });
    if (assemblyRootRef.current) applyAssemblyView(assemblyRootRef.current, exploded, transparent);
  }, [importedModels, exploded, transparent]);
  useEffect(() => {
    const root = assemblyRootRef.current;
    if (!root) return;
    applyAssemblyView(root, exploded, transparent);
  }, [exploded, transparent]);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let active = true;
    let frame = 0;
    let renderer: import("three").WebGLRenderer | undefined;
    let scene: import("three").Scene | undefined;
    let camera: import("three").PerspectiveCamera | undefined;
    let root: import("three").Group | undefined;
    let cleanupPointer = () => {};
    const loadScene = async () => {
      const THREE = await import("three");
      if (!active || !host) return;
      scene = new THREE.Scene();
      scene.background = new THREE.Color("#f6f9fa");
      camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
      const target = new THREE.Vector3(0, 1, 0);
      let radius = 8.6;
      let theta = 0.73;
      let phi = 0.96;
      const updateCamera = () => {
        const aspectFit = Math.max(1, 1.12 / Math.max(camera!.aspect, 0.4));
        camera!.position.setFromSphericalCoords(radius * aspectFit, phi, theta).add(target);
        camera!.lookAt(target);
      };
      updateCamera();
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setClearColor("#f6f9fa", 1);
      host.appendChild(renderer.domElement);
      renderer.domElement.className = "robot-stage-canvas";
      const ambient = new THREE.HemisphereLight("#ffffff", "#cbd8db", 2.15);
      scene.add(ambient);
      const key = new THREE.DirectionalLight("#fff7ed", 3.1);
      key.position.set(-4, 9, 5);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.left = -8;
      key.shadow.camera.right = 8;
      key.shadow.camera.top = 8;
      key.shadow.camera.bottom = -8;
      scene.add(key);
      const fill = new THREE.DirectionalLight("#c8f1ef", 1.35);
      fill.position.set(5, 5, -5);
      scene.add(fill);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), new THREE.MeshStandardMaterial({ color: "#fbfcfc", roughness: 1, metalness: 0 }));
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -0.035;
      floor.receiveShadow = true;
      scene.add(floor);
      const grid = new THREE.GridHelper(18, 36, "#91d9bd", "#d9e8e3");
      grid.position.y = -0.018;
      const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
      gridMaterials.forEach((material) => { material.transparent = true; material.opacity = 0.64; });
      scene.add(grid);

      root = new THREE.Group();
      root.name = model;
      root.userData.selectable = true;
      assemblyRootRef.current = root;
      scene.add(root);
      motionRef.current = [];
      dogJointsRef.current = [];
      const sceneModels = importedModelsRef.current;
      const hasFullRobotStep = sceneModels.some((item) => item.format === "STEP"
        && Math.max(...item.dimensionsMm) >= 180
        && /robot|dog|quadruped|rover/i.test(item.name));
      if (!hasFullRobotStep) {
        if (model === "Robot dog") makeRobotDog(THREE, root, motionRef.current, dogJointsRef.current);
        else if (model === "2-wheel car") makeTwoWheelCar(THREE, root, motionRef.current);
        else if (model === "4-wheel rover") makeRover(THREE, root, motionRef.current);
        else if (model === "Mars rover") makeMarsRover(THREE, root, motionRef.current);
        else if (model === "Humanoid robot") makeHumanoid(THREE, root, motionRef.current);
        else makeRobotArm(THREE, root, motionRef.current);
      }
      parts.forEach((part, index) => makeAccessory(THREE, root!, part, index));
      const importedObjects = new Map<string, import("three").Object3D>();
      sceneModels.forEach((item) => {
        const placement = new THREE.Group();
        placement.name = item.name;
        placement.userData.selectable = true;
        placement.userData.importedModelId = item.id;
        placement.position.set(item.transform.x, item.transform.y, item.transform.z);
        placement.rotation.set(item.transform.rx * Math.PI / 180, item.transform.ry * Math.PI / 180, item.transform.rz * Math.PI / 180);
        placement.scale.setScalar(item.transform.scale);
        placement.userData.designPosition = placement.position.clone();
        placement.add(cloneSceneObject(item.object));
        root!.add(placement);
        importedObjects.set(item.id, placement);
      });
      importedObjectsRef.current = importedObjects;
      applyAssemblyView(root, explodedRef.current, transparentRef.current);

      const resize = () => {
        if (!renderer || !camera || !host) return;
        const width = Math.max(host.clientWidth, 1);
        const height = Math.max(host.clientHeight, 1);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        updateCamera();
      };
      const observer = new ResizeObserver(resize);
      observer.observe(host);
      resize();
      setRendererReady(true);
      const zoomView = (event: Event) => {
        const change = (event as CustomEvent<number>).detail;
        radius = Math.max(4.2, Math.min(17, radius * (change > 0 ? 0.84 : 1.19)));
        updateCamera();
      };
      const fitView = () => {
        const bounds = new THREE.Box3().setFromObject(root!);
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        radius = Math.max(6.8, size.x * 1.25, size.y * 2, size.z * 1.6);
        theta = 0.73;
        phi = 0.96;
        target.copy(center);
        target.y = Math.max(0.7, center.y);
        updateCamera();
      };
      window.addEventListener("arduino-lab:3d-zoom", zoomView);
      window.addEventListener("arduino-lab:3d-fit", fitView);
      fitView();

      const canvas = renderer.domElement;
      let lastX = 0;
      let lastY = 0;
      let dragButton = 0;
      let moved = false;
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const dragIntersection = new THREE.Vector3();
      let pressedObject: import("three").Object3D | undefined;
      let draggedPart: import("three").Object3D | undefined;
      const updatePointerRay = (event: PointerEvent) => {
        const rect = canvas.getBoundingClientRect();
        pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(pointer, camera!);
      };
      const getRootObject = (object?: import("three").Object3D) => {
        let selected = object;
        while (selected && selected.parent !== root && selected.parent) selected = selected.parent;
        return selected;
      };
      const pointerDown = (event: PointerEvent) => {
        if (event.button !== 0 && event.button !== 1 && event.button !== 2) return;
        dragButton = event.button;
        lastX = event.clientX;
        lastY = event.clientY;
        moved = false;
        pressedObject = undefined;
        draggedPart = undefined;
        if (event.button === 0) {
          updatePointerRay(event);
          const hit = raycaster.intersectObjects(root!.children, true)[0];
          pressedObject = getRootObject(hit?.object);
          if (pressedObject?.userData.selectable && !explodedRef.current) draggedPart = pressedObject;
        }
        canvas.setPointerCapture(event.pointerId);
      };
      const pointerMove = (event: PointerEvent) => {
        if (event.buttons === 0) return;
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        lastX = event.clientX;
        lastY = event.clientY;
        if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
        if (dragButton === 0 && draggedPart) {
          updatePointerRay(event);
          if (raycaster.ray.intersectPlane(dragPlane, dragIntersection)) {
            draggedPart.position.x = dragIntersection.x;
            draggedPart.position.z = dragIntersection.z;
            (draggedPart.userData.designPosition as import("three").Vector3 | undefined)?.set(dragIntersection.x, draggedPart.position.y, dragIntersection.z);
            const importedId = draggedPart.userData.importedModelId as string | undefined;
            if (importedId) onImportedTransformChange(importedId, { x: dragIntersection.x, z: dragIntersection.z });
          }
        } else if (dragButton === 0) {
          theta -= dx * 0.006;
          phi = Math.max(0.2, Math.min(1.48, phi + dy * 0.005));
        } else {
          camera!.updateMatrixWorld();
          const right = new THREE.Vector3().setFromMatrixColumn(camera!.matrix, 0);
          const up = new THREE.Vector3().setFromMatrixColumn(camera!.matrix, 1);
          target.addScaledVector(right, -dx * radius * 0.0011);
          target.addScaledVector(up, dy * radius * 0.0011);
        }
        updateCamera();
      };
      const pointerUp = (event: PointerEvent) => {
        if (!moved && event.button === 0) {
          if (pressedObject?.name) onSelect(pressedObject.name);
          const importedId = pressedObject?.userData.importedModelId as string | undefined;
          if (importedId) onSelectImportedModel(importedId);
        }
        if (moved && event.button === 0 && draggedPart) {
          root!.updateMatrixWorld(true);
          const movedBounds = new THREE.Box3().setFromObject(draggedPart);
          const overlapsAnotherPlacedPart = root!.children.some((child) => {
            if (child === draggedPart || !child.userData.selectable) return false;
            return movedBounds.intersectsBox(new THREE.Box3().setFromObject(child));
          });
          if (overlapsAnotherPlacedPart) onPartOverlap(draggedPart.name);
          const transform = {
            x: draggedPart.position.x,
            y: draggedPart.position.y,
            z: draggedPart.position.z,
            rx: draggedPart.rotation.x * 180 / Math.PI,
            ry: draggedPart.rotation.y * 180 / Math.PI,
            rz: draggedPart.rotation.z * 180 / Math.PI,
            scale: draggedPart.scale.x,
          };
          const placedPartId = draggedPart.userData.placedPartId as string | undefined;
          if (placedPartId) {
            onPlacedPartTransformChange(placedPartId, transform);
            onSelectPlacedPart(placedPartId);
          }
          const importedId = draggedPart.userData.importedModelId as string | undefined;
          if (importedId) onSelectImportedModel(importedId);
        }
        if (pressedObject?.userData.placedPartId && !moved) onSelectPlacedPart(pressedObject.userData.placedPartId as string);
        pressedObject = undefined;
        draggedPart = undefined;
      };
      const wheel = (event: WheelEvent) => {
        event.preventDefault();
        radius = Math.max(4.2, Math.min(17, radius + event.deltaY * 0.008));
        updateCamera();
      };
      const context = (event: Event) => event.preventDefault();
      const exportScene = (filename: string) => {
        root!.updateMatrixWorld(true);
        toast.loading("Preparing the assembly for STEP export…", { id: "step-export" });
        void exportObjectAsStep(root!, (progress) => {
          const progressText = progress === "kernel"
            ? "Starting the CAD engine in the background…"
            : progress === "converting"
              ? "Converting the assembly to STEP…"
              : "Collecting component geometry…";
          toast.loading(progressText, { id: "step-export" });
        }).then((stepText) => {
          const url = URL.createObjectURL(new Blob([stepText], { type: "application/step" }));
          const link = document.createElement("a");
          link.href = url;
          link.download = filename;
          link.style.display = "none";
          document.body.appendChild(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
          toast.success("STEP assembly exported through Open CASCADE", { id: "step-export" });
        }).catch((error: unknown) => {
          toast.error(error instanceof Error ? `STEP export failed: ${error.message}` : "STEP export failed.", { id: "step-export" });
        });
      };
      const unregisterStepExport = onRegisterStepExport(exportScene);
      canvas.addEventListener("pointerdown", pointerDown);
      canvas.addEventListener("pointermove", pointerMove);
      canvas.addEventListener("pointerup", pointerUp);
      canvas.addEventListener("wheel", wheel, { passive: false });
      canvas.addEventListener("contextmenu", context);
      cleanupPointer = () => {
        canvas.removeEventListener("pointerdown", pointerDown);
        canvas.removeEventListener("pointermove", pointerMove);
        canvas.removeEventListener("pointerup", pointerUp);
        canvas.removeEventListener("wheel", wheel);
        canvas.removeEventListener("contextmenu", context);
        unregisterStepExport();
      };
      const clock = new THREE.Clock();
      let readingsFrame = 0;
      const render = () => {
        frame = requestAnimationFrame(render);
        const time = clock.getElapsedTime();
        motionRef.current.forEach(({ object, phase, amount }) => {
          const targetRotation = runningRef.current ? Math.sin(time * 3.2 + phase) * amount : 0;
          object.rotation.z += (targetRotation - object.rotation.z) * 0.16;
        });
        const gaitTime = runningRef.current ? time : 0;
        const readings = dogJointsRef.current.map((joint) => {
          const phase = legPhaseOffset(gaitRef.current.pattern, joint.isFront, joint.isRight);
          const pose = calculateLegPose(gaitRef.current, gaitTime, phase);
          joint.abduction.rotation.x = pose.abductionRad * (joint.isRight ? 1 : -1);
          joint.hip.rotation.z = pose.hipRad;
          joint.knee.rotation.z = pose.kneeRad;
          return { leg: joint.name, abduction: pose.abductionDeg, hip: pose.hipDeg, knee: pose.kneeDeg };
        });
        if (readings.length && readingsFrame++ % 7 === 0) onServoReadings(readings);
        renderer?.render(scene!, camera!);
      };
      render();
      return () => {
        observer.disconnect();
        window.removeEventListener("arduino-lab:3d-zoom", zoomView);
        window.removeEventListener("arduino-lab:3d-fit", fitView);
        cleanupPointer();
      };
    };
    let cleanupResize = () => {};
    setRendererReady(false);
    setRendererError(null);
    void loadScene().then((cleanup) => { if (cleanup) cleanupResize = cleanup; }).catch((error: unknown) => {
      if (!active) return;
      console.error("3D workbench initialization failed", error);
      setRendererError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      cleanupPointer();
      cleanupResize();
      if (root) disposeObject(root);
      importedObjectsRef.current.clear();
      if (scene) disposeObject(scene);
      renderer?.dispose();
      if (renderer?.domElement.parentElement === host) host.removeChild(renderer.domElement);
    };
  }, [model, parts, onSelect, onSelectPlacedPart, onSelectImportedModel, onPlacedPartTransformChange, onImportedTransformChange, onServoReadings, onPartOverlap, onRegisterStepExport, importedSignature]);

  return <div ref={hostRef} className="absolute inset-0" aria-label={`${model} interactive 3D workbench`}>
    {!rendererReady && <div className="absolute inset-0 grid place-items-center bg-[#f6f9fa]"><div role={rendererError ? "alert" : undefined} className="max-w-[min(90%,34rem)] rounded-xl border border-teal-100 bg-white/95 px-4 py-3 text-sm font-medium text-slate-600 shadow-sm">{rendererError ? `3D workbench could not start: ${rendererError}` : "Preparing 3D workbench…"}</div></div>}
  </div>;
}

function previewParts(): PreviewPart[] {
  const componentParts: PreviewPart[] = COMPONENT_DATA.flatMap((part: ComponentConfig) => {
    const physicalSpec = getPhysicalPartSpec(part);
    return physicalSpec ? [{ id: part.id, name: part.name, imagePath: part.imagePath, category: part.category, description: part.description, physicalSpec }] : [];
  });
  const additionalParts: PreviewPart[] = EXTRA_PHYSICAL_PARTS.map((physicalSpec) => ({
    id: physicalSpec.id, name: physicalSpec.name, category: physicalSpec.category, description: physicalSpec.description, physicalSpec,
  }));
  const categoryOrder: Record<string, number> = { boards: 0, sensors: 1, actuators: 2, controllers: 3, power: 4, batteries: 5, displays: 6, communication: 7, modules: 8, basic: 9, chamber: 10 };
  return [...componentParts, ...additionalParts].sort((a, b) => (categoryOrder[a.category] ?? 11) - (categoryOrder[b.category] ?? 11) || a.name.localeCompare(b.name));
}

export function RobotDesignWorkspace({ onOpenCircuit }: { onOpenCircuit: () => void }) {
  const [project, setProject] = useState<ProjectDraft>(readDraft);
  const [tab, setTab] = useState<WorkspaceTab>("Design");
  const [electronicsPane, setElectronicsPane] = useState<ElectronicsPane>("Parts");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [selectedObject, setSelectedObject] = useState(() => modelObjectName(project.model));
  const [selectedPlacedPartId, setSelectedPlacedPartId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [exploded, setExploded] = useState(false);
  const [transparent, setTransparent] = useState(false);
  const [gait, setGait] = useState<DogGaitSettings>(() => readGaitSettings(project.gait));
  const [servoReadings, setServoReadings] = useState<ServoReadings>(() => getDogServoReadings(readGaitSettings(project.gait), 0));
  const [importedModels, setImportedModels] = useState<ImportedCadModel[]>([]);
  const [selectedImportedModelId, setSelectedImportedModelId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const modelFileInputRef = useRef<HTMLInputElement>(null);
  const importedModelsRef = useRef(importedModels);
  const stepExporterRef = useRef<((filename: string) => void) | null>(null);
  const parts = useMemo(() => previewParts(), []);
  const sceneParts = useMemo<PreviewPart[]>(() => project.parts.flatMap((id, index) => {
    const part = parts.find((candidate) => candidate.id === id);
    if (!part) return [];
    const instanceId = `${id}:${index}`;
    return [{ ...part, instanceId, transform: project.partTransforms?.[instanceId] }];
  }), [parts, project.parts, project.partTransforms]);
  const visibleParts = parts.filter((part) => (category === "all" || part.category === category) && `${part.name} ${part.category} ${part.description}`.toLowerCase().includes(query.toLowerCase()));
  const selectedImportedModel = importedModels.find((item) => item.id === selectedImportedModelId);
  const hasFullRobotStep = importedModels.some((item) => item.format === "STEP"
    && Math.max(...item.dimensionsMm) >= 180
    && /robot|dog|quadruped|rover/i.test(item.name));
  const selectedPlacedPart = sceneParts.find((part) => part.instanceId === selectedPlacedPartId);
  const selectedPlacedPartIndex = selectedPlacedPart ? sceneParts.findIndex((part) => part.instanceId === selectedPlacedPartId) : -1;
  const selectedPlacedTransform = selectedPlacedPart?.transform ?? (selectedPlacedPartIndex >= 0 ? defaultPartTransform(selectedPlacedPartIndex) : undefined);
  useEffect(() => { importedModelsRef.current = importedModels; }, [importedModels]);
  useEffect(() => () => importedModelsRef.current.forEach((item) => disposeObject(item.object)), []);
  const registerStepExporter = useCallback((exporter: (filename: string) => void) => {
    stepExporterRef.current = exporter;
    return () => {
      if (stepExporterRef.current === exporter) stepExporterRef.current = null;
    };
  }, []);

  const setModel = (model: RobotModel) => {
    setProject((current) => ({ ...current, model, parts: [], partTransforms: {} }));
    setSaved(false);
    setSelectedObject(modelObjectName(model));
    setSelectedPlacedPartId(null);
    setRunning(false);
  };
  const addPart = (part: PreviewPart) => {
    const instanceId = `${part.id}:${project.parts.length}`;
    setProject((current) => ({ ...current, parts: [...current.parts, part.id] }));
    setSaved(false);
    setTab("Design");
    setSelectedObject(part.name);
    setSelectedImportedModelId(null);
    setSelectedPlacedPartId(instanceId);
    toast.success(`${part.name} added to the workbench`);
  };
  const updateGait = (changes: Partial<DogGaitSettings>) => {
    setGait((current) => ({ ...current, ...changes }));
    setSaved(false);
  };
  const updateImportedTransform = useCallback((id: string, changes: Partial<ImportedTransform>) => {
    setImportedModels((current) => current.map((item) => item.id === id ? { ...item, transform: { ...item.transform, ...changes } } : item));
  }, []);
  const updatePlacedPartTransform = useCallback((instanceId: string, changes: Partial<ImportedTransform>) => {
    setProject((current) => {
      const tokens = instanceId.split(":");
      const index = Number(tokens[tokens.length - 1]);
      const previous = current.partTransforms?.[instanceId] ?? defaultPartTransform(Number.isInteger(index) ? index : 0);
      return { ...current, partTransforms: { ...current.partTransforms, [instanceId]: { ...previous, ...changes } } };
    });
    setSaved(false);
  }, []);
  const reportPartOverlap = useCallback((name: string) => {
    toast.warning(`${name} overlaps another placed part. Check the clearances.`);
  }, []);
  const handleModelFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 100 * 1024 * 1024) {
      toast.error("Import files up to 100 MB at a time.");
      return;
    }
    const isStepModel = /\.(step|stp)$/i.test(file.name);
    const importToastId = "robot-cad-import";
    if (isStepModel) toast.loading("Preparing the CAD engine…", { id: importToastId });
    try {
      const result = await importPhysicalModel(file, (stage) => {
        const progress = stage === "starting-kernel"
          ? "Starting CAD engine in background…"
          : stage === "reading-step"
            ? "Reading STEP assembly…"
            : "Building 3D assembly mesh…";
        toast.loading(progress, { id: importToastId });
      });
      const imported: ImportedCadModel = {
        ...result,
        sourceFile: isStepModel ? file : undefined,
        transform: { x: 1.5 + importedModels.length * 0.6, y: 0, z: -0.5, rx: 0, ry: 0, rz: 0, scale: 1 },
      };
      setImportedModels((current) => [...current, imported]);
      setSelectedImportedModelId(imported.id);
      setSelectedPlacedPartId(null);
      setSelectedObject(imported.name);
      setTab("Design");
      setSaved(false);
      toast.success(`${imported.format} loaded · ${imported.dimensionsMm.map((value) => value.toFixed(1)).join(" × ")} mm`, isStepModel ? { id: importToastId } : undefined);
    } catch (error) {
      toast.error(error instanceof Error ? `Could not import model: ${error.message}` : "Could not import this model file.", isStepModel ? { id: importToastId } : undefined);
    }
  };
  const removeImportedModel = (id: string) => {
    const selected = importedModels.find((item) => item.id === id);
    if (selected) disposeObject(selected.object);
    setImportedModels((current) => current.filter((item) => item.id !== id));
    setSelectedImportedModelId(null);
    setSelectedPlacedPartId(null);
    setSelectedObject(project.model === "Robot dog" ? "Robot dog chassis" : project.model);
  };
  const removePlacedPart = (instanceId: string) => {
    const removeIndex = Number(instanceId.slice(instanceId.lastIndexOf(":") + 1));
    setProject((current) => {
      const partTransforms: Record<string, ImportedTransform> = {};
      current.parts.forEach((partId, index) => {
        if (index === removeIndex) return;
        const nextIndex = index > removeIndex ? index - 1 : index;
        const currentTransform = current.partTransforms?.[`${partId}:${index}`];
        if (currentTransform) partTransforms[`${partId}:${nextIndex}`] = currentTransform;
      });
      return { ...current, parts: current.parts.filter((_, index) => index !== removeIndex), partTransforms };
    });
    setSelectedPlacedPartId(null);
    setSelectedObject(project.model === "Robot dog" ? "Robot dog chassis" : project.model);
    setSaved(false);
  };
  const exportAssemblyStep = () => {
    const filename = `${project.name.trim().replace(/[^\w.-]+/g, "-") || "robot-assembly"}.step`;
    const exporter = stepExporterRef.current;
    if (!exporter) {
      toast.error("The 3D workspace is still starting. Try the export again in a moment.");
      return;
    }
    exporter(filename);
  };
  const selectObject = useCallback((name: string) => {
    setSelectedObject(name);
    setSelectedImportedModelId(null);
    setSelectedPlacedPartId(null);
  }, []);
  const selectPlacedPart = useCallback((instanceId: string) => {
    setSelectedPlacedPartId(instanceId);
    setSelectedImportedModelId(null);
    const componentId = instanceId.slice(0, instanceId.lastIndexOf(":"));
    setSelectedObject(parts.find((part) => part.id === componentId)?.name ?? "Placed component");
  }, [parts]);
  const saveProject = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...project, gait }));
      setSaved(true);
      toast.success("3D project saved on this device");
    } catch { toast.error("Could not save this project in the browser."); }
  };
  const exportGaitJson = () => {
    const payload = {
      project: project.name,
      robot: project.model,
      units: { linkLengths: "cm", stride: "cm", lift: "cm", frequency: "Hz", servoAngles: "degrees" },
      gait,
      legLinks: DOG_LINK_LENGTH_CM,
      pca9685Channels: DOG_SERVO_CHANNELS,
      previewServoAngles: servoReadings,
      calibrationNote: "Preview values are starting points. Check servo horn direction, offsets, linkage limits, robot mass, and supply current on the physical build before powered walking.",
    };
    downloadTextFile("robot-dog-gait-values.json", JSON.stringify(payload, null, 2), "application/json");
    toast.success("Gait settings exported as JSON");
  };
  const exportGaitHeader = () => {
    downloadTextFile("DogGaitConfig.h", createPca9685GaitHeader(gait), "text/x-c++src");
    toast.success("PCA9685 gait configuration exported");
  };
  const clearParts = () => {
    setProject((current) => ({ ...current, parts: [], partTransforms: {} }));
    setSaved(false);
    setSelectedPlacedPartId(null);
    setSelectedObject(project.model === "Robot dog" ? "Robot dog chassis" : project.model);
  };

  return <div className="robot-workspace fixed inset-0 z-20 flex min-h-[560px] flex-col overflow-hidden bg-[#f7f9fa] text-slate-900">
    <input ref={modelFileInputRef} type="file" accept=".step,.stp,.stl,.obj,.glb,.gltf" onChange={handleModelFile} className="hidden" aria-label="Import a 3D model file" />
    <header className="z-10 flex h-[66px] shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 shadow-[0_1px_3px_rgba(15,23,42,.04)] sm:px-6">
      <div className="flex shrink-0 items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm"><CircuitBoard className="h-5 w-5" /></div>
        <div className="hidden sm:block"><div className="text-sm font-semibold leading-tight">Arduino Light Lab</div><div className="text-xs text-slate-500">Robotics studio</div></div>
      </div>
      <span className="hidden h-8 w-px bg-slate-200 sm:block" />
      <label className="flex min-w-0 max-w-[230px] flex-1 items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50">
        <span className="sr-only">Project name</span>
        <input value={project.name} onChange={(event: ChangeEvent<HTMLInputElement>) => { setProject((current) => ({ ...current, name: event.target.value })); setSaved(false); }} className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none" aria-label="Project name" />
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </label>
      <div className="hidden items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-500 md:flex"><span className={`h-2 w-2 rounded-full ${saved ? "bg-emerald-500" : "bg-slate-300"}`} />{saved ? "Saved" : "Local draft"}</div>
      <nav aria-label="Robot build sequence" className="ml-auto flex items-center gap-1 rounded-xl bg-slate-100 p-1">
        <button onClick={() => setTab("Design")} className={`flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition ${tab === "Design" ? "bg-white text-teal-800 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}><Layers3 className="h-4 w-4" /><span className="hidden sm:inline">Design</span></button>
        <button onClick={() => setTab("Electronics")} className={`flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition ${tab === "Electronics" ? "bg-white text-teal-800 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}><Cpu className="h-4 w-4" /><span className="hidden sm:inline">Electronics</span></button>
        <button onClick={() => setTab("Simulate")} className={`flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition ${tab === "Simulate" ? "bg-white text-teal-800 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}><Gauge className="h-4 w-4" /><span className="hidden sm:inline">Simulate</span></button>
        <button onClick={() => setTab("Code")} className={`flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition ${tab === "Code" ? "bg-white text-teal-800 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}><Code2 className="h-4 w-4" /><span className="hidden sm:inline">Code</span></button>
      </nav>
      <div className="hidden h-8 w-px bg-slate-200 lg:block" />
      <button onClick={() => { importedModelsRef.current.forEach((item) => disposeObject(item.object)); importedModelsRef.current = []; setImportedModels([]); setSelectedImportedModelId(null); setSelectedPlacedPartId(null); setProject({ name: "Robot playground", model: "Robot dog", parts: [], partTransforms: {} }); setGait(DEFAULT_DOG_GAIT); setExploded(false); setTransparent(false); setSaved(false); setSelectedObject("Robot dog chassis"); setRunning(false); }} className="hidden h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-600 hover:bg-slate-50 lg:flex"><ArrowLeft className="h-4 w-4" />New design</button>
      <button onClick={saveProject} className="flex h-9 shrink-0 items-center gap-2 rounded-lg bg-teal-700 px-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800"><Save className="h-4 w-4" /><span className="hidden sm:inline">Save</span></button>
    </header>

    <div className="flex min-h-0 flex-1">
      <main className="relative min-w-0 flex-1 overflow-hidden bg-[#f4f8f8]">
        <ThreeWorkbench model={project.model} parts={sceneParts} running={running} gait={gait} importedModels={importedModels} exploded={exploded} transparent={transparent} onSelect={selectObject} onSelectPlacedPart={selectPlacedPart} onSelectImportedModel={setSelectedImportedModelId} onPlacedPartTransformChange={updatePlacedPartTransform} onImportedTransformChange={updateImportedTransform} onPartOverlap={reportPartOverlap} onServoReadings={setServoReadings} onRegisterStepExport={registerStepExporter} />
        <div className="pointer-events-none absolute left-5 top-5 z-[1] flex flex-col gap-2">
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-white/80 bg-white/90 p-1.5 shadow-lg shadow-slate-300/30 backdrop-blur">
            <button title="Orbit view" aria-label="Orbit view" className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-800"><Move3D className="h-4 w-4" /></button>
            <button onClick={() => modelFileInputRef.current?.click()} title="Import STEP, STL, OBJ or glTF model" aria-label="Import 3D model" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><Upload className="h-4 w-4" /></button>
            <button onClick={exportAssemblyStep} title="Export assembly as a genuine faceted STEP file" aria-label="Export assembly as STEP" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><Download className="h-4 w-4" /></button>
            <button onClick={() => setExploded((value) => !value)} title={exploded ? "Return to assembled view" : "Explode placed parts for inspection"} aria-label={exploded ? "Assembled view" : "Exploded view"} className={`flex h-9 w-9 items-center justify-center rounded-lg ${exploded ? "bg-teal-100 text-teal-800" : "text-slate-500 hover:bg-slate-100"}`}><Layers3 className="h-4 w-4" /></button>
            <button onClick={() => setTransparent((value) => !value)} title={transparent ? "Turn off transparent inspection" : "Inspect internal geometry through parts"} aria-label="Toggle transparent inspection" className={`flex h-9 w-9 items-center justify-center rounded-lg ${transparent ? "bg-teal-100 text-teal-800" : "text-slate-500 hover:bg-slate-100"}`}><Grid2X2 className="h-4 w-4" /></button>
            <button onClick={() => { setTab("Simulate"); setRunning((value) => !value); }} title={running ? "Pause gait" : "Start gait preview"} aria-label={running ? "Pause gait" : "Start gait preview"} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><Rotate3D className="h-4 w-4" /></button>
            <span className="mx-1 h-6 w-px bg-slate-200" />
            <button onClick={clearParts} title="Remove added parts" aria-label="Remove added parts" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
          </div>
          {tab === "Code" && <div className="pointer-events-auto rounded-lg border border-teal-100 bg-white/90 px-3 py-2 text-xs font-medium text-teal-900 shadow-sm">Motion preview is visual; firmware runs in Circuit Builder.</div>}
        </div>
        <div className="absolute right-5 top-5 z-[1] flex items-center gap-2">
          <span className="rounded-lg border border-white/90 bg-white/85 px-3 py-2 text-xs font-semibold text-slate-600 shadow-md backdrop-blur"><span className="mr-2 inline-block h-2 w-2 rounded-full bg-teal-500" />{running ? "Preview running" : "3D assembly preview"}</span>
          <button title="Zoom out" aria-label="Zoom out" onClick={() => window.dispatchEvent(new CustomEvent("arduino-lab:3d-zoom", { detail: -1 }))} className="hidden h-9 w-9 items-center justify-center rounded-lg border border-white bg-white/90 text-slate-600 shadow-md hover:text-teal-700 sm:flex"><ZoomOut className="h-4 w-4" /></button>
          <button title="Zoom in" aria-label="Zoom in" onClick={() => window.dispatchEvent(new CustomEvent("arduino-lab:3d-zoom", { detail: 1 }))} className="hidden h-9 w-9 items-center justify-center rounded-lg border border-white bg-white/90 text-slate-600 shadow-md hover:text-teal-700 sm:flex"><ZoomIn className="h-4 w-4" /></button>
        </div>
        <div className="absolute bottom-5 left-5 z-[1] flex max-w-[calc(100%-2.5rem)] flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-white/90 bg-white/85 px-4 py-2.5 text-xs text-slate-600 shadow-lg backdrop-blur">
          <span className="inline-flex items-center gap-2"><Hand className="h-3.5 w-3.5 text-teal-700" />Drag parts to position</span><span>Right-drag to pan</span><span>Scroll to zoom</span><span className="hidden sm:inline">Drag empty space to orbit</span>
        </div>
        <button onClick={() => { setTab("Simulate"); setRunning((value) => !value); }} className={`absolute bottom-5 right-5 z-[1] flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white shadow-lg transition ${running ? "bg-slate-800 hover:bg-slate-900" : "bg-orange-500 hover:bg-orange-600"}`}><span className="grid h-6 w-6 place-items-center rounded-full bg-white/15">{running ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}</span>{running ? "Pause gait" : "Tune & simulate"}</button>
      </main>

      <aside className="flex w-[min(458px,50vw)] shrink-0 border-l border-slate-200 bg-white">
        <section className="min-w-0 flex-1 overflow-hidden">
          {tab === "Design" ? <>
            <PanelHeading title="Design" eyebrow="Build a robot" />
            <div className="h-[calc(100%-65px)] overflow-x-hidden overflow-y-auto px-4 pb-6">
              <div className="mb-5 rounded-2xl bg-gradient-to-br from-teal-50 via-white to-cyan-50 p-4 ring-1 ring-teal-100/80">
                <div className="mb-3 flex items-start justify-between gap-2"><div><p className="text-[11px] font-bold uppercase tracking-[.15em] text-teal-700">Starter projects</p><p className="mt-1 text-xs leading-5 text-slate-600">Choose an assembly to explore on the bench.</p></div><Sparkles className="h-4 w-4 text-teal-600" /></div>
                <div className="space-y-2">
                  {MODEL_CHOICES.map(({ name, detail, icon: Icon, tint }) => <button key={name} onClick={() => setModel(name)} className={`group flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${project.model === name ? "border-teal-300 bg-white shadow-sm ring-2 ring-teal-100" : "border-slate-200/80 bg-white/75 hover:border-teal-200 hover:bg-white"}`}>
                    <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br ${tint} text-teal-800`}><Icon className="h-6 w-6" /></span>
                    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-800">{name}</span><span className="mt-0.5 block text-xs text-slate-500">{detail}</span></span>
                    <span className={`h-2.5 w-2.5 rounded-full ${project.model === name ? "bg-teal-500 ring-4 ring-teal-100" : "bg-slate-200 group-hover:bg-teal-300"}`} />
                  </button>)}
                </div>
              </div>
              {project.model === "Robot dog" && <div className="mb-5 rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2"><div><p className="text-sm font-semibold text-slate-900">12-servo quadruped layout</p><p className="mt-0.5 text-xs text-slate-500">4 legs · 3 axes · MG90S reference envelope</p></div><span className="rounded-lg bg-teal-50 px-2 py-1 text-[10px] font-bold text-teal-800">REFERENCE BUILD</span></div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-[10px] text-slate-600"><div className="rounded-lg bg-slate-50 p-2"><b className="block text-slate-800">Abduction</b>moves leg sideways</div><div className="rounded-lg bg-slate-50 p-2"><b className="block text-slate-800">Hip</b>swings the leg</div><div className="rounded-lg bg-slate-50 p-2"><b className="block text-slate-800">Knee</b>bends the lower link</div></div>
                <p className="mt-3 text-xs leading-5 text-slate-600">The open-frame model shows mounted micro servos, metal linkage rails, fasteners, a removable battery, ESP32 and PCA9685. Compare joint torque and battery runtime with the exact robot mass and servo data before building.</p>
                <button onClick={onOpenCircuit} className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-teal-200 bg-white text-xs font-semibold text-teal-800 hover:bg-teal-50"><Cable className="h-4 w-4" />Build circuit with real parts</button>
                <button onClick={() => { setTab("Simulate"); setRunning(true); }} className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-teal-700 text-xs font-semibold text-white transition hover:bg-teal-800"><Gauge className="h-4 w-4" />Tune the gait</button>
              </div>}
              <div className="mb-4 flex items-center justify-between"><div><h3 className="text-sm font-semibold text-slate-800">Mechanical parts</h3><p className="mt-0.5 text-xs text-slate-500">Add modeled parts to the workbench and inspect them in 3D.</p></div><button onClick={() => setTab("Electronics")} className="text-xs font-semibold text-teal-700 hover:text-teal-900">All parts <ArrowLeft className="ml-1 inline h-3 w-3 rotate-180" /></button></div>
              <div className="grid grid-cols-2 gap-2">
                {parts.filter((part) => ["actuators", "sensors"].includes(part.category)).slice(0, 4).map((part) => <PartCard key={part.id} part={part} onAdd={() => addPart(part)} />)}
              </div>
              {selectedImportedModel ? <div className="mt-5 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
                <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="flex items-center gap-2 text-xs font-semibold text-teal-900"><Settings2 className="h-4 w-4" />Imported 3D model</div><p className="mt-1 truncate text-sm font-semibold text-slate-900">{selectedImportedModel.name}</p></div><span className="rounded bg-white px-2 py-1 text-[10px] font-bold text-teal-800">{selectedImportedModel.format}</span></div>
                <p className="mt-2 text-xs text-slate-600">Source size: {selectedImportedModel.dimensionsMm.map((value) => value.toFixed(1)).join(" × ")} mm</p>
                {selectedImportedModel.sourceFile && <>
                  <button onClick={() => downloadSourceFile(selectedImportedModel.sourceFile!)} className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-teal-200 bg-white text-xs font-semibold text-teal-800 hover:bg-teal-50"><Download className="h-3.5 w-3.5" />Download original STEP for Fusion</button>
                  <p className="mt-2 text-[10px] leading-4 text-slate-500">Keeps the source CAD assembly and faces. “Export assembly as STEP” converts the current displayed mesh to faceted STEP.</p>
                </>}
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <TransformNumberField label="X position" value={selectedImportedModel.transform.x * 10} step={0.5} unit="cm" onChange={(value) => updateImportedTransform(selectedImportedModel.id, { x: value / 10 })} />
                  <TransformNumberField label="Y position" value={selectedImportedModel.transform.y * 10} step={0.5} unit="cm" onChange={(value) => updateImportedTransform(selectedImportedModel.id, { y: value / 10 })} />
                  <TransformNumberField label="Z position" value={selectedImportedModel.transform.z * 10} step={0.5} unit="cm" onChange={(value) => updateImportedTransform(selectedImportedModel.id, { z: value / 10 })} />
                  <TransformNumberField label="Rotate X" value={selectedImportedModel.transform.rx} step={5} unit="°" onChange={(value) => updateImportedTransform(selectedImportedModel.id, { rx: value })} />
                  <TransformNumberField label="Rotate Y" value={selectedImportedModel.transform.ry} step={5} unit="°" onChange={(value) => updateImportedTransform(selectedImportedModel.id, { ry: value })} />
                  <TransformNumberField label="Rotate Z" value={selectedImportedModel.transform.rz} step={5} unit="°" onChange={(value) => updateImportedTransform(selectedImportedModel.id, { rz: value })} />
                </div>
                <p className="mt-2 text-[10px] leading-4 text-slate-500">This imported geometry stays in the current browser session; Save stores the project layout but does not embed the source CAD file.</p>
                <TransformNumberField label="Uniform scale" value={selectedImportedModel.transform.scale} step={0.1} unit="×" onChange={(scale) => updateImportedTransform(selectedImportedModel.id, { scale: Math.max(0.01, scale) })} />
                <button onClick={() => removeImportedModel(selectedImportedModel.id)} className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white text-xs font-semibold text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" />Remove model</button>
              </div> : selectedPlacedPart && selectedPlacedTransform ? <div className="mt-5 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-teal-900"><Settings2 className="h-4 w-4" />Physical reference component</div>
                <p className="mt-1 truncate text-sm font-semibold text-slate-900">{selectedPlacedPart.name}</p>
                <p className="mt-1 text-xs text-slate-600">Reference envelope: {selectedPlacedPart.physicalSpec.dimensionsMm.map((value) => value.toFixed(1)).join(" × ")} mm · {selectedPlacedPart.physicalSpec.massG} g</p>
                <p className="mt-1 text-[10px] leading-4 text-slate-500">Pins / terminals: {selectedPlacedPart.physicalSpec.pinLabels.join(", ") || "none"}</p>
                <div className="mt-2 rounded-lg bg-white/80 px-2 py-1.5 text-[10px] font-semibold text-slate-600">{selectedPlacedPart.physicalSpec.electricalModelAvailable ? "Electrical behavior depends on the Circuit Builder model." : "3D reference model only · circuit behavior is not implemented."}</div>
                <p className="mt-1 text-[10px] leading-4 text-slate-500">Approximate component envelope and procedural model. Check the exact manufacturer's drawing for fabrication fit.</p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <TransformNumberField label="X position" value={selectedPlacedTransform.x * 10} step={0.5} unit="cm" onChange={(value) => updatePlacedPartTransform(selectedPlacedPart.instanceId!, { x: value / 10 })} />
                  <TransformNumberField label="Y position" value={selectedPlacedTransform.y * 10} step={0.5} unit="cm" onChange={(value) => updatePlacedPartTransform(selectedPlacedPart.instanceId!, { y: value / 10 })} />
                  <TransformNumberField label="Z position" value={selectedPlacedTransform.z * 10} step={0.5} unit="cm" onChange={(value) => updatePlacedPartTransform(selectedPlacedPart.instanceId!, { z: value / 10 })} />
                  <TransformNumberField label="Rotate X" value={selectedPlacedTransform.rx} step={5} unit="°" onChange={(value) => updatePlacedPartTransform(selectedPlacedPart.instanceId!, { rx: value })} />
                  <TransformNumberField label="Rotate Y" value={selectedPlacedTransform.ry} step={5} unit="°" onChange={(value) => updatePlacedPartTransform(selectedPlacedPart.instanceId!, { ry: value })} />
                  <TransformNumberField label="Rotate Z" value={selectedPlacedTransform.rz} step={5} unit="°" onChange={(value) => updatePlacedPartTransform(selectedPlacedPart.instanceId!, { rz: value })} />
                </div>
                <TransformNumberField label="Uniform scale" value={selectedPlacedTransform.scale} step={0.1} unit="×" onChange={(scale) => updatePlacedPartTransform(selectedPlacedPart.instanceId!, { scale: Math.max(0.01, scale) })} />
                <p className="mt-2 text-[10px] leading-4 text-amber-800">Clearance warning checks bounding boxes between placed/imported parts; it does not validate contact with the robot chassis.</p>
                <button onClick={() => removePlacedPart(selectedPlacedPart.instanceId!)} className="mt-2 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white text-xs font-semibold text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" />Remove component</button>
              </div> : <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-3"><div className="flex items-center gap-2 text-xs font-semibold text-slate-700"><Settings2 className="h-4 w-4 text-teal-700" />Selected object</div><p className="mt-2 truncate text-sm font-semibold text-slate-900">{selectedObject}</p><p className="mt-1 text-xs leading-5 text-slate-500">Import STEP, STL, OBJ or glTF to retain supplied model geometry. Built-in parts use dimensioned visual reference models.</p><p className="mt-2 text-[10px] leading-4 text-slate-500">Exploded and transparent modes inspect the current assembly. Use the overlap warning as a coarse clearance check.</p></div>}
            </div>
          </> : tab === "Electronics" ? <>
            <PanelHeading title="Electronics" eyebrow={`${parts.length} available parts`} />
            <div role="tablist" aria-label="Electronics panels" className="flex h-11 shrink-0 items-center gap-1 border-b border-slate-100 px-4">
              {(["Parts", "Wiring"] as const).map((pane) => <button key={pane} role="tab" aria-selected={electronicsPane === pane} onClick={() => setElectronicsPane(pane)} className={`h-9 rounded-lg px-3 text-sm font-semibold transition ${electronicsPane === pane ? "bg-teal-50 text-teal-800" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"}`}>{pane}</button>)}
            </div>
            {electronicsPane === "Parts" ? <div className="flex h-[calc(100%-106px)] min-h-0 flex-col">
              <div className="shrink-0 space-y-3 border-b border-slate-100 px-4 pb-4">
                <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search boards, sensors, motors" className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none transition focus:border-teal-300 focus:bg-white focus:ring-2 focus:ring-teal-100" /></div>
                <div className="flex items-center gap-2"><label className="sr-only" htmlFor="robot-parts-category">Part category</label><select id="robot-parts-category" value={category} onChange={(event) => setCategory(event.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-teal-400"><option value="all">All components</option><option value="boards">Boards</option><option value="sensors">Sensors</option><option value="actuators">Motors &amp; actuators</option><option value="controllers">Motor and servo drivers</option><option value="power">Power electronics</option><option value="batteries">Batteries</option><option value="displays">Displays</option></select><span className="text-xs tabular-nums text-slate-500">{visibleParts.length} parts</span></div>
                <p className="text-xs leading-5 text-slate-500">Built-in models show measured reference envelopes and modeled details. Select a part to position it on the X/Y/Z axes. Exact board revisions vary by manufacturer.</p>
              </div>
              <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-3">
                <div className="space-y-2">
                  {visibleParts.map((part) => <PartCard key={part.id} part={part} onAdd={() => addPart(part)} />)}
                  {!visibleParts.length && <p className="py-12 text-center text-sm text-slate-500">No parts match that search.</p>}
                </div>
              </div>
              <div className="shrink-0 border-t border-slate-100 p-4"><button onClick={onOpenCircuit} className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-3 text-sm font-semibold text-white transition hover:bg-teal-800"><Cable className="h-4 w-4" />Open circuit &amp; wiring workspace</button></div>
            </div> : <div className="flex h-[calc(100%-106px)] min-h-0 flex-col overflow-y-auto p-4">
              <div className="rounded-2xl border border-teal-100 bg-gradient-to-br from-teal-50 to-white p-4"><span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-teal-700 shadow-sm"><Cable className="h-5 w-5" /></span><h3 className="mt-3 text-sm font-semibold text-slate-900">Pin-to-pin wiring</h3><p className="mt-1 text-xs leading-5 text-slate-600">Place boards and components in Circuit Builder, then connect their labeled pins. Those wires feed the board compiler and supported circuit simulation.</p></div>
              <div className="mt-4 space-y-2 rounded-xl border border-slate-200 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Wire colors</p>
                <WireLegend color="bg-red-500" label="Power" detail="5 V / 3.3 V supply" />
                <WireLegend color="bg-slate-800" label="Ground" detail="Shared circuit reference" />
                <WireLegend color="bg-amber-500" label="Signal" detail="GPIO / sensor data" />
              </div>
              <div className="mt-3 rounded-xl bg-slate-50 p-4 text-xs leading-5 text-slate-600">The colored leads shown on the robot model are assembly details. The actual editable connections live in the circuit workspace.</div>
              <button onClick={onOpenCircuit} className="mt-auto flex min-h-10 items-center justify-center gap-2 rounded-xl bg-teal-700 px-3 py-2 text-sm font-semibold text-white transition hover:bg-teal-800"><Cable className="h-4 w-4" />Open pin wiring editor</button>
            </div>}
          </> : tab === "Simulate" ? <>
            <PanelHeading title="Movement simulation" eyebrow="Twelve servo joints · gait tuning" />
            <div className="h-[calc(100%-65px)] overflow-x-hidden overflow-y-auto px-4 pb-6">
              <div className="rounded-2xl border border-teal-100 bg-gradient-to-br from-teal-50 via-white to-cyan-50 p-4">
                <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold text-slate-900">Robot dog gait preview</p><p className="mt-1 text-xs leading-5 text-slate-600">Change the stride, foot lift and pace; the 3D leg joints and estimated servo angles update together.</p></div><button onClick={() => setRunning((value) => !value)} className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white shadow-sm ${running ? "bg-slate-800" : "bg-orange-500"}`} title={running ? "Pause gait" : "Start gait"}>{running ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}</button></div>
                {hasFullRobotStep && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">Your imported STEP is shown as the main robot. It contains fixed CAD parts, but no ROS/URDF joint axes, so this gait preview cannot articulate the imported legs yet. Define the 12 joint-to-part mappings before treating these angles as physical motion.</p>}
                <label className="mt-4 block text-xs font-semibold text-slate-700">Gait pattern<select value={gait.pattern} onChange={(event) => updateGait({ pattern: event.target.value as DogGaitSettings["pattern"] })} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-teal-400"><option value="Trot">Trot · diagonal pairs</option><option value="Walk">Walk · four-phase sequence</option></select></label>
              </div>

              {project.model === "Robot dog" ? <>
                <div className="mt-4 space-y-4 rounded-2xl border border-slate-200 p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Movement values</h3>
                  <GaitSlider label="Step frequency" value={gait.frequencyHz} min={0.2} max={2.5} step={0.1} unit="Hz" onChange={(frequencyHz) => updateGait({ frequencyHz })} />
                  <GaitSlider label="Stride length" value={gait.strideCm} min={0.5} max={8} step={0.5} unit="cm" onChange={(strideCm) => updateGait({ strideCm })} />
                  <GaitSlider label="Foot lift" value={gait.liftCm} min={0.25} max={4} step={0.25} unit="cm" onChange={(liftCm) => updateGait({ liftCm })} />
                </div>

                <div className="mt-3 rounded-2xl border border-slate-200 p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Servo limits &amp; center</h3>
                  <div className="mt-3 space-y-4">
                    <GaitSlider label="Neutral center" value={gait.servoCenterDeg} min={0} max={180} step={1} unit="°" onChange={(servoCenterDeg) => updateGait({ servoCenterDeg })} />
                    <GaitSlider label="Minimum output" value={gait.servoMinDeg} min={0} max={89} step={1} unit="°" onChange={(servoMinDeg) => updateGait({ servoMinDeg })} />
                    <GaitSlider label="Maximum output" value={gait.servoMaxDeg} min={91} max={180} step={1} unit="°" onChange={(servoMaxDeg) => updateGait({ servoMaxDeg })} />
                  </div>
                </div>

                <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold text-slate-800">Live joint angles</h3><span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-wide ${running ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{running ? "Live" : "Paused"}</span></div>
                  <div className="space-y-2">
                    {DOG_SERVO_CHANNELS.map(({ leg, channels }) => {
                      const reading = servoReadings.find((item) => item.leg === leg);
                      return <div key={leg} className="rounded-xl bg-slate-50 p-3">
                        <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-800">{leg}</span><span className="text-[10px] text-slate-500">PCA9685 ch {channels.join(" · ")}</span></div>
                        <div className="mt-2 grid grid-cols-3 gap-2 text-[10px] text-slate-500"><span>Abd. <b className="block text-xs tabular-nums text-slate-800">{reading?.abduction.toFixed(0) ?? "—"}°</b></span><span>Hip <b className="block text-xs tabular-nums text-slate-800">{reading?.hip.toFixed(0) ?? "—"}°</b></span><span>Knee <b className="block text-xs tabular-nums text-slate-800">{reading?.knee.toFixed(0) ?? "—"}°</b></span></div>
                      </div>;
                    })}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button onClick={exportGaitJson} className="flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"><Download className="h-4 w-4" />Export JSON</button>
                  <button onClick={exportGaitHeader} className="flex min-h-10 items-center justify-center gap-2 rounded-xl bg-teal-700 px-3 text-xs font-semibold text-white transition hover:bg-teal-800"><Download className="h-4 w-4" />Export .h config</button>
                </div>
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-semibold text-amber-900">Preview values need physical calibration</p><p className="mt-1 text-xs leading-5 text-amber-800">This 2-link model previews joint motion; it does not model motor torque, body balance, floor contact or electrical load. Check horn direction, per-servo offsets, linkage limits and power before walking the assembled robot.</p></div>
              </> : <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-5 text-slate-600">The gait controls apply to the Robot dog model. Choose Robot dog in Design to tune its twelve servo joints.</div>}
            </div>
          </> : <>
            <PanelHeading title="Code" eyebrow="Board-specific workflow" />
            <div className="flex h-[calc(100%-65px)] flex-col overflow-x-hidden overflow-y-auto px-4 pb-5">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><div className="flex items-center gap-2 text-sm font-semibold"><Code2 className="h-4 w-4 text-teal-700" />Generated gait configuration</div><p className="mt-1 text-xs leading-5 text-slate-500">This header contains the current gait values and PCA9685 channel map. Export it and include it in your board firmware.</p>
                <pre className="mt-4 max-h-[340px] overflow-auto rounded-xl bg-[#15242d] p-4 text-[11px] leading-5 text-[#c4e5da]"><code>{createPca9685GaitHeader(gait)}</code></pre>
              </div>
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-semibold text-amber-900">Parameters, not complete firmware</p><p className="mt-1 text-xs leading-5 text-amber-800">The online preview does not send pulses to physical servos or execute this as firmware. Use your selected board’s compiler in Circuit Builder for firmware work.</p></div>
              <button onClick={exportGaitHeader} className="mt-3 flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 text-sm font-semibold text-teal-800 transition hover:bg-teal-100"><Download className="h-4 w-4" />Export DogGaitConfig.h</button>
              <div className="mt-4 rounded-xl border border-slate-200 p-3"><p className="text-xs font-semibold text-slate-800">Current assembly</p><p className="mt-1 text-sm text-slate-600">{project.model} · {project.parts.length} added electronics modules</p><p className="mt-2 flex items-center gap-2 text-xs text-slate-500"><Gauge className="h-3.5 w-3.5 text-teal-700" />Preview only · no firmware execution</p></div>
              <a href="/licenses/occt-wasm/NOTICE.md" target="_blank" rel="noreferrer" className="mt-3 text-xs font-medium text-teal-800 underline-offset-2 hover:underline">CAD kernel and open-source notices</a>
              <button onClick={onOpenCircuit} className="mt-auto flex h-10 items-center justify-center gap-2 rounded-xl bg-teal-700 px-3 text-sm font-semibold text-white transition hover:bg-teal-800"><CircuitBoard className="h-4 w-4" />Open Circuit Builder</button>
            </div>
          </>}
        </section>
        <nav aria-label="Design tools" className="flex w-[68px] shrink-0 flex-col items-center gap-2 border-l border-slate-100 bg-slate-50/80 px-2 py-4">
          {([
            ["Design", Layers3], ["Electronics", Cpu], ["Simulate", Gauge], ["Code", Code2],
          ] as const).map(([name, Icon]) => <button key={name} onClick={() => setTab(name)} title={name} aria-label={name} className={`flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-[10px] font-semibold transition ${tab === name ? "bg-white text-teal-800 shadow-sm ring-1 ring-teal-100" : "text-slate-500 hover:bg-white hover:text-slate-800"}`}><Icon className="h-5 w-5" />{name}</button>)}
          <span className="my-2 h-px w-9 bg-slate-200" />
          <button onClick={onOpenCircuit} title="Circuit builder and wiring" aria-label="Circuit builder and wiring" className="flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-[10px] font-semibold text-slate-500 transition hover:bg-white hover:text-teal-800"><Cable className="h-5 w-5" />Circuit</button>
          <div className="mt-auto"><button title="Fit the whole model" aria-label="Fit the whole model" onClick={() => window.dispatchEvent(new CustomEvent("arduino-lab:3d-fit"))} className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm hover:text-teal-800"><LocateFixed className="h-4 w-4" /></button></div>
        </nav>
      </aside>
    </div>
  </div>;
}

function PanelHeading({ title, eyebrow }: { title: string; eyebrow: string }) {
  return <header className="flex h-[65px] shrink-0 items-center justify-between border-b border-slate-200 px-5"><div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-teal-700">{eyebrow}</p><h2 className="mt-0.5 text-base font-semibold text-slate-900">{title}</h2></div><Grid2X2 className="h-4 w-4 text-slate-400" /></header>;
}

function WireLegend({ color, label, detail }: { color: string; label: string; detail: string }) {
  return <div className="flex items-center gap-3 py-1"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${color}`} /><span className="w-14 text-xs font-semibold text-slate-700">{label}</span><span className="min-w-0 truncate text-xs text-slate-500">{detail}</span></div>;
}

function PartCard({ part, onAdd }: { part: PreviewPart; onAdd: () => void }) {
  const Icon = getComponentIcon(part.id) ?? Lightbulb;
  return <button onClick={onAdd} title={`Add ${part.name} to the 3D bench`} className="group flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-teal-300 hover:bg-teal-50/50 hover:shadow-sm">
    <span className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-slate-100 bg-gradient-to-br from-slate-50 to-teal-50 text-teal-700"><Icon className="h-5 w-5" />{part.imagePath && <img src={part.imagePath} alt="" loading="lazy" draggable={false} className="absolute inset-1 h-[calc(100%-0.5rem)] w-[calc(100%-0.5rem)] object-contain drop-shadow-sm" onError={(event) => { event.currentTarget.style.display = "none"; }} />}</span>
    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-800">{part.name}</span><span className="mt-0.5 block truncate text-xs text-slate-500">{part.description}</span><span className="mt-1 block text-[10px] font-semibold uppercase tracking-wide text-teal-700/75">{part.category} · approx. {part.physicalSpec.dimensionsMm.map((value) => Math.round(value)).join("×")} mm</span></span>
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 group-hover:bg-teal-100 group-hover:text-teal-800"><Plus className="h-4 w-4" /></span>
  </button>;
}

function GaitSlider({ label, value, min, max, step, unit, onChange }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  const formatted = Number.isInteger(value) ? value.toString() : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return <label className="block text-xs text-slate-600">
    <span className="mb-1.5 flex items-center justify-between gap-2"><span className="font-medium text-slate-700">{label}</span><span className="tabular-nums font-semibold text-teal-800">{formatted} {unit}</span></span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className="h-2 w-full cursor-pointer accent-teal-700" aria-label={label} />
    <span className="mt-0.5 flex justify-between text-[10px] text-slate-400"><span>{min}{unit}</span><span>{max}{unit}</span></span>
  </label>;
}

function TransformNumberField({ label, value, step, unit, onChange }: {
  label: string;
  value: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  return <label className="mt-2 block text-[10px] font-medium text-slate-600">{label}<div className="mt-1 flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2 focus-within:border-teal-400"><input type="number" value={Number(value.toFixed(2))} step={step} onChange={(event) => onChange(Number(event.target.value))} className="min-w-0 flex-1 bg-transparent text-xs tabular-nums text-slate-800 outline-none" aria-label={label} /><span className="ml-1 text-[10px] text-slate-400">{unit}</span></div></label>;
}
