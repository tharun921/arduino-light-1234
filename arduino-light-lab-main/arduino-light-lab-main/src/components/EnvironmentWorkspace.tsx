import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Activity, ArrowLeft, Car, CloudSun, Droplets, LayoutGrid, Play, Radio, Ruler, Sprout, Target, Volume2, VolumeX, Waves } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  getSoilMoistureEnvironment,
  setSoilMoistureEnvironment,
  subscribeSoilMoistureEnvironment,
  type SoilMoistureEnvironmentState,
} from "@/simulation/SoilMoistureEnvironment";
import {
  getTrafficSignalState,
  configureTrafficPins,
  subscribeTrafficSignals,
  setTrafficPreviewPhase,
  updateTrafficSensorState,
  type TrafficSignalState,
  type TrafficPinMap,
} from "@/simulation/TrafficEnvironment";
import {
  getUltrasonicEnvironment,
  setUltrasonicEnvironment,
  subscribeUltrasonicEnvironment,
  type UltrasonicEnvironmentState,
} from "@/simulation/UltrasonicEnvironment";

type Scene = "soil-moisture" | "traffic" | "ultrasonic";

export function EnvironmentWorkspace({ scene }: { scene: Scene }) {
  const navigate = useNavigate();
  const runSketch = () => {
    const saved = localStorage.getItem("arduino-circuit");
    const code = saved ? (JSON.parse(saved) as { code?: string }).code ?? "" : "";
    if (!code.trim()) {
      toast.error("Add or generate an Arduino sketch in the circuit workspace first.");
      return;
    }
    window.dispatchEvent(new CustomEvent("arduino-lab:run-circuit", { detail: { code } }));
    toast.info("Uploading the current sketch to the simulator…");
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#f5f7f5] text-slate-900">
      <header className="sticky top-0 z-10 flex h-[68px] items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white">{scene === "soil-moisture" ? <Sprout className="h-5 w-5"/> : scene === "traffic" ? <Car className="h-5 w-5"/> : <Waves className="h-5 w-5"/>}</div>
          <div><p className="text-sm font-semibold">Arduino Light Lab</p><p className="text-xs text-slate-500">{scene === "traffic" ? "Traffic control workbench" : scene === "ultrasonic" ? "Ultrasonic sensor workbench" : "Interactive environment"}</p></div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate("/environments")}><LayoutGrid className="mr-2 h-4 w-4" />All environments</Button>
          <Button variant="outline" size="sm" onClick={() => navigate("/")}><ArrowLeft className="mr-2 h-4 w-4" />Back to circuit</Button>
          <Button size="sm" onClick={runSketch}><Play className="mr-2 h-4 w-4" />Upload &amp; Run</Button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-7 sm:px-8 sm:py-10">
        {scene === "soil-moisture" ? <SoilMoistureScene /> : scene === "traffic" ? <TrafficScene onRun={runSketch} /> : <UltrasonicScene onRun={runSketch} />}
      </main>
    </div>
  );
}

function SoilMoistureScene() {
  const navigate = useNavigate();
  const [state, setState] = useState<SoilMoistureEnvironmentState>(getSoilMoistureEnvironment);
  const [pouring, setPouring] = useState(false);
  const [circuit, setCircuit] = useState(readSceneCircuit);
  const pourTimer = useRef<number | null>(null);
  useEffect(() => subscribeSoilMoistureEnvironment(setState), []);
  useEffect(() => {
    const refresh = () => setCircuit(readSceneCircuit());
    window.addEventListener("arduino-lab:circuit-updated", refresh);
    return () => window.removeEventListener("arduino-lab:circuit-updated", refresh);
  }, []);
  useEffect(() => () => { if (pourTimer.current !== null) window.clearTimeout(pourTimer.current); }, []);
  const wiring = getSoilWiring(circuit);
  const connected = [wiring.vcc, wiring.gnd, wiring.aout, wiring.dout].filter(Boolean).length;
  const pourWater = () => {
    if (state.moisturePercent >= 100) return;
    setSoilMoistureEnvironment(state.moisturePercent + 12);
    setPouring(true);
    if (pourTimer.current !== null) window.clearTimeout(pourTimer.current);
    pourTimer.current = window.setTimeout(() => setPouring(false), 1550);
  };
  const tone = state.condition === "Dry" ? "amber" : state.condition === "Wet" ? "sky" : "emerald";

  return <>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">Environment lab / Sensors</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Soil moisture workbench</h1><p className="mt-2 max-w-2xl text-slate-600">See the Uno, sensor probe, wiring, and soil together. Pour water to change the live sensor reading.</p></div>
      <span className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-white px-3 py-2 text-xs font-medium text-teal-800"><CloudSun className="h-4 w-4" />{circuit.hasBoard ? "Arduino UNO in this circuit" : "Arduino UNO preview"}</span>
    </div>
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-7">
        <div><h2 className="font-semibold">Soil simulation bench</h2><p className="text-sm text-slate-500">YL-69 probe inserted in the soil · Uno reads its analog output</p></div>
        <span className={`rounded-full px-3 py-1.5 text-sm font-semibold ${tone === "amber" ? "bg-amber-100 text-amber-800" : tone === "sky" ? "bg-sky-100 text-sky-800" : "bg-emerald-100 text-emerald-800"}`}>{state.condition} · {state.moisturePercent}%</span>
      </div>
      <SoilLabIllustration moisture={state.moisturePercent} pouring={pouring} wiring={wiring} />
      <div className="grid gap-3 border-t border-slate-100 p-4 sm:grid-cols-3 sm:p-5">
        <ReadingCard icon={<Droplets className="h-4 w-4" />} label="Soil moisture" value={`${state.moisturePercent}%`} />
          <ReadingCard icon={<Waves className="h-4 w-4" />} label={`Arduino analogRead(${wiring.analogPin.toUpperCase()})`} value={`${state.adcValue} / 1023`} />
        <ReadingCard icon={<span className="text-xs font-bold">V</span>} label="Sensor output" value={`${state.voltage.toFixed(2)} V`} />
      </div>
    </section>
    <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3"><div className="rounded-xl bg-sky-50 p-2.5 text-sky-700"><Droplets className="h-5 w-5" /></div><div><h2 className="font-semibold">Water the soil</h2><p className="text-sm text-slate-500">Each pour adds about 120 mL</p></div></div>
          <Button onClick={pourWater} disabled={state.moisturePercent >= 100} className="bg-sky-700 hover:bg-sky-800"><Droplets className="mr-2 h-4 w-4" />{state.moisturePercent >= 100 ? "Soil saturated" : "Pour water"}</Button>
        </div>
        <div className="mt-5 flex items-center gap-3"><div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-gradient-to-r from-amber-500 via-emerald-500 to-sky-600 transition-all duration-700" style={{ width: `${state.moisturePercent}%` }} /></div><span className="min-w-10 text-right text-sm font-semibold">{state.moisturePercent}%</span></div>
        <div className="mt-4 flex items-start gap-2 rounded-2xl bg-slate-50 p-4 text-sm leading-6 text-slate-600"><CloudSun className="mt-1 h-4 w-4 shrink-0 text-teal-700" /><span>Water soaks through the soil. As it gets wetter, the YL-69 probe conducts more and the analog reading falls. Your running sketch receives this changing input.</span></div>
      </section>
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">Arduino wiring</h2><p className="mt-1 text-sm text-slate-500">{circuit.hasBoard ? `${connected} of 4 sensor connections detected` : "The Uno is shown as a preview; it is not in this circuit yet."}</p></div><span className={`rounded-full px-3 py-1 text-xs font-semibold ${connected === 4 ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{connected === 4 ? "Connected" : "Needs wiring"}</span></div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <WireState label="5V → VCC" connected={wiring.vcc} color="bg-red-500" />
          <WireState label="GND → GND" connected={wiring.gnd} color="bg-slate-800" />
          <WireState label={`${wiring.analogPin.toUpperCase()} → AOUT`} connected={wiring.aout} color="bg-yellow-500" />
          <WireState label={`${wiring.digitalPin.toUpperCase()} → DOUT`} connected={wiring.dout} color="bg-emerald-600" />
        </div>
        {connected === 0 ? <Button variant="outline" className="mt-4 w-full" onClick={() => window.dispatchEvent(new Event("arduino-lab:connect-soil-sensor"))}>Add Arduino and connect sensor</Button> : connected < 4 ? <Button variant="outline" className="mt-4 w-full" onClick={() => navigate("/")}>Finish wiring in circuit workspace</Button> : null}
      </section>
    </div>
    <p className="text-xs leading-5 text-slate-500">This scene models a common resistive YL-69 sensor. The ADC scale is illustrative; calibrate dry and wet reference readings for the physical probe and soil you use.</p>
  </>;
}

