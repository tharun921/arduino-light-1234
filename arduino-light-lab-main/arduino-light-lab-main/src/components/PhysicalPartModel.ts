import type * as Three from "three";
import type { PhysicalPartSpec } from "@/config/physicalParts";

type T = typeof import("three");
const mm = (value: number) => value / 100;
const mats = (THREE: T) => ({
  metal: new THREE.MeshStandardMaterial({ color: "#b8c2c7", metalness: 0.78, roughness: 0.28 }),
  darkMetal: new THREE.MeshStandardMaterial({ color: "#46545a", metalness: 0.65, roughness: 0.35 }),
  gold: new THREE.MeshStandardMaterial({ color: "#d3ae50", metalness: 0.76, roughness: 0.25 }),
  black: new THREE.MeshStandardMaterial({ color: "#202a30", roughness: 0.52 }),
  white: new THREE.MeshStandardMaterial({ color: "#eceee9", roughness: 0.42 }),
  wireRed: new THREE.MeshStandardMaterial({ color: "#d34137", roughness: 0.68 }),
  wireBlack: new THREE.MeshStandardMaterial({ color: "#232b30", roughness: 0.68 }),
  wireYellow: new THREE.MeshStandardMaterial({ color: "#d7b347", roughness: 0.68 }),
});

function box(THREE: T, parent: Three.Object3D, name: string, sizeMm: [number, number, number], positionMm: [number, number, number], color: string | Three.Material, metalness = 0.18, roughness = 0.48) {
  const material = typeof color === "string" ? new THREE.MeshStandardMaterial({ color, metalness, roughness }) : color;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(mm(sizeMm[0]), mm(sizeMm[1]), mm(sizeMm[2])), material);
  mesh.name = name;
  mesh.position.set(mm(positionMm[0]), mm(positionMm[1]), mm(positionMm[2]));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function verticalCylinder(THREE: T, parent: Three.Object3D, name: string, radiusMm: number, heightMm: number, positionMm: [number, number, number], color: string | Three.Material, segments = 24) {
  const material = typeof color === "string" ? new THREE.MeshStandardMaterial({ color, metalness: 0.25, roughness: 0.42 }) : color;
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(mm(radiusMm), mm(radiusMm), mm(heightMm), segments), material);
  mesh.name = name;
  mesh.position.set(mm(positionMm[0]), mm(positionMm[1]), mm(positionMm[2]));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addWire(THREE: T, parent: Three.Object3D, name: string, pointsMm: [number, number, number][], color: string | Three.Material, radiusMm = 0.65) {
  const curve = new THREE.CatmullRomCurve3(pointsMm.map((point) => new THREE.Vector3(mm(point[0]), mm(point[1]), mm(point[2]))));
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, mm(radiusMm), 6, false), typeof color === "string" ? new THREE.MeshStandardMaterial({ color, roughness: 0.64 }) : color);
  mesh.name = name;
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function addRoundedPrism(THREE: T, parent: Three.Object3D, name: string, widthMm: number, depthMm: number, heightMm: number, color: string, holes: [number, number][] = [], radiusMm = 2, materialOptions: { metalness?: number; roughness?: number } = {}) {
  const shape = new THREE.Shape();
  const hw = mm(widthMm / 2), hd = mm(depthMm / 2), r = mm(Math.min(radiusMm, widthMm / 4, depthMm / 4));
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.absarc(hw - r, -hd + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(hw, hd - r);
  shape.absarc(hw - r, hd - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-hw + r, hd);
  shape.absarc(-hw + r, hd - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-hw, -hd + r);
  shape.absarc(-hw + r, -hd + r, r, Math.PI, Math.PI * 1.5, false);
  holes.forEach(([xMm, zMm]) => {
    const hole = new THREE.Path();
    hole.absarc(mm(xMm), mm(zMm), mm(1.45), 0, Math.PI * 2, true);
    shape.holes.push(hole);
  });
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: mm(heightMm), bevelEnabled: false, curveSegments: 12, steps: 1 });
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, mm(heightMm), 0);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, metalness: materialOptions.metalness ?? 0.04, roughness: materialOptions.roughness ?? 0.62, side: THREE.DoubleSide }));
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addHoleRims(THREE: T, parent: Three.Object3D, holes: [number, number][], boardThicknessMm = 1.6) {
  const material = new THREE.MeshStandardMaterial({ color: "#28363b", metalness: 0.42, roughness: 0.38 });
  holes.forEach(([x, z], index) => {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(mm(1.4), mm(0.28), 5, 14), material);
    rim.name = `Mount hole ${index + 1} metal rim`;
    rim.rotation.x = Math.PI / 2;
    rim.position.set(mm(x), mm(boardThicknessMm) + 0.0004, mm(z));
    parent.add(rim);
  });
}

function addPinHeader(THREE: T, parent: Three.Object3D, name: string, count: number, startMm: [number, number, number], axis: "x" | "z", pitchMm = 2.54) {
  const plastic = new THREE.MeshStandardMaterial({ color: "#22282c", roughness: 0.72 });
  const metal = new THREE.MeshStandardMaterial({ color: "#cfac55", metalness: 0.78, roughness: 0.22 });
  const direction = axis === "x" ? 1 : 0;
  const length = Math.max(1, count) * pitchMm;
  box(THREE, parent, `${name} black insulator`, axis === "x" ? [length, 2.4, 2.5] : [2.5, 2.4, length], startMm, plastic);
  for (let i = 0; i < count; i++) {
    const p: [number, number, number] = axis === "x"
      ? [startMm[0] - length / 2 + pitchMm / 2 + i * pitchMm, startMm[1] + 1.25, startMm[2]]
      : [startMm[0], startMm[1] + 1.25, startMm[2] - length / 2 + pitchMm / 2 + i * pitchMm];
    verticalCylinder(THREE, parent, `${name} pin ${i + 1}`, 0.36, 4.2, p, metal, 8);
  }
  void direction;
}

function addChip(THREE: T, parent: Three.Object3D, label: string, widthMm: number, depthMm: number, atMm: [number, number, number], leadCount = 8, bodyColor = "#252d32") {
  const bodyHeight = 2.2;
  box(THREE, parent, `${label} IC package`, [widthMm, bodyHeight, depthMm], atMm, bodyColor, 0.1, 0.4);
  const sideCount = Math.ceil(leadCount / 2);
  for (let i = 0; i < sideCount; i++) {
    const offset = (i - (sideCount - 1) / 2) * Math.min(2.54, depthMm / Math.max(2, sideCount));
    box(THREE, parent, `${label} gull-wing lead`, [0.9, 0.35, 0.48], [atMm[0] - widthMm / 2 - 0.4, atMm[1] - 0.5, atMm[2] + offset], "#c8a957", 0.72, 0.26);
    box(THREE, parent, `${label} gull-wing lead`, [0.9, 0.35, 0.48], [atMm[0] + widthMm / 2 + 0.4, atMm[1] - 0.5, atMm[2] + offset], "#c8a957", 0.72, 0.26);
  }
}

