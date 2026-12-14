import React, { useEffect, useState } from 'react';
import { PlacedComponent } from '@/types/components';
import { getDHT11Engine } from '@/simulation/DHT11Engine';

interface DHT11ComponentProps {
    component: PlacedComponent;
    isSimulating: boolean;
    instanceId: string;
}

/**
 * DHT11 Temperature & Humidity Sensor Component
 * 
 * Displays a visual representation of the DHT11 sensor with:
 * - Real-time temperature and humidity values
 * - Color-coded status indicators
 * - Pulse animation when actively reading
 * 
 * Based on research:
 * - Temperature range: 0-50°C
 * - Humidity range: 20-90%
 * - Update rate: ~2 seconds (delay(2000) recommended)
 */
export const DHT11Component: React.FC<DHT11ComponentProps> = ({
    component,
    isSimulating,
    instanceId,
}) => {
    const [temperature, setTemperature] = useState<number>(25);
    const [humidity, setHumidity] = useState<number>(50);
    const [isReading, setIsReading] = useState(false);

    // Subscribe to DHT11 engine updates
    useEffect(() => {
        if (!isSimulating) {
            return;
        }

        const dht11Engine = getDHT11Engine();

        // Get initial values
        const values = dht11Engine.getValues(instanceId);
        if (values) {
            setTemperature(values.temperature);
            setHumidity(values.humidity);
        }

        // Subscribe to value changes
        dht11Engine.onChange((id, temp, hum) => {
            if (id === instanceId) {
                setTemperature(temp);
                setHumidity(hum);

                // Show reading animation
                setIsReading(true);
                setTimeout(() => setIsReading(false), 500);
            }
        });

        console.log(`🌡️ DHT11Component subscribed to ${instanceId}`);
    }, [isSimulating, instanceId]);

    // Get temperature color based on value
    const getTempColor = (temp: number): string => {
        if (temp <= 10) return '#3b82f6'; // Blue - Cold
        if (temp <= 20) return '#06b6d4'; // Cyan - Cool
        if (temp <= 30) return '#facc15'; // Yellow - Warm
        if (temp <= 40) return '#f97316'; // Orange - Hot
        return '#ef4444'; // Red - Very Hot
    };

    // Get humidity color based on value
    const getHumidityColor = (hum: number): string => {
        if (hum <= 30) return '#facc15'; // Yellow - Dry
        if (hum <= 60) return '#22c55e'; // Green - Comfortable
        return '#3b82f6'; // Blue - Humid
    };

    return (
        <div className="relative w-full h-full">
            {/* Sensor visualization overlay during simulation */}
            {isSimulating && (
                <div className="absolute inset-0 flex flex-col items-center justify-start z-20 pointer-events-none">
                    {/* Temperature/Humidity Display */}
                    <div
                        className={`
                            bg-gray-900/95 backdrop-blur-sm rounded-lg px-2 py-1 mt-1
                            border-2 transition-all duration-300
                            ${isReading ? 'border-green-400 shadow-lg shadow-green-400/50' : 'border-gray-600'}
                        `}
                        style={{ minWidth: '60px' }}
                    >
                        {/* Temperature */}
                        <div className="flex items-center justify-center gap-1 text-xs font-mono">
                            <span className="text-gray-400">🌡</span>
                            <span
                                className="font-bold"
                                style={{ color: getTempColor(temperature) }}
                            >
                                {temperature}°C
                            </span>
                        </div>

                        {/* Humidity */}
                        <div className="flex items-center justify-center gap-1 text-xs font-mono">
                            <span className="text-gray-400">💧</span>
                            <span
                                className="font-bold"
                                style={{ color: getHumidityColor(humidity) }}
                            >
                                {humidity}%
                            </span>
                        </div>
                    </div>

                    {/* Reading indicator pulse */}
                    {isReading && (
                        <div className="absolute inset-0 border-2 border-green-400 rounded-lg animate-ping opacity-50" />
                    )}
                </div>
            )}
        </div>
    );
};

export default DHT11Component;