function UltrasonicScene({ onRun }: { onRun: () => void }) {
  const [state, setState] = useState<UltrasonicEnvironmentState>(getUltrasonicEnvironment);
  const [circuit, setCircuit] = useState(readSceneCircuit);
  const wiring = getUltrasonicWiring(circuit);
  useEffect(() => subscribeUltrasonicEnvironment(setState), []);
  useEffect(() => {
    const refresh = () => setCircuit(readSceneCircuit());
    window.addEventListener("arduino-lab:circuit-updated", refresh);
    return () => window.removeEventListener("arduino-lab:circuit-updated", refresh);
  }, []);
  const targetX = 670 + ((state.distanceCm - 2) / 198) * 240;
  const echoMicroseconds = state.distanceCm * 58;
  return <>
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">Environment lab / Sensors</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Ultrasonic distance lab</h1><p className="mt-2 max-w-2xl text-slate-600">Move an object in front of the HC-SR04 and watch the echo time and Arduino reading change.</p></div><span className={`rounded-full px-3 py-2 text-xs font-semibold ${wiring.vcc && wiring.gnd && wiring.trig && wiring.echo ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>{wiring.vcc && wiring.gnd && wiring.trig && wiring.echo ? "Sensor wired to this circuit" : "Wiring preview"}</span></div>
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_310px]">
        <div className="relative min-w-0 bg-[#EAF3F6] p-3 sm:p-5">
          <svg viewBox="0 0 1000 480" preserveAspectRatio="xMidYMid meet" className="block h-[340px] w-full sm:h-[430px]" role="img" aria-label={`Arduino Uno and HC-SR04 measure a target at ${state.distanceCm} centimeters`}>
            <defs><linearGradient id="sonar-bg" x2="0" y2="1"><stop stopColor="#D8EBF1"/><stop offset="1" stopColor="#F2F5EE"/></linearGradient><filter id="sonar-shadow" x="-25%" y="-25%" width="150%" height="160%"><feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#203942" floodOpacity=".2"/></filter></defs>
            <rect width="1000" height="480" rx="20" fill="url(#sonar-bg)"/><path d="M0 353h1000v127H0z" fill="#D8C7A6"/><path d="M0 353h1000v10H0z" fill="#A88C61"/>
            <path d="M0 405h1000" stroke="#BCA984" strokeWidth="3" strokeDasharray="14 12" opacity=".55"/>
            <path d="M370 211C442 183 473 201 544 230" fill="none" stroke="#EF4444" strokeWidth="6" strokeLinecap="round"/><path d="M370 232C438 209 476 221 544 246" fill="none" stroke="#333C45" strokeWidth="6" strokeLinecap="round"/><path d="M370 253C442 255 473 270 544 262" fill="none" stroke="#F2C14E" strokeWidth="6" strokeLinecap="round"/><path d="M370 274C442 292 474 281 544 278" fill="none" stroke="#3B82F6" strokeWidth="6" strokeLinecap="round"/>
            <g filter="url(#sonar-shadow)"><rect x="28" y="83" width="355" height="266" rx="18" fill="#F9FCFB" stroke="#8FA7A8" strokeWidth="3"/><text x="54" y="111" fill="#36535D" fontFamily="Arial,sans-serif" fontSize="14" fontWeight="700">ARDUINO UNO · CONTROLLER</text><image href="/arduino-uno.png" x="50" y="118" width="310" height="215" preserveAspectRatio="xMidYMid meet"/></g>
            <g filter="url(#sonar-shadow)"><rect x="494" y="175" width="154" height="104" rx="15" fill="#F9FCFC" stroke="#7A979D" strokeWidth="3"/><image href="/components/hc-sr04.svg" x="500" y="181" width="142" height="92" preserveAspectRatio="xMidYMid meet"/><text x="570" y="301" textAnchor="middle" fill="#36535D" fontFamily="Arial,sans-serif" fontSize="13" fontWeight="700">HC-SR04 · TRIG / ECHO</text></g>
            <g fill="none" stroke="#0EA5E9" strokeWidth="4" opacity=".78"><path d="M638 202q27 25 0 50"/><path d="M652 191q43 36 0 72"/><path d="M667 181q58 47 0 94"/></g>
            <path d={`M${targetX - 10} 214h10M648 227H${targetX - 10}`} stroke="#0284C7" strokeWidth="3" strokeDasharray="8 8" opacity=".8"/><path d={`M${targetX} 150v171h52v-171z`} fill="#D49452" stroke="#815A37" strokeWidth="5" filter="url(#sonar-shadow)"/><path d={`M${targetX + 8} 170h36v45h-36z`} fill="#E9B673"/><path d={`M${targetX + 26} 150v-26`} stroke="#815A37" strokeWidth="5"/><circle cx={targetX + 26} cy="116" r="8" fill="#815A37"/>
            <rect x="710" y="61" width="205" height="64" rx="16" fill="#FFFFFF" opacity=".94"/><text x="731" y="86" fill="#64748B" fontFamily="Arial,sans-serif" fontSize="13">MEASURED DISTANCE</text><text x="731" y="111" fill="#0F172A" fontFamily="Arial,sans-serif" fontSize="23" fontWeight="700">{state.distanceCm} cm</text>
            <text x="55" y="390" fill="#5B6263" fontFamily="Arial,sans-serif" fontSize="14" fontWeight="700">VIRTUAL BENCH</text>
          </svg>
          <div className="absolute left-6 top-6 rounded-full border border-white/80 bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm">Echo pulse · {echoMicroseconds} μs</div>
        </div>
        <aside className="space-y-4 border-t border-slate-200 bg-slate-50 p-4 lg:border-l lg:border-t-0">
          <div><div className="flex items-center justify-between"><label htmlFor="target-distance" className="text-sm font-semibold">Move the target</label><span className="text-sm font-bold text-sky-700">{state.distanceCm} cm</span></div><input id="target-distance" aria-label="Target distance in centimeters" type="range" min="2" max="200" step="1" value={state.distanceCm} onChange={(event) => setUltrasonicEnvironment(Number(event.target.value))} className="mt-4 w-full accent-sky-700"/><div className="mt-1 flex justify-between text-[11px] text-slate-500"><span>Close · 2 cm</span><span>Far · 200 cm</span></div></div>
          <div className="grid grid-cols-2 gap-2"><MiniReading icon={<Ruler className="h-3.5 w-3.5"/>} label="Distance" value={`${state.distanceCm} cm`} connected/><MiniReading icon={<Waves className="h-3.5 w-3.5"/>} label="Echo time" value={`${echoMicroseconds} μs`} connected/></div>
          <div className="rounded-xl border border-slate-200 bg-white p-3"><div className="flex items-center gap-2"><Target className="h-4 w-4 text-sky-700"/><p className="text-sm font-semibold">Connect to the Uno</p></div><div className="mt-3 space-y-2"><WireState label="VCC → 5V" connected={wiring.vcc} color="bg-red-500"/><WireState label="GND → GND" connected={wiring.gnd} color="bg-slate-800"/><WireState label={`TRIG → ${wiring.trigPin}`} connected={wiring.trig} color="bg-yellow-500"/><WireState label={`ECHO → ${wiring.echoPin}`} connected={wiring.echo} color="bg-blue-500"/></div></div>
          <div className="rounded-xl border border-slate-200 bg-white p-3"><details><summary className="cursor-pointer text-sm font-medium">Arduino sketch &amp; compiler</summary><pre className="mt-2 max-h-36 overflow-auto rounded-lg bg-slate-950 p-3 text-[10px] leading-4 text-emerald-100">{circuit.code?.trim() || "Build or connect an HC-SR04 in the circuit assistant to generate a distance-reading sketch."}</pre></details><button type="button" onClick={onRun} disabled={!circuit.code?.trim()} className="mt-3 w-full rounded-lg bg-teal-700 px-3 py-2.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45">Compile &amp; run sketch</button></div>
          <p className="text-xs leading-5 text-slate-500">The sensor sends an ultrasonic burst; the Arduino converts echo time into distance. The slider changes the virtual target distance read by the sketch.</p>
        </aside>
      </div>
    </section>
  </>;
}