function addBoard(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  const [width, depth] = spec.dimensionsMm;
  const holes = spec.mountingHolesMm ?? [[-width / 2 + 3, -depth / 2 + 3], [width / 2 - 3, -depth / 2 + 3], [-width / 2 + 3, depth / 2 - 3], [width / 2 - 3, depth / 2 - 3]] as [number, number][];
  const boardColor = spec.pcbColor ?? "#197b52";
  addRoundedPrism(THREE, root, `${spec.name} FR-4 PCB`, width, depth, 1.6, boardColor, holes, 1.7);
  addHoleRims(THREE, root, holes);
  holes.forEach(([x, z], index) => verticalCylinder(THREE, root, `PCB mounting-hole clearance ${index + 1}`, 1.1, 0.05, [x, 1.64, z], "#d8d4c9", 12));
  box(THREE, root, "Microcontroller or module IC", [Math.min(13, width * 0.35), 2.7, Math.min(11, depth * 0.34)], [0, 3.0, 0], "#202b31", 0.15, 0.45);
  addChip(THREE, root, spec.chipLabel ?? spec.name, Math.min(9, width * 0.24), Math.min(7, depth * 0.22), [0, 4.5, -depth * 0.12], 12);
  addPinHeader(THREE, root, `${spec.name} header row A`, Math.min(20, Math.max(4, Math.round((depth - 8) / 2.54))), [-width / 2 + 2.5, 1.9, -depth / 2 + 4], "z");
  addPinHeader(THREE, root, `${spec.name} header row B`, Math.min(20, Math.max(4, Math.round((depth - 8) / 2.54))), [width / 2 - 2.5, 1.9, depth / 2 - 4], "z");
  const usbSize = spec.id.includes("uno") ? [12, 10, 12] as [number, number, number] : [9, 6, 7] as [number, number, number];
  box(THREE, root, spec.id.includes("uno") ? "USB-B metal receptacle" : "USB connector shield", usbSize, [-width / 2 + usbSize[0] / 2 + 2, 6, 0], "#aab6bb", 0.75, 0.25);
  const buttonSide = spec.id.includes("stm32") ? width * 0.34 : -width * 0.34;
  verticalCylinder(THREE, root, "Reset tact switch cap", 2.1, 2.5, [buttonSide, 3, 0], "#32444b", 16);
  if (spec.category === "controllers" || spec.category === "power") {
    verticalCylinder(THREE, root, "Electrolytic input capacitor", 3.1, 8.5, [-width * 0.23, 6.2, -depth * 0.25], "#273948", 18);
    verticalCylinder(THREE, root, "Electrolytic output capacitor", 3.1, 8.5, [width * 0.23, 6.2, -depth * 0.25], "#273948", 18);
    verticalCylinder(THREE, root, "Power inductor", 4.0, 5.5, [0, 4.4, depth * 0.24], "#c79e54", 16);
    box(THREE, root, "Screw terminal green housing", [Math.min(12, width * 0.35), 7, 8], [-width * 0.28, 5.1, depth * 0.36], "#16834c");
    box(THREE, root, "Screw terminal green housing", [Math.min(12, width * 0.35), 7, 8], [width * 0.28, 5.1, depth * 0.36], "#16834c");
    if (spec.id.includes("l298") || spec.id.includes("bts7960")) {
      for (let fin = 0; fin < 7; fin++) box(THREE, root, "Aluminium heat-sink fin", [1.4, 14, 10], [-8 + fin * 2.7, 14, 0], "#aeb9bc", 0.82, 0.24);
    }
  }
  if (spec.id === "hc-sr04") {
    for (const x of [-12, 12]) {
      verticalCylinder(THREE, root, "Ultrasonic transducer metal can", 8.1, 2.8, [x, 3.1, -2], "#aab7bb", 32);
      verticalCylinder(THREE, root, "Ultrasonic transducer ceramic face", 6.2, 0.6, [x, 4.8, -2], "#d5dddc", 28);
      verticalCylinder(THREE, root, "Ultrasonic transducer dark center", 2.2, 0.45, [x, 5.3, -2], "#6d7e82", 20);
    }
  } else if (spec.id === "gps-neo6m") {
    addRoundedPrism(THREE, root, "GPS ceramic patch antenna", 18, 18, 3.4, "#d6cba6", [], 1.5);
    box(THREE, root, "GPS RF shield", [7, 3, 7], [width * 0.3, 3.1, 0], "#aeb9bd", 0.7, 0.3);
  } else if (spec.id === "mpu6050") {
    addChip(THREE, root, "MPU-6050 sensor package", 4, 4, [0, 4.2, 0], 8);
  } else if (spec.id.includes("oled") || spec.id.includes("tft")) {
    addRoundedPrism(THREE, root, "Display glass window", width - 8, depth - 8, 0.6, "#172c35", [], 0.8, { metalness: 0.1, roughness: 0.18 });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(mm(width - 12), mm(depth - 12)), new THREE.MeshStandardMaterial({ color: "#183c48", emissive: "#061a25", emissiveIntensity: 0.48, roughness: 0.2 }));
    screen.name = "Display active area";
    screen.rotation.x = -Math.PI / 2;
    screen.position.y = mm(2.4);
    root.add(screen);
  }
  return root;
}

