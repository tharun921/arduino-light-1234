/**
 * DHT22 (AM2302) Temperature & Humidity Sensor Backend Engine
 * 
 * High-precision sensor with better range than DHT11:
 * 
 * ═══════════════════════════════════════════════════════════════════
 * 🧠 DHT22 vs DHT11 DIFFERENCES
 * ═══════════════════════════════════════════════════════════════════
 * 
 * DHT22 Specifications:
 * - Temperature: -40°C to +80°C (±0.5°C accuracy)
 * - Humidity: 0-100% RH (±2% accuracy)
 * - Resolution: 0.1°C / 0.1% (16-bit, value × 10)
 * - Start pulse: 1ms minimum (vs 18ms for DHT11)
 * 
 * 40-BIT DATA FORMAT (5 bytes):
 *   Byte 1: Humidity HIGH byte (value × 10)
 *   Byte 2: Humidity LOW byte
 *   Byte 3: Temperature HIGH byte (value × 10, MSB = sign for negative)
 *   Byte 4: Temperature LOW byte
 *   Byte 5: Checksum
 * 
 * ═══════════════════════════════════════════════════════════════════
 */

// ═══════════════════════════════════════════════════════════════════
// STATE INTERFACE
// ═══════════════════════════════════════════════════════════════════

export interface DHT22SensorState {
    instanceId: string;
    dataPin: number;

    // Simulated sensor values (set via UI sliders)
    temperature: number;    // -40 to +80°C (DHT22 range)
    humidity: number;       // 0-100% (DHT22 range)

    // Protocol state machine
    state: DHT22State;
    startPulseTime: number | null;
    startPulseWidth: number | null;
    lastReadTime: number;

    // Data transmission state
    bitIndex: number;
    currentByte: number;
    dataBuffer: number[];   // 5 bytes of data to send

    // Status flags
    isActive: boolean;
    isResponding: boolean;
    lastError: string | null;

    // Callbacks
    onDataReady?: (temperature: number, humidity: number) => void;
}

// DHT22 State Machine
export enum DHT22State {
    IDLE = 'IDLE',
    WAIT_START_LOW = 'WAIT_START_LOW',
    WAIT_START_HIGH = 'WAIT_START_HIGH',
    RESPONSE_LOW = 'RESPONSE_LOW',
    RESPONSE_HIGH = 'RESPONSE_HIGH',
    SENDING_BIT_LOW = 'SENDING_BIT_LOW',
    SENDING_BIT_HIGH = 'SENDING_BIT_HIGH',
    COMPLETE = 'COMPLETE',
    ERROR = 'ERROR'
}

// ═══════════════════════════════════════════════════════════════════
// DHT22 ENGINE CLASS
// ═══════════════════════════════════════════════════════════════════

export class DHT22Engine {
    private sensors: Map<string, DHT22SensorState> = new Map();
    private pinToSensor: Map<number, string> = new Map();
    private listeners: Array<(instanceId: string, temperature: number, humidity: number) => void> = [];

    // Callback to set pin level (injected by emulator)
    private setPinLevel?: (pin: number, level: number) => void;

    // DHT22 Timing constants (different from DHT11!)
    private static readonly START_PULSE_MIN_US = 1000;   // 1ms minimum start pulse (vs 18ms for DHT11)
    private static readonly RESPONSE_LOW_US = 80;         // 80μs response LOW
    private static readonly RESPONSE_HIGH_US = 80;        // 80μs response HIGH
    private static readonly BIT_START_LOW_US = 50;        // 50μs bit start
    private static readonly BIT_0_HIGH_US = 26;           // 26-28μs for bit "0"
    private static readonly BIT_1_HIGH_US = 70;           // 70μs for bit "1"
    private static readonly MIN_READ_INTERVAL_MS = 2000;  // 2 seconds between reads

    constructor(setPinLevel?: (pin: number, level: number) => void) {
        this.setPinLevel = setPinLevel;
        console.log('🌡️ DHT22Engine initialized (High precision mode)');
    }

