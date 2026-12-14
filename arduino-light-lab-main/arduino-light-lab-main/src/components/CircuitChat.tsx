import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Sparkles, ArrowUp, X, Undo2 } from "lucide-react";
import { COMPONENT_DATA } from "@/config/componentsData";
import { CircuitTutor } from "./CircuitTutor";
import { guide } from "./tutorGuide";
import { identify, plan, recipes, type Design, type Intent } from "./circuitPlanner";

type Props = ComponentProps<typeof CircuitTutor> & {
  apply:(design:Design)=>void; undo:()=>void; canUndo:boolean; open:boolean;
};
type Message={user?:boolean;text:string;notes?:string[]};
const catalog=COMPONENT_DATA.map(p=>[p.id,p.pins.map(pin=>pin.id)]);

function formatComponentGuide(part: {name:string; id:string; instanceId:string; category?:string; description?:string; pins:{warning?:string; label?:string; type?:string}[]}, g: ReturnType<typeof guide>) {
  const pinDetails=g.pins.map((pin,index)=>{
    const wire=pin.direct.length?`Directly wired to ${pin.direct.join(", ")}.`:"No direct wire is present.";
    const path=pin.via.length?` Further path: ${pin.via.join(", ")}.`:"";
    const warning=part.pins[index]?.warning?` Pin note: ${part.pins[index].warning}`:"";
    const electricalType=part.pins[index]?.type?` (${part.pins[index].type} pin)`:"";
    return `• ${pin.label}${electricalType} — ${pin.role}. ${wire}${path}${warning}`;
  }).join("\n");
  const checks=g.checks.length?g.checks.map(check=>`• ${check.text}`).join("\n"):"No open-pin warning was found by the guide.";
  const sketch=g.matches.length?g.matches.join("\n"):"No matching direct pin call was found. This text scan is only a hint; it does not prove that the sketch runs.";
  const useGuidance=part.id==="arduino-uno"
    ? "The Uno is the development board; the ATmega328P is the microcontroller chip on it. The chip executes the compiled sketch. Digital pins can be configured as inputs or outputs, and analog inputs measure changing voltages. The board's USB connection is used for programming and serial communication. Match each pin used by the sketch to the board label and wire."
    : part.id==="esp32-devkit-v1"
      ? "The DevKit is a development board around an ESP32-WROOM module. GPIO pins connect peripherals to firmware, while Wi-Fi and Bluetooth are capabilities of the module. This project can compile an ESP32 firmware image, but its AVR8js browser simulator does not run that image. Follow the pin warnings and the board's 3.3 V logic requirement when planning hardware connections."
      : part.id.startsWith("stm32-")
        ? `This is the ${part.name} STM32 target. Use the pin names and Arduino aliases shown on this board. Compile uses its matching STM32duino board profile. Build & Simulate runs a limited source-level subset that can drive modeled GPIO-connected parts; it does not execute the compiled ARM binary or upload to hardware. These boards use 3.3 V GPIO, so check every module's logic-voltage requirements.`
      : part.category==="boards"
        ? "The microcontroller runs the sketch and exchanges signals through its labeled pins. Choose the matching board target when compiling, then make each sketch pin number agree with the wire on the canvas."
    : part.category==="sensors"
      ? "A sensor converts a physical condition into an electrical signal. In a typical project, its supply pins power the module and its signal pin goes to a compatible board input. The code reads that input, interprets the value, and decides what the rest of the project should do. Use the pin type and the module documentation to decide whether the signal is analog, digital, or a data-bus signal."
      : part.category==="displays"
        ? "A display receives commands and data from the microcontroller. The sketch must use a library and interface that match this display, and the signal wires must match the pins configured in the code. For a bus display, several devices may share data and clock lines, but each device still needs the correct address or selection method."
        : part.category==="actuators"
          ? "An actuator turns an electrical control signal into movement, sound, light, or switching. The sketch writes a control signal to the appropriate pin. Check the exact module documentation for its supply and drive requirements; a microcontroller pin is not automatically suitable for powering a load."
          : part.category==="communication"
            ? "A communication module exchanges data with the microcontroller through its interface. Match the interface pins and settings in the sketch, and check the module's logic-voltage and supply requirements before making a physical connection."
            : "Use the component's pin labels and role to place it in the circuit. Check the selected board, the signal direction, and any required current-limiting or pull-up parts in the component documentation.";
  const pinUsage=part.pins.map((pin,index)=>`${pin.label??g.pins[index]?.label??"Pin"}: ${g.pins[index]?.role??pin.type??"see module documentation"}`).join("; ");
  const placed=part.instanceId.startsWith("reference")?"This component is not placed on the canvas yet.":"The wiring lines below describe this canvas now.";
  const codeGuidance=part.id==="arduino-uno"
    ? "An Arduino sketch normally has setup(), which runs once after startup, and loop(), which repeats. In setup(), configure pins with pinMode(). In loop(), read an input or update an output. For example, digitalRead(pin) reads a digital input and digitalWrite(pin, HIGH/LOW) changes a digital output; use the actual pin number from this circuit."
    : part.id==="esp32-devkit-v1"
      ? "ESP32 sketches also commonly use setup() and loop(). Configure the selected GPIO and use an API suitable for the ESP32 core. The firmware can be built for the ESP32 target here, but the current browser runtime does not execute ESP32 firmware."
      : part.id.startsWith("stm32-")
        ? `Use this board's STM32duino pin names, such as pinMode(LED_BUILTIN, OUTPUT) or its printed PA/PB port names, and compile against the selected ${part.name} target. Build & Simulate supports a limited GPIO, delay, serial text, input-read, simple if/else, and high-level LCD subset. It does not execute the compiled ARM binary or support every STM32 peripheral/library yet.`
      : part.category==="boards"
        ? "The board runs setup() once and loop() repeatedly in a typical Arduino sketch. Configure each used pin, then read inputs or update outputs in the loop. Match the sketch's board target and pin names to the selected board."
        : part.category==="sensors"
          ? "Configure the connected signal as an input and read it with the API appropriate to its pin type. Convert the reading into a meaningful condition before controlling an output. Check the sketch references below against the actual wire; the guide cannot prove that the code is correct."
          : part.category==="displays"
            ? "Initialize the matching display library and interface, then send text or graphics using that library. Verify the configured pins and, for bus devices, the address shown by the module documentation."
            : "Use the API or library intended for this component and match its configured signal pin to the canvas. A text search can show likely pin references, but only a successful compile and observed run can establish that the sketch behaves as expected.";
  const overview=part.category==="boards"?g.lesson:`${part.description??g.lesson} ${g.lesson}`;
  return `${part.name}\n\nAt a glance\n${overview}\n\nHow to use it in a project\n${useGuidance}\n\nPin-by-pin guide\n${pinUsage}\n\nPins and current wiring\n${placed}\n${pinDetails}\n\nHow to use it from code\n${codeGuidance}\n\nSketch references\n${sketch}\n\nConnections and troubleshooting\n${checks}\n• Compare each wire with the pin configuration in the sketch.\n• Confirm supply voltage, signal-level compatibility, and any pull-up or current-limiting parts from the exact module documentation.\n• Check that the circuit has a shared ground where the signal interface requires it.\n• If a library is needed, install the library that matches the exact module and board.\n\nSimulation status\n${g.status}\n\nThe wiring guide reports direct connections separately from paths through resistors. It does not calculate voltage or current, confirm component ratings, prove code execution, or establish real-hardware accuracy.`;
}