function makeServo(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  const metal = mats(THREE);
  const [width, depth, fullHeight] = spec.dimensionsMm;
  const standard = spec.modelKind === "servo-standard";
  const bodyWidth = standard ? width - 5 : width - 3.5;
  const bodyDepth = depth - 1;
  const bodyHeight = fullHeight - (standard ? 9 : 7);
  const isMetalGear = spec.id !== "servo-sg90";
  const bodyColor = standard ? "#282d32" : "#1e6da5";
  addRoundedPrism(THREE, root, "Molded servo case lower shell", bodyWidth, bodyDepth, bodyHeight * 0.52, bodyColor, [], 2.1);
  const seam = box(THREE, root, "Servo case split seam", [bodyWidth - 0.7, 0.55, bodyDepth - 0.7], [0, mm(bodyHeight * 0.52), 0], isMetalGear ? "#343b40" : "#3984b8", 0.12, 0.56);
  seam.position.y = mm(bodyHeight * 0.52);
  addRoundedPrism(THREE, root, "Servo case upper shell", bodyWidth, bodyDepth, bodyHeight * 0.48, isMetalGear ? "#30363a" : "#277bb5", [], 2.0);
  const earWidth = standard ? width : width - 0.5;
  const earDepth = standard ? 7 : 5.3;
  for (const side of [-1, 1]) {
    box(THREE, root, "Servo mounting ear", [earWidth, 2.6, earDepth], [0, mm(bodyHeight * 0.37), side * (bodyDepth / 2 + earDepth / 2 - 0.4)], bodyColor);
    const hole = new THREE.Mesh(new THREE.TorusGeometry(mm(1.5), mm(0.36), 6, 14), metal.darkMetal);
    hole.name = "Servo mounting screw hole";
    hole.rotation.x = Math.PI / 2;
    hole.position.set(mm(side * (width / 2 - 3.5)), mm(bodyHeight * 0.37 + 1.5), side * (bodyDepth / 2 + earDepth / 2 - 0.4));
    root.add(hole);
  }
  verticalCylinder(THREE, root, "Servo output spline collar", standard ? 4.7 : 3.4, 2.4, [0, fullHeight - 5.6, 0], isMetalGear ? "#b2bdc0" : "#ebe9dd", 24);
  verticalCylinder(THREE, root, "Servo output spline", standard ? 3.2 : 2.3, 3, [0, fullHeight - 3.2, 0], "#dad9d0", 18);
  const hornColor = isMetalGear ? "#e6e7df" : "#f0eee4";
  box(THREE, root, "Servo cross horn long arm", [standard ? 24 : 18, 1.7, 3.4], [0, fullHeight - 1.8, 0], hornColor);
  box(THREE, root, "Servo cross horn short arm", [3.2, 1.7, standard ? 16 : 12], [0, fullHeight - 1.8, 0], hornColor);
  for (let i = -2; i <= 2; i++) verticalCylinder(THREE, root, "Servo horn linkage eyelet", 0.7, 0.5, [mm(i * (standard ? 4 : 3.2)), fullHeight - 0.8, 0], metal.darkMetal, 9);
  for (let i = 0; i < 4; i++) {
    const sx = i % 2 ? 1 : -1, sz = i < 2 ? -1 : 1;
    verticalCylinder(THREE, root, "Servo case self-tapping screw", 0.85, 1.2, [sx * (bodyWidth / 2 - 2.2), bodyHeight * 0.72, sz * (bodyDepth / 2 - 2)], metal.metal, 10);
  }
  const backX = -width / 2 - 2;
  addWire(THREE, root, "Servo PWM lead", [[backX, 5, 0], [backX - 3, 3, -1], [backX - 7, 1.8, -1]], "#ed914d", 0.58);
  addWire(THREE, root, "Servo supply lead", [[backX, 4.5, 0.6], [backX - 3, 2.7, 0.8], [backX - 7, 1.6, 0.8]], metal.wireRed, 0.58);
  addWire(THREE, root, "Servo ground lead", [[backX, 4, 1.2], [backX - 3, 2.3, 2], [backX - 7, 1.4, 2]], metal.wireBlack, 0.58);
}

function makeMotor(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  const [width, depth, height] = spec.dimensionsMm;
  const centerY = height / 2;
  const radius = Math.min(width, depth) * 0.44;
  const can = verticalCylinder(THREE, root, "Drawn steel motor can", radius, height * 0.72, [0, centerY + 1, 0], "#a9b5ba", 28);
  can.rotation.z = Math.PI / 2;
  const canEnd = verticalCylinder(THREE, root, "Motor end bell", radius * 0.94, 2.8, [height * 0.34, centerY + 1, 0], "#9aa8ad", 28);
  canEnd.rotation.z = Math.PI / 2;
  const shaft = verticalCylinder(THREE, root, "Precision output shaft", Math.max(1.2, radius * 0.13), 11, [height * 0.5 + 5, centerY + 1, 0], "#d0d7d8", 14);
  shaft.rotation.z = Math.PI / 2;
  if (spec.modelKind === "motor-geared") {
    addRoundedPrism(THREE, root, "N20 gearbox cover", 15, 12, 13, "#cf9b4f", [], 1.2, { metalness: 0.6, roughness: 0.32 });
    box(THREE, root, "Gearbox seam", [1, 12, 10], [6.8, 6.5, 0], "#b57f3e", 0.7, 0.3);
    box(THREE, root, "Motor solder terminal", [2, 2, 5], [-height * 0.34, 4, -3], "#cfaa57", 0.74, 0.25);
    box(THREE, root, "Motor solder terminal", [2, 2, 5], [-height * 0.34, 4, 3], "#cfaa57", 0.74, 0.25);
  } else if (spec.id === "stepper-motor") {
    addRoundedPrism(THREE, root, "28BYJ-48 stator housing", 28, 24, 12, "#b8c5c6", [], 3, { metalness: 0.62, roughness: 0.34 });
    verticalCylinder(THREE, root, "Stepper center hub", 5.7, 3, [0, 13, 0], "#78888d", 20);
    box(THREE, root, "ULN2003 connector plug", [8, 3, 7], [-8, 6, 7], "#252e31");
  }
  if (spec.modelKind === "motor-bldc") {
    verticalCylinder(THREE, root, "Brushless stator core", radius * 0.76, 9, [0, height * 0.67, 0], "#bd9d5b", 24);
    verticalCylinder(THREE, root, "Brushless bell rotor", radius, 3.6, [0, height * 0.81, 0], "#cf7445", 28);
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      verticalCylinder(THREE, root, "Outrunner cooling slot", 0.35, 2, [Math.cos(angle) * radius * 0.82, height * 0.84, Math.sin(angle) * radius * 0.82], "#713d2e", 7);
    }
    addWire(THREE, root, "BLDC phase lead A", [[-width / 2, 3, -3], [-width / 2 - 5, 1.5, -4], [-width / 2 - 10, 1.2, -4]], "#e2bd42");
    addWire(THREE, root, "BLDC phase lead B", [[-width / 2, 3, 0], [-width / 2 - 5, 1.5, 0], [-width / 2 - 10, 1.2, 0]], "#222a2e");
    addWire(THREE, root, "BLDC phase lead C", [[-width / 2, 3, 3], [-width / 2 - 5, 1.5, 4], [-width / 2 - 10, 1.2, 4]], "#d2473c");
  }
  if (spec.modelKind === "motor-dc") {
    box(THREE, root, "DC motor terminal tab", [2.2, 3.5, 3], [-height * 0.34, 3.8, -3], "#c7aa5c", 0.78, 0.28);
    box(THREE, root, "DC motor terminal tab", [2.2, 3.5, 3], [-height * 0.34, 3.8, 3], "#c7aa5c", 0.78, 0.28);
  }
}

