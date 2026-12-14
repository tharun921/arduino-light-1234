/**
 * DHT11 Temperature & Humidity Sensor Backend Engine
 * 
 * Simulates realistic DHT11 sensor behavior based on real protocol:
 * 
 * ═══════════════════════════════════════════════════════════════════
 * 🧠 HOW DHT11 WORKS (Real Hardware Understanding)
 * ═══════════════════════════════════════════════════════════════════
 * 
 * 1️⃣ THREE MAIN PARTS:
 *    - Humidity Sensor: Capacitive polymer with variable resistance
 *    - Temperature Sensor: NTC thermistor (resistance vs temperature)
 *    - Internal IC: ADC + microcontroller for digital output
 * 
 * 2️⃣ 40-BIT DATA FORMAT (5 bytes):
 *    Byte 1: Humidity Integer (0-100%)
 *    Byte 2: Humidity Decimal (always 0 for DHT11)
 *    Byte 3: Temperature Integer (0-50°C)
 *    Byte 4: Temperature Decimal (always 0 for DHT11)
 *    Byte 5: Checksum (sum of first 4 bytes)
 * 
 * 3️⃣ COMMUNICATION PROTOCOL (Single Wire):
 *    START:
 *      - Arduino pulls DATA LOW for ≥18ms (wake-up signal)
 *      - Arduino releases pin (pull-up makes it HIGH)
 *      - DHT11 pulls LOW for 80μs (response)
 *      - DHT11 pulls HIGH for 80μs (ready)
 *    
 *    DATA BITS (40 times):
 *      - LOW for 50μs (bit start)
 *      - HIGH for 26-28μs = "0"
 *      - HIGH for 70μs = "1"
 * 
 * 4️⃣ TIMING IS CRITICAL:
 *    - Same wire for 0 and 1 - difference is HIGH pulse duration
 *    - That's why libraries like DHT.h are needed
 *    - Minimum 2 second interval between reads
 * 
 * ═══════════════════════════════════════════════════════════════════
 * 🎮 WOKWI-STYLE SIMULATION
 * ═══════════════════════════════════════════════════════════════════
 * 
 * This engine simulates the DHT11 at a high level:
 * - Detects the 18ms START pulse from Arduino
 * - Generates 40-bit response with simulated values
 * - Uses UI sliders to set temperature/humidity (like Wokwi)
 * - Supports real DHT libraries (SimpleDHT, DHT.h, etc.)
 * 
 * Architecture modeled after UltrasonicEngine.ts and ServoEngine.ts
 */

// ═══════════════════════════════════════════════════════════════════
// STATE INTERFACE
// ═══════════════════════════════════════════════════════════════════

export interface DHT11SensorState {
    instanceId: string;
    dataPin: number;

    // Simulated sensor values (set via UI sliders)
    temperature: number;    // 0-50°C (DHT11 range)
    humidity: number;       // 20-90% (DHT11 range)

    // Protocol state machine
    state: DHT11State;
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

// DHT11 State Machine
export enum DHT11State {
    IDLE = 'IDLE',                  // Waiting for start signal
    WAIT_START_LOW = 'WAIT_START_LOW',   // Arduino pulling LOW
    WAIT_START_HIGH = 'WAIT_START_HIGH', // Arduino released, waiting for response
    RESPONSE_LOW = 'RESPONSE_LOW',  // DHT11 pulling LOW (80μs)
    RESPONSE_HIGH = 'RESPONSE_HIGH', // DHT11 pulling HIGH (80μs)
    SENDING_BIT_LOW = 'SENDING_BIT_LOW', // Bit start (50μs LOW)
    SENDING_BIT_HIGH = 'SENDING_BIT_HIGH', // Bit value (26-70μs HIGH)
    COMPLETE = 'COMPLETE',          // Transmission complete
    ERROR = 'ERROR'                 // Error state
}

// ═══════════════════════════════════════════════════════════════════
// DHT11 ENGINE CLASS
// ═══════════════════════════════════════════════════════════════════

export class DHT11Engine {
    private sensors: Map<string, DHT11SensorState> = new Map();
    private pinToSensor: Map<number, string> = new Map();
    private listeners: Array<(instanceId: string, temperature: number, humidity: number) => void> = [];

