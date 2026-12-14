import React, { useEffect, useState } from 'react';
import { getSevenSegmentEngine, SevenSegmentDisplayBuffer, SegmentState } from '@/simulation/SevenSegmentEngine';

interface SevenSegmentComponentProps {
    x?: number;
    y?: number;
    instanceId: string;
    width?: number;
    height?: number;
    isSimulating?: boolean;
    digitCount?: number;
    showDecimalPoint?: boolean;
}

/**
 * Seven-Segment Display Component
 * 
 * Uses the USER's original SVG style with skewed/italic segments!
 * Segments glow red when ON, dark gray when OFF.
 */
const SevenSegmentComponent: React.FC<SevenSegmentComponentProps> = ({
    x = 0,
    y = 0,
    instanceId,
    width = 100,
    height = 150,
    isSimulating = false,
    digitCount = 1,
    showDecimalPoint = true,
}) => {
    const [displayBuffer, setDisplayBuffer] = useState<SevenSegmentDisplayBuffer | null>(null);

    // Subscribe to engine updates
    useEffect(() => {
        if (isSimulating) {
            const engine = getSevenSegmentEngine();

            // Get initial buffer
            const initialBuffer = engine.getDisplayBuffer(instanceId);
            if (initialBuffer) {
                setDisplayBuffer(initialBuffer);
                console.log(`🔢 SevenSegmentComponent: Initial buffer for ${instanceId}`, initialBuffer.digits[0]?.segments);
            }

            // Subscribe to updates
            const unsubscribe = engine.onUpdate((id, buffer) => {
                if (id === instanceId) {
                    console.log(`🔢 SevenSegmentComponent: Update received for ${instanceId}`, buffer.digits[0]?.segments);
                    setDisplayBuffer(buffer);
                }
            });

            return () => {
                unsubscribe();
            };
        }
    }, [isSimulating, instanceId]);

    // Colors - matching user's original style
    const SEGMENT_ON_COLOR = '#ff2222';      // Bright red when ON
    const SEGMENT_OFF_COLOR = '#4d4d4d';     // Dark gray when OFF (matches original SVG)
    const BACKGROUND_COLOR = '#000000';       // Black background (matches original)
    const MOUNTING_HOLE_COLOR = '#9b9b9b';    // Gray mounting holes (matches original)

    // Get current segment states
    const segments: SegmentState = displayBuffer?.digits[0]?.segments || {
        a: false, b: false, c: false, d: false, e: false, f: false, g: false, dp: false
    };

    // Check if display should be visible (blink support)
    const isVisible = displayBuffer?.blinkVisible ?? true;

    /**
     * Get segment color based on state
     */
    const getColor = (isOn: boolean): string => {
        return isOn ? SEGMENT_ON_COLOR : SEGMENT_OFF_COLOR;
    };

    /**
     * Get segment filter (glow effect when ON)
     */
    const getFilter = (isOn: boolean): string => {
        return isOn ? 'url(#segmentGlow)' : 'none';
    };

    return (
        <g transform={`translate(${x}, ${y})`}>
            {/* Glow filter definition */}
            <defs>
                <filter id="segmentGlow" x="-50%" y="-50%" width="200%" height="200%">
                    <feGaussianBlur stdDeviation="2" result="blur" />
                    <feFlood floodColor="#ff4444" floodOpacity="0.8" />
                    <feComposite in2="blur" operator="in" />
                    <feMerge>
                        <feMergeNode />
                        <feMergeNode in="SourceGraphic" />
                    </feMerge>
                </filter>
            </defs>

            {/* Background - matching original SVG */}
            <rect width="100" height="150" fill={BACKGROUND_COLOR} />

            {/* Mounting holes - matching original SVG */}
            <g fill={MOUNTING_HOLE_COLOR}>
                <circle cx="12" cy="10" r="4" />
                <circle cx="31" cy="10" r="4" />
                <circle cx="50" cy="10" r="4" />
                <circle cx="69" cy="10" r="4" />
                <circle cx="88" cy="10" r="4" />

                <circle cx="12" cy="140" r="4" />
                <circle cx="31" cy="140" r="4" />
                <circle cx="50" cy="140" r="4" />
                <circle cx="69" cy="140" r="4" />
                <circle cx="88" cy="140" r="4" />
            </g>

            {/* Seven Segment Display - USING USER'S ORIGINAL SKEWED STYLE */}
            {isVisible && (
                <g fill={SEGMENT_OFF_COLOR} transform="matrix(1, 0, -0.14, 1, 24, 25)">
                    {/* Segment A (top) */}
                    <path
                        d="M6,0 L44,0 L37,7 L13,7 Z"
                        fill={getColor(segments.a)}
                        style={{ filter: getFilter(segments.a) }}
                    />

                    {/* Segment F (top-left) */}
                    <path
                        d="M0,3 L10,10 L10,43 L5,48 L0,43 Z"
                        fill={getColor(segments.f)}
                        style={{ filter: getFilter(segments.f) }}
                    />

                    {/* Segment B (top-right) */}
                    <path
                        d="M50,3 L50,43 L45,48 L40,43 L40,10 Z"
                        fill={getColor(segments.b)}
                        style={{ filter: getFilter(segments.b) }}
                    />

                    {/* Segment G (middle) */}
                    <path
                        d="M8,50 L13,45 L37,45 L42,50 L37,55 L13,55 Z"
                        fill={getColor(segments.g)}
                        style={{ filter: getFilter(segments.g) }}
                    />

                    {/* Segment E (bottom-left) */}
                    <path
                        d="M0,57 L5,52 L10,57 L10,90 L0,100 Z"
                        fill={getColor(segments.e)}
                        style={{ filter: getFilter(segments.e) }}
                    />

                    {/* Segment C (bottom-right) */}
                    <path
                        d="M50,57 L50,100 L40,90 L40,57 L45,52 Z"
                        fill={getColor(segments.c)}
                        style={{ filter: getFilter(segments.c) }}
                    />

                    {/* Segment D (bottom) */}
                    <path
                        d="M13,93 L37,93 L44,100 L6,100 Z"
                        fill={getColor(segments.d)}
                        style={{ filter: getFilter(segments.d) }}
                    />

                    {/* Decimal Point */}
                    {showDecimalPoint && (
                        <circle
                            cx="55"
                            cy="97"
                            r="4"
                            fill={getColor(segments.dp)}
                            style={{ filter: getFilter(segments.dp) }}
                        />
                    )}
                </g>
            )}
        </g>
    );
};

export default SevenSegmentComponent;
export { SevenSegmentComponent };
