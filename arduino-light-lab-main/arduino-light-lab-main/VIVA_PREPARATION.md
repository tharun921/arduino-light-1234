# Arduino Light Lab Viva Preparation

Use the short answers first. Add detail only if the examiner asks. Describe the current implementation honestly: this is a browser learning prototype, not a hardware-accuracy study.

## 45-second introduction

Arduino Light Lab is a browser-based workspace for building Arduino circuits, editing sketches, and exploring virtual learning scenes. A learner places parts and draws wires on a React interface, then compiles an Arduino sketch through Arduino CLI. The Arduino Uno firmware can run in the browser using AVR8js, and component models use the resulting pin or register state to update the display. The project also has traffic, soil-moisture, and ultrasonic scenes, an offline component guide, and an optional local AI helper. ESP32 sketches compile with Arduino CLI and run in our first-party source-level sketch runtime. One sketch can drive several GPIO outputs and read wired button and selected modeled analog inputs; GPIO changes are shared with compatible component engines. The runtime is limited and does not execute compiled Xtensa instructions or support every component library. The main contribution is bringing circuit design, code, component context, and scenario learning into one workflow. Timing accuracy, hardware equivalence, and learning outcomes still need measured evaluation.

## Technologies and what each one does

| Technology | Role in this project |
| --- | --- |
| React 18 and TypeScript | Build the interactive web interface and keep circuit state structured |
| Vite | Run the development server and bundle the frontend |
| Tailwind CSS, shadcn/ui, and Radix UI | Style the interface and provide reusable controls |
| HTML text area | Current sketch editor; the project does not use Monaco Editor |
| Node.js and Express | Backend API for compilation and the optional local tutor |
| Arduino CLI | Compile sketches for the selected board target |
| AVR8js | Execute supported ATmega328P / Arduino Uno firmware in the browser |
| React DOM, HTML, and SVG | Render the custom circuit workspace, wire paths, board and component views |
| Project timer and component models | Advance timing and translate supported pin/register state into virtual displays |
| Browser localStorage | Auto-save the current circuit and saved project data in the browser |
| Ollama (optional) | Provide local model responses when installed, configured, and running |

## Likely viva questions and short answers

### 1. What problem does your project address?

Students may not always have access to boards and components while learning. The project provides a browser workspace where they can practise circuit layout, sketch compilation, and selected virtual behaviors before building a physical circuit.

### 2. What is the main objective?

To connect circuit drawing, code compilation, component guidance, and scenario-based learning in one workflow.

### 3. How does a typical run work?

The user places components, connects pins, writes a sketch, and sends it to the backend. Arduino CLI compiles it. For the Uno, the generated AVR firmware is loaded into AVR8js in the browser. The simulator observes supported pin and register changes and updates the virtual components.

### 4. What is the frontend and backend?

The frontend is React and TypeScript, built with Vite. The backend is a Node.js and Express service. It receives compile requests and calls Arduino CLI. A separate backend route can call Ollama on the same computer for optional AI assistance.

### 5. Why did you use TypeScript?

TypeScript adds types to JavaScript. It helps keep component data, pin identifiers, wires, and application state consistent as the interface grows.

### 6. What is AVR8js?

AVR8js is a JavaScript implementation of an AVR processor core. Arduino Light Lab uses it to execute compiled Uno firmware in the browser. It is an existing library; our contribution is the surrounding workspace and project-specific component and timing models.

### 7. Is the whole project a new processor simulator?

No. It uses AVR8js for the Uno CPU. The project-specific work is the integrated circuit workflow, component views, guidance, and virtual environments.

### 8. Which boards are supported?

Arduino Uno has the browser compile-and-execution path. ESP32 DevKit V1 sketches compile with Arduino CLI, then run in the first-party source-level runtime. The current subset supports several GPIO outputs, delays, Serial output, simple wired-button digitalRead logic, modeled soil/MQ-2/turbidity analog inputs, and basic high-level LCD text methods. It does not emulate I2C bus timing or every catalog part or Arduino peripheral library. STM32 execution and simultaneous multi-board simulation are not current verified capabilities.

### 9. What is the difference between compiling and simulating?

Arduino CLI compiles the ESP32 sketch, while the current first-party runtime interprets a limited subset of the sketch source to drive GPIO and Serial in the circuit view. It does not execute the generated Xtensa firmware. Full CPU and peripheral emulation remains future work.

### 10. How do the components respond?

The program changes processor registers or pin states. Component engines read the supported states and update the visual component. A visual change demonstrates the software model response; it does not prove the physical part would behave identically.

### 10a. How is a circuit represented on the canvas?

The application keeps placed parts and wires as frontend state. React renders the controls and components, and SVG paths render the wires. This is a visual workspace connected to selected virtual component models; it is not a general analog circuit solver.

### 11. How are sensors simulated?

The virtual environments provide adjustable values or modeled responses. For example, the soil-moisture setting is converted into an analog value. These are software-generated inputs, not measurements from real sensors.

### 12. What does Timer0 do?

On a 16 MHz Uno with a /64 prescaler, Timer0 advances once every 4 microseconds. An 8-bit overflow occurs after 256 ticks, or 1.024 milliseconds. The project converts the overflow count to milliseconds with floor(n × 1.024). The implementation path exists, but timing drift has not been measured against a reference clock.

