# IoT Virtual Prototyping & Cloud Integration: Methodology

> **Status:** This document is a proposed reference workflow, separate from the current Arduino Light Lab implementation. It does not document a verified end-to-end integration. Treat every workflow step and result below as planned until you can show the corresponding Wokwi project, APEX/ORDS endpoint, App Inventor project, firmware, and test logs.

**Project / Presentation:** Virtual IoT Simulation, Cloud Middleware, and Mobile Control System  
**Based on:** Experimental Framework from *Practical Results for IoT Virtual Classes with Wokwi Circuits*  
**Author / Presenter:** [Your Name / Presentation Team]

---

## 1. Executive Summary & Objective

The objective of this methodology is to design, simulate, and validate an end-to-end Internet of Things (IoT) ecosystem without reliance on physical hardware components. By leveraging cloud-based hardware simulation, database-driven RESTful middleware, and rapid mobile application development, this methodology demonstrates a complete bidirectional pipeline:
1. **Telemetry Capture:** Microcontroller simulation capturing environmental and peripheral states.
2. **Cloud Transmission:** Web-standard RESTful communication between virtual hardware and a centralized database.
3. **Remote Actuation & Visualization:** Mobile UI interaction triggering cloud state transitions that synchronize back to virtual actuators in real-time.

---

## 2. Architectural Framework (3-Tier Model)

The proposed system is structured across three decoupled architectural tiers:

```mermaid
flowchart LR
    subgraph Tier1["1. Device / Simulation Tier"]
        ESP["ESP32 / Arduino Uno"]
        Sensors["Sensors: DHT22, LEDs, Displays"]
        Firmware["MicroPython / C++ Engine"]
        ESP <--> Sensors
        ESP --- Firmware
    end

    subgraph Tier2["2. Cloud & Middleware Tier"]
        APEX["Oracle APEX"]
        ORDS["RESTful API Modules"]
        DB[("Relational SQL DB")]
        ORDS <--> DB
        APEX --- DB
    end

    subgraph Tier3["3. Mobile Presentation Tier"]
        App["MIT App Inventor App"]
        UI["Status Dashboard & Control Buttons"]
        WebComp["HTTP Request Client (Blocks)"]
        UI --- App
        App <--> WebComp
    end

    Firmware -- "HTTP GET / POST (Wokwi-GUEST Wi-Fi)" --> ORDS
    WebComp -- "HTTP GET / POST Requests" --> ORDS
```

### A. Device & Simulation Tier (Wokwi Simulator)
- **Virtual Microcontrollers:** 
  - **ESP32:** Selected for native Wi-Fi stack simulation, dual-core architecture, and MicroPython runtime support.
  - **Arduino Uno:** Used for fundamental digital/analog input/output logic and baseline C++ sketches.
  - **Raspberry Pi Pico / NodeMCU:** Optional cross-platform validation targets.
- **Peripherals & Actuators:** DHT22 temperature and humidity sensor, single LEDs, multi-LED traffic lights, and OLED displays.
- **Firmware Environments:** MicroPython (using socket, `urequests`, and `json` modules) and Arduino C++.

### B. Cloud & Database Middleware Tier (Oracle APEX)
- **Database Engine:** Relational SQL tables configured with automatic sequence generation for primary keys (e.g., LED state logs, sensor telemetry).
- **Middleware / REST Module:** Oracle REST Data Services (ORDS) endpoints exposing HTTP methods (`GET`, `POST`, `PUT`) returning JSON payloads.
- **Decoupling Role:** Acts as an asynchronous broker so the edge device and mobile app do not need direct socket coupling.

### C. Mobile Presentation Tier (MIT App Inventor)
- **Application Engine:** Android/iOS cross-platform event-driven block environment.
- **Networking Component:** `Web` component executing parameterized REST calls to the cloud broker.
- **User Interface:** Real-time state indicators, color-coded toggles (Red, Green, Blue), and telemetry readout panels.

---

## 3. Proposed End-to-End Workflow (Not Yet Verified)

```mermaid
flowchart TD
    P1["Phase 1: Database & API Specification\n- Define relational schemas in Oracle APEX\n- Configure secure RESTful endpoints"] --> P2["Phase 2: Mobile Interface Development\n- Build interactive UI in MIT App Inventor\n- Program HTTP procedures with logic blocks"]
    P2 --> P3["Phase 3: Virtual Circuit Prototyping\n- Design schematic in Wokwi (ESP32/Arduino)\n- Wire DHT22, LEDs, resistors on breadboard"]
    P3 --> P4["Phase 4: Firmware & Cloud Synchronization\n- Implement Wi-Fi stack & JSON parser in MicroPython\n- Establish periodic HTTP polling & state sync"]
    P4 --> P5["Phase 5: System Verification & Stress Testing\n- Test latency, payload consistency, and network drops\n- Validate bidirectional command & control"]
```

