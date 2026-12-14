export type SoilMoistureEnvironmentState = {
  moisturePercent: number;
  adcValue: number;
  voltage: number;
  condition: "Dry" | "Balanced" | "Wet";
};

type Listener = (state: SoilMoistureEnvironmentState) => void;

const listeners = new Set<Listener>();

const buildState = (moisturePercent: number): SoilMoistureEnvironmentState => {
  const moisture = Math.max(0, Math.min(100, Math.round(moisturePercent)));
  // A dry probe produces a higher analog reading; wet soil lowers the reading.
  const adcValue = Math.round(900 - moisture * 6);
  return {
    moisturePercent: moisture,
    adcValue,
    voltage: (adcValue / 1023) * 5,
    condition: moisture < 30 ? "Dry" : moisture > 70 ? "Wet" : "Balanced",
  };
};

let state = buildState(45);

export const getSoilMoistureEnvironment = () => state;

export const setSoilMoistureEnvironment = (moisturePercent: number) => {
  state = buildState(moisturePercent);
  listeners.forEach((listener) => listener(state));
  return state;
};

export const subscribeSoilMoistureEnvironment = (listener: Listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
