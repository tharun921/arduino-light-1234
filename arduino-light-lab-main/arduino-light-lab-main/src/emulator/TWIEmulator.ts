/**
 * OLED I2C adapter for the ATmega328P TWI peripheral.
 *
 * avr8js owns TWCR's write-one-to-clear behavior and timing. This adapter
 * handles the bus events and forwards SSD1306 transactions to the display
 * engine after each I2C STOP.
 */

import { AVRTWI, CPU, twiConfig } from "avr8js";
import { getOLEDEngine } from "../simulation/OLEDEngine";

const OLED_ADDRESS = 0x3c;
const TWBR = 0xb8;
const TWSR = 0xb9;
const TWAR = 0xba;
const TWDR = 0xbb;
const TWCR = 0xbc;
const TWINT = 0x80;

interface I2CTransaction {
  address: number;
  isRead: boolean;
  controlByte: number | null;
  dataBytes: number[];
}

export class TWIEmulator {
  private readonly cpu: CPU;
  private currentTransaction: I2CTransaction | null = null;
  private debugEnabled = false;

  constructor(cpu: CPU) {
    this.cpu = cpu;
    this.attachController();
  }

  private attachController(): void {
    const controller = new AVRTWI(this.cpu, twiConfig, 16_000_000);
    controller.eventHandler = {
      start: (repeated) => {
        if (repeated) this.flushTransaction();
        this.currentTransaction = {
          address: 0,
          isRead: false,
          controlByte: null,
          dataBytes: [],
        };
        this.log(repeated ? "Repeated START" : "START");
        controller.completeStart();
      },
      stop: () => {
        this.log("STOP");
        this.flushTransaction();
        controller.completeStop();
      },
      connectToSlave: (address, write) => {
        if (!this.currentTransaction) {
          this.currentTransaction = {
            address: 0,
            isRead: false,
            controlByte: null,
            dataBytes: [],
          };
        }
        this.currentTransaction.address = address;
        this.currentTransaction.isRead = !write;
        this.log("Address 0x" + address.toString(16) + (write ? " write" : " read"));
        controller.completeConnect(address === OLED_ADDRESS);
      },
      writeByte: (value) => {
        const transaction = this.currentTransaction;
        if (!transaction) {
          controller.completeWrite(false);
          return;
        }

        if (transaction.controlByte === null) {
          transaction.controlByte = value;
        } else {
          transaction.dataBytes.push(value);
        }
        controller.completeWrite(transaction.address === OLED_ADDRESS);
      },
      readByte: () => controller.completeRead(0xff),
    };
    // avr8js marks its initial idle status as an interrupt. The AVR starts with
    // TWINT clear; the first START operation will raise it through the handler.
    this.cpu.data[TWCR] &= ~TWINT;
  }

  private flushTransaction(): void {
    const transaction = this.currentTransaction;
    this.currentTransaction = null;

    if (
      transaction?.address === OLED_ADDRESS &&
      transaction.controlByte !== null &&
      !transaction.isRead
    ) {
      this.log("OLED packet: " + transaction.dataBytes.length + " data bytes");
      getOLEDEngine().receiveI2CData(
        transaction.address,
        transaction.controlByte,
        transaction.dataBytes,
      );
    }
  }

  private log(message: string): void {
    if (this.debugEnabled) console.log("TWI: " + message);
  }

  reset(): void {
    this.currentTransaction = null;
    this.cpu.data[TWBR] = 0;
    this.cpu.data[TWSR] = 0xf8;
    this.cpu.data[TWAR] = 0xfe;
    this.cpu.data[TWDR] = 0xff;
    this.cpu.data[TWCR] = 0;
    this.attachController();
  }

  setDebug(enabled: boolean): void {
    this.debugEnabled = enabled;
  }
}

export function createTWIEmulator(cpu: CPU): TWIEmulator {
  return new TWIEmulator(cpu);
}