type ScenePart = { id?: string; instanceId?: string };
type SceneWire = { startPinId?: string; endPinId?: string };
type SceneCircuit = { parts: ScenePart[]; wires: SceneWire[]; code?: string; soilId?: string; boardId?: string; hasBoard: boolean };
type SoilWiring = { vcc: boolean; gnd: boolean; aout: boolean; dout: boolean; analogPin: string; digitalPin: string };

function readSceneCircuit(): SceneCircuit {
  try {
    const value = localStorage.getItem("arduino-circuit");
    const draft = value ? JSON.parse(value) as { components?: ScenePart[]; wires?: SceneWire[]; code?: string } : {};
    const parts = Array.isArray(draft.components) ? draft.components : [];
    const wires = Array.isArray(draft.wires) ? draft.wires : [];
    const sensor = parts.find((part) => part.id === "soil-moisture");
    const board = parts.find((part) => part.id === "arduino-uno");
    return { parts, wires, code: draft.code ?? "", soilId: sensor?.instanceId, boardId: board?.instanceId, hasBoard: !!board };
  } catch {
    return { parts: [], wires: [], code: "", hasBoard: false };
  }
}

function getSoilWiring(circuit: SceneCircuit): SoilWiring {
  const findPin = (terminal: string, accepts: (pin: string) => boolean) => {
    if (!circuit.soilId || !circuit.boardId) return undefined;
    const sensorPin = `${circuit.soilId}-${terminal}`;
    for (const wire of circuit.wires) {
      const fromSensor = wire.startPinId === sensorPin ? wire.endPinId : wire.endPinId === sensorPin ? wire.startPinId : "";
      if (fromSensor.startsWith(`${circuit.boardId}-`)) {
        const pin = fromSensor.slice(circuit.boardId.length + 1).toLowerCase();
        if (accepts(pin)) return pin;
      }
    }
    return undefined;
  };
  const vcc = findPin("vcc", (pin) => pin === "5v");
  const gnd = findPin("gnd", (pin) => /^gnd\d*$/.test(pin));
  const analogPin = findPin("aout", (pin) => /^a[0-5]$/.test(pin));
  const digitalPin = findPin("dout", (pin) => /^d\d+$/.test(pin));
  return {
    vcc: !!vcc,
    gnd: !!gnd,
    aout: !!analogPin,
    dout: !!digitalPin,
    analogPin: analogPin ?? "a0",
    digitalPin: digitalPin ?? "d2",
  };
}

type UltrasonicWiring = { vcc: boolean; gnd: boolean; trig: boolean; echo: boolean; trigPin: string; echoPin: string };
function getUltrasonicWiring(circuit: SceneCircuit): UltrasonicWiring {
  const sensor = circuit.parts.find((part) => part.id === "hc-sr04");
  const board = circuit.boardId;
  const connectedPin = (terminal: string) => {
    if (!sensor?.instanceId || !board) return undefined;
    const sensorPin = `${sensor.instanceId}-${terminal}`;
    for (const wire of circuit.wires) {
      const other = wire.startPinId === sensorPin ? wire.endPinId : wire.endPinId === sensorPin ? wire.startPinId : "";
      if (other.startsWith(`${board}-`)) return other.slice(board.length + 1).toUpperCase();
    }
    return undefined;
  };
  const trigPin = connectedPin("trig");
  const echoPin = connectedPin("echo");
  return {
    vcc: connectedPin("vcc") === "5V",
    gnd: /^GND\d*$/.test(connectedPin("gnd") ?? ""),
    trig: !!trigPin && /^D\d+$/.test(trigPin),
    echo: !!echoPin && /^D\d+$/.test(echoPin),
    trigPin: trigPin ?? "D3",
    echoPin: echoPin ?? "D4",
  };
}

type TrafficWiring = {
  pins: TrafficPinMap;
  northSouth: boolean;
  eastWest: boolean;
  irVcc: boolean;
  irOut: boolean;
  irGnd: boolean;
  ultrasonicVcc: boolean;
  ultrasonicTrig: boolean;
  ultrasonicEcho: boolean;
  ultrasonicGnd: boolean;
};

function getTrafficWiring(circuit: SceneCircuit): TrafficWiring {
  const board = circuit.boardId;
  const boardPin = (componentId: string | undefined, terminal: string): number | undefined => {
    if (!board || !componentId) return undefined;
    const start = `${componentId}-${terminal}`;
    const queue = [start];
    const seen = new Set<string>();
    while (queue.length) {
      const pin = queue.shift()!;
      if (seen.has(pin)) continue;
      seen.add(pin);
      const match = pin.match(new RegExp(`^${board}-d(\\d+)$`));
      if (match) return Number(match[1]);
      for (const wire of circuit.wires) {
        if (wire.startPinId === pin && wire.endPinId) queue.push(wire.endPinId);
        else if (wire.endPinId === pin && wire.startPinId) queue.push(wire.startPinId);
      }
      const resistor = circuit.parts.find((part) => part.id?.startsWith("resistor-") &&
        (pin === `${part.instanceId}-pin1` || pin === `${part.instanceId}-pin2`));
      if (resistor?.instanceId) {
        const other = pin.endsWith("-pin1") ? "pin2" : "pin1";
        queue.push(`${resistor.instanceId}-${other}`);
      }
    }
    return undefined;
  };
  const reachesBoardTerminal = (instanceId: string | undefined, terminal: string, accepted: string[]) => {
    if (!board || !instanceId) return false;
    const queue = [`${instanceId}-${terminal}`];
    const seen = new Set<string>();
    while (queue.length) {
      const pin = queue.shift()!;
      if (seen.has(pin)) continue;
      seen.add(pin);
      const match = pin.match(new RegExp(`^${board}-(.+)$`));
      if (match && accepted.includes(match[1])) return true;
      for (const wire of circuit.wires) {
        if (wire.startPinId === pin && wire.endPinId) queue.push(wire.endPinId);
        else if (wire.endPinId === pin && wire.startPinId) queue.push(wire.startPinId);
      }
    }
    return false;
  };
  const parts = (id: string) => circuit.parts.filter((item) => item.id === id);
  const redParts = parts("led-red");
  const yellowParts = parts("led-yellow");
  const greenParts = parts("led-green");
  const irPart = parts("ir-sensor")[0];
  const ultrasonicPart = parts("hc-sr04")[0];
  const nsRed = boardPin(redParts[0]?.instanceId, "anode") ?? 10;
  const nsYellow = boardPin(yellowParts[0]?.instanceId, "anode") ?? 9;
  const nsGreen = boardPin(greenParts[0]?.instanceId, "anode") ?? 8;
  const ewRed = boardPin(redParts[1]?.instanceId, "anode") ?? 13;
  const ewYellow = boardPin(yellowParts[1]?.instanceId, "anode") ?? 12;
  const ewGreen = boardPin(greenParts[1]?.instanceId, "anode") ?? 11;
  return {
    pins: {
      northSouth: { red: nsRed, yellow: nsYellow, green: nsGreen },
      eastWest: { red: ewRed, yellow: ewYellow, green: ewGreen },
      ir: boardPin(irPart?.instanceId, "out") ?? 2,
      trig: boardPin(ultrasonicPart?.instanceId, "trig") ?? 3,
      echo: boardPin(ultrasonicPart?.instanceId, "echo") ?? 4,
    },
    northSouth: [redParts[0], yellowParts[0], greenParts[0]].every((item) => !!item && boardPin(item.instanceId, "anode") != null && reachesBoardTerminal(item.instanceId, "cathode", ["gnd1", "gnd2"])),
    eastWest: [redParts[1], yellowParts[1], greenParts[1]].every((item) => !!item && boardPin(item.instanceId, "anode") != null && reachesBoardTerminal(item.instanceId, "cathode", ["gnd1", "gnd2"])),
    irVcc: reachesBoardTerminal(irPart?.instanceId, "vcc", ["5v"]),
    irOut: boardPin(irPart?.instanceId, "out") != null,
    irGnd: reachesBoardTerminal(irPart?.instanceId, "gnd", ["gnd1", "gnd2"]),
    ultrasonicVcc: reachesBoardTerminal(ultrasonicPart?.instanceId, "vcc", ["5v"]),
    ultrasonicTrig: boardPin(ultrasonicPart?.instanceId, "trig") != null,
    ultrasonicEcho: boardPin(ultrasonicPart?.instanceId, "echo") != null,
    ultrasonicGnd: reachesBoardTerminal(ultrasonicPart?.instanceId, "gnd", ["gnd1", "gnd2"]),
  };
}

