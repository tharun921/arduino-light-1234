/**
 * OLED 128x64 Display Component
 * 
 * Renders a 128x64 pixel OLED display using the actual SVG image
 * with a pixel overlay for simulation display.
 * 
 * OLED Technology Key Facts (from OLED-Info research):
 * - OLEDs are EMISSIVE displays - each pixel produces its own light
 * - No backlight needed (unlike LCD) → true blacks, infinite contrast
 * - Pixels that are off are truly OFF (0 light emission)
 * - Self-luminous pixels create a characteristic glow effect
 * - SSD1306 controller: 128x64 pixels, I2C interface
 * 
 * Features:
 * - Uses the actual oled-128x64.svg image
 * - Overlays real-time pixels from OLEDEngine during simulation
 * - Authentic OLED appearance (emissive pixels on pure black background)
 * - Pixel glow/bloom effect for realism
 * - Support for all Adafruit GFX drawing functions
 * - Proper contrast and color handling
 */

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { getOLEDEngine, OLEDDisplayBuffer } from '../../simulation/OLEDEngine';

interface OLEDComponentProps {
    x: number;
    y: number;
    rotation?: number;
    instanceId: string;
    width?: number;
    height?: number;
    isSimulating?: boolean;
}

// OLED display dimensions (pixel grid)
const DISPLAY_WIDTH = 128;
const DISPLAY_HEIGHT = 64;

// SVG original dimensions (from oled-128x64.svg viewBox)
const SVG_WIDTH = 400;
const SVG_HEIGHT = 320;

// Display screen area within the SVG
// From SVG analysis: The black rect starts at translate(10,65), then inner rect at (15,15) with 350x190
// So the actual pixel area is at:
//   globalX = 10 + 15 = 25
//   globalY = 65 + 15 = 80
//   width = 350
//   height = 190
const SCREEN_X = 25;      // Left edge of pixel area
const SCREEN_Y = 80;      // Top edge of pixel area
const SCREEN_W = 350;     // Pixel area width
const SCREEN_H = 190;     // Pixel area height

// Pixel sizing within the display area
const PIXEL_W = SCREEN_W / DISPLAY_WIDTH;   // ~2.73 per pixel
const PIXEL_H = SCREEN_H / DISPLAY_HEIGHT;  // ~2.97 per pixel