    // ═══════════════════════════════════════════════════════════════════
    // LISTENER REGISTRATION
    // ═══════════════════════════════════════════════════════════════════

    onChange(callback: (instanceId: string, temperature: number, humidity: number) => void): () => void {
        if (!this.listeners.includes(callback)) {
            this.listeners.push(callback);
            console.log('✅ DHT22 listener registered (total:', this.listeners.length, ')');
        }
        return () => {
            const index = this.listeners.indexOf(callback);
            if (index > -1) {
                this.listeners.splice(index, 1);
                console.log('❌ DHT22 listener unregistered (remaining:', this.listeners.length, ')');
            }
        };
    }

    clearListeners(): void {
        this.listeners = [];
        console.log('🧹 DHT22 all listeners cleared');
    }

    private notifyChange(instanceId: string, temperature: number, humidity: number): void {
        this.listeners.forEach(callback => {
            try {
                callback(instanceId, temperature, humidity);
            } catch (error) {
                console.error('DHT22 listener error:', error);
            }
        });
    }

    // ═══════════════════════════════════════════════════════════════════
    // SENSOR REGISTRATION
    // ═══════════════════════════════════════════════════════════════════

    registerSensor(instanceId: string, dataPin: number): void {
        const sensor: DHT22SensorState = {
            instanceId,
            dataPin,
            temperature: 22,        // Default: 22°C (room temperature)
            humidity: 45,           // Default: 45% humidity
            state: DHT22State.IDLE,
            startPulseTime: null,
            startPulseWidth: null,
            lastReadTime: 0,
            bitIndex: 0,
            currentByte: 0,
            dataBuffer: [],
            isActive: false,
            isResponding: false,
            lastError: null,
        };

        this.sensors.set(instanceId, sensor);
        this.pinToSensor.set(dataPin, instanceId);

        console.log(`✅ DHT22 registered: ${instanceId} (DATA pin=${dataPin})`);
        console.log(`   📊 Default values: ${sensor.temperature}°C, ${sensor.humidity}%`);
        console.log(`   📏 Range: Temp -40 to 80°C, Humidity 0 to 100%`);
    }