function makeNema17(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  const [width, depth, length] = spec.dimensionsMm;
  const centerY = width / 2;
  box(THREE, root, "NEMA 17 laminated steel stator", [length, width, depth], [-length / 2 + width / 2, centerY, 0], "#30383e", 0.55, 0.42);
  box(THREE, root, "NEMA 17 front mounting plate", [2.5, width, depth], [1.2, centerY, 0], "#727e82", 0.7, 0.3);
  box(THREE, root, "NEMA 17 raised front boss", [3.5, 22, 22], [3.5, centerY, 0], "#929da0", 0.72, 0.27);
  const shaft = verticalCylinder(THREE, root, "NEMA 17 D-flat output shaft", 2.5, 22, [16, centerY, 0], "#c5cdcf", 18);
  shaft.rotation.z = Math.PI / 2;
  const holes = spec.mountingHolesMm ?? [[-15.5, -15.5], [15.5, -15.5], [-15.5, 15.5], [15.5, 15.5]];
  holes.forEach(([y, z], index) => {
    const hole = new THREE.Mesh(new THREE.TorusGeometry(mm(2.1), mm(0.48), 6, 16), new THREE.MeshStandardMaterial({ color: "#242a2e", metalness: 0.55, roughness: 0.35 }));
    hole.name = `NEMA17 M3 mounting hole ${index + 1}`;
    hole.rotation.y = Math.PI / 2;
    hole.position.set(mm(2.7), mm(centerY + y), mm(z));
    root.add(hole);
  });
  for (const side of [-1, 1]) box(THREE, root, "NEMA17 rear connector", [7, 5, 5], [-length + 3, centerY + side * 12, 0], "#282e32");
}

function makeBattery(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  const [width, depth, length] = spec.dimensionsMm;
  const count = spec.modelKind === "battery-cell" ? 1 : Math.max(2, Math.min(4, Math.round(width / 19)));
  const gap = 1.4;
  if (spec.modelKind === "battery-cell") {
    const wrapper = verticalCylinder(THREE, root, "18650 steel can and insulating sleeve", width / 2, length - 3, [0, length / 2, 0], "#273943", 32);
    wrapper.material = new THREE.MeshPhysicalMaterial({ color: "#263b48", roughness: 0.32, metalness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.22 });
    verticalCylinder(THREE, root, "Cell positive insulating gasket", width * 0.35, 1.3, [0, length - 2.1, 0], "#151d22", 24);
    verticalCylinder(THREE, root, "Cell positive terminal button", width * 0.22, 1.8, [0, length - 0.6, 0], "#c1c8c8", 22);
    verticalCylinder(THREE, root, "Cell negative base rim", width * 0.42, 1.2, [0, 1, 0], "#a7b1b4", 26);
  } else if (spec.modelKind === "battery-lipo") {
    addRoundedPrism(THREE, root, "Heat-sealed LiPo foil pouch", width, depth, length, "#b7b9b5", [], 3, { metalness: 0.36, roughness: 0.26 });
    box(THREE, root, "LiPo label panel", [width * 0.68, 0.35, length * 0.58], [0, length * 0.55, 0], "#303d45");
    for (let i = 0; i < 3; i++) addWire(THREE, root, `LiPo balance lead ${i + 1}`, [[-width / 2, 3, depth * 0.2], [-width / 2 - 5, 2, depth * 0.28 + i], [-width / 2 - 11, 1.8, depth * 0.3 + i * 1.3]], i === 0 ? "#c43d36" : "#d3bb55", 0.48);
  } else {
    for (let i = 0; i < count; i++) {
      const z = (i - (count - 1) / 2) * (depth / count + gap);
      const cell = verticalCylinder(THREE, root, "Series-connected 18650 cell", Math.min(depth / 2.1, 9.1), length, [0, length / 2, z], "#253b49", 28);
      cell.material = new THREE.MeshPhysicalMaterial({ color: "#263e4b", roughness: 0.34, metalness: 0.24, clearcoat: 0.55 });
      verticalCylinder(THREE, root, "Cell top terminal", 3.5, 2, [0, length + 1, z], "#b6c0c1", 20);
    }
    addRoundedPrism(THREE, root, "Battery pack heat-shrink sleeve", width, depth, length, "#20272c", [], 4, { metalness: 0.08, roughness: 0.58 });
    for (let i = 0; i < count; i++) {
      const z = (i - (count - 1) / 2) * (depth / count + gap);
      verticalCylinder(THREE, root, "Battery sleeve inspection seam", Math.min(depth / 2.1, 9.2), 0.35, [0, length * 0.5, z], "#39464b", 28);
    }
    addWire(THREE, root, "Pack positive lead", [[0, length, depth / 2 - 2], [3, length + 4, depth / 2 + 2], [8, length + 5, depth / 2 + 4]], "#d74139");
    addWire(THREE, root, "Pack negative lead", [[0, length, depth / 2], [3, length + 3, depth / 2 + 5], [8, length + 3, depth / 2 + 8]], "#20272d");
  }
}