### Phase 1: Database Schema & API Middleware Configuration (Proposed)
1. **Schema Design:** Define and then verify a relational schema in Oracle APEX. A possible device-state table (`LEDS`) could contain an integer primary key, a generated sequence (`seq_leds`), and a status field.
2. **RESTful Handler Configuration:** If ORDS is used, configure and verify modules mapping HTTP requests to SQL queries:
   - `GET /consultas`: Returns current state in JSON format.
   - `PUT` or `POST /updateled`: Updates state attributes based on incoming URI or body parameters.

### Phase 2: Mobile Control Interface Construction (Proposed)
1. **Interface Composition:** Build a dashboard in MIT App Inventor with control buttons and status labels.
2. **Logic Block Implementation:** Implement and verify event procedures such as:
   - Event trigger: `when Button.Click`.
   - Procedural call: Format the request target URL with required parameters and trigger `Web.Get` / `Web.Post`.
   - Response handling: `when Web.GotText` extracts JSON response data to update UI label status dynamically.

### Phase 3: Virtual Circuit Prototyping in Wokwi (Proposed)
1. **Component Assembly:** Create a Wokwi circuit with an ESP32, DHT22, and status LEDs with suitable current-limiting resistors.
2. **Firmware Programming:**
   - Authored clean MicroPython scripts using `machine.Pin`, `dht.DHT22`, and `time.sleep`.
   - Configure simulated Wi-Fi using `network.WLAN(network.STA_IF)` and verify connectivity to `Wokwi-GUEST`.

### Phase 4: Bi-Directional Cloud Synchronization (Proposed)
1. **Telemetry Ingestion:** Implement sensor reading, JSON serialization, and HTTP posting to an Oracle APEX/ORDS endpoint, then verify payloads and responses.
2. **Actuator State Polling:** Implement periodic `GET` requests and parse responses with Python's `json.loads()`. Measure the delay between a cloud state change and a GPIO update; do not describe it as immediate without measurements.

### Phase 5: Verification & Latency Evaluation (Required Before Claiming Results)
1. **Functional Validation:** Record repeated end-to-end trials from a mobile button press to the LED state change in Wokwi. Report sample count, latency distribution, failures, and test conditions.
2. **Error Handling:** Add and test timeout handling and network exception recovery. Report observed recovery behavior rather than assuming continuous operation.

---

## 4. Methodological Strengths & Limitations

| Aspect | Methodological Strengths | Observed Limitations & Mitigations |
| :--- | :--- | :--- |
| **Accessibility** | A browser-based simulator can reduce the need for physical hardware. | Browser/device support, internet requirements, and costs must be checked for the selected services. |
| **Flexibility** | The proposed workflow can be adapted to multiple firmware languages and boards. | Each board, firmware, and peripheral combination needs separate implementation and validation. |
| **System Breadth** | The proposed architecture spans device I/O, a cloud database, and a mobile UI. | End-to-end operation and sensor realism are unverified until demonstrated and measured. |

---

## 5. Ready-to-Present Script (For Presentation Slides)

### Slide 1: Introduction to our Methodology
> *"We propose an end-to-end IoT workflow that connects virtual hardware, cloud services, and a mobile application. We will describe it as implemented only after demonstrating each layer and the data flow between them."*

### Slide 2: The Three-Tier Architecture
> *"The proposed architecture has three layers: a device tier in Wokwi, a cloud tier using Oracle APEX/ORDS, and a presentation tier built in MIT App Inventor. In this project, I will identify which layers I actually implemented and show evidence for each one."*

### Slide 3: Step-by-Step Implementation
> *"The planned workflow has five stages: specify the database and APIs, build the mobile interface, assemble the virtual circuit, implement Wi-Fi/HTTP synchronization, and measure bidirectional behavior. I will report completed stages and measured results only."*

### Slide 4: Key Results & Conclusion
> *"The expected result, after implementation and testing, is bidirectional interaction between the mobile interface, cloud state, and virtual device. Latency and reliability should be measured before reporting results."*
