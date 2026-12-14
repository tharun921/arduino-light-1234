/**
 * Seven-Segment Display Simulation Engine (Wokwi-Style)
 * 
 * WORKING MODEL:
 * ══════════════════════════════════════════════════════════════
 * 
 * SINGLE DIGIT:
 *   Read digit value → Get bit pattern → Set segment pins → Segments glow
 * 
 * MULTI-DIGIT (MULTIPLEXING):
 *   Enable digit 1 → Set segments → Delay 1-3ms → Disable digit 1
 *   Enable digit 2 → Set segments → Delay 1-3ms → Disable digit 2
 *   (repeat) → Human eye sees continuous display
 * 
 * Features:
 * ✅ Common Cathode (CC): Segment ON = HIGH, Common = GND
 * ✅ Common Anode (CA): Segment ON = LOW, Common = VCC
 * ✅ Individual segment control (a-g + dp)
 * ✅ Digit lookup table (0-9, A-F, custom patterns)
 * ✅ Multiplexing for multi-digit displays
 * ✅ Pin mapping: Segment → Arduino pin
 * 
 * Segment Layout:
 *     aaaa
 *    f    b
 *    f    b
 *     gggg
 *    e    c
 *    e    c
 *     dddd  dp
 */

// ============================================
// Types and Interfaces
// ============================================

export interface SegmentState {
    a: boolean;
    b: boolean;
    c: boolean;
    d: boolean;
    e: boolean;
    f: boolean;
    g: boolean;
    dp: boolean; // Decimal point
}

export interface DigitState {
    segments: SegmentState;
    enabled: boolean;          // Digit enable (for multiplexing)
    brightness: number;        // 0-255 brightness level
}

export type DisplayType = 'common-cathode' | 'common-anode';

export interface SevenSegmentDisplayState {
    digits: DigitState[];      // Array of digits (1-4 typically)
    displayType: DisplayType;  // CC or CA
    isOn: boolean;             // Display power state
    blinking: boolean;         // Blink mode
    blinkState: boolean;       // Current blink ON/OFF
    testMode: boolean;         // All segments ON
}

export interface SevenSegmentDisplayBuffer {
    digits: DigitState[];
    displayType: DisplayType;
    isOn: boolean;
    blinkVisible: boolean;     // Combined blink state (whether to show)
}

// Pin mapping for segments and digits
export interface SevenSegmentPinMapping {
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
    g: number;
    dp?: number;
    digitEnables?: number[];  // For multi-digit: [D1_pin, D2_pin, ...]
    common?: number;          // COM pin
}

/**
 * ══════════════════════════════════════════════════════════════
 * DIGIT LOOKUP TABLE (CORE LOGIC)
 * ══════════════════════════════════════════════════════════════
 * 
 * Bit order: bit0=a, bit1=b, bit2=c, bit3=d, bit4=e, bit5=f, bit6=g
 * 
 * For Common Cathode: 1 = ON (segment glows)
 * For Common Anode: 0 = ON (inverted logic)
 */
const DIGIT_PATTERNS: { [key: string]: number } = {
    '0': 0b0111111,  // a,b,c,d,e,f ON
    '1': 0b0000110,  // b,c ON
    '2': 0b1011011,  // a,b,d,e,g ON
    '3': 0b1001111,  // a,b,c,d,g ON
    '4': 0b1100110,  // b,c,f,g ON
    '5': 0b1101101,  // a,c,d,f,g ON
    '6': 0b1111101,  // a,c,d,e,f,g ON
    '7': 0b0000111,  // a,b,c ON
    '8': 0b1111111,  // all ON
    '9': 0b1101111,  // a,b,c,d,f,g ON
    'A': 0b1110111,  // a,b,c,e,f,g ON
    'b': 0b1111100,  // c,d,e,f,g ON
    'C': 0b0111001,  // a,d,e,f ON
    'd': 0b1011110,  // b,c,d,e,g ON
    'E': 0b1111001,  // a,d,e,f,g ON
    'F': 0b1110001,  // a,e,f,g ON
    'H': 0b1110110,  // b,c,e,f,g ON
    'L': 0b0111000,  // d,e,f ON
    'P': 0b1110011,  // a,b,e,f,g ON
    'U': 0b0111110,  // b,c,d,e,f ON
    'o': 0b1011100,  // c,d,e,g ON
    'n': 0b1010100,  // c,e,g ON
    'r': 0b1010000,  // e,g ON
    '-': 0b1000000,  // g ON
    '_': 0b0001000,  // d ON
    ' ': 0b0000000,  // all OFF (blank)
};

