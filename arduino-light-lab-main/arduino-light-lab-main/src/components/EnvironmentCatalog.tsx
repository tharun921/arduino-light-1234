import { Activity, ArrowRight, Car, Droplets, Sprout, Waves } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";

const environments = [
  {
    id: "traffic",
    title: "Traffic control",
    category: "Mobility & control",
    description: "Explore a signalized junction. Watch cars approach, obey the lights, and respond to IR and ultrasonic sensors.",
    parts: "Arduino · 6 signal LEDs · IR · HC-SR04",
    icon: Car,
    tone: "bg-amber-50 text-amber-800",
    route: "/environment/traffic",
  },
  {
    id: "soil-moisture",
    title: "Soil moisture",
    category: "Sensors & environment",
    description: "Place the probe in a soil bed, add water, and see the sensor reading change for the Arduino.",
    parts: "Arduino · YL-69 soil probe · analog input",
    icon: Sprout,
    tone: "bg-emerald-50 text-emerald-800",
    route: "/environment/soil-moisture",
  },
  {
    id: "ultrasonic",
    title: "Ultrasonic distance",
    category: "Sensors & environment",
    description: "Move a target in front of the HC-SR04 and follow the echo time and distance reading.",
    parts: "Arduino · HC-SR04 · TRIG / ECHO",
    icon: Waves,
    tone: "bg-sky-50 text-sky-800",
    route: "/environment/ultrasonic",
  },
];

function readCircuitParts() {
  try {
    const saved = localStorage.getItem("arduino-circuit");
    const circuit = saved ? JSON.parse(saved) as { components?: { id?: string }[] } : null;
    return circuit?.components?.map((part) => part.id).filter((id): id is string => !!id) ?? [];
  } catch {
    return [];
  }
}

export function EnvironmentCatalog() {
  const navigate = useNavigate();
  const circuitParts = readCircuitParts();
  const inCircuit = (id: string) => id === "traffic"
    ? ["led-red", "led-yellow", "led-green"].every((part) => circuitParts.filter((present) => present === part).length >= 2) && circuitParts.includes("ir-sensor") && circuitParts.includes("hc-sr04")
    : circuitParts.includes(id === "soil-moisture" ? "soil-moisture" : "hc-sr04");

  return <div className="fixed inset-0 z-50 overflow-y-auto bg-[#f5f7f5] text-slate-900">
    <header className="sticky top-0 z-10 flex h-[68px] items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-8">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white"><Activity className="h-5 w-5"/></div>
        <div><p className="text-sm font-semibold">Arduino Light Lab</p><p className="text-xs text-slate-500">Environment library</p></div>
      </div>
      <Button variant="outline" size="sm" onClick={() => navigate("/")}>Back to circuit</Button>
    </header>

    <main className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-8 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">Interactive environments</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Choose a lab</h1><p className="mt-2 max-w-2xl text-slate-600">Open a scene to explore how the circuit behaves in its real-world setting. Each lab shows the components, wiring, and live readings together.</p></div>
        <span className="rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600">{environments.length} labs available</span>
      </div>

      <section aria-label="Available environment labs" className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {environments.map((environment) => {
          const Icon = environment.icon;
          const ready = inCircuit(environment.id);
          return <article key={environment.id} className="group flex min-h-[300px] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-teal-200 hover:shadow-md">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-5">
              <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${environment.tone}`}><Icon className="h-6 w-6"/></div>
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${ready ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{ready ? "In current circuit" : "Preview available"}</span>
            </div>
            <div className="flex flex-1 flex-col p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{environment.category}</p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight">{environment.title}</h2>
              <p className="mt-2 flex-1 text-sm leading-6 text-slate-600">{environment.description}</p>
              <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">{environment.parts}</p>
              <Button className="mt-4 w-full justify-between" onClick={() => navigate(environment.route)}>Open environment <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5"/></Button>
            </div>
          </article>;
        })}
      </section>

      <div className="flex items-start gap-3 rounded-2xl border border-teal-100 bg-teal-50/70 p-4 text-sm leading-6 text-teal-950"><Droplets className="mt-1 h-4 w-4 shrink-0 text-teal-700"/><p>Labs are available as previews. Add the related parts to your circuit to connect the environment controls to your Arduino sketch.</p></div>
    </main>
  </div>;
}
