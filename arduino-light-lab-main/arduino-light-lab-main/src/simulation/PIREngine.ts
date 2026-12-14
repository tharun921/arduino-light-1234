/**
 * PIR (Passive Infrared) Motion Sensor Backend Engine
 * 
 * PIR Sensor Specifications:
 * 
 * ═══════════════════════════════════════════════════════════════════
 * 🚶 PIR SENSOR - MOTION DETECTION
 * ═══════════════════════════════════════════════════════════════════
 * 
 * What it does:
 * - Detects motion of living things (humans, animals)
 * - Does NOT see people, does NOT measure distance
 * - Detects CHANGE in body heat movement
 * 
 * Why "Passive Infrared":
 * - Passive: Only receives IR radiation, never sends signals
 * - Infrared: Warm objects (~37°C body) emit infrared heat
 * 
 * Three Main Parts:
 * 1. Pyroelectric Sensor: Generates tiny voltage when IR changes
 * 2. Fresnel Lens: Splits area into zones, focuses IR
 * 3. Signal Processing IC (BISS0001): Amplifies and filters
 * 
 * Output Behavior:
 * - LOW (0): No motion detected
 * - HIGH (1): Motion detected
 * 
 * Warm-up Time:
 * - 20-60 seconds when powered ON
 * - During this time, output may behave randomly
 * 
 * What PIR CANNOT Detect:
 * - Stationary person
 * - Cold objects
 * - Heat through walls
 * - Very slow movement (sometimes)
 * 
 * PIN CONFIGURATION:
 *   VCC: 5V Power
 *   OUT: Digital output (HIGH when motion detected)
 *   GND: Ground
 * 
 * ═══════════════════════════════════════════════════════════════════
 */

// ═══════════════════════════════════════════════════════════════════
// STATE INTERFACE
// ═══════════════════════════════════════════════════════════════════

export interface PIRSensorState {
    instanceId: string;
    outPin: number;                    // Output pin connected to Arduino

    // Motion detection state (set via UI)
    motionDetected: boolean;           // true = motion detected, false = no motion
    sensitivity: number;               // 0-100% sensitivity setting
    triggerMode: 'human' | 'animal';   // Detection mode (humans are warmer/larger)

    // Timing settings
    holdTime: number;                  // How long OUTPUT stays HIGH after motion (ms)
    cooldownTime: number;              // Minimum time between triggers (ms)

    // State tracking
    lastTriggerTime: number;           // Timestamp of last motion trigger
    isInCooldown: boolean;             // True if in cooldown period
    warmupComplete: boolean;           // True after initial warmup period
    warmupStartTime: number;           // When warmup started

    // Output state
    outputState: boolean;              // Current HIGH/LOW state of output pin

    // Status
    isActive: boolean;                 // True if sensor is powered and running
    lastError: string | null;

    // Callbacks
    onMotionChange?: (detected: boolean) => void;
}

// Detection mode presets
export interface DetectionPreset {
    name: string;
    sensitivity: number;
    description: string;
}

export const DETECTION_PRESETS: Record<'human' | 'animal', DetectionPreset> = {
    human: {
        name: 'Human Detection',
        sensitivity: 70,
        description: 'Optimized for human body heat (~37°C)'
    },
    animal: {
        name: 'Animal Detection',
        sensitivity: 85,
        description: 'Higher sensitivity for smaller/cooler animals'
    }
};

// ═══════════════════════════════════════════════════════════════════
// PIR ENGINE CLASS
// ═══════════════════════════════════════════════════════════════════

export class PIREngine {
    private sensors: Map<string, PIRSensorState> = new Map();
    private pinToSensor: Map<number, string> = new Map();
    private listeners: Array<(instanceId: string, motionDetected: boolean) => void> = [];

    // Callback to set pin level (injected by emulator)
    private setPinLevel?: (pin: number, level: number) => void;

    // PIR Timing constants
    private static readonly WARMUP_TIME_MS = 30000;      // 30 seconds warmup
    private static readonly DEFAULT_HOLD_TIME_MS = 2000;  // OUTPUT stays HIGH for 2 seconds
    private static readonly DEFAULT_COOLDOWN_MS = 1000;   // 1 second cooldown between triggers

    constructor(setPinLevel?: (pin: number, level: number) => void) {
        this.setPinLevel = setPinLevel;
        console.log('🚶 PIREngine initialized');
    }

    // ═══════════════════════════════════════════════════════════════════
    // LISTENER REGISTRATION
    // ═══════════════════════════════════════════════════════════════════

    onChange(callback: (instanceId: string, motionDetected: boolean) => void): () => void {
        if (!this.listeners.includes(callback)) {
            this.listeners.push(callback);
            console.log('✅ PIR listener registered (total:', this.listeners.length, ')');
        }
        return () => {
            const index = this.listeners.indexOf(callback);
            if (index > -1) {
                this.listeners.splice(index, 1);
                console.log('❌ PIR listener unregistered (remaining:', this.listeners.length, ')');
            }
        };
    }

