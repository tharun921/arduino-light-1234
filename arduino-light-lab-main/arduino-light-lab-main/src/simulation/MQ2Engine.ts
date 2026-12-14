/**
 * MQ-2 Gas & Smoke Sensor Engine
 * 
 * Simulates realistic MQ-2 sensor behavior for Arduino simulation:
 * 
 * ═══════════════════════════════════════════════════════════════════
 * SENSOR SPECIFICATIONS (Simulated)
 * ═══════════════════════════════════════════════════════════════════
 * 
 * Detection Range: 0 - 100,000 ppm (parts per million)
 * Detectable Gases:
 *   - LPG (Liquefied Petroleum Gas)
 *   - Smoke
 *   - Methane (CH4)
 *   - Hydrogen (H2)
 *   - Propane
 *   - Butane
 *   - CO (Carbon Monoxide)
 * 
 * ═══════════════════════════════════════════════════════════════════
 * PHYSICS MODEL: PPM → Resistance → Voltage → ADC
 * ═══════════════════════════════════════════════════════════════════
 * 
 * 1. Sensor Resistance (Rs) calculation:
 *    Rs = R0 * (PPM / PPM_REF)^(-SENSITIVITY)
 *    
 *    Where:
 *    - R0 = Baseline resistance in clean air (~10kΩ)
 *    - PPM_REF = Reference PPM (1000 ppm for MQ-2)
 *    - SENSITIVITY = Gas sensitivity factor (~0.45 for LPG)
 * 
 * 2. Voltage divider output:
 *    Vout = VCC * (RL / (Rs + RL))
 *    
 *    Where:
 *    - VCC = Supply voltage (5V)
 *    - RL = Load resistance (10kΩ on most modules)
 * 
 * 3. ADC conversion (Arduino 10-bit):
 *    ADC = (Vout / VCC) * 1023
 * 
 * ═══════════════════════════════════════════════════════════════════
 * OUTPUT CHARACTERISTICS
 * ═══════════════════════════════════════════════════════════════════
 * 
 * ✅ Analog Output (AOUT):
 *    - Smooth voltage signal (0V - 5V)
 *    - No random fluctuation (noise-free for learning)
 *    - Direct proportional to gas concentration
 *    - Works with analogRead()
 * 
 * ✅ Digital Output (DOUT):
 *    - HIGH (1) when gas level exceeds threshold
 *    - LOW (0) when gas level is below threshold
 *    - Adjustable threshold via potentiometer (simulated)
 *    - Works with digitalRead()
 * 
 * ═══════════════════════════════════════════════════════════════════
 */

// ═══════════════════════════════════════════════════════════════════
// TYPES & INTERFACES
// ═══════════════════════════════════════════════════════════════════

export type GasType = 'lpg' | 'smoke' | 'methane' | 'hydrogen' | 'propane' | 'butane' | 'co';

export interface MQ2PinConfig {
    aout: number;    // Analog output pin (connected to Arduino A0-A5)
    dout: number;    // Digital output pin (connected to Arduino D2-D13)
    vcc: number;     // Power supply pin
    gnd: number;     // Ground pin
}

export interface MQ2SensorState {
    instanceId: string;
    pins: MQ2PinConfig;

    // User-controlled values
    gasPPM: number;              // Gas concentration in PPM (0 - 100,000)
    gasType: GasType;            // Type of gas being detected
    threshold: number;           // Digital output threshold PPM (adjustable)

    // Calculated values (physics model)
    sensorResistance: number;    // Rs in ohms
    analogVoltage: number;       // AOUT voltage (0-5V)
    adcValue: number;            // 10-bit ADC value (0-1023)
    digitalOutput: boolean;      // DOUT state (true = HIGH)

    // Sensor state
    isActive: boolean;           // Whether sensor is powered
    isPreheat: boolean;          // Preheat period (first 20 seconds)
    preheatStartTime: number;    // When preheat started
    lastUpdateTime: number;
}

// ═══════════════════════════════════════════════════════════════════
// MQ-2 ENGINE CLASS
// ═══════════════════════════════════════════════════════════════════

export class MQ2Engine {
    private sensors: Map<string, MQ2SensorState> = new Map();
    private pinToSensor: Map<number, string> = new Map();
    private listeners: Array<(instanceId: string, state: MQ2SensorState) => void> = [];

    // Callback to update Arduino pin values
    private onAnalogUpdate?: (pin: number, voltage: number) => void;
    private onDigitalUpdate?: (pin: number, level: 0 | 1) => void;

    // ═══════════════════════════════════════════════════════════════════
    // SENSOR PHYSICS CONSTANTS
    // ═══════════════════════════════════════════════════════════════════

    // Supply voltage
    private readonly VCC = 5.0;

