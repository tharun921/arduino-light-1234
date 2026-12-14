/*
 * DHT11 Temperature & Humidity Sensor Test
 * 
 * This sketch demonstrates reading temperature and humidity
 * from a DHT11 sensor connected to pin 2.
 * 
 * Wiring:
 * - VCC → 5V
 * - DATA → D2 (with 10K pull-up resistor to 5V)
 * - GND → GND
 * 
 * In the simulator, double-click the DHT11 component to
 * adjust temperature (0-50°C) and humidity (20-90%)
 */

#include <SimpleDHT.h>

// DHT11 data pin
int pinDHT11 = 2;
SimpleDHT11 dht11(pinDHT11);

void setup() {
  Serial.begin(9600);
  Serial.println("DHT11 Temperature & Humidity Test");
  Serial.println("==================================");
}

void loop() {
  // Read temperature and humidity
  byte temperature = 0;
  byte humidity = 0;
  int err = SimpleDHTErrSuccess;
  
  if ((err = dht11.read(&temperature, &humidity, NULL)) != SimpleDHTErrSuccess) {
    Serial.print("Read DHT11 failed, err=");
    Serial.println(err);
    delay(2000);
    return;
  }
  
  // Print values
  Serial.print("Temperature: ");
  Serial.print((int)temperature);
  Serial.println("°C");
  
  Serial.print("Humidity: ");
  Serial.print((int)humidity);
  Serial.println("%");
  
  Serial.println("---");
  
  // DHT11 sampling rate is 1Hz (1 reading per second)
  // We use 2 seconds to be safe
  delay(2000);
}
