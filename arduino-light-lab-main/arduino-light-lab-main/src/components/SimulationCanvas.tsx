import React, { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Plus, Play, Square, Code, Trash2, MoreHorizontal, FolderOpen, X, Library, Sparkles, Save, LayoutGrid, Loader2, ZoomIn, ZoomOut, LocateFixed, Box } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ComponentLibrary } from "./ComponentLibrary";
import { LibraryManager } from "./LibraryManager";
import { CodeEditor } from "./CodeEditor";
import { DebugConsole, DebugLog } from "./DebugConsole";
import { getUltrasonicEngine } from "../simulation/UltrasonicEngine";
import { getLCDEngine } from "../simulation/LCDEngine";
import { getOLEDEngine } from "../simulation/OLEDEngine";
import { getTurbidityEngine, TurbidityEngine, MediumType } from "../simulation/TurbidityEngine";
import { getServoEngine } from "../simulation/ServoEngine";
import { getSevenSegmentEngine } from "../simulation/SevenSegmentEngine";
import { getDHT11Engine } from "../simulation/DHT11Engine";
import { getDHT22Engine } from "../simulation/DHT22Engine";
import { getPIREngine } from "../simulation/PIREngine";
import { getMQ2Engine, MQ2Engine, GasType } from "../simulation/MQ2Engine";
import { simulateLCDFromCode } from "../simulation/LCDHardwareSimulator";
import { UniversalComponent } from "./components/UniversalComponent";
import { PlacedComponent } from "@/types/components";
import { COMPONENT_DATA } from "@/config/componentsData";
import { getStm32BoardProfile, isStm32Board, stm32PinNumber } from "@/config/boardProfiles";
import { saveProject, getAllProjects, loadProject, deleteProject, type Project } from "@/utils/projectStorage";
import { AVREmulator, type HexSegment } from "../emulator/AVREmulator";
import { HardwareAbstractionLayer } from "../emulator/HardwareAbstractionLayer";
import { AVR8jsWrapper } from "../emulator/AVR8jsWrapper";
import { Esp32SketchRuntime, Stm32SketchRuntime } from "../emulator/Esp32SketchRuntime";
import { getPWMRouter } from "../emulator/PWMRouter";
import { getSimulationClock } from "../emulator/SimulationClock";
import { routeWire, roundedWirePath, type WireDirection } from "@/utils/circuitWireRouter";
import { inferPinDirection } from "@/utils/wireRouting";
import { getSoilMoistureEnvironment, subscribeSoilMoistureEnvironment } from "@/simulation/SoilMoistureEnvironment";
import { configureTrafficPins, getTrafficSignalState, resetTrafficSignalState, subscribeTrafficSignals, updateTrafficSignalPin } from "@/simulation/TrafficEnvironment";
import { getUltrasonicEnvironment, subscribeUltrasonicEnvironment } from "@/simulation/UltrasonicEnvironment";
import { createStm32ParallelLcdSketch } from "./stm32Sketches";


interface Wire {
  id: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  startPinId: string;
  endPinId: string;
  waypoints?: { x: number; y: number }[]; // Optional waypoints for manual routing
  color?: string; // Wire color for visual distinction
}

// Pin Connection Registry - tracks which components are connected to which Arduino pins
interface PinConnection {
  componentId: string;
  componentName: string;
  arduinoPin: string;
  wireId: string;
}

function getEsp32ButtonPins(parts: PlacedComponent[], wires: Wire[]): Record<string, number> {
  const board = parts.find((part) => part.id === "esp32-devkit-v1");
  if (!board) return {};
  const result: Record<string, number> = {};
  for (const button of parts.filter((part) => part.id === "push-button")) {
    for (const pin of button.pins) {
      const fullPinId = button.instanceId + "-" + pin.id;
      const wire = wires.find((item) => item.startPinId === fullPinId || item.endPinId === fullPinId);
      if (!wire) continue;
      const boardPinId = wire.startPinId === fullPinId ? wire.endPinId : wire.startPinId;
      if (!boardPinId.startsWith(board.instanceId + "-")) continue;
      const match = boardPinId.slice(board.instanceId.length + 1).match(/^gpio(\d+)$/i);
      if (match) {
        result[button.instanceId] = Number(match[1]);
        break;
      }
    }
  }
  return result;
}

function getStm32ButtonPins(parts: PlacedComponent[], wires: Wire[]): Record<string, number> {
  const board = parts.find((part) => isStm32Board(part.id));
  if (!board) return {};
  const result: Record<string, number> = {};
  for (const button of parts.filter((part) => part.id === "push-button")) {
    for (const pin of button.pins) {
      const fullPinId = button.instanceId + "-" + pin.id;
      const wire = wires.find((item) => item.startPinId === fullPinId || item.endPinId === fullPinId);
      if (!wire) continue;
      const boardPinId = wire.startPinId === fullPinId ? wire.endPinId : wire.startPinId;
      if (!boardPinId.startsWith(board.instanceId + "-")) continue;
      const pinNumber = stm32PinNumber(board.id, boardPinId.slice(board.instanceId.length + 1));
      if (pinNumber !== undefined) {
        result[button.instanceId] = pinNumber;
        break;
      }
    }
  }
  return result;
}

import { CircuitChat } from "./CircuitChat";
import { plan, type Design } from "./circuitPlanner";
type CanvasDraft = {parts:PlacedComponent[]; wires:Wire[]; code:string};
type WorkspacePanel = "assistant" | "components" | "code";
const findStm32Board = (parts: PlacedComponent[]) => parts.find((part) => isStm32Board(part.id));

function createWiredStm32LcdSketch(board: PlacedComponent, parts: PlacedComponent[], wires: Wire[]): string | undefined {
  const profile = getStm32BoardProfile(board.id);
  const displays = parts.filter((part) => part.id === "lcd-16x2");
  if (!profile || displays.length !== 1) return undefined;

  const display = displays[0];
  const mapped: Record<string, number> = {};
  const powerPins = new Set<string>();
  for (const wire of wires) {
    const displayPinId = wire.startPinId.startsWith(display.instanceId + "-")
      ? wire.startPinId
      : wire.endPinId.startsWith(display.instanceId + "-")
        ? wire.endPinId
        : undefined;
    if (!displayPinId) continue;
    const boardPinId = wire.startPinId === displayPinId ? wire.endPinId : wire.startPinId;
    if (!boardPinId.startsWith(board.instanceId + "-")) continue;

    const terminal = displayPinId.slice(display.instanceId.length + 1).toLowerCase();
    const boardPinName = boardPinId.slice(board.instanceId.length + 1).toLowerCase();
    if (terminal === "vdd" || terminal === "vss") powerPins.add(terminal);
    const number = profile.pinNumbers[boardPinName];
    if (number !== undefined && ["rs", "e", "d4", "d5", "d6", "d7"].includes(terminal)) {
      mapped[terminal === "e" ? "enable" : terminal] = number;
    }
  }

  if (!powerPins.has("vdd") || !powerPins.has("vss") ||
      !["rs", "enable", "d4", "d5", "d6", "d7"].every((pin) => mapped[pin] !== undefined)) {
    return undefined;
  }
  return createStm32ParallelLcdSketch({
    rs: mapped.rs, enable: mapped.enable,
    d4: mapped.d4, d5: mapped.d5, d6: mapped.d6, d7: mapped.d7,
  });
}

function isStm32CubeHalSketch(code: string): boolean {
  return /#\s*include\s*[<"]main\.h[>"]/i.test(code) ||
    /\b(?:I2C_HandleTypeDef|HAL_I2C_[A-Za-z0-9_]+)\b/.test(code);
}

function normalizePlacedComponents(components: PlacedComponent[]): PlacedComponent[] {
  return components.map((component) => {
    const componentProfile = COMPONENT_DATA.find((item) => item.id === component.id);
    if (component.id === "servo-mg90s" && componentProfile) {
      return {
        ...component,
        width: componentProfile.width,
        height: componentProfile.height,
        pins: componentProfile.pins,
      };
    }

    const stm32Profile = getStm32BoardProfile(component.id);
    const stm32ComponentProfile = stm32Profile && componentProfile;
    if (!stm32Profile || !stm32ComponentProfile) return component;

    const previousWidth = component.width || componentProfile.width;
    const previousHeight = component.height || componentProfile.height;
    return {
      ...component,
      // Keep old projects visually centered while adopting the smaller board and matching pins.
      x: component.x + (previousWidth - componentProfile.width) / 2,
      y: component.y + (previousHeight - componentProfile.height) / 2,
      width: stm32ComponentProfile.width,
      height: stm32ComponentProfile.height,
      pins: stm32ComponentProfile.pins,
    };
  });
}