    // Load resistance (RL) on module - typically 10kΩ
    private readonly RL = 10000;

    // Baseline resistance (R0) in clean air - calibrated value
    private readonly R0 = 10000;

    // Reference PPM for sensitivity curve
    private readonly PPM_REF = 1000;

    // Gas sensitivity coefficients (derived from MQ-2 datasheet curves)
    // Lower value = higher sensitivity
    private readonly GAS_SENSITIVITY: Record<GasType, number> = {
        lpg: 0.45,
        propane: 0.42,
        butane: 0.40,
        methane: 0.50,
        hydrogen: 0.38,
        smoke: 0.55,
        co: 0.60
    };

    // PPM range
    private readonly MIN_PPM = 0;
    private readonly MAX_PPM = 100000;

    // Preheat time in milliseconds (real MQ-2 needs 24-48 hours, we simulate 3 seconds)
    private readonly PREHEAT_TIME = 3000;

    // Default threshold for digital output (in PPM)
    private readonly DEFAULT_THRESHOLD = 1000;

    // ═══════════════════════════════════════════════════════════════════
    // CONSTRUCTOR
    // ═══════════════════════════════════════════════════════════════════

    constructor(
        onAnalogUpdate?: (pin: number, voltage: number) => void,
        onDigitalUpdate?: (pin: number, level: 0 | 1) => void
    ) {
        this.onAnalogUpdate = onAnalogUpdate;
        this.onDigitalUpdate = onDigitalUpdate;
        console.log('💨 MQ-2 Gas Sensor Engine initialized');

        // Periodic update for smooth simulation
        setInterval(() => {
            this.sensors.forEach(sensor => {
                this.updateSensorOutput(sensor);
            });
        }, 50); // 50ms refresh rate for smooth analog readings
    }

    setPinUpdateCallbacks(
        onAnalogUpdate?: (pin: number, voltage: number) => void,
        onDigitalUpdate?: (pin: number, level: 0 | 1) => void,
    ): void {
        this.onAnalogUpdate = onAnalogUpdate;
        this.onDigitalUpdate = onDigitalUpdate;
    }

    // ═══════════════════════════════════════════════════════════════════
    // EVENT LISTENERS
    // ═══════════════════════════════════════════════════════════════════

    onChange(callback: (instanceId: string, state: MQ2SensorState) => void): () => void {
        this.listeners.push(callback);
        return () => {
            const index = this.listeners.indexOf(callback);
            if (index > -1) {
                this.listeners.splice(index, 1);
            }
        };
    }

    private notifyChange(sensor: MQ2SensorState): void {
        this.listeners.forEach(callback => {
            try {
                callback(sensor.instanceId, sensor);
            } catch (e) {
                console.error('MQ2 listener error:', e);
            }
        });
    }

    // ═══════════════════════════════════════════════════════════════════
    // SENSOR REGISTRATION
    // ═══════════════════════════════════════════════════════════════════

    registerSensor(instanceId: string, pins: MQ2PinConfig): void {
        // Check if already registered
        if (this.sensors.has(instanceId)) {
            console.log(`💨 MQ-2 sensor already registered: ${instanceId}`);
            return;
        }

        const now = Date.now();

        const sensor: MQ2SensorState = {
            instanceId,
            pins,
            gasPPM: 0,             // Start with clean air
            gasType: 'lpg',        // Default to LPG
            threshold: this.DEFAULT_THRESHOLD,
            sensorResistance: this.R0,
            analogVoltage: 0,
            adcValue: 0,
            digitalOutput: false,
            isActive: true,
            isPreheat: true,
            preheatStartTime: now,
            lastUpdateTime: now
        };

        this.sensors.set(instanceId, sensor);
        this.pinToSensor.set(pins.aout, instanceId);
        this.pinToSensor.set(pins.dout, instanceId);

        console.log(`💨 MQ-2 sensor registered: ${instanceId}`);
        console.log(`   AOUT: Pin ${pins.aout}, DOUT: Pin ${pins.dout}`);
        console.log(`   Starting preheat period (${this.PREHEAT_TIME / 1000}s)...`);

        // Initial output calculation
        this.calculateOutput(sensor);
        this.updateSensorOutput(sensor);

        // Schedule preheat completion
        setTimeout(() => {
            if (this.sensors.has(instanceId)) {
                const s = this.sensors.get(instanceId)!;
                s.isPreheat = false;
                console.log(`💨 MQ-2 sensor ${instanceId} preheat complete - ready for readings`);
                this.notifyChange(s);
            }
        }, this.PREHEAT_TIME);
    }

