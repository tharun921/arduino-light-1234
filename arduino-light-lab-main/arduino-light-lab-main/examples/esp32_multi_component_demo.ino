// Demonstrates multiple ESP32 outputs reacting to one wired input.
// Connect a push button to GPIO18 and GND, an LED/resistor to GPIO2,
// and a buzzer signal pin to GPIO19 (with both parts connected to GND).

const int buttonPin = 18;
const int ledPin = 2;
const int buzzerPin = 19;

void setup() {
  pinMode(buttonPin, INPUT_PULLUP);
  pinMode(ledPin, OUTPUT);
  pinMode(buzzerPin, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  if (digitalRead(buttonPin) == LOW) {
    digitalWrite(ledPin, HIGH);
    digitalWrite(buzzerPin, HIGH);
    Serial.println("Button pressed: LED and buzzer on");
  } else {
    digitalWrite(ledPin, LOW);
    digitalWrite(buzzerPin, LOW);
  }
  delay(50);
}
