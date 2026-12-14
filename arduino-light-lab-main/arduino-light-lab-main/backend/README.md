# Arduino Light Lab - Backend API

Backend server for persisting Arduino circuits to MongoDB database.

## Prerequisites

- **Node.js** (v18 or higher)
- **MongoDB** (local installation)

## MongoDB Installation

### Windows:

1. Download MongoDB Community Server:
   https://www.mongodb.com/try/download/community

2. Install MongoDB:
   - Run the installer
   - Choose "Complete" installation
   - Install as a Windows Service (recommended)

3. Verify installation:
   ```bash
   mongo --version
   ```

### Start MongoDB:

MongoDB should start automatically as a Windows service. If not:

```bash
net start MongoDB
```

## Backend Setup

1. Navigate to backend folder:
   ```bash
   cd backend
   ```

2. Dependencies are already installed!

3. Start the backend server:
   ```bash
   npm run dev
   ```

Server will run on: **http://localhost:3001**

## ESP32 sketch runtime

Arduino CLI also searches the repository's `backend/libraries` folder. It currently bundles `LiquidCrystal_I2C` 2.0.0 so sketches that include `<LiquidCrystal_I2C.h>` can compile on the configured ESP32 target without a separate global library install. The bundled source and MIT license are kept in that folder.

ESP32 sketches compile with Arduino CLI and the installed ESP32 Arduino core. Build & Simulate then runs a first-party, source-level runtime in the browser and sends its GPIO changes to the circuit view. The runtime currently supports setup()/loop() code, pinMode, digitalWrite, analogWrite as a binary output, delay, delayMicroseconds, Serial.begin/print/println, digitalRead/analogRead expressions, simple if/else blocks, and high-level `Wire.begin()` plus basic `LiquidCrystal_I2C` text calls (`init`, `backlight`, `setCursor`, `print`, `clear`). LCD text updates the virtual display model; I2C bus waveforms and timing are not emulated. Wired push buttons and modeled soil, MQ-2, and turbidity sensors can feed digital or analog inputs. Several GPIO outputs can run in the same sketch, and their pin changes are delivered to compatible component engines.

This milestone does not execute the compiled Xtensa binary and is not a cycle-accurate ESP32 chip emulator. The runtime does not yet implement general loops, PWM waveforms, timers, pulseIn, Servo/DHT libraries, I2C/SPI protocols, Wi-Fi, or Bluetooth. Therefore, not every catalog component or Arduino library sketch is supported on ESP32 yet. Arduino CLI validates and compiles the submitted sketch, but compilation alone does not mean the source runtime can execute every compiled capability. No external simulator, token, or credential is required for this runtime.

## STM32 board profiles and compiler

The STM32 catalog includes three separate board targets: Blue Pill F103C8 (`STMicroelectronics:stm32:GenF1:pnum=BLUEPILL_F103C8`), Nucleo-64 C031C6 (`STMicroelectronics:stm32:Nucleo_64:pnum=NUCLEO_C031C6`), and Nucleo-32 L031K6 (`STMicroelectronics:stm32:Nucleo_32:pnum=NUCLEO_L031K6`). Each board has its own compiler target, printed-pin map, LED_BUILTIN pin, and source-runtime profile. They compile separately from Uno (AVR) and ESP32 using the STM32duino core. Install the STM32 core once on the computer running this backend:

```bash
arduino-cli config add board_manager.additional_urls https://github.com/stm32duino/BoardManagerFiles/raw/main/package_stmicroelectronics_index.json
arduino-cli core update-index
arduino-cli core install STMicroelectronics:stm32
```

Then restart the backend. Compile produces STM32 ARM firmware metadata and keeps the `.bin`/`.hex` and `.elf` outputs in a board-specific Arduino Light Lab compiler cache; these files are never passed to the Uno AVR emulator. Build & Simulate then runs a documented source subset: straight-line `setup()`/`loop()`, GPIO modes and digital/analog writes, `delay()`, `Serial.print/println`, input reads and simple braced `if/else`; basic high-level LCD calls use the current display model. GPIO changes feed the existing connected component models using the selected board's pin map. It does not execute the compiled ARM binary, emulate STM32 timer/interrupt behavior, support every Arduino library, or upload firmware to physical hardware. Check the selected board's pinout and 3.3 V GPIO limits before real wiring.

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | Health check |
| `GET` | `/api/projects` | List all projects |
| `GET` | `/api/projects/:id` | Get specific project |
| `POST` | `/api/projects` | Save new project |
| `PUT` | `/api/projects/:id` | Update project |
| `DELETE` | `/api/projects/:id` | Delete project |

## Running Both Servers

You need TWO terminal windows:

**Terminal 1 - Backend:**
```bash
cd backend
npm run dev
```

**Terminal 2 - Frontend:**
```bash
npm run dev
```

---

## Troubleshooting

### MongoDB Connection Error

If you see:
```
❌ MongoDB connection error: connect ECONNREFUSED 127.0.0.1:27017
```

**Solution:**
1. Make sure MongoDB is installed
2. Start MongoDB service:
   ```bash
   net start MongoDB
   ```

### Port Already in Use

If port 3001 is taken:
1. Edit `.env` file
2. Change `PORT=3001` to another port like `PORT=3002`
3. Update `API_URL` in `src/services/apiService.ts`

---

## Environment Variables

File: `.env`

```
MONGODB_URI=mongodb://localhost:27017/arduino-lab
PORT=3001
```

---

## Database

**Database Name:** `arduino-lab`  
**Collection:** `projects`

Each project contains:
- name
- description  
- components (array)
- wires (array)
- code (Arduino code)
- createdAt
- updatedAt