    // Callback to set pin level (injected by emulator)
    private setPinLevel?: (pin: number, level: number) => void;

    // Timing constants (in microseconds)
    private static readonly START_PULSE_MIN_US = 18000;  // 18ms minimum start pulse
    private static readonly RESPONSE_LOW_US = 80;        // 80μs response LOW
    private static readonly RESPONSE_HIGH_US = 80;       // 80μs response HIGH
    private static readonly BIT_START_LOW_US = 50;       // 50μs bit start
    private static readonly BIT_0_HIGH_US = 26;          // 26-28μs for bit "0"
    private static readonly BIT_1_HIGH_US = 70;          // 70μs for bit "1"
    private static readonly MIN_READ_INTERVAL_MS = 2000; // 2 seconds between reads

    constructor(setPinLevel?: (pin: number, level: number) => void) {
        this.setPinLevel = setPinLevel;
        console.log('🌡️ DHT11Engine initialized');
    }

    // ═══════════════════════════════════════════════════════════════════
    // LISTENER REGISTRATION
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Register a listener for DHT11 data changes
     * Called when temperature/humidity values are updated
     * Returns an unsubscribe function
     */
    onChange(callback: (instanceId: string, temperature: number, humidity: number) => void): () => void {
        if (!this.listeners.includes(callback)) {
            this.listeners.push(callback);
            console.log('✅ DHT11 listener registered (total:', this.listeners.length, ')');
        }
        // Return unsubscribe function
        return () => {
            const index = this.listeners.indexOf(callback);
            if (index > -1) {
                this.listeners.splice(index, 1);
                console.log('❌ DHT11 listener unregistered (remaining:', this.listeners.length, ')');
            }
        };
    }

    /**
     * Clear all listeners (called on simulation stop)
     */
    clearListeners(): void {
        this.listeners = [];
        console.log('🧹 DHT11 all listeners cleared');
    }

    /**
     * Notify all listeners of value changes
     */
    private notifyChange(instanceId: string, temperature: number, humidity: number): void {
        this.listeners.forEach(callback => {
            try {
                callback(instanceId, temperature, humidity);
            } catch (error) {
                console.error('DHT11 listener error:', error);
            }
        });
    }

    // ═══════════════════════════════════════════════════════════════════
    // SENSOR REGISTRATION
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Register a DHT11 sensor
     */
    registerSensor(instanceId: string, dataPin: number): void {
        const sensor: DHT11SensorState = {
            instanceId,
            dataPin,
            temperature: 25,        // Default: 25°C (room temperature)
            humidity: 50,           // Default: 50% humidity
            state: DHT11State.IDLE,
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

        console.log(`✅ DHT11 registered: ${instanceId} (DATA pin=${dataPin})`);
        console.log(`   📊 Default values: ${sensor.temperature}°C, ${sensor.humidity}%`);
    }

    /**
     * Unregister a DHT11 sensor
     */
    unregisterSensor(instanceId: string): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            this.pinToSensor.delete(sensor.dataPin);
            this.sensors.delete(instanceId);
            console.log(`❌ DHT11 unregistered: ${instanceId}`);
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // VALUE SETTERS (Called from UI sliders like Wokwi)
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Set temperature value (from UI slider)
     * Range: 0-50°C for DHT11
     */
    setTemperature(instanceId: string, temperature: number): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            // Clamp to DHT11 range
            sensor.temperature = Math.max(0, Math.min(50, temperature));
            console.log(`🌡️ [${instanceId}] Temperature set to ${sensor.temperature}°C`);
            this.notifyChange(instanceId, sensor.temperature, sensor.humidity);
        }
    }

