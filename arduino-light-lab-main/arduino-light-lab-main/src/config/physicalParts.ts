export type PhysicalModelKind =
  | "board" | "sensor-board" | "sensor-dome" | "sensor-can" | "probe" | "display-lcd" | "display-oled"
  | "display-segments" | "servo-micro" | "servo-standard" | "motor-dc" | "motor-geared" | "motor-stepper"
  | "motor-nema17" | "motor-bldc" | "linear-actuator" | "driver-board" | "power-module" | "battery-cell"
  | "battery-pack" | "battery-lipo" | "buzzer" | "relay-board" | "led" | "button" | "potentiometer"
  | "keypad" | "resistor" | "capacitor" | "transistor" | "switch" | "fuse" | "water-vessel";

export type PhysicalPartSpec = {
  id: string;
  name: string;
  category: "boards" | "sensors" | "displays" | "actuators" | "communication" | "basic" | "modules" | "controllers" | "power" | "batteries" | "chamber";
  description: string;
  dimensionsMm: [number, number, number];
  massG: number;
  modelKind: PhysicalModelKind;
  pinLabels: string[];
  mountingHolesMm?: [number, number][];
  pcbColor?: string;
  chipLabel?: string;
  imagePath?: string;
  electricalModelAvailable: boolean;
};

type PhysicalSeed = Omit<PhysicalPartSpec, "id" | "name" | "category" | "description" | "imagePath" | "electricalModelAvailable">;