function makeDiscrete(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  const colors: Record<string, string> = { "led-red": "#e84245", "led-yellow": "#e9bd35", "led-green": "#42bd71", "led-blue": "#4585ed", "rgb-led": "#d735b0" };
  if (spec.modelKind === "led") {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(mm(spec.dimensionsMm[2] * 0.46), 24, 18, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: colors[spec.id] ?? "#e4494e", roughness: 0.16, transmission: 0.12, clearcoat: 0.9 }));
    dome.name = "Epoxy LED lens";
    dome.position.y = mm(spec.dimensionsMm[2] * 0.53);
    root.add(dome);
    verticalCylinder(THREE, root, "LED molded rim", 2.3, 1.2, [0, 3.6, 0], "#bdc5c4", 18);
    for (const x of [-1.4, 1.4]) {
      const lead = verticalCylinder(THREE, root, "LED tinned lead", 0.35, 14, [x, -6.5, 0], "#9da8aa", 8);
      lead.rotation.z = Math.PI;
    }
  } else if (spec.modelKind === "resistor") {
    const color = spec.id.includes("220") ? "#d6a56a" : spec.id.includes("1k") ? "#bd8c52" : "#d2c78c";
    verticalCylinder(THREE, root, "Axial carbon-film resistor body", 1.2, 6.3, [0, 3, 0], color, 18);
    const bandColors = spec.id.includes("220") ? ["#6b3d25", "#b53025", "#7e3025", "#d5b34c"] : spec.id.includes("1k") ? ["#79372a", "#493126", "#d5b74a", "#d5b74a"] : ["#a84927", "#b52c1f", "#d8b54e", "#d6d6ca"];
    bandColors.forEach((shade, i) => {
      const band = verticalCylinder(THREE, root, "Resistor color code band", 1.25, 0.42, [0, 0.8 + i * 1.1, 0], shade, 16);
      band.rotation.z = Math.PI / 2;
    });
    for (const side of [-1, 1]) {
      const lead = verticalCylinder(THREE, root, "Axial resistor tinned lead", 0.32, 12, [side * 8.7, 1.5, 0], "#aeb9bb", 8);
      lead.rotation.z = Math.PI / 2;
    }
  } else if (spec.modelKind === "capacitor") {
    verticalCylinder(THREE, root, "Electrolytic capacitor aluminium can", 2.5, 10, [0, 5, 0], "#c1c9c8", 24);
    box(THREE, root, "Capacitor polarity stripe", [0.55, 8.5, 0.3], [-1.5, 5, 0], "#ebeee9");
    verticalCylinder(THREE, root, "Capacitor scored vent cross", 1.4, 0.18, [0, 10.1, 0], "#778286", 12);
    for (const x of [-1.1, 1.1]) verticalCylinder(THREE, root, "Capacitor radial lead", 0.28, 8, [x, -3.5, 0], "#9ba5a7", 8);
  } else if (spec.modelKind === "transistor") {
    const can = new THREE.Mesh(new THREE.SphereGeometry(mm(4.5), 24, 18, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#232a2e", roughness: 0.48 }));
    can.name = "TO-92 epoxy transistor package";
    can.position.y = mm(4);
    root.add(can);
    box(THREE, root, "Transistor flat face", [8, 3.7, 0.6], [0, 3.7, 1.1], "#202629");
    for (let i = -1; i <= 1; i++) verticalCylinder(THREE, root, "TO-92 tinned pin", 0.35, 13, [i * 2.54, -6, 0], "#aeb7b8", 8);
  }
}

function makeDisplay(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  if (spec.modelKind === "display-lcd") {
    addBoard(THREE, root, { ...spec, category: "boards", pcbColor: "#176c50" });
    addRoundedPrism(THREE, root, "LCD black bezel", spec.dimensionsMm[0] - 12, spec.dimensionsMm[1] - 8, 3, "#20292e", [], 1);
    addRoundedPrism(THREE, root, "LCD green glass window", spec.dimensionsMm[0] - 18, spec.dimensionsMm[1] - 14, 0.6, "#758b50", [], 0.6, { roughness: 0.2 });
    for (let row = 0; row < 2; row++) for (let col = 0; col < 8; col++) box(THREE, root, "LCD character pixel glyph", [2.1, 0.16, 2.8], [-25 + col * 7, 5.4, -3.2 + row * 6.2], "#c0cb75", 0, 0.35);
  } else if (spec.modelKind === "display-oled") {
    addBoard(THREE, root, { ...spec, category: "boards" });
    addRoundedPrism(THREE, root, "OLED dark glass panel", spec.dimensionsMm[0] - 5, spec.dimensionsMm[1] - 5, 1.2, "#121d23", [], 1, { roughness: 0.16 });
    for (let row = 0; row < 9; row++) for (let col = 0; col < 12; col++) {
      const pixel = new THREE.Mesh(new THREE.CircleGeometry(mm(0.32), 6), new THREE.MeshBasicMaterial({ color: "#92d4dc" }));
      pixel.name = "OLED pixel element";
      pixel.rotation.x = -Math.PI / 2;
      pixel.position.set(mm(-7 + col * 1.2), mm(3.2), mm(-7 + row * 1.5));
      root.add(pixel);
    }
  } else {
    const [width, depth] = spec.dimensionsMm;
    addRoundedPrism(THREE, root, "Seven-segment black epoxy face", width, depth, 6, "#171e23", [], 1.2, { roughness: 0.28 });
    const digitCount = spec.id.includes("4digit") ? 4 : spec.id.includes("2digit") ? 2 : 1;
    const segmentMaterial = new THREE.MeshStandardMaterial({ color: "#bd3435", emissive: "#7b1113", emissiveIntensity: 0.18, roughness: 0.28 });
    for (let digit = 0; digit < digitCount; digit++) {
      const cx = (digit - (digitCount - 1) / 2) * (width / digitCount);
      for (let segment = 0; segment < 7; segment++) {
        const horizontal = segment === 0 || segment === 3 || segment === 6;
        const x = horizontal ? cx : cx + (segment % 3 === 1 ? -width / digitCount * 0.3 : width / digitCount * 0.3);
        const z = segment === 0 ? -depth * 0.3 : segment === 3 ? depth * 0.3 : segment === 6 ? 0 : (segment < 3 ? -depth * 0.15 : depth * 0.15);
        box(THREE, root, `Digit ${digit + 1} LED segment ${segment + 1}`, horizontal ? [width / digitCount * 0.53, 0.7, 1.1] : [0.8, 0.7, depth * 0.3], [x, 6.7, z], segmentMaterial);
      }
      if (spec.id.includes("matrix")) break;
    }
    if (spec.id.includes("matrix")) for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) verticalCylinder(THREE, root, "8×8 red LED matrix lens", 0.9, 0.8, [-width * 0.36 + col * 3, 6.6, -depth * 0.36 + row * 3], "#bd3235", 8);
  }
}

