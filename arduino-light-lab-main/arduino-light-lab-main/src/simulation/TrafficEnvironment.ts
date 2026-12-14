export type TrafficSignalGroup = { red: boolean; yellow: boolean; green: boolean };
export type TrafficGroupPins = { red: number; yellow: number; green: number };
export type TrafficPinMap = {
  northSouth: TrafficGroupPins;
  eastWest: TrafficGroupPins;
  ir?: number;
  trig?: number;
  echo?: number;
};

export type TrafficSignalState = {
  northSouth: TrafficSignalGroup;
  eastWest: TrafficSignalGroup;
  pins: TrafficPinMap;
  distanceCm: number;
  irDetected: boolean;
  hasLiveOutput: boolean;
};

type Listener = (state: TrafficSignalState) => void;
const listeners = new Set<Listener>();
let pins: TrafficPinMap = {
  northSouth: { red: 10, yellow: 9, green: 8 },
  eastWest: { red: 13, yellow: 12, green: 11 },
  ir: 2,
  trig: 3,
  echo: 4,
};
let state: TrafficSignalState = {
  northSouth: { red: true, yellow: false, green: false },
  eastWest: { red: false, yellow: false, green: true },
  pins,
  distanceCm: 140,
  irDetected: false,
  hasLiveOutput: false,
};

const publish = () => listeners.forEach((listener) => listener(state));
export const getTrafficSignalState = () => state;

export const configureTrafficPins = (next: TrafficPinMap) => {
  pins = {
    northSouth: { ...pins.northSouth, ...next.northSouth },
    eastWest: { ...pins.eastWest, ...next.eastWest },
    ir: next.ir ?? pins.ir,
    trig: next.trig ?? pins.trig,
    echo: next.echo ?? pins.echo,
  };
  state = { ...state, pins };
  publish();
};

export const resetTrafficSignalState = () => {
  state = {
    northSouth: { red: true, yellow: false, green: false },
    eastWest: { red: false, yellow: false, green: true },
    pins,
    distanceCm: 140,
    irDetected: false,
    hasLiveOutput: false,
  };
  publish();
};

export const setTrafficPreviewPhase = (group: "northSouth" | "eastWest" | "all", color: "red" | "green" | "yellow") => {
  if (state.hasLiveOutput) return;
  const stopped: TrafficSignalGroup = { red: true, yellow: false, green: false };
  const active = { red: false, yellow: false, green: false, [color]: true } as TrafficSignalGroup;
  const nextNorthSouth = group === "all" ? stopped : group === "northSouth" ? active : stopped;
  const nextEastWest = group === "all" ? stopped : group === "eastWest" ? active : stopped;
  const same = (a: TrafficSignalGroup, b: TrafficSignalGroup) => a.red === b.red && a.yellow === b.yellow && a.green === b.green;
  if (same(state.northSouth, nextNorthSouth) && same(state.eastWest, nextEastWest)) return;
  state = { ...state, northSouth: nextNorthSouth, eastWest: nextEastWest };
  publish();
};

export const updateTrafficSignalPin = (pin: number, value: 0 | 1) => {
  const groups: (keyof Pick<TrafficPinMap, "northSouth" | "eastWest">)[] = ["northSouth", "eastWest"];
  for (const group of groups) {
    const color = (Object.keys(pins[group]) as (keyof TrafficSignalGroup)[]).find((key) => pins[group][key] === pin);
    if (!color) continue;
    state = { ...state, [group]: { ...state[group], [color]: value === 1 }, hasLiveOutput: true };
    publish();
    return;
  }
};

export const updateTrafficSensorState = (distanceCm: number, irDetected: boolean) => {
  state = { ...state, distanceCm: Math.max(2, Math.min(400, Math.round(distanceCm))), irDetected };
  publish();
};

export const subscribeTrafficSignals = (listener: Listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
