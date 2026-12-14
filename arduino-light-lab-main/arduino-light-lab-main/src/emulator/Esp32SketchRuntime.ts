/**
 * First-party source-level Arduino sketch runtime for ESP32 and STM32 targets.
 *
 * This runs a deliberately small, documented Arduino sketch subset after the
 * real ESP32 compiler has accepted it. It is a source-level educational runtime,
 * not an Xtensa CPU or silicon emulator.
 */
import { STM32_BOARD_PROFILES, type Stm32BoardProfile } from "../config/boardProfiles";

export interface Esp32SketchCallbacks {
  onGPIO: (pin: number, high: boolean) => void;
  onOutput: (text: string) => void;
  onError: (error: Error) => void;
  onLCD?: (objectName: string, method: string, args: Array<number | string | boolean>) => void;
}

interface SketchRuntimeProfile {
  boardName: string;
  maxGpio: number;
  ledBuiltin: number;
  analogMax: number;
  pinAliases?: Readonly<Record<string, number>>;
  reservedPins?: readonly number[];
}

const ESP32_PROFILE: SketchRuntimeProfile = {
  boardName: "ESP32 DevKit V1", maxGpio: 39, ledBuiltin: 2, analogMax: 4095,
  reservedPins: [6, 7, 8, 9, 10, 11],
};
function stripComments(source: string): string {
  let out = "";
  let quote = "";
  let escaped = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (quote) {
      out += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      out += char;
    } else if (char === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
      out += "\n";
    } else if (char === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 1;
    } else out += char;
  }
  return out;
}

function readFunctionBody(source: string, name: string): string {
  const match = new RegExp("\\b(?:void|int|bool|boolean|long|float|double)\\s+" + name + "\\s*\\(\\s*\\)\\s*\\{").exec(source);
  if (!match) throw new Error("Sketch needs a " + name + "() function.");
  const start = match.index + match[0].length;
  let depth = 1;
  let quote = "";
  let escaped = false;
  for (let i = start; i < source.length; i += 1) {
    const char = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "{") depth += 1;
    else if (char === "}" && --depth === 0) return source.slice(start, i);
  }
  throw new Error("The " + name + "() function has an unclosed brace.");
}

