import React, { useEffect, useState } from 'react';
import { PlacedComponent } from '@/types/components';
import { getPIREngine } from '@/simulation/PIREngine';

interface PIRComponentProps {
    component: PlacedComponent;
    isSimulating: boolean;
    instanceId: string;
}

/**
 * PIR Motion Sensor Component
 * 
 * Displays a visual representation of the PIR sensor with:
 * - Real-time motion detection status
 * - Warmup progress indicator
 * - Color-coded status indicators
 * - Pulse animation when motion is detected
 * 
 * PIR Sensor Facts:
 * - Detects motion of warm bodies (humans, animals)
 * - Output: HIGH when motion detected, LOW otherwise
 * - Requires 30 second warmup period
 */
export const PIRComponent: React.FC<PIRComponentProps> = ({
    component,
    isSimulating,
    instanceId,
}) => {
    const [motionDetected, setMotionDetected] = useState<boolean>(false);
    const [warmupProgress, setWarmupProgress] = useState<number>(0);
    const [isWarmingUp, setIsWarmingUp] = useState<boolean>(false);
    const [triggerMode, setTriggerMode] = useState<'human' | 'animal'>('human');

    // Subscribe to PIR engine updates
    useEffect(() => {
        if (!isSimulating) {
            return;
        }

        const pirEngine = getPIREngine();

        // Get initial state
        const state = pirEngine.getSensorState(instanceId);
        if (state) {
            setMotionDetected(state.outputState);
            setIsWarmingUp(!state.warmupComplete);
            setTriggerMode(state.triggerMode);
        }

        // Subscribe to motion changes
        const unsubscribe = pirEngine.onChange((id, detected) => {
            if (id === instanceId) {
                setMotionDetected(detected);
            }
        });

        // Update warmup progress periodically
        const warmupInterval = setInterval(() => {
            const progress = pirEngine.getWarmupProgress(instanceId);
            setWarmupProgress(progress);
            setIsWarmingUp(pirEngine.isWarmingUp(instanceId));
        }, 500);

        console.log(`🚶 PIRComponent subscribed to ${instanceId}`);

        return () => {
            unsubscribe();
            clearInterval(warmupInterval);
        };
    }, [isSimulating, instanceId]);

    // Get status color based on state
    const getStatusColor = (): string => {
        if (isWarmingUp) return '#f59e0b'; // Amber - warming up
        if (motionDetected) return '#22c55e'; // Green - motion detected
        return '#6b7280'; // Gray - idle
    };

    // Get status text
    const getStatusText = (): string => {
        if (isWarmingUp) return `Warming... ${warmupProgress.toFixed(0)}%`;
        if (motionDetected) return '🚶 MOTION!';
        return 'No Motion';
    };

    // Get mode icon
    const getModeIcon = (): string => {
        return triggerMode === 'human' ? '👤' : '🐕';
    };

    return (
        <div className="relative w-full h-full">
            {/* Sensor visualization overlay during simulation */}
            {isSimulating && (
                <div className="absolute inset-0 flex flex-col items-center justify-start z-20 pointer-events-none">
                    {/* Status Display */}
                    <div
                        className={`
                            bg-gray-900/95 backdrop-blur-sm rounded-lg px-2 py-1 mt-1
                            border-2 transition-all duration-300
                            ${motionDetected ? 'border-green-400 shadow-lg shadow-green-400/50' :
                                isWarmingUp ? 'border-amber-400 shadow-lg shadow-amber-400/30' :
                                    'border-gray-600'}
                        `}
                        style={{ minWidth: '70px' }}
                    >
                        {/* Mode indicator */}
                        <div className="flex items-center justify-center gap-1 text-[10px] text-gray-400 mb-0.5">
                            <span>{getModeIcon()}</span>
                            <span>{triggerMode}</span>
                        </div>

                        {/* Status */}
                        <div className="flex items-center justify-center gap-1 text-xs font-mono">
                            <span
                                className="font-bold"
                                style={{ color: getStatusColor() }}
                            >
                                {getStatusText()}
                            </span>
                        </div>

                        {/* Warmup progress bar */}
                        {isWarmingUp && (
                            <div className="w-full h-1 bg-gray-700 rounded-full mt-1 overflow-hidden">
                                <div
                                    className="h-full bg-amber-400 transition-all duration-500"
                                    style={{ width: `${warmupProgress}%` }}
                                />
                            </div>
                        )}
                    </div>

                    {/* Motion detection pulse */}
                    {motionDetected && (
                        <div className="absolute inset-0 border-2 border-green-400 rounded-lg animate-ping opacity-50" />
                    )}

                    {/* Warmup indicator glow */}
                    {isWarmingUp && (
                        <div className="absolute inset-0 border-2 border-amber-400 rounded-lg animate-pulse opacity-30" />
                    )}
                </div>
            )}
        </div>
    );
};

export default PIRComponent;