const OLEDComponent: React.FC<OLEDComponentProps> = ({
    x,
    y,
    rotation = 0,
    instanceId,
    width = 90,
    height = 70,
    isSimulating = false,
}) => {
    const [displayBuffer, setDisplayBuffer] = useState<OLEDDisplayBuffer | null>(null);

    // Subscribe to OLED updates
    useEffect(() => {
        if (!isSimulating) return;

        const oledEngine = getOLEDEngine();

        // Get initial state
        const initialBuffer = oledEngine.getDisplayBuffer(instanceId);
        if (initialBuffer) {
            setDisplayBuffer(initialBuffer);
        }

        // Subscribe to updates
        const unsubscribe = oledEngine.onUpdate((id, buffer) => {
            if (id === instanceId) {
                setDisplayBuffer(buffer);
            }
        });

        return () => {
            unsubscribe();
        };
    }, [instanceId, isSimulating]);

    // Map Arduino color names to OLED-realistic colors
    // Real OLED: self-emissive pixels with slight bloom
    const getPixelColor = useCallback((textColor: string, contrast: number): { fill: string; glow: string } => {
        const alpha = 0.85 + (contrast / 255) * 0.15;
        const glowAlpha = 0.3 + (contrast / 255) * 0.4;

        const colorMap: Record<string, { fill: string; glow: string }> = {
            'WHITE': {
                fill: `rgba(255, 255, 255, ${alpha})`,
                glow: `rgba(200, 220, 255, ${glowAlpha})`,
            },
            'YELLOW': {
                fill: `rgba(255, 255, 0, ${alpha})`,
                glow: `rgba(255, 255, 0, ${glowAlpha})`,
            },
            'BLUE': {
                fill: `rgba(50, 150, 255, ${alpha})`,
                glow: `rgba(50, 150, 255, ${glowAlpha})`,
            },
            'CYAN': {
                fill: `rgba(0, 255, 255, ${alpha})`,
                glow: `rgba(0, 255, 255, ${glowAlpha})`,
            },
            'GREEN': {
                fill: `rgba(0, 255, 0, ${alpha})`,
                glow: `rgba(0, 255, 0, ${glowAlpha})`,
            },
            'RED': {
                fill: `rgba(255, 50, 50, ${alpha})`,
                glow: `rgba(255, 50, 50, ${glowAlpha})`,
            },
            'MAGENTA': {
                fill: `rgba(255, 0, 255, ${alpha})`,
                glow: `rgba(255, 0, 255, ${glowAlpha})`,
            },
            'ORANGE': {
                fill: `rgba(255, 165, 0, ${alpha})`,
                glow: `rgba(255, 165, 0, ${glowAlpha})`,
            },
        };

        const key = (textColor || 'WHITE').toUpperCase();
        return colorMap[key] || colorMap['WHITE'];
    }, []);

    // Memoize pixel rendering for performance
    // Uses run-length encoding to batch adjacent pixels into single rect elements
    const pixelElements = useMemo(() => {
        if (!displayBuffer || !displayBuffer.isOn || !isSimulating) {
            return null;
        }

        const elements: JSX.Element[] = [];
        const contrast = displayBuffer.contrast;
        const textColor = displayBuffer.textColor?.toUpperCase() || 'WHITE';
        const { fill: pixelOnColor } = getPixelColor(textColor, contrast);

        // Render pixels using run-length encoding for efficiency
        // Instead of one rect per pixel, batch consecutive ON pixels in each row
        for (let py = 0; py < DISPLAY_HEIGHT; py++) {
            let runStart = -1;

            for (let px = 0; px <= DISPLAY_WIDTH; px++) {
                const isOn = px < DISPLAY_WIDTH && displayBuffer.pixels[px]?.[py];

                if (isOn && runStart === -1) {
                    runStart = px;
                } else if (!isOn && runStart !== -1) {
                    const runLength = px - runStart;

                    if (runLength > 0) {
                        elements.push(
                            <rect
                                key={`p-${runStart}-${py}`}
                                x={SCREEN_X + runStart * PIXEL_W}
                                y={SCREEN_Y + py * PIXEL_H}
                                width={runLength * PIXEL_W}
                                height={PIXEL_H}
                                fill={pixelOnColor}
                            />
                        );
                    }
                    runStart = -1;
                }
            }
        }

        return elements;
    }, [displayBuffer, isSimulating, getPixelColor]);

    // Calculate display rotation transform (0, 90, 180, 270 degrees)
    const displayRotation = displayBuffer?.rotation || 0;
    const displayRotationDeg = displayRotation * 90;

    // Calculate the center point for rotation (center of display area)
    const displayCenterX = SCREEN_X + SCREEN_W / 2;
    const displayCenterY = SCREEN_Y + SCREEN_H / 2;

    // Get glow filter color based on text color
    const glowFilterId = `oled-glow-${instanceId}`;
    const textColor = displayBuffer?.textColor?.toUpperCase() || 'WHITE';
    const contrast = displayBuffer?.contrast || 0x7F;
    const { glow: glowColor } = getPixelColor(textColor, contrast);

    // Check if display has any active pixels
    const hasActivePixels = pixelElements && pixelElements.length > 0;

    return (
        <g transform={`translate(${x}, ${y}) rotate(${rotation})`}>
            {/* SVG Filter for OLED pixel glow/bloom effect */}
            <defs>
                <filter id={glowFilterId} x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur in="SourceGraphic" stdDeviation="1.5" result="blur" />
                    <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                    </feMerge>
                </filter>
            </defs>

            {/* Use the actual OLED SVG image as background */}
            <image
                href="/components/oled-128x64.svg"
                x="0"
                y="0"
                width={width}
                height={height}
                preserveAspectRatio="xMidYMid meet"
            />

            {/* Overlay pixel display during simulation */}
            {isSimulating && (
                <svg
                    x="0"
                    y="0"
                    width={width}
                    height={height}
                    viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                    preserveAspectRatio="xMidYMid meet"
                >
                    {/* 
                     * OLED BLACK SCREEN LAYER
                     * OLEDs have true blacks because pixels that are off emit no light.
                     * This pure black layer covers the display area when ON.
                     */}
                    {displayBuffer?.isOn && (
                        <rect
                            x={SCREEN_X - 1}
                            y={SCREEN_Y - 1}
                            width={SCREEN_W + 2}
                            height={SCREEN_H + 2}
                            fill="#000000"
                            opacity="1"
                        />
                    )}

                    {/* 
                     * OLED PIXEL LAYER
                     * Each pixel is self-emissive (generates its own light).
                     * The glow filter simulates the characteristic OLED light bloom.
                     */}
                    {displayBuffer?.isOn && hasActivePixels && (
                        <g
                            filter={`url(#${glowFilterId})`}
                            style={{
                                transformOrigin: `${displayCenterX}px ${displayCenterY}px`,
                                transform: displayRotationDeg !== 0
                                    ? `rotate(${displayRotationDeg}deg)`
                                    : undefined,
                            }}
                        >
                            {pixelElements}
                        </g>
                    )}

                    {/* 
                     * SUBTLE SCREEN REFLECTION
                     * Simulates the slight glass reflection on OLED panels
                     */}
                    {displayBuffer?.isOn && (
                        <rect
                            x={SCREEN_X}
                            y={SCREEN_Y}
                            width={SCREEN_W}
                            height={SCREEN_H * 0.15}
                            fill="url(#oled-reflection)"
                            opacity="0.03"
                        />
                    )}

                    {/* Gradient for subtle reflection */}
                    <defs>
                        <linearGradient id="oled-reflection" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="white" stopOpacity="1" />
                            <stop offset="100%" stopColor="white" stopOpacity="0" />
                        </linearGradient>
                    </defs>
                </svg>
            )}
        </g>
    );
};

export default OLEDComponent;