    clearListeners(): void {
        this.listeners = [];
        console.log('🧹 PIR all listeners cleared');
    }

    private notifyChange(instanceId: string, motionDetected: boolean): void {
        this.listeners.forEach(callback => {
            try {
                callback(instanceId, motionDetected);
            } catch (error) {
                console.error('PIR listener error:', error);
            }
        });
    }

    // ═══════════════════════════════════════════════════════════════════
    // SENSOR REGISTRATION
    // ═══════════════════════════════════════════════════════════════════

    registerSensor(instanceId: string, outPin: number): void {
        const now = Date.now();
        const sensor: PIRSensorState = {
            instanceId,
            outPin,
            motionDetected: false,
            sensitivity: 70,              // Default sensitivity
            triggerMode: 'human',         // Default: human detection
            holdTime: PIREngine.DEFAULT_HOLD_TIME_MS,
            cooldownTime: PIREngine.DEFAULT_COOLDOWN_MS,
            lastTriggerTime: 0,
            isInCooldown: false,
            warmupComplete: false,
            warmupStartTime: now,
            outputState: false,
            isActive: true,
            lastError: null,
        };

        this.sensors.set(instanceId, sensor);
        this.pinToSensor.set(outPin, instanceId);

        console.log(`✅ PIR registered: ${instanceId} (OUT pin=${outPin})`);
        console.log(`   📊 Mode: ${sensor.triggerMode}, Sensitivity: ${sensor.sensitivity}%`);
        console.log(`   ⏰ Warmup: 30 seconds, Hold time: ${sensor.holdTime}ms`);

        // Start warmup timer
        setTimeout(() => {
            const s = this.sensors.get(instanceId);
            if (s) {
                s.warmupComplete = true;
                console.log(`✅ PIR ${instanceId} warmup complete - ready for detection`);
            }
        }, PIREngine.WARMUP_TIME_MS);
    }

    unregisterSensor(instanceId: string): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            this.pinToSensor.delete(sensor.outPin);
            this.sensors.delete(instanceId);
            console.log(`❌ PIR unregistered: ${instanceId}`);
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // MOTION CONTROL (Called from UI)
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Trigger motion detection (from UI slider/button)
     * Simulates a warm body moving in front of the sensor
     */
    triggerMotion(instanceId: string): void {
        const sensor = this.sensors.get(instanceId);
        if (!sensor) return;

        const now = Date.now();

        // Check warmup period
        if (!sensor.warmupComplete) {
            const warmupRemaining = PIREngine.WARMUP_TIME_MS - (now - sensor.warmupStartTime);
            console.log(`⏳ PIR ${instanceId} still warming up (${Math.ceil(warmupRemaining / 1000)}s remaining)`);
            return;
        }

        // Check cooldown period
        if (sensor.isInCooldown) {
            console.log(`⏳ PIR ${instanceId} in cooldown period`);
            return;
        }

        // Set motion detected
        sensor.motionDetected = true;
        sensor.outputState = true;
        sensor.lastTriggerTime = now;

        // Set OUTPUT pin HIGH
        if (this.setPinLevel) {
            this.setPinLevel(sensor.outPin, 1);
        }

        console.log(`🚶 PIR ${instanceId} MOTION DETECTED! OUTPUT=HIGH`);
        this.notifyChange(instanceId, true);

        // Auto-reset after hold time
        setTimeout(() => {
            this.clearMotion(instanceId);
        }, sensor.holdTime);
    }

    /**
     * Clear motion detection (returns to idle state)
     */
    clearMotion(instanceId: string): void {
        const sensor = this.sensors.get(instanceId);
        if (!sensor) return;

        const wasDetecting = sensor.outputState;

        sensor.motionDetected = false;
        sensor.outputState = false;
        sensor.isInCooldown = true;

        // Set OUTPUT pin LOW
        if (this.setPinLevel) {
            this.setPinLevel(sensor.outPin, 0);
        }

        if (wasDetecting) {
            console.log(`🚶 PIR ${instanceId} motion cleared, OUTPUT=LOW, entering cooldown`);
            this.notifyChange(instanceId, false);
        }

        // Clear cooldown after delay
        setTimeout(() => {
            const s = this.sensors.get(instanceId);
            if (s) {
                s.isInCooldown = false;
                console.log(`✅ PIR ${instanceId} cooldown complete, ready for next trigger`);
            }
        }, sensor.cooldownTime);
    }