function SoilLabIllustration({ moisture, pouring, wiring }: { moisture: number; pouring: boolean; wiring: SoilWiring }) {
  const dry = 1 - moisture / 100;
  const soil = `rgb(${Math.round(76 + dry * 94)},${Math.round(47 + dry * 52)},${Math.round(29 + dry * 26)})`;
  const digitalX: Record<string, number> = { d0: 307, d1: 296, d2: 285, d3: 274, d4: 264, d5: 253, d6: 242, d7: 231, d8: 214, d9: 203, d10: 192, d11: 182, d12: 172, d13: 161 };
  const analogX: Record<string, number> = { a0: 253, a1: 264, a2: 275, a3: 284, a4: 295, a5: 306 };
  const digitalStartX = 32 + (digitalX[wiring.digitalPin] ?? digitalX.d2) / 340 * 480;
  const analogStartX = 32 + (analogX[wiring.analogPin] ?? analogX.a0) / 340 * 480;
  const wires = [
    { active: wiring.vcc, color: "#e44b43", path: "M313 532 C460 565 610 382 859 282" },
    { active: wiring.gnd, color: "#242c33", path: "M328 532 C495 575 676 456 922 282" },
    { active: wiring.aout, color: "#e7b931", path: `M${analogStartX} 532 C570 580 726 486 904 282` },
    { active: wiring.dout, color: "#278a64", path: `M${digitalStartX} 245 C600 188 736 315 877 282` },
  ];
  return <div className="relative h-[360px] overflow-hidden bg-[#e8f2f3] sm:h-[480px] lg:h-[520px]">
    <svg viewBox="0 0 1100 600" preserveAspectRatio="xMidYMid meet" className="h-full w-full" role="img" aria-label="Arduino Uno wired to a soil moisture probe inserted into a soil bed">
      <defs>
        <linearGradient id="lab-sky" x2="0" y2="1"><stop stopColor="#d9edf2"/><stop offset="1" stopColor="#f5f0dc"/></linearGradient>
        <linearGradient id="wood" x2="0" y2="1"><stop stopColor="#bd8451"/><stop offset="1" stopColor="#865633"/></linearGradient>
        <linearGradient id="damp-soil" x2="0" y2="1"><stop stopColor="#54869a" stopOpacity=".05"/><stop offset="1" stopColor="#28657c" stopOpacity=".5"/></linearGradient>
        <pattern id="sand-grain" width="48" height="34" patternUnits="userSpaceOnUse"><circle cx="5" cy="6" r="1.6" fill="#ead1a6" opacity=".65"/><circle cx="24" cy="12" r="2" fill="#392716" opacity=".3"/><circle cx="39" cy="27" r="1.4" fill="#f2d7a5" opacity=".55"/><circle cx="14" cy="28" r="1.1" fill="#271b12" opacity=".25"/></pattern>
        <filter id="board-shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="8" stdDeviation="8" floodColor="#273b40" floodOpacity=".22"/></filter>
      </defs>
      <rect width="1100" height="600" fill="url(#lab-sky)"/>
      <circle cx="91" cy="90" r="44" fill="#fff0c4" opacity=".8"/><path d="M0 438h1100v162H0z" fill="#b99269"/><path d="M0 438h1100v14H0z" fill="#785438"/>
      <path d="M30 470h430" stroke="#dfc19c" strokeWidth="3" opacity=".55"/><path d="M30 490h430" stroke="#dfc19c" strokeWidth="2" opacity=".35"/>
      <g filter="url(#board-shadow)"><image href="/arduino-uno.png" x="32" y="214" width="480" height="350" preserveAspectRatio="none"/><rect x="35" y="574" width="360" height="28" rx="14" fill="#fff" opacity=".92"/><text x="53" y="593" fill="#344a52" fontFamily="Arial,sans-serif" fontSize="17" fontWeight="700">ARDUINO UNO</text></g>
      {/* Raised planter and visible soil cross-section */}
      <rect x="563" y="270" width="495" height="218" rx="16" fill="url(#wood)" stroke="#70472d" strokeWidth="6" filter="url(#board-shadow)"/>
      <rect x="580" y="291" width="461" height="178" rx="8" fill={soil} className="soil-color-transition"/>
      <rect x="580" y="291" width="461" height="178" rx="8" fill="url(#sand-grain)" opacity=".8"/>
      <rect x="580" y="291" width="461" height="178" rx="8" fill="url(#damp-soil)" opacity={Math.min(.78, moisture / 125)} className="soil-color-transition"/>
      <rect x="550" y="264" width="522" height="37" rx="11" fill="#d9ad73" stroke="#8d603b" strokeWidth="5"/>
      {/* Sensor leads follow the corresponding connected wires; dotted leads are the suggested connections. */}
      {wires.map((wire) => <g key={wire.color}><path d={wire.path} fill="none" stroke="#152c32" strokeWidth="10" opacity=".12" strokeLinecap="round"/><path d={wire.path} fill="none" stroke={wire.active ? wire.color : "#82939a"} strokeWidth="5" strokeDasharray={wire.active ? undefined : "10 10"} opacity={wire.active ? 1 : .65} strokeLinecap="round"/></g>)}
      <path d="M575 476h468" stroke="#e1ba86" strokeWidth="7" opacity=".8"/>
      {/* Seedling with roots visible through the soil */}
      <path d="M719 304 C710 270 722 237 719 190 M719 254 C684 248 671 226 672 201 C699 205 715 222 719 254Z M721 231 C749 222 761 202 760 180 C737 183 724 201 721 231Z M718 278 C689 276 679 264 676 247 C696 247 711 258 718 278Z" fill="none" stroke="#28774e" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M719 302C710 333 694 351 698 380m21-77c11 29 20 47 18 77m-20-57c-4 20-3 34 3 49" fill="none" stroke="#d7b379" strokeWidth="4" strokeLinecap="round"/>
      <path d="M719 254 C684 248 671 226 672 201 C699 205 715 222 719 254Z" fill="#42a873"/><path d="M721 231 C749 222 761 202 760 180 C737 183 724 201 721 231Z" fill="#27895b"/><path d="M718 278 C689 276 679 264 676 247 C696 247 711 258 718 278Z" fill="#65bd79"/>
      {/* Moisture halo grows/darkens as the virtual soil absorbs water. */}
      <ellipse cx="890" cy="356" rx={56 + moisture * .72} ry={22 + moisture * .2} fill="#5cb4c8" opacity={.04 + moisture / 330} className="soil-color-transition"/>
      <path d="M839 345q22-10 42 0t42 0t42 0" fill="none" stroke="#8ad0da" strokeWidth="4" opacity={moisture / 175} className="soil-color-transition"/>
      <image href="/components/soil-moisture.svg" x="824" y="194" width="132" height="285" preserveAspectRatio="none" filter="url(#board-shadow)"/>
      <g fontFamily="Arial,sans-serif" fontSize="16" fontWeight="700" fill="#2a4550"><text x="818" y="184">YL-69 SENSOR</text><text x="595" y="522">SOIL BED</text></g>
      {/* Watering can and a visible pour stream */}
      <g className={pouring ? "watering-can watering-can-active" : "watering-can"}>
        <path d="M548 192h63q11 0 11 11v32q0 11-11 11h-63q-10 0-10-11v-32q0-11 10-11z" fill="#3297ac" stroke="#176d80" strokeWidth="5"/>
        <path d="M552 193c0-31 55-31 55 0M622 211l35 16-5 11-35-12" fill="none" stroke="#176d80" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M538 215h-15v17h15" fill="none" stroke="#176d80" strokeWidth="7" strokeLinecap="round"/>
        <path d="M554 200h48" stroke="#8ad3df" strokeWidth="4" opacity=".7"/>
      </g>
      {pouring && <g className="water-pour-animation"><path d="M654 239C663 270 625 288 649 321" fill="none" stroke="#48b9df" strokeWidth="8" strokeLinecap="round" strokeDasharray="13 8"/><circle cx="649" cy="305" r="6" fill="#46c3e8"/><circle cx="639" cy="283" r="4" fill="#88e0f2"/><ellipse cx="650" cy="327" rx="17" ry="5" fill="#8ce0ea" opacity=".85"/></g>}
      <g fontFamily="Arial,sans-serif" fontSize="15" fill="#43606b"><text x="48" y="198">CONTROL BOARD</text></g>
    </svg>
    {pouring && <div className="absolute bottom-[23%] left-[57%] rounded-full bg-sky-900/80 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">Water soaking into soil</div>}
    <div className="absolute bottom-3 right-3 rounded-xl border border-white/80 bg-white/90 px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm">{moisture}% moisture · ADC {Math.round(900 - moisture * 6)}</div>
  </div>;
}

