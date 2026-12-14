# Arduino Light Lab

Arduino Light Lab is a browser workspace for arranging Arduino circuits, editing sketches, and exploring virtual learning scenes.

## Current scope

- The 3D Design workspace includes procedural preview assemblies for a robot dog, 2-wheel car, 4-wheel rover, Mars rover, robot arm, and humanoid robot. Orbit, pan, zoom, fit, and moving added preview parts are available. Electronics use the project's component catalog and existing board artwork. The animated motion is a visual preview: robot physics, 3D pin wiring, and code-driven robot motion are not implemented there. Use Circuit Builder for editable electrical connections, board-specific compilation, and supported circuit simulation.
- Arduino Uno sketches can be compiled with Arduino CLI and executed in the browser using AVR8js.
- ESP32 DevKit V1 sketches compile with Arduino CLI, then run in the project's first-party source-level sketch runtime. One sketch can drive several GPIO outputs, read wired button inputs plus modeled soil, MQ-2, and turbidity analog inputs, and render basic LiquidCrystal_I2C text calls to the virtual LCD view. Pin changes are shared with compatible component engines. The runtime remains a limited source interpreter; it does not execute compiled Xtensa firmware or emulate I2C bus timing or every catalog part's Arduino library and peripheral protocol.
- Traffic, soil-moisture, and ultrasonic scenes use virtual models, not physical sensors.
- The offline component guide and built-in recipes do not require AI.
- Optional generated explanations and circuit proposals require a locally running Ollama model.
- Current project persistence uses browser localStorage.

See CURRENT_IMPLEMENTATION_STATUS.md for feature boundaries and VIVA_PREPARATION.md for an oral project overview.

For an ESP32 example that uses one button to control two outputs together, see [esp32_multi_component_demo.ino](examples/esp32_multi_component_demo.ino). It demonstrates the current supported sketch subset; it is not evidence that every catalog device or library protocol is implemented.

## Frontend setup

Requirements: Node.js, npm, and Arduino CLI with the Arduino AVR board core installed.

1. Install frontend dependencies with npm install.
2. Start the Vite server with npm run dev.
3. Start the Express backend from the backend directory with npm start.
4. Open the Vite address printed in the terminal.

The backend compile endpoint is served at localhost:3001. A local Arduino CLI installation is needed to compile sketches. ESP32 compilation also requires its Arduino CLI platform package. ESP32 run mode uses the built-in source-level runtime described above; it does not need a simulator service or token.
## Optional local AI

The tutor route calls Ollama on localhost:11434. Set TUTOR_MODEL to the name of an installed local model before starting the backend. Without a configured model, the deterministic component guide and built-in recipes remain available.

## Main technologies

- Frontend: React, TypeScript, Vite, Tailwind CSS, shadcn/ui, Radix UI, Three.js
- Sketch compilation: Arduino CLI through a Node.js / Express backend
- Arduino Uno execution: AVR8js in the browser
- Optional generative assistance: local Ollama service
- Current circuit save flow: browser localStorage

This project does not currently use Monaco Editor, execute ESP32 firmware in the browser, or provide a verified Oracle APEX / MIT App Inventor integration.
