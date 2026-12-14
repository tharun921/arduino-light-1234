import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import {
  Play,
  X,
  Download,
  Copy,
  RotateCw,
  FileCode,
  CheckCircle,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";

interface CodeEditorProps {
  onClose: () => void;
  onCompile?: (code: string, run: boolean) => Promise<boolean>;
  onCodeChange?: (code: string) => void;
  value?: string; // External code value to sync with
  compilerOutput?: string;
  simulationScreenshot?: string | null;
  runRequestId?: number;
  boardName?: "Arduino UNO" | "ESP32 DevKit V1" | "STM32 Blue Pill F103C8" | "STM32 Nucleo-64 C031C6" | "STM32 Nucleo-32 L031K6";
}

const createStarterSketch = (pin: string | number) => [
  "void setup() {",
  "  pinMode(" + pin + ", OUTPUT);",
  "  Serial.begin(9600);",
  '  Serial.println("Arduino is ready!");',
  "}",
  "",
  "void loop() {",
  "  digitalWrite(" + pin + ", HIGH);",
  "  delay(1000);",
  "  digitalWrite(" + pin + ", LOW);",
  "  delay(1000);",
  '  Serial.println("LED blinked!");',
  "}",
].join("\n");
export const CodeEditor = ({
  onClose,
  onCompile,
  onCodeChange,
  value: externalValue,
  compilerOutput = "",
  simulationScreenshot = null,
  runRequestId = 0,
  boardName = "Arduino UNO",
}: CodeEditorProps) => {
  const isStm32Target = boardName.startsWith("STM32");
  const starterPin = boardName === "ESP32 DevKit V1" ? 2 : isStm32Target ? "LED_BUILTIN" : 9;
  const [code, setCode] = useState(externalValue || createStarterSketch(starterPin));

  const [status, setStatus] = useState<
    "idle" | "compiling" | "success" | "error"
  >("idle");
  const [lastActionWasRun, setLastActionWasRun] = useState(false);
  const [editorScrollTop, setEditorScrollTop] = useState(0);
  const codeRef = useRef(code);

  // Sync with external value when it changes
  useEffect(() => {
    if (externalValue !== undefined && externalValue !== code) {
      console.log('🔄 CodeEditor syncing with external value:', externalValue);
      codeRef.current = externalValue;
      setCode(externalValue);
    }
  }, [externalValue]);

  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  const compileSketch = async (run: boolean) => {
    setLastActionWasRun(run);
    if (!onCompile) {
      setStatus("error");
      toast.error("The Arduino compiler is unavailable.");
      return;
    }

    setStatus("compiling");
    try {
      const succeeded = await onCompile(codeRef.current, run);
      setStatus(succeeded ? "success" : "error");
    } catch (error) {
      console.error("Arduino compilation failed:", error);
      setStatus("error");
    }
  };

  const handleCompile = () => compileSketch(false);
  const handleUpload = () => compileSketch(true);

  useEffect(() => {
    if (runRequestId > 0) void compileSketch(true);
  }, [runRequestId]);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    toast.success("Code copied to clipboard!");
  };

  const handleDownload = () => {
    const blob = new Blob([code], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "arduino_code.ino";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Code downloaded!");
  };

  const handleReset = () => {
    const resetCode = createStarterSketch(starterPin);
    setCode(resetCode);
    codeRef.current = resetCode;
    onCodeChange?.(resetCode);
    setStatus("idle");
  };
  const compilerDiagnostics = compilerOutput.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const lineCount = code.split("\n").length;
  const isEsp32Target = boardName === "ESP32 DevKit V1";

  return (
    <Card className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-none border-0 bg-card shadow-none">
      <header className="flex shrink-0 items-center justify-between border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <FileCode className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">Arduino IDE</h2>
            <p className="text-xs text-muted-foreground">{boardName} target</p>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close code editor" title="Close editor" className="shrink-0 rounded-lg">
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div role="toolbar" aria-label="Sketch build actions" className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-3 py-3">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleCompile}
          disabled={status === "compiling"}
          className="min-w-0 flex-1"
        >
          {status === "compiling" ? <RotateCw className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}
          <span>Compile</span>
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={handleUpload}
          disabled={status === "compiling"}
          className="min-w-0 flex-[1.25] bg-green-600 hover:bg-green-700"
          title={isStm32Target ? "Compile STM32 firmware, then run the supported sketch subset in our source-level circuit runtime. The ARM binary is not executed." : isEsp32Target ? "Compile this ESP32 sketch and run its supported code in the built-in runtime" : "Compile and run this sketch in the simulator"}
        >
          <Play className="h-4 w-4" />
          <span className="truncate">{isStm32Target ? "Build & Simulate" : isEsp32Target ? "Build & Simulate" : "Upload & Run"}</span>
        </Button>
        <Button type="button" size="icon" variant="outline" onClick={handleCopy} aria-label="Copy sketch" title="Copy sketch" className="h-9 w-9 shrink-0">
          <Copy className="h-4 w-4" />
        </Button>
        <Button type="button" size="icon" variant="outline" onClick={handleDownload} aria-label="Download sketch" title="Download .ino file" className="h-9 w-9 shrink-0">
          <Download className="h-4 w-4" />
        </Button>
        <Button type="button" size="icon" variant="ghost" onClick={handleReset} aria-label="Reset sketch" title="Reset sketch" className="h-9 w-9 shrink-0">
          <RotateCw className="h-4 w-4" />
        </Button>
      </div>

      {status !== "idle" && (
        <div
          role={status === "error" ? "alert" : "status"}
          aria-live="polite"
          className={`flex shrink-0 items-start gap-3 border-b px-4 py-3 ${status === "success"
            ? "bg-green-500/10 text-green-700"
            : status === "error"
              ? "bg-red-500/10 text-red-700"
              : "bg-blue-500/10 text-blue-700"
            }`}
        >
          {status === "compiling" ? <RotateCw className="mt-0.5 h-4 w-4 shrink-0 animate-spin" /> :
            status === "success" ? <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" /> :
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
          <div className="min-w-0">
            <p className="text-sm font-semibold">
              {status === "compiling"
                ? isEsp32Target && lastActionWasRun ? "Building and simulating ESP32" : `Building for ${boardName}`
                : status === "success"
                  ? (isEsp32Target ? lastActionWasRun ? "ESP32 sketch runtime started" : "ESP32 firmware built" : "Build succeeded")
                  : isEsp32Target && lastActionWasRun ? "ESP32 simulation could not start" : "Build failed"}
            </p>
            <p className="mt-0.5 text-xs opacity-80">
              {status === "compiling"
                ? isEsp32Target
                  ? "Arduino CLI compiles the sketch; the built-in runtime then runs its supported GPIO, delay, and Serial code. The compiled Xtensa firmware is not executed yet."
                  : `Sending sketch to the ${boardName} compiler…`
                : status === "success"
                  ? compilerOutput || (isEsp32Target ? "ESP32 firmware compiled successfully." : "The sketch compiled successfully.")
                  : compilerOutput
                    ? "Review the compiler diagnostics below."
                    : "The compiler could not provide diagnostics."}
            </p>
          </div>
        </div>
      )}

      {status === "success" && simulationScreenshot && (
        <figure className="shrink-0 border-b bg-muted/20 p-3">
          <figcaption className="mb-2 text-xs font-medium text-muted-foreground">Simulation snapshot</figcaption>
          <img src={simulationScreenshot} alt="Circuit simulation output" className="max-h-52 w-full rounded-md border bg-white object-contain" />
        </figure>
      )}

      {status === "error" && compilerOutput && (
        <section aria-label="Compiler output" className="max-h-40 shrink-0 overflow-y-auto border-b bg-red-500/5 px-4 py-3">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-foreground">
            <AlertCircle className="h-4 w-4 text-destructive" />
            <span>{isEsp32Target && lastActionWasRun ? "Simulation details" : "Compiler diagnostics"}</span>
            <span className="ml-auto font-normal text-muted-foreground">
              {compilerDiagnostics.length} {compilerDiagnostics.length === 1 ? "error" : "errors"}
            </span>
          </div>
          <div className="space-y-2">
            {compilerDiagnostics.map((diagnostic, index) => (
              <div key={`${index}-${diagnostic}`} className="flex items-start gap-2 rounded-lg border bg-card px-3 py-2">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                <p className="min-w-0 break-words font-mono text-[11px] leading-5 text-foreground">{diagnostic}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section aria-label="Sketch editor" className="flex min-h-0 flex-1 flex-col p-3">
        <div className="mb-2 flex shrink-0 items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-foreground">Sketch</span>
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">.ino</span>
          </div>
          <span className="text-xs text-muted-foreground">{lineCount} lines</span>
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl border bg-background shadow-sm">
          <div aria-hidden="true" className="w-10 shrink-0 overflow-hidden border-r bg-muted/30 pt-2 text-right font-mono text-xs leading-5 text-muted-foreground">
            <div style={{ transform: `translateY(-${editorScrollTop}px)` }}>
              {Array.from({ length: lineCount }, (_, index) => (
                <div key={index} className="h-5 pr-2 leading-5">{index + 1}</div>
              ))}
            </div>
          </div>
          <Textarea
            value={code}
            onChange={(event) => {
              const nextCode = event.target.value;
              codeRef.current = nextCode;
              setCode(nextCode);
              onCodeChange?.(nextCode);
              setStatus("idle");
            }}
            onScroll={(event) => setEditorScrollTop(event.currentTarget.scrollTop)}
            placeholder="Write your Arduino sketch here…"
            aria-label="Arduino sketch editor"
            className="h-full min-h-0 min-w-0 flex-1 resize-none rounded-none border-0 bg-transparent px-3 py-2 font-mono text-[13px] leading-5 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
            spellCheck={false}
            wrap="off"
          />
        </div>
      </section>

      <details className="shrink-0 border-t bg-muted/20 px-4 py-2">
        <summary className="cursor-pointer list-none text-xs font-semibold text-foreground marker:hidden">
          {isEsp32Target ? "ESP32 quick reference" : "Arduino quick reference"}
          <span className="ml-2 font-normal text-muted-foreground">{isEsp32Target ? "GPIO notes" : "Common functions"}</span>
        </summary>
        <ul className="mt-3 grid max-h-36 gap-2 overflow-y-auto pb-2 text-xs text-muted-foreground">
          {isEsp32Target ? (
            <>
              <li>Use GPIO numbers in code, such as <code className="rounded bg-background px-1.5 py-0.5 text-foreground">pinMode(23, OUTPUT)</code>.</li>
              <li>GPIO 34–39 are input-only; use another GPIO for outputs.</li>
              <li>ESP32 pins use 3.3 V logic. Do not connect 5 V signals directly.</li>
              <li>GPIO 6–11 are normally reserved for the onboard flash.</li>
            </>
          ) : (
            <>
              <li><code className="rounded bg-background px-1.5 py-0.5 text-foreground">setup()</code> runs once when the board starts.</li>
              <li><code className="rounded bg-background px-1.5 py-0.5 text-foreground">loop()</code> repeats while the program runs.</li>
              <li><code className="rounded bg-background px-1.5 py-0.5 text-foreground">pinMode(pin, mode)</code> configures a pin.</li>
              <li><code className="rounded bg-background px-1.5 py-0.5 text-foreground">digitalWrite(pin, value)</code> sets a digital output.</li>
              <li><code className="rounded bg-background px-1.5 py-0.5 text-foreground">analogWrite(pin, value)</code> sets a PWM output.</li>
              <li><code className="rounded bg-background px-1.5 py-0.5 text-foreground">delay(milliseconds)</code> pauses the program.</li>
            </>
          )}
        </ul>
      </details>
    </Card>
  );
};