function WireState({ label, connected, color }: { label: string; connected: boolean; color: string }) {
  return <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-sm"><span className={`h-2.5 w-2.5 rounded-full ${color} ${connected ? "ring-2 ring-offset-1 ring-slate-300" : "opacity-35"}`} /><span className="flex-1 text-slate-700">{label}</span><span className={`text-xs font-medium ${connected ? "text-emerald-700" : "text-slate-400"}`}>{connected ? "Connected" : "Open"}</span></div>;
}

type RoadDirection = "north" | "east" | "south" | "west";
type TrafficLayout = "single" | "four-way";
type TrafficControlMode = "automatic" | "driver";
const roadDirections: RoadDirection[] = ["north", "east", "south", "west"];

function TrafficScene({ onRun }: { onRun: () => void }) {
  const [state, setState] = useState<TrafficSignalState>(getTrafficSignalState);
  const [circuit, setCircuit] = useState(readSceneCircuit);
  const [layout, setLayout] = useState<TrafficLayout>("four-way");
  const [controlMode, setControlMode] = useState<TrafficControlMode>("automatic");
  const [sensorApproach, setSensorApproach] = useState<RoadDirection>("north");
  const [driverApproach, setDriverApproach] = useState<RoadDirection>("west");
  const [driverActive, setDriverActive] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const positionsRef = useRef<Record<RoadDirection, number>>({ north: 10, east: 10, south: 10, west: 10 });
  const [positions, setPositions] = useState(positionsRef.current);
  const audioRef = useRef<AudioContext | null>(null);
  const wiring = getTrafficWiring(circuit);
  const simulationRef = useRef({ layout, controlMode, sensorApproach, driverApproach, driverActive });
  simulationRef.current = { layout, controlMode, sensorApproach, driverApproach, driverActive };

  useEffect(() => subscribeTrafficSignals(setState), []);
  useEffect(() => {
    if (state.hasLiveOutput) return;
    const phases: { group: "northSouth" | "eastWest" | "all"; color: "green" | "yellow" | "red"; duration: number }[] = [
      { group: "northSouth", color: "green", duration: 6000 },
      { group: "northSouth", color: "yellow", duration: 1000 },
      { group: "all", color: "red", duration: 500 },
      { group: "eastWest", color: "green", duration: 6000 },
      { group: "eastWest", color: "yellow", duration: 1000 },
      { group: "all", color: "red", duration: 500 },
    ];
    let timer = 0;
    let index = 0;
    let phaseStarted = Date.now();
    let northSouthDemandUntil = 0;
    const tick = () => {
      if (getTrafficSignalState().hasLiveOutput) return;
      const now = Date.now();
      const inputs = getTrafficSignalState();
      if (inputs.irDetected || (inputs.distanceCm > 2 && inputs.distanceCm < 80)) northSouthDemandUntil = now + 5000;
      let phase = phases[index];
      const holdForVehicle = phase.group === "northSouth" && phase.color === "green" && now < northSouthDemandUntil;
      if (now - phaseStarted >= phase.duration && !holdForVehicle) {
        index = (index + 1) % phases.length;
        phaseStarted = now;
        phase = phases[index];
      }
      setTrafficPreviewPhase(phase.group, phase.color);
      timer = window.setTimeout(tick, 100);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [state.hasLiveOutput]);
  useEffect(() => {
    const refresh = () => setCircuit(readSceneCircuit());
    window.addEventListener("arduino-lab:circuit-updated", refresh);
    return () => window.removeEventListener("arduino-lab:circuit-updated", refresh);
  }, []);
  useEffect(() => { configureTrafficPins(wiring.pins); }, [
    wiring.pins.northSouth.red, wiring.pins.northSouth.yellow, wiring.pins.northSouth.green,
    wiring.pins.eastWest.red, wiring.pins.eastWest.yellow, wiring.pins.eastWest.green,
    wiring.pins.ir, wiring.pins.trig, wiring.pins.echo,
  ]);

  useEffect(() => {
    let frame = 0;
    let previousTime = performance.now();
    const tick = (now: number) => {
      const seconds = Math.min((now - previousTime) / 1000, 0.05);
      previousTime = now;
      const traffic = getTrafficSignalState();
      const controls = simulationRef.current;
      const next = { ...positionsRef.current };
      roadDirections.forEach((direction) => {
        if (controls.layout === "single" && (direction === "east" || direction === "west")) return;
        const northSouth = direction === "north" || direction === "south";
        const green = northSouth ? traffic.northSouth.green : traffic.eastWest.green;
        const driverHasControl = controls.controlMode === "driver" && controls.driverActive && controls.driverApproach === direction;
        const mayCross = green && (controls.controlMode === "automatic" || driverHasControl);
        const stopLine = northSouth ? 60 : direction === "west" ? 67 : 71;
        const alreadyInJunction = next[direction] > stopLine;
        let progress = next[direction] + (mayCross || alreadyInJunction ? 38 : 15) * seconds;
        if (!mayCross && !alreadyInJunction) progress = Math.min(progress, stopLine);
        const exitAfter = northSouth ? 240 : 245;
        if (mayCross && progress > exitAfter) progress = 10;
        next[direction] = progress;
      });
      positionsRef.current = next;
      setPositions(next);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const updateSensors = () => {
      const progress = positionsRef.current[sensorApproach];
      const inSensorRange = progress >= 0 && progress <= 105;
      const distance = inSensorRange ? Math.max(5, Math.min(140, Math.round((105 - progress) * 2.4))) : 140;
      updateTrafficSensorState(distance, progress >= 57 && progress <= 100);
    };
    updateSensors();
    const timer = window.setInterval(updateSensors, 120);
    return () => window.clearInterval(timer);
  }, [sensorApproach]);

  useEffect(() => () => { void audioRef.current?.close(); }, []);
  useEffect(() => {
    if (!soundEnabled || !state.hasLiveOutput) return;
    const ping = () => {
      const context = audioRef.current;
      if (!context || context.state !== "running") return;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 760;
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.035, context.currentTime + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.085);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.09);
    };
    ping();
    const timer = window.setInterval(ping, 850);
    return () => window.clearInterval(timer);
  }, [soundEnabled, state.hasLiveOutput]);

  const toggleSound = async () => {
    if (soundEnabled) { setSoundEnabled(false); return; }
    const AudioContextClass = window.AudioContext;
    if (!AudioContextClass) return;
    const audio = audioRef.current ?? new AudioContextClass();
    audioRef.current = audio;
    await audio.resume();
    setSoundEnabled(true);
  };

  const approachName: Record<RoadDirection, string> = { north: "North approach", east: "East approach", south: "South approach", west: "West approach" };
  const sensorLocations: Record<RoadDirection, { x: number; y: number; rotation: number }> = {
    west: { x: 42, y: 118, rotation: 0 }, east: { x: 757, y: 386, rotation: 180 },
    north: { x: 562, y: 74, rotation: 90 }, south: { x: 562, y: 405, rotation: 90 },
  };
  const carPlaces: Record<RoadDirection, { x: number; y: number; rotation: number; color: string }> = {
    west: { x: 15 + positions.west * 3.7, y: 232, rotation: 90, color: "#2586B7" },
    east: { x: 885 - positions.east * 3.7, y: 326, rotation: -90, color: "#E56854" },
    north: { x: 405, y: 8 + positions.north * 2.45, rotation: 180, color: "#D9A83A" },
    south: { x: 495, y: 552 - positions.south * 2.45, rotation: 0, color: "#725AB5" },
  };
  return <>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">Environment lab / Mobility</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Traffic control lab</h1><p className="mt-2 max-w-2xl text-slate-600">Start with one road, then switch to a four-way intersection. Choose automatic traffic or drive a car yourself.</p></div>
      <span className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-xs font-medium ${state.hasLiveOutput ? "bg-white text-slate-700 ring-1 ring-slate-200" : "bg-amber-50 text-amber-800 ring-1 ring-amber-200"}`}><span className={`h-2 w-2 rounded-full ${state.hasLiveOutput ? "bg-emerald-500" : "bg-amber-500"}`} />{state.hasLiveOutput ? "Arduino sketch is driving the lights" : "Preview · run the sketch for Arduino control"}</span>
    </div>
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5"><div><h2 className="font-semibold">{layout === "four-way" ? "Four-way signalized junction" : "Single-road traffic light"}</h2><p className="text-sm text-slate-500">Cars approach, wait at red, and move when their signal turns green.</p></div><div className="flex flex-wrap gap-2 text-xs text-slate-600"><PinPill label="N/S red" pin={state.pins.northSouth.red} color="bg-rose-500"/><PinPill label="E/W red" pin={state.pins.eastWest.red} color="bg-rose-500"/></div></div>
      <div className="grid 2xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="relative min-w-0 bg-[#E8F1EC] p-2 sm:p-4">
          <svg viewBox="0 0 900 560" preserveAspectRatio="xMidYMid meet" className="block h-[340px] w-full sm:h-[440px] lg:h-[500px]" role="img" aria-label="Compact four-way traffic intersection with traffic lights, moving vehicles, an Arduino controller, and selectable sensor placement">
            <defs>
              <linearGradient id="junction-sky" x2="0" y2="1"><stop stopColor="#D5EAF0"/><stop offset="1" stopColor="#EAF1E6"/></linearGradient>
              <linearGradient id="junction-road" x2="0" y2="1"><stop stopColor="#414B55"/><stop offset="1" stopColor="#2B3540"/></linearGradient>
              <filter id="junction-shadow" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#1D3038" floodOpacity=".24"/></filter>
            </defs>
            <rect width="900" height="560" rx="18" fill="url(#junction-sky)"/>
            <path d="M0 145h900v415H0z" fill="#A9C9A7"/>
            <path d="M32 91h105v54H32zM154 77h112v68H154zM635 93h97v52h-97zM756 72h105v73H756z" fill="#D4DFDB"/>
            <path d="M43 112h83m-83 11h83m40-22h91m-91 11h91m-91 11h91m390-11h73m-73 11h73m48-20h81m-81 11h81" stroke="#B4C3BE" strokeWidth="4"/>
            {layout === "four-way" ? <><path d="M0 190h900v180H0z" fill="url(#junction-road)"/><path d="M350 0h200v560H350z" fill="url(#junction-road)"/></> : <path d="M350 0h200v560H350z" fill="url(#junction-road)"/>}
            {layout === "four-way" ? <g stroke="#E4C978" strokeWidth="4" strokeDasharray="22 20"><path d="M0 280h350M550 280h350"/><path d="M450 0v190M450 370v190"/></g> : <path d="M450 0v560" stroke="#E4C978" strokeWidth="4" strokeDasharray="22 20"/>}
            {layout === "four-way" && <g fill="#F7F8F6" opacity=".96">{Array.from({length:7},(_,i)=><rect key={`w${i}`} x={304+i*7} y="190" width="4" height="180" rx="1"/>)}{Array.from({length:7},(_,i)=><rect key={`e${i}`} x={592+i*7} y="190" width="4" height="180" rx="1"/>)}{Array.from({length:7},(_,i)=><rect key={`n${i}`} x="350" y={145+i*6} width="200" height="3" rx="1"/>)}{Array.from({length:7},(_,i)=><rect key={`s${i}`} x="350" y={378+i*6} width="200" height="3" rx="1"/>)}</g>}
            {layout === "four-way" && <g stroke="#F8FAFC" strokeWidth="4"><path d="M296 190v180M589 190v180M350 190h200M350 370h200"/></g>}
            {layout === "single" && <g stroke="#F8FAFC" strokeWidth="4"><path d="M350 190h200M350 370h200"/></g>}
            <g fill="#438568"><circle cx="80" cy="174" r="25"/><circle cx="110" cy="170" r="21"/><circle cx="792" cy="171" r="26"/><circle cx="823" cy="167" r="20"/></g>
            <g stroke="#795F46" strokeWidth="7"><path d="M96 172v28M805 170v30"/></g>
            {layout === "four-way" && <>
              <TrafficSignalHead x={283} y={158} signal={state.eastWest}/><TrafficSignalHead x={570} y={336} signal={state.eastWest}/>
              <TrafficSignalHead x={565} y={145} signal={state.northSouth}/><TrafficSignalHead x={287} y={341} signal={state.northSouth}/>
            </>}
            {layout === "single" && <TrafficSignalHead x={565} y={145} signal={state.northSouth}/>}
            {roadDirections.filter((direction) => layout === "four-way" || direction === "north" || direction === "south").map((direction) => {
              const car = carPlaces[direction];
              return <g key={direction} transform={`translate(${car.x} ${car.y}) rotate(${car.rotation}) scale(.7)`}><RoadCar color={car.color}/></g>;
            })}
            {(() => {
              const sensor = sensorLocations[sensorApproach];
              return <g transform={`translate(${sensor.x} ${sensor.y}) rotate(${sensor.rotation})`}>
                <rect x="-8" y="-10" width="116" height="58" rx="12" fill="#F8FBFB" stroke="#82969B" strokeWidth="2" filter="url(#junction-shadow)"/>
                <image href="/components/ir-sensor.svg" x="0" y="-4" width="46" height="42" preserveAspectRatio="xMidYMid meet"/>
                <image href="/components/hc-sr04.svg" x="51" y="0" width="49" height="36" preserveAspectRatio="xMidYMid meet"/>
                <circle cx="104" cy="19" r="5" fill={state.irDetected ? "#F43F5E" : "#CBD5E1"}/>
                <g fill="none" stroke="#38BDF8" strokeWidth="2.5" opacity=".85"><path d="M57 42q-12 12 0 24"/><path d="M70 42q-22 20 0 40"/></g>
              </g>;
            })()}
            <g filter="url(#junction-shadow)"><rect x="674" y="404" width="199" height="131" rx="15" fill="#F5F8F7" stroke="#8BA0A4" strokeWidth="3"/><text x="692" y="425" fill="#37525A" fontFamily="Arial,sans-serif" fontSize="12" fontWeight="700">CONTROL CABINET · UNO</text><image href="/arduino-uno.png" x="696" y="431" width="153" height="94" preserveAspectRatio="xMidYMid meet"/></g>
            <g transform="translate(20 523)"><circle cx="6" cy="0" r="4.5" fill={state.northSouth.green || state.eastWest.green ? "#059669" : state.northSouth.yellow || state.eastWest.yellow ? "#F59E0B" : "#64748B"}/><text x="17" y="4" fill="#28434C" fontFamily="Arial,sans-serif" fontSize="12" fontWeight="700">{state.northSouth.green || state.eastWest.green ? "GREEN PHASE · TRAFFIC MOVING" : state.northSouth.yellow || state.eastWest.yellow ? "YELLOW PHASE · CLEARING" : "ALL-RED CLEARANCE · WAIT FOR NEXT GREEN"}</text></g>
          </svg>
          <div className="absolute left-5 top-5 flex items-center gap-2 rounded-full border border-white/70 bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm"><Activity className="h-3.5 w-3.5 text-teal-700"/>{state.hasLiveOutput ? "Live Arduino output" : "Automatic light preview"}</div>
          <div className="absolute bottom-5 left-5 rounded-lg border border-white/70 bg-white/90 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm">{approachName[sensorApproach]} · {state.distanceCm} cm · {state.irDetected ? "detected" : "clear"}</div>
        </div>
        <aside className="space-y-4 border-t border-slate-200 bg-slate-50 p-4 2xl:border-l 2xl:border-t-0">
          <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Road layout</p><div className="grid grid-cols-2 gap-2"><ModeButton active={layout === "single"} onClick={() => { setLayout("single"); if (sensorApproach !== "north" && sensorApproach !== "south") setSensorApproach("north"); if (driverApproach !== "north" && driverApproach !== "south") setDriverApproach("north"); }}>One road</ModeButton><ModeButton active={layout === "four-way"} onClick={() => setLayout("four-way")}>Four-way</ModeButton></div></div>
          <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Vehicle control</p><div className="grid grid-cols-2 gap-2"><ModeButton active={controlMode === "automatic"} onClick={() => { setControlMode("automatic"); setDriverActive(false); }}>Automatic</ModeButton><ModeButton active={controlMode === "driver"} onClick={() => setControlMode("driver")}>Driver mode</ModeButton></div><p className="mt-2 text-xs leading-5 text-slate-500">{controlMode === "automatic" ? "Cars approach on their own, stop on red, and cross on green." : "Choose an approach, then hold Drive. The signal still prevents crossing on red."}</p></div>
          {controlMode === "driver" && <div className="rounded-xl border border-slate-200 bg-white p-3"><label htmlFor="driver-approach" className="text-xs font-medium text-slate-600">Drive from</label><select id="driver-approach" value={driverApproach} onChange={(event) => setDriverApproach(event.target.value as RoadDirection)} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">{roadDirections.filter((direction) => layout === "four-way" || direction === "north" || direction === "south").map((direction) => <option key={direction} value={direction}>{direction[0].toUpperCase()+direction.slice(1)}</option>)}</select><button type="button" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); setDriverActive(true); }} onPointerUp={() => setDriverActive(false)} onPointerCancel={() => setDriverActive(false)} onPointerLeave={() => setDriverActive(false)} onKeyDown={(event) => { if (event.key === " ") setDriverActive(true); }} onKeyUp={() => setDriverActive(false)} className="mt-3 w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">{driverActive ? "Driving… release to brake" : "Hold to drive"}</button></div>}
          <div className="rounded-xl border border-teal-100 bg-teal-50/70 p-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold uppercase tracking-wide text-teal-900">Signal timing</p><span className="rounded-full bg-white px-2 py-1 text-[11px] font-semibold text-teal-800">{state.northSouth.green ? "N/S green · move" : state.northSouth.yellow ? "N/S yellow · clear" : state.eastWest.green ? "E/W green · move" : state.eastWest.yellow ? "E/W yellow · clear" : "All red · clear junction"}</span></div><p className="mt-2 text-xs leading-5 text-slate-700">{state.hasLiveOutput ? "Live timings follow the uploaded Arduino sketch." : "Cycle: green 6 s → yellow 1 s → all red 0.5 s, then the other road. A north/south sensor request can extend green by 5 s."}</p><p className="mt-1 text-[11px] leading-4 text-slate-500">Cars stop before the line on red. Cars already inside finish crossing before the next approach moves.</p></div><div><div className="mb-2 flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Sensor approach</p><span className="text-xs font-medium text-teal-700">{approachName[sensorApproach]}</span></div><div className="grid grid-cols-2 gap-1.5">{(["north","south"] as RoadDirection[]).map((direction) => <button type="button" key={direction} onClick={() => setSensorApproach(direction)} aria-pressed={sensorApproach === direction} className={`rounded-lg border px-2 py-2 text-xs font-medium capitalize ${sensorApproach === direction ? "border-teal-600 bg-teal-50 text-teal-800" : "border-slate-200 bg-white text-slate-600 hover:border-slate-400"}`}>{direction}</button>)}</div><p className="mt-2 text-xs leading-5 text-slate-500">IR checks the stop line; HC-SR04 measures the selected north/south approach. Together they request a north/south green.</p></div>
          <div className="grid grid-cols-2 gap-2"><MiniReading icon={<Waves className="h-3.5 w-3.5"/>} label="Ultrasonic" value={`${state.distanceCm} cm`} connected={wiring.ultrasonicVcc && wiring.ultrasonicGnd && wiring.ultrasonicTrig && wiring.ultrasonicEcho}/><MiniReading icon={<Radio className="h-3.5 w-3.5"/>} label="IR detector" value={state.irDetected ? "Vehicle" : "Clear"} connected={wiring.irVcc && wiring.irGnd && wiring.irOut}/></div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">LED and sensor wiring</span><span className={`text-xs ${circuit.hasBoard ? "text-emerald-700" : "text-slate-400"}`}>{circuit.hasBoard ? "Arduino in circuit" : "Preview map"}</span></div>
            <div className="mt-3 space-y-2.5">
              <TrafficWiringGroup title="North / South signal" pins={state.pins.northSouth} connected={wiring.northSouth}/>
              <TrafficWiringGroup title="East / West signal" pins={state.pins.eastWest} connected={wiring.eastWest}/>
              <div className="rounded-lg border border-slate-100 p-2"><p className="mb-1.5 text-[11px] font-semibold text-slate-600">Sensors · shared 5V and GND</p><div className="space-y-1.5"><WireState label={`IR: VCC → 5V · OUT → D${state.pins.ir} · GND`} connected={wiring.irVcc && wiring.irGnd && wiring.irOut} color="bg-emerald-500"/><WireState label={`HC-SR04: VCC → 5V · TRIG → D${state.pins.trig} · ECHO → D${state.pins.echo} · GND`} connected={wiring.ultrasonicVcc && wiring.ultrasonicGnd && wiring.ultrasonicTrig && wiring.ultrasonicEcho} color="bg-sky-500"/></div></div>
            </div>
          </div>
          <button type="button" onClick={toggleSound} aria-pressed={soundEnabled} className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 hover:border-teal-400"><span className="flex items-center gap-2">{soundEnabled ? <Volume2 className="h-4 w-4 text-teal-700"/> : <VolumeX className="h-4 w-4"/>}Sensor audio cue</span><span className="text-xs text-slate-500">{soundEnabled ? "On" : "Off"}</span></button>
          <details className="rounded-xl border border-slate-200 bg-white p-3"><summary className="cursor-pointer text-sm font-medium text-slate-800">Arduino sketch &amp; compiler</summary><pre className="mt-2 max-h-44 overflow-auto rounded-lg bg-slate-950 p-3 text-[10px] leading-4 text-emerald-100">{circuit.code?.trim() || "Build a traffic design in the circuit assistant to generate the sensor-aware sketch."}</pre><button type="button" onClick={onRun} disabled={!circuit.code?.trim()} className="mt-2 w-full rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45">Compile &amp; run sketch</button></details>
        </aside>
      </div>
      <div className="grid gap-3 border-t border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <TrafficStatus color="red" active={state.northSouth.red} name="North / South · Red" pin={`D${state.pins.northSouth.red}`}/>
        <TrafficStatus color="yellow" active={state.northSouth.yellow} name="North / South · Yellow" pin={`D${state.pins.northSouth.yellow}`}/>
        <TrafficStatus color="green" active={state.northSouth.green} name="North / South · Green" pin={`D${state.pins.northSouth.green}`}/>
        <TrafficStatus color="red" active={state.eastWest.red} name="East / West · Red" pin={`D${state.pins.eastWest.red}`}/>
        <TrafficStatus color="yellow" active={state.eastWest.yellow} name="East / West · Yellow" pin={`D${state.pins.eastWest.yellow}`}/>
        <TrafficStatus color="green" active={state.eastWest.green} name="East / West · Green" pin={`D${state.pins.eastWest.green}`}/>
      </div>
    </section>
    <p className="flex items-start gap-2 text-xs leading-5 text-slate-500"><CloudSun className="mt-0.5 h-4 w-4 shrink-0"/>The scene is a virtual experiment: the HC-SR04 model estimates distance from the selected approach, and the IR module reports stop-line occupancy. The ultrasonic carrier is 40 kHz, so the optional audible cue is a UI sound, not the actual ultrasound.</p>
  </>;
}

function ReadingCard({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4"><div className="flex items-center gap-2 text-xs font-medium text-slate-500">{icon}{label}</div><p className="mt-2 text-xl font-semibold tracking-tight">{value}</p></div>;
}

function TrafficSignalHead({ x, y, signal }: { x: number; y: number; signal: TrafficSignalState["northSouth"] }) {
  const colors: (keyof TrafficSignalState["northSouth"])[] = ["red", "yellow", "green"];
  const fills = { red: "#F43F5E", yellow: "#FBBF24", green: "#34D399" };
  return <g filter="url(#junction-shadow)"><rect x={x} y={y} width="28" height="76" rx="9" fill="#202A33" stroke="#111923" strokeWidth="3"/>{colors.map((color, index) => <g key={color}><circle cx={x + 14} cy={y + 15 + index * 23} r="8" fill={fills[color]} opacity={signal[color] ? 1 : .2} stroke="#64748B" strokeWidth="1.5"/>{signal[color] && <circle cx={x + 14} cy={y + 15 + index * 23} r="12" fill={fills[color]} opacity=".16"/>}</g>)}</g>;
}

function RoadCar({ color }: { color: string }) {
  return <g filter="url(#junction-shadow)"><path d="M-13 31-17 19v-35q0-8 5-15l5-8q2-4 7-4h2q5 0 7 4l5 8q5 7 5 15v35l-4 12z" fill={color} stroke="#1F2937" strokeWidth="2.5"/><path d="M-10-22q2-8 7-9h6q5 1 7 9v11h-20z" fill="#CDE7EF" stroke="#54717A" strokeWidth="1.5"/><path d="M-9-7h18v19H-9z" fill="#E7F2F4" stroke="#54717A" strokeWidth="1.5"/><path d="M-9 15h18q-1 8-5 10H-4q-4-2-5-10z" fill="#B8D8E1" stroke="#54717A" strokeWidth="1.5"/><path d="M-15-23h-5v13h5m15-13h5v13h-5m-15 35h-5v13h5m15-13h5v13h-5" fill="#17232B"/><path d="M-10-38h6m8 0h6" stroke="#FFF2A8" strokeWidth="3.5" strokeLinecap="round"/><path d="M-10 29h6m8 0h6" stroke="#FB7185" strokeWidth="3" strokeLinecap="round"/></g>;
}

function PinPill({ label, pin, color }: { label: string; pin: number; color: string }) {
  return <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5"><span className={`h-2 w-2 rounded-full ${color}`}/>{label} · D{pin}</span>;
}

function ModeButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-pressed={active} onClick={onClick} className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${active ? "border-teal-700 bg-teal-700 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-teal-400"}`}>{children}</button>;
}

