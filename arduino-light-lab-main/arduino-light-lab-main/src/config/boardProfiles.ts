/** Board-specific compiler, pin, and runtime profiles for STM32 targets. */
export type Stm32BoardName =
  | "STM32 Blue Pill F103C8"
  | "STM32 Nucleo-64 C031C6"
  | "STM32 Nucleo-32 L031K6";

export interface Stm32BoardProfile {
  id: string;
  name: Stm32BoardName;
  mcu: string;
  clockMHz: number;
  flashKB: number;
  ramKB: number;
  fqbn: string;
  ledBuiltin: number;
  maxGpio: number;
  analogMax: number;
  pinNumbers: Readonly<Record<string, number>>;
  pinAliases: Readonly<Record<string, number>>;
}

function makeProfile(
  board: Omit<Stm32BoardProfile, "pinAliases">,
): Stm32BoardProfile {
  const pinAliases = Object.fromEntries(
    Object.entries(board.pinNumbers).map(([name, pin]) => [name.toUpperCase(), pin]),
  );
  return {
    ...board,
    pinNumbers: Object.freeze({ ...board.pinNumbers }),
    pinAliases: Object.freeze(pinAliases),
  };
}

const bluePillPinNumbers: Readonly<Record<string, number>> = {
  pb9: 0, pb8: 1, pb7: 2, pb6: 3, pb5: 4, pb4: 5, pb3: 6,
  pa15: 7, pa12: 8, pa11: 9, pa10: 10, pa9: 11, pa8: 12,
  pb15: 13, pb14: 14, pb13: 15, pb12: 16,
  pc13: 17, pc14: 18, pc15: 19,
  pa0: 20, pa1: 21, pa2: 22, pa3: 23, pa4: 24, pa5: 25, pa6: 26, pa7: 27,
  pb0: 28, pb1: 29, pb10: 30, pb11: 31, pb2: 32, pa13: 33, pa14: 34,
  a0: 20, a1: 21, a2: 22, a3: 23, a4: 24, a5: 25, a6: 26, a7: 27, a8: 28, a9: 29,
};

const nucleoC031PinNumbers: Readonly<Record<string, number>> = {
  pb7: 0, pb6: 1, pa10: 2, pb3: 3, pb10: 4, pb4: 5, pb5: 6, pa15: 7,
  pa9: 8, pc7: 9, pb0: 10, pa7: 11, pa6: 12, pa5: 13,
  pb8: 14, pb9: 15,
  pa0: 16, pa1: 17, pa4: 18, pb1: 19,
  d0: 0, d1: 1, d2: 2, d3: 3, d4: 4, d5: 5, d6: 6, d7: 7,
  d8: 8, d9: 9, d10: 10, d11: 11, d12: 12, d13: 13, d14: 14, d15: 15,
  a0: 16, a1: 17, a2: 18, a3: 19, a4: 15, a5: 14,
};

const nucleoL031PinNumbers: Readonly<Record<string, number>> = {
  pa10: 0, pa9: 1, pa12: 2, pb0: 3, pb7: 4, pb6: 5, pb1: 6, pc14: 7,
  pc15: 8, pa8: 9, pa11: 10, pb5: 11, pb4: 12, pb3: 13,
  pa0: 14, pa1: 15, pa3: 16, pa4: 17, pa5: 18, pa6: 19, pa7: 20, pa2: 21,
  d0: 0, d1: 1, d2: 2, d3: 3, d4: 4, d5: 5, d6: 6, d7: 7,
  d8: 8, d9: 9, d10: 10, d11: 11, d12: 12, d13: 13,
  a0: 14, a1: 15, a2: 16, a3: 17, a4: 18, a5: 19, a6: 20, a7: 21,
};

export const STM32_BOARD_PROFILES: Readonly<Record<string, Stm32BoardProfile>> = Object.freeze({
  "stm32-bluepill-f103c8": makeProfile({
    id: "stm32-bluepill-f103c8",
    name: "STM32 Blue Pill F103C8",
    mcu: "STM32F103C8T6 · Cortex-M3",
    clockMHz: 72,
    flashKB: 64,
    ramKB: 20,
    fqbn: "STMicroelectronics:stm32:GenF1:pnum=BLUEPILL_F103C8",
    ledBuiltin: 17,
    maxGpio: 34,
    analogMax: 1023,
    pinNumbers: bluePillPinNumbers,
  }),
  "stm32-nucleo-c031c6": makeProfile({
    id: "stm32-nucleo-c031c6",
    name: "STM32 Nucleo-64 C031C6",
    mcu: "STM32C031C6 · Cortex-M0+",
    clockMHz: 48,
    flashKB: 32,
    ramKB: 12,
    fqbn: "STMicroelectronics:stm32:Nucleo_64:pnum=NUCLEO_C031C6",
    ledBuiltin: 13,
    maxGpio: 19,
    analogMax: 4095,
    pinNumbers: nucleoC031PinNumbers,
  }),
  "stm32-nucleo-l031k6": makeProfile({
    id: "stm32-nucleo-l031k6",
    name: "STM32 Nucleo-32 L031K6",
    mcu: "STM32L031K6 · Cortex-M0+",
    clockMHz: 32,
    flashKB: 32,
    ramKB: 8,
    fqbn: "STMicroelectronics:stm32:Nucleo_32:pnum=NUCLEO_L031K6",
    ledBuiltin: 13,
    maxGpio: 21,
    analogMax: 4095,
    pinNumbers: nucleoL031PinNumbers,
  }),
});

export type Stm32BoardId = keyof typeof STM32_BOARD_PROFILES;

export const getStm32BoardProfile = (boardId: string | undefined): Stm32BoardProfile | undefined =>
  boardId ? STM32_BOARD_PROFILES[boardId] : undefined;

export const isStm32Board = (boardId: string): boolean =>
  getStm32BoardProfile(boardId) !== undefined;

/** Resolve a canvas pin ID or Arduino alias to its board runtime pin number. */
export const stm32PinNumber = (boardId: string, pinId: string): number | undefined =>
  getStm32BoardProfile(boardId)?.pinNumbers[pinId.toLowerCase()];

export const STM32_BLUEPILL_FQBN = STM32_BOARD_PROFILES["stm32-bluepill-f103c8"].fqbn;
export const STM32_BLUEPILL_PIN_NUMBERS = bluePillPinNumbers;
export const STM32_BLUEPILL_PIN_ALIASES = STM32_BOARD_PROFILES["stm32-bluepill-f103c8"].pinAliases;
export const stm32BluePillPinNumber = (pinId: string): number | undefined =>
  stm32PinNumber("stm32-bluepill-f103c8", pinId);