// Reference-sized models for common module variants. Suppliers frequently change
// PCB outlines and connector placement; use the manufacturer's drawing for fabrication.
const BUILTIN_PHYSICAL_SEEDS: Record<string, PhysicalSeed> = {
  "arduino-uno": { dimensionsMm: [68.6, 53.4, 15.2], massG: 25, modelKind: "board", pinLabels: ["D0–D13", "A0–A5", "POWER", "USB-B", "DC jack"], mountingHolesMm: [[-25.4, -17.8], [25.4, -17.8], [-25.4, 17.8], [25.4, 17.8]], pcbColor: "#176b50", chipLabel: "ATmega328P" },
  "esp32-devkit-v1": { dimensionsMm: [27.9, 54.4, 13.5], massG: 9, modelKind: "board", pinLabels: ["38-pin header", "USB micro-B", "ESP32-WROOM-32"], mountingHolesMm: [[-11.2, -24], [11.2, -24], [-11.2, 24], [11.2, 24]], pcbColor: "#172f48", chipLabel: "ESP32-WROOM-32" },
  "stm32-bluepill-f103c8": { dimensionsMm: [53.3, 22.9, 9.5], massG: 5, modelKind: "board", pinLabels: ["2 × 20 header", "Micro-USB", "BOOT0", "RESET"], mountingHolesMm: [[-23, -8.5], [23, -8.5], [-23, 8.5], [23, 8.5]], pcbColor: "#1685ad", chipLabel: "STM32F103C8T6" },
  "stm32-nucleo-c031c6": { dimensionsMm: [68, 56, 13], massG: 23, modelKind: "board", pinLabels: ["Arduino Uno V3", "ST Morpho", "USB-C", "ST-LINK"], mountingHolesMm: [[-29, -22], [29, -22], [-29, 22], [29, 22]], pcbColor: "#08794e", chipLabel: "STM32C031C6" },
  "stm32-nucleo-l031k6": { dimensionsMm: [53, 26, 12], massG: 12, modelKind: "board", pinLabels: ["Arduino Nano headers", "USB", "ST-LINK"], mountingHolesMm: [[-22, -9], [22, -9], [-22, 9], [22, 9]], pcbColor: "#08794e", chipLabel: "STM32L031K6" },
  dht11: { dimensionsMm: [27, 15, 7.8], massG: 2, modelKind: "sensor-board", pinLabels: ["VCC", "DATA", "NC", "GND"], pcbColor: "#247d54", chipLabel: "DHT11" },
  dht22: { dimensionsMm: [27, 15, 8], massG: 2, modelKind: "sensor-board", pinLabels: ["VCC", "DATA", "NC", "GND"], pcbColor: "#247d54", chipLabel: "AM2302" },
  "hc-sr04": { dimensionsMm: [45, 20, 15.5], massG: 9, modelKind: "sensor-board", pinLabels: ["VCC", "TRIG", "ECHO", "GND"], pcbColor: "#187db8", chipLabel: "HC-SR04" },
  pir: { dimensionsMm: [32, 24, 25], massG: 8, modelKind: "sensor-dome", pinLabels: ["VCC", "OUT", "GND"], pcbColor: "#13865b", chipLabel: "HC-SR501" },
  ldr: { dimensionsMm: [5, 5, 12], massG: 1, modelKind: "sensor-can", pinLabels: ["Lead 1", "Lead 2"] },
  "ir-sensor": { dimensionsMm: [32, 14, 7], massG: 3, modelKind: "sensor-board", pinLabels: ["VCC", "GND", "OUT"], pcbColor: "#172f3c", chipLabel: "IR receiver" },
  MQ2: { dimensionsMm: [32, 22, 27], massG: 12, modelKind: "sensor-can", pinLabels: ["VCC", "GND", "AO", "DO"], pcbColor: "#258057", chipLabel: "MQ-2" },
  "sound-sensor": { dimensionsMm: [32, 20, 10], massG: 4, modelKind: "sensor-board", pinLabels: ["VCC", "GND", "AO", "DO"], pcbColor: "#176950", chipLabel: "LM393" },
  "rain-sensor": { dimensionsMm: [50, 40, 3], massG: 8, modelKind: "sensor-board", pinLabels: ["VCC", "GND", "AO", "DO"], pcbColor: "#087947", chipLabel: "LM393" },
  "soil-moisture": { dimensionsMm: [60, 20, 7], massG: 15, modelKind: "probe", pinLabels: ["VCC", "GND", "AO", "DO"], pcbColor: "#278452", chipLabel: "YL-69" },
  mpu6050: { dimensionsMm: [21, 16, 3.5], massG: 1, modelKind: "sensor-board", pinLabels: ["VCC", "GND", "SCL", "SDA", "XDA", "XCL", "AD0", "INT"], pcbColor: "#202d37", chipLabel: "MPU-6050" },
  "gps-neo6m": { dimensionsMm: [25, 25, 7], massG: 5, modelKind: "sensor-board", pinLabels: ["VCC", "GND", "TX", "RX"], pcbColor: "#1c7890", chipLabel: "NEO-6M" },
  "turbidity-sensor": { dimensionsMm: [32, 20, 8], massG: 5, modelKind: "sensor-board", pinLabels: ["VCC", "GND", "AO", "DO"], pcbColor: "#1a8b53", chipLabel: "LM393" },
  "turbidity-probe": { dimensionsMm: [120, 18, 18], massG: 30, modelKind: "probe", pinLabels: ["Sensor lead", "Sensor lead"] },
  "water-chamber": { dimensionsMm: [35, 35, 52], massG: 45, modelKind: "water-vessel", pinLabels: [] },
  "lcd-16x2": { dimensionsMm: [80, 36, 13], massG: 18, modelKind: "display-lcd", pinLabels: ["VSS", "VDD", "VO", "RS", "RW", "E", "D0–D7", "A", "K"], mountingHolesMm: [[-36, -13], [36, -13], [-36, 13], [36, 13]], pcbColor: "#18764e" },
  "oled-128x64": { dimensionsMm: [27, 27, 4], massG: 2, modelKind: "display-oled", pinLabels: ["GND", "VCC", "SCL", "SDA"], mountingHolesMm: [[-10, -10], [10, -10], [-10, 10], [10, 10]], pcbColor: "#14624e" },
  "7segment": { dimensionsMm: [14, 25, 8], massG: 2, modelKind: "display-segments", pinLabels: ["A", "B", "C", "D", "E", "F", "G", "DP", "COM"] },
  "7segment-2digit": { dimensionsMm: [25, 19, 8], massG: 3, modelKind: "display-segments", pinLabels: ["Segments A–G", "DP", "Digit 1", "Digit 2"] },
  "7segment-4digit": { dimensionsMm: [50, 19, 8], massG: 5, modelKind: "display-segments", pinLabels: ["Segments A–G", "DP", "Digit 1–4"] },
  "led-matrix-8x8": { dimensionsMm: [32, 32, 8], massG: 5, modelKind: "display-segments", pinLabels: ["Rows 1–8", "Columns 1–8"] },
  "tft-display": { dimensionsMm: [70, 45, 8], massG: 18, modelKind: "display-oled", pinLabels: ["VCC", "GND", "CS", "RESET", "D/C", "MOSI", "SCK", "LED"], pcbColor: "#157a52" },
  "servo-sg90": { dimensionsMm: [22.8, 12.2, 28.5], massG: 9, modelKind: "servo-micro", pinLabels: ["PWM / orange", "+5V / red", "GND / brown"] },
  "dc-motor": { dimensionsMm: [27, 15, 12], massG: 18, modelKind: "motor-dc", pinLabels: ["M+", "M−"] },
  "stepper-motor": { dimensionsMm: [28, 20, 35], massG: 38, modelKind: "motor-stepper", pinLabels: ["Blue", "Pink", "Yellow", "Orange", "Red common"] },
  buzzer: { dimensionsMm: [12, 12, 9.5], massG: 2, modelKind: "buzzer", pinLabels: ["+", "−"] },
  relay: { dimensionsMm: [40, 20, 18], massG: 12, modelKind: "relay-board", pinLabels: ["VCC", "GND", "IN", "COM", "NO", "NC"], pcbColor: "#258352", chipLabel: "5V relay" },
  hc05: { dimensionsMm: [28, 15, 4], massG: 3, modelKind: "sensor-board", pinLabels: ["EN", "VCC", "GND", "TXD", "RXD", "STATE"], pcbColor: "#216e9e", chipLabel: "HC-05" },
  esp8266: { dimensionsMm: [24, 16, 3], massG: 2, modelKind: "sensor-board", pinLabels: ["3V3", "GND", "TX", "RX", "EN", "RST", "GPIO0", "GPIO2"], pcbColor: "#d7dce0", chipLabel: "ESP8266" },
  nrf24l01: { dimensionsMm: [29, 16, 4], massG: 3, modelKind: "sensor-board", pinLabels: ["GND", "VCC", "CE", "CSN", "SCK", "MOSI", "MISO", "IRQ"], pcbColor: "#1d718f", chipLabel: "nRF24L01+" },
  "rfid-rc522": { dimensionsMm: [60, 40, 5], massG: 8, modelKind: "sensor-board", pinLabels: ["SDA", "SCK", "MOSI", "MISO", "IRQ", "GND", "RST", "3V3"], pcbColor: "#21865f", chipLabel: "MFRC522" },
  "led-yellow": { dimensionsMm: [5, 5, 8.7], massG: 1, modelKind: "led", pinLabels: ["Anode", "Cathode"] },
  "led-red": { dimensionsMm: [5, 5, 8.7], massG: 1, modelKind: "led", pinLabels: ["Anode", "Cathode"] },
  "led-green": { dimensionsMm: [5, 5, 8.7], massG: 1, modelKind: "led", pinLabels: ["Anode", "Cathode"] },
  "led-blue": { dimensionsMm: [5, 5, 8.7], massG: 1, modelKind: "led", pinLabels: ["Anode", "Cathode"] },
  "rgb-led": { dimensionsMm: [5, 5, 9], massG: 1, modelKind: "led", pinLabels: ["R", "G", "B", "Common"] },
  "push-button": { dimensionsMm: [6, 6, 5], massG: 1, modelKind: "button", pinLabels: ["1A", "1B", "2A", "2B"] },
  potentiometer: { dimensionsMm: [17, 17, 27], massG: 8, modelKind: "potentiometer", pinLabels: ["CCW", "Wiper", "CW"] },
  "keypad-4x4": { dimensionsMm: [69, 77, 2], massG: 15, modelKind: "keypad", pinLabels: ["R1–R4", "C1–C4"] },
  "resistor-220": { dimensionsMm: [6.3, 2.4, 2.4], massG: 0.2, modelKind: "resistor", pinLabels: ["Lead 1", "Lead 2"] },
  "resistor-1k": { dimensionsMm: [6.3, 2.4, 2.4], massG: 0.2, modelKind: "resistor", pinLabels: ["Lead 1", "Lead 2"] },
  "resistor-10k": { dimensionsMm: [6.3, 2.4, 2.4], massG: 0.2, modelKind: "resistor", pinLabels: ["Lead 1", "Lead 2"] },
  capacitor: { dimensionsMm: [5, 5, 11], massG: 0.5, modelKind: "capacitor", pinLabels: ["Positive", "Negative"] },
  "transistor-npn": { dimensionsMm: [4.5, 4.5, 5], massG: 0.4, modelKind: "transistor", pinLabels: ["Emitter", "Base", "Collector"] },
};