function MiniReading({ icon, label, value, connected }: { icon: ReactNode; label: string; value: string; connected: boolean }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-3"><div className="flex items-center gap-1.5 text-[11px] text-slate-500">{icon}{label}<span className={`ml-auto h-2 w-2 rounded-full ${connected ? "bg-emerald-500" : "bg-amber-400"}`}/></div><p className="mt-1.5 text-sm font-semibold text-slate-800">{value}</p></div>;
}

function SensorStatus({ icon, title, value, pin, connected }: { icon: ReactNode; title: string; value: string; pin: string; connected: boolean }) {
  return <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4"><div className="flex items-center gap-2 text-xs font-medium text-slate-500">{icon}{title}<span className={`ml-auto rounded-full px-2 py-0.5 ${connected ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>{connected ? "Wired" : "Open"}</span></div><p className="mt-2 text-lg font-semibold tracking-tight">{value}</p><p className="mt-1 text-xs text-slate-500">{pin}</p></div>;
}

function TrafficWiringGroup({ title, pins, connected }: { title: string; pins: TrafficPinMap["northSouth"]; connected: boolean }) {
  const rows = [
    { label: "Red", pin: pins.red, wire: "bg-rose-300", lamp: "bg-rose-500" },
    { label: "Yellow", pin: pins.yellow, wire: "bg-amber-300", lamp: "bg-amber-400" },
    { label: "Green", pin: pins.green, wire: "bg-emerald-300", lamp: "bg-emerald-500" },
  ];
  return <div className="rounded-lg border border-slate-100 p-2">
    <div className="mb-1.5 flex items-center justify-between gap-2"><span className="text-[11px] font-semibold text-slate-700">{title}</span><span className={`text-[10px] font-medium ${connected ? "text-emerald-700" : "text-amber-700"}`}>{connected ? "Connected" : "Check wiring"}</span></div>
    <div className="space-y-1">{rows.map((row) => <div key={row.label} className="flex items-center gap-1.5 rounded-md bg-slate-50 px-1.5 py-1">
      <code className="w-7 shrink-0 text-[10px] font-semibold text-slate-700">D{row.pin}</code><span className={`h-0.5 min-w-1 flex-1 ${row.wire}`}/><span className="shrink-0 rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-[9px] font-semibold text-amber-900">220 Ω</span><span className={`h-0.5 min-w-1 flex-1 ${row.wire}`}/><span className={`h-3 w-3 shrink-0 rounded-full border border-white ring-1 ring-slate-300 ${connected ? row.lamp : "bg-slate-300"}`}/><span className="w-8 shrink-0 text-[9px] text-slate-600">LED</span>
    </div>)}</div>
    <p className="mt-1.5 text-[10px] text-slate-500">Each LED cathode → Uno GND</p>
  </div>;
}

function TrafficStatus({ color, active, name, pin }: { color: "red" | "yellow" | "green"; active: boolean; name: string; pin: string }) {
  const colors = { red: "bg-rose-500", yellow: "bg-amber-400", green: "bg-emerald-500" };
  return <div className={`flex items-center gap-3 rounded-2xl border p-4 ${active ? "border-slate-200 bg-white shadow-sm" : "border-slate-100 bg-slate-50/70"}`}><span className={`h-4 w-4 rounded-full ${colors[color]} ${active ? "ring-4 ring-slate-100" : "opacity-30"}`} /><div className="flex-1"><p className="font-medium">{name}</p><p className="text-xs text-slate-500">{pin}</p></div><span className={`text-xs font-semibold ${active ? "text-emerald-700" : "text-slate-400"}`}>{active ? "ON" : "OFF"}</span></div>;
}