// Event callback type for UI updates
type SevenSegmentEventCallback = (instanceId: string, buffer: SevenSegmentDisplayBuffer) => void;

// ============================================
// Seven-Segment Instance Class
// ============================================

class SevenSegmentInstance {
    private instanceId: string;
    private state: SevenSegmentDisplayState;
    private blinkTimer: number | null = null;
    private blinkInterval: number = 500; // ms

    // Pin mappings
    private pinMapping: SevenSegmentPinMapping | null = null;
    private pinToSegment: Map<number, keyof SegmentState> = new Map();
    private pinToDigitEnable: Map<number, number> = new Map(); // pin -> digit index

    // Current pin states from emulator
    private pinStates: Map<number, boolean> = new Map();

    constructor(instanceId: string, numDigits: number = 1, displayType: DisplayType = 'common-cathode') {
        this.instanceId = instanceId;

        // Initialize digits
        const digits: DigitState[] = [];
        for (let i = 0; i < numDigits; i++) {
            digits.push({
                segments: {
                    a: false, b: false, c: false, d: false,
                    e: false, f: false, g: false, dp: false
                },
                enabled: true,   // Single digit is always enabled
                brightness: 255,
            });
        }

        this.state = {
            digits,
            displayType,
            isOn: true,
            blinking: false,
            blinkState: true,
            testMode: false,
        };

        console.log(`🔢 Seven-Segment created: ${instanceId}, ${numDigits} digit(s), ${displayType}`);
    }

    // ============================================
    // Pin Configuration
    // ============================================

    /**
     * Configure segment pin mappings
     * This MUST be called to connect segment pins to Arduino pins!
     * 
     * Example:
     *   setPinMapping({ a: 2, b: 3, c: 4, d: 5, e: 6, f: 7, g: 8, dp: 9 })
     */
    setPinMapping(mapping: SevenSegmentPinMapping): void {
        this.pinMapping = mapping;

        // Build reverse lookup: pin number -> segment name
        // Skip pins with value -1 (unconnected)
        this.pinToSegment.clear();
        if (mapping.a >= 0) this.pinToSegment.set(mapping.a, 'a');
        if (mapping.b >= 0) this.pinToSegment.set(mapping.b, 'b');
        if (mapping.c >= 0) this.pinToSegment.set(mapping.c, 'c');
        if (mapping.d >= 0) this.pinToSegment.set(mapping.d, 'd');
        if (mapping.e >= 0) this.pinToSegment.set(mapping.e, 'e');
        if (mapping.f >= 0) this.pinToSegment.set(mapping.f, 'f');
        if (mapping.g >= 0) this.pinToSegment.set(mapping.g, 'g');
        if (mapping.dp !== undefined && mapping.dp >= 0) {
            this.pinToSegment.set(mapping.dp, 'dp');
        }

        // Build digit enable lookup
        this.pinToDigitEnable.clear();
        if (mapping.digitEnables) {
            mapping.digitEnables.forEach((pin, index) => {
                if (pin >= 0) {
                    this.pinToDigitEnable.set(pin, index);
                }
            });
        }

        console.log(`🔢 Seven-Segment ${this.instanceId}: Pin mapping configured`);
        console.log(`   Pin→Segment map:`, Object.fromEntries(this.pinToSegment));
        console.log(`   Mapped ${this.pinToSegment.size} segment pins`);
        if (mapping.digitEnables) {
            console.log(`   Digit enables: ${mapping.digitEnables.map((p, i) => `D${i + 1}→D${p}`).join(', ')}`);
        }
    }

    /**
     * Get the current pin mapping
     */
    getPinMapping(): SevenSegmentPinMapping | null {
        return this.pinMapping;
    }

    // ============================================
    // Pin Change Handling (FROM EMULATOR)
    // ============================================

