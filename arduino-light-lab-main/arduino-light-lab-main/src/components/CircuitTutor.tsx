import { useMemo } from "react";
import type { PlacedComponent } from "@/types/components";
import { guide, type Link } from "./tutorGuide";

type Props = {
  part?: PlacedComponent;
  parts: PlacedComponent[];
  wires: Link[];
  code: string;
  focus: string[];
  highlight: (keys:string[]) => void;
  select: (id:string) => void;
  close: () => void;
};

export function CircuitTutor({part,parts,wires,code,focus,highlight,select}:Props) {
    const g = useMemo(()=>part ? guide(part,parts,wires,code) : null,[part,parts,wires,code]);
  return <div className="space-y-3 p-3"><p>{parts.length ? "Click a part on the canvas or choose one below." : "Add a component with + to explore it here."}</p>
    {!!parts.length && <select aria-label="Component to explain" className="w-full rounded border bg-background p-2"
      value={part?.instanceId ?? ""} onChange={e=>select(e.target.value)}>
      <option value="" disabled>Choose a component</option>
      {parts.map((p,i)=><option key={p.instanceId} value={p.instanceId}>{p.name} #{i+1}</option>)}
    </select>}
    {part && g && <>
      <p>{g.lesson}</p>
      <p className="text-xs text-muted-foreground">{g.status}</p>
      {!!g.checks.length && <section className="rounded border border-amber-500 p-3 space-y-2">
        <h3 className="font-semibold">Connections to check</h3>
        {g.checks.map(c=><p key={c.keys[0]}>{c.text} <button className="underline" onClick={()=>highlight(c.keys)}>Show pins</button></p>)}
      </section>}
      <section>
        <div className="flex justify-between"><h3 className="font-semibold">Pins & wires</h3>
          <button className="underline" onClick={()=>highlight([])}>Clear highlight</button></div>
        <p className="text-xs my-2">Select a pin to highlight its direct wires in purple. Further paths follow wires and resistors only.</p>
        <div className="max-h-60 overflow-auto">
          {g.pins.map(p=><button key={p.id} aria-pressed={focus.includes(p.id)}
            className={"w-full text-left border-b p-2 hover:bg-muted " + (focus.includes(p.id) ? "border-l-4 border-violet-500 bg-muted" : "")}
            onClick={()=>highlight([p.id])}>
            <b>{p.label}</b> · {p.role}
            <span className="block">{p.direct.join(", ") || "Unwired"}</span>
            {!!p.via.length && <span className="block text-xs">Further along the path · {p.via.join(", ")}</span>}
          </button>)}
        </div>
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">Possible sketch references</h3>
        <p className="text-xs">Text matches only. Variables, libraries and other calls can be missed. These lines do not confirm execution.</p>
        <pre className="max-h-32 overflow-auto text-xs">{g.matches.join("\n") || "No direct pin calls found."}</pre>
      </section>
    </>}
  </div>;
}