function makeProbe(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  if (spec.id === "soil-moisture") {
    addBoard(THREE, root, { ...spec, category: "boards", pcbColor: "#168254" });
    for (const x of [-7, 7]) {
      box(THREE, root, "Soil probe stainless fork tine", [2.5, 43, 1.4], [x, 23, 0], "#9ca8aa", 0.78, 0.26);
      box(THREE, root, "Soil probe sharpened tip", [2.4, 5, 1.3], [x, 47, 0], "#6e7b7f", 0.78, 0.3);
    }
  } else if (spec.id === "turbidity-probe") {
    verticalCylinder(THREE, root, "Turbidity probe clear acrylic barrel", 8, 85, [0, 47, 0], "#d3dfe0", 24);
    verticalCylinder(THREE, root, "Optical sensor emitter collar", 7, 7, [0, 23, 0], "#1c343d", 20);
    verticalCylinder(THREE, root, "Optical receiver collar", 7, 7, [0, 70, 0], "#1c343d", 20);
    verticalCylinder(THREE, root, "Probe cable gland", 4, 13, [0, 95, 0], "#323c40", 16);
  } else {
    verticalCylinder(THREE, root, "Water chamber glass tube", spec.dimensionsMm[0] / 2, spec.dimensionsMm[2], [0, spec.dimensionsMm[2] / 2, 0], "#b9dbdd", 28);
    verticalCylinder(THREE, root, "Chamber bottom fitting", spec.dimensionsMm[0] / 2 + 1, 4, [0, 2, 0], "#29383e", 24);
    verticalCylinder(THREE, root, "Chamber top cap", spec.dimensionsMm[0] / 2 + 1, 4, [0, spec.dimensionsMm[2] - 2, 0], "#29383e", 24);
    const liquid = new THREE.Mesh(new THREE.CylinderGeometry(mm(spec.dimensionsMm[0] * 0.39), mm(spec.dimensionsMm[0] * 0.39), mm(spec.dimensionsMm[2] * 0.52), 24), new THREE.MeshPhysicalMaterial({ color: "#7cc6c6", transparent: true, opacity: 0.62, roughness: 0.1, transmission: 0.6 }));
    liquid.name = "Test water volume";
    liquid.position.y = mm(spec.dimensionsMm[2] * 0.32);
    root.add(liquid);
  }
}

function makeServoDriver(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  if (spec.id === "pca9685-16ch") {
    const [width, length] = spec.dimensionsMm;
    const holes = spec.mountingHolesMm ?? [[-9.5, -28], [9.5, -28], [-9.5, 28], [9.5, 28]];
    addRoundedPrism(THREE, root, "PCA9685 FR-4 servo controller breakout", width, length, 1.6, spec.pcbColor ?? "#187b55", holes, 1.6);
    addHoleRims(THREE, root, holes);
    addChip(THREE, root, "PCA9685 PWM controller", 8, 5, [0, 3.3, 3], 28);
    addChip(THREE, root, "I2C address and oscillator circuit", 5, 4, [0, 2.8, -9], 8);
    for (let channel = 0; channel < 16; channel++) {
      const z = -19.05 + channel * 2.54;
      addPinHeader(THREE, root, `PCA9685 output ${channel} three-pin servo header`, 3, [0, 2.1, z], "x", 2.54);
    }
    addPinHeader(THREE, root, "PCA9685 VCC GND SCL SDA OE logic header", 5, [0, 2.1, -29], "x", 2.54);
    box(THREE, root, "PCA9685 servo power terminal block", [10, 6.5, 7], [0, 4.8, 28], "#16834c", 0.08, 0.72);
    for (const x of [-2.5, 2.5]) verticalCylinder(THREE, root, "PCA9685 power terminal screw", 1.15, 1.1, [x, 8.4, 28], "#c8c9bc", 12);
    for (let pad = 0; pad < 6; pad++) {
      const x = -6 + (pad % 3) * 3;
      const z = pad < 3 ? -14 : -10;
      box(THREE, root, "PCA9685 I2C address solder jumper", [2, 0.25, 1.6], [x, 2.0, z], "#d3b663", 0.68, 0.26);
    }
    for (const z of [-16, 12]) verticalCylinder(THREE, root, "PCA9685 decoupling capacitor", 2.1, 4.5, [8, 3.7, z], "#303b42", 16);
    return root;
  }
  addBoard(THREE, root, spec);
  if (spec.id === "driver-a4988" || spec.id === "driver-drv8825") {
    const heat = box(THREE, root, "Stepper driver extruded aluminium heat sink", [9, 8, 9], [0, 8, 0], "#aab4b7", 0.76, 0.27);
    for (let i = 0; i < 4; i++) box(THREE, root, "Stepper driver heatsink rib", [1, 5, 9], [-4 + i * 2.6, 14, 0], "#c0c8c9", 0.8, 0.25);
    heat.name = "Stepper driver thermal pad base";
  }
}

function makePowerModule(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  addBoard(THREE, root, spec);
  verticalCylinder(THREE, root, "Switching regulator inductor", 4.3, 5.8, [-spec.dimensionsMm[0] * 0.26, 5, -spec.dimensionsMm[1] * 0.15], "#bd9651", 18);
  for (let i = 0; i < 2; i++) {
    const x = (i ? 1 : -1) * spec.dimensionsMm[0] * 0.28;
    verticalCylinder(THREE, root, "Aluminium electrolytic capacitor sleeve", 2.8, 8.5, [x, 6.3, spec.dimensionsMm[1] * 0.15], i ? "#263f4e" : "#37444b", 18);
    verticalCylinder(THREE, root, "Capacitor stamped vent", 1.2, 0.2, [x, 10.7, spec.dimensionsMm[1] * 0.15], "#a9b4b4", 14);
  }
  verticalCylinder(THREE, root, "Regulator trimmer potentiometer", 3.5, 5, [spec.dimensionsMm[0] * 0.28, 4.2, -spec.dimensionsMm[1] * 0.12], "#303b40", 18);
  verticalCylinder(THREE, root, "Trimmer brass adjustment screw", 1.2, 1.2, [spec.dimensionsMm[0] * 0.28, 7.3, -spec.dimensionsMm[1] * 0.12], "#c3a55a", 12);
}