const soilMoistureDemoSketch = `const int soilPin = A0;
const int dryReference = 900;
const int wetReference = 300;

void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(soilPin);
  int moisture = map(raw, dryReference, wetReference, 0, 100);
  moisture = constrain(moisture, 0, 100);

  Serial.print("Soil ADC: ");
  Serial.print(raw);
  Serial.print(" | Estimated moisture: ");
  Serial.print(moisture);
  Serial.println("%");
  delay(500);
}
`;
export const SimulationCanvas = ({ onOpenDesign }: { onOpenDesign?: () => void } = {}) => {
  const navigate = useNavigate();
  const [activePanel, setActivePanel] = useState<WorkspacePanel | null>(null);
  const toggleWorkspacePanel = (panel: WorkspacePanel) => {
    setActivePanel((current) => current === panel ? null : panel);
  };
  const [tutorId, setTutorId] = useState("");
  const [selectedComponentId, setSelectedComponentId] = useState("");
  const [focusPins, setFocusPins] = useState<string[]>([]);
  const inspectPart = (id: string) => {
    setTutorId(id);
    setSelectedComponentId(id);
    setFocusPins([]);
  };
  const [isSimulating, setIsSimulating] = useState(false);
  const [showLibraryManager, setShowLibraryManager] = useState(false);
  const [placedComponents, setPlacedComponents] = useState<PlacedComponent[]>(
    [],
  );
  const [wires, setWires] = useState<Wire[]>([]);
  const isEsp32Target = placedComponents.some((part) => part.id === "esp32-devkit-v1");
  const activeStm32Board = findStm32Board(placedComponents);
  const activeStm32Profile = getStm32BoardProfile(activeStm32Board?.id);
  const isStm32Target = Boolean(activeStm32Profile);
  const [esp32RunInProgress, setEsp32RunInProgress] = useState(false);
  const [esp32RunRequestId, setEsp32RunRequestId] = useState(0);
  const esp32RuntimeRef = useRef<Esp32SketchRuntime | null>(null);
  const stm32RuntimeRef = useRef<Stm32SketchRuntime | null>(null);
  const [simulationScreenshot, setSimulationScreenshot] = useState<string | null>(null);
  const [circuitStorageReady, setCircuitStorageReady] = useState(false);
  const [drawingWire, setDrawingWire] = useState<{
    startX: number;
    startY: number;
    startPinId: string;
    componentInstanceId: string;
    waypoints: { x: number; y: number }[]; // Track waypoints while drawing
  } | null>(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [draggingComponent, setDraggingComponent] = useState<string | null>(
    null,
  );
  const componentDragRef = useRef<{
    instanceId: string;
    pointerId: number;
    offsetX: number;
    offsetY: number;
    x: number;
    y: number;
  } | null>(null);
  const pendingDragPointerRef = useRef<{ pointerId: number; clientX: number; clientY: number } | null>(null);
  const dragFrameRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (dragFrameRef.current !== null) cancelAnimationFrame(dragFrameRef.current);
    esp32RuntimeRef.current?.stop();
    stm32RuntimeRef.current?.stop();
  }, []);
  const [currentCode, setCurrentCode] = useState<string>("");
  const [compilerOutput, setCompilerOutput] = useState("");
  const [compiledCode, setCompiledCode] = useState<{
    pinStates?: Record<string, number>;
    pinModes?: Record<string, string>;
    analogValues?: Record<string, number>;
    servoPositions?: Record<string, number>;
    delays?: number[];
    delayMs?: number;
    code?: string;
    timestamp?: number;
    hasLCD?: boolean;
    hasOLED?: boolean; // Track OLED I2C display usage
    lcdText?: { line1: string; line2: string }; // LCD display text
    serialOutput?: string[];
    sensorValues?: Record<string, number>;
    functionTypes?: Record<string, number>;
    hasBlinking?: boolean;
    pinVariableMap?: Record<string, string>;
  }>({});
  const [blinkInterval, setBlinkInterval] = useState<number | null>(null);
  const [forceUpdate, setForceUpdate] = useState(0); // Force component re-render
  const [isCodeUploaded, setIsCodeUploaded] = useState(false); // Track if code is compiled and uploaded

  // Serial Monitor state
  const [debugLogs, setDebugLogs] = useState<DebugLog[]>([]);
  const [consoleExpanded, setConsoleExpanded] = useState(false);
  const [consoleHeight, setConsoleHeight] = useState(200);

  // Pin connection tracking
  const [currentBlinkState, setCurrentBlinkState] = useState<
    Record<string, boolean>
  >({});
  const [isDragOver, setIsDragOver] = useState(false); // Track if dragging over canvas
  const [pinConnections, setPinConnections] = useState<PinConnection[]>([]); // NEW: Track pin connections
  const [showProjectsMenu, setShowProjectsMenu] = useState(false);
  const [savedProjects, setSavedProjects] = useState<Project[]>([]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasZoom, setCanvasZoom] = useState(1);
  const [canvasOffset, setCanvasOffset] = useState({ x: 0, y: 0 });
  const [canvasViewport, setCanvasViewport] = useState({ width: 1200, height: 800 });
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const updateViewport = () => setCanvasViewport({ width: canvas.clientWidth, height: canvas.clientHeight });
    updateViewport();
    const observer = new ResizeObserver(updateViewport);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  const runProjectRef = useRef<(code: string) => void>(() => undefined);
  const connectSoilSensorRef = useRef<() => void>(() => undefined);

  // Compiler Mode state
  const [useCompilerMode, setUseCompilerMode] = useState(true); // ✅ Arduino CLI + AVR8.js (real compiler)
  const [useAVR8js, setUseAVR8js] = useState(true); // Use AVR8.js (true) or custom emulator (false)
  const [avrEmulator, setAvrEmulator] = useState<AVREmulator | null>(null);
  const [avr8jsEmulator, setAvr8jsEmulator] = useState<AVR8jsWrapper | null>(null);
  const [emulatorRunning, setEmulatorRunning] = useState(false);
  const emulatorIntervalRef = useRef<number | null>(null);

  // Feed the soil scene's ADC model into the selected board's analog input.
  useEffect(() => {
    const syncSoilInput = (state: ReturnType<typeof getSoilMoistureEnvironment>) => {
      const sensor = placedComponents.find((part) => part.id === "soil-moisture");
      if (!sensor) return;
      const sensorPin = sensor.instanceId + "-aout";
      const wire = wires.find((item) => item.startPinId === sensorPin || item.endPinId === sensorPin);
      if (!wire) return;
      const otherPinId = wire.startPinId === sensorPin ? wire.endPinId : wire.startPinId;
      const board = placedComponents.find((part) =>
        (part.id === "arduino-uno" || part.id === "esp32-devkit-v1" || isStm32Board(part.id)) &&
        otherPinId.startsWith(part.instanceId + "-"),
      );
      if (!board) return;
      const pinId = otherPinId.slice(board.instanceId.length + 1).toLowerCase();
      const analogPin = pinId.match(/^a([0-5])$/);
      const gpioPin = pinId.match(/^gpio(\d+)$/);
      const stm32Pin = isStm32Board(board.id) ? stm32PinNumber(board.id, pinId) : undefined;
      if (board.id === "arduino-uno" && analogPin) {
        avr8jsEmulator?.setAnalogValue(14 + Number(analogPin[1]), state.voltage);
      } else if (board.id === "esp32-devkit-v1" && gpioPin) {
        esp32RuntimeRef.current?.setAnalogInput(Number(gpioPin[1]), state.adcValue * 4095 / 1023);
      } else if (isStm32Board(board.id) && stm32Pin !== undefined) {
        stm32RuntimeRef.current?.setAnalogInput(stm32Pin, state.adcValue * 4095 / 1023);
      }
    };
    syncSoilInput(getSoilMoistureEnvironment());
    return subscribeSoilMoistureEnvironment(syncSoilInput);
  }, [avr8jsEmulator, isSimulating, placedComponents, wires]);
  // The focused ultrasonic lab drives the same HC-SR04 model used by the sketch.
  useEffect(() => {
    const syncUltrasonicInput = (state: ReturnType<typeof getUltrasonicEnvironment>) => {
      const ultrasonic = getUltrasonicEngine();
      placedComponents.filter((part) => part.id === "hc-sr04").forEach((sensor) => {
        ultrasonic.setDistance(sensor.instanceId, state.distanceCm);
      });
    };
    syncUltrasonicInput(getUltrasonicEnvironment());
    return subscribeUltrasonicEnvironment(syncUltrasonicInput);
  }, [placedComponents]);

  // Feed the road scene into the live sensor engines and AVR digital input.
  // FC-51 style IR obstacle modules pull OUT low when a vehicle is detected.
  useEffect(() => {
    const syncTrafficInputs = (state: ReturnType<typeof getTrafficSignalState>) => {
      const ultrasonic = getUltrasonicEngine();
      placedComponents.filter((part) => part.id === "hc-sr04").forEach((sensor) => {
        ultrasonic.setDistance(sensor.instanceId, state.distanceCm);
      });

      const irSensor = placedComponents.find((part) => part.id === "ir-sensor");
      const board = findStm32Board(placedComponents)
        ?? placedComponents.find((part) => part.id === "esp32-devkit-v1")
        ?? placedComponents.find((part) => part.id === "arduino-uno");
      if (!irSensor || !board) return;
      const sensorPin = `${irSensor.instanceId}-out`;
      const wire = wires.find((item) => item.startPinId === sensorPin || item.endPinId === sensorPin);
      if (!wire) return;
      const boardPinId = wire.startPinId === sensorPin ? wire.endPinId : wire.startPinId;
      if (!boardPinId.startsWith(`${board.instanceId}-`)) return;
      const pinNumber = Number(extractArduinoPinNumber(boardPinId));
      if (!Number.isInteger(pinNumber)) return;
      setBoardDigitalInput(pinNumber, !state.irDetected);
    };
    syncTrafficInputs(getTrafficSignalState());
    return subscribeTrafficSignals(syncTrafficInputs);
  }, [avr8jsEmulator, placedComponents, wires]);

  // Water Chamber Turbidity Editor state
  const [editingWaterChamber, setEditingWaterChamber] = useState<string | null>(null); // instanceId of water chamber being edited
  const [waterChamberTurbidity, setWaterChamberTurbidity] = useState<number>(50); // Current turbidity value (0-1000 NTU)

  // 🦾 Servo Motor state - tracks real-time servo angles for UI updates
  const [servoAngles, setServoAngles] = useState<Record<string, number>>({}); // instanceId -> angle (0-180°)

  // 🌡️ DHT11 Sensor state - tracks temperature and humidity for UI editing
  const [editingDHT11, setEditingDHT11] = useState<string | null>(null); // instanceId of DHT11 being edited
  const [dht11Temperature, setDHT11Temperature] = useState<number>(25); // Current temperature value (0-50°C)
  const [dht11Humidity, setDHT11Humidity] = useState<number>(50); // Current humidity value (20-90%)
  const [dht11Values, setDHT11Values] = useState<Record<string, { temperature: number; humidity: number }>>({}); // All DHT11 values

  // 🌡️ DHT22 Sensor state - HIGH PRECISION: tracks temperature and humidity for UI editing
  const [editingDHT22, setEditingDHT22] = useState<string | null>(null); // instanceId of DHT22 being edited
  const [dht22Temperature, setDHT22Temperature] = useState<number>(22); // Current temperature value (-40 to 80°C)
  const [dht22Humidity, setDHT22Humidity] = useState<number>(45); // Current humidity value (0-100%)
  const [dht22Values, setDHT22Values] = useState<Record<string, { temperature: number; humidity: number }>>({}); // All DHT22 values

  // 🚶 PIR Motion Sensor state - tracks motion detection for UI editing
  const [editingPIR, setEditingPIR] = useState<string | null>(null); // instanceId of PIR being edited
  const [pirMotionLevel, setPirMotionLevel] = useState<number>(0); // Current motion level (0-100)
  const [pirTriggerMode, setPirTriggerMode] = useState<'human' | 'animal'>('human'); // Detection mode
  const [pirSensitivity, setPirSensitivity] = useState<number>(70); // Sensitivity (0-100%)
  const [pirValues, setPirValues] = useState<Record<string, { motionLevel: number; triggerMode: 'human' | 'animal'; sensitivity: number }>>({}); // All PIR values

  // 💨 MQ-2 Gas Sensor state - tracks gas levels for UI editing
  const [editingMQ2, setEditingMQ2] = useState<string | null>(null); // instanceId of MQ2 being edited
  const [mq2GasPPM, setMQ2GasPPM] = useState<number>(0); // Current gas level (0-100,000 ppm)
  const [mq2GasType, setMQ2GasType] = useState<GasType>('lpg'); // Type of gas being detected
  const [mq2Threshold, setMQ2Threshold] = useState<number>(1000); // Digital threshold (ppm)
  const [mq2Values, setMQ2Values] = useState<Record<string, { ppm: number; gasType: GasType; threshold: number }>>({});

  // 💡 DYNAMIC PIN STATES - Real-time port state from AVR8js emulator
  // This triggers LED re-renders when digitalWrite() is called conditionally (e.g., based on sensor readings)
  const [dynamicPinStates, setDynamicPinStates] = useState<Record<string, boolean>>({});

  // ═══════════════════════════════════════════════════════════════════
  // 💾 AUTO-SAVE & AUTO-LOAD CIRCUIT (Browser Storage)
  // ═══════════════════════════════════════════════════════════════════

  // Auto-load circuit from localStorage on startup
  useEffect(() => {
    try {
      const savedCircuit = localStorage.getItem('arduino-circuit');
      if (savedCircuit) {
        const circuit = JSON.parse(savedCircuit);
        if (circuit.components) setPlacedComponents(normalizePlacedComponents(circuit.components));
        if (circuit.wires) setWires(circuit.wires);
        if (circuit.code) setCurrentCode(circuit.code);
        console.log('✅ Circuit loaded from browser storage');
        toast.success('Circuit restored from last session');
      }
    } catch (error) {
      console.error('Failed to load saved circuit:', error);
    } finally {
      setCircuitStorageReady(true);
    }
  }, []); // Run only once on mount

  // Auto-save circuit to localStorage whenever it changes
  useEffect(() => {
    // Wait for auto-load so the initial empty React state cannot overwrite a saved circuit.
    if (!circuitStorageReady) return;

    // Persist an empty canvas too, so removed parts and wires do not return after refresh.
    if (placedComponents.length === 0 && wires.length === 0 && !currentCode.trim()) {
      localStorage.removeItem('arduino-circuit');
      return;
    }

    try {
      const circuit = {
        components: placedComponents,
        wires: wires,
        code: currentCode,
        timestamp: Date.now()
      };
      localStorage.setItem('arduino-circuit', JSON.stringify(circuit));
      console.log('💾 Circuit auto-saved to browser storage');
    } catch (error) {
      console.error('Failed to save circuit:', error);
    }
  }, [circuitStorageReady, placedComponents, wires, currentCode]); // Save when any changes

  // ═══════════════════════════════════════════════════════════════════
  // 🔄 AUTO-UPDATE PIN CONNECTIONS
  // ═══════════════════════════════════════════════════════════════════
  // Automatically update pin connection registry when wires or components change
  useEffect(() => {
    updatePinConnections();
  }, [wires, placedComponents]); // Re-run when wires or components change

  // ═══════════════════════════════════════════════════════════════════
  // 🖥️ OLED COMPONENT REGISTRATION
  // ═══════════════════════════════════════════════════════════════════
  // Automatically register OLED components when simulation is running
  useEffect(() => {
    if (!isSimulating) return;

    const oledComponents = placedComponents.filter(c => c.id.includes("oled"));
    if (oledComponents.length === 0) return;

    console.log('🖥️ OLED useEffect: Checking OLED registration...');
    const oledEngine = getOLEDEngine();

    // Check if OLEDs are already registered
    if (!oledEngine.hasOLEDs()) {
      console.log('🖥️ OLED useEffect: No OLEDs registered, registering now...');

      // Register each OLED with default I2C pins
      oledComponents.forEach(oled => {
        oledEngine.registerOLED(oled.instanceId, { sda: 18, scl: 19 }, 0x3C);
        console.log(`🖥️ OLED registered via useEffect: ${oled.instanceId}`);
      });
    }

    // ✅ REVOLUTIONARY FIX:\n    // OLED rendering is now fully handled by TWIEmulator hardware simulation.\n    // It intercepts raw I2C bytes and passes them to OLEDEngine.receiveI2CData(),\n    // completely eliminating the need for regex parsing.\n    \n
    return () => {
      // Cleanup: stop all OLED animations when effect re-runs or unmounts
      oledEngine.stopAllAnimations();
    };
  }, [isSimulating, placedComponents, compiledCode, currentCode]);

  // ═══════════════════════════════════════════════════════════════════
  // 🦾 SERVO ANIMATION LOOP
  // ═══════════════════════════════════════════════════════════════════
  /**
   * ✅ CRITICAL: Servo mechanical animation loop
   *
   * This runs INDEPENDENTLY of the AVR CPU simulation.
   * It updates servo positions smoothly at ~60fps, just like real servos.
   *
   * Why separate from CPU?
   * - CPU runs at 16MHz (millions of cycles/sec)
   * - Servo mechanics are slow (~60°/0.1s)
   * - Visual updates need smooth 60fps animation
   * 
   * The animation reads the current simulated servo state and updates the view.
   */
  useEffect(() => {
    let animationFrameId: number;

    const servoAnimationLoop = () => {
      // ✅ Update all servo mechanical positions
      getServoEngine().updateServoAngle();

      // Continue the loop
      animationFrameId = requestAnimationFrame(servoAnimationLoop);
    };

    // Start the animation loop
    animationFrameId = requestAnimationFrame(servoAnimationLoop);
    console.log('🎬 Servo animation loop started');

    // Cleanup on unmount
    return () => {
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        console.log('🛑 Servo animation loop stopped');
      }
    };
  }, []); // Run once on mount, cleanup on unmount

  // ═══════════════════════════════════════════════════════════════════
  // 🦾 SERVO ANGLE LISTENER
  // ═══════════════════════════════════════════════════════════════════
  /**
   * ✅ CRITICAL: Listen for servo angle changes from ServoEngine
   * 
   * When the AVR code sets a servo angle (via Timer1/OCR registers),
   * the ServoEngine calculates the angle and notifies all listeners.
   * This listener updates the React state, triggering a re-render.
   * 
   * Peripheral state changes are sent to the matching visual component.
   */
  useEffect(() => {
    const handleServoAngleChange = (instanceId: string, angle: number) => {
      console.log(`🎯 Servo angle changed: ${instanceId} → ${angle}°`);

      setServoAngles(prev => ({
        ...prev,
        [instanceId]: angle
      }));

      // React.memo in ServoComponent handles re-renders efficiently
    };

    // Register the listener
    getServoEngine().onChange(handleServoAngleChange);
    console.log('✅ Servo angle listener registered');

    // Note: No cleanup needed - ServoEngine keeps listeners for app lifetime
  }, []); // Run once on mount

  // ═══════════════════════════════════════════════════════════════════
  // 🔧 UNIVERSAL ARDUINO PIN EXTRACTION HELPER
  // ═══════════════════════════════════════════════════════════════════
  const getActiveBoardPinId = (startPinId: string, endPinId: string): string | null => {
    const activeBoard = findStm32Board(placedComponents)
      ?? placedComponents.find((part) => part.id === "esp32-devkit-v1")
      ?? placedComponents.find((part) => part.id === "arduino-uno");
    if (!activeBoard) return null;
    return [startPinId, endPinId].find((pinId) => pinId.startsWith(activeBoard.instanceId + "-")) ?? null;
  };

  /**
   * Extracts Arduino pin number from a wire pin ID
   * Handles ALL Arduino UNO pin types
   * 
   * @param pinId - Full pin ID (e.g., "arduino-uno-123456-d7")
   * @returns Pin label/number (e.g., "7", "A3", "GND", "5V") or null
   * 
   * Examples:
   *   "arduino-uno-123-d7"   → "7"
   *   "arduino-uno-123-d0"   → "0"
   *   "arduino-uno-123-d13"  → "13"
   *   "arduino-uno-123-a3"   → "A3"
   *   "arduino-uno-123-gnd1" → "GND"
   *   "arduino-uno-123-5v"   → "5V"
   */
  const extractArduinoPinNumber = (pinId: string): string | null => {
    if (!pinId) return null;
    const activeBoard = placedComponents.find((part) =>
      (part.id === "arduino-uno" || part.id === "esp32-devkit-v1" || isStm32Board(part.id)) &&
      pinId.startsWith(part.instanceId + "-"),
    );
    if (!activeBoard) return null;

    const parts = pinId.split("-");
    const pinLabel = parts[parts.length - 1]; // Last part is always the pin label

    if (isStm32Board(activeBoard.id)) {
      const stm32Pin = stm32PinNumber(activeBoard.id, pinId.slice(activeBoard.instanceId.length + 1));
      if (stm32Pin !== undefined) return String(stm32Pin);
    }

    if (activeBoard.id === "esp32-devkit-v1") {
      return pinId.slice(activeBoard.instanceId.length + 1).match(/^gpio(\d+)$/i)?.[1] ?? null;
    }

    console.log(`📍 Extracting pin from: ${pinId}`);
    console.log(`   Pin label: ${pinLabel}`);

    // Digital pins: d0-d13 → 0-13
    if (pinLabel.startsWith("d") && /\d/.test(pinLabel)) {
      const pinNum = pinLabel.substring(1);
      console.log(`   ✅ Digital pin: ${pinNum}`);
      return pinNum;
    }

    // Analog pins: a0-a5 → A0-A5
    if (pinLabel.startsWith("a") && /\d/.test(pinLabel)) {
      const pinNum = pinLabel.toUpperCase();
      console.log(`   ✅ Analog pin: ${pinNum}`);
      return pinNum;
    }

    // Ground pins: gnd, gnd1, gnd2, gnd3 → GND
    if (pinLabel.includes("gnd")) {
      console.log(`   ✅ Ground pin: GND`);
      return "GND";
    }

    // Power pins
    if (pinLabel === "5v") {
      console.log(`   ✅ Power pin: 5V`);
      return "5V";
    }
    if (pinLabel === "3v3") {
      console.log(`   ✅ Power pin: 3.3V`);
      return "3.3V";
    }
    if (pinLabel === "3v3b" || pinLabel === "swd3v3") return "3.3V";
    if (pinLabel === "vbat") return "VBAT";
    if (pinLabel.startsWith("nrst")) return "RESET";
    if (pinLabel === "vin") {
      console.log(`   ✅ Power pin: VIN`);
      return "VIN";
    }

    // Communication pins
    if (pinLabel === "sda") {
      console.log(`   ✅ Communication pin: SDA`);
      return "SDA";
    }
    if (pinLabel === "scl") {
      console.log(`   ✅ Communication pin: SCL`);
      return "SCL";
    }
    if (pinLabel === "aref") {
      console.log(`   ✅ Reference pin: AREF`);
      return "AREF";
    }
    if (pinLabel === "reset") {
      console.log(`   ✅ Reset pin: RESET`);
      return "RESET";
    }
    if (pinLabel === "ioref") {
      console.log(`   ✅ Reference pin: IOREF`);
      return "IOREF";
    }

    console.log(`   ⚠️ Unknown pin type: ${pinLabel}`);
    return null;
  };

  // The existing sensor engines emit board pin numbers. Keep their input path
  // board-neutral so several sensors can feed one running sketch at once.
  const setBoardDigitalInput = (pin: number, high: boolean) => {
    if (isStm32Target) {
      stm32RuntimeRef.current?.setDigitalInput(pin, high);
      return;
    }
    if (placedComponents.some((part) => part.id === "esp32-devkit-v1")) {
      esp32RuntimeRef.current?.setDigitalInput(pin, high);
      return;
    }
    avr8jsEmulator?.setExternalPin(pin, high ? 1 : 0);
  };

  const setBoardAnalogInput = (pin: number, voltage: number) => {
    if (isStm32Target) {
      stm32RuntimeRef.current?.setAnalogInput(pin, voltage * 4095 / 3.3);
      return;
    }
    if (placedComponents.some((part) => part.id === "esp32-devkit-v1")) {
      // ESP32 ADC input is 12-bit and the modeled input range is 0–3.3 V.
      esp32RuntimeRef.current?.setAnalogInput(pin, voltage * 4095 / 3.3);
      return;
    }
    avr8jsEmulator?.setAnalogValue(pin, voltage);
  };

  // ═══════════════════════════════════════════════════════════════════
  // 🔍 PIN CONNECTION REGISTRY SYSTEM
  // ═══════════════════════════════════════════════════════════════════
  /**
   * Updates the pin connection registry by analyzing all wires
   * Detects which components are connected to which Arduino pins
   * Stores this information for backend integration and validation
   */
  const updatePinConnections = () => {
    console.log("🔍 Updating Pin Connection Registry...");

    const connections: PinConnection[] = [];

    // Find the active board
    const arduino = findStm32Board(placedComponents)
      ?? placedComponents.find((c) => c.id === "esp32-devkit-v1")
      ?? placedComponents.find((c) => c.id === "arduino-uno");
    if (!arduino) {
      console.log("❌ No supported board found - cannot detect pin connections");
      setPinConnections([]);
      return;
    }

    // Get all non-Arduino components
    const components = placedComponents.filter(c => c.category !== "boards");

    // For each component, find ALL Arduino pins it connects to (direct or indirect)
    components.forEach((component) => {
      // Find all wires connected to this component
      const componentWires = wires.filter(wire =>
        wire.startPinId.startsWith(component.instanceId) ||
        wire.endPinId.startsWith(component.instanceId)
      );

      if (componentWires.length === 0) return;

      // Trace through all wires to find Arduino connections
      const arduinoPins: string[] = [];
      const visited = new Set<string>();
      const queue = [component.instanceId];

      while (queue.length > 0) {
        const currentCompId = queue.shift()!;
        if (visited.has(currentCompId)) continue;
        visited.add(currentCompId);

        // Find all wires connected to current component
        const connectedWires = wires.filter(wire =>
          wire.startPinId.startsWith(currentCompId) ||
          wire.endPinId.startsWith(currentCompId)
        );

        for (const wire of connectedWires) {
          // Check if this wire connects to Arduino
          const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);

          if (arduinoPinId) {
            const pin = extractArduinoPinNumber(arduinoPinId);
            if (pin && !arduinoPins.includes(pin)) {
              arduinoPins.push(pin);
            }
          } else {
            // Wire connects to another component - add to queue
            const otherPinId = wire.startPinId.startsWith(currentCompId)
              ? wire.endPinId
              : wire.startPinId;
            const otherCompId = placedComponents.find((part) =>
              otherPinId.startsWith(part.instanceId + "-"),
            )?.instanceId;

            if (otherCompId && !visited.has(otherCompId)) {
              queue.push(otherCompId);
            }
          }
        }
      }

      if (arduinoPins.length === 0) return;

      // Register ALL pins for multi-pin components (like HC-SR04)
      // This allows backend to know TRIG, ECHO, VCC, and GND pins
      arduinoPins.forEach(pin => {
        const connection: PinConnection = {
          componentId: component.instanceId,
          componentName: component.name,
          arduinoPin: pin,
          wireId: componentWires.find(w =>
            w.startPinId.includes(pin) || w.endPinId.includes(pin)
          )?.id || componentWires[0].id,
        };

        connections.push(connection);
      });

      console.log(`📌 ${component.name}: ${arduinoPins.length} connections (${arduinoPins.join(", ")})`);
    });

    setPinConnections(connections);

    // Log summary for backend integration
    console.log("═══════════════════════════════════════════════");
    console.log("📊 PIN CONNECTION REGISTRY UPDATED");
    console.log("═══════════════════════════════════════════════");
    console.log(`Total connections: ${connections.length}`);
    connections.forEach((conn, index) => {
      console.log(`  ${index + 1}. ${conn.componentName} → Arduino Pin ${conn.arduinoPin}`);
    });
    console.log("═══════════════════════════════════════════════");

    // This data can be sent to backend API for database storage
    // Example: await fetch('/api/pin-connections', { method: 'POST', body: JSON.stringify(connections) });

    return connections;
  };

  // ═══════════════════════════════════════════════════════════════════
  // 📺 LCD ENGINE INTEGRATION
  // ═══════════════════════════════════════════════════════════════════
  /**
   * Registers LCD components with the LCD engine
   * Maps LCD pins (RS, E, D4-D7) to Arduino pin numbers via wire connections
   */
  const registerLCDComponents = () => {
    console.log("📺 Registering LCD components with engine...");

    const lcdEngine = getLCDEngine();
    const lcdComponents = placedComponents.filter(c => c.id.includes("lcd"));

    if (lcdComponents.length === 0) {
      console.log("  No LCD components found");
      return;
    }

    lcdComponents.forEach(lcdComponent => {
      console.log(`📺 Processing ${lcdComponent.name} (${lcdComponent.instanceId})`);

      // Find all wires connected to this LCD
      const lcdWires = wires.filter(wire =>
        wire.startPinId.startsWith(lcdComponent.instanceId) ||
        wire.endPinId.startsWith(lcdComponent.instanceId)
      );

      if (lcdWires.length === 0) {
        console.log("  No wires connected to LCD");
        return;
      }

      // Map LCD pins to Arduino pins
      const pinMapping: Record<string, number> = {};
      let hasGnd = false;
      let hasVcc = false;

      lcdWires.forEach(wire => {
        // Determine which end is the LCD
        const lcdPinId = wire.startPinId.startsWith(lcdComponent.instanceId)
          ? wire.startPinId
          : wire.endPinId;

        const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);

        // Extract LCD pin name (e.g., "rs", "e", "d4", "vss", "vdd")
        const lcdPinName = lcdPinId.split("-").pop();

        // Check for power pins
        if (lcdPinName === 'vss') {
          hasGnd = true;
          console.log(`  ✓ Found GND connection (VSS)`);
        }
        if (lcdPinName === 'vdd') {
          hasVcc = true;
          console.log(`  ✓ Found VCC connection (VDD)`);
        }

        if (!arduinoPinId) return;

        // Extract Arduino pin number
        const arduinoPinStr = extractArduinoPinNumber(arduinoPinId);

        if (!lcdPinName || !arduinoPinStr) return;

        // Convert Arduino pin string to number (e.g., "7" → 7, "12" → 12)
        const arduinoPinNum = parseInt(arduinoPinStr, 10);

        if (isNaN(arduinoPinNum)) return;

        pinMapping[lcdPinName] = arduinoPinNum;
        console.log(`  Mapped LCD ${lcdPinName.toUpperCase()} → Arduino Pin ${arduinoPinNum}`);
      });

      // ⚡ POWER VALIDATION: Check if LCD has power connections
      if (!hasGnd || !hasVcc) {
        const missing = [];
        if (!hasGnd) missing.push('GND (VSS)');
        if (!hasVcc) missing.push('5V (VDD)');

        console.error(`\n${'='.repeat(50)}`);
        console.error(`❌ LCD POWER ERROR: ${lcdComponent.name}`);
        console.error(`   Missing: ${missing.join(' and ')}`);
        console.error(`   Real LCDs cannot work without power!`);
        console.error(`   Please connect both GND and VCC pins.`);
        console.error('='.repeat(50) + '\n');

        toast.error(`LCD Error: Connect ${missing.join(' and ')} to power the display`, { duration: 5000 });
        addDebugLog('error', `LCD missing power: ${missing.join(', ')}`);
        return; // Don't register LCD without power
      }

      // Check if we have all required pins (RS, E, D4, D5, D6, D7)
      const requiredPins = ["rs", "e", "d4", "d5", "d6", "d7"];
      const missingPins = requiredPins.filter(pin => !pinMapping[pin]);

      if (missingPins.length > 0) {
        console.warn(`  ⚠️ LCD missing pins: ${missingPins.join(", ")}`);
        console.warn(`  ⚠️ LCD will not be registered until all pins are connected`);
        return;
      }

      // Register with LCD engine
      const lcdPinConfig = {
        rs: pinMapping.rs,
        en: pinMapping.e,  // Engine expects "en" not "e"
        d4: pinMapping.d4,
        d5: pinMapping.d5,
        d6: pinMapping.d6,
        d7: pinMapping.d7,
      };

      lcdEngine.registerLCD(lcdComponent.instanceId, lcdPinConfig);
      console.log(`✅ LCD registered with engine:`, lcdPinConfig);
    });
  };

  // ═══════════════════════════════════════════════════════════════════
  // 📡 ULTRASONIC SENSOR ENGINE INTEGRATION
  // ═══════════════════════════════════════════════════════════════════
  /**
   * Registers Ultrasonic sensors (HC-SR04) with the Ultrasonic engine
   * Maps TRIG and ECHO pins to Arduino pin numbers via wire connections
   */
  const registerUltrasonicComponents = () => {
    console.log("📡 Registering Ultrasonic sensors with engine...");

    const ultrasonicEngine = getUltrasonicEngine();
    const ultrasonicComponents = placedComponents.filter(c => c.id.includes("hc-sr04"));

    if (ultrasonicComponents.length === 0) {
      console.log("  No Ultrasonic sensors found");
      return;
    }

    ultrasonicComponents.forEach(sensor => {
      console.log(`📡 Processing ${sensor.name} (${sensor.instanceId})`);

      // Find all wires connected to this sensor
      const sensorWires = wires.filter(wire =>
        wire.startPinId.startsWith(sensor.instanceId) ||
        wire.endPinId.startsWith(sensor.instanceId)
      );

      if (sensorWires.length === 0) {
        console.log("  No wires connected to sensor");
        return;
      }

      // Map sensor pins to Arduino pins
      const pinMapping: Record<string, number> = {};
      let hasGnd = false;
      let hasVcc = false;

      sensorWires.forEach(wire => {
        // Determine which end is the sensor
        const sensorPinId = wire.startPinId.startsWith(sensor.instanceId)
          ? wire.startPinId
          : wire.endPinId;

        const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);

        // Extract sensor pin name (e.g., "trig", "echo", "gnd", "vcc")
        const sensorPinName = sensorPinId.split("-").pop();

        // Check for power pins
        if (sensorPinName === 'gnd') {
          hasGnd = true;
          console.log(`  ✓ Found GND connection`);
        }
        if (sensorPinName === 'vcc') {
          hasVcc = true;
          console.log(`  ✓ Found VCC connection`);
        }

        if (!arduinoPinId) return;

        // Extract Arduino pin number
        const arduinoPinStr = extractArduinoPinNumber(arduinoPinId);

        if (!sensorPinName || !arduinoPinStr) return;

        // Convert Arduino pin string to number
        const arduinoPinNum = parseInt(arduinoPinStr, 10);

        if (isNaN(arduinoPinNum)) return;

        pinMapping[sensorPinName] = arduinoPinNum;
        console.log(`  Mapped Sensor ${sensorPinName.toUpperCase()} → Arduino Pin ${arduinoPinNum}`);
      });

      // ⚡ POWER VALIDATION
      if (!hasGnd || !hasVcc) {
        const missing = [];
        if (!hasGnd) missing.push('GND');
        if (!hasVcc) missing.push('VCC');

        console.error(`\n${'='.repeat(50)}`);
        console.error(`❌ ULTRASONIC POWER ERROR: ${sensor.name}`);
        console.error(`   Missing: ${missing.join(' and ')}`);
        console.error(`   Real sensors cannot work without power!`);
        console.error(`   Please connect both GND and VCC pins.`);
        console.error('='.repeat(50) + '\n');

        toast.error(`Ultrasonic Error: Connect ${missing.join(' and ')} for power`, { duration: 5000 });
        addDebugLog('error', `Ultrasonic missing power: ${missing.join(', ')}`);
        return;
      }

      // Check if we have required pins (TRIG, ECHO)
      if (!pinMapping.trig || !pinMapping.echo) {
        const missing = [];
        if (!pinMapping.trig) missing.push('TRIG');
        if (!pinMapping.echo) missing.push('ECHO');
        console.warn(`  ⚠️ Sensor missing pins: ${missing.join(", ")}`);
        console.warn(`  ⚠️ Sensor will not be registered`);
        return;
      }

      // Register with Ultrasonic engine
      ultrasonicEngine.registerSensor(
        sensor.instanceId,
        pinMapping.trig,
        pinMapping.echo
      );
      console.log(`✅ Ultrasonic sensor registered: TRIG=${pinMapping.trig}, ECHO=${pinMapping.echo}`);
    });
  };

  // ═══════════════════════════════════════════════════════════════════
  // 🌡️ DHT11 SENSOR ENGINE INTEGRATION
  // ═══════════════════════════════════════════════════════════════════
  /**
   * Registers DHT11 temperature/humidity sensors with the DHT11 engine
   * Maps DATA pin to Arduino pin number via wire connections
   */
  const registerDHT11Components = () => {
    console.log("🌡️ Registering DHT11 sensors with engine...");

    const dht11Engine = getDHT11Engine((pin, level) => setBoardDigitalInput(pin, level === 1));
    const dht11Components = placedComponents.filter(c => c.id.includes("dht11"));

    if (dht11Components.length === 0) {
      console.log("  No DHT11 sensors found");
      return;
    }

    dht11Components.forEach(sensor => {
      console.log(`🌡️ Processing ${sensor.name} (${sensor.instanceId})`);

      // Find all wires connected to this sensor
      const sensorWires = wires.filter(wire =>
        wire.startPinId.startsWith(sensor.instanceId) ||
        wire.endPinId.startsWith(sensor.instanceId)
      );

      if (sensorWires.length === 0) {
        console.log("  No wires connected to sensor");
        return;
      }

      // Map sensor pins to Arduino pins
      let dataPin: number | null = null;
      let hasGnd = false;
      let hasVcc = false;

      sensorWires.forEach(wire => {
        // Determine which end is the sensor
        const sensorPinId = wire.startPinId.startsWith(sensor.instanceId)
          ? wire.startPinId
          : wire.endPinId;

        const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);

        // Extract sensor pin name (e.g., "data", "gnd", "vcc")
        const sensorPinName = sensorPinId.split("-").pop()?.toLowerCase();

        // Check for power pins
        if (sensorPinName === 'gnd') {
          hasGnd = true;
          console.log(`  ✓ Found GND connection`);
        }
        if (sensorPinName === 'vcc') {
          hasVcc = true;
          console.log(`  ✓ Found VCC connection`);
        }

        if (!arduinoPinId) return;

        // Extract Arduino pin number
        const arduinoPinStr = extractArduinoPinNumber(arduinoPinId);
        if (!arduinoPinStr) return;

        // Convert Arduino pin string to number
        const arduinoPinNum = parseInt(arduinoPinStr, 10);
        if (isNaN(arduinoPinNum)) return;

        // Map DATA pin
        if (sensorPinName === 'data') {
          dataPin = arduinoPinNum;
          console.log(`  Mapped DHT11 DATA → Arduino Pin ${arduinoPinNum}`);
        }
      });

      // ⚡ POWER VALIDATION
      if (!hasGnd || !hasVcc) {
        const missing = [];
        if (!hasGnd) missing.push('GND');
        if (!hasVcc) missing.push('VCC');

        console.error(`\n${'='.repeat(50)}`);
        console.error(`❌ DHT11 POWER ERROR: ${sensor.name}`);
        console.error(`   Missing: ${missing.join(' and ')}`);
        console.error(`   Real sensors cannot work without power!`);
        console.error(`   Please connect both GND and VCC pins.`);
        console.error('='.repeat(50) + '\n');

        toast.error(`DHT11 Error: Connect ${missing.join(' and ')} for power`, { duration: 5000 });
        addDebugLog('error', `DHT11 missing power: ${missing.join(', ')}`);
        return;
      }

      // Check if we have required DATA pin
      if (dataPin === null) {
        console.warn(`  ⚠️ DHT11 missing DATA pin connection`);
        console.warn(`  ⚠️ Sensor will not be registered`);
        return;
      }

      // Register with DHT11 engine
      dht11Engine.registerSensor(sensor.instanceId, dataPin);

      // Initialize with stored values or defaults
      const storedValues = dht11Values[sensor.instanceId];
      if (storedValues) {
        dht11Engine.setValues(sensor.instanceId, storedValues.temperature, storedValues.humidity);
      }

      console.log(`✅ DHT11 sensor registered: DATA=${dataPin}`);
      addDebugLog('info', `DHT11 registered on pin ${dataPin}`);
    });

    // Note: DHT11 value change listening is handled in UniversalComponent.tsx
    // to update the visual display and log to Serial Monitor
  };

  // Continuous DHT11 logging - simulates the Arduino's loop() with delay(2000)
  const dht11LogIntervalRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  React.useEffect(() => {
    // Clear any existing interval first
    if (dht11LogIntervalRef.current) {
      clearInterval(dht11LogIntervalRef.current);
      dht11LogIntervalRef.current = null;
    }

    // Only run when simulating
    if (!isSimulating) {
      return;
    }

    // Start continuous logging every 2 seconds (matching delay(2000) in Arduino code)
    dht11LogIntervalRef.current = setInterval(() => {
      const dht11Engine = getDHT11Engine();
      const sensors = dht11Engine.getAllSensors();

      if (sensors.length > 0) {
        sensors.forEach(sensor => {
          // Log in Arduino code format: "Humidity: XX%  Temp: YY°C"
          addDebugLog('sensor', `Humidity: ${sensor.humidity.toFixed(1)}%  Temp: ${sensor.temperature.toFixed(1)}°C`);
        });
      }
    }, 2000);

    console.log('🌡️ DHT11 continuous logging started (every 2 seconds)');

    return () => {
      if (dht11LogIntervalRef.current) {
        clearInterval(dht11LogIntervalRef.current);
        dht11LogIntervalRef.current = null;
        console.log('🌡️ DHT11 continuous logging stopped');
      }
    };
  }, [isSimulating]); // Only depend on isSimulating, not placedComponents

  // ═══════════════════════════════════════════════════════════════════
  // 🌡️ DHT22 ENGINE INTEGRATION (HIGH PRECISION)
  // ═══════════════════════════════════════════════════════════════════

  const registerDHT22Components = () => {
    console.log("🌡️ Registering DHT22 sensors (High Precision Mode)...");

    const dht22Engine = getDHT22Engine((pin, level) => setBoardDigitalInput(pin, level === 1));

    // Find all DHT22 components
    const dht22Sensors = placedComponents.filter(c => c.id.includes('dht22'));
    console.log(`  Found ${dht22Sensors.length} DHT22 sensor(s)`);

    dht22Sensors.forEach(sensor => {
      console.log(`\n  Processing DHT22: ${sensor.name} (${sensor.instanceId})`);

      // Find wires connected to this sensor
      const sensorWires = wires.filter(w =>
        w.startPinId.startsWith(sensor.instanceId) ||
        w.endPinId.startsWith(sensor.instanceId)
      );

      if (sensorWires.length === 0) {
        console.warn(`  ⚠️ No wires connected to DHT22 ${sensor.name}`);
        return;
      }

      // Map sensor pins to Arduino pins
      let dataPin: number | null = null;
      let hasGnd = false;
      let hasVcc = false;

      sensorWires.forEach(wire => {
        const sensorPinId = wire.startPinId.startsWith(sensor.instanceId)
          ? wire.startPinId
          : wire.endPinId;

        const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);

        const sensorPinName = sensorPinId.split("-").pop()?.toLowerCase();

        // Check power connections
        if (sensorPinName === 'gnd') hasGnd = true;
        if (sensorPinName === 'vcc') hasVcc = true;

        if (!arduinoPinId) return;

        const arduinoPinStr = extractArduinoPinNumber(arduinoPinId);
        if (!arduinoPinStr) return;

        const arduinoPinNum = parseInt(arduinoPinStr, 10);
        if (isNaN(arduinoPinNum)) return;

        // Map DATA pin
        if (sensorPinName === 'data') {
          dataPin = arduinoPinNum;
          console.log(`  Mapped DHT22 DATA → Arduino Pin ${arduinoPinNum}`);
        }
      });

      // Power validation
      if (!hasGnd || !hasVcc) {
        const missing = [];
        if (!hasGnd) missing.push('GND');
        if (!hasVcc) missing.push('VCC');

        toast.error(`DHT22 Error: Connect ${missing.join(' and ')} for power`, { duration: 5000 });
        addDebugLog('error', `DHT22 missing power: ${missing.join(', ')}`);
        return;
      }

      if (dataPin === null) {
        console.warn(`  ⚠️ DHT22 missing DATA pin connection`);
        return;
      }

      // Register with DHT22 engine
      dht22Engine.registerSensor(sensor.instanceId, dataPin);

      // Initialize with stored values or defaults
      const storedValues = dht22Values[sensor.instanceId];
      if (storedValues) {
        dht22Engine.setValues(sensor.instanceId, storedValues.temperature, storedValues.humidity);
      }

      console.log(`✅ DHT22 sensor registered: DATA=${dataPin}`);
      addDebugLog('info', `DHT22 (High Precision) registered on pin ${dataPin}`);
    });
  };

  // Continuous DHT22 logging - simulates the Arduino's loop() with delay(2000)
  const dht22LogIntervalRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  React.useEffect(() => {
    if (dht22LogIntervalRef.current) {
      clearInterval(dht22LogIntervalRef.current);
      dht22LogIntervalRef.current = null;
    }

    if (!isSimulating) {
      return;
    }

    // Start continuous logging every 2 seconds
    dht22LogIntervalRef.current = setInterval(() => {
      const dht22Engine = getDHT22Engine();
      const sensors = dht22Engine.getAllSensors();

      if (sensors.length > 0) {
        sensors.forEach(sensor => {
          // Log in Arduino code format with high precision
          addDebugLog('sensor', `Humidity: ${sensor.humidity.toFixed(1)}%  Temp: ${sensor.temperature.toFixed(1)}°C`);
        });
      }
    }, 2000);

    console.log('🌡️ DHT22 continuous logging started (every 2 seconds)');

    return () => {
      if (dht22LogIntervalRef.current) {
        clearInterval(dht22LogIntervalRef.current);
        dht22LogIntervalRef.current = null;
        console.log('🌡️ DHT22 continuous logging stopped');
      }
    };
  }, [isSimulating]);

  // ═══════════════════════════════════════════════════════════════════
  // 🚶 PIR MOTION SENSOR ENGINE INTEGRATION
  // ═══════════════════════════════════════════════════════════════════

  const registerPIRSensors = () => {
    console.log("🚶 Registering PIR Motion Sensors...");

    // Connect PIR engine to AVR8js emulator for real digitalRead() support
    const pirEngine = getPIREngine((pin: number, level: number) => {
      // This callback is called when PIR motion state changes
      // It sets the PIN register in AVR8js so digitalRead() returns correct value
      if (placedComponents.some((part) => part.id === "esp32-devkit-v1" || isStm32Board(part.id))) {
        setBoardDigitalInput(pin, level === 1);
      } else if (avr8jsEmulator) {
        avr8jsEmulator.setExternalPin(pin, level as 0 | 1);
        console.log(`📡 PIR → AVR8js: Pin ${pin} = ${level ? 'HIGH' : 'LOW'}`);
      }
    });

    // Find all PIR sensor components
    const pirSensors = placedComponents.filter(c => c.id.includes('pir'));
    console.log(`  Found ${pirSensors.length} PIR sensor(s)`);

    pirSensors.forEach(sensor => {
      console.log(`\n  Processing PIR: ${sensor.name} (${sensor.instanceId})`);

      // Find wires connected to this sensor
      const sensorWires = wires.filter(w =>
        w.startPinId.startsWith(sensor.instanceId) ||
        w.endPinId.startsWith(sensor.instanceId)
      );

      if (sensorWires.length === 0) {
        console.warn(`  ⚠️ No wires connected to PIR ${sensor.name}`);
        return;
      }

      // Map sensor pins to Arduino pins
      let outPin: number | null = null;
      let hasGnd = false;
      let hasVcc = false;

      sensorWires.forEach(wire => {
        const sensorPinId = wire.startPinId.startsWith(sensor.instanceId)
          ? wire.startPinId
          : wire.endPinId;

        const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);

        const sensorPinName = sensorPinId.split("-").pop()?.toLowerCase();

        // Check power connections
        if (sensorPinName === 'gnd') hasGnd = true;
        if (sensorPinName === 'vcc') hasVcc = true;

        if (!arduinoPinId) return;

        const arduinoPinStr = extractArduinoPinNumber(arduinoPinId);
        if (!arduinoPinStr) return;

        const arduinoPinNum = parseInt(arduinoPinStr, 10);
        if (isNaN(arduinoPinNum)) return;

        // Map OUT pin
        if (sensorPinName === 'out') {
          outPin = arduinoPinNum;
          console.log(`  Mapped PIR OUT → Arduino Pin ${arduinoPinNum}`);
        }
      });

      // Power validation
      if (!hasGnd || !hasVcc) {
        const missing = [];
        if (!hasGnd) missing.push('GND');
        if (!hasVcc) missing.push('VCC');

        toast.error(`PIR Error: Connect ${missing.join(' and ')} for power`, { duration: 5000 });
        addDebugLog('error', `PIR missing power: ${missing.join(', ')}`);
        return;
      }

      if (outPin === null) {
        console.warn(`  ⚠️ PIR missing OUT pin connection`);
        return;
      }

      // Register with PIR engine
      pirEngine.registerSensor(sensor.instanceId, outPin);

      // Initialize with stored values or defaults
      const storedValues = pirValues[sensor.instanceId];
      if (storedValues) {
        pirEngine.setSensitivity(sensor.instanceId, storedValues.sensitivity);
        pirEngine.setTriggerMode(sensor.instanceId, storedValues.triggerMode);
      }

      console.log(`✅ PIR sensor registered: OUT=${outPin}`);
      addDebugLog('info', `PIR Motion Sensor registered on pin ${outPin}`);
    });
  };

  // Serial output from AVR8js (captures Serial.println() from compiled Arduino code)
  // This respects the actual delay() values in the user's code
  const serialOutputReceived = React.useRef(false);
  const pirFallbackIntervalRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  React.useEffect(() => {
    serialOutputReceived.current = false;

    // Clear any existing fallback interval
    if (pirFallbackIntervalRef.current) {
      clearInterval(pirFallbackIntervalRef.current);
      pirFallbackIntervalRef.current = null;
    }

    if (!isSimulating) {
      return;
    }

    // If AVR8js emulator is available, try to capture Serial output
    if (avr8jsEmulator) {
      // Register callback to receive Serial output from compiled code
      avr8jsEmulator.onSerialOutput((message: string) => {
        // Log the actual Serial.println() output from the Arduino code
        serialOutputReceived.current = true;
        addDebugLog('sensor', message);
      });
      console.log('📟 Serial output monitoring connected to AVR8js');
    }

    // Fallback: If no Serial output received after 3 seconds, show PIR status manually
    setTimeout(() => {
      if (!serialOutputReceived.current) {
        console.log('⚠️ No Serial output detected - enabling PIR fallback logging');
        // Start fallback PIR monitoring
        pirFallbackIntervalRef.current = setInterval(() => {
          const pirEngine = getPIREngine();
          const sensors = pirEngine.getAllSensors();

          if (sensors.length > 0) {
            sensors.forEach(sensor => {
              const currentMotion = sensor.outputState;
              if (currentMotion) {
                addDebugLog('sensor', `Motion Detected`);
              } else {
                addDebugLog('sensor', `No Motion`);
              }
            });
          }
        }, 1000);
      }
    }, 3000);

    return () => {
      if (pirFallbackIntervalRef.current) {
        clearInterval(pirFallbackIntervalRef.current);
        pirFallbackIntervalRef.current = null;
      }
    };
  }, [isSimulating, avr8jsEmulator]);

  // ═══════════════════════════════════════════════════════════════════
  // 💨 MQ-2 GAS SENSOR ENGINE INTEGRATION
  // ═══════════════════════════════════════════════════════════════════
  /**
   * Registers MQ-2 gas sensors with the MQ2 engine
   * Maps AOUT (analog) and DOUT (digital) pins to Arduino pins via wire connections
   *
   * Features:
   * - PPM range: 0 - 100,000 ppm
   * - Supports: LPG, Smoke, Methane, Hydrogen, Propane, Butane, CO
   * - Physics-based: PPM → Resistance → Voltage → ADC
   * - Works with analogRead() and digitalRead()
   */
  const registerMQ2Sensors = () => {
    console.log("💨 Registering MQ-2 Gas Sensors...");

    // Connect MQ2 engine to AVR8js emulator for analog and digital support
    const mq2Engine = getMQ2Engine(
      // Callback for analog updates (AOUT pin → analogRead())
      (pin: number, voltage: number) => {
        if (placedComponents.some((part) => part.id === "esp32-devkit-v1" || isStm32Board(part.id))) {
          setBoardAnalogInput(pin, voltage);
        } else if (avr8jsEmulator) {
          avr8jsEmulator.setAnalogValue(pin, voltage);
          console.log(`💨 MQ2 → AVR8js: Analog Pin ${pin} = ${voltage.toFixed(2)}V`);
        }
      },
      // Callback for digital updates (DOUT pin → digitalRead())
      (pin: number, level: 0 | 1) => {
        if (placedComponents.some((part) => part.id === "esp32-devkit-v1" || isStm32Board(part.id))) {
          setBoardDigitalInput(pin, level === 1);
        } else if (avr8jsEmulator) {
          avr8jsEmulator.setExternalPin(pin, level);
          console.log(`💨 MQ2 → AVR8js: Digital Pin ${pin} = ${level ? 'HIGH' : 'LOW'}`);
        }
      }
    );

    // Find all MQ-2 sensor components
    const mq2Sensors = placedComponents.filter(c =>
      c.id.toLowerCase().includes('mq2') || c.id.toLowerCase().includes('mq-2')
    );
    console.log(`  Found ${mq2Sensors.length} MQ-2 sensor(s)`);

    mq2Sensors.forEach(sensor => {
      console.log(`\n  Processing MQ-2: ${sensor.name} (${sensor.instanceId})`);

      // Find wires connected to this sensor
      const sensorWires = wires.filter(w =>
        w.startPinId.startsWith(sensor.instanceId) ||
        w.endPinId.startsWith(sensor.instanceId)
      );

      if (sensorWires.length === 0) {
        console.warn(`  ⚠️ No wires connected to MQ-2 ${sensor.name}`);
        return;
      }

      // Map sensor pins to Arduino pins
      let aoutPin: number | null = null;
      let doutPin: number | null = null;
      let hasGnd = false;
      let hasVcc = false;

      sensorWires.forEach(wire => {
        const sensorPinId = wire.startPinId.startsWith(sensor.instanceId)
          ? wire.startPinId
          : wire.endPinId;

        const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);

        const sensorPinName = sensorPinId.split("-").pop()?.toLowerCase();

        // Check power connections
        if (sensorPinName === 'gnd') hasGnd = true;
        if (sensorPinName === 'vcc') hasVcc = true;

        if (!arduinoPinId) return;

        const arduinoPinStr = extractArduinoPinNumber(arduinoPinId);
        if (!arduinoPinStr) return;

        // Convert Arduino pin string to number
        let arduinoPinNum: number;
        if (arduinoPinStr.startsWith('A')) {
          // Analog pins: A0=14, A1=15, etc.
          arduinoPinNum = 14 + parseInt(arduinoPinStr.substring(1), 10);
        } else {
          arduinoPinNum = parseInt(arduinoPinStr, 10);
        }
        if (isNaN(arduinoPinNum)) return;

        // Map AOUT (analog output) and DOUT (digital output) pins
        if (sensorPinName === 'aout') {
          aoutPin = arduinoPinNum;
          console.log(`  Mapped MQ-2 AOUT → Arduino Pin ${arduinoPinStr}`);
        }
        if (sensorPinName === 'dout') {
          doutPin = arduinoPinNum;
          console.log(`  Mapped MQ-2 DOUT → Arduino Pin ${arduinoPinNum}`);
        }
      });

      // Power validation
      if (!hasGnd || !hasVcc) {
        const missing = [];
        if (!hasGnd) missing.push('GND');
        if (!hasVcc) missing.push('VCC');

        toast.error(`MQ-2 Error: Connect ${missing.join(' and ')} for power`, { duration: 5000 });
        addDebugLog('error', `MQ-2 missing power: ${missing.join(', ')}`);
        return;
      }

      // At least one output pin must be connected
      if (aoutPin === null && doutPin === null) {
        console.warn(`  ⚠️ MQ-2 missing AOUT or DOUT pin connection`);
        toast.warning('MQ-2: Connect AOUT or DOUT for sensor readings', { duration: 3000 });
        return;
      }

      // Register with MQ2 engine
      mq2Engine.registerSensor(sensor.instanceId, {
        aout: aoutPin ?? 0,
        dout: doutPin ?? 0,
        vcc: 5,  // Power pin (for reference)
        gnd: 0   // Ground pin (for reference)
      });

      // Initialize with stored values or defaults
      const storedValues = mq2Values[sensor.instanceId];
      if (storedValues) {
        mq2Engine.setGasPPM(sensor.instanceId, storedValues.ppm);
        if (storedValues.gasType) {
          mq2Engine.setGasType(sensor.instanceId, storedValues.gasType);
        }
        if (storedValues.threshold) {
          mq2Engine.setThreshold(sensor.instanceId, storedValues.threshold);
        }
      }

      const connectedPins = [];
      if (aoutPin !== null) connectedPins.push(`AOUT=A${aoutPin - 14}`);
      if (doutPin !== null) connectedPins.push(`DOUT=D${doutPin}`);

      console.log(`✅ MQ-2 sensor registered: ${connectedPins.join(', ')}`);
      addDebugLog('info', `MQ-2 Gas Sensor registered (${connectedPins.join(', ')})`);
    });
  };

  // Continuous MQ-2 logging - simulates analog readings
  const mq2LogIntervalRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  React.useEffect(() => {
    // Clear any existing interval first
    if (mq2LogIntervalRef.current) {
      clearInterval(mq2LogIntervalRef.current);
      mq2LogIntervalRef.current = null;
    }

    // Only run when simulating
    if (!isSimulating) {
      return;
    }

    // Start continuous logging every 2 seconds (sensor monitor info only)
    // NOTE: Real Serial output from Arduino code comes from USART write hook
    mq2LogIntervalRef.current = setInterval(() => {
      const mq2Engine = getMQ2Engine();
      const sensors = mq2Engine.getAllSensors();

      if (sensors.length > 0) {
        sensors.forEach(sensor => {
          // Only log if sensor is active and past preheat
          if (sensor.isActive && !sensor.isPreheat) {
            // Show sensor status (informational - real Serial comes from USART hook)
            const levelDesc = MQ2Engine.getGasLevelDescription(sensor.gasPPM);
            console.log(`📊 MQ-2 Sensor: ${sensor.gasPPM.toFixed(0)} ppm (${levelDesc}) | ADC: ${sensor.adcValue}`);
          }
        });
      }
    }, 2000);

    console.log('💨 MQ-2 sensor monitoring started (every 2 seconds)');

    return () => {
      if (mq2LogIntervalRef.current) {
        clearInterval(mq2LogIntervalRef.current);
        mq2LogIntervalRef.current = null;
        console.log('💨 MQ-2 continuous logging stopped');
      }
    };
  }, [isSimulating]);

  // 💡 DYNAMIC PIN STATE UPDATE - Read port states from AVR8js to update LEDs
  // This enables LEDs to glow/unglow based on conditional digitalWrite() calls
  const pinStateIntervalRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  React.useEffect(() => {
    // Clear any existing interval
    if (pinStateIntervalRef.current) {
      clearInterval(pinStateIntervalRef.current);
      pinStateIntervalRef.current = null;
    }

    if (!isSimulating || !avr8jsEmulator) {
      return;
    }

    // Poll port states every 100ms to update LEDs
    pinStateIntervalRef.current = setInterval(() => {
      if (!avr8jsEmulator) return;

      const state = avr8jsEmulator.getState();
      const newPinStates: Record<string, boolean> = {};

      // Read PORTD (pins 0-7)
      for (let i = 0; i <= 7; i++) {
        newPinStates[String(i)] = (state.portD & (1 << i)) !== 0;
      }

      // Read PORTB (pins 8-13)
      for (let i = 8; i <= 13; i++) {
        newPinStates[String(i)] = (state.portB & (1 << (i - 8))) !== 0;
      }

      // Update state to trigger re-render of LED components
      setDynamicPinStates(prev => {
        // Only update if values actually changed
        const changed = Object.keys(newPinStates).some(key => prev[key] !== newPinStates[key]);
        if (changed) {
          console.log('💡 Pin states updated:',
            Object.entries(newPinStates)
              .filter(([_, v]) => v)
              .map(([k]) => `D${k}=HIGH`)
              .join(', ') || 'all LOW'
          );
          return newPinStates;
        }
        return prev;
      });
    }, 100); // 100ms = 10 updates per second

    return () => {
      if (pinStateIntervalRef.current) {
        clearInterval(pinStateIntervalRef.current);
        pinStateIntervalRef.current = null;
      }
    };
  }, [isSimulating, avr8jsEmulator]);

  // ═══════════════════════════════════════════════════════════════════
  // 💧 TURBIDITY ENGINE INTEGRATION
  // ═══════════════════════════════════════════════════════════════════
  const registerTurbidityProbes = () => {
    console.log("💧 Registering turbidity probes...");

    const turbidityEngine = getTurbidityEngine((analogPin, voltage) => {
      const analogPinLabel = `A${analogPin - 14}`;
      console.log(`📊 Turbidity analog ${analogPinLabel} = ${voltage.toFixed(2)}V`);

      // Calculate NTU from voltage for user-friendly display
      const ntu = TurbidityEngine.voltageToNTU(voltage);

      // Log to Serial Monitor
      addDebugLog(
        'sensor',
        `Turbidity ${analogPinLabel}: ${voltage.toFixed(2)}V (${ntu.toFixed(1)} NTU)`,
        voltage
      );

      // Push voltage to AVR8js emulator's ADC registers
      if (placedComponents.some((part) => part.id === "esp32-devkit-v1" || isStm32Board(part.id))) {
        setBoardAnalogInput(analogPin, voltage);
      } else if (avr8jsEmulator) {
        avr8jsEmulator.setAnalogValue(analogPin, voltage);
      } else if (avrEmulator) {
        // Fallback to custom emulator (if implemented)
        console.warn('⚠️ Custom emulator analog support not implemented yet');
      }
    });

    const probes = placedComponents.filter(c => c.id.includes("turbidity-probe"));
    const sensors = placedComponents.filter(c => c.id.includes("turbidity-sensor"));

    if (probes.length === 0) {
      console.log("  No turbidity probes found");
      return;
    }

    probes.forEach(probe => {
      const sensor = sensors.find(s => wires.some(w =>
        (w.startPinId.startsWith(probe.instanceId) || w.endPinId.startsWith(probe.instanceId)) &&
        (w.startPinId.startsWith(s.instanceId) || w.endPinId.startsWith(s.instanceId))
      ));

      if (!sensor) return;

      const sensorWires = wires.filter(w =>
        w.startPinId.startsWith(sensor.instanceId) || w.endPinId.startsWith(sensor.instanceId)
      );

      const pinMap: Record<string, number> = {};
      sensorWires.forEach(w => {
        const sPin = w.startPinId.startsWith(sensor.instanceId) ? w.startPinId : w.endPinId;
        const aPin = getActiveBoardPinId(w.startPinId, w.endPinId);
        if (!aPin) return;

        const sName = sPin.split("-").pop();
        const aStr = extractArduinoPinNumber(aPin);
        if (!sName || !aStr) return;

        let aNum = aStr.startsWith('A') ? 14 + parseInt(aStr.substring(1)) : parseInt(aStr);
        if (!isNaN(aNum)) pinMap[sName] = aNum;
      });

      if (!pinMap.aout) return;

      turbidityEngine.registerProbe(probe.instanceId, {
        ledPlus: pinMap.vcc || 5,
        ledMinus: pinMap.gnd || 0,
        phPlus: pinMap.dout || 2,
        phMinus: pinMap.gnd || 0,
        analogOut: pinMap.aout
      });

      const chambers = placedComponents.filter(c => c.id.includes("water-chamber"));
      const chamber = chambers.find(ch => wires.some(w =>
        (w.startPinId.startsWith(probe.instanceId) || w.endPinId.startsWith(probe.instanceId)) &&
        (w.startPinId.startsWith(ch.instanceId) || w.endPinId.startsWith(ch.instanceId))
      ));

      if (chamber) {
        turbidityEngine.setMedium(probe.instanceId, MediumType.WATER);
        turbidityEngine.setTurbidity(probe.instanceId, 50);
        console.log(`  ✓ Probe connected to chamber - 50 NTU`);

        // Log to Serial Monitor
        addDebugLog('info', 'Turbidity probe connected to water chamber (50 NTU)');
      }

      console.log(`✅ Turbidity probe registered:`, pinMap);

      // Log probe registration to Serial Monitor
      const analogPinLabel = `A${pinMap.aout - 14}`;
      addDebugLog('info', `Turbidity probe registered on ${analogPinLabel}`);
    });
  };

  // ═══════════════════════════════════════════════════════════════════
  // 🔧 SERVO MOTOR ENGINE INTEGRATION
  // ═══════════════════════════════════════════════════════════════════
  // 🦾 SERVO ENGINE REGISTRATION (Realistic Hardware Simulation)
  // ═══════════════════════════════════════════════════════════════════
  /**
   * Registers Servo motors with the Servo engine
   * Maps SIGNAL pin to Arduino pin numbers via wire connections
   */
  const registerServoComponents = () => {
    console.log("🔧 Registering Servo motors with engine...");

    const servoEngine = getServoEngine();
    const servoComponents = placedComponents.filter(c => c.id.includes("servo"));

    if (servoComponents.length === 0) {
      console.log("  No Servo motors found");
      return;
    }

    // ✅ Listener is already registered in useEffect above (line 231)
    // No need to register it again here!

    servoComponents.forEach(servo => {
      console.log(`🔧 Processing ${servo.name} (${servo.instanceId})`);

      const servoWires = wires.filter(wire =>
        wire.startPinId.startsWith(servo.instanceId) ||
        wire.endPinId.startsWith(servo.instanceId)
      );

      if (servoWires.length === 0) {
        console.log("  No wires connected to servo");
        return;
      }

      const pinMapping: Record<string, number> = {};
      let hasGnd = false;
      let hasVcc = false;

      servoWires.forEach(wire => {
        const servoPinId = wire.startPinId.startsWith(servo.instanceId)
          ? wire.startPinId
          : wire.endPinId;

        const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);

        const servoPinName = servoPinId.split("-").pop();

        if (servoPinName === 'gnd') {
          hasGnd = true;
          console.log(`  ✓ Found GND connection`);
        }
        if (servoPinName === 'vcc') {
          hasVcc = true;
          console.log(`  ✓ Found VCC connection`);
        }

        if (!arduinoPinId) return;

        const arduinoPinStr = extractArduinoPinNumber(arduinoPinId);
        if (!servoPinName || !arduinoPinStr) return;

        const arduinoPinNum = parseInt(arduinoPinStr, 10);
        if (isNaN(arduinoPinNum)) return;

        pinMapping[servoPinName] = arduinoPinNum;
        console.log(`  Mapped Servo ${servoPinName.toUpperCase()} → Arduino Pin ${arduinoPinNum}`);
      });

      if (!hasGnd || !hasVcc) {
        const missing = [];
        if (!hasGnd) missing.push('GND');
        if (!hasVcc) missing.push('VCC');
        toast.error(`Servo Error: Connect ${missing.join(' and ')} for power`, { duration: 5000 });
        addDebugLog('error', `Servo missing power: ${missing.join(', ')}`);
        return;
      }

      if (!pinMapping.signal) {
        console.warn(`  ⚠️ Servo missing SIGNAL pin`);
        return;
      }

      servoEngine.registerServo(servo.instanceId, pinMapping.signal);
      console.log(`✅ Servo motor registered: SIGNAL=${pinMapping.signal}`);
      addDebugLog('info', `Servo registered on Pin ${pinMapping.signal}`);
    });
  };

  // ═══════════════════════════════════════════════════════════════════
  // 🔢 SEVEN-SEGMENT DISPLAY ENGINE INTEGRATION
  // ═══════════════════════════════════════════════════════════════════
  /**
   * Registers Seven-Segment displays with the SevenSegment engine
   * Maps segment pins (a-g, dp) to Arduino pin numbers via wire connections
   *
   * Pin Mapping Example:
   *   a → D2, b → D3, c → D4, d → D5, e → D6, f → D7, g → D8, dp → D9
   */
  const registerSevenSegmentComponents = () => {
    console.log("🔢 Registering Seven-Segment displays with engine...");

    const sevenSegEngine = getSevenSegmentEngine();
    const segmentComponents = placedComponents.filter(c =>
      c.id.includes("7segment") || c.id.includes("segment")
    );

    if (segmentComponents.length === 0) {
      console.log("  No Seven-Segment displays found");
      return;
    }

    segmentComponents.forEach(display => {
      console.log(`🔢 Processing ${display.name} (${display.instanceId})`);

      // Find all wires connected to this display
      const displayWires = wires.filter(wire =>
        wire.startPinId.startsWith(display.instanceId) ||
        wire.endPinId.startsWith(display.instanceId)
      );

      if (displayWires.length === 0) {
        console.log("  No wires connected to display");
        return;
      }

      // Build pin mapping
      const pinMapping: {
        a?: number; b?: number; c?: number; d?: number;
        e?: number; f?: number; g?: number; dp?: number;
        digitEnables?: number[];
      } = {};
      const digitEnables: number[] = [];

      displayWires.forEach(wire => {
        // Get the display pin ID
        const displayPinId = wire.startPinId.startsWith(display.instanceId)
          ? wire.startPinId
          : wire.endPinId;

        // Get the Arduino pin ID
        const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);

        if (!arduinoPinId) return;

        // Extract pin names
        const displayPinName = displayPinId.split("-").pop()?.toLowerCase();
        const arduinoPinStr = extractArduinoPinNumber(arduinoPinId);

        if (!displayPinName || !arduinoPinStr) return;

        const arduinoPinNum = parseInt(arduinoPinStr, 10);
        if (isNaN(arduinoPinNum)) return;

        // Map segment pins
        if (['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'].includes(displayPinName)) {
          (pinMapping as any)[displayPinName] = arduinoPinNum;
          console.log(`  🔢 Mapped segment ${displayPinName.toUpperCase()} → Arduino Pin D${arduinoPinNum}`);
        }

        // Map digit enable pins (d1, d2, d3, d4)
        if (displayPinName.match(/^d[1-4]$/)) {
          const digitIndex = parseInt(displayPinName[1]) - 1;
          digitEnables[digitIndex] = arduinoPinNum;
          console.log(`  🔢 Mapped digit enable ${displayPinName.toUpperCase()} → Arduino Pin D${arduinoPinNum}`);
        }
      });

      // Determine digit count from component ID
      let digitCount = 1;
      if (display.id.includes("4digit")) digitCount = 4;
      else if (display.id.includes("2digit")) digitCount = 2;

      // Check for minimum required pins (at least some segments)
      const connectedSegments = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].filter(k =>
        (pinMapping as any)[k] !== undefined
      );
      const segmentCount = connectedSegments.length;

      console.log(`🔢 Connected segments: ${connectedSegments.join(', ')} (${segmentCount} total)`);
      console.log(`🔢 Pin mapping object:`, pinMapping);

      if (segmentCount === 0) {
        console.warn(`  ⚠️ No segment pins connected!`);
        toast.warning(`7-Segment: Connect segment pins (a-g) to Arduino`, { duration: 5000 });
        return;
      }

      // Register the display with the engine
      const displayType = display.props?.displayType || 'common-cathode';
      const instance = sevenSegEngine.registerInstance(
        display.instanceId,
        digitCount,
        displayType as 'common-cathode' | 'common-anode'
      );

      // Set pin mapping - use defaults for unconnected pins (set to -1 to ignore)
      const finalMapping = {
        a: (pinMapping as any).a ?? -1,
        b: (pinMapping as any).b ?? -1,
        c: (pinMapping as any).c ?? -1,
        d: (pinMapping as any).d ?? -1,
        e: (pinMapping as any).e ?? -1,
        f: (pinMapping as any).f ?? -1,
        g: (pinMapping as any).g ?? -1,
        dp: (pinMapping as any).dp,
        digitEnables: digitEnables.length > 0 ? digitEnables : undefined,
      };

      console.log(`🔢 Setting pin mapping for ${display.instanceId}:`, finalMapping);
      instance.setPinMapping(finalMapping);

      console.log(`✅ Seven-Segment display registered: ${segmentCount} segment pins, ${digitCount} digit(s), ${displayType}`);
      addDebugLog('info', `7-Segment display registered with ${segmentCount} pins`);
    });
  };

  // ═══════════════════════════════════════════════════════════════════
  // 🖥️ OLED DISPLAY ENGINE INTEGRATION
  // ═══════════════════════════════════════════════════════════════════
  /**
   * Registers OLED displays with the OLED engine
   * Maps I2C pins (SDA, SCL) to Arduino pin numbers via wire connections
   *
   * I2C Pin Mapping for Arduino Uno:
   *   - SDA = A4 = Pin 18
   *   - SCL = A5 = Pin 19
   */
  const registerOLEDComponents = () => {
    console.log("🖥️ Registering OLED displays with engine...");
    console.log(`   Total placed components: ${placedComponents.length}`);
    console.log(`   Component IDs: ${placedComponents.map(c => c.id).join(', ')}`);

    const oledEngine = getOLEDEngine();
    const oledComponents = placedComponents.filter(c => c.id.includes("oled"));

    console.log(`   Found ${oledComponents.length} OLED component(s)`);

    if (oledComponents.length === 0) {
      console.log("  No OLED displays found");
      return;
    }

    oledComponents.forEach(oled => {
      console.log(`🖥️ Processing ${oled.name} (${oled.instanceId})`);

      // Find all wires connected to this OLED
      const oledWires = wires.filter(wire =>
        wire.startPinId.startsWith(oled.instanceId) ||
        wire.endPinId.startsWith(oled.instanceId)
      );

      if (oledWires.length === 0) {
        console.log("  No wires connected to OLED");
        return;
      }

      // Map OLED pins to Arduino pins
      const pinMapping: Record<string, number> = {};
      let hasGnd = false;
      let hasVcc = false;

      oledWires.forEach(wire => {
        // Determine which end is the OLED
        const oledPinId = wire.startPinId.startsWith(oled.instanceId)
          ? wire.startPinId
          : wire.endPinId;

        const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);

        // Extract OLED pin name (e.g., "sda", "scl", "gnd", "vcc")
        const oledPinName = oledPinId.split("-").pop();

        // Check for power pins
        if (oledPinName === 'gnd') {
          hasGnd = true;
          console.log(`  ✓ Found GND connection`);
        }
        if (oledPinName === 'vcc') {
          hasVcc = true;
          console.log(`  ✓ Found VCC connection`);
        }

        if (!arduinoPinId) return;

        // Extract Arduino pin number
        const arduinoPinStr = extractArduinoPinNumber(arduinoPinId);

        if (!oledPinName || !arduinoPinStr) return;

        // Convert Arduino pin string to pin number
        // A4 = SDA = Pin 18, A5 = SCL = Pin 19
        let arduinoPinNum: number;
        if (arduinoPinStr.startsWith('A')) {
          arduinoPinNum = 14 + parseInt(arduinoPinStr.substring(1), 10);
        } else {
          arduinoPinNum = parseInt(arduinoPinStr, 10);
        }

        if (isNaN(arduinoPinNum)) return;

        pinMapping[oledPinName] = arduinoPinNum;
        console.log(`  Mapped OLED ${oledPinName.toUpperCase()} → Arduino Pin ${arduinoPinNum}`);
      });

      // ⚡ POWER VALIDATION (warning only - still register OLED)
      if (!hasGnd || !hasVcc) {
        const missing = [];
        if (!hasGnd) missing.push('GND');
        if (!hasVcc) missing.push('VCC');

        console.warn(`⚠️ OLED Power Warning: ${oled.name} - Missing: ${missing.join(' and ')}`);
        console.warn(`   Proceeding with registration anyway for testing`);

        toast.warning(`OLED: Missing ${missing.join(' and ')} - display may not work correctly`, { duration: 3000 });
        addDebugLog('info', `OLED missing power: ${missing.join(', ')}`);
        // Continue instead of returning
      }

      // Check if we have required I2C pins (SDA, SCL)
      if (!pinMapping.sda || !pinMapping.scl) {
        const missing = [];
        if (!pinMapping.sda) missing.push('SDA');
        if (!pinMapping.scl) missing.push('SCL');
        console.warn(`  ⚠️ OLED missing I2C pins: ${missing.join(", ")}`);
        console.warn(`  ⚠️ Using fallback I2C pins: SDA=18 (A4), SCL=19 (A5)`);

        // Use fallback pins instead of returning
        if (!pinMapping.sda) pinMapping.sda = 18;  // A4
        if (!pinMapping.scl) pinMapping.scl = 19;  // A5

        toast.warning(`OLED: Using default pins A4 (SDA), A5 (SCL)`, { duration: 3000 });
        addDebugLog('info', `OLED using fallback I2C pins`);
      }

      // Register with OLED engine
      // I2C address 0x3C is the most common for SSD1306 OLEDs
      oledEngine.registerOLED(oled.instanceId, {
        sda: pinMapping.sda,
        scl: pinMapping.scl,
      }, 0x3C);

      console.log(`✅ OLED display registered: SDA=${pinMapping.sda}, SCL=${pinMapping.scl}`);
      addDebugLog('info', `OLED registered on I2C (SDA=A${pinMapping.sda - 14}, SCL=A${pinMapping.scl - 14})`);
    });
  };

  const clientToCanvasPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left + canvas.scrollLeft - canvasOffset.x) / canvasZoom,
      y: (clientY - rect.top + canvas.scrollTop - canvasOffset.y) / canvasZoom,
    };
  };

  const zoomCanvasAtCenter = (direction: -1 | 1) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const nextZoom = Math.min(2, Math.max(0.35, Number((canvasZoom + direction * 0.15).toFixed(2))));
    const centerX = canvas.scrollLeft + canvas.clientWidth / 2;
    const centerY = canvas.scrollTop + canvas.clientHeight / 2;
    const worldX = (centerX - canvasOffset.x) / canvasZoom;
    const worldY = (centerY - canvasOffset.y) / canvasZoom;
    setCanvasOffset({ x: centerX - worldX * nextZoom, y: centerY - worldY * nextZoom });
    setCanvasZoom(nextZoom);
  };

  const fitCanvasToParts = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (placedComponents.length === 0) {
      setCanvasZoom(1);
      setCanvasOffset({ x: 0, y: 0 });
      canvas.scrollTo({ left: 0, top: 0, behavior: "smooth" });
      return;
    }
    const left = Math.min(...placedComponents.map((part) => part.x));
    const top = Math.min(...placedComponents.map((part) => part.y));
    const right = Math.max(...placedComponents.map((part) => part.x + part.width));
    const bottom = Math.max(...placedComponents.map((part) => part.y + part.height));
    const boundsWidth = Math.max(1, right - left);
    const boundsHeight = Math.max(1, bottom - top);
    const nextZoom = Math.min(1.5, Math.max(0.35,
      Math.min((canvas.clientWidth - 72) / boundsWidth, (canvas.clientHeight - 72) / boundsHeight),
    ));
    setCanvasZoom(nextZoom);
    setCanvasOffset({
      x: (canvas.clientWidth - boundsWidth * nextZoom) / 2 - left * nextZoom,
      y: (canvas.clientHeight - boundsHeight * nextZoom) / 2 - top * nextZoom,
    });
    canvas.scrollTo({ left: 0, top: 0, behavior: "smooth" });
  };

  // Handle adding a component from the library
  const handleAddComponent = (componentId: string) => {
    const componentConfig = COMPONENT_DATA.find((c) => c.id === componentId);
    if (!componentConfig) return;

    // Place component in center of visible canvas
    const canvasElement = canvasRef.current;
    const centerX = canvasElement
      ? (canvasElement.scrollLeft + canvasElement.clientWidth / 2 - canvasOffset.x) / canvasZoom - componentConfig.width / 2
      : 100;
    const centerY = canvasElement
      ? (canvasElement.scrollTop + canvasElement.clientHeight / 2 - canvasOffset.y) / canvasZoom - componentConfig.height / 2
      : 100;
    let placementX = centerX;
    let placementY = centerY;
    if (placedComponents.length > 0) {
      const gap = 32;
      const stepX = Math.max(componentConfig.width + gap, ...placedComponents.map((part) => part.width * 0.75 + gap));
      const stepY = Math.max(componentConfig.height + gap, ...placedComponents.map((part) => part.height * 0.75 + gap));
      const offsets: Array<[number, number]> = [[0, 0]];
      for (let ring = 1; ring <= 12; ring += 1) {
        offsets.push(
          [ring, 0], [0, ring], [-ring, 0], [0, -ring],
          [ring, ring], [-ring, ring], [-ring, -ring], [ring, -ring],
        );
      }
      const fits = (x: number, y: number) => placedComponents.every((part) =>
        x + componentConfig.width + gap <= part.x || part.x + part.width + gap <= x ||
        y + componentConfig.height + gap <= part.y || part.y + part.height + gap <= y,
      );
      const available = offsets
        .map(([dx, dy]) => ({ x: centerX + dx * stepX, y: centerY + dy * stepY }))
        .find((position) => fits(position.x, position.y));
      if (available) {
        placementX = available.x;
        placementY = available.y;
      }
    }

    const newComponent: PlacedComponent = {
      ...componentConfig,
      instanceId: `${componentId}-${Date.now()}`,
      x: placementX,
      y: placementY,
      rotation: 0,
      props: componentConfig.defaultProps || {},
    };

    const nextParts = [...placedComponents, newComponent];
    setPlacedComponents(nextParts);
    localStorage.setItem("arduino-circuit", JSON.stringify({ components: nextParts, wires, code: currentCode, timestamp: Date.now() }));
    toast.success(`${componentConfig.name} added to canvas!`);
    if (componentId === "soil-moisture") navigate("/environment/soil-moisture");
  };

  // Move components with pointer events so the part follows the cursor instead
  // of waiting for the browser's native drag ghost to finish.
  const handleComponentPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    instanceId: string,
  ) => {
    if (e.button !== 0 || !canvasRef.current) return;
    const component = placedComponents.find((part) => part.instanceId === instanceId);
    if (!component) return;

    e.stopPropagation();
    const canvas = canvasRef.current;
    const pointer = clientToCanvasPoint(e.clientX, e.clientY);
    componentDragRef.current = {
      instanceId,
      pointerId: e.pointerId,
      offsetX: pointer.x - component.x,
      offsetY: pointer.y - component.y,
      x: component.x,
      y: component.y,
    };
    pendingDragPointerRef.current = null;
    setDraggingComponent(instanceId);
    inspectPart(instanceId);
  };

  const applyComponentPointerPosition = (pointerId: number, clientX: number, clientY: number) => {
    const drag = componentDragRef.current;
    const canvas = canvasRef.current;
    if (!drag || drag.pointerId !== pointerId || !canvas) return;

    const pointer = clientToCanvasPoint(clientX, clientY);
    const nextX = Math.max(0, pointer.x - drag.offsetX);
    const nextY = Math.max(0, pointer.y - drag.offsetY);
    const deltaX = nextX - drag.x;
    const deltaY = nextY - drag.y;
    if (Math.abs(deltaX) < 0.1 && Math.abs(deltaY) < 0.1) return;

    drag.x = nextX;
    drag.y = nextY;
    setPlacedComponents((components) =>
      components.map((part) =>
        part.instanceId === drag.instanceId ? { ...part, x: nextX, y: nextY } : part,
      ),
    );
    const hasConnectedWaypoints = wires.some((wire) =>
      (wire.startPinId.startsWith(`${drag.instanceId}-`) ||
        wire.endPinId.startsWith(`${drag.instanceId}-`)) && Boolean(wire.waypoints?.length),
    );
    if (hasConnectedWaypoints) {
      setWires((currentWires) => currentWires.map((wire) => {
        const connected = wire.startPinId.startsWith(`${drag.instanceId}-`) ||
          wire.endPinId.startsWith(`${drag.instanceId}-`);
        if (!connected || !wire.waypoints?.length) return wire;
        return {
          ...wire,
          waypoints: wire.waypoints.map((point) => ({
            x: point.x + deltaX,
            y: point.y + deltaY,
          })),
        };
      }));
    }
  };

  const handleComponentPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = componentDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    pendingDragPointerRef.current = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY };
    if (dragFrameRef.current !== null) return;

    dragFrameRef.current = requestAnimationFrame(() => {
      dragFrameRef.current = null;
      const pending = pendingDragPointerRef.current;
      pendingDragPointerRef.current = null;
      if (pending) applyComponentPointerPosition(pending.pointerId, pending.clientX, pending.clientY);
    });
  };

  const handleComponentPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = componentDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (dragFrameRef.current !== null) cancelAnimationFrame(dragFrameRef.current);
    dragFrameRef.current = null;
    pendingDragPointerRef.current = null;
    applyComponentPointerPosition(e.pointerId, e.clientX, e.clientY);
    e.stopPropagation();
    componentDragRef.current = null;
    setDraggingComponent(null);
  };

  // Handle drag over events on canvas
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setIsDragOver(true);
  };

  // Handle drag leave events on canvas
  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  // Handle drop events on canvas
  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);

    const componentId = e.dataTransfer.getData("componentId");
    if (!componentId || !canvasRef.current) return;

    const componentConfig = COMPONENT_DATA.find((c) => c.id === componentId);
    if (!componentConfig) return;

    const dropPoint = clientToCanvasPoint(e.clientX, e.clientY);
    const dropX = dropPoint.x - componentConfig.width / 2;
    const dropY = dropPoint.y - componentConfig.height / 2;

    const newComponent: PlacedComponent = {
      ...componentConfig,
      instanceId: `${componentId}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      x: dropX,
      y: dropY,
      rotation: 0,
      props: componentConfig.defaultProps || {},
    };

    setPlacedComponents([...placedComponents, newComponent]);
    toast.success(`${componentConfig.name} placed on canvas!`);
  };

  // Handle mouse movement on canvas
  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (canvasRef.current) {
      const point = clientToCanvasPoint(e.clientX, e.clientY);
      setMousePos({
        x: point.x,
        y: point.y,
      });
    }
  };

  // Get absolute pin position on canvas
  const getAbsolutePinPosition = (
    component: PlacedComponent,
    pinId: string,
  ): { x: number; y: number } | null => {
    const pin = component.pins.find((p) => p.id === pinId);
    if (!pin) return null;

    return {
      x: component.x + pin.x,
      y: component.y + pin.y,
    };
  };

  // NEW: Get wire endpoints dynamically based on current component positions
  const getWireEndpoints = (wire: Wire): { startX: number; startY: number; endX: number; endY: number } | null => {
    // Wire pin IDs are formatted as: {instanceId}-{pinId}
    // Example: "arduino-uno-1234567890-d7" where instanceId="arduino-uno-1234567890" and pinId="d7"

    // Find the components by checking if wire pin ID starts with component instance ID
    const startComp = placedComponents.find((c) => wire.startPinId.startsWith(c.instanceId + '-'));
    const endComp = placedComponents.find((c) => wire.endPinId.startsWith(c.instanceId + '-'));

    if (!startComp || !endComp) {
      console.warn('Wire component not found:', { wireId: wire.id, startPinId: wire.startPinId, endPinId: wire.endPinId });
      return null;
    }

    // Extract pin IDs by removing the instance ID prefix
    const startPinId = wire.startPinId.substring(startComp.instanceId.length + 1);
    const endPinId = wire.endPinId.substring(endComp.instanceId.length + 1);

    // Get current pin positions
    const startPos = getAbsolutePinPosition(startComp, startPinId);
    const endPos = getAbsolutePinPosition(endComp, endPinId);

    if (!startPos || !endPos) {
      console.warn('Pin position not found:', { startPinId, endPinId });
      return null;
    }

    return {
      startX: startPos.x,
      startY: startPos.y,
      endX: endPos.x,
      endY: endPos.y,
    };
  };


  // Route from the true pin coordinates, exiting each pin in its facing direction.
  const createManhattanPath = (wire: Wire): string => {
    const endpoints = getWireEndpoints(wire);
    if (!endpoints) return '';
    const startPin = getPinWithDirection(wire.startPinId);
    const endPin = getPinWithDirection(wire.endPinId);
    if (!startPin || !endPin) {
      return `M ${endpoints.startX} ${endpoints.startY} L ${endpoints.endX} ${endpoints.endY}`;
    }
    const startComponentId = wire.startPinId.slice(0, wire.startPinId.lastIndexOf("-"));
    const endComponentId = wire.endPinId.slice(0, wire.endPinId.lastIndexOf("-"));
    const obstacles = placedComponents
      .filter(component => component.instanceId !== startComponentId && component.instanceId !== endComponentId)
      .map(component => ({
        left: component.x - 14,
        top: component.y - 14,
        right: component.x + component.width + 14,
        bottom: component.y + component.height + 14,
      }));
    const directions = ["left", "right", "top", "bottom"] as const;
    const startDirection = directions.includes(startPin.direction as WireDirection)
      ? startPin.direction as WireDirection : "right";
    const endDirection = directions.includes(endPin.direction as WireDirection)
      ? endPin.direction as WireDirection : "left";
    const route = routeWire(
      { x: endpoints.startX, y: endpoints.startY },
      { x: endpoints.endX, y: endpoints.endY },
      startDirection,
      endDirection,
      obstacles,
    );
    return roundedWirePath(route, 9);
  };

  // Helper: Get pin coordinates with direction from pinId
  const getPinWithDirection = (pinId: string): { x: number; y: number; direction: string } | null => {
    // Parse pinId: "arduino-uno-1234567-d9" or "hc-sr04-1234567-trig"
    const parts = pinId.split('-');
    const pinName = parts[parts.length - 1]; // "d9" or "trig"
    const componentInstanceId = parts.slice(0, -1).join('-'); // "arduino-uno-1234567"

    // Find component in placedComponents
    const component = placedComponents.find(c => c.instanceId === componentInstanceId);
    if (!component) return null;

    // Find pin definition
    const pin = component.pins?.find(p => p.id === pinName);
    if (!pin) return null;

    // Return absolute coordinates with direction
    return {
      x: component.x + pin.x,
      y: component.y + pin.y,
      direction: pin.direction || inferPinDirection(
        pin.x, pin.y, component.x, component.y, component.width, component.height
      )
    };
  };

  // Helper: Get wire color based on pin type
  const getWireColorByPinType = (pinId: string): string | null => {
    const pin = pinId.toLowerCase();

    // Power pins - RED
    if (pin.includes('vcc') || pin.includes('5v') || pin.includes('power') || pin.includes('3v3') || pin.includes('vin')) {
      return '#EF4444';
    }

    // Ground pins - BLACK
    if (pin.includes('gnd') || pin.includes('ground')) {
      return '#334155';
    }

    // Signal pins - COLORED
    if (pin.includes('trig')) return '#22C55E';
    if (pin.includes('echo')) return '#3B82F6';
    if (pin.includes('data')) return '#F97316';
    if (pin.includes('rx')) return '#A855F7';
    if (pin.includes('tx')) return '#FB923C';

    // Default signal - Return null to use wire's default color
    return null;
  };

  // NEW: Get unique color for each wire
  const getWireColor = (wire: Wire, wireIndex: number): string => {
    // Try to get color based on pin type first (power/ground)
    const startPinColor = getWireColorByPinType(wire.startPinId);
    const endPinColor = getWireColorByPinType(wire.endPinId);

    // If either pin is power or ground, use that color
    if (startPinColor) return startPinColor;
    if (endPinColor) return endPinColor;

    // For signal wires, use vibrant color palette for visual distinction
    const colorPalette = [
      '#06B6D4', // Cyan
      '#8B5CF6', // Violet
      '#F97316', // Orange
      '#EC4899', // Pink
      '#22C55E', // Green
      '#EAB308', // Yellow
      '#3B82F6', // Blue
      '#F43F5E', // Rose
      '#14B8A6', // Teal
      '#A855F7'  // Purple
    ];

    // Cycle through color palette based on wire index
    return colorPalette[wireIndex % colorPalette.length];
  };

  // Create preview path for wire being drawn (MANUAL ROUTING WITH WAYPOINTS)  
  const orthogonalizePoints = (points: { x: number; y: number }[]) => {
    if (!points.length) return [];
    const route = [points[0]];
    for (const next of points.slice(1)) {
      const previous = route[route.length - 1];
      const dx = Math.abs(next.x - previous.x);
      const dy = Math.abs(next.y - previous.y);
      if (dx > 0.5 && dy > 0.5) {
        route.push(dx >= dy
          ? { x: next.x, y: previous.y }
          : { x: previous.x, y: next.y });
      }
      route.push(next);
    }
    return route;
  };

  const createPreviewPath = (): string => {
    if (!drawingWire) return '';
    const start = { x: drawingWire.startX, y: drawingWire.startY };
    const pin = getPinWithDirection(drawingWire.startPinId);
    const directions = ["left", "right", "top", "bottom"] as const;
    const vectors: Record<WireDirection, { x: number; y: number }> = {
      left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
      top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 },
    };
    const direction = directions.includes(pin?.direction as WireDirection)
      ? pin!.direction as WireDirection : "right";
    const vector = vectors[direction];
    const exit = { x: start.x + vector.x * 18, y: start.y + vector.y * 18 };
    const previous = drawingWire.waypoints.length
      ? drawingWire.waypoints[drawingWire.waypoints.length - 1]
      : exit;
    const middle = Math.abs(mousePos.x - previous.x) > Math.abs(mousePos.y - previous.y)
      ? { x: mousePos.x, y: previous.y }
      : { x: previous.x, y: mousePos.y };
    return roundedWirePath(orthogonalizePoints([start, exit, ...drawingWire.waypoints, middle, mousePos]), 9);
  };

  // NEW: Create path from waypoints for completed wires (MANUAL ROUTING)
  const createWaypointPath = (wire: Wire): string => {
    const endpoints = getWireEndpoints(wire);
    if (!endpoints) return '';

    return roundedWirePath(orthogonalizePoints([
      { x: endpoints.startX, y: endpoints.startY },
      ...(wire.waypoints ?? []),
      { x: endpoints.endX, y: endpoints.endY },
    ]), 9);
  };

  // Handle pin click for wiring
  const handlePinClick = (
    component: PlacedComponent,
    pinId: string,
    pinX: number,
    pinY: number,
  ) => {
    const absolutePos = getAbsolutePinPosition(component, pinId);
    if (!absolutePos) return;

    if (!drawingWire) {
      // Start drawing a wire
      setDrawingWire({
        startX: absolutePos.x,
        startY: absolutePos.y,
        startPinId: `${component.instanceId}-${pinId}`,
        componentInstanceId: component.instanceId,
        waypoints: [], // Start with no waypoints
      });
      toast.info(`Wire started from ${component.name} - ${pinId}`);
    } else {
      // Complete the wire - don't allow connecting to same component
      if (drawingWire.componentInstanceId === component.instanceId) {
        toast.error("Cannot connect pins on the same component!");
        return;
      }

      // Check if wire already exists between these pins
      const wireExists = wires.some(
        (wire) =>
          (wire.startPinId === drawingWire.startPinId &&
            wire.endPinId === `${component.instanceId}-${pinId}`) ||
          (wire.endPinId === drawingWire.startPinId &&
            wire.startPinId === `${component.instanceId}-${pinId}`),
      );

      if (wireExists) {
        toast.error("Wire already exists between these pins!");
        setDrawingWire(null);
        return;
      }

      const newWire: Wire = {
        id: `wire-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        startX: drawingWire.startX,
        startY: drawingWire.startY,
        endX: absolutePos.x,
        endY: absolutePos.y,
        startPinId: drawingWire.startPinId,
        endPinId: `${component.instanceId}-${pinId}`,
        waypoints: drawingWire.waypoints, // Store waypoints
      };
      newWire.color = getWireColor(newWire, wires.length);
      setWires([...wires, newWire]);
      setDrawingWire(null);
      toast.success(`Wire connected to ${component.name} - ${pinId}`);

      // Update pin connection registry after state settles
      setTimeout(() => {
        updatePinConnections();
        registerLCDComponents();  // Register LCDs with engine
        registerUltrasonicComponents();  // Register Ultrasonic sensors with engine
        registerTurbidityProbes();  // Register Turbidity sensors with engine
      }, 100);

      // If simulation is active, update the circuit state
      if (isSimulating) {
        updateCircuitState();
      }
    }
  };

  // Add waypoint when clicking on canvas (MANUAL ROUTING - NO AUTO-SNAPPING)
  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (drawingWire && (e.target === e.currentTarget || (e.target instanceof Element && e.target.hasAttribute("data-canvas-scene")))) {
      if (canvasRef.current) {
        const point = clientToCanvasPoint(e.clientX, e.clientY);

        // Add waypoint EXACTLY at clicked position - no automatic orthogonal constraint
        const newWaypoint = point;

        setDrawingWire({
          ...drawingWire,
          waypoints: [...drawingWire.waypoints, newWaypoint],
        });

        toast.success(`Bend point ${drawingWire.waypoints.length + 1} added - Click more points or click target pin to finish`);
      }
    }
  };

  // Add debug log to console
  const addDebugLog = (type: DebugLog['type'], message: string, value?: number) => {
    const log: DebugLog = {
      id: `log-${Date.now()}-${Math.random()}`,
      timestamp: Date.now(),
      type,
      message,
      value
    };
    setDebugLogs(prev => [...prev, log]);
  };

  // Remove a specific component
  const removeComponent = (instanceId: string) => {
    const component = placedComponents.find((c) => c.instanceId === instanceId);
    if (!component) return;

    // Remove the component
    setPlacedComponents((components) =>
      components.filter((c) => c.instanceId !== instanceId),
    );

    // Remove all wires connected to this component
    setWires((wires) =>
      wires.filter(
        (w) =>
          !w.startPinId.startsWith(instanceId) &&
          !w.endPinId.startsWith(instanceId),
      ),
    );

    toast.success(`${component.name} removed from circuit!`);

    // Update pin connection registry
    setTimeout(() => updatePinConnections(), 100);
  };

  // Remove a specific wire
  // ═══════════════════════════════════════════════════════════════════
  // 💾 PROJECT MANAGEMENT FUNCTIONS
  // ═══════════════════════════════════════════════════════════════════

  const handleSaveProject = () => {
    const projectName = prompt('Enter project name:');
    if (!projectName) return;

    try {
      saveProject({
        name: projectName,
        components: placedComponents,
        wires: wires,
        code: currentCode
      });

      toast.success(`💾 Project "${projectName}" saved!`);
      setSavedProjects(getAllProjects());
    } catch (error) {
      toast.error('Failed to save project');
      console.error(error);
    }
  };

  const handleLoadProject = (projectId: string) => {
    try {
      const project = loadProject(projectId);
      if (!project) {
        toast.error('Project not found');
        return;
      }

      setPlacedComponents(normalizePlacedComponents(project.components));
      setWires(project.wires);
      setCurrentCode(project.code);

      toast.success(`📂 Loaded "${project.name}"`);
      setShowProjectsMenu(false);
    } catch (error) {
      toast.error('Failed to load project');
      console.error(error);
    }
  };

  const handleDeleteProject = (projectId: string) => {
    if (!confirm('Delete this project? This cannot be undone.')) return;

    try {
      deleteProject(projectId);
      setSavedProjects(getAllProjects());
      toast.success('🗑️ Project deleted');
    } catch (error) {
      toast.error('Failed to delete project');
      console.error(error);
    }
  };

  const toggleProjectsMenu = () => {
    setSavedProjects(getAllProjects());
    setShowProjectsMenu(!showProjectsMenu);
  };

  const removeWire = (wireId: string) => {
    const wire = wires.find((w) => w.id === wireId);
    if (!wire) return;

    setWires((wires) => wires.filter((w) => w.id !== wireId));

    // Get component names from wire IDs
    const startComp = placedComponents.find((c) =>
      wire.startPinId.startsWith(c.instanceId),
    );
    const endComp = placedComponents.find((c) =>
      wire.endPinId.startsWith(c.instanceId),
    );

    toast.success(`Wire removed: ${startComp?.name} → ${endComp?.name}`);

    // Update pin connection registry
    setTimeout(() => updatePinConnections(), 100);
  };

  // Clear all wires
  const clearAllWires = () => {
    setWires([]);
    setDrawingWire(null);
    toast.success("All wires cleared!");

    // Update pin connection registry
    setTimeout(() => updatePinConnections(), 100);
  };

  // Delete a single component
  const handleDeleteComponent = (instanceId: string) => {
    // Remove component
    setPlacedComponents((components) =>
      components.filter((c) => c.instanceId !== instanceId),
    );

    // Remove all wires connected to this component
    setWires((wires) =>
      wires.filter(
        (w) =>
          !w.startPinId.startsWith(instanceId) &&
          !w.endPinId.startsWith(instanceId),
      ),
    );

    toast.success("Component deleted!");
  };

  // Delete a single wire
  const handleDeleteWire = (wireId: string) => {
    setWires((wires) => wires.filter((w) => w.id !== wireId));
    toast.success("Wire deleted!");
  };

  // Clear the complete circuit while preserving the user's sketch.
  const clearCanvas = () => {
    if (blinkInterval !== null) {
      window.clearInterval(blinkInterval);
      setBlinkInterval(null);
    }
    if (emulatorIntervalRef.current !== null) {
      window.clearInterval(emulatorIntervalRef.current);
      emulatorIntervalRef.current = null;
    }
    avr8jsEmulator?.stop();
    setIsSimulating(false);
    setEmulatorRunning(false);
    setIsCodeUploaded(false);
    setCompiledCode({});
    setCurrentBlinkState({});
    setDynamicPinStates({});
    setServoAngles({});
    setPlacedComponents([]);
    setWires([]);
    setDrawingWire(null);
    setSelectedComponentId("");
    setTutorId("");
    setFocusPins([]);
    setDraggingComponent(null);
    componentDragRef.current = null;
    pendingDragPointerRef.current = null;
    setEditingWaterChamber(null);
    setEditingDHT11(null);
    setEditingDHT22(null);
    setEditingPIR(null);
    setEditingMQ2(null);
    toast.success("Circuit cleared. All parts and wires removed; sketch kept.");
  };

  // ═══════════════════════════════════════════════════════════════════
  // 💧 WATER CHAMBER TURBIDITY EDITING
  // ═══════════════════════════════════════════════════════════════════

  // Open water chamber turbidity editor
  const handleWaterChamberDoubleClick = (component: PlacedComponent) => {
    if (!component.id.includes('water-chamber')) return;

    setEditingWaterChamber(component.instanceId);

    // Get current turbidity value from turbidity engine if available
    const turbidityEngine = getTurbidityEngine();

    // Find connected turbidity sensors
    const connectedSensors = placedComponents.filter(c =>
      c.id.includes('turbidity') &&
      wires.some(w =>
        (w.startPinId.startsWith(c.instanceId) && w.endPinId.startsWith(component.instanceId)) ||
        (w.endPinId.startsWith(c.instanceId) && w.startPinId.startsWith(component.instanceId))
      )
    );

    if (connectedSensors.length > 0) {
      const sensorState = turbidityEngine.getProbeState(connectedSensors[0].instanceId);
      if (sensorState) {
        setWaterChamberTurbidity(sensorState.turbidity);
      }
    }

    toast.info(`Editing water chamber turbidity`);
  };

  // Update turbidity value
  const handleTurbidityChange = (newTurbidity: number) => {
    setWaterChamberTurbidity(newTurbidity);

    if (!editingWaterChamber) return;

    const turbidityEngine = getTurbidityEngine();

    // Find the water chamber component
    const waterChamber = placedComponents.find(c => c.instanceId === editingWaterChamber);
    if (!waterChamber) return;

    // Find all turbidity sensors connected to this water chamber
    const connectedSensors = placedComponents.filter(c =>
      c.id.includes('turbidity') &&
      wires.some(w =>
        (w.startPinId.startsWith(c.instanceId) && w.endPinId.startsWith(waterChamber.instanceId)) ||
        (w.endPinId.startsWith(c.instanceId) && w.startPinId.startsWith(waterChamber.instanceId))
      )
    );

    // Update turbidity for all connected sensors
    connectedSensors.forEach(sensor => {
      turbidityEngine.setTurbidity(sensor.instanceId, newTurbidity);
    });

    console.log(`💧 Water chamber turbidity set to ${newTurbidity} NTU for ${connectedSensors.length} connected sensors`);

    // Log to Serial Monitor
    const qualityLabel =
      newTurbidity < 5 ? 'Clear' :
        newTurbidity < 50 ? 'Slightly Turbid' :
          newTurbidity < 300 ? 'Turbid' :
            newTurbidity < 600 ? 'Very Turbid' : 'Extremely Turbid';

    addDebugLog(
      'info',
      `Water chamber turbidity: ${newTurbidity.toFixed(0)} NTU (${qualityLabel})`,
      newTurbidity
    );
  };

  // Close water chamber editor
  const closeWaterChamberEditor = () => {
    setEditingWaterChamber(null);
  };

  // ═══════════════════════════════════════════════════════════════════
  // 🌡️ DHT11 TEMPERATURE/HUMIDITY EDITING
  // ═══════════════════════════════════════════════════════════════════

  // Open DHT11 sensor editor
  const handleDHT11DoubleClick = (component: PlacedComponent) => {
    if (!component.id.includes('dht11')) return;

    setEditingDHT11(component.instanceId);

    // Get current values from DHT11 engine if available
    const dht11Engine = getDHT11Engine();
    const sensorState = dht11Engine.getSensorState(component.instanceId);

    if (sensorState) {
      setDHT11Temperature(sensorState.temperature);
      setDHT11Humidity(sensorState.humidity);
    } else {
      // Use stored values or defaults
      const stored = dht11Values[component.instanceId];
      if (stored) {
        setDHT11Temperature(stored.temperature);
        setDHT11Humidity(stored.humidity);
      } else {
        setDHT11Temperature(25);
        setDHT11Humidity(50);
      }
    }

    toast.info(`Editing DHT11 temperature & humidity`);
  };

  // Update temperature value
  const handleDHT11TemperatureChange = (newTemperature: number) => {
    setDHT11Temperature(newTemperature);

    if (!editingDHT11) return;

    const dht11Engine = getDHT11Engine();
    dht11Engine.setTemperature(editingDHT11, newTemperature);

    // Update local state for persistence
    setDHT11Values(prev => ({
      ...prev,
      [editingDHT11]: { temperature: newTemperature, humidity: dht11Humidity }
    }));

    // Log in Arduino code format: "Humidity: XX%  Temp: YY°C"
    console.log(`🌡️ DHT11 temperature set to ${newTemperature.toFixed(1)}°C`);
    addDebugLog('sensor', `Humidity: ${dht11Humidity.toFixed(1)}%  Temp: ${newTemperature.toFixed(1)}°C`);
  };

  // Update humidity value
  const handleDHT11HumidityChange = (newHumidity: number) => {
    setDHT11Humidity(newHumidity);

    if (!editingDHT11) return;

    const dht11Engine = getDHT11Engine();
    dht11Engine.setHumidity(editingDHT11, newHumidity);

    // Update local state for persistence
    setDHT11Values(prev => ({
      ...prev,
      [editingDHT11]: { temperature: dht11Temperature, humidity: newHumidity }
    }));

    // Log in Arduino code format: "Humidity: XX%  Temp: YY°C"
    console.log(`💧 DHT11 humidity set to ${newHumidity.toFixed(1)}%`);
    addDebugLog('sensor', `Humidity: ${newHumidity.toFixed(1)}%  Temp: ${dht11Temperature.toFixed(1)}°C`);
  };

  // Close DHT11 editor
  const closeDHT11Editor = () => {
    setEditingDHT11(null);
  };

  // ═══════════════════════════════════════════════════════════════════
  // 🌡️ DHT22 TEMPERATURE/HUMIDITY EDITING (HIGH PRECISION)
  // ═══════════════════════════════════════════════════════════════════

  // Open DHT22 sensor editor
  const handleDHT22DoubleClick = (component: PlacedComponent) => {
    if (!component.id.includes('dht22')) return;

    setEditingDHT22(component.instanceId);

    // Get current values from DHT22 engine if available
    const dht22Engine = getDHT22Engine();
    const sensorState = dht22Engine.getSensorState(component.instanceId);

    if (sensorState) {
      setDHT22Temperature(sensorState.temperature);
      setDHT22Humidity(sensorState.humidity);
    } else {
      // Use stored values or defaults
      const stored = dht22Values[component.instanceId];
      if (stored) {
        setDHT22Temperature(stored.temperature);
        setDHT22Humidity(stored.humidity);
      } else {
        setDHT22Temperature(22);  // Default: 22°C
        setDHT22Humidity(45);     // Default: 45%
      }
    }

    toast.info(`Editing DHT22 (High Precision) sensor`);
  };

  // Update DHT22 temperature value (-40 to 80°C)
  const handleDHT22TemperatureChange = (newTemperature: number) => {
    setDHT22Temperature(newTemperature);

    if (!editingDHT22) return;

    const dht22Engine = getDHT22Engine();
    dht22Engine.setTemperature(editingDHT22, newTemperature);

    // Update local state for persistence
    setDHT22Values(prev => ({
      ...prev,
      [editingDHT22]: { temperature: newTemperature, humidity: dht22Humidity }
    }));

    // Log in Arduino code format
    console.log(`🌡️ DHT22 temperature set to ${newTemperature.toFixed(1)}°C`);
    addDebugLog('sensor', `Humidity: ${dht22Humidity.toFixed(1)}%  Temp: ${newTemperature.toFixed(1)}°C`);
  };

  // Update DHT22 humidity value (0 to 100%)
  const handleDHT22HumidityChange = (newHumidity: number) => {
    setDHT22Humidity(newHumidity);

    if (!editingDHT22) return;

    const dht22Engine = getDHT22Engine();
    dht22Engine.setHumidity(editingDHT22, newHumidity);

    // Update local state for persistence
    setDHT22Values(prev => ({
      ...prev,
      [editingDHT22]: { temperature: dht22Temperature, humidity: newHumidity }
    }));

    // Log in Arduino code format
    console.log(`💧 DHT22 humidity set to ${newHumidity.toFixed(1)}%`);
    addDebugLog('sensor', `Humidity: ${newHumidity.toFixed(1)}%  Temp: ${dht22Temperature.toFixed(1)}°C`);
  };

  // Close DHT22 editor
  const closeDHT22Editor = () => {
    setEditingDHT22(null);
  };

  // ═══════════════════════════════════════════════════════════════════
  // 🚶 PIR MOTION SENSOR EDITING
  // ═══════════════════════════════════════════════════════════════════

  // Open PIR sensor editor
  const handlePIRDoubleClick = (component: PlacedComponent) => {
    if (!component.id.includes('pir')) return;

    setEditingPIR(component.instanceId);

    // Get current values from PIR engine if available
    const pirEngine = getPIREngine();
    const sensorState = pirEngine.getSensorState(component.instanceId);

    if (sensorState) {
      setPirMotionLevel(sensorState.motionDetected ? 100 : 0);
      setPirTriggerMode(sensorState.triggerMode);
      setPirSensitivity(sensorState.sensitivity);
    } else {
      // Use stored values or defaults
      const stored = pirValues[component.instanceId];
      if (stored) {
        setPirMotionLevel(stored.motionLevel);
        setPirTriggerMode(stored.triggerMode);
        setPirSensitivity(stored.sensitivity);
      } else {
        setPirMotionLevel(0);
        setPirTriggerMode('human');
        setPirSensitivity(70);
      }
    }

    toast.info(`Editing PIR Motion Sensor`);
  };

  // Update PIR motion level (0-100)
  const handlePIRMotionChange = (newLevel: number) => {
    setPirMotionLevel(newLevel);

    if (!editingPIR) return;

    const pirEngine = getPIREngine();
    pirEngine.setMotionLevel(editingPIR, newLevel);

    // Update local state for persistence
    setPirValues(prev => ({
      ...prev,
      [editingPIR]: { motionLevel: newLevel, triggerMode: pirTriggerMode, sensitivity: pirSensitivity }
    }));

    // Directly update AVR8js emulator PIN register (failsafe)
    const threshold = 100 - pirSensitivity;
    const detected = newLevel >= threshold;
    const outPin = pirEngine.getOutPin(editingPIR);

    if (outPin !== undefined) {
      setBoardDigitalInput(outPin, detected);
      console.log(`📡 PIR direct → AVR8js: Pin ${outPin} = ${detected ? 'HIGH' : 'LOW'}`);
    }

    // Log motion detection
    console.log(`🚶 PIR motion level: ${newLevel}% (detected: ${detected})`);
    if (detected) {
      addDebugLog('sensor', `PIR: Motion Detected!`);
    }
  };

  // Trigger motion (button press)
  const handlePIRTrigger = () => {
    if (!editingPIR) return;

    const pirEngine = getPIREngine();
    pirEngine.triggerMotion(editingPIR);
    setPirMotionLevel(100);

    console.log(`🚶 PIR motion triggered manually`);
    addDebugLog('sensor', `PIR: Motion Triggered!`);
  };

  // Update PIR trigger mode (human/animal)
  const handlePIRModeChange = (mode: 'human' | 'animal') => {
    setPirTriggerMode(mode);

    if (!editingPIR) return;

    const pirEngine = getPIREngine();
    pirEngine.setTriggerMode(editingPIR, mode);

    // Update sensitivity based on mode preset
    const newSensitivity = mode === 'human' ? 70 : 85;
    setPirSensitivity(newSensitivity);
    pirEngine.setSensitivity(editingPIR, newSensitivity);

    // Update local state for persistence
    setPirValues(prev => ({
      ...prev,
      [editingPIR]: { motionLevel: pirMotionLevel, triggerMode: mode, sensitivity: newSensitivity }
    }));

    console.log(`🚶 PIR mode set to ${mode} (sensitivity: ${newSensitivity}%)`);
    addDebugLog('info', `PIR Mode: ${mode === 'human' ? '👤 Human' : '🐕 Animal'}`);
  };

  // Update PIR sensitivity
  const handlePIRSensitivityChange = (sensitivity: number) => {
    setPirSensitivity(sensitivity);

    if (!editingPIR) return;

    const pirEngine = getPIREngine();
    pirEngine.setSensitivity(editingPIR, sensitivity);

    // Update local state for persistence
    setPirValues(prev => ({
      ...prev,
      [editingPIR]: { motionLevel: pirMotionLevel, triggerMode: pirTriggerMode, sensitivity }
    }));

    console.log(`📊 PIR sensitivity set to ${sensitivity}%`);
  };

  // Close PIR editor
  const closePIREditor = () => {
    setEditingPIR(null);
  };

  // ═══════════════════════════════════════════════════════════════════
  // 💨 MQ-2 GAS SENSOR EDITING
  // ═══════════════════════════════════════════════════════════════════

  // Open MQ2 sensor editor
  const handleMQ2DoubleClick = (component: PlacedComponent) => {
    if (!component.id.toLowerCase().includes('mq2') && !component.id.toLowerCase().includes('mq-2')) return;

    setEditingMQ2(component.instanceId);

    // Get current values from MQ2 engine if available
    const mq2Engine = getMQ2Engine();
    const sensorState = mq2Engine.getSensorState(component.instanceId);

    if (sensorState) {
      setMQ2GasPPM(sensorState.gasPPM);
      setMQ2GasType(sensorState.gasType);
      setMQ2Threshold(sensorState.threshold);
    } else {
      // Use stored values or defaults
      const stored = mq2Values[component.instanceId];
      if (stored) {
        setMQ2GasPPM(stored.ppm);
        setMQ2GasType(stored.gasType);
        setMQ2Threshold(stored.threshold);
      } else {
        setMQ2GasPPM(0);           // Default: clean air
        setMQ2GasType('lpg');      // Default: LPG
        setMQ2Threshold(1000);     // Default: 1000 ppm
      }
    }

    toast.info(`Editing MQ-2 Gas Sensor`);
  };

  // Update MQ2 gas level (0-100,000 ppm)
  const handleMQ2GasPPMChange = (newPPM: number) => {
    setMQ2GasPPM(newPPM);

    if (!editingMQ2) return;

    const mq2Engine = getMQ2Engine();
    mq2Engine.setGasPPM(editingMQ2, newPPM);

    // ✅ CRITICAL: Directly push analog value to AVR8js emulator
    // This ensures analogRead() in the Arduino sketch gets the updated value
    const sensorState = mq2Engine.getSensorState(editingMQ2);
    if (sensorState && sensorState.pins.aout > 0) {
      // Push the calculated voltage to the emulator's ADC
      setBoardAnalogInput(sensorState.pins.aout, sensorState.analogVoltage);
      console.log(`💨 MQ2 → board input ${sensorState.pins.aout} = ${sensorState.analogVoltage.toFixed(2)}V (ADC: ${sensorState.adcValue})`);

      // Also push digital output if DOUT is connected
      if (sensorState.pins.dout > 0) {
        setBoardDigitalInput(sensorState.pins.dout, sensorState.digitalOutput);
      }
    }

    // Update local state for persistence
    setMQ2Values(prev => ({
      ...prev,
      [editingMQ2]: { ppm: newPPM, gasType: mq2GasType, threshold: mq2Threshold }
    }));

    // Get level description for logging
    const levelDesc = MQ2Engine.getGasLevelDescription(newPPM);
    console.log(`💨 MQ-2 gas level set to ${newPPM} ppm (${levelDesc})`);
    addDebugLog('sensor', `MQ-2: ${newPPM.toFixed(0)} ppm (${levelDesc})`);
  };

  // Update MQ2 gas type
  const handleMQ2GasTypeChange = (newGasType: GasType) => {
    setMQ2GasType(newGasType);

    if (!editingMQ2) return;

    const mq2Engine = getMQ2Engine();
    mq2Engine.setGasType(editingMQ2, newGasType);

    // Update local state for persistence
    setMQ2Values(prev => ({
      ...prev,
      [editingMQ2]: { ppm: mq2GasPPM, gasType: newGasType, threshold: mq2Threshold }
    }));

    const gasName = MQ2Engine.getGasTypeName(newGasType);
    console.log(`💨 MQ-2 gas type set to ${gasName}`);
    addDebugLog('info', `MQ-2 Gas Type: ${gasName}`);
  };

  // Update MQ2 digital threshold
  const handleMQ2ThresholdChange = (newThreshold: number) => {
    setMQ2Threshold(newThreshold);

    if (!editingMQ2) return;

    const mq2Engine = getMQ2Engine();
    mq2Engine.setThreshold(editingMQ2, newThreshold);

    // Update local state for persistence
    setMQ2Values(prev => ({
      ...prev,
      [editingMQ2]: { ppm: mq2GasPPM, gasType: mq2GasType, threshold: newThreshold }
    }));

    console.log(`💨 MQ-2 threshold set to ${newThreshold} ppm`);
  };

  // Close MQ2 editor
  const closeMQ2Editor = () => {
    setEditingMQ2(null);
  };

  // Update circuit state based on connections
  const updateCircuitState = () => {
    console.log("Updating circuit state based on connections");

    // Detect HC-SR04 Ultrasonic Sensors and simulate readings
    const ultrasonicSensors = placedComponents.filter(c =>
      c.id.toLowerCase().includes('hc-sr04') ||
      c.id.toLowerCase().includes('ultrasonic')
    );

    if (ultrasonicSensors.length > 0) {
      const ultrasonicEngine = getUltrasonicEngine();

      ultrasonicSensors.forEach(sensor => {
        // Simulate realistic distance with variation (10-50cm range)
        const baseDistance = 20 + Math.random() * 30; // 20-50cm
        const noise = (Math.random() - 0.5) * 5; // ±2.5cm noise
        const distance = Math.max(5, Math.min(200, baseDistance + noise));

        // Update engine distance
        ultrasonicEngine.setDistance(sensor.instanceId, distance);

        // Log to debug console
        console.log(`🔵 Logging distance: ${distance.toFixed(2)} cm`);  // DEBUG
        addDebugLog('sensor', 'HC-SR04 Distance', distance);
      });
    }

    // Find Arduino component
    const arduino = placedComponents.find((c) => c.id.includes("arduino"));
    if (!arduino) {
      toast.error("Arduino not found in circuit!");
      return;
    }

    // Get all connected components through wires
    const connections = new Map();

    // Build connection map
    wires.forEach((wire) => {
      const [startCompId] = wire.startPinId.split("-");
      const [endCompId] = wire.endPinId.split("-");

      if (!connections.has(startCompId)) {
        connections.set(startCompId, new Set());
      }
      if (!connections.has(endCompId)) {
        connections.set(endCompId, new Set());
      }

      connections.get(startCompId).add(endCompId);
      connections.get(endCompId).add(startCompId);
    });

    // Find LEDs connected to active Arduino pins
    const activePins = Object.keys(compiledCode.pinStates || {});
    const activeComponents = new Set();

    // Mark Arduino as active
    if (arduino) {
      activeComponents.add(arduino.instanceId);

      // Find components connected to active pins
      activePins.forEach((pin) => {
        const pinState = compiledCode.pinStates[pin];
        if (!pinState) return; // Skip inactive pins

        // Map digitalWrite pin numbers to Arduino pin IDs (8 -> d8, 9 -> d9, etc.)
        const mappedPinId = `d${pin}`;

        // Find wires connected to this pin
        wires.forEach((wire) => {
          const arduinoPinId = `${arduino.instanceId}-${mappedPinId}`;

          if (
            wire.startPinId === arduinoPinId ||
            wire.endPinId === arduinoPinId
          ) {
            // Get the other component
            const otherPinId =
              wire.startPinId === arduinoPinId
                ? wire.endPinId
                : wire.startPinId;
            const [otherCompId] = otherPinId.split("-");

            // Mark component as active
            activeComponents.add(otherCompId);

            // Recursively mark connected components
            const queue = [otherCompId];
            while (queue.length > 0) {
              const currentId = queue.shift();
              const connected = connections.get(currentId);

              if (connected) {
                connected.forEach((connId) => {
                  if (!activeComponents.has(connId)) {
                    activeComponents.add(connId);
                    queue.push(connId);
                  }
                });
              }
            }
          }
        });
      });
    }

    console.log("Active components:", Array.from(activeComponents));

    // Update component states
    setPlacedComponents((components) =>
      components.map((comp) => {
        if (comp.id.includes("led")) {
          const isActive = activeComponents.has(comp.instanceId);
          return {
            ...comp,
            props: {
              ...comp.props,
              isActive,
            },
          };
        }
        return comp;
      }),
    );

    // Force re-render
    setForceUpdate((prev) => prev + 1);
  };

  // Toggle the active board runtime.
  const toggleSimulation = async () => {
    if (isEsp32Target || isStm32Target) {
      const targetName = isStm32Target ? (activeStm32Profile?.name ?? "STM32") : "ESP32";
      if (isSimulating) {
        if (isStm32Target) stm32RuntimeRef.current?.stop();
        else esp32RuntimeRef.current?.stop();
        esp32RuntimeRef.current = null;
        stm32RuntimeRef.current = null;
        setIsSimulating(false);
        setIsCodeUploaded(false);
        setPlacedComponents((parts) => parts.map((part) =>
          part.id.includes("button") ? { ...part, props: { ...part.props, isPressed: false } } : part,
        ));
        addDebugLog("info", `${targetName} source runtime stopped.`);
        toast.info(`${targetName} simulation stopped.`);
        return;
      }
      if (esp32RunInProgress) return;
      if (!currentCode.trim()) {
        setActivePanel("code");
        toast.info(`Open the Code panel and add a sketch for ${targetName} before running the circuit.`);
        return;
      }
      setActivePanel("code");
      setEsp32RunRequestId((requestId) => requestId + 1);
      return;
    }

    console.log('🎮 toggleSimulation called, isCodeUploaded:', isCodeUploaded);
    if (!isSimulating) {
      // Just check if there's any code at all
      if (!isCodeUploaded) {
        console.log('❌ Cannot start simulation - code not uploaded');
        toast.error("⚠️ Please write and compile some code first!");
        addDebugLog('error', 'Cannot start simulation - no code uploaded');
        return;
      }

      setIsSimulating(true);
      toast.success("🚀 Simulation started!");
      addDebugLog('info', 'Simulation started');

      // Initialize ultrasonic engine
      const ultrasonicEngine = getUltrasonicEngine();

      registerUltrasonicComponents();

      // Register LCD components with engine
      registerLCDComponents();
      addDebugLog('info', 'LCD components registered with engine');

      // Register OLED components with engine (I2C displays)
      registerOLEDComponents();
      addDebugLog('info', 'OLED components registered with engine');

      // Register Seven-Segment displays with engine
      registerSevenSegmentComponents();
      addDebugLog('info', '7-Segment displays registered with engine');

      // Register DHT11 temperature/humidity sensors with engine
      registerDHT11Components();
      addDebugLog('info', 'DHT11 sensors registered with engine');

      // Register DHT22 (High Precision) temperature/humidity sensors with engine
      registerDHT22Components();
      addDebugLog('info', 'DHT22 (High Precision) sensors registered with engine');

      // Register PIR Motion Sensors with engine
      registerPIRSensors();
      addDebugLog('info', 'PIR Motion Sensors registered with engine');

      // Register MQ-2 Gas Sensors with engine
      registerMQ2Sensors();
      addDebugLog('info', 'MQ-2 Gas Sensors registered with engine');

      // Update LCD component props with compiled text (only when simulation starts)
      if (compiledCode?.hasLCD && compiledCode?.lcdText) {
        // 🔍 VALIDATE: Check if LiquidCrystal pins in code match actual wiring
        const validateLCDPinConfiguration = (): boolean => {
          if (!compiledCode?.code) return false;

          // Extract LiquidCrystal initialization from code
          const lcdInitRegex = /LiquidCrystal\s+lcd\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)?\s*\)/;
          const match = compiledCode.code.match(lcdInitRegex);

          if (!match) {
            console.error(`\n${'='.repeat(50)}`);
            console.error(`❌ LCD CODE ERROR`);
            console.error(`   No valid LiquidCrystal lcd(...) initialization found`);
            console.error(`   Expected: LiquidCrystal lcd(RS, EN, D4, D5, D6, D7);`);
            console.error('='.repeat(50) + '\n');
            toast.error('LCD Error: Missing LiquidCrystal lcd(...) initialization', { duration: 5000 });
            addDebugLog('error', 'LCD initialization not found in code');
            return false;
          }

          // Check if all 6 pins are provided
          if (!match[6]) {
            console.error(`\n${'='.repeat(50)}`);
            console.error(`❌ LCD CODE ERROR`);
            console.error(`   Incomplete LCD initialization - missing D7 pin`);
            console.error(`   Found: LiquidCrystal lcd(${match.slice(1, 6).filter(Boolean).join(', ')})`);
            console.error(`   Expected: LiquidCrystal lcd(RS, EN, D4, D5, D6, D7);`);
            console.error('='.repeat(50) + '\n');
            toast.error('LCD Error: Missing D7 pin in LiquidCrystal lcd(...)', { duration: 5000 });
            addDebugLog('error', 'Incomplete LCD pin configuration');
            return false;
          }

          const codePins = {
            rs: parseInt(match[1]),
            en: parseInt(match[2]),
            d4: parseInt(match[3]),
            d5: parseInt(match[4]),
            d6: parseInt(match[5]),
            d7: parseInt(match[6])
          };

          // Get actual wiring from components
          const lcdComponents = placedComponents.filter(c => c.id.includes('lcd'));

          for (const lcdComp of lcdComponents) {
            const lcdWires = wires.filter(wire =>
              wire.startPinId.startsWith(lcdComp.instanceId) ||
              wire.endPinId.startsWith(lcdComp.instanceId)
            );

            const actualPins: Record<string, number> = {};
            lcdWires.forEach(wire => {
              const lcdPinId = wire.startPinId.startsWith(lcdComp.instanceId)
                ? wire.startPinId
                : wire.endPinId;
              const lcdPinName = lcdPinId.split("-").pop();

              const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);
              if (!arduinoPinId) return;

              const arduinoPinStr = extractArduinoPinNumber(arduinoPinId);
              const arduinoPinNum = parseInt(arduinoPinStr, 10);

              if (lcdPinName && !isNaN(arduinoPinNum)) {
                actualPins[lcdPinName] = arduinoPinNum;
              }
            });

            // Compare code pins with actual wiring
            const pinNames = ['rs', 'en', 'd4', 'd5', 'd6', 'd7'];
            const mismatches = [];

            for (const pinName of pinNames) {
              const wireName = pinName === 'en' ? 'e' : pinName;
              const codePin = codePins[pinName as keyof typeof codePins];
              const actualPin = actualPins[wireName];

              if (actualPin && codePin !== actualPin) {
                mismatches.push(`${pinName.toUpperCase()}: code says D${codePin}, wired to D${actualPin}`);
              }
            }

            if (mismatches.length > 0) {
              console.error(`\n${'='.repeat(50)}`);
              console.error(`❌ LCD PIN MISMATCH!`);
              console.error(`   Your code doesn't match your wiring:`);
              mismatches.forEach(msg => console.error(`   • ${msg}`));
              console.error(`\n   Code says: LiquidCrystal lcd(${Object.values(codePins).join(', ')})`);
              console.error(`   But circuit has different wiring!`);
              console.error(`\n   Fix: Update your code to match the wiring`);
              console.error('='.repeat(50) + '\n');

              toast.error('LCD Error: Pin mismatch! Code doesn\'t match wiring', { duration: 5000 });
              addDebugLog('error', `LCD pin mismatch: ${mismatches.join(', ')}`);
              return false;
            }
          }

          console.log('✅ LCD pin configuration validated - code matches wiring');
          return true;
        };

        // Validate before displaying LCD text
        if (!validateLCDPinConfiguration()) {
          console.log('📺 LCD validation failed - text will not be displayed');
          // Don't update LCD props
        } else {
          // Validation passed - update LCD props to display text
          setPlacedComponents((components) =>
            components.map((comp) => {
              if (comp.id.includes('lcd')) {
                return {
                  ...comp,
                  props: {
                    ...comp.props,
                    lcdText: compiledCode?.lcdText, // Display LCD text from uploaded code
                  },
                };
              }
              return comp;
            })
          );
          console.log('📺 LCD text displayed in simulation:', compiledCode?.lcdText);
        }
      }

      // Update circuit state immediately
      updateCircuitState();

      // Use ACTUAL delay from compiled code - get the first delay value
      const actualDelay =
        compiledCode.delays && compiledCode.delays.length > 0
          ? compiledCode.delays[0]
          : compiledCode.delayMs || 500;

      console.log(
        `🚀 Starting REAL-TIME simulation with delay ${actualDelay}ms`,
      );
      console.log(`📋 All delays found in code:`, compiledCode.delays);

      // REAL-TIME BLINKING SYSTEM - Uses actual Arduino delay() values
      if (avr8jsEmulator) return;
      const interval = setInterval(() => {
        // Update circuit state and sensor readings every cycle
        updateCircuitState();

        if (compiledCode.hasBlinking) {
          const newBlinkState: Record<string, boolean> = {};

          // UNIVERSAL: Handle ALL pins (0-13) automatically
          for (let pin = 0; pin <= 13; pin++) {
            const pinStr = pin.toString();

            // Check direct pin usage
            let pinIsUsed =
              compiledCode.code &&
              (compiledCode.code.includes(`pinMode(${pin},`) ||
                compiledCode.code.includes(`digitalWrite(${pin},`) ||
                compiledCode.code.includes(`analogWrite(${pin},`));

            // Also check variable usage
            if (!pinIsUsed && compiledCode.pinVariableMap) {
              const varsForPin = Object.entries(compiledCode.pinVariableMap)
                .filter(([_, pinNum]) => pinNum === pinStr)
                .map(([varName]) => varName);

              for (const varName of varsForPin) {
                if (compiledCode.code &&
                  (compiledCode.code.includes(`pinMode(${varName},`) ||
                    compiledCode.code.includes(`digitalWrite(${varName},`) ||
                    compiledCode.code.includes(`analogWrite(${varName},`))) {
                  pinIsUsed = true;
                  break;
                }
              }
            }

            if (pinIsUsed) {
              // Alternate the state for realistic blinking with actual timing
              newBlinkState[pinStr] = !currentBlinkState[pinStr];

              console.log(
                `⚡ Pin ${pin}: ${newBlinkState[pinStr] ? "HIGH" : "LOW"} (${actualDelay}ms timing)`,
              );

              // 🔢 Route pin changes to Seven-Segment engine
              getSevenSegmentEngine().onPinChange(pin, newBlinkState[pinStr] ? 1 : 0);
            }
          }

          setCurrentBlinkState(newBlinkState);
        }

        // 🔢 Also update seven-segment from compiledCode.pinStates (for AVR8js mode)
        if (compiledCode.pinStates) {
          const sevenSegEngine = getSevenSegmentEngine();
          for (const [pinStr, value] of Object.entries(compiledCode.pinStates)) {
            const pin = parseInt(pinStr);
            if (!isNaN(pin)) {
              sevenSegEngine.onPinChange(pin, value as 0 | 1);
            }
          }
        }

        updateCircuitState();
        setForceUpdate((prev) => prev + 1);
      }, actualDelay);

      setBlinkInterval(interval);
    } else {
      // Stop simulation
      setIsSimulating(false);
      toast.info("⏸️ Simulation stopped");
      addDebugLog('info', 'Simulation stopped');

      // Clear interval and reset blink state
      if (blinkInterval !== null) {
        window.clearInterval(blinkInterval);
        setBlinkInterval(null);
      }

      // Reset blinking states
      setCurrentBlinkState({});

      // Clear LCD display when simulation stops
      setPlacedComponents((components) =>
        components.map((comp) => {
          if (comp.id.includes('lcd')) {
            return {
              ...comp,
              props: {
                ...comp.props,
                lcdText: undefined, // Clear LCD text
              },
            };
          }
          return comp;
        })
      );
      console.log('📺 LCD display cleared');
    }
  };

  // Auto-fix pin mismatch in code
  const fixPinInCode = (oldPin: string, newPin: string) => {
    console.log(`🔧 Auto-fixing code: Replacing pin ${oldPin} with pin ${newPin}`);

    let updatedCode = currentCode;

    // ENHANCED: First, check if there's a variable declaration like "int led = 7;"
    const variableDeclarationRegex = new RegExp(
      `(int|const\\s+int|#define)\\s+(\\w+)\\s*=\\s*${oldPin}\\s*;`,
      'g'
    );

    const varMatch = variableDeclarationRegex.exec(updatedCode);
    if (varMatch) {
      const variableName = varMatch[2];
      console.log(`🔍 Found variable declaration: ${varMatch[0]}`);
      console.log(`   Variable name: ${variableName}, old value: ${oldPin}, new value: ${newPin}`);

      // Replace the variable value
      updatedCode = updatedCode.replace(
        new RegExp(`(${varMatch[1]}\\s+${variableName}\\s*=\\s*)${oldPin}(\\s*;)`, 'g'),
        `$1${newPin}$2`
      );

      console.log(`✅ Updated variable declaration to use pin ${newPin}`);
    } else {
      // No variable found, replace direct pin usage
      console.log(`🔍 No variable declaration found, replacing direct pin usage`);

      // Replace all occurrences of the old pin with the new pin
      // Handle pinMode, digitalWrite, digitalRead, analogWrite, analogRead
      const patterns = [
        new RegExp(`pinMode\\(\\s*${oldPin}\\s*,`, 'g'),
        new RegExp(`digitalWrite\\(\\s*${oldPin}\\s*,`, 'g'),
        new RegExp(`digitalRead\\(\\s*${oldPin}\\s*\\)`, 'g'),
        new RegExp(`analogWrite\\(\\s*${oldPin}\\s*,`, 'g'),
        new RegExp(`analogRead\\(\\s*${oldPin}\\s*\\)`, 'g'),
      ];

      const replacements = [
        `pinMode(${newPin},`,
        `digitalWrite(${newPin},`,
        `digitalRead(${newPin})`,
        `analogWrite(${newPin},`,
        `analogRead(${newPin})`,
      ];

      patterns.forEach((pattern, index) => {
        updatedCode = updatedCode.replace(pattern, replacements[index]);
      });
    }

    // Update the code editor
    setCurrentCode(updatedCode);

    // Re-compile the code
    setTimeout(() => {
      executeCode(updatedCode);
      toast.success(`✅ Code fixed! Pin ${oldPin} → Pin ${newPin}`, { duration: 3000 });
    }, 100);
  };

  // ═══════════════════════════════════════════════════════════════════
  // 🚀 COMPILER MODE - Real AVR Compilation and Emulation
  // ═══════════════════════════════════════════════════════════════════

  /**
   * Executes Arduino code using real compilation and AVR emulation
   */
  const executeCodeWithCompiler = async (code: string, run: boolean): Promise<boolean> => {
    setCompilerOutput("");
    setSimulationScreenshot(null);
    const isEsp32Target = placedComponents.some((part) => part.id === "esp32-devkit-v1");
    const selectedStm32Board = findStm32Board(placedComponents);
    const stm32Profile = getStm32BoardProfile(selectedStm32Board?.id);
    const isStm32Target = Boolean(stm32Profile);
    const targetBoard = stm32Profile?.fqbn ?? (isEsp32Target ? "esp32:esp32:esp32" : "arduino:avr:uno");
    if (isEsp32Target || isStm32Target) {
      esp32RuntimeRef.current?.stop();
      stm32RuntimeRef.current?.stop();
      esp32RuntimeRef.current = null;
      stm32RuntimeRef.current = null;
      setIsSimulating(false);
      setIsCodeUploaded(false);
    }
    try {
      let codeToCompile = code;
      if (isStm32Target && isStm32CubeHalSketch(code)) {
        const compatibleLcdSketch = selectedStm32Board
          ? createWiredStm32LcdSketch(selectedStm32Board, placedComponents, wires)
          : undefined;
        if (!compatibleLcdSketch) {
          const message = "This sketch uses STM32Cube HAL (main.h / HAL_I2C), but the selected target is STM32duino Arduino. The current circuit does not have a complete direct-wired 16x2 LCD pin map to convert safely. Use STM32duino C++ for this target, or generate a new LCD design so its code matches the circuit.";
          setCompilerOutput(message);
          addDebugLog("error", message);
          toast.error(message, { duration: 10000 });
          setIsCodeUploaded(false);
          return false;
        }
        codeToCompile = compatibleLcdSketch;
        setCurrentCode(compatibleLcdSketch);
        setCompiledCode({});
        addDebugLog("warning", "Converted the incompatible STM32Cube HAL/I2C sketch into STM32duino code that matches the wired parallel LCD pins.");
        toast.info("Replaced the HAL/I2C sketch with STM32duino code matching the wired parallel LCD.", { duration: 7000 });
      }
      console.log('⚙️ --- COMPILATION START ---');
      const targetName = stm32Profile?.name ?? (isEsp32Target ? "ESP32 DevKit V1" : "Arduino UNO");
      console.log('📋 Using:', isStm32Target ? 'STM32duino Arduino core' : isEsp32Target ? 'ESP32 Arduino core' : useAVR8js ? 'AVR8.js (Real AVR Emulation)' : 'Custom Emulator');
      addDebugLog('info', `Compiling for ${targetName} with Arduino CLI...`);

      console.log('🌐 Fetching from backend: http://localhost:3001/api/compile');
      const response = await fetch('http://localhost:3001/api/compile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: codeToCompile, board: targetBoard })
      });

      console.log('📡 Backend response status:', response.status, response.statusText);
      console.log('📡 Response OK:', response.ok);
      console.log('📡 Response headers:', Object.fromEntries(response.headers.entries()));
      console.log('📡 About to parse JSON...');

      const result = await response.json();
      console.log('📦 Backend result:', result);
      console.log('📦 Result keys:', Object.keys(result));
      console.log('📦 result.success:', result.success, 'Type:', typeof result.success);
      console.log('📦 result.errors:', result.errors);
      console.log('📦 result.binaryData length:', result.binaryData?.length);

      if (!result.success) {
        console.error('❌ Compilation failed:', result.errors);
        console.error('❌ Full result object:', JSON.stringify(result, null, 2));

        // Show detailed error message to user
        const errorMsg = (Array.isArray(result.errors) ? result.errors.join('\n') : result.errors)
          || result.error
          || 'Unknown compilation error';
        setCompilerOutput(errorMsg);
        addDebugLog('error', `Compilation failed: ${errorMsg}`);

        // Show toast with actual error
        toast.error(`Compilation failed! ${errorMsg.substring(0, 100)}${errorMsg.length > 100 ? '...' : ''}`, {
          duration: 10000  // Show for 10 seconds
        });

        setIsCodeUploaded(false);
        return false; // ✅ Return false on failure
      }

      console.log('✅ Compilation successful!');
      addDebugLog('info', 'Compilation successful!');

      if (isStm32Target && !run) {
        const firmwareSize = Number(result.metadata?.firmwareSize) || 0;
        const firmwareFormat = result.firmwareFormat || "STM32 firmware image";
        const buildSummary = `${targetName} firmware compiled${firmwareSize ? ` (${Math.ceil(firmwareSize / 1024)} KB ${firmwareFormat})` : ` (${firmwareFormat})`}.`;
        setCompiledCode({ code: codeToCompile, pinStates: {} });
        setDynamicPinStates({});
        setCompilerOutput(buildSummary);
        setIsCodeUploaded(false);
        setIsSimulating(false);
        addDebugLog('success', buildSummary);
        toast.success('STM32 firmware compiled successfully.');
        return true;
      }

      if (isEsp32Target || isStm32Target) {
        const firmwareSize = result.metadata?.firmwareSize;
        const pinVariableMap = Object.fromEntries(
          [
            ...[...codeToCompile.matchAll(/(?:const\s+)?(?:int|long|short|byte|uint8_t|uint16_t|uint32_t)\s+(\w+)\s*=\s*(\d+)/g)],
            ...[...codeToCompile.matchAll(/^\s*#define\s+(\w+)\s+(\d+)\s*$/gm)],
          ]
            .map((match) => [match[1], match[2]]),
        ) as Record<string, string>;
        const runtimeBoardName = stm32Profile?.name ?? "ESP32";
        const buildSummary = runtimeBoardName + " firmware compiled" + (firmwareSize ? " (" + Math.ceil(firmwareSize / 1024) + " KB)" : ".");
        setCompiledCode({ code: codeToCompile, pinStates: {}, pinVariableMap });
        setDynamicPinStates({});
        setCompilerOutput(buildSummary);
        addDebugLog('success', buildSummary);

        if (!run) {
          setIsCodeUploaded(false);
          setIsSimulating(false);
          toast.success(runtimeBoardName + ' firmware compiled successfully.');
          return true;
        }

        esp32RuntimeRef.current?.stop();
        stm32RuntimeRef.current?.stop();
        const runtime = isStm32Target && stm32Profile
          ? new Stm32SketchRuntime(stm32Profile)
          : new Esp32SketchRuntime();
        if (isStm32Target) stm32RuntimeRef.current = runtime as Stm32SketchRuntime;
        else esp32RuntimeRef.current = runtime as Esp32SketchRuntime;
        setIsCodeUploaded(true);
        setIsSimulating(true);
        addDebugLog('info', `Starting the built-in ${runtimeBoardName} source runtime (GPIO, delay, and Serial subset).`);
        registerLCDComponents();
        registerOLEDComponents();
        registerUltrasonicComponents();
        registerTurbidityProbes();
        registerServoComponents();
        registerSevenSegmentComponents();
        registerDHT11Components();
        registerDHT22Components();
        registerPIRSensors();
        registerMQ2Sensors();
        try {
          await runtime.start(codeToCompile, {
            onGPIO: (pin, high) => {
              const level = high ? 1 : 0;
              setDynamicPinStates((previous) => previous[String(pin)] === high
                ? previous
                : { ...previous, [String(pin)]: high });
              setCompiledCode((previous) => ({
                ...previous,
                pinStates: { ...previous.pinStates, [String(pin)]: level },
              }));
              updateTrafficSignalPin(pin, level);
              const timestampMicros = Math.round(performance.now() * 1000);
              getLCDEngine().onPinChange(pin, level, timestampMicros);
              getOLEDEngine().onPinChange(pin, level);
              getUltrasonicEngine().onPinChange(pin, level, timestampMicros);
              getTurbidityEngine().onPinChange(pin, level, timestampMicros);
              getDHT11Engine((sensorPin, sensorLevel) => runtime.setDigitalInput(sensorPin, sensorLevel === 1))
                .onPinChange(pin, level, timestampMicros);
              getDHT22Engine((sensorPin, sensorLevel) => runtime.setDigitalInput(sensorPin, sensorLevel === 1));
              getServoEngine().onPinChange(pin, level, timestampMicros);
              getSevenSegmentEngine().onPinChange(pin, level);
              setForceUpdate((previous) => previous + 1);
            },
            onOutput: (text) => addDebugLog("serial", text.replace(/\n$/, "")),
            onLCD: (_objectName, method, args) => {
              const lcdEngine = getLCDEngine();
              const displays = placedComponents.filter((part) => part.id.includes("lcd") && !part.id.includes("oled"));
              displays.forEach((display) => {
                if (!lcdEngine.getDisplayBuffer(display.instanceId)) {
                  lcdEngine.registerLCD(display.instanceId, { rs: -1, en: -2, d4: -3, d5: -4, d6: -5, d7: -6 });
                }

                if (method === "setcursor") {
                  lcdEngine.setCursor(display.instanceId, Number(args[0] ?? 0), Number(args[1] ?? 0));
                } else if (method === "print" || method === "println") {
                  lcdEngine.printText(display.instanceId, String(args[0] ?? ""));
                  if (method === "println") {
                    const buffer = lcdEngine.getDisplayBuffer(display.instanceId);
                    lcdEngine.setCursor(display.instanceId, 0, ((buffer?.cursorRow ?? 0) + 1) % 2);
                  }
                } else if (method === "clear") {
                  lcdEngine.clearDisplay(display.instanceId);
                } else if (method === "home") {
                  lcdEngine.setCursor(display.instanceId, 0, 0);
                } else if (method === "init" || method === "begin") {
                  lcdEngine.clearDisplay(display.instanceId);
                }
              });
              setForceUpdate((previous) => previous + 1);
            },
            onError: (error) => {
              runtime.stop();
              if (esp32RuntimeRef.current === runtime) esp32RuntimeRef.current = null;
              if (stm32RuntimeRef.current === runtime) stm32RuntimeRef.current = null;
              setIsSimulating(false);
              setIsCodeUploaded(false);
              setCompilerOutput(error.message);
              addDebugLog('error', error.message);
              toast.error(error.message, { duration: 9000 });
            },
          }, isStm32Target ? getStm32ButtonPins(placedComponents, wires) : getEsp32ButtonPins(placedComponents, wires));
        } catch (error) {
          runtime.stop();
          if (esp32RuntimeRef.current === runtime) esp32RuntimeRef.current = null;
          if (stm32RuntimeRef.current === runtime) stm32RuntimeRef.current = null;
          setIsSimulating(false);
          setIsCodeUploaded(false);
          const message = error instanceof Error ? error.message : String(error);
          setCompilerOutput(message);
          addDebugLog('error', message);
          toast.error(message, { duration: 9000 });
          return false;
        }

        const runSummary = runtimeBoardName + " sketch compiled and source-level simulation is running" +
          (firmwareSize ? " (" + Math.ceil(firmwareSize / 1024) + " KB firmware)." : ".");
        setCompilerOutput(runSummary);
        addDebugLog('success', runSummary);
        toast.success(runtimeBoardName + ' sketch simulation started.');
        return true;
      }
      // Create Hardware Abstraction Layer
      let activeClock: AVR8jsWrapper | undefined;
      const hal = new HardwareAbstractionLayer();
      hal.onPinChange((pin: number, value: 0 | 1) => {
        console.log(`🔌 HAL PIN CHANGE: Pin ${pin} = ${value ? 'HIGH' : 'LOW'}`);
        updateTrafficSignalPin(pin, value);
        setCompiledCode(prev => ({
          ...prev,
          pinStates: { ...prev.pinStates, [pin.toString()]: value }
        }));
        getLCDEngine().onPinChange(pin, value, Date.now());
        getOLEDEngine().onPinChange(pin, value);
        getUltrasonicEngine().onPinChange(pin, value, Date.now());
        getTurbidityEngine().onPinChange(pin, value, Date.now());
        getDHT11Engine((sensorPin, sensorLevel) => avr8jsEmulator?.setExternalPin(sensorPin, sensorLevel ? 1 : 0))
          .onPinChange(pin, value, activeClock ? activeClock.getState().cycles / 16 : getSimulationClock().getMicros());
        getServoEngine().onPinChange(pin, value, activeClock ? activeClock.getState().cycles / 16 : getSimulationClock().getMicros());
        getSevenSegmentEngine().onPinChange(pin, value);  // 🔢 Route to 7-segment displays
        // ✅ REMOVED: updateServoAngle() - now called in animation loop at 60fps
        setForceUpdate(prev => prev + 1);
      });

      // ✅ FIX: Register all components with their engines BEFORE starting emulator
      console.log('📡 Registering components with engines...');
      registerLCDComponents();
      registerOLEDComponents();
      registerUltrasonicComponents();
      registerTurbidityProbes();
      registerServoComponents();
      registerSevenSegmentComponents();  // 🔢 Register 7-segment displays
      registerMQ2Sensors();  // 💨 Register MQ-2 gas sensors
      console.log('✅ Component registration complete');

      if (useAVR8js) {
        // ⚡ CLEANUP: Stop and dispose old emulator before creating new one
        if (avr8jsEmulator) {
          console.log('🧹 Cleaning up previous AVR8.js emulator...');
          stopAVR8jsLoop();  // Stop the interval loop
          avr8jsEmulator.dispose();  // Dispose of old instance
          await new Promise(resolve => setTimeout(resolve, 100)); // Wait for cleanup
        }

        // Use AVR8.js for accurate emulation
        console.log('🎮 Initializing AVR8.js emulator...');
        addDebugLog('info', 'Initializing AVR8.js emulator...');

        let emulator;
        try {
          activeClock = emulator = new AVR8jsWrapper(hal);
          console.log('✅ AVR8jsWrapper constructor completed successfully');
        } catch (error) {
          console.error('❌ AVR8jsWrapper constructor FAILED:', error);
          throw error;
        }

        console.log('📦 Loading HEX with', result.binaryData?.length || 0, 'segments...');
        addDebugLog('info', `Loading ${result.binaryData?.length || 0} HEX segments...`);
        console.log('🔍 First segment sample:', result.binaryData?.[0]);
        console.log('🔍 First segment data type:', Array.isArray(result.binaryData?.[0]?.data) ? 'Array' : typeof result.binaryData?.[0]?.data);
        console.log('🔍 First segment data length:', result.binaryData?.[0]?.data?.length);
        emulator.loadHex(result.binaryData as HexSegment[]);

        // ✅ PARSE SERVO ANGLES FROM CODE
        // Supports two patterns:
        //   1. Static: myServo.write(90)  → extracts 90
        //   2. Sweep:  for(int pos=0; pos<=180; pos++) { myServo.write(pos); delay(15); }
        //              → generates [0, 1, 2, ..., 180] with 15ms delay per step
        let servoAngles: number[] = [];
        let servoDelays: number[] = [];

        // --- Pattern 1: Detect FOR-LOOP SWEEP patterns ---
        // Matches: for(int pos = START; pos <= END; pos++) { ...servo.write(pos)... delay(DELAY)... }
        // Also handles: pos >= END; pos-- (reverse sweep)
        const sweepForwardRegex = /for\s*\(\s*(?:int\s+)?(\w+)\s*=\s*(\d+)\s*;\s*\1\s*<=\s*(\d+)\s*;\s*\1\s*\+\+\s*\)\s*\{[^}]*(?:servo|myservo|myServo)\s*\.\s*write\s*\(\s*\1\s*\)[^}]*delay\s*\(\s*(\d+)\s*\)[^}]*\}/gi;
        const sweepReverseRegex = /for\s*\(\s*(?:int\s+)?(\w+)\s*=\s*(\d+)\s*;\s*\1\s*>=\s*(\d+)\s*;\s*\1\s*--\s*\)\s*\{[^}]*(?:servo|myservo|myServo)\s*\.\s*write\s*\(\s*\1\s*\)[^}]*delay\s*\(\s*(\d+)\s*\)[^}]*\}/gi;

        let sweepMatch;
        const sweeps: Array<{ from: number; to: number; delay: number }> = [];

        // Find forward sweeps: for(pos=0; pos<=180; pos++)
        while ((sweepMatch = sweepForwardRegex.exec(code)) !== null) {
          const from = parseInt(sweepMatch[2]);
          const to = parseInt(sweepMatch[3]);
          const del = parseInt(sweepMatch[4]);
          if (from >= 0 && to <= 180 && del > 0) {
            sweeps.push({ from, to, delay: del });
            console.log(`🔄 SWEEP DETECTED: ${from}° → ${to}° (step +1, delay ${del}ms)`);
          }
        }

        // Find reverse sweeps: for(pos=180; pos>=0; pos--)
        while ((sweepMatch = sweepReverseRegex.exec(code)) !== null) {
          const from = parseInt(sweepMatch[2]);
          const to = parseInt(sweepMatch[3]);
          const del = parseInt(sweepMatch[4]);
          if (from <= 180 && to >= 0 && del > 0) {
            sweeps.push({ from, to, delay: del });
            console.log(`🔄 SWEEP DETECTED: ${from}° → ${to}° (step -1, delay ${del}ms)`);
          }
        }

        if (sweeps.length > 0) {
          // Generate all intermediate angles from sweep patterns
          for (const sweep of sweeps) {
            if (sweep.from <= sweep.to) {
              // Forward sweep: 0 → 180
              for (let pos = sweep.from; pos <= sweep.to; pos++) {
                servoAngles.push(pos);
                servoDelays.push(sweep.delay);
              }
            } else {
              // Reverse sweep: 180 → 0
              for (let pos = sweep.from; pos >= sweep.to; pos--) {
                servoAngles.push(pos);
                servoDelays.push(sweep.delay);
              }
            }
          }
          console.log(`🎯 SWEEP ANGLES GENERATED: ${servoAngles.length} positions (${servoAngles[0]}° → ${servoAngles[servoAngles.length - 1]}°)`);
          console.log(`⏱️ SWEEP DELAY: ${servoDelays[0]}ms per step`);
        } else {
          // --- Pattern 2: Static myServo.write(NUMBER) values ---
          const servoWriteRegex = /(?:servo|myservo|myServo)\s*\.\s*write\s*\(\s*(\d+)\s*\)/gi;
          let servoMatch;
          while ((servoMatch = servoWriteRegex.exec(code)) !== null) {
            const angle = parseInt(servoMatch[1]);
            if (angle >= 0 && angle <= 180) {
              servoAngles.push(angle);
            }
          }

          // Parse delay() values for static angle timing
          const delayRegex = /delay\s*\(\s*(\d+)\s*\)/gi;
          let delayMatch;
          while ((delayMatch = delayRegex.exec(code)) !== null) {
            const delayMs = parseInt(delayMatch[1]);
            if (delayMs > 0) {
              servoDelays.push(delayMs);
            }
          }
        }

        if (servoAngles.length > 0) {
          console.log(`🎯 SERVO: ${servoAngles.length} angle(s) ready for animation`);
          emulator.setServoAngles(servoAngles);
        } else {
          console.log('ℹ️ No servo angles found in code - using default sweep');
        }

        if (servoDelays.length > 0) {
          console.log(`⏱️ SERVO: ${servoDelays.length} delay(s) set`);
          emulator.setServoDelays(servoDelays);
        } else {
          console.log('ℹ️ No delay() calls found - using default 1 second delay');
        }

        // ✅ FIX 3: CRITICAL - Reset displays BEFORE starting AVR!
        // lcd.begin() and oled.begin() happen in setup() - if we reset after, commands are lost
        console.log('📺 Resetting LCD and OLED engines BEFORE AVR starts...');
        getLCDEngine().resetAll();
        getOLEDEngine().resetAll();

        console.log('▶️ Starting AVR8.js CPU...');
        addDebugLog('info', 'Starting AVR8.js CPU...');

        // ✅ FIX #4: Reset displays before starting emulator for clean state
        console.log('📺 Resetting LCD and OLED engines...');
        getLCDEngine().resetAll();
        getOLEDEngine().resetAll();

        setAvr8jsEmulator(emulator);

        // ✅ Wait for emulator to be fully initialized before starting loop
        console.log('⏳ Waiting for emulator to initialize...');
        toast.info('⏳ Initializing emulator...');
        await new Promise(resolve => setTimeout(resolve, 200)); // Small delay for initialization

        toast.success('✅ Code compiled with AVR8.js!');
        addDebugLog('info', 'AVR8.js emulator ready!');
        console.log('🎮 Setting isCodeUploaded to TRUE');
        setIsCodeUploaded(true);

        console.log('🔄 Starting AVR8.js execution loop...');
        addDebugLog('info', 'Starting execution loop...');
        setCompiledCode({code,pinStates:{}});
        setCurrentBlinkState({});
        setDynamicPinStates({});
        setIsSimulating(run);
        console.log('✅ --- COMPILATION COMPLETE ---');
        return true; // ✅ Return true on success
      } else {
        // ⚡ CLEANUP: Stop old custom emulator too
        if (avrEmulator) {
          console.log('🧹 Cleaning up previous custom emulator...');
          stopEmulatorLoop();
          // Custom emulator doesn't have dispose yet, but stop is called
        }

        // Use custom emulator (fallback)
        console.log('🔧 Initializing custom AVR emulator...');
        const emulator = new AVREmulator(hal);
        emulator.loadHex(result.binaryData as HexSegment[]);
        setAvrEmulator(emulator);

        // ✅ FIX #4: Reset displays before starting emulator for clean state
        console.log('📺 Resetting LCD and OLED engines...');
        getLCDEngine().resetAll();
        getOLEDEngine().resetAll();

        toast.success('✅ Code compiled with custom emulator!');
        console.log('🎮 Setting isCodeUploaded to TRUE');
        setIsCodeUploaded(true);
        if (run) startEmulatorLoop(emulator);
        return true; // ✅ Return true on success
      }

    } catch (error: any) {
      console.error('💥 Compiler error caught:', error);
      console.error('💥 Error name:', error.name);
      console.error('💥 Error message:', error.message);
      console.error('💥 Error stack:', error.stack);

      const errorMessage = error?.name === 'TimeoutError' || error?.name === 'AbortError'
        ? 'ESP32 build timed out. Check that the local compiler backend and Arduino CLI are responding.'
        : error?.message === 'Failed to fetch'
          ? 'Could not reach the local compiler backend at http://localhost:3001. Start or restart the backend and try again.'
          : error?.message || String(error);
      setCompilerOutput(errorMessage);
      addDebugLog('error', errorMessage);
      toast.error(errorMessage, { duration: 10000 });
      setIsCodeUploaded(false);
      return false; // ✅ Return false on error
    }
  };

  // Add this function after executeCodeWithCompiler (around line 1890)
  // This function chooses between real and simple compilation modes
  /**
   * Unified upload handler - chooses between compiler modes
   */
  const handleUploadCode = async (code: string, run = true): Promise<boolean> => {
    // Use real Arduino CLI + AVR8.js compilation with improved loop detection
    console.log('📤 Using AVR8.js compiler mode (with infinite loop detection)');
    if (run) resetTrafficSignalState();
    if (isSimulating) toggleSimulation();
    setIsCodeUploaded(false);
    return await executeCodeWithCompiler(code, run);
  };
  runProjectRef.current = (code) => {
    setCurrentCode(code);
    setCompilerOutput("");
    void handleUploadCode(code, true);
  };
  useEffect(() => {
    const runCircuit = (event: Event) => {
      const detail = (event as CustomEvent<{ code?: string }>).detail;
      const code = detail?.code ?? currentCode;
      if (!code.trim()) {
        toast.error("There is no sketch to run yet. Add code in the circuit workspace.");
        return;
      }
      runProjectRef.current(code);
    };
    window.addEventListener("arduino-lab:run-circuit", runCircuit);
    return () => window.removeEventListener("arduino-lab:run-circuit", runCircuit);
  }, []);
  const startEmulatorLoop = (emulator: AVREmulator) => {
    if (emulatorIntervalRef.current) clearInterval(emulatorIntervalRef.current);
    setEmulatorRunning(true);
    emulatorIntervalRef.current = window.setInterval(() => {
      if (emulator && !emulator.halted) {
        const executed = emulator.run(1000);
        if (executed === 0) stopEmulatorLoop();
      }
    }, 16);
  };

  const stopEmulatorLoop = () => {
    if (emulatorIntervalRef.current) {
      clearInterval(emulatorIntervalRef.current);
      emulatorIntervalRef.current = null;
    }
    setEmulatorRunning(false);
  };

  // ✅ FIXED: AVR8.js emulator loop with REAL-TIME SYNCHRONIZATION
  // Makes delay(2000) take exactly 2 real seconds!
  useEffect(() => {
    const cpu = avr8jsEmulator;
    if (!cpu || !isSimulating || !isCodeUploaded) return;
    cpu.start();
    setEmulatorRunning(true);
    let previous = performance.now();
    let target = cpu.getState().cycles;
    let frame: number;
    const tick = (now:number) => {
      // Freeze long background gaps instead of replaying missed flashes in a burst.
      target += Math.max(0,Math.min(now-previous,50))*16000;
      previous=now;
      try { cpu.advanceTo(target); }
      catch (error) {
        console.error(error);
        setIsSimulating(false);
        toast.error("Firmware execution stopped.");
        return;
      }
      frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return () => {cancelAnimationFrame(frame); cpu.stop(); setEmulatorRunning(false);};
  },[avr8jsEmulator,isSimulating,isCodeUploaded]);

  const stopAVR8jsLoop = () => {
    if (avr8jsEmulator) {
      avr8jsEmulator.stop();
    }
    if (emulatorIntervalRef.current) {
      clearInterval(emulatorIntervalRef.current);
      emulatorIntervalRef.current = null;
    }
    setEmulatorRunning(false);
  };

  useEffect(() => {
    return () => {
      if (emulatorIntervalRef.current) clearInterval(emulatorIntervalRef.current);
    };
  }, []);

  // Enhanced Arduino compiler - supports all components and functions
  const executeCode = (code: string) => {
    try {
      console.log("Compiling Arduino code...");

      // Basic validation
      const codeLines = code
        .trim()
        .split("\n")
        .filter((line) => line.trim().length > 0);

      if (codeLines.length === 0) {
        toast.error("❌ Please write some code first!");
        setIsCodeUploaded(false);
        return;
      }

      // Syntax check
      const openBrackets = (code.match(/\{/g) || []).length;
      const closeBrackets = (code.match(/\}/g) || []).length;
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;

      if (openBrackets !== closeBrackets) {
        toast.error(`❌ Syntax Error: Mismatched brackets { }`);
        setIsCodeUploaded(false);
        return;
      }

      if (openParens !== closeParens) {
        toast.error(`❌ Syntax Error: Mismatched parentheses ( )`);
        setIsCodeUploaded(false);
        return;
      }

      // Enhanced parsing for all Arduino functions
      const pinModes: Record<string, string> = {};
      const pinStates: Record<string, number> = {};
      const analogValues: Record<string, number> = {};
      const servoPositions: Record<string, number> = {};
      const serialOutput: string[] = [];
      const pinVariableMap: Record<string, string> = {}; // Map variable names to pin numbers

      // ═══════════════════════════════════════════════════════════════════
      // STEP 1: Parse variable declarations to map variable names to pins
      // ═══════════════════════════════════════════════════════════════════
      const varDeclRegex = /(int|const\s+int|#define)\s+(\w+)\s*=\s*(\d+)\s*;/g;
      let varMatch;
      while ((varMatch = varDeclRegex.exec(code)) !== null) {
        const varName = varMatch[2];
        const pinNum = varMatch[3];

        // Only track if it's a valid pin number (0-13 or A0-A5)
        const pinNumber = parseInt(pinNum);
        if (pinNumber >= 0 && pinNumber <= 13) {
          pinVariableMap[varName] = pinNum;
          console.log(`📌 Variable mapping: ${varName} = Pin ${pinNum}`);
        }
      }

      console.log(`📋 Total pin variables mapped:`, pinVariableMap);

      // ═══════════════════════════════════════════════════════════════════
      // STEP 2: Parse Arduino function calls with enhanced variable support
      // ═══════════════════════════════════════════════════════════════════

      // Helper function to resolve pin references (variable names or direct numbers)
      const resolvePinReference = (pinRef: string): string => {
        // Check if it's a variable name
        if (pinVariableMap[pinRef]) {
          console.log(`  🔄 Resolved variable "${pinRef}" to pin ${pinVariableMap[pinRef]}`);
          return pinVariableMap[pinRef];
        }
        // Otherwise, extract the number directly
        const directPin = pinRef.replace(/[^0-9]/g, "");
        return directPin;
      };

      // Parse pinMode calls - Enhanced for variables and direct pins
      const pinModeRegex =
        /pinMode\s*\(\s*([A-Za-z_]\w*|\d+)\s*,\s*(OUTPUT|INPUT|INPUT_PULLUP)\s*\)/gi;
      let match;
      while ((match = pinModeRegex.exec(code)) !== null) {
        const pinRef = match[1];
        const pin = resolvePinReference(pinRef);
        const mode = match[2].toUpperCase();
        if (pin) {
          pinModes[pin] = mode;
          console.log(`🔌 pinMode: Pin ${pin} (from "${pinRef}") = ${mode}`);
        }
      }

      // Parse digitalWrite calls - Enhanced for variables and direct pins
      const digitalWriteRegex =
        /digitalWrite\s*\(\s*([A-Za-z_]\w*|\d+)\s*,\s*(HIGH|LOW|1|0)\s*\)/gi;
      while ((match = digitalWriteRegex.exec(code)) !== null) {
        const pinRef = match[1];
        const value = match[2];
        const pin = resolvePinReference(pinRef);
        if (pin) {
          pinStates[pin] = value === "HIGH" || value === "1" ? 1 : 0;

          // Forward pin changes to LCD engine for realistic simulation
          const lcdEngine = getLCDEngine();
          lcdEngine.onPinChange(parseInt(pin), pinStates[pin] as 0 | 1, Date.now());

          console.log(
            `🔌 digitalWrite: Pin ${pin} (from "${pinRef}") = ${pinStates[pin] ? "HIGH" : "LOW"}`,
          );
        }
      }

      // Parse analogWrite calls (PWM) - Enhanced for variables and direct pins
      const analogWriteRegex =
        /analogWrite\s*\(\s*([A-Za-z_]\w*|\d+)\s*,\s*(\d+)\s*\)/gi;
      while ((match = analogWriteRegex.exec(code)) !== null) {
        const pinRef = match[1];
        const pin = resolvePinReference(pinRef);
        const value = parseInt(match[2]);
        if (pin && value >= 0 && value <= 255) {
          analogValues[pin] = value;
          pinStates[pin] = value > 0 ? 1 : 0; // Convert to number (0|1)
          console.log(
            `🔌 analogWrite: Pin ${pin} (from "${pinRef}") = ${value} (${value > 0 ? "ON" : "OFF"})`,
          );
        }
      }

      // Parse digitalRead calls (sensors)
      const digitalReadRegex = /digitalRead\s*\(\s*([A-Za-z]?\d+)\s*\)/gi;
      while ((match = digitalReadRegex.exec(code)) !== null) {
        const pin = match[1];
        pinModes[pin] = "INPUT"; // Auto-set as input
        console.log(`digitalRead: Pin ${pin} detected`);
      }

      // Parse analogRead calls (analog sensors)
      const analogReadRegex = /analogRead\s*\(\s*([A-Za-z]?\d+)\s*\)/gi;
      while ((match = analogReadRegex.exec(code)) !== null) {
        const pin = match[1];
        pinModes[pin] = "ANALOG_INPUT";
        console.log(`analogRead: Pin ${pin} detected`);
      }

      // ═══════════════════════════════════════════════════════════════════
      // 🎛️ SERVO LIBRARY EMULATION (Simple Mode)
      // ═══════════════════════════════════════════════════════════════════

      // Parse Servo.attach(pin) to get which pin the servo is on
      const servoAttachRegex = /(?:servo|myservo|myServo)\s*\.\s*attach\s*\(\s*(\d+)\s*\)/gi;
      let servoPin: string | null = null;
      while ((match = servoAttachRegex.exec(code)) !== null) {
        servoPin = match[1];
        console.log(`🔧 Servo.attach() detected: Pin ${servoPin}`);
      }

      // Parse Servo.write(angle) to get servo angles
      const servoWriteRegex = /(?:servo|myservo|myServo)\s*\.\s*write\s*\(\s*(\d+)\s*\)/gi;
      const servoAngles: number[] = [];
      while ((match = servoWriteRegex.exec(code)) !== null) {
        const angle = parseInt(match[1]);
        servoAngles.push(angle);
        servoPositions["servo"] = angle;
        console.log(`🎛️ Servo.write() detected: ${angle}°`);
      }

      // If we have a servo pin and angles, register with ServoEngine
      if (servoPin && servoAngles.length > 0) {
        console.log(`✅ Servo emulation active: Pin ${servoPin}, Angles: ${servoAngles.join(', ')}`);

        // Register servo components with ServoEngine
        registerServoComponents();

        // Get the ServoEngine and simulate servo movement
        const servoEngine = getServoEngine();

        // Simulate PWM pulses for each angle
        // Servo library converts angle to pulse width: 0° = 544µs, 90° = 1500µs, 180° = 2400µs
        servoAngles.forEach((angle, index) => {
          const pulseWidth = 544 + (angle / 180) * (2400 - 544); // Map 0-180° to 544-2400µs
          console.log(`📡 Simulating servo pulse: ${angle}° → ${Math.round(pulseWidth)}µs`);

          // Trigger servo movement via PWM router
          const router = getPWMRouter();
          router.generatePulse(parseInt(servoPin!), Math.round(pulseWidth), 50);
        });
      }

      // ═══════════════════════════════════════════════════════════════════
      // 📺 LCD ENGINE REGISTRATION (Realistic Hardware Simulation)
      // ═══════════════════════════════════════════════════════════════════

      // Detect LCD usage and extract pin configuration
      // Pattern: LiquidCrystal lcd(rs, en, d4, d5, d6, d7);
      const lcdInitRegex = /LiquidCrystal\s+lcd\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i;
      const lcdMatch = code.match(lcdInitRegex);

      const hasLCD = lcdMatch !== null || /lcd\.(?:print|setCursor|clear|begin)/.test(code);
      let lcdText = { line1: '', line2: '' };

      if (hasLCD && lcdMatch) {
        // Extract LCD pin configuration from code
        const rs = parseInt(lcdMatch[1]);
        const en = parseInt(lcdMatch[2]);
        const d4 = parseInt(lcdMatch[3]);
        const d5 = parseInt(lcdMatch[4]);
        const d6 = parseInt(lcdMatch[5]);
        const d7 = parseInt(lcdMatch[6]);

        console.log(`📺 LCD Detected: LiquidCrystal(rs=${rs}, en=${en}, d4=${d4}, d5=${d5}, d6=${d6}, d7=${d7})`);

        // Register LCD with engine
        const lcdEngine = getLCDEngine();

        // Find LCD instances in placed components
        placedComponents
          .filter(comp => comp.id.includes('lcd'))
          .forEach(lcd => {
            lcdEngine.registerLCD(lcd.instanceId, { rs, en, d4, d5, d6, d7 });
            console.log(`📺 Registered LCD: ${lcd.instanceId}`);

            // Get display buffer from engine (will be empty initially, populated by pin changes)
            const buffer = lcdEngine.getDisplayBuffer(lcd.instanceId);
            if (buffer) {
              lcdText = buffer;
            }
          });
      } else if (hasLCD) {
        // LCD functions found but no LiquidCrystal initialization
        // Use default pin configuration (common Arduino LCD shield pins)
        console.log('⚠️ LCD functions detected but no LiquidCrystal initialization. Using default pins: rs=12, en=11, d4=5, d5=4, d6=3, d7=2');

        const lcdEngine = getLCDEngine();
        placedComponents
          .filter(comp => comp.id.includes('lcd'))
          .forEach(lcd => {
            lcdEngine.registerLCD(lcd.instanceId, {
              rs: 12, en: 11, d4: 5, d5: 4, d6: 3, d7: 2
            });
          });
      }

      // ═══════════════════════════════════════════════════════════════════
      // 🖥️ OLED (I2C) DETECTION - Detect SSD1306/OLED usage in code
      // ═══════════════════════════════════════════════════════════════════
      const hasOLED = /(?:SSD1306|Adafruit_SSD1306|U8G2|u8g2|display\.begin|Wire\.begin|OLED|oled\.)/i.test(code) ||
        /\.(?:clearDisplay|display|drawPixel|setTextSize|setCursor|print)\s*\(/i.test(code);

      if (hasOLED) {
        console.log('🖥️ OLED Display detected in code!');
        console.log('   Initializing OLED engine...');

        const oledEngine = getOLEDEngine();

        // Find OLED instances in placed components
        const oledComponents = placedComponents.filter(comp => comp.id.includes('oled'));

        oledComponents.forEach(oled => {
          // Register OLED with engine using A4 (SDA) and A5 (SCL) pin numbers
          // Arduino Uno: A4 = pin 18 (SDA), A5 = pin 19 (SCL)
          oledEngine.registerOLED(oled.instanceId, { sda: 18, scl: 19 }, 0x3C);
          console.log(`🖥️ Registered OLED: ${oled.instanceId}`);
        });

      }

      // ═══════════════════════════════════════════════════════════════════
      // 📺 LCD TEXT PARSING (Static Code Analysis)
      // ═══════════════════════════════════════════════════════════════════
      // Parse lcd.print() and lcd.setCursor() to build display buffer
      if (hasLCD) {
        const displayBuffer = {
          line1: '                ', // 16 spaces for 16x2 LCD
          line2: '                '
        };
        let cursorRow = 0;
        let cursorCol = 0;

        // Find all LCD commands in order of appearance
        const lcdCommandRegex = /lcd\.(print|println|setCursor|clear|begin)\s*\((.*?)\)/gi;
        let cmdMatch;

        while ((cmdMatch = lcdCommandRegex.exec(code)) !== null) {
          const command = cmdMatch[1].toLowerCase();
          const args = cmdMatch[2];

          if (command === 'clear') {
            // Clear display
            displayBuffer.line1 = '                ';
            displayBuffer.line2 = '                ';
            cursorRow = 0;
            cursorCol = 0;
            console.log('📺 LCD: clear()');
          }
          else if (command === 'setcursor') {
            // Parse setCursor(col, row)
            const setCursorArgs = args.split(',').map(a => a.trim());
            if (setCursorArgs.length >= 2) {
              cursorCol = parseInt(setCursorArgs[0]) || 0;
              cursorRow = parseInt(setCursorArgs[1]) || 0;
              // Clamp to valid range
              cursorRow = Math.max(0, Math.min(1, cursorRow));
              cursorCol = Math.max(0, Math.min(15, cursorCol));
              console.log(`📺 LCD: setCursor(${cursorCol}, ${cursorRow})`);
            }
          }
          else if (command === 'print' || command === 'println') {
            // Extract text from quotes
            const textMatch = args.match(/["']([^"']*)["']/);
            if (textMatch) {
              const text = textMatch[1];
              console.log(`📺 LCD: print("${text}") at row=${cursorRow}, col=${cursorCol}`);

              // Write text to current cursor position
              if (cursorRow === 0) {
                // Ensure line1 is at least 16 characters with spaces
                displayBuffer.line1 = displayBuffer.line1.padEnd(16, ' ');

                // Insert text at cursor position
                const before = displayBuffer.line1.substring(0, cursorCol);
                const after = displayBuffer.line1.substring(cursorCol + text.length);
                displayBuffer.line1 = (before + text + after).substring(0, 16);
                cursorCol += text.length;
              } else if (cursorRow === 1) {
                // Ensure line2 is at least 16 characters with spaces
                displayBuffer.line2 = displayBuffer.line2.padEnd(16, ' ');

                // Insert text at cursor position
                const before = displayBuffer.line2.substring(0, cursorCol);
                const after = displayBuffer.line2.substring(cursorCol + text.length);
                displayBuffer.line2 = (before + text + after).substring(0, 16);
                cursorCol += text.length;
              }

              // Handle println - move to next line
              if (command === 'println') {
                cursorRow++;
                cursorCol = 0;
              }

              // Clamp cursor position
              if (cursorCol >= 16) {
                cursorCol = 0;
                cursorRow++;
              }
              if (cursorRow >= 2) {
                cursorRow = 0;
              }
            }
          }
        }

        // Trim trailing spaces for cleaner display
        lcdText = {
          line1: displayBuffer.line1,
          line2: displayBuffer.line2
        };

        console.log('📺 LCD Final Display:');
        console.log(`   Line 1: "${lcdText.line1}"`);
        console.log(`   Line 2: "${lcdText.line2}"`);
      }


      // Parse Serial functions
      const serialRegex = /Serial\.(?:print|println)\s*\(\s*"([^"]*)"\s*\)/gi;
      while ((match = serialRegex.exec(code)) !== null) {
        serialOutput.push(match[1]);
        console.log(`Serial output: ${match[1]}`);
      }

      // Parse pulseIn function (for ultrasonic)
      const pulseInRegex = /pulseIn\s*\(\s*([A-Za-z]?\d+)\s*,\s*HIGH\s*\)/gi;
      while ((match = pulseInRegex.exec(code)) !== null) {
        const pin = match[1];
        pinStates[pin] = 1; // Simulate HIGH state during pulseIn
        console.log(`pulseIn: Pin ${pin} detected`);
      }

      // Parse tone() function for buzzer
      const toneRegex = /tone\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)/gi;
      while ((match = toneRegex.exec(code)) !== null) {
        const pin = match[1];
        const frequency = match[2];
        pinStates[pin] = 1; // Buzzer active (represented as 1)
        console.log(`tone: Pin ${pin} at ${frequency}Hz`);
      }

      // Parse delay
      const delayRegex = /delay\s*\(\s*(\d+)\s*\)/gi;
      const delays: number[] = [];
      while ((match = delayRegex.exec(code)) !== null) {
        delays.push(parseInt(match[1]));
      }
      const delayMs = delays.length > 0 ? Math.min(...delays) : 1000;

      // Parse sensor reading simulation values
      const sensorValues: Record<string, number> = {};

      // DHT sensor simulation
      if (
        code.includes("dht.readTemperature") ||
        code.includes("dht.readHumidity")
      ) {
        sensorValues["temperature"] = 25.5; // Default temp
        sensorValues["humidity"] = 60; // Default humidity
        console.log("DHT sensor functions detected");
      }

      // Ultrasonic sensor simulation
      if (
        code.includes("pulseIn") ||
        code.includes("TRIG") ||
        code.includes("ECHO")
      ) {
        sensorValues["distance"] = Math.random() * 200 + 10; // Random distance 10-210cm
        console.log("Ultrasonic sensor detected");
      }

      // PIR sensor simulation
      if (code.includes("pir") || code.includes("motion")) {
        sensorValues["motion"] = Math.random() > 0.7 ? 1 : 0; // Random motion detection
        console.log("PIR sensor detected");
      }

      // UNIVERSAL BLINKING DETECTION - Works for ANY pin and ANY delay
      const hasBlinking =
        code.includes("delay") &&
        (code.includes("digitalWrite") || code.includes("analogWrite")) &&
        delays.length > 0;

      console.log(`🔍 Blinking detection:`, {
        hasDelay: code.includes("delay"),
        hasDigitalWrite: code.includes("digitalWrite"),
        hasAnalogWrite: code.includes("analogWrite"),
        delaysFound: delays.length,
        hasBlinking,
      });

      // UNIVERSAL: Initialize blinking for ALL pins (0-13) that are used in code
      if (hasBlinking) {
        const initialBlinkState: Record<string, boolean> = {};

        // Initialize ALL pins that are mentioned in the Arduino code (direct OR via variables)
        for (let pin = 0; pin <= 13; pin++) {
          const pinStr = pin.toString();

          // Check direct pin usage
          let pinUsedInCode =
            code.includes(`pinMode(${pin},`) ||
            code.includes(`digitalWrite(${pin},`) ||
            code.includes(`analogWrite(${pin},`) ||
            code.includes(`digitalRead(${pin})`) ||
            code.includes(`analogRead(${pin})`);

          // Also check if any variable maps to this pin
          if (!pinUsedInCode) {
            const varsForPin = Object.entries(pinVariableMap)
              .filter(([_, pinNum]) => pinNum === pinStr)
              .map(([varName]) => varName);

            for (const varName of varsForPin) {
              if (code.includes(`pinMode(${varName},`) ||
                code.includes(`digitalWrite(${varName},`) ||
                code.includes(`analogWrite(${varName},`)) {
                pinUsedInCode = true;
                break;
              }
            }
          }

          if (pinUsedInCode) {
            // Start with HIGH state if digitalWrite HIGH is in code (direct or variable)
            let startsHigh =
              code.includes(`digitalWrite(${pin}, HIGH)`) ||
              code.includes(`digitalWrite(${pin},HIGH)`);

            // Check variables too
            if (!startsHigh) {
              const varsForPin = Object.entries(pinVariableMap)
                .filter(([_, pinNum]) => pinNum === pinStr)
                .map(([varName]) => varName);

              for (const varName of varsForPin) {
                if (code.includes(`digitalWrite(${varName}, HIGH)`) ||
                  code.includes(`digitalWrite(${varName},HIGH)`)) {
                  startsHigh = true;
                  break;
                }
              }
            }

            initialBlinkState[pinStr] = startsHigh;
            console.log(
              `🔧 Pin ${pin} initialized for blinking: ${initialBlinkState[pinStr] ? "HIGH" : "LOW"}`,
            );
          }
        }

        setCurrentBlinkState(initialBlinkState);
        console.log(
          `🔄 Real-time blinking enabled for pins:`,
          Object.keys(initialBlinkState),
          `with delay: ${delays[0]}ms`,
        );
      }

      // Comprehensive compiled code object
      const compiled = {
        pinStates,
        pinModes,
        analogValues,
        servoPositions,
        sensorValues,
        serialOutput,
        delays,
        delayMs,
        hasBlinking,
        code: code,
        timestamp: Date.now(),
        hasLCD,
        hasOLED, // Track OLED I2C display usage
        lcdText,  // ← LCD text content parsed from lcd.print()
        pinVariableMap,  // NEW: Variable-to-pin mapping for validation
        functionTypes: {
          digital: Object.keys(pinStates).length,
          analog: Object.keys(analogValues).length,
          servo: Object.keys(servoPositions).length,
          sensors: Object.keys(sensorValues).length,
          serial: serialOutput.length,
        },
      };

      setCompiledCode(compiled);
      setIsCodeUploaded(true);

      console.log("Enhanced compilation with pin validation:", compiled);

      // Enhanced success message
      const totalFunctions =
        compiled.functionTypes.digital +
        compiled.functionTypes.analog +
        compiled.functionTypes.servo +
        compiled.functionTypes.sensors;

      if (totalFunctions > 0) {
        const details = [];
        if (compiled.functionTypes.digital > 0)
          details.push(`${compiled.functionTypes.digital} digital`);
        if (compiled.functionTypes.analog > 0)
          details.push(`${compiled.functionTypes.analog} analog`);
        if (compiled.functionTypes.servo > 0)
          details.push(`${compiled.functionTypes.servo} servo`);
        if (compiled.functionTypes.sensors > 0)
          details.push(`${compiled.functionTypes.sensors} sensor`);

        toast.success(`✅ Code compiled! Functions: ${details.join(", ")}`);
      } else {
        toast.success(`✅ Code compiled successfully! Ready to run`);
      }
      setIsCodeUploaded(true);
    } catch (error) {
      console.error("Compilation error:", error);
      toast.error(`❌ Compilation failed: ${error}`);
      setIsCodeUploaded(false);
    }
  };

  // Get pin state for simulation - comprehensive version with LED support
  const ledPaths = React.useMemo(() => {
    const graph = new Map<string,string[]>();
    const join = (a:string,b:string) => {
      graph.set(a,[...(graph.get(a)||[]),b]);
      graph.set(b,[...(graph.get(b)||[]),a]);
    };
    wires.forEach(w=>join(w.startPinId,w.endPinId));
    placedComponents.filter(p=>p.id.startsWith("resistor-")).forEach(p=>join(p.instanceId+"-pin1",p.instanceId+"-pin2"));
    const board = findStm32Board(placedComponents)
      ?? placedComponents.find(p=>p.id==="esp32-devkit-v1")
      ?? placedComponents.find(p=>p.id==="arduino-uno");
    const trace = (start:string) => {
      const seen=new Set([start]);
      for(const key of seen) graph.get(key)?.forEach(next=>seen.add(next));
      return board?.pins.filter(p=>seen.has(board.instanceId+"-"+p.id)).map(p=>p.id) ?? [];
    };
    return new Map(placedComponents.filter(p=>/^led-(red|yellow|green|blue)$/.test(p.id)).map(p=>
      [p.instanceId,[trace(p.instanceId+"-anode"),trace(p.instanceId+"-cathode")]] as const));
  },[placedComponents,wires]);
  const getPinState = (componentInstanceId: string): boolean => {
    const pressedButton = placedComponents.find((part) => part.instanceId === componentInstanceId);
    if (isSimulating && pressedButton?.id.includes("button") && pressedButton.props?.isPressed) return true;
    const paths=ledPaths.get(componentInstanceId);
    if(paths && (avr8jsEmulator || esp32RuntimeRef.current || stm32RuntimeRef.current)){
      const board = findStm32Board(placedComponents)
        ?? placedComponents.find((part) => part.id === "esp32-devkit-v1")
        ?? placedComponents.find((part) => part.id === "arduino-uno");
      const level=(pin:string)=>{
        if (pin.startsWith("gnd")) return 0;
        if (["5v","3v3","3v3b","swd3v3","vin"].includes(pin)) return 1;
        if (board?.id === "esp32-devkit-v1") {
          const gpio = pin.match(/^gpio(\d+)$/i)?.[1];
          return gpio === undefined ? 0 : dynamicPinStates[gpio] ? 1 : 0;
        }
        if (board && isStm32Board(board.id)) {
          const boardPin = stm32PinNumber(board.id, pin);
          return boardPin === undefined ? 0 : dynamicPinStates[String(boardPin)] ? 1 : 0;
        }
        return avr8jsEmulator?.outputLevel(pin) ?? 0;
      };
      return isSimulating && isCodeUploaded && paths.every((net,i)=>net.length>0 && net.every(pin=>level(pin)===1-i));
    }
    // Only allow glowing if code is uploaded
    if (!isCodeUploaded) {
      console.log(`❌ Code not uploaded for ${componentInstanceId}`);
      return false;
    }

    if (!isSimulating || !compiledCode.pinStates) {
      console.log(
        `❌ Not simulating or no pin states for ${componentInstanceId}`,
      );
      return false;
    }

    // Find which component this is
    const component = placedComponents.find(
      (c) => c.instanceId === componentInstanceId,
    );
    if (!component) {
      console.log(`❌ Component not found: ${componentInstanceId}`);
      return false;
    }

    // NEVER let Arduino board glow - only components connected to it
    if (component.id.includes("arduino")) {
      console.log(`🚫 Arduino board should not glow: ${component.name}`);
      return false;
    }

    console.log(
      `🔍 Checking pin state for ${component.name} (${componentInstanceId})`,
    );

    // Find all wires connected to this component
    const componentWires = wires.filter(
      (wire) =>
        wire.startPinId.startsWith(componentInstanceId) ||
        wire.endPinId.startsWith(componentInstanceId),
    );

    console.log(
      `📡 Component ${component.name} has ${componentWires.length} wires`,
    );
    componentWires.forEach((wire, index) => {
      console.log(`  Wire ${index + 1}: ${wire.startPinId} → ${wire.endPinId}`);
    });
    console.log(`📡 Component ${component.name} has ${componentWires.length} wires`);
    componentWires.forEach((wire, index) => {
      console.log(`  Wire ${index + 1}: ${wire.startPinId} → ${wire.endPinId}`);
    });

    // Component-specific logic
    const componentType = component.id.toLowerCase();
    console.log(`🎯 Component type detected: ${componentType}`);

    // SMART PIN VALIDATION SYSTEM - Trace through circuit to find active pins
    // ⚠️ IMPORTANT: Check for OLED/LCD FIRST because "oled" contains "led"!
    // If we don't check displays first, OLED components will be incorrectly matched as LEDs
    if (
      componentType.includes("lcd") ||
      componentType.includes("oled") ||
      componentType.includes("display")
    ) {
      // For OLED: check if properly wired OR if I2C/OLED code patterns were detected
      if (componentType.includes("oled")) {
        // Check if OLED has proper I2C wiring (VCC, GND, SDA, SCL)
        const oledPins = componentWires.map(wire => {
          const pinId = wire.startPinId.startsWith(componentInstanceId)
            ? wire.endPinId : wire.startPinId;
          const pinLabel = pinId.split("-").pop()?.toLowerCase() || "";
          return pinLabel;
        });

        // Check for proper wiring: needs power (5v/3.3v/vcc), ground, and I2C pins (a4/sda, a5/scl)
        const hasVcc = oledPins.some(p => p.includes("5v") || p.includes("3v") || p.includes("vcc"));
        const hasGnd = oledPins.some(p => p.includes("gnd"));
        const hasSDA = oledPins.some(p => p.includes("a4") || p.includes("sda"));
        const hasSCL = oledPins.some(p => p.includes("a5") || p.includes("scl"));
        const isProperlyWired = hasVcc && hasGnd && hasSDA && hasSCL;

        const hasI2CCode = !!(compiledCode.hasOLED ||
          (compiledCode.code && /(?:Wire\.begin|SSD1306|display\.begin)/i.test(compiledCode.code)));

        // OLED is active if properly wired OR has I2C code
        if (isProperlyWired || hasI2CCode) {
          console.log(`✅ OLED ${component.name} is active - ${hasI2CCode ? 'I2C code detected' : 'properly wired (VCC/GND/SDA/SCL)'}`);
          return true;
        }
      }
      // For LCD: check if LCD code patterns were detected
      return !!(compiledCode.hasLCD || compiledCode.serialOutput?.length);
    }

    // Now check for LED/buzzer/motor/servo (excluding oled/lcd/display which was checked above)
    if (
      (componentType.includes("led") && !componentType.includes("oled")) ||
      componentType.includes("buzzer") ||
      componentType.includes("motor") ||
      componentType.includes("servo")
    ) {
      console.log(
        `🔍 Component detected: ${componentType}, Instance: ${componentInstanceId}`,
      );

      // ═══════════════════════════════════════════════════════════════════
      // NEW: Trace through ENTIRE circuit path to find ALL Arduino pins
      // ═══════════════════════════════════════════════════════════════════
      const allArduinoPins: string[] = [];
      const visited = new Set<string>();
      const queue = [componentInstanceId];

      while (queue.length > 0) {
        const currentCompId = queue.shift()!;
        if (visited.has(currentCompId)) continue;
        visited.add(currentCompId);

        // Find all wires connected to current component/resistor/etc
        const connectedWires = wires.filter(wire =>
          wire.startPinId.startsWith(currentCompId) ||
          wire.endPinId.startsWith(currentCompId)
        );

        for (const wire of connectedWires) {
          // Check if this wire connects to Arduino
          const boardPinId = [wire.startPinId, wire.endPinId].find((pinId) =>
            placedComponents.some((board) =>
              board.category === "boards" &&
              pinId.startsWith(board.instanceId + "-"),
            ),
          );

          if (boardPinId) {
            const board = placedComponents.find((part) =>
              part.category === "boards" &&
              boardPinId.startsWith(part.instanceId + "-"),
            );
            const pinLabel = boardPinId.slice((board?.instanceId.length || 0) + 1).toLowerCase();
            const pin = board?.id === "esp32-devkit-v1"
              ? pinLabel.match(/^gpio(\d+)$/)?.[1]
              : extractArduinoPinNumber(boardPinId);
            if (pin && !allArduinoPins.includes(pin)) {
              allArduinoPins.push(pin);
            }
          } else {
            // Wire connects to another component - trace through it
            const otherPinId = wire.startPinId.startsWith(currentCompId)
              ? wire.endPinId
              : wire.startPinId;
            const otherCompId = placedComponents.find((part) =>
              otherPinId.startsWith(part.instanceId + "-"),
            )?.instanceId;

            if (otherCompId && !visited.has(otherCompId) && otherCompId !== componentInstanceId) {
              queue.push(otherCompId);
            }
          }
        }
      }

      console.log(`📡 ${component.name} connects to Arduino pins: ${allArduinoPins.join(", ")}`);

      if (allArduinoPins.length === 0) {
        console.log(`❌ No Arduino connection found`);
        return false;
      }

      // Find SIGNAL pins (D0-D13, A0-A5) - ignore GND/VCC
      const signalPins = allArduinoPins.filter(pin => {
        const num = parseInt(pin);
        if (!isNaN(num) && num >= 0 && num <= 13) return true;
        if (!isNaN(num) && num >= 0 && num <= 39) return true;
        if (pin.match(/^A[0-5]$/)) return true;
        return false;
      });

      console.log(`🎯 Signal pins: ${signalPins.join(", ")}`);

      // Check if ANY of the signal pins are active in the code
      for (const circuitPin of signalPins) {
        console.log(`🔍 Checking if pin ${circuitPin} is active in code...`);

        // Check if code uses this pin (direct or variable)
        let codeUsesThisPin = false;

        // Direct usage
        if (compiledCode.code &&
          (compiledCode.code.includes(`pinMode(${circuitPin},`) ||
            compiledCode.code.includes(`digitalWrite(${circuitPin},`) ||
            compiledCode.code.includes(`analogWrite(${circuitPin},`))) {
          console.log(`  ✅ Direct usage found for pin ${circuitPin}`);
          codeUsesThisPin = true;
        }

        // Variable usage
        if (!codeUsesThisPin && compiledCode.pinVariableMap) {
          const varsForPin = Object.entries(compiledCode.pinVariableMap)
            .filter(([_, pinNum]) => pinNum === circuitPin)
            .map(([varName]) => varName);

          for (const varName of varsForPin) {
            if (compiledCode.code &&
              (compiledCode.code.includes(`pinMode(${varName},`) ||
                compiledCode.code.includes(`digitalWrite(${varName},`) ||
                compiledCode.code.includes(`analogWrite(${varName},`))) {
              console.log(`  ✅ Variable "${varName}" usage found for pin ${circuitPin}`);
              codeUsesThisPin = true;
              break;
            }
          }
        }

        // Pin state check
        if (!codeUsesThisPin) {
          if (compiledCode.pinStates && compiledCode.pinStates[circuitPin]) {
            console.log(`  ✅ Pin ${circuitPin} found in pinStates`);
            codeUsesThisPin = true;
          }
        }

        if (codeUsesThisPin) {
          console.log(`✅ PIN MATCH FOUND! Pin ${circuitPin} is used in code`);

          // NOW CHECK IF PIN IS ACTIVE (HIGH)

          // Priority 0: ✅ Real-time Dynamic Pin State (triggers React re-render)
          // Uses dynamicPinStates which is updated by the pinStateInterval effect
          // This ensures LEDs update when digitalWrite() is called conditionally
          if (dynamicPinStates[circuitPin] !== undefined) {
            console.log(`✅ dynamicPinStates: Pin ${circuitPin} is ${dynamicPinStates[circuitPin] ? 'HIGH' : 'LOW'}`);
            return dynamicPinStates[circuitPin];
          }

          // Priority 0b: ✅ Fallback to direct AVR8js Port State (immediate read)
          if (avr8jsEmulator) {
            const pinNum = parseInt(circuitPin);
            if (!isNaN(pinNum)) {
              let portValue = 0;
              let bitPosition = 0;

              if (pinNum >= 0 && pinNum <= 7) {
                // PORTD controls pins 0-7
                portValue = avr8jsEmulator.getState().portD;
                bitPosition = pinNum;
              } else if (pinNum >= 8 && pinNum <= 13) {
                // PORTB controls pins 8-13
                portValue = avr8jsEmulator.getState().portB;
                bitPosition = pinNum - 8;
              }

              const isPinHigh = (portValue & (1 << bitPosition)) !== 0;
              console.log(`📊 AVR8js Port: Pin ${circuitPin} = ${isPinHigh ? 'HIGH' : 'LOW'} (PORT=0x${portValue.toString(16)})`);

              console.log(`📊 AVR8js Port: Pin ${circuitPin} = ${isPinHigh ? 'HIGH' : 'LOW'} (PORT=0x${portValue.toString(16)})`);
              return isPinHigh;
            }
          }

          // Priority 1: Blinking
          if (compiledCode.hasBlinking && currentBlinkState[circuitPin] !== undefined) {
            const isBlinking = currentBlinkState[circuitPin];
            console.log(`🔄 Pin ${circuitPin} BLINKING: ${isBlinking ? "HIGH" : "LOW"}`);
            return isBlinking;
          }

          // Priority 2: digitalWrite HIGH
          if (compiledCode.code &&
            (compiledCode.code.includes(`digitalWrite(${circuitPin}, HIGH)`) ||
              compiledCode.code.includes(`digitalWrite(${circuitPin},HIGH)`))) {
            console.log(`✅ digitalWrite(${circuitPin}, HIGH) - LED GLOWS!`);
            return true;
          }

          // Priority 3: Variable digitalWrite HIGH
          if (compiledCode.pinVariableMap) {
            const varsForPin = Object.entries(compiledCode.pinVariableMap)
              .filter(([_, pinNum]) => pinNum === circuitPin)
              .map(([varName]) => varName);

            for (const varName of varsForPin) {
              if (compiledCode.code &&
                (compiledCode.code.includes(`digitalWrite(${varName}, HIGH)`) ||
                  compiledCode.code.includes(`digitalWrite(${varName},HIGH)`))) {
                console.log(`✅ digitalWrite(${varName}, HIGH) - LED GLOWS!`);
                return true;
              }
            }
          }

          // Priority 4: Pin states
          if (compiledCode.pinStates && compiledCode.pinStates[circuitPin]) {
            console.log(`✅ pinStates[${circuitPin}] = HIGH - LED GLOWS!`);
            return true;
          }

          // Priority 5: analogWrite
          if (compiledCode.analogValues && compiledCode.analogValues[circuitPin] > 0) {
            console.log(`✅ analogWrite(${circuitPin}, ${compiledCode.analogValues[circuitPin]}) - LED GLOWS!`);
            return true;
          }
        }
      }

      console.log(`❌ No active signal pins found for ${component.name}`);
      return false;
    }

    // Servos
    if (componentType.includes("servo")) {
      for (const wire of componentWires) {
        const arduinoPinId = getActiveBoardPinId(wire.startPinId, wire.endPinId);
        const arduinoPin = arduinoPinId ? extractArduinoPinNumber(arduinoPinId) : null;

        if (arduinoPin) {
          const pinNumber = arduinoPin.replace(/[^0-9]/g, "");
          if (
            compiledCode.servoPositions &&
            compiledCode.servoPositions[pinNumber] !== undefined
          ) {
            return true;
          }
        }
      }
    }

    // NOTE: Display check (LCD/OLED) is now done FIRST in this function (see above)
    // to prevent "oled" from matching the "led" check.

    // ✅ Seven-Segment Displays - Use engine state, NOT GPIO pins!
    // Seven-segment displays have complex patterns where some segments are OFF
    // Don't check GPIO pins directly - use the SevenSegmentEngine's isActive() method
    if (componentType.includes("7segment") || componentType.includes("sevenseg")) {
      const sevenSegEngine = getSevenSegmentEngine();
      const isActive = sevenSegEngine.isActive(component.instanceId);
      console.log(`🔢 Seven-Segment ${component.name}: isActive=${isActive}`);
      return isActive;
    }

    // Sensors - simple activity simulation
    if (
      componentType.includes("sensor") ||
      componentType.includes("dht") ||
      componentType.includes("ultrasonic")
    ) {
      return !!(
        compiledCode.sensorValues &&
        Object.keys(compiledCode.sensorValues).length > 0
      );
    }

    console.log(
      `❌ No active state found for ${component.name} (${componentType})`,
      {
        componentWires: componentWires.length,
        pinStates: compiledCode.pinStates,
        isSimulating,
        isCodeUploaded,
      },
    );
    return false;
  };

  const inspected = activePanel === "assistant" ? placedComponents.find(p => p.instanceId === tutorId) : undefined;
  const marked = new Set(inspected ? focusPins : []);
  const sceneWidth = Math.max(canvasViewport.width, ...placedComponents.map((part) => part.x + part.width + 48));
  const sceneHeight = Math.max(canvasViewport.height, ...placedComponents.map((part) => part.y + part.height + 48));
  const [history,setHistory] = useState<{before:CanvasDraft;after:CanvasDraft}[]>([]);
  const last = history[history.length-1];
  const canUndo = !!last && !isSimulating && !drawingWire &&
    last.after.parts===placedComponents && last.after.wires===wires && last.after.code===currentCode;
  const restoreDraft = (draft:CanvasDraft) => {
    setPlacedComponents(draft.parts);
    setWires(draft.wires);
    if(draft.code!==currentCode){
      setCurrentCode(draft.code);
      setIsCodeUploaded(false);
      setCompiledCode({});
    }
    inspectPart(draft.parts[draft.parts.length-1]?.instanceId ?? "");
  };
  const applyDesign = (design:Design) => {
    if(isSimulating || drawingWire) throw Error("Stop simulation and finish drawing your wire first.");
    if(design.sketch && currentCode.trim() && !window.confirm("Replace the current sketch with this design? Existing components and wires will stay."))
      throw Error("Cancelled. Your workspace is unchanged.");
    const before = {parts:placedComponents,wires,code:currentCode};
    const after = {parts:placedComponents.concat(design.additions),wires:wires.concat(design.links),code:design.sketch||currentCode};
    setHistory([...(canUndo?history.slice(-9):[]),{before,after}]);
    restoreDraft(after);
    localStorage.setItem("arduino-circuit", JSON.stringify({ components: after.parts, wires: after.wires, code: after.code, timestamp: Date.now() }));
    if (design.scenario === "traffic" && design.trafficPins) configureTrafficPins(design.trafficPins);
    window.dispatchEvent(new Event("arduino-lab:circuit-updated"));
    const trafficBuilt = ["led-red", "led-yellow", "led-green"].every((id) => design.additions.some((part) => part.id === id));
    const scene = design.scenario ?? (design.additions.some((part) => part.id === "soil-moisture") ? "soil-moisture" : trafficBuilt ? "traffic" : undefined);
    if (scene) navigate(`/environment/${scene}`);
  };
  const connectSoilSensorFromScene = () => {
    const sensor = placedComponents.find((part) => part.id === "soil-moisture");
    if (!sensor) {
      toast.error("Add a soil moisture sensor to the circuit first.");
      return;
    }
    try {
      const design = plan({ action: "wire", ids: ["soil-moisture"] }, placedComponents, wires, sensor);
      if (!design.links.length) {
        toast.info("The soil sensor is already wired to the Arduino.");
        return;
      }
      const readyDesign = currentCode.trim() ? design : { ...design, sketch: soilMoistureDemoSketch };
      applyDesign(readyDesign);
      window.dispatchEvent(new Event("arduino-lab:circuit-updated"));
      toast.success(currentCode.trim() ? "Arduino UNO and soil sensor connected." : "Sensor connected with a sample soil-reading sketch.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not connect the soil sensor.");
    }
  };
  connectSoilSensorRef.current = connectSoilSensorFromScene;
  useEffect(() => {
    const connectSoil = () => connectSoilSensorRef.current();
    window.addEventListener("arduino-lab:connect-soil-sensor", connectSoil);
    return () => window.removeEventListener("arduino-lab:connect-soil-sensor", connectSoil);
  }, []);
  const openEnvironment = () => navigate("/environments");
  return (
    <div className="flex h-screen min-h-[560px] flex-col overflow-hidden bg-background">
      <header className="z-40 flex h-[68px] min-w-0 shrink-0 items-center gap-2 border-b bg-card px-3 sm:gap-3 sm:px-5">
        <div className="flex shrink-0 items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Code className="h-5 w-5" />
          </div>
          <div className="hidden sm:block">
            <h1 className="text-sm font-semibold leading-tight">Arduino Light Lab</h1>
            <p className="text-xs text-muted-foreground">Circuit workspace</p>
          </div>
        </div>

        <div className="hidden h-8 w-px shrink-0 bg-border sm:block" />
        <nav aria-label="Workspace tools" className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden py-1 sm:gap-1.5">
          <Button size="sm" className="shrink-0" title="Open the 3D robot design workbench" aria-label="Open 3D design workbench" variant="outline" onClick={onOpenDesign}>
            <Box className="h-4 w-4 lg:mr-2" /><span className="hidden lg:inline">3D Design</span>
          </Button>
          <Button size="sm" className="shrink-0" title="AI design" aria-label="Open AI design assistant"
            variant={activePanel === "assistant" ? "default" : "outline"}
            aria-expanded={activePanel === "assistant"} onClick={() => toggleWorkspacePanel("assistant")}>
            <Sparkles className="h-4 w-4 lg:mr-2" /><span className="hidden lg:inline">AI design</span>
          </Button>
          <Button size="sm" className="shrink-0" title="Components" aria-label="Open components"
            variant={activePanel === "components" ? "default" : "outline"}
            aria-expanded={activePanel === "components"} onClick={() => toggleWorkspacePanel("components")}>
            <Plus className="h-4 w-4 lg:mr-2" /><span className="hidden lg:inline">Components</span>
          </Button>
          <Button size="sm" className="shrink-0" title="Code editor" aria-label="Open code editor"
            variant={activePanel === "code" ? "default" : "outline"}
            aria-expanded={activePanel === "code"} onClick={() => toggleWorkspacePanel("code")}>
            <Code className="h-4 w-4 lg:mr-2" /><span className="hidden lg:inline">Code</span>
          </Button>
          <Button size="sm" className="shrink-0" title="Browse interactive environments" aria-label="Browse interactive environments" variant="outline" onClick={openEnvironment}>
            <LayoutGrid className="h-4 w-4 lg:mr-2" /><span className="hidden lg:inline">Environment</span>
          </Button>
          <Button size="sm" className="shrink-0"
            disabled={(isEsp32Target || isStm32Target) && esp32RunInProgress}
            title={isStm32Target ? (isSimulating ? "Stop STM32 source-level sketch simulation" : "Compile STM32 firmware and run the supported source subset") : isEsp32Target ? (isSimulating ? "Stop built-in ESP32 sketch runtime" : "Compile and run in the built-in ESP32 sketch runtime") : isSimulating ? "Stop simulation" : "Run simulation"}
            aria-label={isStm32Target ? (esp32RunInProgress ? "STM32 build starting" : isSimulating ? "Stop STM32 simulation" : "Build and simulate STM32 sketch") : isEsp32Target ? (esp32RunInProgress ? "ESP32 sketch starting" : isSimulating ? "Stop ESP32 simulation" : "Build and run ESP32 sketch") : isSimulating ? "Stop simulation" : "Run simulation"}
            variant={!isEsp32Target && !isStm32Target && isSimulating ? "destructive" : "default"}
            onClick={toggleSimulation}>
            {(isEsp32Target || isStm32Target) && esp32RunInProgress
              ? <Loader2 className="h-4 w-4 animate-spin lg:mr-2" />
              : isSimulating
                ? <Square className="h-4 w-4 fill-current lg:mr-2" />
                : <Play className="h-4 w-4 lg:mr-2" />}
            <span className="hidden lg:inline">{(isEsp32Target || isStm32Target) && esp32RunInProgress ? "Building…" : isStm32Target && !isSimulating ? "Build & Simulate" : isSimulating ? "Stop" : "Run"}</span>
          </Button>
          <div className="hidden shrink-0 items-center gap-1 2xl:flex">
            <div className="mx-1 h-7 w-px bg-border" />
            <Button size="sm" variant="outline" onClick={clearAllWires}>
              <Trash2 className="mr-2 h-4 w-4" />Clear wires
            </Button>
              <Button size="sm" variant="outline" onClick={clearCanvas} title="Remove every component and wire">
                <Trash2 className="mr-2 h-4 w-4" />Clear circuit
            </Button>
            <Button size="sm" variant="outline" onClick={handleSaveProject}>
              <Save className="mr-2 h-4 w-4" />Save
            </Button>
            <Button size="sm" variant="outline" onClick={toggleProjectsMenu}>
              <FolderOpen className="mr-2 h-4 w-4" />Projects
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowLibraryManager(true)}>
              <Library className="mr-2 h-4 w-4" />Libraries
            </Button>
          </div>
          <div className="shrink-0 2xl:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="outline" aria-label="More workspace actions" title="More actions" className="h-9 w-9">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={clearAllWires}><Trash2 className="mr-2 h-4 w-4" />Clear wires</DropdownMenuItem>
                <DropdownMenuItem onSelect={clearCanvas} className="text-destructive focus:text-destructive">
                  <Trash2 className="mr-2 h-4 w-4" />Clear all parts &amp; wires
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={handleSaveProject}><Save className="mr-2 h-4 w-4" />Save project</DropdownMenuItem>
                <DropdownMenuItem onSelect={toggleProjectsMenu}><FolderOpen className="mr-2 h-4 w-4" />Projects</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setShowLibraryManager(true)}><Library className="mr-2 h-4 w-4" />Libraries</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </nav>

        <div className="hidden shrink-0 items-center gap-2 border-l pl-3 text-xs text-muted-foreground 2xl:flex">
          <span className={`h-2 w-2 rounded-full ${isSimulating ? "bg-green-500" : "bg-muted-foreground/50"}`} />
          <span>{isSimulating ? "Simulation running" : "Ready to simulate"}</span>
        </div>
      </header>

      {/* Projects Menu Dropdown */}
      {showProjectsMenu && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => setShowProjectsMenu(false)}
        >
          <div
            className="fixed right-4 top-[68px] z-50 w-[calc(100vw_-_2rem)] max-w-96 rounded-xl border bg-card p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-4 border-b pb-3">
              <h3 className="font-bold text-lg">📂 My Projects</h3>
              <button
                onClick={() => setShowProjectsMenu(false)}
                className="text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {savedProjects.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-gray-500 mb-2">No saved projects</p>
                <p className="text-sm text-gray-400">
                  Click Save to save your first project
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {savedProjects
                  .sort((a, b) => b.updatedAt - a.updatedAt)
                  .map(project => (
                    <div
                      key={project.id}
                      className="flex items-start justify-between p-3 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
                    >
                      <div
                        onClick={() => handleLoadProject(project.id)}
                        className="flex-1 cursor-pointer"
                      >
                        <div className="font-medium text-gray-900">{project.name}</div>
                        <div className="text-xs text-gray-500 mt-1">
                          {new Date(project.updatedAt).toLocaleString()}
                        </div>
                        <div className="text-xs text-gray-400 mt-1">
                          {project.components?.length || 0} components, {project.wires?.length || 0} wires
                        </div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteProject(project.id);
                        }}
                        className="ml-3 p-2 text-red-500 hover:bg-red-50 rounded transition-colors"
                        title="Delete project"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
              </div>
            )}

            <div className="mt-4 pt-3 border-t text-xs text-gray-500 text-center">
              {savedProjects.length} project{savedProjects.length !== 1 ? 's' : ''} saved
            </div>
          </div>
        </div>
      )}

      <main
        className={`relative grid min-h-0 flex-1 ${activePanel ? "grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px]" : "grid-cols-1"}`}
        style={{ paddingBottom: consoleExpanded ? consoleHeight : 32 }}
      >
        <section className="flex min-h-0 min-w-0 flex-col">
          <div className="flex h-12 shrink-0 items-center justify-between gap-4 border-b bg-card/70 px-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Circuit canvas</p>
              <p className="truncate text-xs text-muted-foreground">Place parts, connect pins, and run your design</p>
            </div>
            <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
              <span>{placedComponents.length} parts</span>
              <span>{wires.length} wires</span>
              <span className={`hidden font-medium sm:inline ${drawingWire ? "animate-pulse text-primary" : "text-muted-foreground"}`}>
                {drawingWire ? "Choose a second pin · click canvas for bends" : "Click a pin to start wiring"}
              </span>
              <span className="hidden border-l pl-3 tabular-nums sm:inline">{Math.round(canvasZoom * 100)}%</span>
              <div className="flex items-center rounded-lg border bg-background/90 p-0.5 shadow-sm" aria-label="Canvas zoom controls">
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => zoomCanvasAtCenter(-1)} aria-label="Zoom out" title="Zoom out">
                  <ZoomOut className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={fitCanvasToParts} aria-label="Fit all parts" title="Fit all parts">
                  <LocateFixed className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => zoomCanvasAtCenter(1)} aria-label="Zoom in" title="Zoom in">
                  <ZoomIn className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
        <div
          ref={canvasRef}
          className={`relative min-h-0 flex-1 overflow-auto ${isDragOver ? "border-2 border-dashed border-primary" : ""}`}
          style={{
            backgroundColor: "hsl(var(--canvas-bg))",
            backgroundImage: "radial-gradient(hsl(var(--muted-foreground) / 0.16) 1px, transparent 1px)",
            backgroundSize: `${24 * canvasZoom}px ${24 * canvasZoom}px`,
            backgroundPosition: `${canvasOffset.x}px ${canvasOffset.y}px`,
          }}
          onMouseMove={handleCanvasMouseMove}
          onClick={handleCanvasClick}
          onClickCapture={(event) => {
            if (event.target instanceof Element && !event.target.closest("[data-component-wrapper]")) {
              setSelectedComponentId("");
              setTutorId("");
            }
          }}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <div
            data-canvas-scene=""
            className="relative shrink-0"
            style={{
              width: sceneWidth,
              height: sceneHeight,
              transform: `translate(${canvasOffset.x}px, ${canvasOffset.y}px) scale(${canvasZoom})`,
              transformOrigin: "0 0",
            }}
          >
          {/* Render all placed components */}
          {placedComponents.map((component) => (
            <div
              key={component.instanceId}
              data-component-wrapper=""
              onClickCapture={() => inspectPart(component.instanceId)}
              onDoubleClick={() => {
                handleWaterChamberDoubleClick(component);
                handleDHT11DoubleClick(component);
                handleDHT22DoubleClick(component);
                handlePIRDoubleClick(component);
                handleMQ2DoubleClick(component);
              }}
            >
              <UniversalComponent
                component={component}
                isSimulating={isSimulating}
                isDraggable={!isSimulating}
                isDragging={draggingComponent === component.instanceId}
                onPointerDown={handleComponentPointerDown}
                onPointerMove={handleComponentPointerMove}
                onPointerUp={handleComponentPointerUp}
                onPointerCancel={handleComponentPointerUp}
                onButtonInput={(instanceId, pressed) => {
                  if (isStm32Target) stm32RuntimeRef.current?.setButtonInput(instanceId, pressed);
                  else esp32RuntimeRef.current?.setButtonInput(instanceId, pressed);
                  setPlacedComponents((parts) => parts.map((part) =>
                    part.instanceId === instanceId
                      ? { ...part, props: { ...part.props, isPressed: pressed } }
                      : part,
                  ));
                }}
                pinState={
                  isSimulating
                    ? (() => {
                      const state = getPinState(component.instanceId);
                      console.log(
                        `🔍 Component ${component.name} pinState = ${state}`,
                      );
                      // TEST MODE: Check if LED is in test mode
                      if (
                        component.id.includes("led") &&
                        component.props?.testMode && !avr8jsEmulator
                      ) {
                        console.log(
                          `🧪 TEST MODE: LED ${component.name} forced to glow`,
                        );
                        return true;
                      }
                      return state;
                    })()
                    : false
                }
                servoAngle={
                  // 🦾 Pass servo angle from state for servo components
                  component.id.includes("servo") && isSimulating
                    ? servoAngles[component.instanceId] ?? 90
                    : undefined
                }
              />

              {/* Delete button for components */}
              {!isSimulating && (
                <button
                  className={`absolute z-50 flex h-7 w-7 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-md transition-all duration-150 hover:border-destructive hover:bg-destructive hover:text-destructive-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selectedComponentId === component.instanceId ? "pointer-events-auto scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0"}`}
                  style={{ left: component.x + component.width - 34, top: component.y + 6 }}
                  tabIndex={selectedComponentId === component.instanceId ? 0 : -1}
                  aria-hidden={selectedComponentId !== component.instanceId}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedComponentId("");
                    setTutorId("");
                    removeComponent(component.instanceId);
                  }}
                  title={`Delete ${component.name}`}
                  aria-label={`Delete ${component.name}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}

              {/* INVISIBLE pin hit-areas - only highlight on hover/click */}
              {component.pins.map((pin) => {
                const absolutePos = getAbsolutePinPosition(component, pin.id);
                if (!absolutePos) return null;

                const pinFullId = `${component.instanceId}-${pin.id}`;
                const isActivePin = drawingWire?.startPinId === pinFullId;
                const pinColor = pin.type === "power"
                  ? "bg-red-500"
                  : pin.type === "ground"
                    ? "bg-slate-700"
                    : pin.type === "data"
                      ? "bg-amber-500"
                      : "bg-sky-500";

                // Check if this pin has a wire connected
                const hasWire = wires.some(
                  wire => wire.startPinId === pinFullId || wire.endPinId === pinFullId
                );

                return (
                  <div
                    key={pinFullId}
                    className={"absolute z-20 group " + (marked.has(pinFullId) ? "border-b-2 border-violet-600" : "")}
                    style={{
                      left: `${absolutePos.x - 6}px`,
                      top: `${absolutePos.y - 6}px`,
                      width: "12px",
                      height: "12px",
                    }}
                  >
                    <button
                      type="button"
                      aria-label={`Wire to ${component.name} ${pin.label}`}
                      className={`absolute inset-[2px] rounded-full border border-white/90 cursor-crosshair shadow-sm transition-all hover:scale-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActivePin
                        ? "bg-green-500 scale-150 shadow-lg ring-2 ring-green-300"
                        : hasWire
                          ? "bg-blue-500 scale-110"
                          : pinColor
                        }`}
                      style={{
                        boxShadow: isActivePin
                          ? "0 0 12px rgba(34, 197, 94, 0.9)"
                          : hasWire
                            ? "0 0 6px rgba(59, 130, 246, 0.7)"
                            : "0 1px 4px rgba(15, 23, 42, 0.3)",
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePinClick(component, pin.id, pin.x, pin.y);
                      }}
                      title={pin.warning ? `${pin.label} — ${pin.warning}` : pin.label}
                    />
                  </div>
                );
              })}
            </div>
          ))}
          {/* Water Chamber Turbidity Editor Panel */}
          {editingWaterChamber && (() => {
            const waterChamber = placedComponents.find(c => c.instanceId === editingWaterChamber);
            if (!waterChamber) return null;

            // Get turbidity quality label
            const getTurbidityLabel = (turbidity: number) => {
              if (turbidity <= 100) return { text: "Pure Water", color: "text-blue-600" };
              if (turbidity <= 300) return { text: "Slightly Turbid", color: "text-green-600" };
              if (turbidity <= 600) return { text: "Turbid", color: "text-yellow-600" };
              if (turbidity <= 900) return { text: "Very Turbid", color: "text-orange-600" };
              return { text: "Dirty Water", color: "text-red-600" };
            };

            const label = getTurbidityLabel(waterChamberTurbidity);

            return (
              <>
                {/* Backdrop - click to close */}
                <div
                  className="absolute inset-0 bg-black bg-opacity-10 z-[2000]"
                  onClick={closeWaterChamberEditor}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') closeWaterChamberEditor();
                  }}
                  tabIndex={0}
                />

                {/* Editing Panel */}
                <div
                  className="absolute bg-gray-800 text-white rounded-lg shadow-2xl p-4 z-[2001]"
                  style={{
                    left: `${waterChamber.x + waterChamber.width / 2}px`,
                    top: `${waterChamber.y - 120}px`,
                    transform: 'translateX(-50%)',
                    minWidth: '400px',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Header */}
                  <div className="flex items-center justify-between mb-3 pb-2 border-b border-gray-600">
                    <h3 className="font-bold text-lg flex items-center gap-2">
                      💧 Editing Water Chamber
                    </h3>
                    <button
                      onClick={closeWaterChamberEditor}
                      className="text-gray-400 hover:text-white transition-colors"
                    >
                      ✕
                    </button>
                  </div>

                  {/* Turbidity Label */}
                  <div className="mb-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-gray-300">Turbidity:</span>
                      <span className={`font-bold text-lg ${label.color}`}>
                        {label.text}
                      </span>
                    </div>
                    <div className="text-xs text-gray-400 text-right">
                      {waterChamberTurbidity.toFixed(0)} NTU
                    </div>
                  </div>

                  {/* Slider */}
                  <div className="mb-2">
                    <input
                      type="range"
                      min="0"
                      max="1000"
                      step="10"
                      value={waterChamberTurbidity}
                      onChange={(e) => handleTurbidityChange(parseFloat(e.target.value))}
                      className="w-full h-2 bg-gradient-to-r from-blue-500 via-yellow-500 to-red-600 rounded-lg appearance-none cursor-pointer"
                      style={{
                        accentColor: '#3b82f6',
                      }}
                    />
                  </div>

                  {/* Scale Labels */}
                  <div className="flex justify-between text-xs text-gray-400 mt-1">
                    <span>0 NTU<br />(Pure)</span>
                    <span className="text-center">500 NTU<br />(Medium)</span>
                    <span className="text-right">1000 NTU<br />(Dirty)</span>
                  </div>

                  {/* Instructions */}
                  <div className="mt-3 pt-3 border-t border-gray-600 text-xs text-gray-400">
                    💡 Tip: Adjust the slider to change water turbidity. Connected sensors will reflect this change.
                  </div>
                </div>
              </>
            );
          })()}

          {/* DHT11 Temperature/Humidity Editor Panel (same style as Water Chamber) */}
          {editingDHT11 && (() => {
            const dht11Component = placedComponents.find(c => c.instanceId === editingDHT11);
            if (!dht11Component) return null;

            // Get temperature label
            const getTempLabel = (temp: number) => {
              if (temp <= 10) return { text: "Cold", color: "text-blue-400" };
              if (temp <= 20) return { text: "Cool", color: "text-cyan-400" };
              if (temp <= 30) return { text: "Warm", color: "text-green-400" };
              if (temp <= 40) return { text: "Hot", color: "text-orange-400" };
              return { text: "Very Hot", color: "text-red-500" };
            };

            // Get humidity label
            const getHumidityLabel = (humidity: number) => {
              if (humidity <= 30) return { text: "Dry", color: "text-yellow-400" };
              if (humidity <= 50) return { text: "Comfortable", color: "text-green-400" };
              if (humidity <= 70) return { text: "Humid", color: "text-blue-400" };
              return { text: "Very Humid", color: "text-blue-600" };
            };

            const tempLabel = getTempLabel(dht11Temperature);
            const humidityLabel = getHumidityLabel(dht11Humidity);

            return (
              <>
                {/* Backdrop - click to close */}
                <div
                  className="absolute inset-0 bg-black bg-opacity-10 z-[2000]"
                  onClick={closeDHT11Editor}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') closeDHT11Editor();
                  }}
                  tabIndex={0}
                />

                {/* Editing Panel - Compact size */}
                <div
                  className="absolute bg-gray-800 text-white rounded-lg shadow-2xl p-3 z-[2001]"
                  style={{
                    left: `${dht11Component.x + dht11Component.width / 2}px`,
                    top: `${dht11Component.y - 140}px`,
                    transform: 'translateX(-50%)',
                    width: '260px',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Header */}
                  <div className="flex items-center justify-between mb-2 pb-1 border-b border-gray-600">
                    <h3 className="font-bold text-sm">🌡️ DHT11 Sensor</h3>
                    <button
                      onClick={closeDHT11Editor}
                      className="text-gray-400 hover:text-white text-sm"
                    >
                      ✕
                    </button>
                  </div>

                  {/* Temperature Section */}
                  <div className="mb-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-gray-300">Temperature:</span>
                      <span className={`font-bold text-sm ${tempLabel.color}`}>
                        {dht11Temperature.toFixed(1)}°C
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="50"
                      step="0.1"
                      value={dht11Temperature}
                      onChange={(e) => handleDHT11TemperatureChange(parseFloat(e.target.value))}
                      className="w-full h-1.5 bg-gradient-to-r from-blue-500 via-green-400 to-red-500 rounded-lg appearance-none cursor-pointer"
                      style={{ accentColor: '#ef4444' }}
                    />
                    <div className="flex justify-between text-[10px] text-gray-500 mt-0.5">
                      <span>0°C</span>
                      <span>25°C</span>
                      <span>50°C</span>
                    </div>
                  </div>

                  {/* Humidity Section */}
                  <div className="mb-2">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-gray-300">Humidity:</span>
                      <span className={`font-bold text-sm ${humidityLabel.color}`}>
                        {dht11Humidity.toFixed(1)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="20"
                      max="90"
                      step="0.1"
                      value={dht11Humidity}
                      onChange={(e) => handleDHT11HumidityChange(parseFloat(e.target.value))}
                      className="w-full h-1.5 bg-gradient-to-r from-yellow-400 via-green-400 to-blue-500 rounded-lg appearance-none cursor-pointer"
                      style={{ accentColor: '#3b82f6' }}
                    />
                    <div className="flex justify-between text-[10px] text-gray-500 mt-0.5">
                      <span>20%</span>
                      <span>55%</span>
                      <span>90%</span>
                    </div>
                  </div>
                </div>
              </>
            );
          })()}

          {/* DHT22 Temperature/Humidity Editor Panel (HIGH PRECISION - extended ranges) */}
          {editingDHT22 && (() => {
            const dht22Component = placedComponents.find(c => c.instanceId === editingDHT22);
            if (!dht22Component) return null;

            // Get temperature label (extended range for DHT22: -40 to 80°C)
            const getTempLabel = (temp: number) => {
              if (temp <= -20) return { text: "Frigid", color: "text-indigo-400" };
              if (temp <= 0) return { text: "Freezing", color: "text-blue-400" };
              if (temp <= 15) return { text: "Cold", color: "text-cyan-400" };
              if (temp <= 25) return { text: "Comfortable", color: "text-green-400" };
              if (temp <= 35) return { text: "Warm", color: "text-yellow-400" };
              if (temp <= 50) return { text: "Hot", color: "text-orange-400" };
              return { text: "Very Hot", color: "text-red-500" };
            };

            // Get humidity label (extended range for DHT22: 0-100%)
            const getHumidityLabel = (humidity: number) => {
              if (humidity <= 20) return { text: "Very Dry", color: "text-orange-400" };
              if (humidity <= 40) return { text: "Dry", color: "text-yellow-400" };
              if (humidity <= 60) return { text: "Comfortable", color: "text-green-400" };
              if (humidity <= 80) return { text: "Humid", color: "text-blue-400" };
              return { text: "Very Humid", color: "text-blue-600" };
            };

            const tempLabel = getTempLabel(dht22Temperature);
            const humidityLabel = getHumidityLabel(dht22Humidity);

            return (
              <>
                {/* Backdrop - click to close */}
                <div
                  className="absolute inset-0 bg-black bg-opacity-10 z-[2000]"
                  onClick={closeDHT22Editor}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') closeDHT22Editor();
                  }}
                  tabIndex={0}
                />

                {/* Editing Panel - Ultra Compact */}
                <div
                  className="absolute bg-gray-800 text-white rounded-md shadow-xl p-1.5 z-[2001]"
                  style={{
                    left: `${dht22Component.x + dht22Component.width / 2}px`,
                    top: `${dht22Component.y - 75}px`,
                    transform: 'translateX(-50%)',
                    width: '180px',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Header */}
                  <div className="flex items-center justify-between mb-1 pb-0.5 border-b border-gray-600">
                    <span className="font-bold text-[10px]">🌡️ DHT22</span>
                    <button onClick={closeDHT22Editor} className="text-gray-400 hover:text-white text-[10px]">✕</button>
                  </div>

                  {/* Temperature */}
                  <div className="mb-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[9px] text-gray-400">Temp:</span>
                      <span className={`font-bold text-[10px] ${tempLabel.color}`}>{dht22Temperature.toFixed(1)}°C</span>
                    </div>
                    <input
                      type="range" min="-40" max="80" step="0.1"
                      value={dht22Temperature}
                      onChange={(e) => handleDHT22TemperatureChange(parseFloat(e.target.value))}
                      className="w-full h-1 bg-gradient-to-r from-indigo-600 via-green-400 to-red-500 rounded appearance-none cursor-pointer"
                    />
                  </div>

                  {/* Humidity */}
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[9px] text-gray-400">Humidity:</span>
                      <span className={`font-bold text-[10px] ${humidityLabel.color}`}>{dht22Humidity.toFixed(1)}%</span>
                    </div>
                    <input
                      type="range" min="0" max="100" step="0.1"
                      value={dht22Humidity}
                      onChange={(e) => handleDHT22HumidityChange(parseFloat(e.target.value))}
                      className="w-full h-1 bg-gradient-to-r from-orange-400 via-green-400 to-blue-500 rounded appearance-none cursor-pointer"
                    />
                  </div>
                </div>
              </>
            );
          })()}

          {/* PIR Motion Sensor Editor Panel */}
          {editingPIR && (() => {
            const pirComponent = placedComponents.find(c => c.instanceId === editingPIR);
            if (!pirComponent) return null;

            const pirEngine = getPIREngine();
            const isWarmingUp = pirEngine.isWarmingUp(editingPIR);
            const warmupProgress = pirEngine.getWarmupProgress(editingPIR);

            // Get motion status label
            const getMotionLabel = () => {
              if (isWarmingUp) return { text: `Warming Up (${warmupProgress.toFixed(0)}%)`, color: "text-amber-400" };
              if (pirMotionLevel >= (100 - pirSensitivity)) return { text: "🚶 MOTION!", color: "text-green-400" };
              return { text: "No Motion", color: "text-gray-400" };
            };

            const motionLabel = getMotionLabel();

            return (
              <>
                {/* Backdrop - click to close */}
                <div
                  className="absolute inset-0 bg-black bg-opacity-10 z-[2000]"
                  onClick={closePIREditor}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') closePIREditor();
                  }}
                  tabIndex={0}
                />

                {/* Editing Panel - Ultra Compact */}
                <div
                  className="absolute bg-gray-800 text-white rounded-md shadow-xl p-1 z-[2001]"
                  style={{
                    left: `${pirComponent.x + pirComponent.width / 2}px`,
                    top: `${pirComponent.y - 85}px`,
                    transform: 'translateX(-50%)',
                    width: '160px',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Header */}
                  <div className="flex items-center justify-between pb-0.5 border-b border-gray-600">
                    <span className="font-bold text-[9px]">🚶 PIR Sensor</span>
                    <button onClick={closePIREditor} className="text-gray-400 hover:text-white text-[9px]">✕</button>
                  </div>

                  {/* Mode Toggle (Human/Animal) - inline */}
                  <div className="flex gap-0.5 mt-1">
                    <button
                      onClick={() => handlePIRModeChange('human')}
                      className={`flex-1 py-0.5 rounded text-[8px] font-bold ${pirTriggerMode === 'human' ? 'bg-blue-500' : 'bg-gray-700'}`}
                    >👤</button>
                    <button
                      onClick={() => handlePIRModeChange('animal')}
                      className={`flex-1 py-0.5 rounded text-[8px] font-bold ${pirTriggerMode === 'animal' ? 'bg-green-500' : 'bg-gray-700'}`}
                    >🐕</button>
                    <span className={`flex-1 text-center text-[8px] font-bold py-0.5 ${motionLabel.color}`}>
                      {pirMotionLevel >= (100 - pirSensitivity) ? '🔴' : '⚫'}
                    </span>
                  </div>

                  {/* Motion Slider - compact */}
                  <div className="flex items-center gap-1 mt-1">
                    <span className="text-[7px] text-gray-400 w-6">Mov</span>
                    <input
                      type="range" min="0" max="100" step="1"
                      value={pirMotionLevel}
                      onChange={(e) => handlePIRMotionChange(parseInt(e.target.value))}
                      className="flex-1 bg-gradient-to-r from-gray-600 to-green-500 rounded appearance-none cursor-pointer"
                      style={{ height: '3px' }}
                      disabled={isWarmingUp}
                    />
                    <span className="text-[7px] text-gray-400 w-5">{pirMotionLevel}%</span>
                  </div>

                  {/* Sensitivity Slider - compact */}
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="text-[7px] text-gray-400 w-6">Sens</span>
                    <input
                      type="range" min="10" max="100" step="5"
                      value={pirSensitivity}
                      onChange={(e) => handlePIRSensitivityChange(parseInt(e.target.value))}
                      className="flex-1 bg-gradient-to-r from-gray-600 to-cyan-400 rounded appearance-none cursor-pointer"
                      style={{ height: '3px' }}
                    />
                    <span className="text-[7px] text-cyan-400 w-5">{pirSensitivity}%</span>
                  </div>

                  {/* Trigger Button - small */}
                  <button
                    onClick={handlePIRTrigger}
                    disabled={isWarmingUp}
                    className={`w-full py-0.5 mt-1 rounded text-[8px] font-bold ${isWarmingUp ? 'bg-gray-700 text-gray-500' : 'bg-green-600 hover:bg-green-500'}`}
                  >Trigger</button>

                  {/* Skip Warmup Button (only during warmup) */}
                  {isWarmingUp && (
                    <button
                      onClick={() => {
                        pirEngine.skipWarmup(editingPIR);
                        // Force re-render
                        setPirMotionLevel(prev => prev);
                      }}
                      className="w-full py-1 mt-1 rounded text-[9px] bg-amber-600 hover:bg-amber-500 text-white"
                    >
                      ⏭️ Skip Warmup
                    </button>
                  )}
                </div>
              </>
            );
          })()}
          {/* MQ-2 Gas Sensor Editor Panel */}
          {editingMQ2 && (() => {
            const mq2Component = placedComponents.find(c => c.instanceId === editingMQ2);
            if (!mq2Component) return null;

            const mq2Engine = getMQ2Engine();
            const sensorState = mq2Engine.getSensorState(editingMQ2);
            const isPreheat = sensorState?.isPreheat ?? false;

            // Get gas level label
            const getGasLabel = (ppm: number) => {
              if (ppm < 200) return { text: "Clean", color: "text-green-400", icon: "🌿" };
              if (ppm < 1000) return { text: "Low", color: "text-yellow-400", icon: "💨" };
              if (ppm < 5000) return { text: "Med", color: "text-orange-400", icon: "⚠️" };
              if (ppm < 10000) return { text: "High", color: "text-red-400", icon: "🔥" };
              if (ppm < 50000) return { text: "Danger", color: "text-red-600", icon: "☠️" };
              return { text: "MAX!", color: "text-red-700", icon: "💀" };
            };

            const gasLabel = getGasLabel(mq2GasPPM);
            const gasTypes: { value: GasType; label: string }[] = [
              { value: 'lpg', label: 'LPG' },
              { value: 'smoke', label: 'Smoke' },
              { value: 'methane', label: 'CH4' },
              { value: 'hydrogen', label: 'H2' },
              { value: 'propane', label: 'C3H8' },
              { value: 'co', label: 'CO' },
            ];

            return (
              <>
                {/* Backdrop */}
                <div
                  className="absolute inset-0 bg-black bg-opacity-10 z-[2000]"
                  onClick={closeMQ2Editor}
                  onKeyDown={(e) => { if (e.key === 'Escape') closeMQ2Editor(); }}
                  tabIndex={0}
                />

                {/* Ultra Compact Panel */}
                <div
                  className="absolute bg-gray-800 text-white rounded-md shadow-xl p-1.5 z-[2001]"
                  style={{
                    left: `${mq2Component.x + mq2Component.width / 2}px`,
                    top: `${mq2Component.y - 95}px`,
                    transform: 'translateX(-50%)',
                    width: '180px',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Header */}
                  <div className="flex items-center justify-between pb-0.5 border-b border-gray-600">
                    <span className="font-bold text-[9px]">💨 MQ-2</span>
                    <span className={`font-bold text-[8px] ${gasLabel.color}`}>{gasLabel.icon} {gasLabel.text}</span>
                    <button onClick={closeMQ2Editor} className="text-gray-400 hover:text-white text-[9px]">✕</button>
                  </div>

                  {/* Preheat indicator */}
                  {isPreheat && (
                    <div className="bg-amber-900 text-amber-300 text-[7px] text-center py-0.5 rounded mt-0.5">🔥 Preheating...</div>
                  )}

                  {/* Gas Type - inline */}
                  <div className="flex gap-0.5 mt-1">
                    {gasTypes.map(gas => (
                      <button
                        key={gas.value}
                        onClick={() => handleMQ2GasTypeChange(gas.value)}
                        className={`flex-1 py-0.5 rounded text-[7px] font-bold ${mq2GasType === gas.value ? 'bg-blue-500' : 'bg-gray-700 hover:bg-gray-600'}`}
                      >{gas.label}</button>
                    ))}
                  </div>

                  {/* Gas Level Slider */}
                  <div className="flex items-center gap-1 mt-1">
                    <span className="text-[7px] text-gray-400 w-5">PPM</span>
                    <input
                      type="range" min="0" max="100000" step="100"
                      value={mq2GasPPM}
                      onChange={(e) => handleMQ2GasPPMChange(parseFloat(e.target.value))}
                      className="flex-1 bg-gradient-to-r from-green-500 via-yellow-500 to-red-600 rounded appearance-none cursor-pointer"
                      style={{ height: '4px' }}
                      disabled={isPreheat}
                    />
                    <span className={`text-[7px] w-10 text-right font-bold ${gasLabel.color}`}>{mq2GasPPM >= 1000 ? `${(mq2GasPPM / 1000).toFixed(0)}k` : mq2GasPPM}</span>
                  </div>

                  {/* Threshold Slider */}
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="text-[7px] text-gray-400 w-5">THR</span>
                    <input
                      type="range" min="100" max="10000" step="100"
                      value={mq2Threshold}
                      onChange={(e) => handleMQ2ThresholdChange(parseFloat(e.target.value))}
                      className="flex-1 bg-gradient-to-r from-gray-600 to-cyan-400 rounded appearance-none cursor-pointer"
                      style={{ height: '3px' }}
                    />
                    <span className="text-[7px] text-cyan-400 w-10 text-right">{mq2Threshold}</span>
                  </div>

                  {/* ADC/Status row */}
                  {sensorState && (
                    <div className="flex justify-between items-center bg-gray-900 rounded px-1 py-0.5 mt-1 text-[7px]">
                      <span className="text-gray-400">ADC:<span className="text-green-400 font-mono ml-0.5">{sensorState.adcValue}</span></span>
                      <span className="text-gray-400">V:<span className="text-yellow-400 font-mono ml-0.5">{sensorState.analogVoltage.toFixed(2)}</span></span>
                      <span className={sensorState.digitalOutput ? 'text-red-500 font-bold' : 'text-gray-500'}>
                        {sensorState.digitalOutput ? '🔴' : '⚫'}
                      </span>
                    </div>
                  )}
                </div>
              </>
            );
          })()}

          {/* Wire SVG Layer */}
          <svg
            className="absolute inset-0 pointer-events-none"
            style={{ width: "100%", height: "100%", zIndex: 1000 }}
          >
            {/* Existing wires - MANUAL ROUTING with waypoints */}
            {wires.map((wire, wireIndex) => {
              const endpoints = getWireEndpoints(wire);
              if (!endpoints) return null; // Skip if components are missing

              // Use waypoint-based path if waypoints exist, otherwise use Manhattan routing
              const wirePath = (wire.waypoints && wire.waypoints.length > 0)
                ? createWaypointPath(wire)  // Manual routing with user-placed waypoints
                : createManhattanPath(wire); // Fallback to auto-routing for old wires
              const wireColor = marked.has(wire.startPinId) || marked.has(wire.endPinId)
                ? "#8b5cf6"
                : wire.color || getWireColor(wire, wireIndex);

              return (
                <g key={wire.id} className="pointer-events-auto">
                  <path
                    d={wirePath}
                    stroke="rgba(15, 23, 42, 0.16)"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    pointerEvents="none"
                  />
                  <path
                    d={wirePath}
                    stroke={wireColor}
                    strokeWidth={marked.has(wire.startPinId) || marked.has(wire.endPinId) ? 4.5 : 3.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    pointerEvents="none"
                  />
                  <path
                    d={wirePath}
                    stroke="white"
                    strokeWidth="1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    opacity="0.42"
                    pointerEvents="none"
                  />
                  <path
                    d={wirePath}
                    stroke="transparent"
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    className="cursor-pointer"
                    pointerEvents="stroke"
                    aria-label={isSimulating ? "Circuit wire" : "Click wire to remove"}
                    onClick={(e) => {
                      if (!isSimulating) {
                        e.stopPropagation();
                        removeWire(wire.id);
                      }
                    }}
                  />
                  <circle cx={endpoints.startX} cy={endpoints.startY} r="5.5" fill="white" opacity="0.92" pointerEvents="none" />
                  <circle cx={endpoints.endX} cy={endpoints.endY} r="5.5" fill="white" opacity="0.92" pointerEvents="none" />
                  <circle cx={endpoints.startX} cy={endpoints.startY} r="3.5" fill={wireColor} stroke="white" strokeWidth="1" pointerEvents="none" />
                  <circle cx={endpoints.endX} cy={endpoints.endY} r="3.5" fill={wireColor} stroke="white" strokeWidth="1" pointerEvents="none" />
                </g>
              );
            })}

            {/* Wire being drawn - shows waypoints */}
            {drawingWire && (
              <path
                d={createPreviewPath()}
                stroke="hsl(var(--accent))"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="5,5"
                fill="none"
                className="animate-pulse"
              />
            )}
          </svg>
          {/* Empty state message */}
          {placedComponents.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="mx-4 w-full max-w-lg rounded-2xl border bg-card/95 p-7 text-center shadow-lg backdrop-blur-sm sm:p-9">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <Sparkles className="h-6 w-6" />
                </div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-primary">Your virtual workbench</p>
                <h2 className="mb-2 text-2xl font-semibold">What would you like to build?</h2>
                <p className="mx-auto mb-6 max-w-md text-sm text-muted-foreground">
                  Describe a circuit and let the design assistant place available parts and suggest connections, or choose components yourself.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button onClick={() => toggleWorkspacePanel("assistant")}>
                    <Sparkles className="mr-2 h-4 w-4" />Describe a design
                  </Button>
                  <Button variant="outline" onClick={() => toggleWorkspacePanel("components")}>
                    <Plus className="mr-2 h-4 w-4" />Browse components
                  </Button>
                  <Button variant="ghost" onClick={() => setShowLibraryManager(true)}>
                    <Library className="mr-2 h-4 w-4" />Libraries
                  </Button>
                </div>
              </div>
            </div>
          )}
          </div>
        </div>
        </section>

        {activePanel && (
          <aside
            className="fixed inset-x-0 top-[68px] z-30 min-h-0 overflow-hidden border-t bg-card shadow-xl lg:static lg:h-full lg:border-l lg:border-t-0 lg:shadow-none"
            style={{ bottom: consoleExpanded ? consoleHeight : 32 }}
          >
            {activePanel === "assistant" && (
              <CircuitChat part={inspected} parts={placedComponents} open={activePanel === "assistant"}
                apply={applyDesign} canUndo={canUndo}
                undo={() => {if(canUndo){restoreDraft(last.before); setHistory(history.slice(0,-1));}}}
                wires={wires} code={currentCode} focus={focusPins} highlight={setFocusPins}
                select={inspectPart} close={() => setActivePanel(null)} />
            )}
            {activePanel === "components" && (
              <ComponentLibrary onClose={() => setActivePanel(null)} onAddComponent={handleAddComponent} />
            )}
            {activePanel === "code" && (
              <CodeEditor
                value={currentCode}
                boardName={activeStm32Profile?.name ?? (isEsp32Target ? "ESP32 DevKit V1" : "Arduino UNO")}
                compilerOutput={compilerOutput}
                simulationScreenshot={simulationScreenshot}
                runRequestId={esp32RunRequestId}
                onClose={() => setActivePanel(null)}
                onCompile={async (code, run) => {
                  setCurrentCode(code);
                  console.log('🎮 CodeEditor onCompile: Starting compilation...');
                  if (run && (isEsp32Target || isStm32Target)) setEsp32RunInProgress(true);
                  try {
                    const success = await handleUploadCode(code, run);
                    console.log('🎮 CodeEditor onCompile: Compilation result:', success);
                    return success;
                  } finally {
                    if (run && (isEsp32Target || isStm32Target)) setEsp32RunInProgress(false);
                  }
                }}
                onCodeChange={(code) => {
                  setCurrentCode(code);
                  setCompilerOutput("");
                  setSimulationScreenshot(null);
                }}
              />
            )}
          </aside>
        )}
      </main>

      <LibraryManager
        isOpen={showLibraryManager}
        onClose={() => setShowLibraryManager(false)}
      />

      {/* Serial Monitor at bottom */}
      <DebugConsole
        logs={debugLogs}
        isExpanded={consoleExpanded}
        height={consoleHeight}
        onToggle={() => setConsoleExpanded(!consoleExpanded)}
        onHeightChange={setConsoleHeight}
        onClear={() => setDebugLogs([])}
      />
    </div>
  );
};
