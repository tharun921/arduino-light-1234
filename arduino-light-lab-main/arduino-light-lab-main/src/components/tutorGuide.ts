import type { PlacedComponent, ComponentPin } from "@/types/components";
import { getStm32BoardProfile, isStm32Board, stm32PinNumber } from "@/config/boardProfiles";

export type Link = { startPinId: string; endPinId: string };
export const keyOf = (part: PlacedComponent, pin: ComponentPin) => part.instanceId + "-" + pin.id;

const lessons: Record<string, string> = {
  "arduino-uno": "The Arduino Uno is a development board built around an ATmega328P microcontroller. The chip executes the sketch; the board exposes power, USB programming, digital pins, and analog inputs so sensors and outputs can be connected.",
  "esp32-devkit-v1": "The ESP32 DevKit V1 is a development board built around an ESP32-WROOM module with Wi-Fi and Bluetooth. Its GPIO pins connect peripherals to firmware; check the supplied pin warnings and the board's 3.3 V logic requirements before physical wiring.",
  "stm32-bluepill-f103c8": "The Blue Pill F103C8 is a development board for the 32-bit STM32F103C8 Cortex-M3 microcontroller. STM32duino maps physical pins such as PA0 and PB6 to board-specific Arduino aliases. Arduino Light Lab compiles for this exact board and uses a limited source-level GPIO runtime for basic simulation; it does not execute the compiled ARM binary.",
  "stm32-nucleo-c031c6": "The Nucleo-64 C031C6 pairs the STM32C031C6 Cortex-M0+ microcontroller with Arduino Uno V3 and ST Morpho headers. It has 32 KB flash, 12 KB RAM, and an onboard user LED on PA5/D13. The workspace uses a board-specific STM32duino target and a limited source-level runtime; it does not execute the compiled ARM binary.",
  "stm32-nucleo-l031k6": "The Nucleo-32 L031K6 pairs the STM32L031K6 Cortex-M0+ microcontroller with two 15-pin Arduino-compatible headers. It has 32 KB flash, 8 KB RAM, and an onboard user LED on PB3/D13. The workspace uses a board-specific STM32duino target and a limited source-level runtime; it does not execute the compiled ARM binary.",
  dht11: "Reports temperature and humidity over one data wire. A bare sensor needs a pull-up on DATA. Check whether your module already includes one.",
  dht22: "Reports temperature and humidity over DATA. Select DHT22 in your sketch and check the data pull-up.",
  "hc-sr04": "Send a trigger pulse, then time the echo. Sound travels out and back, so divide the travel distance by two.",
  pir: "Detects changes in infrared radiation. Read OUT to detect movement after warm-up.",
  ldr: "Resistance changes with light. Pair it with a fixed resistor and read the voltage where they meet.",
  "ir-sensor": "Detects reflected infrared light. Check which output level means an object is present.",
  MQ2: "Responds to several gases. AOUT varies with the response and DOUT indicates a threshold. Physical readings need calibration.",
  "sound-sensor": "Converts sound into an electrical signal. Compare the analog signal with the threshold output.",
  "rain-sensor": "Water changes conduction across the sensing surface. Compare wet and dry readings.",
  "soil-moisture": "Estimates soil wetness. Calibrate with dry and wet samples before interpreting the reading.",
  mpu6050: "Measures acceleration and rotation. The board reads both over the I²C bus.",
  "gps-neo6m": "Sends position messages over serial. Connect its TX to a compatible receiver and match the baud rate.",
  "turbidity-sensor": "Converts the optical probe response into a signal related to water cloudiness.",
  "turbidity-probe": "Uses light to sense suspended material. Pair the probe with the sensor interface and water chamber.",
  "water-chamber": "Represents the sample around the probe. Change its cloudiness to explore the sensor response.",
  "lcd-16x2": "Shows two lines of text. In four-bit mode match RS, E and D4–D7 to the LiquidCrystal constructor.",
  "oled-128x64": "Draws text and graphics over I²C. Check the display address and the SDA and SCL lines.",
  "7segment": "Each segment lights a stroke of a digit. Check common polarity and limit segment current.",
  "led-matrix-8x8": "Displays patterns on a grid of lights. This model uses serial data, clock and chip select.",
  "tft-display": "Draws color graphics. Choose a library matching the physical display controller.",
  "servo-sg90": "Pulse width commands position. Match SIGNAL to the pin in attach() and use a suitable supply with a shared ground.",
  "dc-motor": "A driver controls rotation with its inputs. A physical motor needs a rated driver and supply.",
  "stepper-motor": "Moves in steps as a driver energizes coils in sequence. Check driver input order.",
  buzzer: "Produces sound. An active buzzer uses steady power, while a passive one needs a changing signal.",
  relay: "Uses a control signal to switch a separate circuit. Use a rated driver and low-voltage loads for learning.",
  hc05: "Bridges Bluetooth and serial data. Cross TX and RX and check logic voltage.",
  esp8266: "Provides Wi-Fi connectivity. Check the module supply and logic levels before connecting to an Uno.",
  nrf24l01: "Exchanges radio packets. The board configures the radio over SPI.",
  "rfid-rc522": "Reads compatible contactless tags. Match the interface, chip select and reset pins to your library.",
  led: "Lights when current flows from anode to cathode. Use a series resistor to limit current.",
  "rgb-led": "Mixes red, green and blue light. Limit current separately for each color.",
  "push-button": "Pressing joins contacts. Use a pull-up or pull-down so the input has a defined level when released.",
  potentiometer: "Forms an adjustable voltage divider. Read the moving contact at an analog input.",
  "keypad-4x4": "A pressed key joins a row and a column. Scan the grid to identify the key.",
  resistor: "Limits current or forms a voltage divider. Either end can face the supply. In series with an LED, it limits LED current.",
  capacitor: "Stores charge and can smooth voltage changes. Check polarity and voltage rating.",
  "transistor-npn": "A small base current controls current between collector and emitter. Limit base current with a resistor."
};
const roles: Record<string, string> = {
  nc:"Leave unconnected", anode:"Current enters", cathode:"Current leaves", trig:"Start measurement",
  echo:"Return pulse", tx:"Serial transmit", rx:"Serial receive", sda:"I²C data", scl:"I²C clock",
  aout:"Analog output", dout:"Threshold output", signal:"Position pulse input", wiper:"Adjustable output",
  miso:"SPI data to controller", mosi:"SPI data from controller", sck:"SPI clock", cs:"Chip select",
  vcc:"Supply", vdd:"Supply", vss:"Ground", vo:"Contrast", rs:"Command or data", rw:"Read or write",
  reset:"Reset", aref:"Analog reference", vin:"Supply input", ioref:"Logic voltage reference"
};

