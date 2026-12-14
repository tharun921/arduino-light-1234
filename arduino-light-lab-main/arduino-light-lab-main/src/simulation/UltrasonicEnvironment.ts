export type UltrasonicEnvironmentState = {
  distanceCm: number;
};

type Listener = (state: UltrasonicEnvironmentState) => void;
const listeners = new Set<Listener>();
let state: UltrasonicEnvironmentState = { distanceCm: 120 };

export const getUltrasonicEnvironment = () => state;
export const setUltrasonicEnvironment = (distanceCm: number) => {
  state = { distanceCm: Math.max(2, Math.min(400, Math.round(distanceCm))) };
  listeners.forEach((listener) => listener(state));
};
export const subscribeUltrasonicEnvironment = (listener: Listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