    /**
     * Set humidity value (from UI slider)
     * Range: 20-90% for DHT11
     */
    setHumidity(instanceId: string, humidity: number): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            // Clamp to DHT11 range
            sensor.humidity = Math.max(20, Math.min(90, humidity));
            console.log(`💧 [${instanceId}] Humidity set to ${sensor.humidity}%`);
            this.notifyChange(instanceId, sensor.temperature, sensor.humidity);
        }
    }

    /**
     * Set both temperature and humidity at once
     */
    setValues(instanceId: string, temperature: number, humidity: number): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            sensor.temperature = Math.max(0, Math.min(50, temperature));
            sensor.humidity = Math.max(20, Math.min(90, humidity));
            console.log(`📊 [${instanceId}] Values: ${sensor.temperature}°C, ${sensor.humidity}%`);
            this.notifyChange(instanceId, sensor.temperature, sensor.humidity);
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // PIN CHANGE HANDLER (Integration with AVR Emulator)
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Handle pin state changes from Arduino
     * This is called when Arduino manipulates the DATA pin
     * 
     * @param pin - GPIO pin number
     * @param level - 0 (LOW) or 1 (HIGH)
     * @param timestamp - Current simulation time in microseconds
     */
    onPinChange(pin: number, level: number, timestamp: number): void {
        const sensorId = this.pinToSensor.get(pin);
        if (!sensorId) return;

        const sensor = this.sensors.get(sensorId);
        if (!sensor) return;

        // Only handle DATA pin changes
        if (pin !== sensor.dataPin) return;

        this.handleDataPinChange(sensor, level, timestamp);
    }

    /**
     * Handle DATA pin transitions
     * Implements the DHT11 protocol state machine
     */
    private handleDataPinChange(sensor: DHT11SensorState, level: number, timestamp: number): void {
        switch (sensor.state) {
            case DHT11State.IDLE:
                // Waiting for Arduino to pull LOW (start signal)
                if (level === 0) {
                    sensor.startPulseTime = timestamp;
                    sensor.state = DHT11State.WAIT_START_LOW;
                    console.log(`📡 [${sensor.instanceId}] Start pulse detected at ${timestamp}μs`);
                }
                break;

            case DHT11State.WAIT_START_LOW:
                // Arduino pulled LOW, now releasing (goes HIGH)
                if (level === 1 && sensor.startPulseTime !== null) {
                    const pulseWidth = timestamp - sensor.startPulseTime;
                    sensor.startPulseWidth = pulseWidth;

                    console.log(`📡 [${sensor.instanceId}] Start pulse width: ${pulseWidth}μs`);

                    // Validate minimum 18ms start pulse
                    if (pulseWidth >= DHT11Engine.START_PULSE_MIN_US) {
                        // Check minimum read interval
                        const timeSinceLastRead = Date.now() - sensor.lastReadTime;
                        if (timeSinceLastRead < DHT11Engine.MIN_READ_INTERVAL_MS && sensor.lastReadTime > 0) {
                            console.warn(`⚠️ [${sensor.instanceId}] Reading too fast! Wait ${DHT11Engine.MIN_READ_INTERVAL_MS - timeSinceLastRead}ms`);
                            sensor.lastError = 'Reading too fast (min 2 sec interval)';
                            sensor.state = DHT11State.ERROR;
                            return;
                        }

                        // Valid start pulse - prepare response
                        sensor.state = DHT11State.WAIT_START_HIGH;
                        this.prepareDataBuffer(sensor);
                        this.startResponse(sensor, timestamp);
                    } else {
                        console.warn(`⚠️ [${sensor.instanceId}] Start pulse too short: ${pulseWidth}μs (need ≥18000μs)`);
                        sensor.state = DHT11State.IDLE;
                        sensor.startPulseTime = null;
                    }
                }
                break;

            // Response states are handled by timing simulation
            default:
                break;
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // DATA PREPARATION (Build 40-bit response)
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Prepare the 5-byte data buffer
     * Format: [HumidityInt, HumidityDec, TempInt, TempDec, Checksum]
     */
    private prepareDataBuffer(sensor: DHT11SensorState): void {
        const humidityInt = Math.floor(sensor.humidity);
        const humidityDec = 0; // DHT11 doesn't have decimal humidity
        const tempInt = Math.floor(sensor.temperature);
        const tempDec = 0; // DHT11 doesn't have decimal temperature
        const checksum = (humidityInt + humidityDec + tempInt + tempDec) & 0xFF;

        sensor.dataBuffer = [humidityInt, humidityDec, tempInt, tempDec, checksum];
        sensor.bitIndex = 0;
        sensor.currentByte = 0;

        console.log(`📊 [${sensor.instanceId}] Data buffer prepared:`);
        console.log(`   Humidity: ${humidityInt}%`);
        console.log(`   Temperature: ${tempInt}°C`);
        console.log(`   Checksum: ${checksum}`);
        console.log(`   Raw bytes: [${sensor.dataBuffer.join(', ')}]`);
    }

    // ═══════════════════════════════════════════════════════════════════
    // RESPONSE SIMULATION (Wokwi-style high-level simulation)
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Start DHT11 response sequence
     * This is a high-level simulation that provides data to the Arduino library
     */
    private startResponse(sensor: DHT11SensorState, timestamp: number): void {
        sensor.isResponding = true;
        sensor.isActive = true;
        sensor.lastReadTime = Date.now();

        console.log(`📡 [${sensor.instanceId}] Starting response sequence...`);
        console.log(`   🌡️ Temperature: ${sensor.temperature}°C`);
        console.log(`   💧 Humidity: ${sensor.humidity}%`);

        // In Wokwi-style simulation, we simulate the entire response
        // The actual timing-critical protocol is handled by injecting
        // the correct pulse timings into the pin state

        // Simulate response: LOW for 80μs, HIGH for 80μs, then 40 bits
        this.simulateResponse(sensor);
    }

    /**
     * Simulate the complete DHT11 response
     * Generates pulse timings for the 40-bit data transmission
     */
    private simulateResponse(sensor: DHT11SensorState): void {
        if (!this.setPinLevel) {
            console.log(`⚠️ [${sensor.instanceId}] No setPinLevel callback - simulation only`);
            // Even without hardware, notify listeners of the "read"
            this.notifyChange(sensor.instanceId, sensor.temperature, sensor.humidity);
            sensor.state = DHT11State.COMPLETE;
            sensor.isResponding = false;
            return;
        }

        const pin = sensor.dataPin;
        let delay = 0;

        // Response LOW (80μs)
        setTimeout(() => {
            this.setPinLevel!(pin, 0);
        }, delay);
        delay += DHT11Engine.RESPONSE_LOW_US / 1000; // Convert to ms

        // Response HIGH (80μs)
        setTimeout(() => {
            this.setPinLevel!(pin, 1);
        }, delay);
        delay += DHT11Engine.RESPONSE_HIGH_US / 1000;

        // Send 40 bits (5 bytes × 8 bits)
        for (let byteIdx = 0; byteIdx < 5; byteIdx++) {
            const byte = sensor.dataBuffer[byteIdx];

            for (let bitIdx = 7; bitIdx >= 0; bitIdx--) {
                const bit = (byte >> bitIdx) & 1;

                // Bit start: LOW for 50μs
                setTimeout(() => {
                    this.setPinLevel!(pin, 0);
                }, delay);
                delay += DHT11Engine.BIT_START_LOW_US / 1000;

                // Bit value: HIGH for 26μs (0) or 70μs (1)
                const highDuration = bit === 0
                    ? DHT11Engine.BIT_0_HIGH_US
                    : DHT11Engine.BIT_1_HIGH_US;

                setTimeout(() => {
                    this.setPinLevel!(pin, 1);
                }, delay);
                delay += highDuration / 1000;
            }
        }

        // End transmission: return to idle (HIGH)
        setTimeout(() => {
            this.setPinLevel!(pin, 1);
            sensor.state = DHT11State.COMPLETE;
            sensor.isResponding = false;
            sensor.isActive = false;

            console.log(`✅ [${sensor.instanceId}] Response complete - 40 bits sent`);

            // Reset to IDLE after short delay
            setTimeout(() => {
                sensor.state = DHT11State.IDLE;
            }, 10);
        }, delay + 1);

        // Notify listeners
        this.notifyChange(sensor.instanceId, sensor.temperature, sensor.humidity);
    }

    // ═══════════════════════════════════════════════════════════════════
    // DIRECT DATA ACCESS (For simpler integration)
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Get current sensor values directly
     * This is used by simulation when actual protocol isn't needed
     */
    getValues(instanceId: string): { temperature: number; humidity: number } | null {
        const sensor = this.sensors.get(instanceId);
        if (!sensor) return null;

        return {
            temperature: sensor.temperature,
            humidity: sensor.humidity
        };
    }

    /**
     * Simulate a read operation (for high-level simulation)
     * Returns the 5-byte data buffer that would be transmitted
     */
    simulateRead(instanceId: string): number[] | null {
        const sensor = this.sensors.get(instanceId);
        if (!sensor) return null;

        // Update last read time
        sensor.lastReadTime = Date.now();

        // Prepare and return data buffer
        this.prepareDataBuffer(sensor);

        console.log(`📖 [${instanceId}] Simulated read: ${sensor.temperature}°C, ${sensor.humidity}%`);
        this.notifyChange(instanceId, sensor.temperature, sensor.humidity);

        return sensor.dataBuffer;
    }

    // ═══════════════════════════════════════════════════════════════════
    // UTILITY METHODS
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Get sensor state for debugging
     */
    getSensorState(instanceId: string): DHT11SensorState | undefined {
        return this.sensors.get(instanceId);
    }

    /**
     * Get all registered sensors
     */
    getAllSensors(): DHT11SensorState[] {
        return Array.from(this.sensors.values());
    }

    /**
     * Check if any DHT11 sensors are registered
     */
    hasSensors(): boolean {
        return this.sensors.size > 0;
    }

    /**
     * Reset sensor to default state
     */
    resetSensor(instanceId: string): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            sensor.state = DHT11State.IDLE;
            sensor.startPulseTime = null;
            sensor.startPulseWidth = null;
            sensor.bitIndex = 0;
            sensor.currentByte = 0;
            sensor.dataBuffer = [];
            sensor.isActive = false;
            sensor.isResponding = false;
            sensor.lastError = null;
            console.log(`🔄 [${instanceId}] DHT11 reset to default state`);
        }
    }

    /**
     * Reset all sensors
     */
    resetAll(): void {
        this.sensors.forEach((_, instanceId) => this.resetSensor(instanceId));
    }

    /**
     * Get data pin for a sensor instance
     */
    getDataPin(instanceId: string): number | undefined {
        return this.sensors.get(instanceId)?.dataPin;
    }

    /**
     * Find sensor by data pin
     */
    getSensorByPin(pin: number): DHT11SensorState | undefined {
        const instanceId = this.pinToSensor.get(pin);
        if (instanceId) {
            return this.sensors.get(instanceId);
        }
        return undefined;
    }

    /**
     * Set the pin level callback (for integration with emulator)
     */
    setSetPinLevel(callback: (pin: number, level: number) => void): void {
        this.setPinLevel = callback;
        console.log('✅ DHT11 setPinLevel callback registered');
    }
}

// ═══════════════════════════════════════════════════════════════════
// SINGLETON INSTANCE
// ═══════════════════════════════════════════════════════════════════

let dht11Engine: DHT11Engine | null = null;

export function getDHT11Engine(
    setPinLevel?: (pin: number, level: number) => void
): DHT11Engine {
    if (!dht11Engine) {
        dht11Engine = new DHT11Engine(setPinLevel);
    } else if (setPinLevel) {
        dht11Engine.setSetPinLevel(setPinLevel);
    }
    return dht11Engine;
}

export function resetDHT11Engine(): void {
    if (dht11Engine) {
        dht11Engine.resetAll();
    }
    dht11Engine = null;
}
