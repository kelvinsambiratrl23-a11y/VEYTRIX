// Custom chip Wokwi: pembaca RFID 125 kHz RDM6300 (UART 9600 8N1, keluaran TX saja).
//
// Kartu ditempel dengan menahan tombol yang tersambung ke pin CARD1..CARD4 (tombol ke GND).
// Selama tombol ditahan, frame dikirim berulang tiap 100 ms seperti RDM6300 asli saat kartu
// berada di dekat antena; tombol dilepas = kartu diangkat.
// Frame: 0x02, 10 karakter hex (UID), 2 karakter hex checksum (XOR 5 byte UID), 0x03.
// UID tiap kartu diatur lewat atribut card1..card4 di diagram.json (10 digit hex).
#include "wokwi-api.h"
#include <stdlib.h>
#include <string.h>

#define CARDS 4
static const char *DEFAULT_UIDS[CARDS] = { "0100000001", "0100000002", "0100000003", "0100000004" };

typedef struct {
  uart_dev_t uart;
  pin_t card_pin[CARDS];
  char uid[CARDS][11];
  uint8_t frame[14];
  timer_t timer;
  bool repeating;
} chip_t;

static int hexval(char ch) {
  if (ch >= '0' && ch <= '9') return ch - '0';
  if (ch >= 'a' && ch <= 'f') return ch - 'a' + 10;
  if (ch >= 'A' && ch <= 'F') return ch - 'A' + 10;
  return -1;
}

static void load_uid(chip_t *c, int i, const char *attr_name) {
  char buf[16] = {0};
  string_t s = attr_string_init(attr_name);
  if (s != STRING_NULL && string_get_length(s) == 10) string_read(s, buf, sizeof(buf));
  bool valid = strlen(buf) == 10;
  for (int k = 0; valid && k < 10; k++) valid = hexval(buf[k]) >= 0;
  const char *src = valid ? buf : DEFAULT_UIDS[i];
  for (int k = 0; k < 10; k++) {
    char ch = src[k];
    c->uid[i][k] = (ch >= 'a' && ch <= 'f') ? (char)(ch - 32) : ch;
  }
  c->uid[i][10] = 0;
}

static int pressed_card(chip_t *c) {
  for (int i = 0; i < CARDS; i++) {
    if (pin_read(c->card_pin[i]) == LOW) return i;
  }
  return -1;
}

static void send_frame(chip_t *c, int card) {
  static const char HEX[] = "0123456789ABCDEF";
  uint8_t checksum = 0;
  for (int k = 0; k < 10; k += 2) checksum ^= (uint8_t)((hexval(c->uid[card][k]) << 4) | hexval(c->uid[card][k + 1]));
  c->frame[0] = 0x02;
  memcpy(&c->frame[1], c->uid[card], 10);
  c->frame[11] = HEX[checksum >> 4];
  c->frame[12] = HEX[checksum & 0x0F];
  c->frame[13] = 0x03;
  uart_write(c->uart, c->frame, sizeof(c->frame));  // 14 byte @9600 = ~15 ms, jauh di bawah 100 ms
}

static void on_timer(void *user_data) {
  chip_t *c = user_data;
  int card = pressed_card(c);
  if (card < 0) {
    timer_stop(c->timer);
    c->repeating = false;
    return;
  }
  send_frame(c, card);
}

static void on_card_change(void *user_data, pin_t pin, uint32_t value) {
  chip_t *c = user_data;
  int card = pressed_card(c);
  if (card >= 0 && !c->repeating) {
    send_frame(c, card);
    timer_start(c->timer, 100000, true);
    c->repeating = true;
  }
}

void chip_init(void) {
  chip_t *c = calloc(1, sizeof(chip_t));
  static const char *pins[CARDS] = { "CARD1", "CARD2", "CARD3", "CARD4" };
  static const char *attrs[CARDS] = { "card1", "card2", "card3", "card4" };
  for (int i = 0; i < CARDS; i++) {
    load_uid(c, i, attrs[i]);
    c->card_pin[i] = pin_init(pins[i], INPUT_PULLUP);
    const pin_watch_config_t watch = { .edge = BOTH, .pin_change = on_card_change, .user_data = c };
    pin_watch(c->card_pin[i], &watch);
  }
  const uart_config_t uart = {
    .tx = pin_init("TX", INPUT_PULLUP),
    .rx = NO_PIN,
    .baud_rate = 9600,
    .user_data = c,
  };
  c->uart = uart_init(&uart);
  const timer_config_t timer = { .callback = on_timer, .user_data = c };
  c->timer = timer_init(&timer);
}
