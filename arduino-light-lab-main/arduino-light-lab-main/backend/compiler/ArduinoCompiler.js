const { exec, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const util = require('util');
const glob = require('glob');
const { ServoLibraryInjector } = require('./ServoLibraryInjector');

const execPromise = util.promisify(exec);
const execFilePromise = util.promisify(execFile);

/**
 * ArduinoCompiler - Compiles Arduino code using Arduino CLI
 * 
 * This module handles:
 * 1. Creating temporary .ino files
 * 2. Invoking arduino-cli to compile code
 * 3. Parsing generated HEX files (Intel HEX format)
 * 4. Returning compiled binary data
 * 5. Cleaning up temporary files
 */
class ArduinoCompiler {
    constructor() {
        this.tempDir = path.join(os.tmpdir(), 'arduino-lab-compiler');
        this.ensureTempDir();
        this._cliPath = null;       // Cached arduino-cli path
        this._avrCorePath = null;   // Cached AVR core libraries path
        this.compileQueues = new Map(); // Keep persistent ARM-board build folders safe from concurrent writes
    }

    /**
     * Ensures the temporary directory exists
     */
    ensureTempDir() {
        if (!fs.existsSync(this.tempDir)) {
            fs.mkdirSync(this.tempDir, { recursive: true });
        }
    }

    /**
     * Discover the arduino-cli executable path.
     * Checks (in order): ARDUINO_CLI_PATH env, known install locations, then PATH.
     */
    findArduinoCLI() {
        if (this._cliPath) return this._cliPath;

        // 1. Environment variable override
        if (process.env.ARDUINO_CLI_PATH && fs.existsSync(process.env.ARDUINO_CLI_PATH)) {
            this._cliPath = process.env.ARDUINO_CLI_PATH;
            return this._cliPath;
        }

        // 2. Known Windows install locations
        const knownPaths = [
            path.join(os.homedir(), 'Arduino CLI', 'arduino-cli.exe'),
            path.join(process.env.LOCALAPPDATA || '', 'Arduino CLI', 'arduino-cli.exe'),
            path.join(process.env.ProgramFiles || '', 'Arduino CLI', 'arduino-cli.exe'),
        ];
        for (const p of knownPaths) {
            if (p && fs.existsSync(p)) {
                this._cliPath = p;
                return this._cliPath;
            }
        }

        // 3. Fall back to bare command (hope it's in PATH)
        this._cliPath = 'arduino-cli';
        return this._cliPath;
    }

    /**
     * Discover the installed AVR core libraries path dynamically.
     * Finds the actual installed version instead of hardcoding 1.8.6 or 1.8.8.
     */
    findAvrCorePath() {
        if (this._avrCorePath) return this._avrCorePath;

        const arduinoBase = path.join(
            process.env.LOCALAPPDATA || process.env.HOME || os.homedir(),
            'Arduino15', 'packages', 'arduino', 'hardware', 'avr'
        );

        try {
            if (fs.existsSync(arduinoBase)) {
                const versions = fs.readdirSync(arduinoBase)
                    .filter(d => fs.statSync(path.join(arduinoBase, d)).isDirectory())
                    .sort()  // Sort to get latest version
                    .reverse();

                if (versions.length > 0) {
                    this._avrCorePath = path.join(arduinoBase, versions[0]);
                    console.log(`📁 Found AVR core: ${versions[0]} at ${this._avrCorePath}`);
                    return this._avrCorePath;
                }
            }
        } catch (err) {
            console.warn('⚠️ Could not discover AVR core path:', err.message);
        }

        return null;
    }

    /**
     * Check if Arduino CLI is installed and available
     */
    async checkArduinoCLI() {
        try {
            const cliPath = this.findArduinoCLI();
            const { stdout } = await execPromise(`"${cliPath}" version`);
            console.log('✅ Arduino CLI found:', stdout.trim());
            return { available: true, version: stdout.trim(), path: cliPath };
        } catch (error) {
            console.error('❌ Arduino CLI not found');
            return {
                available: false,
                error: 'Arduino CLI is not installed. Please install from https://arduino.github.io/arduino-cli/'
            };
        }
    }

    /**
     * Compiles Arduino code and returns compiled HEX data
     * 
     * @param {string} code - Arduino source code (.ino file content)
     * @param {string} board - Board FQBN (fully qualified board name), default: arduino:avr:uno
     * @returns {Promise<Object>} Compilation result
     */
    async compileArduinoCode(code, board = 'arduino:avr:uno') {
        const isCachedCore = /^(?:esp32:esp32:|STMicroelectronics:stm32:)/i.test(board);
        if (!isCachedCore) {
            return this.compileArduinoCodeInternal(code, board);
        }

        // ESP32 and STM32 builds share incremental build directories per board. Serialize
        // requests for the same board so concurrent users cannot overwrite its
        // sketch or build outputs while Arduino CLI is running.
        const queueKey = board.toLowerCase();
        const previousBuild = this.compileQueues.get(queueKey) || Promise.resolve();
        let releaseBuild;
        const buildGate = new Promise((resolve) => { releaseBuild = resolve; });
        const queuedBuild = previousBuild.then(() => buildGate);
        this.compileQueues.set(queueKey, queuedBuild);
        await previousBuild;

        try {
            return await this.compileArduinoCodeInternal(code, board);
        } finally {
            releaseBuild();
            if (this.compileQueues.get(queueKey) === queuedBuild) {
                this.compileQueues.delete(queueKey);
            }
        }
    }

    async compileArduinoCodeInternal(code, board) {
        console.log('\n🔨 Starting Arduino compilation...');
        console.log(`📋 Board: ${board} `);
        console.log(`📝 Code length: ${code.length} characters`);
        const isEsp32Board = /^esp32:esp32:/i.test(board);
        const isStm32Board = /^STMicroelectronics:stm32:/i.test(board);
        const isAvrBoard = !isEsp32Board && !isStm32Board;
        const isArmBoard = isEsp32Board || isStm32Board;
        const architecture = isStm32Board ? 'ARM Cortex-M' : 'ESP32';

        // Check if Arduino CLI is available
        const cliCheck = await this.checkArduinoCLI();
        if (!cliCheck.available) {
            return {
                success: false,
                error: cliCheck.error,
                errors: [cliCheck.error],
                warnings: []
            };
        }

        // Keep stable build paths for large ESP32/STM32 cores so Arduino CLI
        // can reuse unchanged core and library objects. AVR HEX builds stay
        // isolated because their output is loaded by the AVR emulator.
        const timestamp = Date.now();
        const boardCacheName = board.toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
        const projectName = isArmBoard ? `sketch_${boardCacheName}` : `sketch_${timestamp}`;
        const cacheFolder = isStm32Board ? 'stm32-cache' : 'esp32-cache';
        const projectDir = isArmBoard
            ? path.join(this.tempDir, cacheFolder, projectName)
            : path.join(this.tempDir, projectName);
        const sketchFile = path.join(projectDir, `${projectName}.ino`);

        // ✅ CRITICAL FIX: Declare these outside try block so catch can access them
        const servoInjector = new ServoLibraryInjector();
        let usesServo = false;

        try {
            // Create project directory
            fs.mkdirSync(projectDir, { recursive: true });
            console.log(`📁 Created project directory: ${projectDir}`);

            // Write sketch file
            fs.writeFileSync(sketchFile, code, 'utf8');
            console.log(`📄 Created sketch file: ${sketchFile} `);
            console.log('\n🔍 EXACT CODE RECEIVED:');
            console.log('═══════════════════════════════════════');
            code.split('\n').forEach((line, i) => {
                console.log(`Line ${i + 1}: "${line}"`);
            });
            console.log('═══════════════════════════════════════\n');

            // Check if sketch uses Servo library
            // The injected Servo shim is only for the AVR emulator. ARM boards
            // must resolve their own architecture-compatible library/core.
            usesServo = isAvrBoard && await servoInjector.sketchUsesServo(code);

            if (usesServo) {
                console.log('🎯 Detected Servo library usage - injecting Servo source files...');
                await servoInjector.injectServoLibrary(projectDir);
            }

            // Compile the sketch with explicit build path
            console.log('🔧 Running arduino-cli compile...');
            const buildPath = path.join(projectDir, 'build');

            // ✅ FIX: Use dynamically discovered arduino-cli path (not hardcoded)
            const arduinoCliPath = this.findArduinoCLI();

            // ✅ FIX: Dynamically discover AVR core libraries path (not hardcoded 1.8.6)
            const avrCorePath = isAvrBoard ? this.findAvrCorePath() : null;
            const avrLibPath = avrCorePath ? path.join(avrCorePath, 'libraries') : '';

            // Remove stale artifacts so a failed build cannot reuse old firmware.
            if (isArmBoard) {
                const previousFirmware = path.join(buildPath, `${projectName}.ino.bin`);
                if (fs.existsSync(previousFirmware)) fs.unlinkSync(previousFirmware);
                const previousMergedFirmware = path.join(buildPath, `${projectName}.ino.merged.bin`);
                if (fs.existsSync(previousMergedFirmware)) fs.unlinkSync(previousMergedFirmware);
                const previousHex = path.join(buildPath, `${projectName}.ino.hex`);
                if (fs.existsSync(previousHex)) fs.unlinkSync(previousHex);
                const previousElf = path.join(buildPath, `${projectName}.ino.elf`);
                if (fs.existsSync(previousElf)) fs.unlinkSync(previousElf);
            }
            const compileArgs = ['compile', '--fqbn', board];
            // Resolve libraries bundled with this project for both boards. This
            // keeps common display sketches reproducible on fresh installations.
            const projectLibrariesPath = path.join(__dirname, '..', 'libraries');
            if (fs.existsSync(projectLibrariesPath)) {
                compileArgs.push('--libraries', projectLibrariesPath);
            }
            if (isAvrBoard) {
                compileArgs.push('--build-property', 'build.bootloader=no');
                if (avrLibPath && fs.existsSync(avrLibPath)) {
                    compileArgs.push('--libraries', avrLibPath);
                }
            }
            compileArgs.push('--build-path', buildPath, projectDir);
            console.log('📝 Compile command:', arduinoCliPath, compileArgs.join(' '));

            // Run Arduino CLI directly instead of through cmd.exe. This avoids
            // Windows quoting issues for workspace paths containing spaces and
            // gives the UI a bounded failure response if a toolchain hangs.
            const compileTimeout = isArmBoard ? 5 * 60 * 1000 : 2 * 60 * 1000;
            const { stdout, stderr } = await execFilePromise(arduinoCliPath, compileArgs, {
                maxBuffer: 10 * 1024 * 1024,
                timeout: compileTimeout,
                windowsHide: true,
            });

            console.log('✅ Compilation successful!');

            // Parse warnings from stderr
            const warnings = this.parseWarnings(stderr);
            if (warnings.length > 0) {
                console.log(`⚠️ Compilation warnings: ${warnings.length} `);
                warnings.forEach((warning, i) => console.log(`   ${i + 1}. ${warning} `));
            }

            // ARM firmware is not AVR Intel HEX for AVR8js. Return target
            // metadata for ESP32/STM32 instead of sending it to the Uno CPU.
            if (isEsp32Board) {
                const binFile = path.join(buildPath, `${projectName}.ino.bin`);
                if (!fs.existsSync(binFile)) {
                    const files = fs.existsSync(buildPath) ? fs.readdirSync(buildPath) : [];
                    throw new Error(`ESP32 firmware binary not found. Build output: ${files.join(', ') || 'empty'}`);
                }

                const firmwareSize = fs.statSync(binFile).size;
                const mergedFirmwarePath = path.join(buildPath, `${projectName}.ino.merged.bin`);
                if (!fs.existsSync(mergedFirmwarePath)) {
                    const files = fs.existsSync(buildPath) ? fs.readdirSync(buildPath) : [];
                    throw new Error(`Arduino CLI did not create the merged ESP32 flash image for ESP32 flashing. Build output: ${files.join(', ') || 'empty'}`);
                }
                const elfFile = path.join(buildPath, `${projectName}.ino.elf`);
                if (!fs.existsSync(elfFile)) {
                    throw new Error(`ESP32 ELF file not found at ${elfFile}.`);
                }
                console.log(`♻️ Preserving ESP32 build cache at ${buildPath}`);
                return {
                    success: true,
                    errors: [],
                    warnings,
                    binaryData: null,
                    firmwareFormat: 'ESP32 application binary (.bin)',
                    metadata: {
                        board,
                        architecture: 'ESP32',
                        compiledAt: new Date().toISOString(),
                        firmwareSize,
                        firmwarePath: binFile,
                        mergedFirmwarePath,
                        mergedFirmwareSize: fs.statSync(mergedFirmwarePath).size,
                        elfPath: elfFile
                    }
                };
            }

            if (isStm32Board) {
                const buildFiles = fs.existsSync(buildPath) ? fs.readdirSync(buildPath) : [];
                const binFile = path.join(buildPath, `${projectName}.ino.bin`);
                const hexFile = path.join(buildPath, `${projectName}.ino.hex`);
                const elfFile = path.join(buildPath, `${projectName}.ino.elf`);
                const firmwarePath = fs.existsSync(binFile) ? binFile : fs.existsSync(hexFile) ? hexFile : null;
                if (!firmwarePath || !fs.existsSync(elfFile)) {
                    throw new Error(`STM32 build completed without the expected firmware image and ELF. Build output: ${buildFiles.join(', ') || 'empty'}`);
                }

                const firmwareFormat = firmwarePath.endsWith('.bin') ? 'STM32 binary (.bin)' : 'STM32 Intel HEX (.hex)';
                console.log(`♻️ Preserving STM32 build cache at ${buildPath}`);
                return {
                    success: true,
                    errors: [],
                    warnings,
                    binaryData: null,
                    firmwareFormat,
                    metadata: {
                        board,
                        architecture,
                        compiledAt: new Date().toISOString(),
                        firmwareSize: fs.statSync(firmwarePath).size,
                        firmwarePath,
                        elfPath: elfFile,
                        hexPath: fs.existsSync(hexFile) ? hexFile : null,
                    },
                };
            }

            // Find and parse HEX file (now in explicit build path)
            const hexFile = path.join(buildPath, `${projectName}.ino.hex`);
            const elfFile = path.join(buildPath, `${projectName}.ino.elf`);

            if (!fs.existsSync(hexFile)) {
                // List what's actually in the build directory for debugging
                console.error(`❌ HEX file not found at: ${hexFile} `);

                if (fs.existsSync(buildPath)) {
                    const files = fs.readdirSync(buildPath);
                    console.error(`   Build directory contents: ${files.join(', ')} `);
                } else {
                    console.error(`   Build directory doesn't exist: ${buildPath}`);
                }

                throw new Error(`HEX file not found at: ${hexFile}`);
            }

            console.log(`📦 Reading HEX file: ${hexFile}`);

            // ✅ CRITICAL FIX: Generate bootloader-free HEX for AVR8.js
            // Standard HEX includes bootloader which causes infinite loops in AVR8.js
            // We extract only .text (code) and .data (initialized variables) sections
            const cleanHexFile = path.join(buildPath, `${projectName}.clean.hex`);
            let finalHexFile = hexFile; // Default to standard HEX
            let bootloaderFree = false;

            try {
                console.log('🔧 Generating bootloader-free HEX for AVR8.js...');

                // ✅ FIX: Find avr-objcopy dynamically with forward slashes for glob
                const arduinoPath = path.join(
                    process.env.LOCALAPPDATA || process.env.HOME || os.homedir(),
                    'Arduino15'
                );
                // ✅ BUG FIX: glob.sync requires forward slashes on Windows
                const objcopyPattern = path.join(
                    arduinoPath, 'packages', 'arduino', 'tools', 'avr-gcc', '*', 'bin',
                    process.platform === 'win32' ? 'avr-objcopy.exe' : 'avr-objcopy'
                ).replace(/\\/g, '/');

                console.log('🔍 Searching for avr-objcopy with pattern:', objcopyPattern);
                const objcopyFiles = glob.sync(objcopyPattern);
                if (objcopyFiles.length === 0) {
                    throw new Error('avr-objcopy not found in Arduino installation');
                }

                // Resolve the glob result to an absolute path
                const objcopyPath = path.resolve(objcopyFiles[0]);
                console.log('📍 Found avr-objcopy:', objcopyPath);

                // Use avr-objcopy to remove bootloader sections (keep vectors for ISRs)
                // -R removes sections: eeprom, fuse, lock (bootloader stuff)
                // Keeps: .text (code), .data (variables), .vectors (interrupt table)
                const objcopyCmd = `"${objcopyPath}" -O ihex -R .eeprom -R .fuse -R .lock "${elfFile}" "${cleanHexFile}"`;
                console.log('📝 Objcopy command:', objcopyCmd);

                await execPromise(objcopyCmd, {
                    shell: process.platform === 'win32' ? 'cmd.exe' : '/bin/sh'
                });

                console.log('✅ Clean HEX generated successfully (no bootloader)!');
                finalHexFile = cleanHexFile;
                bootloaderFree = true;
            } catch (objcopyError) {
                console.warn('⚠️ avr-objcopy failed, using standard HEX (may have bootloader issues)');
                console.warn('   Error:', objcopyError.message);
                // Continue with standard HEX file
            }

            const hexData = fs.readFileSync(finalHexFile, 'utf8');
            const hexLines = hexData.trim().split('\n');

            console.log(`📊 HEX file stats:`);
            console.log(`   File: ${bootloaderFree ? 'CLEAN (no bootloader)' : 'STANDARD (with bootloader)'}`);
            console.log(`   Lines: ${hexLines.length}`);
            console.log(`   Size: ${hexData.length} bytes`);

            // Parse HEX file into binary data
            const binaryData = this.parseIntelHex(hexData);

            // Get file sizes for metadata
            const stats = {
                hexSize: fs.existsSync(hexFile) ? fs.statSync(hexFile).size : 0,
                elfSize: fs.existsSync(elfFile) ? fs.statSync(elfFile).size : 0
            };

            // Cleanup temporary files
            this.cleanup(projectDir);

            return {
                success: true,
                hex: hexData,
                hexLines: hexLines,
                binaryData: binaryData,
                warnings: warnings,
                errors: [],
                metadata: {
                    board: board,
                    compiledAt: new Date().toISOString(),
                    bootloaderFree: bootloaderFree, // Flag to indicate clean HEX
                    ...stats
                }
            };

        } catch (error) {
            let failureMessage = error.code === 'ETIMEDOUT'
                ? `Arduino CLI compilation exceeded ${isArmBoard ? '5' : '2'} minutes and was stopped. Check that the selected board core and required libraries are installed, then try again.`
                : error.message;
            if (isStm32Board && /platform .*not found|platform not installed|missing fqbn/i.test(failureMessage)) {
                failureMessage = 'The STM32duino board core is not installed for this Arduino CLI. Add the STM32duino board index, run "arduino-cli core update-index", then install "STMicroelectronics:stm32" and restart the backend.';
            }
            console.error('❌ Compilation failed:', failureMessage);

            // Parse compilation errors
            const errors = this.parseErrors(error.stderr || failureMessage);

            // Cleanup injected Servo library and project directory
            if (usesServo) {
                await servoInjector.cleanupServoLibrary(projectDir);
            }
            if (isAvrBoard && fs.existsSync(projectDir)) {
                this.cleanup(projectDir);
            }

            return {
                success: false,
                error: failureMessage,
                errors: errors,
                warnings: [],
                hex: null,
                binaryData: null
            };
        }
    }

    /**
     * Parses Intel HEX format into binary data
     * 
     * Intel HEX Format:
     * :LLAAAATT[DD...]CC
     * LL = Byte count
     * AAAA = Address
     * TT = Record type (00=data, 01=EOF)
     * DD = Data bytes
     * CC = Checksum
     * 
     * @param {string} hexData - Intel HEX file content
     * @returns {Array<{address: number, data: Uint8Array}>} Parsed binary data segments
     */
    parseIntelHex(hexData) {
        const lines = hexData.trim().split('\n');
        const segments = [];
        let extendedAddress = 0;

        for (const line of lines) {
            if (!line.startsWith(':')) continue;

            const byteCount = parseInt(line.substr(1, 2), 16);
            const address = parseInt(line.substr(3, 4), 16) + extendedAddress;
            const recordType = parseInt(line.substr(7, 2), 16);

            if (recordType === 0x00) {
                // Data record
                const data = new Uint8Array(byteCount);
                for (let i = 0; i < byteCount; i++) {
                    data[i] = parseInt(line.substr(9 + i * 2, 2), 16);
                }
                // ✅ FIX: Convert Uint8Array to regular array for JSON serialization
                segments.push({ address, data: Array.from(data) });
            } else if (recordType === 0x01) {
                // End of file
                break;
            } else if (recordType === 0x04) {
                // Extended linear address
                extendedAddress = parseInt(line.substr(9, 4), 16) << 16;
            }
        }

        console.log(`🔍 Parsed ${segments.length} HEX segments`);
        return segments;
    }

    /**
     * Parses compilation errors from stderr
     */
    parseErrors(stderr) {
        if (!stderr) return ['Unknown compilation error'];

        const errors = [];
        const errorLines = stderr.split('\n');

        for (const line of errorLines) {
            // Match typical GCC error format: "file:line:col: error: message"
            if (line.includes('error:')) {
                const location = line.match(/:(\d+):(\d+):\s*error:\s*(.*)$/);
                const cleaned = location
                    ? `Line ${location[1]}, column ${location[2]}: ${location[3].trim()}`
                    : line.replace(/^.*error:\s*/, '').trim();
                if (cleaned) errors.push(cleaned);
            }
        }

        return errors.length > 0 ? errors : [stderr.trim()];
    }

    /**
     * Parses compilation warnings from stderr
     */
    parseWarnings(stderr) {
        if (!stderr) return [];

        const warnings = [];
        const lines = stderr.split('\n');

        for (const line of lines) {
            // Match typical GCC warning format
            if (line.includes('warning:')) {
                const cleaned = line.replace(/^.*warning:\s*/, '').trim();
                if (cleaned) warnings.push(cleaned);
            }
        }

        return warnings;
    }

    /**
     * Cleans up temporary project directory
     */
    cleanup(projectDir) {
        try {
            if (fs.existsSync(projectDir)) {
                fs.rmSync(projectDir, { recursive: true, force: true });
                console.log(`🗑️ Cleaned up: ${projectDir}`);
            }
        } catch (error) {
            console.warn(`⚠️ Cleanup warning: ${error.message}`);
        }
    }
}

// Export singleton instance
module.exports = new ArduinoCompiler();