export function CircuitChat(props:Props){
  const {part,parts,wires,code}=props;
  const [messages,setMessages]=useState<Message[]>([]);
  const [input,setInput]=useState("");
  const [ai,setAI]=useState(false);
  const [busy,setBusy]=useState(false);
  const log=useRef<HTMLDivElement>(null);
  const latest=useRef(props);
  latest.current=props;
  const request=useRef<AbortController>();
  useEffect(()=>()=>request.current?.abort(),[]);
  useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight},[messages,busy,props.open]);
  function say(text:string,notes?:string[],user=false){
    setMessages(prev=>[...prev,{text,notes,user}]);
  }
  const describePart=(p:typeof parts[number])=>{
    const metadata=COMPONENT_DATA.find(item=>item.id===p.id);
    return {instanceId:p.instanceId,id:p.id,name:p.name,category:metadata?.category,
      description:metadata?.description,
      pins:p.pins.map(pin=>({id:pin.id,label:pin.label,type:pin.type,direction:pin.direction,warning:pin.warning}))};
  };
  const workspaceContext={selected:part?describePart(part):null,
    parts:parts.map(describePart),
    wires:wires.map(w=>({from:w.startPinId,to:w.endPinId})),
    sketch:code.slice(0,5000)};
  const context=JSON.stringify({catalog,...workspaceContext});
  async function send(){
    const question=input.trim();
    if(!question||busy)return;
    setInput("");
    say(question,undefined,true);
    const q=question.toLowerCase().replace(/\b(?:desing|deisgn)\b/g,"design").replace(/\btrafic\b/g,"traffic");
    const ids=identify(q);
    const actionRequest=/\b(design|build|make|create|generate|connect|wire|add|include)\b/.test(q);
    const explain=/\b(how|why|explain|what|tell me about|teach|describe|details?|working principle|purpose|don't|do not|without building)\b/.test(q);
    const project=!explain && /\b(design|build|make|create|generate|want|need)\b/.test(q);
    const wire=!explain && /\b(connect|wire|attach)\b/.test(q);
    const hasTrafficLights=["led-red","led-yellow","led-green"].every(id=>parts.some(p=>p.id===id));
    const asksForTrafficSensor=/\b(ultrasonic|hc\s*sr04|ir sensor|infrared)\b/.test(q);
    const trafficFollowup=!explain && hasTrafficLights && asksForTrafficSensor && actionRequest;
    const mentionsTraffic=/\btraffic|intersection\b/.test(q);
    const mentionedBoardIds=ids.filter(id=>id==="arduino-uno"||id==="esp32-devkit-v1"||id.startsWith("stm32-"));
    const selectedBoardId=part&&(part.id==="arduino-uno"||part.id==="esp32-devkit-v1"||part.id.startsWith("stm32-"))?part.id:undefined;
    const boardIdsForProject=mentionedBoardIds.length?mentionedBoardIds:(selectedBoardId?[selectedBoardId]:[]);
    const hasStm32Target=mentionedBoardIds.some(id=>id.startsWith("stm32-"))||!!selectedBoardId?.startsWith("stm32-")||parts.some(item=>item.id.startsWith("stm32-"));
    const hasKnownStm32Parts=ids.some(id=>recipes.includes(id));
    const standaloneUltrasonic=!explain && !mentionsTraffic && /\b(ultrasonic|hc\s*sr04|distance sensor)\b/.test(q) && !trafficFollowup;
    const pin=q.match(/\b(?:d|pin\s*)(\d+)\b/);
    const requestedIds=ids.length?ids:(part?[part.id]:[]);
    const selectedPartMention=!!part&&/\b(this|it|selected|part|component|pin|board)\b/.test(q)&&explain;
    const componentQuestion=!project&&(ids.length>0||selectedPartMention);
    let componentTutorFallback=false;
    let intent:Intent|undefined;
    const simple=q.replace(/[.!?]/g,"").replace(/^(?:please |can you |could you )?(?:design|build|make|create|generate|i want|i need)(?: me)? (?:a |an |the )?/,"");
    const pair=q.trim().match(/^(?:please )?(?:wire|connect) ([\w-]+\.[\w-]+) to ([\w-]+\.[\w-]+)[.!]?$/);
    if(pair) intent={action:"wire",ids:[],ends:[pair[1],pair[2]]};
    else if(!explain && ( /^(?:simple |arduino )?traffic[- ](?:lights?|signal|control)(?: system| circuit| project)?(?: with arduino)?$/.test(simple) ||
      (project && /\btraffic\b/.test(q)) || trafficFollowup ))
      intent={action:"wire",ids:["led-red","led-yellow","led-green","ir-sensor","hc-sr04",...boardIdsForProject],project:"traffic"};
    else if(standaloneUltrasonic)
      intent={action:"wire",ids:["hc-sr04",...boardIdsForProject],project:"ultrasonic"};
    else if(!explain && /\bblink(?:ing)?\b/.test(q) && ids.some(id=>id.startsWith("led-")))
      intent={action:"wire",ids:[...new Set([...ids,...boardIdsForProject])],project:"blink"};
    else if((wire || (project && ids.length && (!ai||(hasStm32Target&&hasKnownStm32Parts)))) && (ids.length||/\b(it|this|selected)\b/.test(q)))
      intent={action:"wire",ids,demo:!code.trim(),pin:pin?Number(pin[1]):undefined};
    else if(!project && !explain && /\b(add|place|insert)\b/.test(q) && ids.length)
      intent={action:"add",ids};
    try{
      if(!intent && (ai||componentQuestion)){
        componentTutorFallback=componentQuestion;
        const requestedComponents=requestedIds.map(id=>{
          const config=COMPONENT_DATA.find(item=>item.id===id);
          if(!config)return null;
          const placed=parts.find(item=>item.id===id)??(part?.id===id?part:undefined);
          const reference=placed??{...config,instanceId:"reference-"+id,x:0,y:0};
          const g=guide(reference,parts,wires,code);
          return {id,name:config.name,category:config.category,description:config.description,
            howItWorks:g.lesson,simulationStatus:g.status,
            pins:config.pins.map((pin,index)=>({id:pin.id,label:pin.label,type:pin.type,direction:pin.direction,warning:pin.warning,
              role:g.pins[index]?.role,directWires:g.pins[index]?.direct??[],pathsThroughOtherParts:g.pins[index]?.via??[]})),
            openPinChecks:g.checks.map(check=>check.text)};
        }).filter(Boolean);
        const requestContext=componentQuestion
          ?JSON.stringify({requestedComponents,circuit:workspaceContext})
          :context;
        if(requestContext.length>16000)throw Error("This circuit is too large for the local AI context.");
        setBusy(true);
        const controller=new AbortController();
        request.current=controller;
        const response=await fetch("http://localhost:3001/api/tutor",{method:"POST",
          headers:{"Content-Type":"application/json"},signal:controller.signal,
          body:JSON.stringify({question,context:requestContext,design:project,mode:componentQuestion?"component":"tutor"})});
        const data=await response.json();
        if(controller.signal.aborted)return;
        if(!response.ok)throw Error(data.error||"Local AI is unavailable.");
        if(typeof data.answer!=="string"||!data.answer.trim())throw Error("The local AI returned an empty answer.");
        componentTutorFallback=false;
        const now=latest.current;
        if(!now.open||now.parts!==parts||now.wires!==wires||now.code!==code||now.part!==part)
          throw Error("Your workspace changed. Send the request again.");
        if(!project){say(data.answer);return}
        const draft=JSON.parse(data.answer);
        if(draft.error)throw Error(String(draft.error));
        intent={action:"wire",ids:draft.ids,custom:draft};
      }
      if(intent){
        const result=plan(intent,parts,wires,part);
        latest.current.apply(result);
        const designedStm32=[...parts,...result.additions].find(item=>item.id.startsWith("stm32-"));
        const summary=result.notes.some(note=>note.startsWith("4-bit parallel LCD:"))
          ?"ESP32 and 16x2 parallel LCD are connected in 4-bit mode. RS→GPIO23, E→GPIO22, D4–D7→GPIO21, 19, 18, 17. Added a contrast potentiometer and a backlight resistor, and prepared the LiquidCrystal sketch. Check that your exact LCD module supports 3.3 V operation. ESP32 firmware can be built here, but the browser simulator does not run it."
          :designedStm32
            ?designedStm32.name+" circuit diagram ready: "+result.additions.length+" parts added and "+result.links.length+" wires created. "+(result.sketch?"An STM32duino C++ sketch is ready in Code. ":"Add or review STM32duino C++ in Code. ")+"Build & Simulate supports only the documented source-runtime subset. Review Parts & connections for the selected port pins and component limits."
          :intent.project==="traffic"
            ?"Traffic control design ready: "+(result.additions.length?"added "+result.additions.length+" missing parts, ":"")+result.links.length+" connections. The Arduino sketch reads the IR and ultrasonic sensors and controls the signal; the road environment is open."
            :intent.project==="ultrasonic"
              ?"Ultrasonic distance lab ready: the HC-SR04 is wired to the Arduino, a distance-reading sketch is ready, and the focused sensor environment is open."
              :"Added "+result.additions.length+" parts and "+result.links.length+" wires."+
                (result.sketch?" Open the code editor to review your new sketch. It hasn’t been compiled or run.":" Wiring only. Your sketch is unchanged.")+
                (intent.custom?" AI draft. Check all wiring and code before use.":"");
        say(summary,result.notes);
      }else if(project||wire){
        say("For custom projects, enable local AI below and start with “Design”. Built-in projects include a traffic light and a blinking LED.");
      }else{
        const target=ids.length?parts.find(p=>p.id===ids[0]):part;
        const config=COMPONENT_DATA.find(c=>c.id===ids[0]);
        const p=target??(config?{...config,instanceId:"reference",x:0,y:0}:undefined);
        if(!p){say("Name a part to explain or add. For open-ended questions, enable local AI.");return}
        const g=guide(p,parts,wires,code);
        say(formatComponentGuide(p,g),target?g.pins.map(x=>x.label+" · "+(x.direct.join(", ")||"Unwired")):undefined);
      }
    }catch(e){
      const config=COMPONENT_DATA.find(item=>item.id===ids[0]);
      const target=ids.length?(parts.find(p=>p.id===ids[0])??(config?{...config,instanceId:"reference",x:0,y:0}:undefined)):(componentQuestion?part:undefined);
      if(componentTutorFallback&&!project&&target){
        const g=guide(target,parts,wires,code);
        const reason=e instanceof Error?e.message:"Local AI is unavailable.";
        say(`The local AI did not respond (${reason}). Here is the verified component guide instead:\n\n${formatComponentGuide(target,g)}`,g.pins.map(pin=>pin.label+" · "+(pin.direct.join(", ")||"Unwired")));
      }else say(e instanceof SyntaxError?"The model returned an invalid design. No changes made.":e instanceof Error?e.message:"Unable to complete this request.");
    }
    finally{setBusy(false)}
  }
  return <aside aria-label="Circuit assistant" className="flex h-full min-h-0 flex-col overflow-hidden bg-slate-50 font-sans text-sm text-slate-900">
    <header className="flex items-center gap-2 px-4 py-3 bg-teal-950 text-white">
      <Sparkles size={18}/><strong className="flex-1">Circuit assistant</strong>
      <button disabled={!props.canUndo||busy} className="flex gap-1 items-center disabled:opacity-40" onClick={()=>{props.undo();say("Undid the last design change.")}}><Undo2 size={15}/>Undo</button>
      <button aria-label="Close chat" onClick={()=>{request.current?.abort();props.close()}}><X size={20}/></button>
    </header>
    <details className="border-b bg-white max-h-[38%] overflow-auto shrink-0">
      <summary className="px-4 py-2 cursor-pointer">Inspect pins · {part?.name??"Choose a part"}</summary>
      <CircuitTutor {...props}/>
    </details>
    <div ref={log} role="log" className="flex-1 min-h-0 overflow-auto p-4 space-y-3">
      <h2 className="text-xl font-semibold">What would you like to build?</h2>
      <p>Describe a project or ask about any part. Component questions automatically try the local AI tutor and fall back to a detailed guide if it is unavailable. Turn on local AI for custom circuit designs. Build and connect requests can change the canvas; virtual wiring does not verify hardware ratings or simulation support.</p>
      {!messages.length && ["Connect a servo motor","Connect my DHT22","Connect an OLED display","Build a traffic control system","Build a blinking LED"].map(t=>
        <button key={t} onClick={()=>setInput(t)} className="block rounded-lg border bg-white px-3 py-2 hover:border-teal-600">{t}</button>)}
      {messages.map((m,i)=><div key={i} className={"rounded-xl p-3 whitespace-pre-wrap break-words "+(m.user?"ml-8 bg-teal-700 text-white":"mr-4 bg-white border")}>
        {m.text}{!!m.notes?.length&&<details><summary className="cursor-pointer font-medium mt-2">Parts & connections</summary>{m.notes.join("\n")}</details>}
      </div>)}
      {busy&&<p>Asking the local model…</p>}
    </div>
    <form className="p-3 border-t bg-white space-y-2" onSubmit={e=>{e.preventDefault();void send()}}>
      <label className="text-xs"><input type="checkbox" checked={ai} disabled={busy} onChange={e=>setAI(e.target.checked)}/> Use local AI for custom designs and open-ended questions</label>
      {ai&&<details className="text-xs"><summary>Local Ollama receives your question and circuit context. Preview</summary><pre className="max-h-20 overflow-auto whitespace-pre-wrap break-all">{context}</pre></details>}
      <div className="flex items-end rounded-xl border p-2 focus-within:border-teal-600">
        <textarea aria-label="Message" value={input} maxLength={800} rows={2} className="flex-1 min-w-0 resize-none outline-none" placeholder="Describe your circuit…" onChange={e=>setInput(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send()}}}/>
        <button aria-label="Send" disabled={busy||!input.trim()} className="rounded-lg bg-teal-700 text-white p-2 disabled:opacity-40"><ArrowUp size={19}/></button>
      </div>
    </form>
  </aside>;
}