    unregisterSensor(instanceId: string): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            this.pinToSensor.delete(sensor.pins.aout);
            this.pinToSensor.delete(sensor.pins.dout);
            this.sensors.delete(instanceId);
            console.log(`❌ MQ-2 sensor unregistered: ${instanceId}`);
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // GAS CONCENTRATION CONTROL (User Interface)
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Set gas concentration in PPM.
     * Range: 0 - 100,000 ppm
     */
    setGasPPM(instanceId: string, ppm: number): void {
        const sensor = this.sensors.get(instanceId);
        if (!sensor) return;

        // Clamp to valid range
        sensor.gasPPM = Math.max(this.MIN_PPM, Math.min(this.MAX_PPM, ppm));
        sensor.lastUpdateTime = Date.now();

        this.calculateOutput(sensor);
        this.updateSensorOutput(sensor);
        this.notifyChange(sensor);

        console.log(`💨 MQ-2 ${instanceId}: Gas level = ${sensor.gasPPM} ppm (${sensor.gasType})`);
        console.log(`   Rs = ${sensor.sensorResistance.toFixed(0)}Ω, Vout = ${sensor.analogVoltage.toFixed(2)}V, ADC = ${sensor.adcValue}`);
    }

    /**
     * Set the type of gas being detected.
     * Different gases have different sensitivity curves.
     */
    setGasType(instanceId: string, gasType: GasType): void {
        const sensor = this.sensors.get(instanceId);
        if (!sensor) return;

        sensor.gasType = gasType;
        sensor.lastUpdateTime = Date.now();

        this.calculateOutput(sensor);
        this.updateSensorOutput(sensor);
        this.notifyChange(sensor);

        console.log(`💨 MQ-2 ${instanceId}: Gas type changed to ${gasType}`);
    }

    /**
     * Set the digital output threshold (in PPM).
     * DOUT goes HIGH when PPM exceeds this threshold.
     */
    setThreshold(instanceId: string, thresholdPPM: number): void {
        const sensor = this.sensors.get(instanceId);
        if (!sensor) return;

        sensor.threshold = Math.max(0, Math.min(this.MAX_PPM, thresholdPPM));
        sensor.lastUpdateTime = Date.now();

        this.calculateOutput(sensor);
        this.updateSensorOutput(sensor);
        this.notifyChange(sensor);

        console.log(`💨 MQ-2 ${instanceId}: Threshold set to ${sensor.threshold} ppm`);
    }

    // ═══════════════════════════════════════════════════════════════════
    // PHYSICS CALCULATIONS
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Calculate sensor outputs based on PPM using physics model:
     * PPM → Resistance (Rs) → Voltage (Vout) → ADC
     */
    private calculateOutput(sensor: MQ2SensorState): void {
        // During preheat, sensor is unstable
        if (sensor.isPreheat) {
            // Show a low, unstable reading during preheat
            sensor.sensorResistance = this.R0;
            sensor.analogVoltage = 0.5; // Low voltage during warmup
            sensor.adcValue = Math.round((sensor.analogVoltage / this.VCC) * 1023);
            sensor.digitalOutput = false;
            return;
        }

        // Get sensitivity coefficient for the gas type
        const sensitivity = this.GAS_SENSITIVITY[sensor.gasType];

        // Calculate sensor resistance (Rs) using power law
        // Rs = R0 * (PPM / PPM_REF)^(-sensitivity)
        // For clean air (0 ppm), Rs is very high
        // For high gas concentration, Rs is low

        if (sensor.gasPPM <= 0) {
            // Clean air - high resistance
            sensor.sensorResistance = this.R0 * 10; // 10x R0 in clean air
        } else {
            // Gas present - resistance drops
            const ratio = sensor.gasPPM / this.PPM_REF;
            sensor.sensorResistance = this.R0 * Math.pow(ratio, -sensitivity);

            // Clamp resistance to realistic range (100Ω to 1MΩ)
            sensor.sensorResistance = Math.max(100, Math.min(1000000, sensor.sensorResistance));
        }

        // Calculate output voltage using voltage divider
        // Vout = VCC * (RL / (Rs + RL))
        sensor.analogVoltage = this.VCC * (this.RL / (sensor.sensorResistance + this.RL));

        // Convert to 10-bit ADC value (0-1023)
        sensor.adcValue = Math.round((sensor.analogVoltage / this.VCC) * 1023);

        // Clamp ADC value
        sensor.adcValue = Math.max(0, Math.min(1023, sensor.adcValue));

        // Calculate digital output (threshold comparison)
        sensor.digitalOutput = sensor.gasPPM >= sensor.threshold;
    }

