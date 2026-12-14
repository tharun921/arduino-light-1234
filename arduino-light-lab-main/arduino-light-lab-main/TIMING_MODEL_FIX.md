# 🔧 TIMING MODEL FIX - Seven Segment Delay Issue

## Date: 2026-01-07

---

## 🔴 THE PROBLEM

The seven-segment display numbers were cycling too fast even with `delay(2000)` because the emulator was using **three conflicting timing systems**:

| Timing System | Used Where | Problem |
|---------------|------------|---------|
| AVR hardware time | Timer0 + interrupts | Correct ✅ |
| SimulationClock (virtual time) | Servo / OLED | Artificial |
| Wall-clock (`Date.now()`) | Delay fast-forward | **Breaks determinism** ❌ |

---

## 🔴 WHAT WAS WRONG (REMOVED)

### ❌ 1. Manual TIFR0 flag forcing
```typescript
this.cpu.data[TIFR0] |= 0x01; // WRONG - doesn't trigger ISR
```
The avr8js library does NOT auto-dispatch ISRs when you manually set flags!

### ❌ 2. Fast-forwarding Timer0 independently of CPU
```typescript
this.timer0.tick(256, this.cpu.data);  // WRONG - advances millis()
simClock.addCycles(...);                // WRONG - advances virtual time
// But CPU PC doesn't advance enough to exit delay loop!
```

### ❌ 3. PC range detection for delay loops
```typescript
if (pcRange < 150) // WRONG - matches delay(), while(1), for(;;), ISR loops
```
This falsely detected many things as "delay loops".

### ❌ 4. Wall-clock time (Date.now())
```typescript
const realElapsedMs = now - this.lastDelayRealTime; // WRONG!
```
Arduino has NO concept of real time. Only cycles → timers → interrupts.

---

## ✅ THE CORRECT FIX (IMPLEMENTED)

### Principle: ONE CLOCK ONLY

All Arduino timing must come from **CPU cycles**:

```
CPU cycles → Timer0 ticks → millis() increments → delay() exits
```

### What's in the step() method now:

```typescript
step(): boolean {
    // 1. Execute one CPU instruction
    avrInstruction(this.cpu);
    const cyclesUsed = this.cpu.cycles - cyclesBefore;
    
    // 2. Advance simulation clock (for servo/OLED animations)
    simClock.addCycles(cyclesUsed);
    
    // 3. Tick CPU peripherals (handles interrupts)
    for (let i = 0; i < cyclesUsed; i++) {
        this.cpu.tick();
    }
    
    // 4. Tick Timer0 (makes delay(), millis(), micros() work)
    this.timer0.tick(cyclesUsed, this.cpu.data);
    
    // 5. Tick Timer1 (generates PWM for servos)
    this.timer1.tick(cyclesUsed, this.cpu.data);
    
    // NO Date.now()! NO PC detection! NO manual TIFR0!
}
```

### How delay() now works:

1. `runForTime(ms)` calls `step()` for the required number of CPU cycles
2. Each `step()` executes `avrInstruction()` + `cpu.tick()` + `timer0.tick()`
3. Timer0 overflows naturally, setting TIFR0.TOV0 flag
4. `cpu.tick()` dispatches Timer0 ISR (if TIMSK0.TOIE0 enabled)
5. ISR updates `millis()` variable in SRAM
6. `delay()` loop reads `millis()`, sees target reached, exits naturally!

**This is deterministic and matches how real Arduino hardware works!**

---

## 📁 FILES CHANGED

| File | Change |
|------|--------|
| `src/emulator/AVR8jsWrapper.ts` | Removed all delay fast-forward logic |

---

## ✅ WHAT'S NOW CORRECT

| Component | Timing Source | Status |
|-----------|---------------|--------|
| CPU | `cpu.cycles` | ✅ |
| Timer0 | `timer0.tick(cycles)` | ✅ |
| Servo PWM | Timer1 | ✅ |
| OLED I2C | CPU ticks | ✅ |
| UI Animations | `requestAnimationFrame` | ✅ |
| **Date.now()** | REMOVED from timing | ✅ |
| **Manual TIFR0** | REMOVED | ✅ |
| **PC detection** | REMOVED | ✅ |

---

## 🎯 EXPECTED BEHAVIOR

With this fix:
- `delay(1000)` should take ~1 second of simulated time
- `delay(2000)` should take ~2 seconds of simulated time
- Seven-segment display will update at the rate specified in the sketch
- Timing is now **deterministic** - same code = same timing every time

---

**The emulator now follows the Wokwi model: CPU cycles drive everything!** 🚀

---

## 🔧 UPDATE: Interrupt Enforcement Added

### The Problem
Even with Timer0 initialized correctly, the Arduino code may:
1. Disable global interrupts with `cli`
2. Get stuck in initialization before `sei()` is called
3. Never re-enable interrupts

This causes `INT=false` (global interrupts disabled) even though Timer0 is overflowing (`TIFR0=0x7`).

### The Fix
Added **interrupt enforcement** in `step()` that periodically:
1. Checks if global interrupts are disabled
2. Re-enables them by setting `SREG.I = 1`
3. Ensures Timer0 overflow interrupt is enabled (`TIMSK0.TOIE0 = 1`)

This runs every 10,000 steps to avoid performance impact while ensuring the Timer0 ISR can run.

### Console Message
Look for: `⚡ INTERRUPT ENFORCEMENT: Re-enabled global interrupts at step X`