    /**
     * Handle pin state change from Arduino emulator
     * This is the CORE of the working model!
     * 
     * For Common Cathode: HIGH = ON
     * For Common Anode: LOW = ON (inverted)
     */
    onPinChange(pin: number, level: 0 | 1): void {
        // Store raw pin state
        this.pinStates.set(pin, level === 1);

        // Check if it's a segment pin
        const segmentName = this.pinToSegment.get(pin);
        if (segmentName) {
            // Calculate if segment should be ON based on display type
            // Common Cathode: HIGH (1) = ON
            // Common Anode: LOW (0) = ON
            const isOn = this.state.displayType === 'common-cathode'
                ? level === 1
                : level === 0;

            // For single-digit display, update segment directly
            // For multi-digit, update based on which digit is currently enabled
            const activeDigitIndex = this.getActiveDigitIndex();
            if (activeDigitIndex >= 0 && activeDigitIndex < this.state.digits.length) {
                const prevState = this.state.digits[activeDigitIndex].segments[segmentName];
                this.state.digits[activeDigitIndex].segments[segmentName] = isOn;

                // Log segment changes
                if (prevState !== isOn) {
                    console.log(`🔢 Segment ${segmentName.toUpperCase()}: ${isOn ? 'ON ●' : 'OFF ○'} (pin D${pin} = ${level}, ${this.state.displayType})`);
                }
            }

            SevenSegmentEngine.getInstance().emitUpdate(this.instanceId);
            return;
        }

        // Check if it's a digit enable pin (for multiplexing)
        const digitIndex = this.pinToDigitEnable.get(pin);
        if (digitIndex !== undefined) {
            // For Common Cathode: LOW enables the digit (cathode grounded)
            // For Common Anode: HIGH enables the digit (anode at VCC)
            const isEnabled = this.state.displayType === 'common-cathode'
                ? level === 0  // Cathode LOW = enabled
                : level === 1; // Anode HIGH = enabled

            // Update digit enable state
            if (digitIndex < this.state.digits.length) {
                this.state.digits[digitIndex].enabled = isEnabled;
                console.log(`🔢 Digit ${digitIndex + 1}: ${isEnabled ? 'ENABLED' : 'DISABLED'} (pin ${pin} = ${level})`);
            }

            SevenSegmentEngine.getInstance().emitUpdate(this.instanceId);
        }
    }

    /**
     * Get currently active digit index (for multiplexing)
     * Returns 0 for single-digit display
     */
    private getActiveDigitIndex(): number {
        // For multi-digit displays, find which digit is enabled
        for (let i = 0; i < this.state.digits.length; i++) {
            if (this.state.digits[i].enabled) {
                return i;
            }
        }
        // Default to first digit
        return 0;
    }

    // ============================================
    // Direct Control Methods (for testing/debugging)
    // ============================================

    /**
     * Set all segments for a digit directly (bypasses pin logic)
     */
    setSegments(digitIndex: number, segments: Partial<SegmentState>): void {
        if (digitIndex >= 0 && digitIndex < this.state.digits.length) {
            Object.assign(this.state.digits[digitIndex].segments, segments);
            SevenSegmentEngine.getInstance().emitUpdate(this.instanceId);
        }
    }

    /**
     * Display a character using the lookup table
     */
    setCharacter(digitIndex: number, char: string, showDp: boolean = false): void {
        if (digitIndex >= 0 && digitIndex < this.state.digits.length) {
            const pattern = DIGIT_PATTERNS[char] ?? DIGIT_PATTERNS[char.toUpperCase()] ?? DIGIT_PATTERNS[' '];

            // Convert bit pattern to segment states
            // bit0=a, bit1=b, bit2=c, bit3=d, bit4=e, bit5=f, bit6=g
            this.state.digits[digitIndex].segments = {
                a: (pattern & 0b0000001) !== 0,
                b: (pattern & 0b0000010) !== 0,
                c: (pattern & 0b0000100) !== 0,
                d: (pattern & 0b0001000) !== 0,
                e: (pattern & 0b0010000) !== 0,
                f: (pattern & 0b0100000) !== 0,
                g: (pattern & 0b1000000) !== 0,
                dp: showDp,
            };

            console.log(`🔢 Set digit ${digitIndex} to '${char}' (pattern: ${pattern.toString(2).padStart(7, '0')})`);
            SevenSegmentEngine.getInstance().emitUpdate(this.instanceId);
        }
    }