### 13. Why is the Timer0 overflow not exactly one millisecond?

Because 256 × 4 microseconds is 1.024 milliseconds. The standard Arduino AVR core carries the fractional remainder forward; this project instead computes floor(n × 1.024) from the overflow count. These give the same integer-millisecond value at overflow boundaries for this default timing profile, but the project does not reproduce the core's fractional-carry sequence or claim measured timing accuracy.

### 14. How is the servo represented?

The project has a simplified register-to-pulse model. At 16 MHz with a /8 prescaler, a Timer1 tick is 0.5 microseconds. With a nominal 20 ms frame and ICR1 set to 40,000, OCR1A = 3,000 maps to a modeled 1,500 microsecond pulse. The visual angle is then derived from the project’s configured mapping. This has not been checked with a logic analyzer or a physical servo.

### 15. Is the servo model cycle-accurate?

We do not claim that. It is a simplified profile used to produce a virtual angle. Timer1 mode, waveform, pulse width, and physical angle need instrumented validation.

### 16. Is AI required?

No. The catalog-based component guide and built-in recipes can work without a language model. The optional generative helper requires a local Ollama installation and a configured model. Generated designs are suggestions and must be reviewed.

### 17. Is the AI output guaranteed to be correct?

No. It can be incomplete or wrong. The model does not prove electrical safety, datasheet compliance, or successful execution. The user should inspect the pins and connections and compile the sketch.

### 18. How are projects saved?

The current interface saves circuits in browser localStorage. The backend also contains project API code, but the normal canvas save flow uses browser storage.

### 19. Does the current app connect to Oracle APEX and MIT App Inventor?

That end-to-end flow is described in older methodology material, but it was not verified in the current application source. I would describe it as proposed or separate work unless I can demonstrate the complete firmware-to-cloud-to-mobile path.

### 20. How did you validate the project?

The current evidence is functional and visual: selected sketches compile, selected virtual components respond, and screenshots show the circuit and scene. We have not reported numerical timing error, sensor error, hardware comparison, or a user study.

### 21. What experiment would you do next?

Compare Timer0 intervals with a reference timer over repeated 1, 10, and 60 second runs. Measure servo pulse widths with a logic analyzer. Compare virtual sensor readings with physical sensors at fixed reference inputs. Report repetitions, mean error, and maximum error.

### 22. How is your work different from Wokwi or Tinkercad?

This project focuses on connecting the circuit workspace to component guidance and scenario-based learning views. We have not performed a matched experiment that proves it is more accurate or better than those tools, so we do not claim overall superiority.

### 23. What is the research novelty?

The contribution is an integrated learning workflow and its scenario-linked presentation. It is an implementation contribution, not a new CPU emulator, timer algorithm, or AI model. Its educational value still needs evaluation.

### 24. What are the main limitations?

The Uno uses AVR8js. ESP32 currently uses a first-party source-level runtime with GPIO, delay, Serial, simple digital input, and selected modeled analog input support; compiled Xtensa code is not executed, and not every component library or peripheral works yet. Sensor behavior is virtual. Timer and servo accuracy have not been instrumented. AI requires local setup and is not guaranteed. There is no controlled comparison or user study yet.

### 24a. Does the canvas electrically solve every circuit?

No. It stores and draws parts and wires, then links selected board and component models to supported Uno execution state. It is not a SPICE-style analog solver, and not every listed component has a validated electrical model.

### 25. What would you add in future work?

Extend the first-party ESP32 runtime to general loops and more component libraries and peripherals, then implement binary-level CPU and peripheral models; measure timing and sensor outputs against physical references, measure the AI helper’s factual accuracy, run a matched comparison, and evaluate learning outcomes with users.

## If you are asked about a feature that is not verified

Use this answer:

“That feature is part of the roadmap or an earlier proposal. In the current project snapshot, I can demonstrate [name the verified behavior]. I have not validated [name the missing behavior] yet, so I would report it as future work.”

## Five-minute demonstration order

1. Open the workspace and show the component library.
2. Place the Arduino Uno and a simple output component, then show the pin and wire interface.
3. Open the sketch panel and show the compile action.
4. Run a simple Uno sketch if the Arduino CLI backend is available.
5. Open one virtual environment and show how its input changes the modeled result.
6. Show the offline component guide. Use the AI option only if the local model is already configured.
7. Close by naming the limitations: no hardware accuracy measurements, ESP32 compiled firmware is not yet executed by a chip-level emulator, and no verified Oracle APEX/mobile path in this source snapshot.

## Last-minute facts to remember

- Uno execution: supported browser path through AVR8js.
- ESP32: Arduino CLI compilation plus a first-party source-level runtime for a limited sketch subset with multiple outputs, button input, and selected modeled sensor inputs; compiled Xtensa firmware is not executed.
- Editor: custom text area, not Monaco.
- AI: offline guide and recipes work without a model; generative help is optional local Ollama.
- Persistence: browser localStorage in the current UI.
- Novelty: integration and learning workflow, not a new CPU or AI algorithm.
- Evidence: functional demonstration only; no quantitative accuracy or hardware-equivalence result.
