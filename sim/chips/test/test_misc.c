// Uji native chip RDM6300 dan AD keypad.
#include <stdio.h>
#include <string.h>
#include <stdint.h>
#include <stdlib.h>
#include <stdbool.h>
void mock_set(const char *n, uint32_t v); float mock_volt(const char *n); void mock_timer_fire(void);
extern char mock_uart_out[]; extern int mock_uart_len;
#ifdef RFID
void chip_init(void);
int main(void) {
  chip_init(); int fails = 0;
  mock_set("CARD2", 0);                        // tombol kartu 2 ditekan
  mock_timer_fire(); mock_timer_fire();        // kartu masih ditempel: frame berulang
  mock_set("CARD2", 1); mock_timer_fire();     // dilepas: berhenti
  int frames = mock_uart_len / 14;
  bool ok = mock_uart_len % 14 == 0 && frames == 3; fails += !ok; printf("%s %d frame (ditekan + 2 ulang, berhenti saat dilepas)\n", ok ? "OK  " : "GAGAL", frames);
  // validasi persis seperti firmware: STX, 12 hex, XOR 5 byte == checksum, ETX
  const uint8_t *f = (const uint8_t *)mock_uart_out;
  char frame[13]; memcpy(frame, f + 1, 12); frame[12] = 0;
  uint8_t cs = 0; for (int i = 0; i < 10; i += 2) { char h[3] = { frame[i], frame[i + 1], 0 }; cs ^= (uint8_t)strtoul(h, NULL, 16); }
  char e[3] = { frame[10], frame[11], 0 };
  ok = f[0] == 0x02 && f[13] == 0x03 && cs == (uint8_t)strtoul(e, NULL, 16) && !strncmp(frame, "0100000002", 10);
  fails += !ok; printf("%s frame UID=%.10s checksum=%.2s\n", ok ? "OK  " : "GAGAL", frame, frame + 10);
  return fails;
}
#else
void chip_init(void);
static int key_from_volt(float v) {  // readADKeypadRaw() firmware, ADC 12 bit 0..3,3 V
  int val = (int)(v / 3.3f * 4095); return val < 325 ? 1 : val < 1000 ? 2 : val < 1725 ? 3 : val < 2425 ? 4 : val < 3300 ? 5 : 0;
}
int main(void) {
  chip_init(); int fails = 0; const char *sw[] = { "SW1", "SW2", "SW3", "SW4", "SW5" };
  bool ok = key_from_volt(mock_volt("OUT")) == 0; fails += !ok; printf("%s tanpa tombol -> KEY_NONE (%.2f V)\n", ok ? "OK  " : "GAGAL", mock_volt("OUT"));
  for (int i = 0; i < 5; i++) {
    mock_set(sw[i], 0); int k = key_from_volt(mock_volt("OUT"));
    const int want[5] = { 1, 3, 2, 4, 5 };  // SW2 = atas (KEY_3), SW3 = bawah (KEY_2)
    ok = k == want[i]; fails += !ok; printf("%s %s -> KEY_%d (%.2f V)\n", ok ? "OK  " : "GAGAL", sw[i], k, mock_volt("OUT"));
    mock_set(sw[i], 1);
  }
  return fails;
}
#endif
