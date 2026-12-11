// Sensor pembagi ×5 dengan sumber tegangan virtual yang diatur dari slider Wokwi.
#include "wokwi-api.h"
#include <stdlib.h>

typedef struct {
  pin_t out;
  uint32_t voltage;
} chip_t;

static void update(void *data) {
  chip_t *chip = data;
  float volts = attr_read_float(chip->voltage);
  if (volts < 0) volts = 0;
  if (volts > 15.5f) volts = 15.5f;
  pin_dac_write(chip->out, volts / 5.0f);
}

void chip_init(void) {
  chip_t *chip = calloc(1, sizeof(chip_t));
  chip->out = pin_init("OUT", ANALOG);
  pin_init("GND", INPUT);
  chip->voltage = attr_init_float("voltage", 11.1f);
  const timer_config_t config = { .callback = update, .user_data = chip };
  timer_t timer = timer_init(&config);
  timer_start(timer, 100000, true);
  update(chip);
}