function makeSwitchRelay(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  if (spec.modelKind === "relay-board") {
    addBoard(THREE, root, spec);
    addRoundedPrism(THREE, root, "Blue relay molded case", 19, 15, 15, "#2856ae", [], 1.4);
    box(THREE, root, "Relay marking label", [12, 0.25, 8], [0, 16.2, 0], "#dce6ec", 0, 0.68);
    for (let i = 0; i < 3; i++) {
      box(THREE, root, "Relay screw terminal housing", [7, 6, 7], [-spec.dimensionsMm[0] * 0.35 + i * 6.5, 5, spec.dimensionsMm[1] * 0.32], "#16804c");
      verticalCylinder(THREE, root, "Relay terminal screw", 1.2, 1.4, [-spec.dimensionsMm[0] * 0.35 + i * 6.5, 8.2, spec.dimensionsMm[1] * 0.32], "#c8c9bc", 12);
    }
  } else if (spec.modelKind === "switch") {
    addRoundedPrism(THREE, root, "Rocker switch housing", spec.dimensionsMm[0], spec.dimensionsMm[2] * 0.64, spec.dimensionsMm[1], "#242b30", [], 2.1);
    addRoundedPrism(THREE, root, "Rocker switch actuator", spec.dimensionsMm[0] - 5, spec.dimensionsMm[2] * 0.5, spec.dimensionsMm[1] * 0.72, "#303d42", [], 2.8);
    box(THREE, root, "Rocker switch I marking", [1, 0.3, 4], [0, spec.dimensionsMm[1] * 0.74, 0], "#dfe4df", 0, 0.5);
  } else {
    addRoundedPrism(THREE, root, "Automotive fuse plastic body", spec.dimensionsMm[0], spec.dimensionsMm[1], spec.dimensionsMm[2] * 0.5, "#d34843", [], 3);
    box(THREE, root, "Fuse transparent viewing window", [spec.dimensionsMm[0] * 0.74, 0.6, spec.dimensionsMm[1] * 0.66], [0, spec.dimensionsMm[2] * 0.53, 0], "#d5e2df", 0.2, 0.15);
    box(THREE, root, "Blade fuse terminal", [5, 0.5, 3], [-spec.dimensionsMm[0] * 0.28, 0.2, 0], "#aeb7b8", 0.8, 0.22);
    box(THREE, root, "Blade fuse terminal", [5, 0.5, 3], [spec.dimensionsMm[0] * 0.28, 0.2, 0], "#aeb7b8", 0.8, 0.22);
  }
}

function makeDisplaySensor(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  addBoard(THREE, root, spec);
  if (spec.modelKind === "sensor-dome") {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(mm(18), 32, 24, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: "#d5dbd5", roughness: 0.2, transmission: 0.36, thickness: 0.6, clearcoat: 0.9 }));
    dome.name = "PIR Fresnel lens dome";
    dome.scale.set(1, 0.67, 1);
    dome.position.set(0, mm(25), 0);
    root.add(dome);
    for (let row = 0; row < 5; row++) for (let col = 0; col < 7; col++) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(mm(1.7), mm(0.15), mm(1.1)), new THREE.MeshStandardMaterial({ color: "#f2f2eb", roughness: 0.2 }));
      stripe.name = "Fresnel lens segment";
      stripe.position.set(mm(-8 + col * 2.7), mm(27 + Math.sin((col / 6) * Math.PI) * 1.2), mm(-7 + row * 3));
      root.add(stripe);
    }
  } else if (spec.modelKind === "sensor-can") {
    const [width, depth, height] = spec.dimensionsMm;
    const can = verticalCylinder(THREE, root, spec.id === "ldr" ? "Photoresistor package" : "MQ gas sensor metal mesh can", Math.min(width, depth) * 0.42, height * 0.65, [0, height * 0.55, 0], spec.id === "ldr" ? "#d1a347" : "#abb6b8", 28);
    if (spec.id === "MQ2") {
      for (let ring = 0; ring < 8; ring++) {
        const meshRing = new THREE.Mesh(new THREE.TorusGeometry(mm(width * 0.37), mm(0.42), 5, 24), new THREE.MeshStandardMaterial({ color: "#798588", metalness: 0.72, roughness: 0.32 }));
        meshRing.name = "Gas sensor protective mesh ring";
        meshRing.rotation.x = Math.PI / 2;
        meshRing.position.y = mm(8 + ring * 1.8);
        root.add(meshRing);
      }
    }
    if (spec.id === "ldr") for (const x of [-1.4, 1.4]) verticalCylinder(THREE, root, "Photoresistor wire lead", 0.32, 16, [x, -7, 0], "#9ca6a8", 8);
    void can;
  } else if (spec.id === "dht11" || spec.id === "dht22") {
    addRoundedPrism(THREE, root, "Ventilated humidity sensor shell", 15, 13, 8, spec.id === "dht11" ? "#e7e8df" : "#f0f0e8", [], 1.8);
    for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
      box(THREE, root, "Sensor air intake vent slot", [1.2, 0.3, 1.1], [-4.5 + col * 3, 8.3, -4 + row * 2.6], "#adb5b3", 0.05, 0.68);
    }
  } else if (spec.id === "hc05" || spec.id === "esp8266" || spec.id === "nrf24l01" || spec.id === "rfid-rc522") {
    addChip(THREE, root, spec.chipLabel ?? spec.name, 7, 7, [0, 4, 0], 10);
    if (spec.id === "nrf24l01") {
      addRoundedPrism(THREE, root, "2.4GHz ceramic antenna", 15, 6, 1.2, "#dad4bd", [], 0.5);
      box(THREE, root, "Antenna matching trace", [12, 0.1, 0.35], [0, 2.9, -3.2], "#d4af58", 0.75, 0.25);
    } else if (spec.id === "esp8266") {
      const can = box(THREE, root, "ESP8266 RF shield", [14, 2, 11], [0, 5, 0], "#d8d9d5", 0.84, 0.28);
      box(THREE, root, "ESP8266 antenna pattern", [9, 0.18, 3], [-3.5, 6.1, -4], "#c4a96b", 0.78, 0.25);
      void can;
    } else if (spec.id === "rfid-rc522") {
      const loopMaterial = new THREE.MeshStandardMaterial({ color: "#cfad5c", metalness: 0.72, roughness: 0.25 });
      for (let i = 0; i < 4; i++) {
        const loop = new THREE.Mesh(new THREE.TorusGeometry(mm(19 - i * 2.4), mm(0.36), 4, 60), loopMaterial);
        loop.name = "RFID antenna copper loop";
        loop.rotation.x = Math.PI / 2;
        loop.position.y = mm(2.1);
        root.add(loop);
      }
    }
  } else {
    addChip(THREE, root, spec.chipLabel ?? spec.name, 5.5, 5.5, [0, 4, 0], 8);
    if (spec.id === "sound-sensor") verticalCylinder(THREE, root, "Electret microphone capsule", 3.4, 5, [spec.dimensionsMm[0] * 0.28, 4.4, 0], "#282e31", 20);
    if (spec.id === "ir-sensor") for (const x of [-4, 4]) verticalCylinder(THREE, root, "Infrared emitter/receiver lens", 2.6, 5, [x, 4.8, 0], x < 0 ? "#cb5a44" : "#242a2d", 18);
  }
}