    unregisterSensor(instanceId: string): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            this.pinToSensor.delete(sensor.dataPin);
            this.sensors.delete(instanceId);
            console.log(`❌ DHT22 unregistered: ${instanceId}`);
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // VALUE SETTERS (Called from UI sliders)
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Set temperature value (from UI slider)
     * Range: -40 to +80°C for DHT22
     */
    setTemperature(instanceId: string, temperature: number): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            // Clamp to DHT22 range
            sensor.temperature = Math.max(-40, Math.min(80, temperature));
            console.log(`🌡️ [${instanceId}] DHT22 Temperature set to ${sensor.temperature.toFixed(1)}°C`);
            this.notifyChange(instanceId, sensor.temperature, sensor.humidity);
        }
    }

    /**
     * Set humidity value (from UI slider)
     * Range: 0-100% for DHT22
     */
    setHumidity(instanceId: string, humidity: number): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            // Clamp to DHT22 range
            sensor.humidity = Math.max(0, Math.min(100, humidity));
            console.log(`💧 [${instanceId}] DHT22 Humidity set to ${sensor.humidity.toFixed(1)}%`);
            this.notifyChange(instanceId, sensor.temperature, sensor.humidity);
        }
    }

    /**
     * Set both temperature and humidity at once
     */
    setValues(instanceId: string, temperature: number, humidity: number): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            sensor.temperature = Math.max(-40, Math.min(80, temperature));
            sensor.humidity = Math.max(0, Math.min(100, humidity));
            console.log(`📊 [${instanceId}] DHT22 Values: ${sensor.temperature.toFixed(1)}°C, ${sensor.humidity.toFixed(1)}%`);
            this.notifyChange(instanceId, sensor.temperature, sensor.humidity);
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // DATA PREPARATION (Build 40-bit response - DHT22 specific format)
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Prepare the 5-byte data buffer
     * DHT22 Format: 16-bit values (value × 10) for decimal precision
     * Temperature MSB bit 7 = sign (1 = negative)
     */
    private prepareDataBuffer(sensor: DHT22SensorState): void {
        // Humidity: value × 10 (e.g., 55.3% → 553)
        const humidityValue = Math.round(sensor.humidity * 10);
        const humidityHigh = (humidityValue >> 8) & 0xFF;
        const humidityLow = humidityValue & 0xFF;

        // Temperature: value × 10, with sign bit for negative
        let tempValue = Math.round(Math.abs(sensor.temperature) * 10);
        if (sensor.temperature < 0) {
            tempValue |= 0x8000; // Set MSB for negative
        }
        const tempHigh = (tempValue >> 8) & 0xFF;
        const tempLow = tempValue & 0xFF;

        // Checksum
        const checksum = (humidityHigh + humidityLow + tempHigh + tempLow) & 0xFF;

        sensor.dataBuffer = [humidityHigh, humidityLow, tempHigh, tempLow, checksum];
        sensor.bitIndex = 0;
        sensor.currentByte = 0;

        console.log(`📊 [${sensor.instanceId}] DHT22 Data buffer prepared:`);
        console.log(`   Humidity: ${sensor.humidity.toFixed(1)}% (raw: ${humidityValue})`);
        console.log(`   Temperature: ${sensor.temperature.toFixed(1)}°C (raw: ${tempValue})`);
        console.log(`   Checksum: ${checksum}`);
        console.log(`   Raw bytes: [${sensor.dataBuffer.join(', ')}]`);
    }

    // ═══════════════════════════════════════════════════════════════════
    // DIRECT DATA ACCESS
    // ═══════════════════════════════════════════════════════════════════

    getValues(instanceId: string): { temperature: number; humidity: number } | null {
        const sensor = this.sensors.get(instanceId);
        if (!sensor) return null;

        return {
            temperature: sensor.temperature,
            humidity: sensor.humidity
        };
    }

    getSensorState(instanceId: string): DHT22SensorState | undefined {
        return this.sensors.get(instanceId);
    }

    getAllSensors(): DHT22SensorState[] {
        return Array.from(this.sensors.values());
    }

    hasSensors(): boolean {
        return this.sensors.size > 0;
    }

    resetSensor(instanceId: string): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            sensor.state = DHT22State.IDLE;
            sensor.startPulseTime = null;
            sensor.startPulseWidth = null;
            sensor.bitIndex = 0;
            sensor.currentByte = 0;
            sensor.dataBuffer = [];
            sensor.isActive = false;
            sensor.isResponding = false;
            sensor.lastError = null;
            console.log(`🔄 [${instanceId}] DHT22 reset to default state`);
        }
    }

    resetAll(): void {
        this.sensors.forEach((_, instanceId) => this.resetSensor(instanceId));
    }

    getDataPin(instanceId: string): number | undefined {
        return this.sensors.get(instanceId)?.dataPin;
    }

    getSensorByPin(pin: number): DHT22SensorState | undefined {
        const instanceId = this.pinToSensor.get(pin);
        if (instanceId) {
            return this.sensors.get(instanceId);
        }
        return undefined;
    }

    setSetPinLevel(callback: (pin: number, level: number) => void): void {
        this.setPinLevel = callback;
        console.log('✅ DHT22 setPinLevel callback registered');
    }
}

// ═══════════════════════════════════════════════════════════════════
// SINGLETON INSTANCE
// ═══════════════════════════════════════════════════════════════════

let dht22Engine: DHT22Engine | null = null;

export function getDHT22Engine(
    setPinLevel?: (pin: number, level: number) => void
): DHT22Engine {
    if (!dht22Engine) {
        dht22Engine = new DHT22Engine(setPinLevel);
    } else if (setPinLevel) {
        dht22Engine.setSetPinLevel(setPinLevel);
    }
    return dht22Engine;
}

export function resetDHT22Engine(): void {
    if (dht22Engine) {
        dht22Engine.resetAll();
    }
    dht22Engine = null;
}
