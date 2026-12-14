/**
 * Servo Library Injector
 * 
 * This module solves the arduino-cli Servo library linking problem by:
 * 1. Copying Servo library source files into the sketch folder
 * 2. Forcing arduino-cli to compile them together with the sketch
 * 3. Ensuring Servo code is included in the final HEX
 */

const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const os = require('os');

class ServoLibraryInjector {
    constructor() {
        // ✅ FIX: Dynamically discover AVR core path instead of hardcoding 1.8.6
        this.servoLibPath = this._findServoLibPath();
    }

    /**
     * Dynamically find the Servo library source path based on installed AVR core version
     */
    _findServoLibPath() {
        const localData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
        const roots = [
            path.join(os.homedir(), 'Documents', 'Arduino', 'libraries'),
            process.env.OneDrive && path.join(process.env.OneDrive, 'Documents', 'Arduino', 'libraries'),
            process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'Documents', 'Arduino', 'libraries')
        ].filter(Boolean);
        const avrRoot = path.join(localData, 'Arduino15', 'packages', 'arduino', 'hardware', 'avr');
        try {
            if (fsSync.existsSync(avrRoot)) {
                roots.push(...fsSync.readdirSync(avrRoot)
                    .filter(name => fsSync.existsSync(path.join(avrRoot, name, 'libraries')))
                    .sort((a,b) => b.localeCompare(a, undefined, {numeric:true}))
                    .map(name => path.join(avrRoot, name, 'libraries')));
            }
        } catch (err) {
            console.warn('⚠️ ServoInjector: Could not inspect Arduino libraries:', err.message);
        }
        for (const root of roots) {
            const src = path.join(root, 'Servo', 'src');
            if (['Servo.h','avr/Servo.cpp','avr/ServoTimers.h']
                .every(file => fsSync.existsSync(path.join(src, file)))) {
                console.log('📁 ServoInjector: Found complete Servo library:', src);
                return src;
            }
        }
        console.warn('⚠️ ServoInjector: No complete Servo source library found; Arduino CLI will resolve the installed library.');
        return null;
    }

    /**
     * Check if sketch uses Servo library
     */
    async sketchUsesServo(sketchCode) {
        return sketchCode.includes('#include <Servo.h>') ||
            sketchCode.includes('#include "Servo.h"');
    }

    /**
     * Inject Servo library into sketch folder
     * This forces arduino-cli to compile it
     */
    async injectServoLibrary(projectDir) {
        try {
            if (!this.servoLibPath) return false;
            console.log('🔧 Injecting Servo library into sketch...');
            console.log(`   Source path: ${this.servoLibPath}`);

            // Create Servo subfolder in sketch
            const servoDir = path.join(projectDir, 'Servo');
            await fs.mkdir(servoDir, { recursive: true });

            // Copy Servo source files
            const servoSrcPath = path.join(this.servoLibPath, 'avr');

            // Copy Servo.cpp
            const servoCppSrc = path.join(servoSrcPath, 'Servo.cpp');
            const servoCppDest = path.join(servoDir, 'Servo.cpp');
            await fs.copyFile(servoCppSrc, servoCppDest);
            console.log('  ✅ Copied Servo.cpp');

            // Copy Servo.h (from parent directory)
            const servoHSrc = path.join(this.servoLibPath, 'Servo.h');
            const servoHDest = path.join(servoDir, 'Servo.h');
            await fs.copyFile(servoHSrc, servoHDest);
            console.log('  ✅ Copied Servo.h');

            // Copy ServoTimers.h
            const servoTimersSrc = path.join(servoSrcPath, 'ServoTimers.h');
            const servoTimersDest = path.join(servoDir, 'ServoTimers.h');
            await fs.copyFile(servoTimersSrc, servoTimersDest);
            console.log('  ✅ Copied ServoTimers.h');

            console.log('✅ Servo library injected successfully!');
            return true;

        } catch (error) {
            console.error('❌ Failed to inject Servo library:', error.message);
            return false;
        }
    }

    /**
     * Clean up injected Servo files after compilation
     */
    async cleanupServoLibrary(projectDir) {
        try {
            const servoDir = path.join(projectDir, 'Servo');
            await fs.rm(servoDir, { recursive: true, force: true });
            console.log('🧹 Cleaned up injected Servo library');
        } catch (error) {
            // Ignore cleanup errors
            console.warn('⚠️ Cleanup warning:', error.message);
        }
    }
}

module.exports = { ServoLibraryInjector };