    /**
     * Display a number across all digits
     */
    setNumber(value: number, leadingZeroes: boolean = false): void {
        const numDigits = this.state.digits.length;
        const maxValue = Math.pow(10, numDigits) - 1;
        const clampedValue = Math.max(0, Math.min(Math.floor(value), maxValue));

        let valueStr = clampedValue.toString();

        if (leadingZeroes) {
            valueStr = valueStr.padStart(numDigits, '0');
        } else {
            valueStr = valueStr.padStart(numDigits, ' ');
        }

        for (let i = 0; i < numDigits; i++) {
            this.setCharacter(i, valueStr[i]);
        }
    }

    /**
     * Clear all segments
     */
    clear(): void {
        for (const digit of this.state.digits) {
            digit.segments = {
                a: false, b: false, c: false, d: false,
                e: false, f: false, g: false, dp: false
            };
        }
        SevenSegmentEngine.getInstance().emitUpdate(this.instanceId);
    }

    /**
     * Turn all segments ON (test mode - shows "8.")
     */
    setTestMode(enabled: boolean): void {
        this.state.testMode = enabled;

        if (enabled) {
            for (const digit of this.state.digits) {
                digit.segments = {
                    a: true, b: true, c: true, d: true,
                    e: true, f: true, g: true, dp: true
                };
            }
        } else {
            this.clear();
        }

        SevenSegmentEngine.getInstance().emitUpdate(this.instanceId);
    }

    /**
     * Set brightness for a digit (0-255)
     */
    setBrightness(digitIndex: number, brightness: number): void {
        if (digitIndex >= 0 && digitIndex < this.state.digits.length) {
            this.state.digits[digitIndex].brightness = Math.max(0, Math.min(255, brightness));
            SevenSegmentEngine.getInstance().emitUpdate(this.instanceId);
        }
    }

    // ============================================
    // Animation Methods
    // ============================================

    /**
     * Enable/disable blinking
     */
    setBlinking(enabled: boolean, intervalMs: number = 500): void {
        this.state.blinking = enabled;
        this.blinkInterval = intervalMs;

        if (this.blinkTimer) {
            clearInterval(this.blinkTimer);
            this.blinkTimer = null;
        }

        if (enabled) {
            this.blinkTimer = window.setInterval(() => {
                this.state.blinkState = !this.state.blinkState;
                SevenSegmentEngine.getInstance().emitUpdate(this.instanceId);
            }, intervalMs);
        } else {
            this.state.blinkState = true;
        }

        SevenSegmentEngine.getInstance().emitUpdate(this.instanceId);
    }

    // ============================================
    // State Access
    // ============================================

    /**
     * Get display buffer for rendering
     */
    getDisplayBuffer(): SevenSegmentDisplayBuffer {
        return {
            digits: this.state.digits.map(d => ({
                ...d,
                segments: { ...d.segments }
            })),
            displayType: this.state.displayType,
            isOn: this.state.isOn,
            blinkVisible: !this.state.blinking || this.state.blinkState,
        };
    }

    /**
     * Set display power state
     */
    setPower(on: boolean): void {
        this.state.isOn = on;
        SevenSegmentEngine.getInstance().emitUpdate(this.instanceId);
    }

    /**
     * Set display type (CC or CA)
     */
    setDisplayType(type: DisplayType): void {
        this.state.displayType = type;
        console.log(`🔢 Seven-Segment ${this.instanceId}: Display type set to ${type}`);
    }

    /**
     * Cleanup resources
     */
    destroy(): void {
        if (this.blinkTimer) {
            clearInterval(this.blinkTimer);
            this.blinkTimer = null;
        }
    }
}

// ============================================
// Seven-Segment Engine (Singleton)
// ============================================

class SevenSegmentEngine {
    private static instance: SevenSegmentEngine;
    private instances: Map<string, SevenSegmentInstance> = new Map();
    private eventListeners: SevenSegmentEventCallback[] = [];

    private constructor() {
        console.log('🔢 SevenSegmentEngine initialized');
    }

    static getInstance(): SevenSegmentEngine {
        if (!SevenSegmentEngine.instance) {
            SevenSegmentEngine.instance = new SevenSegmentEngine();
        }
        return SevenSegmentEngine.instance;
    }

    // ============================================
    // Instance Management
    // ============================================

