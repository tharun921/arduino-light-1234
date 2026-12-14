import React, { useState, useRef, useEffect } from "react";
import { PlacedComponent } from "@/types/components";
import LCDComponent from "./LCDComponent";
import OLEDComponent from "./OLEDComponent";
import { ServoComponent } from "./ServoComponent";
import { SevenSegmentComponent } from "./SevenSegmentComponent";
import { DHT11Component } from "./DHT11Component";
import { getLCDEngine } from "@/simulation/LCDEngine";
import { getOLEDEngine, OLEDDisplayBuffer } from "@/simulation/OLEDEngine";
import { getSevenSegmentEngine, SevenSegmentDisplayBuffer } from "@/simulation/SevenSegmentEngine";
import { getDHT11Engine } from "@/simulation/DHT11Engine";
import { getDHT22Engine } from "@/simulation/DHT22Engine";

interface UniversalComponentProps {
  component: PlacedComponent;
  isSimulating?: boolean;
  isDraggable?: boolean;
  isDragging?: boolean;
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>, instanceId: string) => void;
  onPointerMove?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerCancel?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onButtonInput?: (instanceId: string, pressed: boolean) => void;
  pinState?: boolean; // For LED glow effect
  servoAngle?: number; // For servo motor rotation (0-180°)
}

