# 🌡️ DHT11 Temperature & Humidity Sensor Implementation

## Overview

This document describes the complete DHT11 sensor simulation implementation for the Arduino Light Lab simulator, based on your research.

## ✅ Implementation Summary

### Files Created/Modified

| File | Type | Description |
|------|------|-------------|
| `src/simulation/DHT11Engine.ts` | **NEW** | Core engine simulating 40-bit protocol |
| `src/components/SimulationCanvas.tsx` | Modified | UI integration with sliders |
| `src/config/componentsData.ts` | Modified | Pin positions for DHT11 SVG |
| `examples/dht11_test.ino` | **NEW** | Example Arduino sketch |

## 🔧 How It Works

### 1️⃣ DHT11 Engine (`DHT11Engine.ts`)

Based on your research, the engine implements:

#### Three Main Parts (as per your research)
- **Humidity Sensor**: Simulated via slider (20-90% range)
- **Temperature Sensor**: Simulated via slider (0-50°C range)
- **Internal IC**: Digital output handled by engine

#### 40-Bit Data Format
```
Byte 1: Humidity Integer (0-100%)
Byte 2: Humidity Decimal (always 0 for DHT11)
Byte 3: Temperature Integer (0-50°C)
Byte 4: Temperature Decimal (always 0 for DHT11)
Byte 5: Checksum (sum of first 4 bytes)
```

#### Protocol State Machine
```
IDLE → WAIT_START_LOW → WAIT_START_HIGH → RESPONSE → SENDING_BITS → COMPLETE
```

### 2️⃣ UI Controls (Wokwi-style)

**Double-click the DHT11 component to open the editor panel:**

- 🌡️ **Temperature Slider**: 0-50°C with color-coded labels
  - ❄️ Cold (≤10°C)
  - 🌤️ Cool (≤20°C)
  - ☀️ Warm (≤30°C)
  - 🔥 Hot (≤40°C)
  - 🌡️ Very Hot (>40°C)

- 💧 **Humidity Slider**: 20-90% with status labels
  - 🏜️ Dry (≤30%)
  - 😊 Comfortable (≤50%)
  - 💧 Humid (≤70%)
  - 🌧️ Very Humid (>70%)

### 3️⃣ Registration Flow

When simulation starts:
1. `registerDHT11Components()` is called
2. Finds all DHT11 components in circuit
3. Maps DATA pin to Arduino pin via wires
4. Validates VCC and GND connections
5. Registers with DHT11Engine
6. Sets up value change listeners

## 📋 Usage Instructions

### Step 1: Add Components
1. Add **Arduino UNO** to canvas
2. Add **DHT11** sensor to canvas

### Step 2: Wire Connections
Connect the DHT11 pins to Arduino:
| DHT11 Pin | Arduino Pin |
|-----------|-------------|
| VCC | 5V |
| DATA | D2 (or any digital pin) |
| GND | GND |

### Step 3: Upload Code
Use the example sketch or your own code:

```cpp
#include <SimpleDHT.h>

int pinDHT11 = 2;
SimpleDHT11 dht11(pinDHT11);

void setup() {
  Serial.begin(9600);
}

void loop() {
  byte temperature = 0;
  byte humidity = 0;
  
  dht11.read(&temperature, &humidity, NULL);
  
  Serial.print("Temp: ");
  Serial.print((int)temperature);
  Serial.println("°C");
  
  Serial.print("Humidity: ");
  Serial.print((int)humidity);
  Serial.println("%");
  
  delay(2000); // DHT11 needs 2s between reads
}
```

### Step 4: Control Values
1. **Double-click** the DHT11 component
2. Adjust **Temperature slider** (0-50°C)
3. Adjust **Humidity slider** (20-90%)
4. Values update in real-time

## 🔬 Technical Details

### Key Timing Constants
```typescript
START_PULSE_MIN_US = 18000  // 18ms minimum start pulse
RESPONSE_LOW_US = 80        // 80μs response LOW
RESPONSE_HIGH_US = 80       // 80μs response HIGH
BIT_START_LOW_US = 50       // 50μs bit start
BIT_0_HIGH_US = 26          // 26-28μs for bit "0"
BIT_1_HIGH_US = 70          // 70μs for bit "1"
MIN_READ_INTERVAL_MS = 2000 // 2 seconds between reads
```

### Checksum Calculation
```typescript
checksum = (humidityInt + humidityDec + tempInt + tempDec) & 0xFF;
```

### State Machine
```
DHT11State {
  IDLE,              // Waiting for start signal
  WAIT_START_LOW,    // Arduino pulling LOW
  WAIT_START_HIGH,   // Arduino released
  RESPONSE_LOW,      // DHT11 pulling LOW (80μs)
  RESPONSE_HIGH,     // DHT11 pulling HIGH (80μs)
  SENDING_BIT_LOW,   // Bit start (50μs LOW)
  SENDING_BIT_HIGH,  // Bit value (26-70μs HIGH)
  COMPLETE,          // Transmission complete
  ERROR              // Error state
}
```

## 🎮 Wokwi-Style Features

This implementation mirrors Wokwi's approach:

1. **UI Sliders**: Just like Wokwi, adjust values via sliders
2. **Real-time Updates**: Values reflect immediately in simulation
3. **Serial Monitor**: Temperature/humidity logged to debug console
4. **Visual Feedback**: Color-coded labels for quick status reading

## 📖 Your Research Applied

| Your Research Point | Implementation |
|---------------------|----------------|
| "Three Main Parts" | Humidity/Temperature sensors + IC simulated in engine |
| "40 bits = 5 bytes" | `dataBuffer` array with checksum calculation |
| "Arduino pulls LOW for 18ms" | `START_PULSE_MIN_US = 18000` validation |
| "DHT11 replies OK" | State machine handles response sequence |
| "Same wire for 0 and 1" | Timing-based bit encoding in `simulateResponse()` |
| "delay(2000) needed" | `MIN_READ_INTERVAL_MS = 2000` enforced |
| "Wokwi slider values" | Full UI panel with temperature/humidity sliders |

## 🐛 Troubleshooting

### "DHT11 Error: Connect GND and VCC"
➡️ Both power pins must be connected to Arduino

### "DHT11 missing DATA pin"
➡️ Connect DATA pin to a digital pin on Arduino

### Values not updating
➡️ Make sure simulation is running and try double-clicking the component

### Reading too fast error
➡️ Use `delay(2000)` between reads (DHT11 limitation)

---

**Created**: Based on your detailed DHT11 research
**Architecture**: Wokwi-style simulation with engine pattern