    /**
     * Register a seven-segment display instance
     */
    registerInstance(instanceId: string, numDigits: number = 1, displayType: DisplayType = 'common-cathode'): SevenSegmentInstance {
        if (this.instances.has(instanceId)) {
            console.log(`🔢 Seven-Segment ${instanceId} already registered, returning existing`);
            return this.instances.get(instanceId)!;
        }

        const instance = new SevenSegmentInstance(instanceId, numDigits, displayType);
        this.instances.set(instanceId, instance);
        console.log(`🔢 Seven-Segment ${instanceId} registered (${numDigits} digit(s), ${displayType})`);
        return instance;
    }

    /**
     * Get a registered instance
     */
    getInstance(instanceId: string): SevenSegmentInstance | undefined {
        return this.instances.get(instanceId);
    }

    /**
     * Remove an instance
     */
    removeInstance(instanceId: string): void {
        const instance = this.instances.get(instanceId);
        if (instance) {
            instance.destroy();
            this.instances.delete(instanceId);
            console.log(`🔢 Seven-Segment ${instanceId} removed`);
        }
    }

    /**
     * Clear all instances
     */
    clearAll(): void {
        for (const instance of this.instances.values()) {
            instance.destroy();
        }
        this.instances.clear();
        console.log('🔢 All Seven-Segment instances cleared');
    }

    /**
     * Reset all displays
     */
    resetAll(): void {
        for (const instance of this.instances.values()) {
            instance.clear();
        }
        console.log('🔢 All Seven-Segment displays reset');
    }

    // ============================================
    // Global Pin Change Handler
    // ============================================

    /**
     * Route pin change to all displays that might be listening to this pin
     * Called from SimulationCanvas when ANY Arduino pin changes!
     */
    onPinChange(pin: number, level: 0 | 1): void {
        // Only log if we have displays registered
        if (this.instances.size > 0) {
            // Check if any instance is listening to this pin
            for (const [id, instance] of this.instances.entries()) {
                const mapping = instance.getPinMapping();
                if (mapping) {
                    const mappedPins = [mapping.a, mapping.b, mapping.c, mapping.d, mapping.e, mapping.f, mapping.g, mapping.dp].filter(p => p !== undefined && p >= 0);
                    if (mappedPins.includes(pin)) {
                        console.log(`🔢 Engine: Pin D${pin} = ${level} → routing to ${id}`);
                    }
                }
                instance.onPinChange(pin, level);
            }
        }
    }

    // ============================================
    // Event System
    // ============================================

    /**
     * Subscribe to display updates
     */
    onUpdate(callback: SevenSegmentEventCallback): () => void {
        this.eventListeners.push(callback);
        return () => {
            const index = this.eventListeners.indexOf(callback);
            if (index !== -1) {
                this.eventListeners.splice(index, 1);
            }
        };
    }

    /**
     * Emit update event for an instance
     */
    emitUpdate(instanceId: string): void {
        const instance = this.instances.get(instanceId);
        if (instance) {
            const buffer = instance.getDisplayBuffer();
            for (const callback of this.eventListeners) {
                callback(instanceId, buffer);
            }
        }
    }

    // ============================================
    // Display Buffer Access
    // ============================================

    /**
     * Get display buffer for an instance
     */
    getDisplayBuffer(instanceId: string): SevenSegmentDisplayBuffer | null {
        const instance = this.instances.get(instanceId);
        return instance ? instance.getDisplayBuffer() : null;
    }

    /**
     * ✅ Check if a seven-segment display is active (has any lit segments)
     * Used by UI to determine pinState - don't use GPIO pins directly!
     * Seven-segment displays have complex patterns where some segments are OFF.
     */
    isActive(instanceId: string): boolean {
        const buffer = this.getDisplayBuffer(instanceId);
        if (!buffer) return false;

        // Check if any digit has any lit segment
        for (const digit of buffer.digits) {
            const segments = digit.segments;
            if (segments.a || segments.b || segments.c || segments.d ||
                segments.e || segments.f || segments.g || segments.dp) {
                return true;
            }
        }
        return false;
    }

    /**
     * Check if any displays are registered
     */
    hasDisplays(): boolean {
        return this.instances.size > 0;
    }
}

// Export singleton getter
export function getSevenSegmentEngine(): SevenSegmentEngine {
    return SevenSegmentEngine.getInstance();
}

export { SevenSegmentEngine, SevenSegmentInstance };