export const UniversalComponent: React.FC<UniversalComponentProps> = ({
  component,
  isSimulating = false,
  isDraggable = true,
  isDragging = false,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onButtonInput,
  pinState,
  servoAngle,
}) => {
  // 🦾 Servo arm refs for direct DOM manipulation
  const servoLineRef = useRef<SVGLineElement>(null);
  const servoTipRef = useRef<SVGCircleElement>(null);

  // 🦾 Direct DOM update when servo angle changes
  useEffect(() => {
    if (component.id.includes("servo") && isSimulating && servoLineRef.current && servoTipRef.current) {
      const angle = (servoAngle ?? 90) - 90; // Convert to rotation angle
      const angleRad = (angle * Math.PI) / 180;

      // Calculate end point
      const x2 = 50 + 40 * Math.cos(angleRad);
      const y2 = 50 + 40 * Math.sin(angleRad);

      // Directly update SVG attributes (bypasses React)
      servoLineRef.current.setAttribute('x2', x2.toString());
      servoLineRef.current.setAttribute('y2', y2.toString());
      servoTipRef.current.setAttribute('cx', x2.toString());
      servoTipRef.current.setAttribute('cy', y2.toString());

      console.log(`🎨 DIRECT DOM UPDATE: Servo → ${servoAngle}° (rotation: ${angle}°, x2: ${x2.toFixed(1)}, y2: ${y2.toFixed(1)})`);
    }
  }, [servoAngle, component.id, isSimulating]);

  // Enhanced debug logging
  if (component.id.includes("led")) {
    console.log(`🔍 UniversalComponent LED: ${component.name}`, {
      isSimulating,
      pinState,
      componentId: component.id,
      shouldGlow: isSimulating && pinState,
    });
  }

  // 🦾 Servo debug logging
  if (component.id.includes("servo")) {
    const rotation = (servoAngle ?? 90) - 90;
    console.log(`🦾 UniversalComponent SERVO: ${component.name}`, {
      isSimulating,
      servoAngle,
      rotation,
      transform: `rotate(${rotation}deg)`,
      componentId: component.id,
      instanceId: component.instanceId,
    });
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (isSimulating && component.id.includes("button")) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      onButtonInput?.(component.instanceId, true);
      return;
    }
    if (!isDraggable) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    onPointerDown?.(e, component.instanceId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    onPointerMove?.(e);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isSimulating && component.id.includes("button")) {
      onButtonInput?.(component.instanceId, false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    }
    onPointerUp?.(e);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isSimulating && component.id.includes("button")) onButtonInput?.(component.instanceId, false);
    onPointerCancel?.(e);
  };

  // Check if this is an LCD component
  const isLCD = component.id.includes("lcd") && !component.id.includes("oled");

  // Check if this is an OLED component
  const isOLED = component.id.includes("oled");

  // Get LCD display buffer - PRIORITIZE ENGINE WHEN SIMULATING (for scrolling, etc.)
  // Static text from props is only used when NOT simulating
  let lcdText = { line1: '', line2: '' };
  if (isLCD) {
    // CHANGED: When simulating, always use engine for real-time updates (scrolling, etc.)
    if (isSimulating) {
      const lcdEngine = getLCDEngine();
      const buffer = lcdEngine.getDisplayBuffer(component.instanceId);
      if (buffer && (buffer.line1 || buffer.line2)) {
        lcdText = buffer;
        // Note: buffer includes cursorRow, cursorCol, cursorVisible, blinkEnabled
        console.log(`📺 LCD text from engine (real-time) for ${component.instanceId}:`, buffer);
      }
    }
    // Fallback to static props when NOT simulating
    else if (component.props?.lcdText) {
      lcdText = component.props.lcdText as { line1: string; line2: string };
      console.log(`📺 LCD text from component props (static) for ${component.instanceId}:`, lcdText);
    }
  }

  // OLED display state
  const [oledBuffer, setOledBuffer] = useState<OLEDDisplayBuffer | null>(null);

  // Subscribe to OLED engine updates
  useEffect(() => {
    if (isOLED && isSimulating) {
      const oledEngine = getOLEDEngine();

      // Get initial buffer
      const initialBuffer = oledEngine.getDisplayBuffer(component.instanceId);
      if (initialBuffer) {
        setOledBuffer(initialBuffer);
      }

      // Subscribe to updates
      const unsubscribe = oledEngine.onUpdate((id, buffer) => {
        if (id === component.instanceId) {
          setOledBuffer(buffer);
        }
      });

      return () => {
        unsubscribe();
      };
    }
  }, [isOLED, isSimulating, component.instanceId]);

  // Check if this is a Seven-Segment component
  const isSevenSegment = component.id.includes("7segment") || component.id.includes("segment");

  // Check if this is a DHT11 component
  const isDHT11 = component.id.includes("dht11");

  // DHT11 sensor values for display
  const [dht11Values, setDHT11Values] = useState<{ temperature: number; humidity: number }>({ temperature: 25, humidity: 50 });

  // Subscribe to DHT11 engine updates
  useEffect(() => {
    if (isDHT11 && isSimulating) {
      const dht11Engine = getDHT11Engine();

      // Get initial values
      const values = dht11Engine.getValues(component.instanceId);
      if (values) {
        setDHT11Values(values);
      }

      // Subscribe to value changes and get unsubscribe function
      const unsubscribe = dht11Engine.onChange((id, temp, hum) => {
        if (id === component.instanceId) {
          setDHT11Values({ temperature: temp, humidity: hum });
        }
      });

      // Cleanup: unsubscribe when component unmounts or simulation stops
      return () => {
        unsubscribe();
      };
    }
  }, [isDHT11, isSimulating, component.instanceId]);

  // Check if this is a DHT22 component
  const isDHT22 = component.id.includes("dht22");

  // DHT22 sensor values for display
  const [dht22Values, setDHT22Values] = useState<{ temperature: number; humidity: number }>({ temperature: 22, humidity: 45 });

  // Subscribe to DHT22 engine updates
  useEffect(() => {
    if (isDHT22 && isSimulating) {
      const dht22Engine = getDHT22Engine();

      // Get initial values
      const values = dht22Engine.getValues(component.instanceId);
      if (values) {
        setDHT22Values(values);
      }

      // Subscribe to value changes and get unsubscribe function
      const unsubscribe = dht22Engine.onChange((id, temp, hum) => {
        if (id === component.instanceId) {
          setDHT22Values({ temperature: temp, humidity: hum });
        }
      });

      // Cleanup: unsubscribe when component unmounts or simulation stops
      return () => {
        unsubscribe();
      };
    }
  }, [isDHT22, isSimulating, component.instanceId]);

  // Get digit count from component props or default based on type
  const getDigitCount = (): number => {
    if (component.props?.digitCount) {
      return component.props.digitCount as number;
    }
    if (component.id.includes("4digit")) return 4;
    if (component.id.includes("2digit")) return 2;
    return 1;
  };

  // Seven-Segment display state
  const [sevenSegBuffer, setSevenSegBuffer] = useState<SevenSegmentDisplayBuffer | null>(null);

  // Subscribe to Seven-Segment engine updates
  useEffect(() => {
    console.log(`🔢 UniversalComponent useEffect: isSevenSegment=${isSevenSegment}, isSimulating=${isSimulating}, id=${component.instanceId}`);

    if (isSevenSegment && isSimulating) {
      const engine = getSevenSegmentEngine();

      console.log(`🔢 UniversalComponent: Subscribing to engine updates for ${component.instanceId}`);
      console.log(`🔢 UniversalComponent: Engine has ${engine.hasDisplays() ? 'displays' : 'NO displays'} registered`);

      // Don't register here - registration is done in SimulationCanvas.registerSevenSegmentComponents()
      // Just get the buffer and subscribe to updates

      // Get initial buffer
      const initialBuffer = engine.getDisplayBuffer(component.instanceId);
      if (initialBuffer) {
        console.log(`🔢 UniversalComponent: Got initial buffer for ${component.instanceId}`, initialBuffer.digits[0]?.segments);
        setSevenSegBuffer(initialBuffer);
      } else {
        console.log(`🔢 UniversalComponent: No buffer yet for ${component.instanceId}`);
      }

      // Subscribe to updates
      const unsubscribe = engine.onUpdate((id, buffer) => {
        if (id === component.instanceId) {
          console.log(`🔢 UniversalComponent: Buffer update for ${id}`, buffer.digits[0]?.segments);
          setSevenSegBuffer(buffer);
        }
      });

      return () => {
        unsubscribe();
      };
    }
  }, [isSevenSegment, isSimulating, component.instanceId]);

  // Render component with image or placeholder
  return (
    <div
      className={`absolute select-none ${isDraggable ? "cursor-grab active:cursor-grabbing" : "cursor-default"
        } ${isDragging ? "opacity-95 drop-shadow-xl" : "opacity-100"}`}
      style={{
        left: `${component.x}px`,
        top: `${component.y}px`,
        width: `${component.width}px`,
        height: `${component.height}px`,
        transform: component.rotation
          ? `rotate(${component.rotation}deg)`
          : undefined,
        zIndex: isDragging ? 1000 : 1,
        touchAction: isDraggable ? "none" : undefined,
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onDragStart={(event) => event.preventDefault()}
    >
      {/* Component Image or Placeholder */}
      <div className="relative w-full h-full">
        {isLCD ? (
          /* Render LCD with text from engine */
          <svg width={component.width} height={component.height} viewBox="0 0 180 80">
            <LCDComponent x={0} y={0} rotation={0} lcdText={lcdText} />
          </svg>
        ) : isOLED && isSimulating ? (
          /* Render OLED with pixel display during simulation */
          <svg width={component.width} height={component.height} viewBox="0 0 400 320" preserveAspectRatio="xMidYMid meet">
            <OLEDComponent
              x={0}
              y={0}
              rotation={0}
              instanceId={component.instanceId}
              width={400}
              height={320}
              isSimulating={isSimulating}
            />
          </svg>
        ) : isOLED ? (
          /* Show OLED image when not simulating */
          <img
            src={component.imagePath}
            alt={component.name}
            className="w-full h-full object-contain"
          />
        ) : isSevenSegment && isSimulating ? (
          /* Render Seven-Segment display during simulation */
          <svg
            width={component.width}
            height={component.height}
            viewBox="0 0 100 150"
            preserveAspectRatio="xMidYMid meet"
          >
            <SevenSegmentComponent
              x={0}
              y={0}
              instanceId={component.instanceId}
              width={100}
              height={150}
              isSimulating={isSimulating}
              digitCount={getDigitCount()}
              showDecimalPoint={true}
            />
          </svg>
        ) : isSevenSegment ? (
          /* Show Seven-Segment image when not simulating */
          <img
            src={component.imagePath}
            alt={component.name}
            className="w-full h-full object-contain"
          />
        ) : isDHT11 ? (
          /* DHT11 - Image only, popup editor is in SimulationCanvas (like Water Chamber) */
          <img
            src={component.imagePath}
            alt={component.name}
            className="w-full h-full object-contain"
          />
        ) : isDHT22 ? (
          /* DHT22 (High Precision) - Image only, popup editor is in SimulationCanvas */
          <img
            src={component.imagePath}
            alt={component.name}
            className="w-full h-full object-contain"
          />
        ) : component.imagePath ? (
          <>
            {/* ✅ SERVO: Use dedicated component with rotating horn */}
            {component.id.includes("servo") ? (
              <ServoComponent
                id={component.instanceId}  // ✅ CRITICAL: Unique ID prevents ghost arms
                angle={isSimulating ? (servoAngle ?? 90) : 90}
                width={component.width}
                height={component.height}
              />
            ) : (
              <img
                src={component.imagePath}
                alt={component.name}
                className="w-full h-full object-contain"
                onError={(e) => {
                  // Fallback to placeholder if image fails to load
                  e.currentTarget.style.display = "none";
                  e.currentTarget.nextElementSibling?.classList.remove("hidden");
                }}
              />
            )}
            {/^led-(red|yellow|green|blue)$/.test(component.id) && isSimulating && (
              <div className="absolute pointer-events-none z-10 rounded-full"
                style={{left:"10%",top:"10%",width:"80%",height:"60%",
                  color: component.id === "led-green" ? "lime" : component.id.slice(4),
                  background: pinState ? "currentColor" : "rgba(0,0,0,.65)",
                  boxShadow: pinState ? "0 0 22px 6px currentColor" : "none"}} />
            )}

            {/* Enhanced Status indicator during simulation */}
            {isSimulating && (
              <div className="absolute top-1 right-1 flex items-center gap-1">
                <div
                  className={`w-4 h-4 rounded-full border-2 border-white shadow-md ${
                    // For sensors: show ON if simulation is running (they produce data)
                    (component.id.includes("hc-sr04") ||
                      component.id.includes("ultrasonic") ||
                      component.id.includes("dht") ||
                      component.id.includes("sensor") ||
                      component.id.includes("mq") ||
                      component.id.includes("lcd"))
                      ? "bg-green-500 animate-pulse"
                      // For Arduino: show ON if simulation is running
                      : component.id.includes("arduino")
                        ? "bg-green-500 animate-pulse"
                        // For other components: use pinState
                        : pinState
                          ? "bg-green-500 animate-pulse"
                          : "bg-red-500"
                    }`}
                />
                <div className="text-xs font-bold text-white bg-black px-1 rounded">
                  {/* Sensors, LCD, and Arduino always ON when simulating, others use pinState */}
                  {(component.id.includes("hc-sr04") ||
                    component.id.includes("ultrasonic") ||
                    component.id.includes("dht") ||
                    component.id.includes("sensor") ||
                    component.id.includes("mq") ||
                    component.id.includes("lcd") ||
                    component.id.includes("arduino"))
                    ? "ON"
                    : pinState
                      ? "ON"
                      : "OFF"}
                </div>
              </div>
            )}

            {/* Arduino boards show no visual effects during simulation */}

            {/* 🦾 SERVO MOTOR - Angle display (rotation handled by ServoComponent) */}
            {component.id.includes("servo") && isSimulating && (
              <div className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-xs font-bold text-blue-600 bg-white px-2 py-1 rounded shadow-md whitespace-nowrap z-50">
                {(servoAngle ?? 90).toFixed(0)}° [{((servoAngle ?? 90) - 90).toFixed(0)}°]
              </div>
            )}

            {/* DC Motor effects - Spinning animation (not servos) */}
            {component.id.includes("motor") &&
              !component.id.includes("servo") &&
              isSimulating &&
              pinState && (
                <div
                  className="absolute inset-0 border-2 border-blue-400 rounded bg-blue-400/20 pointer-events-none"
                  style={{
                    boxShadow: "0 0 15px rgba(59, 130, 246, 0.8)",
                    animation:
                      "spin 2s linear infinite, pulse 1s ease-in-out infinite alternate",
                  }}
                />
              )}

            {/* Buzzer effects - Sound waves animation */}
            {component.id.includes("buzzer") && isSimulating && pinState && (
              <>
                <div
                  className="absolute inset-0 rounded-full border-2 border-yellow-400 bg-yellow-400/20 pointer-events-none animate-ping"
                  style={{
                    boxShadow: "0 0 20px rgba(255, 193, 7, 0.8)",
                  }}
                />
                <div
                  className="absolute inset-0 rounded-full border border-yellow-300 pointer-events-none"
                  style={{
                    animation: "ping 0.5s ease-in-out infinite",
                    animationDelay: "0.2s",
                  }}
                />
              </>
            )}

            {/* Sensor effects - Data activity */}
            {(component.id.includes("dht") ||
              component.id.includes("ultrasonic") ||
              component.id.includes("pir") ||
              component.id.includes("sensor") ||
              component.id.includes("mq") ||
              component.id.includes("hc-sr04")) &&
              isSimulating &&
              pinState && (
                <div
                  className="absolute inset-0 border-2 border-green-400 rounded bg-green-400/20 pointer-events-none"
                  style={{
                    boxShadow: "0 0 10px rgba(34, 197, 94, 0.6)",
                    animation: "pulse 2s ease-in-out infinite",
                  }}
                />
              )}

            {/* Display effects - Screen glow */}
            {(component.id.includes("lcd") ||
              component.id.includes("oled") ||
              component.id.includes("display") ||
              component.id.includes("segment") ||
              component.id.includes("matrix")) &&
              isSimulating &&
              pinState && (
                <div
                  className="absolute inset-0 border-2 border-cyan-400 rounded bg-cyan-400/20 pointer-events-none"
                  style={{
                    boxShadow: "0 0 15px rgba(6, 182, 212, 0.7)",
                    animation: "pulse 3s ease-in-out infinite",
                  }}
                />
              )}

            {/* Communication module effects */}
            {(component.id.includes("bluetooth") ||
              component.id.includes("hc05") ||
              component.id.includes("esp") ||
              component.id.includes("wifi") ||
              component.id.includes("nrf") ||
              component.id.includes("rfid")) &&
              isSimulating &&
              pinState && (
                <div
                  className="absolute inset-0 border-2 border-purple-400 rounded bg-purple-400/20 pointer-events-none"
                  style={{
                    boxShadow: "0 0 12px rgba(147, 51, 234, 0.6)",
                    animation: "pulse 1.5s ease-in-out infinite",
                  }}
                />
              )}

            {/* Resistor effects - Current flow */}
            {component.id.includes("resistor") && isSimulating && pinState && (
              <div
                className="absolute inset-0 border-2 border-orange-400 rounded bg-orange-400/20 pointer-events-none"
                style={{
                  boxShadow: "0 0 10px rgba(249, 115, 22, 0.5)",
                  animation: "pulse 2s ease-in-out infinite",
                }}
              />
            )}

            {/* Capacitor effects */}
            {component.id.includes("capacitor") && isSimulating && pinState && (
              <div
                className="absolute inset-0 border-2 border-indigo-400 rounded bg-indigo-400/20 pointer-events-none"
                style={{
                  boxShadow: "0 0 8px rgba(99, 102, 241, 0.5)",
                  animation: "pulse 1.8s ease-in-out infinite",
                }}
              />
            )}

            {/* Button effects - Press indication */}
            {component.id.includes("button") && isSimulating && pinState && (
              <div
                className="absolute inset-0 border-2 border-red-400 rounded bg-red-400/30 pointer-events-none"
                style={{
                  boxShadow: "0 0 10px rgba(239, 68, 68, 0.7)",
                  animation: "pulse 0.5s ease-in-out infinite",
                }}
              />
            )}

            {/* Arduino board effects */}
            {component.id.includes("arduino") && isSimulating && (
              <div
                className="absolute inset-0 border-2 border-emerald-400 rounded bg-emerald-400/10 pointer-events-none"
                style={{
                  boxShadow: "0 0 15px rgba(16, 185, 129, 0.4)",
                  animation: "pulse 4s ease-in-out infinite",
                }}
              />
            )}
          </>
        ) : null}

        {/* Placeholder when image is not available */}
        <div
          className={`${component.imagePath ? "hidden" : ""
            } w-full h-full bg-gradient-to-br from-primary/20 to-primary/5 border-2 border-primary/30 rounded-lg flex flex-col items-center justify-center p-2`}
        >
          <div className="text-xs font-semibold text-center text-primary truncate w-full">
            {component.name}
          </div>
          <div className="text-[10px] text-center text-muted-foreground mt-1 truncate w-full">
            {component.category}
          </div>
          {isSimulating && (
            <div className="absolute top-1 right-1 w-2 h-2 rounded-full bg-green-500 animate-pulse" />
          )}
        </div>

      </div>

      {/* Component label */}
      <div className="absolute -bottom-5 left-0 right-0 text-[10px] text-center text-muted-foreground truncate">
        {component.name}
      </div>
    </div >
  );
};