    /**
     * Set motion state directly (for slider control)
     * When slider is > threshold, motion is detected
     * This directly sets the output state - no hold time interference
     */
    setMotionLevel(instanceId: string, level: number): void {
        const sensor = this.sensors.get(instanceId);
        if (!sensor) return;

        // Skip if still warming up
        if (!sensor.warmupComplete) return;

        // Calculate threshold based on sensitivity
        // Higher sensitivity = lower threshold = easier to trigger
        const threshold = 100 - sensor.sensitivity;
        const shouldBeHigh = level >= threshold;

        // Only update if state is changing
        if (shouldBeHigh !== sensor.outputState) {
            sensor.outputState = shouldBeHigh;
            sensor.motionDetected = shouldBeHigh;

            // Set OUTPUT pin
            if (this.setPinLevel) {
                this.setPinLevel(sensor.outPin, shouldBeHigh ? 1 : 0);
            }

            console.log(`🚶 PIR ${instanceId} output: ${shouldBeHigh ? 'HIGH (Motion)' : 'LOW (No Motion)'}`);
            this.notifyChange(instanceId, shouldBeHigh);
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // SETTINGS CONTROL
    // ═══════════════════════════════════════════════════════════════════

    /**
     * Set trigger mode (human/animal)
     */
    setTriggerMode(instanceId: string, mode: 'human' | 'animal'): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            sensor.triggerMode = mode;
            sensor.sensitivity = DETECTION_PRESETS[mode].sensitivity;
            console.log(`🚶 PIR ${instanceId} mode set to ${mode} (sensitivity: ${sensor.sensitivity}%)`);
            this.notifyChange(instanceId, sensor.motionDetected);
        }
    }

    /**
     * Set sensitivity (0-100%)
     * Higher = more sensitive = detects smaller movements
     */
    setSensitivity(instanceId: string, sensitivity: number): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            sensor.sensitivity = Math.max(0, Math.min(100, sensitivity));
            console.log(`📊 PIR ${instanceId} sensitivity set to ${sensor.sensitivity}%`);
        }
    }

    /**
     * Set hold time (how long output stays HIGH after detection)
     */
    setHoldTime(instanceId: string, holdTimeMs: number): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            sensor.holdTime = Math.max(100, Math.min(30000, holdTimeMs));
            console.log(`⏱️ PIR ${instanceId} hold time set to ${sensor.holdTime}ms`);
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // DATA ACCESS
    // ═══════════════════════════════════════════════════════════════════

    getMotionState(instanceId: string): boolean {
        return this.sensors.get(instanceId)?.outputState ?? false;
    }

    getSensorState(instanceId: string): PIRSensorState | undefined {
        return this.sensors.get(instanceId);
    }

    getAllSensors(): PIRSensorState[] {
        return Array.from(this.sensors.values());
    }

    hasSensors(): boolean {
        return this.sensors.size > 0;
    }

    isWarmingUp(instanceId: string): boolean {
        const sensor = this.sensors.get(instanceId);
        if (!sensor) return false;
        return !sensor.warmupComplete;
    }

    getWarmupProgress(instanceId: string): number {
        const sensor = this.sensors.get(instanceId);
        if (!sensor) return 0;
        if (sensor.warmupComplete) return 100;

        const elapsed = Date.now() - sensor.warmupStartTime;
        return Math.min(100, (elapsed / PIREngine.WARMUP_TIME_MS) * 100);
    }

    resetSensor(instanceId: string): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            sensor.motionDetected = false;
            sensor.outputState = false;
            sensor.isInCooldown = false;
            sensor.warmupComplete = false;
            sensor.warmupStartTime = Date.now();
            sensor.lastError = null;

            // Reset OUTPUT pin to LOW
            if (this.setPinLevel) {
                this.setPinLevel(sensor.outPin, 0);
            }

            console.log(`🔄 PIR ${instanceId} reset to default state`);
        }
    }

    resetAll(): void {
        this.sensors.forEach((_, instanceId) => this.resetSensor(instanceId));
    }

    getOutPin(instanceId: string): number | undefined {
        return this.sensors.get(instanceId)?.outPin;
    }

    getSensorByPin(pin: number): PIRSensorState | undefined {
        const instanceId = this.pinToSensor.get(pin);
        if (instanceId) {
            return this.sensors.get(instanceId);
        }
        return undefined;
    }

    setSetPinLevel(callback: (pin: number, level: number) => void): void {
        this.setPinLevel = callback;
        console.log('✅ PIR setPinLevel callback registered');
    }

    /**
     * Skip warmup period for testing/simulation purposes
     */
    skipWarmup(instanceId: string): void {
        const sensor = this.sensors.get(instanceId);
        if (sensor) {
            sensor.warmupComplete = true;
            console.log(`⏭️ PIR ${instanceId} warmup skipped - ready for detection`);
        }
    }

    /**
     * Skip warmup for all sensors
     */
    skipAllWarmup(): void {
        this.sensors.forEach((_, instanceId) => this.skipWarmup(instanceId));
    }
}

// ═══════════════════════════════════════════════════════════════════
// SINGLETON INSTANCE
// ═══════════════════════════════════════════════════════════════════

let pirEngine: PIREngine | null = null;

export function getPIREngine(
    setPinLevel?: (pin: number, level: number) => void
): PIREngine {
    if (!pirEngine) {
        pirEngine = new PIREngine(setPinLevel);
    } else if (setPinLevel) {
        // Always update the callback if provided - important for when emulator is ready
        pirEngine.setSetPinLevel(setPinLevel);
    }
    return pirEngine;
}

export function resetPIREngine(): void {
    if (pirEngine) {
        pirEngine.resetAll();
    }
    pirEngine = null;
}
