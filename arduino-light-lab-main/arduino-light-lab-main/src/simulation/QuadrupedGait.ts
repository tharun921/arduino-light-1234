export type DogGaitSettings = {
  pattern: "Trot" | "Walk";
  frequencyHz: number;
  strideCm: number;
  liftCm: number;
  servoCenterDeg: number;
  servoMinDeg: number;
  servoMaxDeg: number;
};

export type LegPose = {
  abductionRad: number;
  hipRad: number;
  kneeRad: number;
  abductionDeg: number;
  hipDeg: number;
  kneeDeg: number;
  footXcm: number;
  footLiftCm: number;
};

export const DOG_LINK_LENGTH_CM = { upper: 4.8, lower: 4.8 };
export const DOG_SERVO_CHANNELS = [
  { leg: "Front left", channels: [0, 1, 2] },
  { leg: "Front right", channels: [3, 4, 5] },
  { leg: "Rear left", channels: [6, 7, 8] },
  { leg: "Rear right", channels: [9, 10, 11] },
] as const;

export const DEFAULT_DOG_GAIT: DogGaitSettings = {
  pattern: "Trot",
  frequencyHz: 0.8,
  strideCm: 4,
  liftCm: 1.5,
  servoCenterDeg: 90,
  servoMinDeg: 20,
  servoMaxDeg: 160,
};

const radiansToDegrees = (angle: number) => (angle * 180) / Math.PI;
const clamp = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(maximum, value));

export function legPhaseOffset(pattern: DogGaitSettings["pattern"], isFront: boolean, isRight: boolean) {
  if (pattern === "Trot") return isFront === isRight ? 0 : Math.PI;
  if (isFront && !isRight) return 0;
  if (!isFront && !isRight) return Math.PI / 2;
  if (isFront && isRight) return Math.PI;
  return Math.PI * 1.5;
}

/** Two-link planar IK and a foot path. The 3D bench uses 1 world unit = 10 cm. */
export function calculateLegPose(settings: DogGaitSettings, seconds: number, phaseOffset: number): LegPose {
  const upper = DOG_LINK_LENGTH_CM.upper / 10;
  const lower = DOG_LINK_LENGTH_CM.lower / 10;
  const cycle = ((seconds * settings.frequencyHz + phaseOffset / (Math.PI * 2)) % 1 + 1) % 1;
  const stanceFraction = 0.64;
  let footXcm: number;
  let footLiftCm = 0;
  if (cycle < stanceFraction) {
    const stanceProgress = cycle / stanceFraction;
    footXcm = settings.strideCm / 2 - stanceProgress * settings.strideCm;
  } else {
    const swingProgress = (cycle - stanceFraction) / (1 - stanceFraction);
    footXcm = -settings.strideCm / 2 + swingProgress * settings.strideCm;
    footLiftCm = settings.liftCm * Math.sin(Math.PI * swingProgress);
  }

  const x = footXcm / 10;
  const y = -(upper + lower) * 0.94 + footLiftCm / 10;
  const rawDistance = Math.hypot(x, y);
  const distance = clamp(rawDistance, Math.abs(upper - lower) + 0.001, upper + lower - 0.001);
  const hipTriangle = clamp((upper * upper + distance * distance - lower * lower) / (2 * upper * distance), -1, 1);
  const kneeTriangle = clamp((distance * distance - upper * upper - lower * lower) / (2 * upper * lower), -1, 1);
  const hipRad = Math.atan2(y, x) + Math.acos(hipTriangle) + Math.PI / 2;
  const kneeRad = -Math.acos(kneeTriangle);
  const abductionRad = Math.atan2(x * 0.08, upper + lower);
  const toServoAngle = (angle: number) => clamp(settings.servoCenterDeg + radiansToDegrees(angle), settings.servoMinDeg, settings.servoMaxDeg);
  // IK returns a negative relative knee angle. A hobby servo's straight-leg
  // reference is 90 degrees, so convert to that convention before clamping.
  const kneeServoDeg = clamp(settings.servoCenterDeg + 90 + radiansToDegrees(kneeRad), settings.servoMinDeg, settings.servoMaxDeg);

  return {
    abductionRad,
    hipRad,
    kneeRad,
    abductionDeg: toServoAngle(abductionRad),
    hipDeg: toServoAngle(hipRad),
    kneeDeg: kneeServoDeg,
    footXcm,
    footLiftCm,
  };
}

export function createPca9685GaitHeader(settings: DogGaitSettings) {
  const startAngles = DOG_SERVO_CHANNELS.map(({ leg }) => {
    const isFront = leg.startsWith("Front");
    const isRight = leg.endsWith("right");
    const pose = calculateLegPose(settings, 0, legPhaseOffset(settings.pattern, isFront, isRight));
    return [pose.abductionDeg, pose.hipDeg, pose.kneeDeg].map((angle) => Math.round(angle));
  });
  const phaseRows = [
    ["Front left", settings.pattern === "Trot" ? 180 : 0],
    ["Front right", settings.pattern === "Trot" ? 0 : 180],
    ["Rear left", settings.pattern === "Trot" ? 0 : 90],
    ["Rear right", settings.pattern === "Trot" ? 180 : 270],
  ];
  return `// Arduino Light Lab quadruped gait parameters
// Starting values from the 2-link online kinematic preview; calibrate on the physical chassis.
#pragma once
#include <stdint.h>

constexpr float DOG_STEP_FREQUENCY_HZ = ${settings.frequencyHz.toFixed(2)}f;
constexpr float DOG_STRIDE_CM = ${settings.strideCm.toFixed(1)}f;
constexpr float DOG_STEP_LIFT_CM = ${settings.liftCm.toFixed(1)}f;
constexpr float DOG_UPPER_LINK_CM = ${DOG_LINK_LENGTH_CM.upper.toFixed(1)}f;
constexpr float DOG_LOWER_LINK_CM = ${DOG_LINK_LENGTH_CM.lower.toFixed(1)}f;
constexpr int DOG_SERVO_CENTER_DEG = ${settings.servoCenterDeg};
constexpr int DOG_SERVO_MIN_DEG = ${settings.servoMinDeg};
constexpr int DOG_SERVO_MAX_DEG = ${settings.servoMaxDeg};
constexpr char DOG_GAIT_PATTERN[] = "${settings.pattern}";

// PCA9685 output channels: abduction, hip pitch, knee pitch.
constexpr uint8_t DOG_LEG_CHANNELS[4][3] = {
  {0, 1, 2}, // Front left
  {3, 4, 5}, // Front right
  {6, 7, 8}, // Rear left
  {9, 10, 11} // Rear right
};
constexpr float DOG_LEG_PHASE_DEG[4] = {
  ${phaseRows[0][1]}, ${phaseRows[1][1]}, ${phaseRows[2][1]}, ${phaseRows[3][1]}
};
// Previewed initial angles for abduction, hip, and knee on each leg.
constexpr uint8_t DOG_START_SERVO_DEG[4][3] = {
  {${startAngles[0].join(", ")}}, // Front left
  {${startAngles[1].join(", ")}}, // Front right
  {${startAngles[2].join(", ")}}, // Rear left
  {${startAngles[3].join(", ")}}  // Rear right
};
`;
}