function splitArguments(value: string): string[] {
  const result: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    else if (char === "," && depth === 0) {
      result.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (value.slice(start).trim()) result.push(value.slice(start).trim());
  return result;
}

function splitStatements(body: string): string[] {
  const statements: string[] = [];
  let start = 0;
  let parens = 0;
  let braces = 0;
  let quote = "";
  let escaped = false;
  for (let i = 0; i < body.length; i += 1) {
    const char = body[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") parens += 1;
    else if (char === ")") parens -= 1;
    else if (char === "{") braces += 1;
    else if (char === "}") {
      braces -= 1;
      if (braces === 0 && parens === 0) {
        let next = i + 1;
        while (/\s/.test(body[next] || "")) next += 1;
        if (!body.slice(next).startsWith("else")) {
          const statement = body.slice(start, i + 1).trim();
          if (statement) statements.push(statement);
          start = i + 1;
        }
      }
    } else if (char === ";" && parens === 0 && braces === 0) {
      const statement = body.slice(start, i).trim();
      if (statement) statements.push(statement);
      start = i + 1;
    }
  }
  const tail = body.slice(start).trim();
  if (tail) statements.push(tail);
  return statements;
}

type RuntimeValue = number | string | boolean;

export class Esp32SketchRuntime {
  private analogMax: number;

  constructor(private readonly profile: SketchRuntimeProfile = ESP32_PROFILE) {
    this.analogMax = profile.analogMax;
  }

  private stopped = true;
  private values = new Map<string, RuntimeValue>();
  private modes = new Map<number, string>();
  private levels = new Map<number, boolean>();
  private timers = new Map<number, () => void>();
  private nextTimer = 0;
  private serialBuffer = "";
  private callbacks: Esp32SketchCallbacks | null = null;
  private startedAt = 0;
  private buttonPins: Record<string, number> = {};
  private inputLevels = new Map<number, boolean>();
  private analogInputs = new Map<number, number>();

  async start(code: string, callbacks: Esp32SketchCallbacks, buttonPins: Record<string, number> = {}): Promise<void> {
    this.stop();
    this.stopped = false;
    this.callbacks = callbacks;
    this.buttonPins = buttonPins;
    this.inputLevels.clear();
    this.analogInputs.clear();
    this.startedAt = performance.now();
    this.values.clear();
    this.modes.clear();
    this.levels.clear();
    this.serialBuffer = "";

    try {
      const source = stripComments(code).replace(/^\s*#include\s*<[^>]+>\s*$/gm, "");
      this.readGlobals(source);
      const setup = readFunctionBody(source, "setup");
      const loop = readFunctionBody(source, "loop");
      this.validateBody(setup, "setup");
      this.validateBody(loop, "loop");
      await this.executeBody(setup);
      if (!this.stopped) void this.runLoop(loop);
    } catch (error) {
      this.stop();
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  private validateBody(body: string, functionName: string): void {
    const unsupported = body.match(/\b(for|while|switch|case|return|attachInterrupt|pulseIn|tone|millis|micros)\b/);
    if (unsupported) {
      throw new Error("The first " + this.profile.boardName + " source-runtime milestone supports straight-line setup()/loop() sketches. " +
        "\"" + unsupported[0] + "\" is not implemented yet (" + functionName + "()).");
    }
    if ((body.match(/\{/g) || []).length !== (body.match(/\}/g) || []).length) {
      throw new Error("Unbalanced code block in " + functionName + "().");
    }
  }

  private readGlobals(source: string): void {
    this.values.set("LED_BUILTIN", this.profile.ledBuiltin);
    this.values.set("HIGH", 1);
    this.values.set("LOW", 0);
    this.values.set("OUTPUT", 1);
    this.values.set("INPUT", 0);
    this.values.set("INPUT_PULLUP", 2);
    this.values.set("INPUT_PULLDOWN", 3);
    if (this.profile === ESP32_PROFILE) {
      // ESP32 DevKit V1 Arduino-core analog aliases; A0–A5 are ADC1 pins.
      [36, 39, 34, 35, 32, 33, 25, 26, 27, 14, 12, 13, 4, 0, 2, 15]
        .forEach((pin, index) => this.values.set("A" + index, pin));
    }
    Object.entries(this.profile.pinAliases ?? {}).forEach(([alias, pin]) => this.values.set(alias, pin));
    const defines = [...source.matchAll(/^\s*#define\s+(\w+)\s+([^\r\n]+)$/gm)];
    for (const [, name, value] of defines) this.values.set(name, this.valueOf(value.trim()));
    const declarations = [...source.matchAll(/\b(?:const\s+)?(?:unsigned\s+)?(?:int|long|short|byte|uint8_t|uint16_t|uint32_t|bool|boolean|float|double)\s+(\w+)\s*=\s*([^;]+);/g)];
    for (const [, name, value] of declarations) this.values.set(name, this.valueOf(value.trim()));
  }

  private valueOf(expression: string): RuntimeValue {
    const text = expression.trim();
    if (/^"[\s\S]*"$/.test(text)) return text.slice(1, -1).replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\"/g, '"');
    if (/^'(?:\\.|[^'])'$/.test(text)) return text.charCodeAt(1);
    if (this.values.has(text)) return this.values.get(text)!;
    if (/^(?:true|false)$/i.test(text)) return text.toLowerCase() === "true";
    if (/^0x[\da-f]+$/i.test(text)) return Number.parseInt(text, 16);
    if (/^-?\d+(?:\.\d+)?$/.test(text)) return Number(text);
    if (/^!\s*(\w+)$/.test(text)) return !this.truth(this.valueOf(text.slice(1)));
    const digitalRead = text.match(/^digitalRead\s*\(([\s\S]*)\)$/);
    if (digitalRead) return this.readDigital(this.gpio(digitalRead[1]));
    const analogRead = text.match(/^analogRead\s*\(([\s\S]*)\)$/);
    if (analogRead) return this.analogInputs.get(this.gpio(analogRead[1])) ?? 0;
    const mapCall = text.match(/^map\s*\(([\s\S]*)\)$/);
    if (mapCall) {
      const [value, inMin, inMax, outMin, outMax] = splitArguments(mapCall[1]).map((item) => Number(this.valueOf(item)));
      if (inMax === inMin) throw new Error("map() input range cannot be zero.");
      return Math.trunc((value - inMin) * (outMax - outMin) / (inMax - inMin) + outMin);
    }
    const constrainCall = text.match(/^constrain\s*\(([\s\S]*)\)$/);
    if (constrainCall) {
      const [value, low, high] = splitArguments(constrainCall[1]).map((item) => Number(this.valueOf(item)));
      return Math.min(Math.max(value, low), high);
    }
    if (text.includes("+") && !/^"(?:\\.|[^"\\])*"$/.test(text)) {
      const parts = text.split("+").map((part) => this.valueOf(part));
      return parts.some((part) => typeof part === "string") ? parts.join("") : parts.reduce<number>((sum, part) => sum + Number(part), 0);
    }
    throw new Error("Unsupported sketch value \"" + text + "\". Use a number, constant, or simple string in this runtime milestone.");
  }

  private truth(value: RuntimeValue): boolean {
    return typeof value === "string" ? value.length > 0 : Boolean(value);
  }

  private async executeBody(body: string): Promise<void> {
    for (const statement of splitStatements(body)) {
      if (this.stopped) return;
      await this.executeStatement(statement);
    }
  }

  private async executeStatement(statement: string): Promise<void> {
    statement = statement.trim().replace(/;$/, "").trim();
    const conditional = statement.match(/^if\s*\(([\s\S]*?)\)\s*\{([\s\S]*?)\}(?:\s*else\s*\{([\s\S]*?)\})?$/);
    if (conditional) {
      const body = conditional[3] === undefined
        ? (this.condition(conditional[1]) ? conditional[2] : "")
        : (this.condition(conditional[1]) ? conditional[2] : conditional[3]);
      await this.executeBody(body);
      return;
    }
    if (/^if\b/.test(statement)) throw new Error("if/else blocks must use braces in this runtime.");
    const declaration = statement.match(/^(?:(?:const|static)\s+)?(?:unsigned\s+)?(?:int|long|short|byte|uint8_t|uint16_t|uint32_t|bool|boolean|float|double)\s+(\w+)\s*=\s*(.+)$/);
    if (declaration) {
      this.values.set(declaration[1], this.valueOf(declaration[2]));
      return;
    }
    const assignment = statement.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
    if (assignment) {
      this.values.set(assignment[1], this.valueOf(assignment[2]));
      return;
    }
    const call = statement.match(/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)\s*\(([\s\S]*)\)$/);
    if (!call) throw new Error("Unsupported statement: " + statement.slice(0, 100));
    const args = splitArguments(call[2]);
    const name = call[1];
    if (name === "pinMode") {
      const mode = this.valueOf(args[1]);
      this.modes.set(this.gpio(args[0]), String(mode));
    } else if (name === "digitalWrite" || name === "analogWrite") {
      const pin = this.gpio(args[0]);
      if (this.modes.get(pin) !== "1" && this.modes.get(pin) !== "OUTPUT") throw new Error("GPIO" + pin + " must be configured with pinMode(" + pin + ", OUTPUT) before writing.");
      const value = this.valueOf(args[1]);
      const high = name === "analogWrite" ? Number(value) > 0 : this.truth(value);
      this.levels.set(pin, high);
      this.callbacks?.onGPIO(pin, high);
    } else if (name === "digitalRead") {
      return;
    } else if (name === "delay" || name === "delayMicroseconds") {
      const duration = Math.max(0, Number(this.valueOf(args[0])) / (name === "delayMicroseconds" ? 1000 : 1));
      await this.pause(Math.min(duration, 60_000));
    } else if (name === "Serial.begin") {
      return;
    } else if (name === "analogReadResolution") {
      const bits = Number(this.valueOf(args[0]));
      if (!Number.isInteger(bits) || bits < 1 || bits > 12) throw new Error("analogReadResolution() supports 1–12 bits in this runtime.");
      this.analogMax = (2 ** bits) - 1;
      return;
    } else if (name === "Serial.print" || name === "Serial.println") {
      const value = args.length ? this.valueOf(args[0]) : "";
      this.serialBuffer += String(value);
      if (name.endsWith("println")) this.flushSerial("\n");
    } else if (name === "Wire.begin" || name === "Wire.setClock") {
      // I2C calls are represented by high-level device adapters in this
      // source runtime; the bus waveform itself is not emulated.
      return;
    } else {
      const lcdCall = name.match(/^([A-Za-z_]\w*)\.(init|begin|backlight|noBacklight|setCursor|print|println|clear|home|display|noDisplay|cursor|noCursor|blink|noBlink)$/i);
      if (lcdCall) {
        const supportedMethods = new Set(["init", "begin", "backlight", "nobacklight", "setcursor", "print", "println", "clear", "home", "display", "nodisplay", "cursor", "nocursor", "blink", "noblink"]);
        const method = lcdCall[2].toLowerCase();
        if (!supportedMethods.has(method)) throw new Error("Unsupported LCD operation " + method + ".");
        const values = args.map((argument) => this.valueOf(argument));
        this.callbacks?.onLCD?.(lcdCall[1], method, values);
      } else {
        throw new Error("\"" + name + "()\" is not implemented in the first " + this.profile.boardName + " runtime milestone.");
      }
    }
  }

  private gpio(expression: string): number {
    const pin = Number(this.valueOf(expression));
    if (!Number.isInteger(pin) || pin < 0 || pin > this.profile.maxGpio) throw new Error("Pin \"" + expression + "\" is outside the supported " + this.profile.boardName + " range 0–" + this.profile.maxGpio + ".");
    if (this.profile.reservedPins?.includes(pin)) throw new Error("GPIO" + pin + " is reserved for flash on the ESP32 DevKit V1. Choose a different GPIO.");
    return pin;
  }

  private readDigital(pin: number): number {
    if (this.modes.get(pin) === "1" || this.modes.get(pin) === "OUTPUT") return this.levels.get(pin) ? 1 : 0;
    if (this.inputLevels.has(pin)) return this.inputLevels.get(pin) ? 1 : 0;
    return this.modes.get(pin) === "2" ? 1 : 0;
  }

  private condition(expression: string): boolean {
    const text = expression.trim();
    const split = text.match(/^([\s\S]+?)\s*(==|!=|>=|<=|>|<)\s*([\s\S]+)$/);
    if (split) {
      const leftRead = split[1].match(/^digitalRead\s*\(([\s\S]*)\)$/);
      const rightRead = split[3].match(/^digitalRead\s*\(([\s\S]*)\)$/);
      const left = leftRead ? this.readDigital(this.gpio(leftRead[1])) : this.valueOf(split[1]);
      const right = rightRead ? this.readDigital(this.gpio(rightRead[1])) : this.valueOf(split[3]);
      switch (split[2]) {
        case "==": return left === right || Number(left) === Number(right);
        case "!=": return !(left === right || Number(left) === Number(right));
        case ">": return Number(left) > Number(right);
        case "<": return Number(left) < Number(right);
        case ">=": return Number(left) >= Number(right);
        case "<=": return Number(left) <= Number(right);
      }
    }
    const read = text.match(/^digitalRead\s*\(([\s\S]*)\)$/);
    if (read) return this.readDigital(this.gpio(read[1])) !== 0;
    const negatedRead = text.match(/^!\s*digitalRead\s*\(([\s\S]*)\)$/);
    if (negatedRead) return this.readDigital(this.gpio(negatedRead[1])) === 0;
    return this.truth(this.valueOf(text));
  }

  setButtonInput(instanceId: string, pressed: boolean): void {
    const pin = this.buttonPins[instanceId];
    if (pin === undefined) return;
    const pullUp = this.modes.get(pin) === "2";
    this.inputLevels.set(pin, pullUp ? !pressed : pressed);
  }

  setDigitalInput(pin: number, high: boolean): void {
    if (Number.isInteger(pin) && pin >= 0 && pin <= this.profile.maxGpio) this.inputLevels.set(pin, high);
  }

  setAnalogInput(pin: number, value: number): void {
    if (!Number.isInteger(pin) || pin < 0 || pin > this.profile.maxGpio) return;
    const normalized = Math.max(0, Math.min(4095, Number(value))) / 4095;
    this.analogInputs.set(pin, Math.round(normalized * this.analogMax));
  }

  private flushSerial(suffix = ""): void {
    this.callbacks?.onOutput(this.serialBuffer + suffix);
    this.serialBuffer = "";
  }

  private async runLoop(body: string): Promise<void> {
    while (!this.stopped) {
      try {
        await this.executeBody(body);
        await this.pause(0);
      } catch (error) {
        this.callbacks?.onError(error instanceof Error ? error : new Error(String(error)));
        this.stop();
      }
    }
  }

  private pause(milliseconds: number): Promise<void> {
    if (this.stopped) return Promise.resolve();
    return new Promise((resolve) => {
      const id = ++this.nextTimer;
      const finish = () => {
        this.timers.delete(id);
        resolve();
      };
      const timer = window.setTimeout(finish, milliseconds);
      this.timers.set(id, () => {
        window.clearTimeout(timer);
        finish();
      });
    });
  }

  stop(): void {
    this.stopped = true;
    this.timers.forEach((finish) => finish());
    this.timers.clear();
    this.callbacks = null;
  }

  elapsedMilliseconds(): number {
    return Math.max(0, performance.now() - this.startedAt);
  }
}

/** Source-level educational runtime for the selected STM32 board profile. */
export class Stm32SketchRuntime extends Esp32SketchRuntime {
  constructor(board: Stm32BoardProfile = STM32_BOARD_PROFILES["stm32-bluepill-f103c8"]) {
    super({
      boardName: board.name,
      maxGpio: board.maxGpio,
      ledBuiltin: board.ledBuiltin,
      analogMax: board.analogMax,
      pinAliases: board.pinAliases,
    });
  }
}