function makePotentiometer(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  addRoundedPrism(THREE, root, "Potentiometer phenolic base", 15, 15, 7, "#493930", [], 2.2);
  verticalCylinder(THREE, root, "Potentiometer threaded bushing", 4.4, 5, [0, 9.5, 0], "#aeb8b8", 20);
  verticalCylinder(THREE, root, "Potentiometer adjustment shaft", 3.1, 12, [0, 17, 0], "#c4cccb", 18);
  for (let i = 0; i < 3; i++) verticalCylinder(THREE, root, "Potentiometer electrical terminal", 0.38, 10, [-5 + i * 5, -4, 4], "#c7a754", 8);
  for (const x of [-5.5, 5.5]) box(THREE, root, "Potentiometer anti-rotation tab", [1.2, 2, 4], [x, 1, -6], "#aeb8b8", 0.72, 0.28);
  void spec;
}

function makeKeypad(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  const [width, depth] = spec.dimensionsMm;
  addRoundedPrism(THREE, root, "4×4 keypad membrane sheet", width, depth, 1.1, "#20272c", [], 2.2);
  const labels = ["1", "2", "3", "A", "4", "5", "6", "B", "7", "8", "9", "C", "*", "0", "#", "D"];
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
    const key = new THREE.Mesh(new THREE.CylinderGeometry(mm(5.8), mm(6.2), mm(2), 24), new THREE.MeshStandardMaterial({ color: (row + col) % 2 ? "#363f43" : "#30393d", roughness: 0.6 }));
    key.name = `Keypad button ${labels[row * 4 + col]}`;
    key.position.set(mm(-width * 0.36 + col * width * 0.24), mm(2.1), mm(-depth * 0.36 + row * depth * 0.24));
    root.add(key);
  }
  addRoundedPrism(THREE, root, "Keypad flexible ribbon tail", 14, 24, 0.5, "#c6bf87", [], 0.6);
  addPinHeader(THREE, root, "Keypad 8-pin tail contacts", 8, [0, 1.5, depth / 2 + 10], "x", 2.54);
}

function makeBuzzer(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  const radius = spec.dimensionsMm[0] / 2;
  const body = verticalCylinder(THREE, root, "Piezo buzzer black resonator housing", radius, spec.dimensionsMm[2] - 2, [0, (spec.dimensionsMm[2] - 2) / 2, 0], "#252d31", 28);
  verticalCylinder(THREE, root, "Buzzer top acoustic plate", radius - 0.5, 0.7, [0, spec.dimensionsMm[2] - 1.4, 0], "#171f23", 28);
  verticalCylinder(THREE, root, "Buzzer circular sound aperture", 1.1, 0.25, [0, spec.dimensionsMm[2] - 0.8, 0], "#06090a", 16);
  for (let i = 0; i < 2; i++) verticalCylinder(THREE, root, "Buzzer through-hole terminal", 0.35, 11, [i ? 3 : -3, -5, 0], "#aeb9b8", 8);
  body.name = "Piezo buzzer resonator can";
}

function makeServoMechanism(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  if (spec.modelKind === "servo-micro" || spec.modelKind === "servo-standard") return makeServo(THREE, root, spec);
  if (spec.modelKind === "motor-nema17") return makeNema17(THREE, root, spec);
  if (spec.modelKind === "motor-dc" || spec.modelKind === "motor-geared" || spec.modelKind === "motor-stepper" || spec.modelKind === "motor-bldc") return makeMotor(THREE, root, spec);
  if (spec.modelKind === "linear-actuator") {
    const [width, depth, stroke] = spec.dimensionsMm;
    const cylinder = verticalCylinder(THREE, root, "Linear actuator aluminium outer tube", Math.min(width, depth) * 0.42, stroke * 0.67, [0, stroke * 0.39, 0], "#b9c3c4", 24);
    cylinder.rotation.z = Math.PI / 2;
    const rod = verticalCylinder(THREE, root, "Linear actuator telescoping steel rod", Math.min(width, depth) * 0.2, stroke * 0.53, [0, stroke * 0.77, 0], "#d5dcda", 18);
    rod.rotation.z = Math.PI / 2;
    addRoundedPrism(THREE, root, "Linear actuator geared drive housing", width + 6, depth + 5, stroke * 0.25, "#35434a", [], 3, { metalness: 0.55 });
    for (const x of [-1, 1]) {
      const clevis = box(THREE, root, "Actuator clevis mount", [9, depth * 0.68, depth * 0.65], [x * (stroke * 0.49 + 3), depth * 0.3, 0], "#939fa2", 0.72, 0.32);
      verticalCylinder(THREE, root, "Actuator clevis pivot bore", 2, 0.5, [x * (stroke * 0.49 + 3), depth * 0.3, 0], "#343d41", 16);
      void clevis;
    }
    return;
  }
}

function makeMiscModule(THREE: T, root: Three.Group, spec: PhysicalPartSpec) {
  if (spec.modelKind === "servo-micro" || spec.modelKind === "servo-standard" || spec.modelKind.startsWith("motor-") || spec.modelKind === "linear-actuator") return makeServoMechanism(THREE, root, spec);
  if (spec.modelKind === "battery-cell" || spec.modelKind === "battery-pack" || spec.modelKind === "battery-lipo") return makeBattery(THREE, root, spec);
  if (spec.modelKind === "driver-board") return makeServoDriver(THREE, root, spec);
  if (spec.modelKind === "power-module") return makePowerModule(THREE, root, spec);
  if (spec.modelKind === "relay-board" || spec.modelKind === "switch" || spec.modelKind === "fuse") return makeSwitchRelay(THREE, root, spec);
  if (spec.modelKind === "sensor-board" || spec.modelKind === "sensor-dome" || spec.modelKind === "sensor-can") return makeDisplaySensor(THREE, root, spec);
  if (spec.modelKind === "probe" || spec.modelKind === "water-vessel") return makeProbe(THREE, root, spec);
  if (spec.modelKind === "display-lcd" || spec.modelKind === "display-oled" || spec.modelKind === "display-segments") return makeDisplay(THREE, root, spec);
  if (spec.modelKind === "led" || spec.modelKind === "resistor" || spec.modelKind === "capacitor" || spec.modelKind === "transistor" || spec.modelKind === "button") return makeDiscrete(THREE, root, spec);
  if (spec.modelKind === "potentiometer") return makePotentiometer(THREE, root, spec);
  if (spec.modelKind === "keypad") return makeKeypad(THREE, root, spec);
  if (spec.modelKind === "buzzer") return makeBuzzer(THREE, root, spec);
  return addBoard(THREE, root, spec);
}

export function createPhysicalPartModel(THREE: T, spec: PhysicalPartSpec) {
  const root = new THREE.Group();
  root.name = spec.name;
  root.userData.physicalDimensionsMm = spec.dimensionsMm;
  root.userData.massG = spec.massG;
  root.userData.pinLabels = spec.pinLabels;
  makeMiscModule(THREE, root, spec);
  return root;
}
