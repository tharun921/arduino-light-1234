import { COMPONENT_DATA } from "@/config/componentsData";
import { getStm32BoardProfile, isStm32Board } from "@/config/boardProfiles";
import type { PlacedComponent } from "@/types/components";
import type { Link } from "./tutorGuide";
import { createStm32ParallelLcdSketch } from "./stm32Sketches";

// Fixed virtual module maps. "io" allocates an unused Uno digital pin.
const maps:Record<string,string> = {
  "oled-128x64":"vcc:3v3 gnd:gnd2 sda:a4 scl:a5",
  mpu6050:"vcc:3v3 gnd:gnd2 sda:a4 scl:a5",
  "lcd-16x2":"vdd:5v vss:gnd2 vo:gnd2 rw:gnd2 rs:d12 e:d11 d4:d5 d5:d4 d6:d3 d7:d2 a:5v k:gnd2",
  "ir-sensor":"vcc:5v gnd:gnd2 out:io",
  potentiometer:"vcc:5v gnd:gnd2 wiper:a0",
  buzzer:"positive:io negative:gnd2", relay:"vcc:5v gnd:gnd2 in:io",
  "led-matrix-8x8":"vcc:5v gnd:gnd2 din:d11 cs:d10 clk:d13",
  "keypad-4x4":"r1:d9 r2:d8 r3:d7 r4:d6 c1:d5 c2:d4 c3:d3 c4:d2",
  "dc-motor":"vcc:5v gnd:gnd2 in1:d5 in2:d6",
  "stepper-motor":"vcc:5v gnd:gnd2 in1:d8 in2:d9 in3:d10 in4:d11",
};
for(const id of ["sound-sensor","rain-sensor","soil-moisture","MQ2","turbidity-sensor"])
  maps[id]="vcc:5v gnd:gnd2 aout:a0 dout:io";
export const recipes = [...Object.keys(maps),"rgb-led","ldr","push-button","led-yellow","led-red","led-green","led-blue","servo-sg90","dht11","dht22","hc-sr04","pir"];
export type Intent = {action:"add"|"wire"; ids:string[]; pin?:number; demo?:boolean; ends?:string[]; project?:"traffic"|"ultrasonic"|"blink"; custom?:{edges:[number,string,number,string][]; sketch:string}};
const clean = (text:string) => text.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();

export function identify(message:string) {
  let words = " " + clean(message).replace(/dht (11|22)/g,"dht$1") + " ";
  const aliases:Record<string,string> = {
    "servo motor":"servo-sg90",sg90:"servo-sg90","temperature sensor":"dht11",
    "motion sensor":"pir","distance sensor":"hc-sr04",button:"push-button","rgb led":"rgb-led",
    "gas sensor":"MQ2","light sensor":"ldr","oled display":"oled-128x64","lcd display":"lcd-16x2",
    arduino:"arduino-uno","arduino board":"arduino-uno",uno:"arduino-uno","uno board":"arduino-uno",
    esp32:"esp32-devkit-v1","esp 32":"esp32-devkit-v1","esp32 board":"esp32-devkit-v1",
    stm32:"stm32-bluepill-f103c8","blue pill":"stm32-bluepill-f103c8",bluepill:"stm32-bluepill-f103c8",
    f103c8:"stm32-bluepill-f103c8","nucleo c031c6":"stm32-nucleo-c031c6","nucleo l031k6":"stm32-nucleo-l031k6",
    servo:"servo-sg90",motor:"dc-motor",ultrasonic:"hc-sr04","hc sr04":"hc-sr04",srf04:"hc-sr04",
    "soil sensor":"soil-moisture","moisture sensor":"soil-moisture","oled screen":"oled-128x64","lcd screen":"lcd-16x2",
    "yellow led":"led-yellow","green led":"led-green","blue led":"led-blue","red led":"led-red",led:"led-red",
    lcd:"lcd-16x2",oled:"oled-128x64",resistor:"resistor-220"
  };
  COMPONENT_DATA.forEach(c=>{aliases[clean(c.name)]=c.id;aliases[clean(c.id)]=c.id});
  const ids = new Set<string>();
  for (const name of Object.keys(aliases).sort((a,b)=>b.length-a.length)) {
    if (words.includes(" "+name+" ")) {
      ids.add(aliases[name]);
      words = words.split(" "+name+" ").join(" ");
    }
  }
  if (/\bblink\b/.test(words) && ![...ids].some(id=>id.startsWith("led-"))) ids.add("led-red");
  return [...ids];
}