const extra = (
  id: string, name: string, category: PhysicalPartSpec["category"], description: string,
  dimensionsMm: [number, number, number], massG: number, modelKind: PhysicalModelKind,
  pinLabels: string[], options: Partial<Pick<PhysicalPartSpec, "mountingHolesMm" | "pcbColor" | "chipLabel" | "imagePath">> = {},
): PhysicalPartSpec => ({ id, name, category, description, dimensionsMm, massG, modelKind, pinLabels, electricalModelAvailable: false, ...options });

export const EXTRA_PHYSICAL_PARTS: PhysicalPartSpec[] = [
  extra("servo-mg90s", "Servo MG90S", "actuators", "Metal gear micro servo · reference size", [22.8, 12.2, 28.5], 13.4, "servo-micro", ["PWM", "+5V", "GND"], { imagePath: "/components/servo-mg90s.svg" }),
  extra("servo-mg995", "Servo MG995", "actuators", "Standard-size metal gear servo · reference size", [40.7, 19.7, 42.9], 55, "servo-standard", ["PWM", "+5V", "GND"]),
  extra("servo-mg996r", "Servo MG996R", "actuators", "High torque standard-size servo · reference size", [40.7, 19.7, 42.9], 55, "servo-standard", ["PWM", "+5V", "GND"]),
  extra("motor-nema17", "NEMA 17 Stepper Motor", "actuators", "42 mm face-frame hybrid stepper · reference size", [42, 42, 48], 280, "motor-nema17", ["A1", "A2", "B1", "B2"], { mountingHolesMm: [[-15.5, -15.5], [15.5, -15.5], [-15.5, 15.5], [15.5, 15.5]] }),
  extra("motor-geared-n20", "N20 Geared DC Motor", "actuators", "Micro metal gearmotor · ratio varies by SKU", [12, 10, 26], 10, "motor-geared", ["M+", "M−"]),
  extra("motor-bldc", "BLDC Outrunner Motor", "actuators", "Hobby brushless motor · three phase leads", [28, 28, 25], 45, "motor-bldc", ["Phase A", "Phase B", "Phase C"]),
  extra("linear-actuator-12v", "12V Mini Linear Actuator", "actuators", "Motorized lead-screw actuator · reference size", [24, 24, 110], 170, "linear-actuator", ["Motor +", "Motor −"]),
  extra("pca9685-16ch", "PCA9685 16-Channel Servo Driver", "controllers", "I²C PWM breakout · logic header and separate servo-power terminal", [25, 63, 16], 8, "driver-board", ["VCC", "GND", "SCL", "SDA", "OE", "V+", "Servo GND"], { mountingHolesMm: [[-9.5, -28], [9.5, -28], [-9.5, 28], [9.5, 28]], pcbColor: "#187b55", chipLabel: "PCA9685", imagePath: "/components/pca9685-16ch.svg" }),
  extra("driver-l298n", "L298N Motor Driver", "controllers", "Dual H-bridge module with heatsink", [43, 43, 27], 28, "driver-board", ["ENA", "IN1", "IN2", "IN3", "IN4", "ENB", "VCC", "GND", "5V", "OUT1–4"], { mountingHolesMm: [[-17, -17], [17, -17], [-17, 17], [17, 17]], pcbColor: "#176b46", chipLabel: "L298N" }),
  extra("driver-l293d", "L293D Motor Driver Board", "controllers", "Dual H-bridge driver breakout", [32, 23, 8], 4, "driver-board", ["VCC1", "VCC2", "GND", "IN1–4", "OUT1–4"], { pcbColor: "#168052", chipLabel: "L293D" }),
  extra("driver-tb6612fng", "TB6612FNG Motor Driver", "controllers", "Dual brushed DC motor driver breakout", [20, 24, 7], 3, "driver-board", ["VM", "VCC", "GND", "AIN1", "AIN2", "PWMA", "BIN1", "BIN2", "PWMB", "STBY"], { pcbColor: "#176f54", chipLabel: "TB6612FNG" }),
  extra("driver-a4988", "A4988 Stepper Driver", "controllers", "Step/direction carrier with heatsink", [20, 15, 12], 4, "driver-board", ["VMOT", "GND", "VDD", "STEP", "DIR", "ENABLE", "1A", "1B", "2A", "2B"], { pcbColor: "#b83c62", chipLabel: "A4988" }),
  extra("driver-drv8825", "DRV8825 Stepper Driver", "controllers", "Step/direction carrier with heatsink", [20, 15, 13], 4, "driver-board", ["VMOT", "GND", "VDD", "STEP", "DIR", "ENABLE", "1A", "1B", "2A", "2B"], { pcbColor: "#7b4bb2", chipLabel: "DRV8825" }),
  extra("driver-bts7960", "BTS7960 H-Bridge Driver", "controllers", "High-current half-bridge driver module", [50, 50, 34], 45, "driver-board", ["RPWM", "LPWM", "R_EN", "L_EN", "VCC", "GND", "B+", "B−", "M+", "M−"], { pcbColor: "#c44743", chipLabel: "BTS7960" }),
  extra("converter-lm2596", "LM2596 Buck Converter", "power", "Adjustable step-down module with inductor and trim pot", [43, 21, 16], 12, "power-module", ["VIN+", "VIN−", "VOUT+", "VOUT−"], { mountingHolesMm: [[-17, -7], [17, -7], [-17, 7], [17, 7]], pcbColor: "#137a4d", chipLabel: "LM2596" }),
  extra("converter-mp1584", "MP1584 Mini Buck Converter", "power", "Compact adjustable step-down module", [22, 17, 8], 3, "power-module", ["VIN+", "VIN−", "VOUT+", "VOUT−"], { pcbColor: "#1b8a5b", chipLabel: "MP1584" }),
  extra("converter-boost", "DC-DC Boost Converter", "power", "Adjustable step-up module · reference layout", [36, 18, 12], 7, "power-module", ["VIN+", "VIN−", "VOUT+", "VOUT−"], { pcbColor: "#16814e", chipLabel: "BOOST" }),
  extra("bms-3s", "3S Li-ion BMS Board", "power", "3-cell protection and balance board · current rating varies", [51, 20, 8], 8, "power-module", ["B−", "B1", "B2", "B+", "P−", "P+"], { pcbColor: "#156c4e", chipLabel: "3S BMS" }),
  extra("charger-tp4056", "TP4056 Li-ion Charger", "power", "Single-cell USB charging module with protection", [27, 19, 5], 3, "power-module", ["IN+", "IN−", "B+", "B−", "OUT+", "OUT−"], { pcbColor: "#247c55", chipLabel: "TP4056" }),
  extra("regulator-5v", "5V Linear Regulator Module", "power", "Three-pin regulator breakout · package varies", [25, 16, 12], 4, "power-module", ["VIN", "GND", "VOUT"], { pcbColor: "#16814e", chipLabel: "5V REG" }),
  extra("power-distribution-board", "Power Distribution Board", "power", "Multi-output battery power board · reference layout", [50, 35, 9], 12, "driver-board", ["BAT+", "BAT−", "OUT1+", "OUT1−", "OUT2+", "OUT2−"], { mountingHolesMm: [[-20, -12], [20, -12], [-20, 12], [20, 12]], pcbColor: "#182b39", chipLabel: "PDB" }),
  extra("mosfet-module", "MOSFET Switch Module", "power", "Logic-level load switch breakout", [35, 25, 14], 8, "power-module", ["SIG", "VCC", "GND", "LOAD+", "LOAD−"], { pcbColor: "#16784e", chipLabel: "MOSFET" }),
  extra("fuse-holder-inline", "Inline Blade Fuse Holder", "power", "Wired automotive blade fuse holder", [34, 16, 13], 8, "fuse", ["IN", "OUT"]),
  extra("rocker-switch", "Panel Rocker Switch", "power", "Two-position panel switch · terminal layout varies", [19, 13, 24], 6, "switch", ["COM", "NO"]),
  extra("battery-18650", "18650 Li-ion Cell", "batteries", "18 × 65 mm cylindrical cell envelope", [18.6, 18.6, 65.2], 48, "battery-cell", ["Positive", "Negative"]),
  extra("battery-pack-2s", "2S Li-ion Pack", "batteries", "Two-cell series pack · protection varies by product", [38, 20, 68], 100, "battery-pack", ["Pack+", "Pack−", "Balance tap"]),
  extra("battery-pack-3s", "3S Li-ion Pack", "batteries", "Three-cell series pack · protection varies by product", [57, 20, 68], 150, "battery-pack", ["Pack+", "Pack−", "Balance taps"]),
  extra("battery-pack-4s", "4S Li-ion Pack", "batteries", "Four-cell series pack · protection varies by product", [76, 20, 68], 200, "battery-pack", ["Pack+", "Pack−", "Balance taps"]),
  extra("battery-lipo-3s", "3S LiPo Pack", "batteries", "Pouch-cell pack with balance lead · capacity varies", [35, 23, 68], 180, "battery-lipo", ["Pack+", "Pack−", "Balance taps"]),
];

export function getPhysicalPartSpec(part: { id: string; name: string; category: string; description: string; imagePath?: string }): PhysicalPartSpec | undefined {
  const extraPart = EXTRA_PHYSICAL_PARTS.find((item) => item.id === part.id);
  if (extraPart) return extraPart;
  const seed = BUILTIN_PHYSICAL_SEEDS[part.id];
  if (!seed) return undefined;
  return {
    ...seed,
    id: part.id,
    name: part.name,
    description: part.description,
    category: part.category as PhysicalPartSpec["category"],
    imagePath: part.imagePath,
    electricalModelAvailable: true,
  };
}
