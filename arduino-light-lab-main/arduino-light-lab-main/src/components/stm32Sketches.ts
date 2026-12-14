export interface ParallelLcdPins {
  rs: number;
  enable: number;
  d4: number;
  d5: number;
  d6: number;
  d7: number;
}

/** Make a self-contained STM32duino sketch for the catalog's direct-wired 16x2 LCD. */
export function createStm32ParallelLcdSketch(pins: ParallelLcdPins): string {
  return `#include <LiquidCrystal.h>

const uint8_t LCD_RS = ${pins.rs};
const uint8_t LCD_ENABLE = ${pins.enable};
const uint8_t LCD_D4 = ${pins.d4};
const uint8_t LCD_D5 = ${pins.d5};
const uint8_t LCD_D6 = ${pins.d6};
const uint8_t LCD_D7 = ${pins.d7};

LiquidCrystal lcd(LCD_RS, LCD_ENABLE, LCD_D4, LCD_D5, LCD_D6, LCD_D7);

void setup() {
  lcd.begin(16, 2);
  lcd.setCursor(0, 0);
  lcd.print("STM32 LCD ready");
}

void loop() {
}
`;
}
