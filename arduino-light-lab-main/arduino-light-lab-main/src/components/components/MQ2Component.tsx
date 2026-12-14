import React, { useState, useEffect } from "react";
import { getMQ2Engine, MQ2Engine, GasType } from "@/simulation/MQ2Engine";

interface MQ2ComponentProps {
    x: number;
    y: number;
    instanceId: string;
    width?: number;
    height?: number;
    isSimulating?: boolean;
}

/**
 * MQ2Component - Visual representation of the MQ-2 Gas & Smoke Sensor
 * 
 * Features:
 * - Shows gas level indicator (color changes based on PPM)
 * - Displays preheat status
 * - Shows digital alert indicator when threshold exceeded
 * - Animates sensor glow based on gas concentration
 */
export const MQ2Component: React.FC<MQ2ComponentProps> = ({
    x,
    y,
    instanceId,
    width = 150,
    height = 180,
    isSimulating = false,
}) => {
    // Sensor state
    const [gasPPM, setGasPPM] = useState(0);
    const [gasType, setGasType] = useState<GasType>('lpg');
    const [isPreheat, setIsPreheat] = useState(true);
    const [isAlert, setIsAlert] = useState(false);
    const [adcValue, setAdcValue] = useState(0);

    // Subscribe to MQ2 engine updates
    useEffect(() => {
        if (!isSimulating) {
            setGasPPM(0);
            setIsPreheat(true);
            setIsAlert(false);
            return;
        }

        const mq2Engine = getMQ2Engine();

        // Get initial state
        const state = mq2Engine.getSensorState(instanceId);
        if (state) {
            setGasPPM(state.gasPPM);
            setGasType(state.gasType);
            setIsPreheat(state.isPreheat);
            setIsAlert(state.digitalOutput);
            setAdcValue(state.adcValue);
        }

        // Subscribe to changes
        const unsubscribe = mq2Engine.onChange((id, state) => {
            if (id === instanceId) {
                setGasPPM(state.gasPPM);
                setGasType(state.gasType);
                setIsPreheat(state.isPreheat);
                setIsAlert(state.digitalOutput);
                setAdcValue(state.adcValue);
            }
        });

        return () => {
            unsubscribe();
        };
    }, [isSimulating, instanceId]);

    // Get gas level color
    const getGasColor = (ppm: number) => {
        if (ppm < 200) return "#22c55e";      // Green - Clean air
        if (ppm < 1000) return "#eab308";     // Yellow - Low gas
        if (ppm < 5000) return "#f97316";     // Orange - Moderate
        if (ppm < 10000) return "#ef4444";    // Red - High
        if (ppm < 50000) return "#dc2626";    // Dark red - Dangerous
        return "#7f1d1d";                      // Very dark red - Extreme
    };

    // Get gas level percentage for visual indicator (capped at 100%)
    const getGasPercent = (ppm: number) => {
        return Math.min(100, (ppm / 10000) * 100);
    };

    const gasColor = getGasColor(gasPPM);
    const gasPercent = getGasPercent(gasPPM);
    const gasTypeName = MQ2Engine.getGasTypeName(gasType);

    return (
        <svg
            width={width}
            height={height}
            viewBox="0 0 150 180"
            style={{ position: "absolute", left: x, top: y }}
        >
            {/* Sensor Body - PCB */}
            <rect
                x="10"
                y="20"
                width="100"
                height="140"
                rx="5"
                fill="#1a4d2e"
                stroke="#0d2818"
                strokeWidth="2"
            />

            {/* Metal Mesh Sensor Head */}
            <circle
                cx="60"
                cy="80"
                r="35"
                fill="#4a5568"
                stroke="#2d3748"
                strokeWidth="2"
            />

            {/* Mesh Pattern */}
            <g opacity="0.5">
                {[0, 10, 20, 30].map((offset) => (
                    <React.Fragment key={offset}>
                        <line
                            x1="30"
                            y1={55 + offset}
                            x2="90"
                            y2={55 + offset}
                            stroke="#718096"
                            strokeWidth="1"
                        />
                        <line
                            x1={35 + offset * 1.5}
                            y1="50"
                            x2={35 + offset * 1.5}
                            y2="110"
                            stroke="#718096"
                            strokeWidth="1"
                        />
                    </React.Fragment>
                ))}
            </g>

            {/* Gas Level Indicator - Glow Effect */}
            {isSimulating && !isPreheat && (
                <circle
                    cx="60"
                    cy="80"
                    r="30"
                    fill={gasColor}
                    opacity={0.3 + (gasPercent / 200)}
                    style={{
                        filter: `blur(${2 + gasPercent / 20}px)`,
                        animation: gasPPM > 1000 ? "pulse 1s ease-in-out infinite" : "none",
                    }}
                />
            )}

            {/* Preheat Indicator */}
            {isSimulating && isPreheat && (
                <>
                    <circle
                        cx="60"
                        cy="80"
                        r="28"
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="3"
                        strokeDasharray="8 4"
                        style={{
                            animation: "spin 2s linear infinite",
                        }}
                    />
                    <text
                        x="60"
                        y="85"
                        textAnchor="middle"
                        fontSize="10"
                        fill="#f59e0b"
                        fontWeight="bold"
                    >
                        HEATING
                    </text>
                </>
            )}

            {/* Alert LED */}
            <circle
                cx="95"
                cy="35"
                r="5"
                fill={isSimulating && isAlert ? "#ef4444" : "#6b7280"}
                style={{
                    filter: isSimulating && isAlert ? "drop-shadow(0 0 4px #ef4444)" : "none",
                    animation: isSimulating && isAlert ? "pulse 0.5s ease-in-out infinite" : "none",
                }}
            />

            {/* Power LED */}
            <circle
                cx="25"
                cy="35"
                r="4"
                fill={isSimulating ? "#22c55e" : "#6b7280"}
                style={{
                    filter: isSimulating ? "drop-shadow(0 0 3px #22c55e)" : "none",
                }}
            />

            {/* Gas Level Bar */}
            {isSimulating && !isPreheat && (
                <g>
                    <rect
                        x="15"
                        y="130"
                        width="90"
                        height="8"
                        rx="2"
                        fill="#374151"
                    />
                    <rect
                        x="15"
                        y="130"
                        width={Math.max(2, gasPercent * 0.9)}
                        height="8"
                        rx="2"
                        fill={gasColor}
                        style={{
                            transition: "width 0.3s ease-out",
                        }}
                    />
                </g>
            )}

            {/* Labels */}
            <text
                x="60"
                y="155"
                textAnchor="middle"
                fontSize="8"
                fill="#9ca3af"
            >
                {isSimulating ? (isPreheat ? "Preheating..." : `${gasPPM.toFixed(0)} ppm`) : "MQ-2"}
            </text>

            {/* Pin Labels */}
            <text x="115" y="83" fontSize="6" fill="#9ca3af">AOUT</text>
            <text x="115" y="91" fontSize="6" fill="#9ca3af">DOUT</text>
            <text x="115" y="99" fontSize="6" fill="#9ca3af">GND</text>
            <text x="115" y="107" fontSize="6" fill="#9ca3af">VCC</text>

            {/* Pin Connectors */}
            {[80, 88, 96, 104].map((pinY, index) => (
                <rect
                    key={index}
                    x="108"
                    y={pinY - 2}
                    width="12"
                    height="4"
                    fill="#c0c0c0"
                    stroke="#808080"
                    strokeWidth="0.5"
                />
            ))}

            {/* CSS Animations */}
            <style>
                {`
          @keyframes pulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.5; }
          }
          @keyframes spin {
            from { transform: rotate(0deg); transform-origin: 60px 80px; }
            to { transform: rotate(360deg); transform-origin: 60px 80px; }
          }
        `}
            </style>
        </svg>
    );
};

export default MQ2Component;