export function plan(intent:Intent, parts:PlacedComponent[], wires:Link[], selected?:PlacedComponent) {
  if (!intent || !["add","wire"].includes(intent.action) || !Array.isArray(intent.ids) ||
      intent.ids.length>10 || intent.ids.some(id=>!COMPONENT_DATA.some(c=>c.id===id)))
    throw Error("Choose a component from the lab catalog.");
  const additions:PlacedComponent[]=[];
  const links:(Link & {id:string;startX:number;startY:number;endX:number;endY:number})[]=[];
  const outputs:number[]=[];
  const notes:string[]=[];
  const all=()=>parts.concat(additions);
  const used=(key:string)=>[...wires,...links].some(w=>w.startPinId===key||w.endPinId===key);
  const free=(p:PlacedComponent)=>p.pins.every(pin=>!used(p.instanceId+"-"+pin.id));
  let serial=Date.now();
  function add(id:string) {
    const c=COMPONENT_DATA.find(c=>c.id===id)!;
    let x=60,y=95;
    if(intent.project==="traffic" && id!=="arduino-uno"){
      const row=Math.floor(outputs.length/2),column=outputs.length%2;
      if(id.startsWith("led-")){x=640+column*210;y=58+row*118;}
      else if(id.startsWith("resistor-")){x=550+column*210;y=58+row*118;}
      else if(id==="ir-sensor"){x=550;y=440;}
      else if(id==="hc-sr04"){x=550;y=525;}
    }else if(intent.project && id!=="arduino-uno"){
      x=id.startsWith("led-")?670:480;
      y=50+outputs.length*140;
    }
    const existing=all();
    while(existing.some(p=>x<p.x+p.width+65 && x+c.width+65>p.x && y<p.y+p.height+85 && y+c.height+85>p.y)){
      x+=40;
      if(x+c.width>860){x=60;y+=50}
      if(y>4000)throw Error("Make room on the canvas first.");
    }
    while(existing.some(p=>p.instanceId===id+"-"+serial)) serial++;
    const p={...c,instanceId:id+"-"+serial++,x,y,rotation:0,props:{...c.defaultProps}};
    additions.push(p);
    notes.push("Add "+p.name);
    return p;
  }
  function connect(a:PlacedComponent,from:string,b:PlacedComponent,to:string) {
    const p=a.pins.find(p=>p.id===from), q=b.pins.find(p=>p.id===to);
    if(!p||!q)throw Error("This pin map does not match the recipe.");
    links.push({id:crypto.randomUUID(),startPinId:a.instanceId+"-"+from,endPinId:b.instanceId+"-"+to,
      startX:a.x+p.x,startY:a.y+p.y,endX:b.x+q.x,endY:b.y+q.y});
    notes.push(a.name+" "+p.label+" → "+b.name+" "+q.label);
  }
  const ids=[...new Set(intent.ids)];
  const boards=parts.filter(p=>p.id==="arduino-uno");
  const existingEspBoards=parts.filter(p=>p.id==="esp32-devkit-v1");
  const existingStm32Boards=parts.filter(p=>isStm32Board(p.id));
  const requestedStm32Board=ids.find(isStm32Board);
  const selectedStm32Board=selected&&isStm32Board(selected.id)?selected:undefined;
  const wantsStm32=Boolean(requestedStm32Board||selectedStm32Board||
    (!boards.length&&!existingEspBoards.length&&existingStm32Boards.length===1));
  const wantsEsp32=!wantsStm32&&(ids.includes("esp32-devkit-v1")||selected?.id==="esp32-devkit-v1"||(!boards.length&&existingEspBoards.length===1));
  if(intent.ends){
    const resolve=(endpoint:string)=>{
      const [name,label]=endpoint.split(".");
      const id=identify(name)[0];
      const candidates=all().filter(p=>p.id===id);
      if(!id || (candidates.length>1 && selected?.id!==id))throw Error("Name a catalog part and select it if there are duplicates.");
      const p=selected?.id===id?selected:candidates[0]??add(id);
      const pin=p.pins.find(k=>k.id.toLowerCase()===label || k.label.toLowerCase()===label);
      if(!pin)throw Error(p.name+" pin IDs: "+p.pins.map(k=>k.id).join(", "));
      return {p,pin};
    };
    const [a,b]=intent.ends.map(resolve);
    if(a.p===b.p)throw Error("Choose two different parts.");
    connect(a.p,a.pin.id,b.p,b.pin.id);
    const edge=links[0];
    if(wires.some(w=>[w.startPinId,w.endPinId].includes(edge.startPinId)&&[w.startPinId,w.endPinId].includes(edge.endPinId)))
      throw Error("Those pins are already connected.");
    return {additions,links,notes,sketch:""};
  }
  // The catalog LCD is a parallel 16x2 module (not an I2C backpack).
  // Wire it in 4-bit mode to safe, exposed ESP32 GPIOs and include contrast
  // and backlight parts so the design is understandable on the canvas.
  if(intent.action==="wire" && wantsEsp32 && ids.includes("lcd-16x2") &&
     ids.every(id=>["esp32-devkit-v1","lcd-16x2","potentiometer"].includes(id))){
    const existingLcds=parts.filter(p=>p.id==="lcd-16x2");
    if(existingEspBoards.length>1 && selected?.id!=="esp32-devkit-v1")
      throw Error("There is more than one ESP32 board. Select the ESP32 you want to use, then ask again.");
    if(existingLcds.length>1 && selected?.id!=="lcd-16x2")
      throw Error("There is more than one 16x2 LCD. Select the display you want to connect, then ask again.");
    const board=selected?.id==="esp32-devkit-v1"?selected:existingEspBoards[0]??add("esp32-devkit-v1");
    const display=selected?.id==="lcd-16x2"?selected:existingLcds[0]??add("lcd-16x2");
    if(!free(display))throw Error("This LCD already has wires. Remove its existing wires first, or select an unwired LCD.");
    const contrast=all().find(p=>p.id==="potentiometer"&&free(p))??add("potentiometer");
    const backlight=add("resistor-220");
    const pins={rs:"gpio23",enable:"gpio22",d4:"gpio21",d5:"gpio19",d6:"gpio18",d7:"gpio17"};
    connect(board,"3v3",display,"vdd");
    connect(board,"gnd1",display,"vss");
    connect(board,"gnd1",display,"rw");
    connect(board,"3v3",contrast,"vcc");
    connect(board,"gnd2",contrast,"gnd");
    connect(contrast,"wiper",display,"vo");
    connect(board,pins.rs,display,"rs");
    connect(board,pins.enable,display,"e");
    connect(board,pins.d4,display,"d4");
    connect(board,pins.d5,display,"d5");
    connect(board,pins.d6,display,"d6");
    connect(board,pins.d7,display,"d7");
    connect(board,"3v3",backlight,"pin1");
    connect(backlight,"pin2",display,"a");
    connect(display,"k",board,"gnd2");
    notes.push("4-bit parallel LCD: RS→GPIO23, E→GPIO22, D4→GPIO21, D5→GPIO19, D6→GPIO18, D7→GPIO17.");
    notes.push("LCD VDD uses 3.3 V; check that your exact LCD module supports 3.3 V operation and logic.");
    notes.push("The potentiometer sets LCD contrast. D0–D3 are unused in 4-bit mode. The backlight A pin is wired through a 220 Ω resistor.");
    notes.push("ESP32 firmware can be compiled for this board, but the current browser simulator does not execute ESP32 firmware.");
    const sketch=`#include <LiquidCrystal.h>

const int LCD_RS = 23;
const int LCD_ENABLE = 22;
const int LCD_D4 = 21;
const int LCD_D5 = 19;
const int LCD_D6 = 18;
const int LCD_D7 = 17;

LiquidCrystal lcd(LCD_RS, LCD_ENABLE, LCD_D4, LCD_D5, LCD_D6, LCD_D7);

void setup() {
  lcd.begin(16, 2);
  lcd.print("ESP32 LCD ready");
}

void loop() {
}
`;
    return {additions,links,notes,sketch};
  }
  let servoOutput:number|undefined;
  const assignedPins:Record<string,Record<string,number>>={};
  if(intent.custom){
    const {edges,sketch}=intent.custom;
    const requestedBoards=intent.ids.filter(id=>id==="arduino-uno"||id==="esp32-devkit-v1"||isStm32Board(id));
    const existingBoards=parts.filter(part=>part.id==="arduino-uno"||part.id==="esp32-devkit-v1"||isStm32Board(part.id));
    if(requestedBoards.length>1||existingBoards.length>1)
      throw Error("Custom AI designs need exactly one target board. Remove extra boards or select one board first.");
    const requestedBoardId=requestedBoards[0];
    const existingBoard=selected&&existingBoards.includes(selected)?selected:existingBoards[0];
    if(existingBoard&&requestedBoardId&&existingBoard.id!==requestedBoardId)
      throw Error("The AI design target does not match the board already on the canvas. Select that board or clear the circuit.");
    if(!existingBoard&&!requestedBoardId)
      throw Error("Tell the AI which board to include, such as STM32 Blue Pill F103C8, STM32 Nucleo C031C6, or Arduino UNO.");
    if(!Array.isArray(edges)||!edges.length||edges.length>40||typeof sketch!=="string"||
       !sketch.includes("setup")||!sketch.includes("loop"))throw Error("Incomplete AI design.");
    const devices=intent.ids.map(id=>{
      if(existingBoard&&id===existingBoard.id)return existingBoard;
      return add(id);
    });
    for(const edge of edges){
      if(!Array.isArray(edge)||edge.length!==4)throw Error("Invalid connection.");
      const [a,p,b,q]=edge;
      if(!Number.isInteger(a)||!Number.isInteger(b)||a===b||!devices[a]||!devices[b])
        throw Error("Invalid component reference.");
      connect(devices[a],p,devices[b],q);
    }
    if(devices.some(free))throw Error("AI left a component disconnected.");
    return {additions,links,notes,sketch};
  }
  if(intent.action==="add"){
    if(!ids.length)throw Error("Which part should I add?");
    for(const id of ids) {
      if(id==="arduino-uno" && boards.length){notes.push("Keep the existing Uno");continue}
      if(id==="esp32-devkit-v1"&&existingEspBoards.length){notes.push("Keep the existing ESP32 board");continue}
      if(isStm32Board(id)&&existingStm32Boards.some(board=>board.id===id)){notes.push("Keep the existing "+(COMPONENT_DATA.find(component=>component.id===id)?.name??"STM32 board"));continue}
      add(id);
    }
    if(!additions.length)throw Error("Those parts are already on the canvas. Ask me to connect one to the selected board.");
  }else{
    if(wantsStm32){
      // STM32 requests use the selected board's actual port names, rather than
      // silently falling through to the Uno recipes and wiring the wrong target.
      const allBoards=[...boards,...existingEspBoards,...existingStm32Boards];
      if(allBoards.length>1)
        throw Error("Automatic wiring supports one board per circuit. Remove the other board before generating an STM32 design.");
      if(allBoards.some(board=>board.id==="arduino-uno"||board.id==="esp32-devkit-v1"))
        throw Error("Select one board for this design. Remove or clear the other board before generating an STM32 circuit.");

      const requestedId=requestedStm32Board??selectedStm32Board?.id??existingStm32Boards[0]?.id??"stm32-bluepill-f103c8";
      if(existingStm32Boards.some(board=>board.id!==requestedId))
        throw Error("The requested STM32 model does not match the board on the canvas. Select the matching board or clear the circuit.");
      const board=selectedStm32Board??existingStm32Boards.find(item=>item.id===requestedId)??add(requestedId);
      const profile=getStm32BoardProfile(board.id);
      const boardConfig=COMPONENT_DATA.find(component=>component.id===board.id);
      if(!profile||!boardConfig)throw Error("The selected STM32 board pin map is unavailable.");
      const warnedPin=/crystal|usb|jtag|swd|reset|backup|limited drive/i;
      const physicalPins=board.pins.filter(pin=>profile.pinNumbers[pin.id.toLowerCase()]!==undefined);
      const safeDigital=physicalPins.filter(pin=>pin.type!=="ground"&&pin.type!=="power"&&!warnedPin.test(pin.warning??""));
      const analogPins=physicalPins.filter(pin=>pin.type==="analog");
      const digitalPins=safeDigital.map(pin=>pin.id);
      const usedBoardPin=(pinId:string)=>used(board.instanceId+"-"+pinId);
      const physicalForNumber=(number:number,choices=physicalPins)=>choices.find(pin=>profile.pinNumbers[pin.id.toLowerCase()]===number)?.id;
      const resolveBoardPin=(target:string):string=>{
        const key=target.toLowerCase();
        const direct=board.pins.find(pin=>pin.id.toLowerCase()===key);
        if(direct)return direct.id;
        const logical=key.match(/^([da])(\d+)$/);
        if(logical){
          const number=Number(logical[2]);
          const mapped=profile.pinNumbers[key];
          const physical=physicalForNumber(mapped??number,logical[1]==="a"?analogPins:physicalPins);
          if(physical)return physical;
          const fallback=(logical[1]==="a"?analogPins.map(pin=>pin.id):digitalPins)[number];
          if(fallback)return fallback;
          throw Error(target.toUpperCase()+" is not exposed on "+board.name+".");
        }
        if(["3v3","vcc","vdd"].includes(key)){
          const supply=board.pins.find(pin=>["3v3","3v3b"].includes(pin.id.toLowerCase()))??board.pins.find(pin=>pin.id.toLowerCase()==="5v");
          if(supply)return supply.id;
        }
        if(["5v","vin"].includes(key)){
          const supply=board.pins.find(pin=>pin.id.toLowerCase()==="5v")??board.pins.find(pin=>pin.id.toLowerCase()==="vin")??board.pins.find(pin=>pin.id.toLowerCase()==="3v3");
          if(supply)return supply.id;
        }
        if(key.startsWith("gnd")||key==="ground"){
          const ground=board.pins.find(pin=>pin.id.toLowerCase()===key&&pin.type==="ground")??board.pins.find(pin=>pin.type==="ground");
          if(ground)return ground.id;
        }
        throw Error(target.toUpperCase()+" is not a usable pin on "+board.name+".");
      };
      const codePin=(pinId:string)=>pinId.toUpperCase();
      const signal=(preferred:number,exact?:number)=>{
        const preferredPin=digitalPins[preferred];
        const requestedPhysical=exact==null?undefined:physicalForNumber(exact,physicalPins);
        if(exact!=null&&requestedPhysical&&!safeDigital.some(pin=>pin.id===requestedPhysical))
          throw Error("Requested STM32 pin "+requestedPhysical.toUpperCase()+" is reserved or has a pin warning. Choose another exposed GPIO.");
        const choices=exact==null?[...(preferredPin?[preferredPin]:[]),...digitalPins]:[requestedPhysical??physicalForNumber(exact,safeDigital)??digitalPins[exact]];
        const pin=choices.find(candidate=>candidate!==undefined&&!usedBoardPin(candidate)&&!links.some(link=>link.startPinId===board.instanceId+"-"+candidate||link.endPinId===board.instanceId+"-"+candidate));
        if(!pin)throw Error("No free exposed STM32 GPIO remains for this circuit. Remove a part or choose another board.");
        return pin;
      };
      const power=(role:"3v3"|"5v"|"gnd")=>resolveBoardPin(role);
      let targets=ids.filter(id=>!isStm32Board(id)&&id!=="arduino-uno"&&id!=="esp32-devkit-v1");
      if(targets.some(id=>id.startsWith("led-"))) targets=targets.filter(id=>id!=="resistor-220");
      if(!targets.length){
        const candidates=parts.filter(part=>recipes.includes(part.id));
        const choice=selected&&!isStm32Board(selected.id)&&recipes.includes(selected.id)?selected:candidates.length===1?candidates[0]:undefined;
        if(!choice)throw Error("Which component should I connect to the STM32? Name a part such as LED, DHT11, or OLED.");
        targets.push(choice.id);
      }
      const unknown=targets.find(id=>!recipes.includes(id));
      if(unknown)throw Error("Automatic STM32 wiring is not defined for "+(COMPONENT_DATA.find(component=>component.id===unknown)?.name??unknown)+" yet. The STM32 board was not connected to an incorrect pin map.");
      if(targets.some(id=>parts.some(part=>part.id===id&&part.pins.some(pin=>used(part.instanceId+"-"+pin.id))))){
        throw Error("A requested part is already wired. Select an unwired part or remove its existing wires first.");
      }
      let requestedDigital:number|undefined;
      if(intent.pin!=null){
        if(targets.length!==1)throw Error("Choose one part when requesting a specific STM32 pin.");
        requestedDigital=intent.pin;
      }
      const resistor=(type:string)=>all().find(part=>part.id===type&&free(part))??add(type);
      const outputs:string[]=[];
      const lcdPinNumbers:Record<string,number>={};
      const linkTerminal=(device:PlacedComponent,terminal:string,target:string)=>connect(board,target,device,terminal);

      for(const id of targets){
        const matches=parts.filter(part=>part.id===id);
        if(matches.length>1&&selected?.id!==id)throw Error("Select the exact "+(COMPONENT_DATA.find(component=>component.id===id)?.name??"component")+" on the canvas first.");
        const device=selected?.id===id?selected:matches[0]??add(id);
        const recipe=maps[id];
        if(id.startsWith("led-")){
          const outputPin=signal(0,requestedDigital);
          const limit=resistor("resistor-220");
          connect(board,outputPin,limit,"pin1");
          connect(limit,"pin2",device,"anode");
          connect(device,"cathode",board,power("gnd"));
          outputs.push(codePin(outputPin));
          notes.push(device.name+" anode uses "+codePin(outputPin)+" through a 220 Ω resistor; cathode returns to GND.");
          continue;
        }
        if(id==="rgb-led"){
          for(const [index,color] of ["r","g","b"].entries()){
            const outputPin=signal(index,requestedDigital!=null&&index===0?requestedDigital:undefined);
            const limit=resistor("resistor-220");
            connect(board,outputPin,limit,"pin1");
            connect(limit,"pin2",device,color);
            outputs.push(codePin(outputPin));
          }
          connect(device,"gnd",board,power("gnd"));
          notes.push("Each RGB channel uses its own 220 Ω resistor; the common cathode returns to GND.");
          continue;
        }
        if(id==="push-button"){
          const inputPin=signal(0,requestedDigital);
          connect(board,inputPin,device,"pin1");
          connect(board,power("gnd"),device,"pin4");
          notes.push("Button input uses "+codePin(inputPin)+" with INPUT_PULLUP; press reads LOW.");
          continue;
        }
        if(id==="ldr"){
          const inputPin=resolveBoardPin("a0");
          const divider=resistor("resistor-10k");
          connect(board,power("3v3"),device,"pin1");
          connect(board,inputPin,device,"pin2");
          connect(device,"pin2",divider,"pin1");
          connect(board,power("gnd"),divider,"pin2");
          notes.push("LDR voltage divider feeds analog input "+codePin(inputPin)+" from 3.3 V.");
          continue;
        }
        if(id==="servo-sg90"){
          const signalPin=signal(0,requestedDigital);
          connect(board,power("5v"),device,"vcc");
          connect(board,power("gnd"),device,"gnd");
          connect(board,signalPin,device,"signal");
          notes.push("Servo signal is on "+codePin(signalPin)+". The canvas wiring is prepared; the current STM32 source runtime does not implement Servo library calls.");
          continue;
        }
        if(id==="dht11"||id==="dht22"){
          const dataPin=signal(0,requestedDigital);
          const pullup=resistor("resistor-10k");
          connect(board,power("3v3"),device,"vcc");
          connect(board,power("gnd"),device,"gnd");
          connect(board,dataPin,device,"data");
          connect(device,"data",pullup,"pin1");
          connect(board,power("3v3"),pullup,"pin2");
          notes.push("Data uses "+codePin(dataPin)+" with a 10 kΩ pull-up to 3.3 V. The common DHT library API is not yet simulated by the STM32 source runtime.");
          continue;
        }
        if(id==="pir"){
          const outputPin=signal(0,requestedDigital);
          connect(board,power("3v3"),device,"vcc");
          connect(board,power("gnd"),device,"gnd");
          connect(board,outputPin,device,"out");
          notes.push("PIR output is on "+codePin(outputPin)+"; use digitalRead() in the sketch.");
          continue;
        }
        if(id==="hc-sr04"){
          const trig=signal(0,requestedDigital);
          const echo=signal(1);
          connect(board,trig,device,"trig");
          connect(board,echo,device,"echo");
          connect(board,power("5v"),device,"vcc");
          connect(board,power("gnd"),device,"gnd");
          notes.push("HC-SR04 TRIG uses "+codePin(trig)+" and ECHO uses "+codePin(echo)+". Add a level shifter or divider on the 5 V ECHO signal before a 3.3 V STM32 input; pulseIn() is not yet simulated.");
          continue;
        }
        if(recipe){
          for(const pair of recipe.split(" ")){
            const [terminal,target]=pair.split(":");
            if(used(device.instanceId+"-"+terminal))continue;
            let boardPin:string;
            if(target==="io")boardPin=signal(0,requestedDigital);
            else if(id==="oled-128x64"||id==="mpu6050"){
              boardPin=target==="a4"?resolveBoardPin(board.pins.some(pin=>pin.id==="pb7")?"pb7":"a4"):
                target==="a5"?resolveBoardPin(board.pins.some(pin=>pin.id==="pb6")?"pb6":"a5"):resolveBoardPin(target);
            }else boardPin=resolveBoardPin(target);
            linkTerminal(device,terminal,boardPin);
            if(id==="lcd-16x2"&&["rs","e","d4","d5","d6","d7"].includes(terminal)){
              const pinNumber=profile.pinNumbers[boardPin.toLowerCase()];
              if(pinNumber===undefined)throw Error("The selected STM32 pin map cannot generate LCD code for "+boardPin.toUpperCase()+".");
              lcdPinNumbers[terminal==="e"?"enable":terminal]=pinNumber;
            }
          }
          notes.push("Connected "+device.name+" using the selected STM32 board's exposed pin names. Check the component's logic voltage and the listed simulation limits.");
          continue;
        }
        throw Error("Automatic STM32 wiring is not defined for "+device.name+" yet.");
      }
      let stm32Sketch="";
      if(outputs.length&&(intent.project==="blink"||intent.demo)){
        const ledPin=outputs[0];
        stm32Sketch=`const int LED_PIN = ${ledPin};\n\nvoid setup() {\n  pinMode(LED_PIN, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(LED_PIN, HIGH);\n  delay(500);\n  digitalWrite(LED_PIN, LOW);\n  delay(500);\n}\n`;
      }
      if(ids.includes("lcd-16x2")&&["rs","enable","d4","d5","d6","d7"].every(pin=>lcdPinNumbers[pin]!==undefined)){
        stm32Sketch=createStm32ParallelLcdSketch({
          rs:lcdPinNumbers.rs, enable:lcdPinNumbers.enable,
          d4:lcdPinNumbers.d4, d5:lcdPinNumbers.d5, d6:lcdPinNumbers.d6, d7:lcdPinNumbers.d7,
        });
        notes.push("Prepared a matching STM32duino LiquidCrystal sketch for the directly wired 16x2 LCD (4-bit parallel, RW grounded). The on-canvas source runtime also supports its begin(), setCursor(), and print() calls.");
      }
      if(intent.project==="traffic")notes.push("This STM32 circuit diagram is wired, but the generated traffic-control sketch is not available in the current STM32 runtime.");
      if(!stm32Sketch)notes.push("Circuit wiring is ready for "+board.name+". Add or review STM32duino code in the editor; automatic wiring does not mean every peripheral library is simulated.");
      return {additions,links,notes,sketch:stm32Sketch};
    }
    if(wantsEsp32){
      const targetName=COMPONENT_DATA.find(c=>ids.includes(c.id)&&!['arduino-uno','esp32-devkit-v1'].includes(c.id))?.name??"this component";
      throw Error(`I understood you want to use the ESP32, but automatic wiring for ${targetName} is not set up yet. I will not connect it to an Uno by mistake. Ask “How do I wire ${targetName} to ESP32?” for a pin-by-pin guide.`);
    }
    let targets=ids.filter(id=>!['arduino-uno','esp32-devkit-v1'].includes(id));
    if(!targets.length){
      const candidates=parts.filter(p=>recipes.includes(p.id));
      const choice=selected && recipes.includes(selected.id) ? selected : candidates.length===1 ? candidates[0] : undefined;
      if(!choice)throw Error("Which part should I wire to the Uno? Try “Connect DHT22”.");
      targets=[choice.id];
    }
    if(targets.some(id=>id.startsWith("led-"))) targets=targets.filter(id=>id!=="resistor-220");
    const manual=targets.find(id=>!recipes.includes(id));
    if(manual)throw Error("Which pins should I connect? Use Connect "+manual+".PIN to uno.PIN. Available pins: "+COMPONENT_DATA.find(c=>c.id===manual)!.pins.map(p=>p.id).join(", "));
    if(boards.length>1)throw Error("Automatic wiring needs exactly one Uno.");
    if(intent.pin!=null && (targets.length!==1||!Number.isInteger(intent.pin)||intent.pin<2||intent.pin>13))
      throw Error("Choose one part and a free digital pin from D2 to D13.");
    const board=boards[0]??add("arduino-uno");
    function signal(preferred:number,exact?:number) {
      const choices=exact!=null?[exact]:[preferred,...Array.from({length:12},(_,i)=>i+2)];
      const pin=choices.find(i=>!used(board.instanceId+"-d"+i));
      if(pin==null)throw Error("The signal pin is occupied. Choose another digital pin.");
      return "d"+pin;
    }
    function linkedArduinoPin(device:PlacedComponent,terminal:string):number|undefined {
      const edges=new Map<string,string[]>();
      const edge=(a:string,b:string)=>{edges.set(a,[...(edges.get(a)??[]),b]);edges.set(b,[...(edges.get(b)??[]),a]);};
      [...wires,...links].forEach(w=>edge(w.startPinId,w.endPinId));
      all().filter(p=>p.id.startsWith("resistor-")).forEach(r=>edge(r.instanceId+"-pin1",r.instanceId+"-pin2"));
      const start=device.instanceId+"-"+terminal;
      const queue=[start],seen=new Set<string>();
      while(queue.length){
        const current=queue.shift()!;
        if(seen.has(current))continue;
        seen.add(current);
        const prefix=board.instanceId+"-d";
        if(current.startsWith(prefix)){
          const value=Number(current.slice(prefix.length));
          if(Number.isInteger(value))return value;
        }
        queue.push(...(edges.get(current)??[]));
      }
      return undefined;
    }
    for(const id of targets){
      if(intent.project==="traffic"&&["led-red","led-yellow","led-green"].includes(id)){
        const existing=parts.filter(p=>p.id===id);
        if(existing.length>2)throw Error("The four-way traffic design uses two LEDs of each color. Remove the extra duplicate or select a simpler circuit.");
        const color=id.slice(4);
        const preferred=color==="red"?[10,13]:color==="yellow"?[9,12]:[8,11];
        for(let axis=0;axis<2;axis++){
          const device=axis===0&&selected?.id===id?selected:existing[axis]??add(id);
          let outputNumber=used(device.instanceId+"-anode")?linkedArduinoPin(device,"anode"):undefined;
          if(used(device.instanceId+"-anode")&&outputNumber==null)throw Error("Could not trace "+device.name+" back to an Arduino digital pin.");
          if(outputNumber==null){
            const resistor=add("resistor-220");
            const output=signal(preferred[axis]);
            outputNumber=Number(output.slice(1));
            connect(board,output,resistor,"pin1");
            connect(resistor,"pin2",device,"anode");
          }
          if(!used(device.instanceId+"-cathode"))connect(device,"cathode",board,"gnd1");
          outputs.push(outputNumber);
          const group=axis===0?"northSouth":"eastWest";
          assignedPins[`traffic-${group}-${color}`]={anode:outputNumber};
          notes.push((axis===0?"North/South ":"East/West ")+color+" signal on D"+outputNumber);
        }
        continue;
      }
      const matches=parts.filter(p=>p.id===id);
      if(matches.length>1 && selected?.id!==id)throw Error("Select the exact component on the canvas first.");
      const device=selected?.id===id?selected:matches[0]??add(id);
      if(!intent.project && !free(device))throw Error(device.name+" already has wires. Select an unwired part to preserve your existing circuit.");
      const resistor=(type:string)=>intent.project?add(type):all().find(p=>p.id===type&&free(p))??add(type);
      if(maps[id]){
        if(intent.pin!=null&&!maps[id].includes(":io"))throw Error("This recipe has fixed pins. Use an explicit part.pin connection.");
        for(const pair of maps[id].split(" ")){
          const [terminal,target]=pair.split(":");
          if(used(device.instanceId+"-"+terminal)){
            const existing=linkedArduinoPin(device,terminal);
            if(target==="io"&&existing!=null)assignedPins[id]={...assignedPins[id],[terminal]:existing};
            continue;
          }
          const pin=target==="io"?signal(2,intent.pin):target;
          if(/^[ad]\d+$/.test(pin)&&used(board.instanceId+"-"+pin))throw Error(pin+" is occupied. Choose explicit connections.");
          connect(board,pin,device,terminal);
          if(target==="io")assignedPins[id]={...assignedPins[id],[terminal]:Number(pin.slice(1))};
        }
      }else if(id==="rgb-led"){
        for(const [i,color] of ["r","g","b"].entries()){
          const r=resistor("resistor-220");
          connect(board,signal(9+i,i===0?intent.pin:undefined),r,"pin1");
          connect(r,"pin2",device,color);
        }
        connect(board,"gnd2",device,"gnd");
      }else if(id==="ldr"){
        if(intent.pin!=null||used(board.instanceId+"-a0"))throw Error("This divider needs A0 free.");
        const r=resistor("resistor-10k");
        connect(board,"5v",device,"pin1");
        connect(board,"a0",device,"pin2");
        connect(device,"pin2",r,"pin1");
        connect(board,"gnd2",r,"pin2");
      }else if(id==="push-button"){
        connect(board,signal(2,intent.pin),device,"pin1");
        connect(board,"gnd2",device,"pin4");
        notes.push("Use INPUT_PULLUP.");
      }else if(id.startsWith("led-")){
        let outputNumber=used(device.instanceId+"-anode")?linkedArduinoPin(device,"anode"):undefined;
        if(used(device.instanceId+"-anode")&&outputNumber==null)throw Error("Could not trace "+device.name+" back to an Arduino digital pin.");
        if(outputNumber==null){
          const r=resistor("resistor-220");
          const output=signal(intent.project==="traffic"?10-outputs.length:13,intent.pin);
          outputNumber=Number(output.slice(1));
          connect(board,output,r,"pin1");
          connect(r,"pin2",device,"anode");
        }
        outputs.push(outputNumber);
        assignedPins[id]={anode:outputNumber};
        if(!used(device.instanceId+"-cathode"))connect(device,"cathode",board,"gnd1");
      }else{
        const input=id.startsWith("dht")?"data":id==="pir"?"out":id==="hc-sr04"?"trig":"signal";
        let inputNumber=used(device.instanceId+"-"+input)?linkedArduinoPin(device,input):undefined;
        if(used(device.instanceId+"-"+input)&&inputNumber==null)throw Error("Could not trace "+device.name+" back to an Arduino digital pin.");
        if(inputNumber==null){
          const output=signal(input==="signal"?9:2,intent.pin);
          inputNumber=Number(output.slice(1));
          connect(board,output,device,input);
        }
        if(input==="trig")assignedPins[id]={trig:inputNumber};
        if(input==="signal" && targets.length===1)servoOutput=inputNumber;
        if(input==="trig"){
          let echoNumber=used(device.instanceId+"-echo")?linkedArduinoPin(device,"echo"):undefined;
          if(used(device.instanceId+"-echo")&&echoNumber==null)throw Error("Could not trace the HC-SR04 ECHO pin to the Uno.");
          if(echoNumber==null){
            const echo=signal(3);
            echoNumber=Number(echo.slice(1));
            connect(board,echo,device,"echo");
          }
          assignedPins[id]={...assignedPins[id],echo:echoNumber};
        }
        if(!used(device.instanceId+"-vcc"))connect(board,"5v",device,"vcc");
        if(!used(device.instanceId+"-gnd"))connect(board,"gnd2",device,"gnd");
        if(input==="data"){
          const r=resistor("resistor-10k");
          connect(device,"data",r,"pin1");
          connect(board,"5v",r,"pin2");
        }
      }
    }
  }
  let sketch=servoOutput && intent.demo ? "#include <Servo.h>\nServo motor;\nvoid setup() { motor.attach("+servoOutput+"); }\nvoid loop() {\n  motor.write(30); delay(1000);\n  motor.write(150); delay(1000);\n}\n" : "";
  if(intent.project){
    if(intent.project==="ultrasonic"){
      const trig=assignedPins["hc-sr04"]?.trig;
      const echo=assignedPins["hc-sr04"]?.echo;
      if(trig==null||echo==null)throw Error("The ultrasonic lab needs an HC-SR04 wired to Arduino TRIG and ECHO pins.");
      sketch=`const int TRIG_PIN = ${trig};
const int ECHO_PIN = ${echo};

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  unsigned long duration = pulseIn(ECHO_PIN, HIGH, 25000UL);
  if (duration == 0) {
    Serial.println("Out of range");
  } else {
    unsigned long distanceCm = duration / 58UL;
    Serial.print("Distance: ");
    Serial.print(distanceCm);
    Serial.println(" cm");
  }
  delay(200);
}
`;
      return {additions,links,notes,sketch,scenario:"ultrasonic" as const};
    }
    if(intent.project==="traffic"){
      const nsRed=assignedPins["traffic-northSouth-red"]?.anode;
      const nsYellow=assignedPins["traffic-northSouth-yellow"]?.anode;
      const nsGreen=assignedPins["traffic-northSouth-green"]?.anode;
      const ewRed=assignedPins["traffic-eastWest-red"]?.anode;
      const ewYellow=assignedPins["traffic-eastWest-yellow"]?.anode;
      const ewGreen=assignedPins["traffic-eastWest-green"]?.anode;
      const ir=assignedPins["ir-sensor"]?.out;
      const trig=assignedPins["hc-sr04"]?.trig;
      const echo=assignedPins["hc-sr04"]?.echo;
      if([nsRed,nsYellow,nsGreen,ewRed,ewYellow,ewGreen,ir,trig,echo].some(pin=>pin==null))
        throw Error("The four-way design needs two three-color signal sets, an IR sensor, and an HC-SR04 ultrasonic sensor wired to the Uno.");
      sketch=`const int NS_RED_PIN = ${nsRed};
const int NS_YELLOW_PIN = ${nsYellow};
const int NS_GREEN_PIN = ${nsGreen};
const int EW_RED_PIN = ${ewRed};
const int EW_YELLOW_PIN = ${ewYellow};
const int EW_GREEN_PIN = ${ewGreen};
const int IR_PIN = ${ir};
const int TRIG_PIN = ${trig};
const int ECHO_PIN = ${echo};

const int PHASE_NS_GREEN = 0;
const int PHASE_NS_YELLOW = 1;
const int PHASE_ALL_RED_TO_EW = 2;
const int PHASE_EW_GREEN = 3;
const int PHASE_EW_YELLOW = 4;
const int PHASE_ALL_RED_TO_NS = 5;
int phase = PHASE_NS_GREEN;
unsigned long phaseStarted = 0;
unsigned long northSouthDemandUntil = 0;

void setNorthSouth(bool red, bool yellow, bool green) {
  digitalWrite(NS_RED_PIN, red ? HIGH : LOW);
  digitalWrite(NS_YELLOW_PIN, yellow ? HIGH : LOW);
  digitalWrite(NS_GREEN_PIN, green ? HIGH : LOW);
}

void setEastWest(bool red, bool yellow, bool green) {
  digitalWrite(EW_RED_PIN, red ? HIGH : LOW);
  digitalWrite(EW_YELLOW_PIN, yellow ? HIGH : LOW);
  digitalWrite(EW_GREEN_PIN, green ? HIGH : LOW);
}

void showPhase(int next) {
  phase = next;
  phaseStarted = millis();
  switch (phase) {
    case PHASE_NS_GREEN: setNorthSouth(false, false, true); setEastWest(true, false, false); break;
    case PHASE_NS_YELLOW: setNorthSouth(false, true, false); setEastWest(true, false, false); break;
    case PHASE_EW_GREEN: setNorthSouth(true, false, false); setEastWest(false, false, true); break;
    case PHASE_EW_YELLOW: setNorthSouth(true, false, false); setEastWest(false, true, false); break;
    case PHASE_ALL_RED_TO_EW:
    case PHASE_ALL_RED_TO_NS: setNorthSouth(true, false, false); setEastWest(true, false, false); break;
  }
}

long readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  unsigned long duration = pulseIn(ECHO_PIN, HIGH, 25000UL);
  if (duration == 0) return -1;
  return (long)(duration / 58UL);
}

void setup() {
  pinMode(NS_RED_PIN, OUTPUT);
  pinMode(NS_YELLOW_PIN, OUTPUT);
  pinMode(NS_GREEN_PIN, OUTPUT);
  pinMode(EW_RED_PIN, OUTPUT);
  pinMode(EW_YELLOW_PIN, OUTPUT);
  pinMode(EW_GREEN_PIN, OUTPUT);
  pinMode(IR_PIN, INPUT_PULLUP);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  showPhase(PHASE_NS_GREEN);
}

void loop() {
  const unsigned long now = millis();
  const long distanceCm = readDistanceCm();
  const bool vehicleDetected = digitalRead(IR_PIN) == LOW || (distanceCm > 2 && distanceCm < 80);
  if (vehicleDetected) northSouthDemandUntil = now + 5000UL;

  const unsigned long elapsed = now - phaseStarted;
  switch (phase) {
    case PHASE_NS_GREEN:
      if (elapsed >= 6000UL && (long)(now - northSouthDemandUntil) >= 0) showPhase(PHASE_NS_YELLOW);
      break;
    case PHASE_NS_YELLOW:
      if (elapsed >= 1000UL) showPhase(PHASE_ALL_RED_TO_EW);
      break;
    case PHASE_ALL_RED_TO_EW:
      if (elapsed >= 500UL) showPhase(PHASE_EW_GREEN);
      break;
    case PHASE_EW_GREEN:
      if (elapsed >= 6000UL) showPhase(PHASE_EW_YELLOW);
      break;
    case PHASE_EW_YELLOW:
      if (elapsed >= 1000UL) showPhase(PHASE_ALL_RED_TO_NS);
      break;
    case PHASE_ALL_RED_TO_NS:
      if (elapsed >= 500UL) showPhase(PHASE_NS_GREEN);
      break;
  }
  delay(20);
}
`;
      return {additions,links,notes,sketch,scenario:"traffic" as const,
        trafficPins:{
          northSouth:{red:nsRed,yellow:nsYellow,green:nsGreen},
          eastWest:{red:ewRed,yellow:ewYellow,green:ewGreen},ir,trig,echo
        }};
    }
    const phases=[[0,500]];
    sketch="void setup() {\n"+outputs.map(n=>"  pinMode("+n+", OUTPUT);").join("\n")+"\n}\n\nvoid loop() {\n";
    for(const [index,ms] of phases){
      const pin=outputs[index];
      sketch+="  digitalWrite("+pin+", HIGH);\n  delay("+ms+");\n  digitalWrite("+pin+", LOW);\n";
    }
    sketch+=(intent.project==="blink"?"  delay(500);\n":"")+"}\n";
  }
  return {additions,links,notes,sketch,scenario:intent.project === "traffic" ? "traffic" as const : undefined};
}
export type Design = ReturnType<typeof plan> & {scenario?: "soil-moisture" | "traffic" | "ultrasonic"; trafficPins?:import("@/simulation/TrafficEnvironment").TrafficPinMap};