export function guide(part: PlacedComponent, parts: PlacedComponent[], wires: Link[], code: string) {
  const family = part.id.replace(/^7segment.*/, "7segment").replace(/^resistor-.*/, "resistor").replace(/^led-(red|green|blue|yellow)$/, "led");
  const modeled = ["arduino-uno","led","resistor","dht11","dht22","hc-sr04","pir","MQ2","lcd-16x2","oled-128x64","7segment","servo-sg90","turbidity-sensor","turbidity-probe","water-chamber","soil-moisture"].includes(family);
  const nodes = new Map(parts.flatMap((p,i) => p.pins.map(pin =>
    [keyOf(p,pin), {p,pin,label: p.name + " #" + (i+1) + " · " + pin.label}] as const)));
  const neighbors = new Map<string, Set<string>>();
  for (const {startPinId:a,endPinId:b} of wires) {
    for (const [x,y] of [[a,b],[b,a]]) {
      if (!neighbors.has(x)) neighbors.set(x,new Set());
      neighbors.get(x)!.add(y);
    }
  }
  const boardPins = new Set<string>();
  for (const board of parts.filter((item) => isStm32Board(item.id))) {
    const profile = getStm32BoardProfile(board.id);
    for (const pin of board.pins) {
      const boardNumber = stm32PinNumber(board.id, pin.id);
      boardPins.add(pin.id.toLowerCase());
      if (boardNumber === profile?.ledBuiltin) boardPins.add("led_builtin");
      for (let number = 0; number <= 15; number += 1) {
        if (stm32PinNumber(board.id, "d" + number) === boardNumber) boardPins.add("d" + number);
      }
      for (let number = 0; number <= 9; number += 1) {
        if (stm32PinNumber(board.id, "a" + number) === boardNumber) boardPins.add("a" + number);
      }
    }
  }
  const checks: {text:string; keys:string[]}[] = [];
  const pins = part.pins.map(pin => {
    const id = keyOf(part,pin);
    const direct = [...(neighbors.get(id) ?? [])];
    const via = new Set<string>();
    const walk = new Set([id]);
    // Traverse wires and other resistors only. Reachability does not imply voltage or current.
    for (const key of walk) {
      const node = nodes.get(key);
      if (!node) continue;
      if (node.p.id === "arduino-uno" && /^[ad]\d+$/.test(node.pin.id)) boardPins.add(node.pin.id);
      if (node.p !== part && node.p.id.startsWith("resistor-")) {
        node.p.pins.forEach(end => walk.add(keyOf(node.p,end)));
      } else if (key !== id && !direct.includes(key)) via.add(node.label);
      neighbors.get(key)?.forEach(next => walk.add(next));
    }
    if (!direct.length && (family === "led" || family === "resistor" ||
      (["dht11","dht22","servo-sg90","hc-sr04","pir","oled-128x64"].includes(family) && pin.id !== "nc"))) {
      const ground = pin.id === "gnd" || pin.id === "cathode";
      const targets = ground ? [...nodes].filter(([,n]) => n.p.id === "arduino-uno" && n.pin.type === "ground").map(([k])=>k) : [];
      checks.push({text:pin.label + " is open." + (ground ? (pin.id === "cathode" ? " In a simple active-high LED circuit, check the return path to GND." : " Check the shared ground.") : ""), keys:[id,...targets]});
    }
    const role = family === "resistor" ? "Nonpolar terminal" : family === "lcd-16x2" && pin.id === "e" ? "Enable strobe" : roles[pin.id] ?? pin.type;
    return {id, label:pin.label, role, warning:pin.warning, direct:direct.map(k=>nodes.get(k)?.label ?? "Unknown endpoint"), via:[...via]};
  });
  const matches = code.split("\n").flatMap((line,i)=>{
    const match = line.match(/\b(?:pinMode|digitalWrite|digitalRead|analogWrite|analogRead|attach|tone|pulseIn)\s*\(\s*(A\d+|P[A-Z]\d+|\d+|LED_BUILTIN)\s*[,)]/);
    if (!match) return [];
    const token = match[1];
    const key = token === "LED_BUILTIN" ? "led_builtin" : /^P[A-Z]\d+$/.test(token) ? token.toLowerCase() : token.startsWith("A") ? token.toLowerCase() : (/analogRead/.test(match[0]) ? "a" : "d") + token;
    return boardPins.has(key) ? [(i+1) + " · " + line.trim()] : [];
  }).slice(0,8);
  const status=family==="arduino-uno"
    ? "Arduino Uno sketches can be compiled and run in the browser using AVR8js with selected component models. This software simulation does not establish physical hardware accuracy."
    : family==="esp32-devkit-v1"
      ? "The ESP32 target can be compiled to firmware, but ESP32 firmware is not executed by the current AVR8js browser simulator. Physical ESP32 behavior is unverified here."
      : family.startsWith("stm32-")
        ? `The ${part.name} target compiles with its STM32duino board profile. Build & Simulate uses a limited source-level runtime; it does not execute the compiled ARM firmware or upload it to hardware.`
      : modeled ? "Simulation logic exists for this component. Hardware accuracy is unverified." : "Catalog part. Behavioral simulation is unconfirmed.";
  return {lesson: lessons[family] ?? part.description, pins, checks, matches, status};
}
