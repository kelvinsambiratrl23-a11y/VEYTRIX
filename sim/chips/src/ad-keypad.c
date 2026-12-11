// Custom chip Wokwi: "AD Keyboard" 5 tombol (tangga resistor, satu keluaran analog OUT).
//
// Tombol SW1..SW5 disambung ke pin SW1..SW5 chip (tombol ke GND). Tegangan OUT dipilih di tengah
// pita ambang readADKeypadRaw() firmware E-LOTO (ADC 12 bit, 0..3,3 V): KEY_1 < 325, KEY_2 < 1000,
// KEY_3 < 1725, KEY_4 < 2425, KEY_5 < 3300, tanpa tombol >= 3300.
#include "wokwi-api.h"
#include <stdlib.h>

#define KEYS 5
// Modul pengguna: SW1 kanan (pita KEY_1), SW2 atas (pita KEY_3), SW3 bawah (pita KEY_2), SW4 kiri (KEY_4), SW5 OK (KEY_5)
static const float LEVEL_V[KEYS] = { 0.08f, 1.10f, 0.53f, 1.67f, 2.30f };
static const float IDLE_V = 3.30f;

typedef struct {
  pin_t out;
  pin_t sw[KEYS];
} chip_t;

static void update(chip_t *c) {
  float v = IDLE_V;
  for (int i = 0; i < KEYS; i++) {
    if (pin_read(c->sw[i]) == LOW) { v = LEVEL_V[i]; break; }
  }
  pin_dac_write(c->out, v);
}

static void on_change(void *user_data, pin_t pin, uint32_t value) {
  update((chip_t *)user_data);
}

void chip_init(void) {
  chip_t *c = calloc(1, sizeof(chip_t));
  static const char *names[KEYS] = { "SW1", "SW2", "SW3", "SW4", "SW5" };
  c->out = pin_init("OUT", ANALOG);
  for (int i = 0; i < KEYS; i++) {
    c->sw[i] = pin_init(names[i], INPUT_PULLUP);
    const pin_watch_config_t watch = { .edge = BOTH, .pin_change = on_change, .user_data = c };
    pin_watch(c->sw[i], &watch);
  }
  update(c);
}