    /**
     * Push updated values to Arduino emulator
     */
    private updateSensorOutput(sensor: MQ2SensorState): void {
        if (!sensor.isActive) return;

        // Update analog pin
        if (this.onAnalogUpdate && sensor.pins.aout > 0) {
            this.onAnalogUpdate(sensor.pins.aout, sensor.analogVoltage);
        }

        // Update digital pin
        if (this.onDigitalUpdate && sensor.pins.dout > 0) {
            this.onDigitalUpdate(sensor.pins.dout, sensor.digitalOutput ? 1 : 0);
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // UTILITY METHODS
    // ═══════════════════════════════════════════════════════════════════

    getSensorState(instanceId: string): MQ2SensorState | undefined {
        return this.sensors.get(instanceId);
    }

    getAllSensors(): MQ2SensorState[] {
        return Array.from(this.sensors.values());
    }

    hasSensors(): boolean {
        return this.sensors.size > 0;
    }

    /**
     * Convert ADC value to PPM (for Arduino library compatibility)
     * This is the inverse of our physics model
     */
    static adcToPPM(adcValue: number, gasType: GasType = 'lpg'): number {
        const VCC = 5.0;
        const RL = 10000;
        const R0 = 10000;
        const PPM_REF = 1000;

        const sensitivity: Record<GasType, number> = {
            lpg: 0.45,
            propane: 0.42,
            butane: 0.40,
            methane: 0.50,
            hydrogen: 0.38,
            smoke: 0.55,
            co: 0.60
        };

        // ADC → Voltage
        const voltage = (adcValue / 1023) * VCC;

        // Voltage → Rs (inverse voltage divider)
        // Vout = VCC * (RL / (Rs + RL))
        // Rs = RL * (VCC - Vout) / Vout
        if (voltage < 0.01) return 0; // Avoid division by zero
        const Rs = RL * (VCC - voltage) / voltage;

        // Rs → PPM (inverse power law)
        // Rs = R0 * (PPM / PPM_REF)^(-sensitivity)
        // PPM = PPM_REF * (Rs / R0)^(-1/sensitivity)
        const sens = sensitivity[gasType];
        const ppm = PPM_REF * Math.pow(Rs / R0, -1 / sens);

        return Math.max(0, Math.min(100000, ppm));
    }

    /**
     * Get voltage to PPM conversion formula (for documentation)
     */
    static getConversionFormula(): string {
        return `
MQ-2 Sensor Conversion Formulas:
================================

1. PPM to Sensor Resistance (Rs):
   Rs = R0 × (PPM / 1000)^(-sensitivity)
   
   Sensitivity values (per gas):
   - LPG: 0.45
   - Propane: 0.42
   - Butane: 0.40
   - Methane: 0.50
   - Hydrogen: 0.38
   - Smoke: 0.55
   - CO: 0.60

2. Resistance to Voltage:
   Vout = VCC × (RL / (Rs + RL))
   Where: VCC = 5V, RL = 10kΩ

3. Voltage to ADC:
   ADC = (Vout / VCC) × 1023

4. ADC to PPM (inverse):
   Voltage = (ADC / 1023) × 5V
   Rs = RL × (VCC - Vout) / Vout
   PPM = 1000 × (Rs / R0)^(-1/sensitivity)

Valid ranges:
- PPM: 0 to 100,000
- Voltage: 0V to 5V
- ADC: 0 to 1023
    `.trim();
    }

    /**
     * Get gas level description for UI
     */
    static getGasLevelDescription(ppm: number): string {
        if (ppm < 200) return 'Clean Air';
        if (ppm < 1000) return 'Low Gas Level';
        if (ppm < 5000) return 'Moderate Gas';
        if (ppm < 10000) return 'High Gas Level';
        if (ppm < 50000) return 'Dangerous Level';
        return 'Extreme Danger!';
    }

    /**
     * Get gas type display name
     */
    static getGasTypeName(gasType: GasType): string {
        const names: Record<GasType, string> = {
            lpg: 'LPG',
            propane: 'Propane',
            butane: 'Butane',
            methane: 'Methane',
            hydrogen: 'Hydrogen',
            smoke: 'Smoke',
            co: 'Carbon Monoxide'
        };
        return names[gasType];
    }
}

// ═══════════════════════════════════════════════════════════════════
// SINGLETON INSTANCE
// ═══════════════════════════════════════════════════════════════════

let mq2Engine: MQ2Engine | null = null;

export function getMQ2Engine(
    onAnalogUpdate?: (pin: number, voltage: number) => void,
    onDigitalUpdate?: (pin: number, level: 0 | 1) => void
): MQ2Engine {
    if (!mq2Engine) {
        mq2Engine = new MQ2Engine(onAnalogUpdate, onDigitalUpdate);
    } else if (onAnalogUpdate || onDigitalUpdate) {
        mq2Engine.setPinUpdateCallbacks(onAnalogUpdate, onDigitalUpdate);
    }
    return mq2Engine;
}

export function resetMQ2Engine(): void {
    mq2Engine = null;
}
