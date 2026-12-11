// Custom chip Wokwi: modul GSM/GPS SIM808, hanya bagian GNSS lewat perintah AT (UART 9600 8N1).
//
// Menjawab perintah yang dipakai firmware E-LOTO: AT, ATE0, AT+CSCLK, AT+CGNSTST, AT+CGNSURC,
// AT+CGNSPWR?, AT+CGNSPWR=0/1, AT+CGNSSEQ, AT+CGNSCMD, AT+CGNSINF. Perintah AT lain dijawab OK.
// +CGNSINF memakai 21 kolom sesuai SIM800 Series GNSS Application Note (kolom kosong tetap ada).
// Posisi tiruan dari atribut latitude/longitude; fix didapat fixDelay detik setelah GNSS dinyalakan.
// Slider "gpsFix" (0/1) di panel chip mensimulasikan sinyal GPS hilang/ada.
// Jam UTC dimulai 2026-11-18 03:00:00 dan berjalan mengikuti waktu simulasi.
#include "wokwi-api.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define TXQ 2048
#define LINE_MAX 128
#define UTC_START 1794970800LL  // 2026-11-18 03:00:00 UTC

typedef struct {
  uart_dev_t uart;
  uint8_t txq[TXQ];
  uint32_t head, tail;  // antrean kirim
  uint8_t chunk[64];
  bool sending;
  char line[LINE_MAX];
  uint32_t line_len;
  bool gnss_on;
  double gnss_on_at;    // detik simulasi saat GNSS dinyalakan
  uint32_t attr_lat, attr_lon, attr_delay, attr_fix;
} chip_t;

static double sim_seconds(void) { return get_sim_nanos() / 1e9; }

static void pump(chip_t *c) {
  if (c->sending || c->head == c->tail) return;
  uint32_t n = 0;
  while (n < sizeof(c->chunk) && c->tail != c->head) {
    c->chunk[n++] = c->txq[c->tail];
    c->tail = (c->tail + 1) % TXQ;
  }
  // tandai sibuk SEBELUM menulis: write_done bisa dipanggil langsung di dalam uart_write
  c->sending = true;
  if (!uart_write(c->uart, c->chunk, n)) {
    // UART masih sibuk: kembalikan data ke depan antrean, dicoba lagi saat write_done
    c->sending = false;
    c->tail = (c->tail + TXQ - n) % TXQ;
  }
}

static void on_write_done(void *user_data) {
  chip_t *c = user_data;
  c->sending = false;
  pump(c);
}

static void send(chip_t *c, const char *text) {
  for (const char *p = text; *p; p++) {
    uint32_t next = (c->head + 1) % TXQ;
    if (next == c->tail) break;  // antrean penuh: sisa dibuang
    c->txq[c->head] = (uint8_t)*p;
    c->head = next;
  }
  pump(c);
}

// Hari ke tanggal sipil (algoritma Howard Hinnant), bebas zona waktu
static void civil_from_days(long long z, int *y, int *m, int *d) {
  z += 719468;
  long long era = (z >= 0 ? z : z - 146096) / 146097;
  unsigned doe = (unsigned)(z - era * 146097);
  unsigned yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  long long yy = (long long)yoe + era * 400;
  unsigned doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  unsigned mp = (5 * doy + 2) / 153;
  *d = (int)(doy - (153 * mp + 2) / 5 + 1);
  *m = (int)(mp < 10 ? mp + 3 : mp - 9);
  *y = (int)(yy + (*m <= 2));
}

static void format_utc(char *out, size_t size) {
  double now = sim_seconds();
  long long epoch = UTC_START + (long long)now;
  int ms = (int)((now - (long long)now) * 1000);
  long long days = epoch / 86400, rem = epoch % 86400;
  int y, mo, d;
  civil_from_days(days, &y, &mo, &d);
  snprintf(out, size, "%04d%02d%02d%02d%02d%02d.%03d", y, mo, d,
           (int)(rem / 3600), (int)(rem / 60 % 60), (int)(rem % 60), ms);
}

static void reply_cgnsinf(chip_t *c) {
  char utc[24], buf[256];
  format_utc(utc, sizeof(utc));
  bool fix = c->gnss_on && attr_read(c->attr_fix) != 0 &&
             sim_seconds() - c->gnss_on_at >= attr_read_float(c->attr_delay);
  if (!c->gnss_on) {
    snprintf(buf, sizeof(buf), "\r\n+CGNSINF: 0,,,,,,,,,,,,,,,,,,,,\r\n\r\nOK\r\n");
  } else if (fix) {
    snprintf(buf, sizeof(buf),
             "\r\n+CGNSINF: 1,1,%s,%.6f,%.6f,12.500,0.00,0.0,1,,0.9,1.3,0.9,,12,9,,,42,,\r\n\r\nOK\r\n",
             utc, attr_read_float(c->attr_lat), attr_read_float(c->attr_lon));
  } else {
    snprintf(buf, sizeof(buf), "\r\n+CGNSINF: 1,0,%s,,,,0.00,0.0,0,,,,,,8,0,,,24,,\r\n\r\nOK\r\n", utc);
  }
  send(c, buf);
}

static bool starts_with(const char *s, const char *prefix) {
  return strncmp(s, prefix, strlen(prefix)) == 0;
}

static void handle_line(chip_t *c, char *line) {
  for (char *p = line; *p; p++) {
    if (*p >= 'a' && *p <= 'z') *p -= 32;
  }
  if (!starts_with(line, "AT")) return;
  if (starts_with(line, "AT+CGNSINF")) {
    reply_cgnsinf(c);
  } else if (starts_with(line, "AT+CGNSPWR?")) {
    send(c, c->gnss_on ? "\r\n+CGNSPWR: 1\r\n\r\nOK\r\n" : "\r\n+CGNSPWR: 0\r\n\r\nOK\r\n");
  } else if (starts_with(line, "AT+CGNSPWR=")) {
    bool on = line[11] == '1';
    if (on && !c->gnss_on) c->gnss_on_at = sim_seconds();
    c->gnss_on = on;
    send(c, "\r\nOK\r\n");
  } else {
    send(c, "\r\nOK\r\n");
  }
}

static void on_rx(void *user_data, uint8_t byte) {
  chip_t *c = user_data;
  if (byte == '\r' || byte == '\n') {
    if (c->line_len) {
      c->line[c->line_len] = 0;
      handle_line(c, c->line);
      c->line_len = 0;
    }
  } else if (c->line_len < LINE_MAX - 1) {
    c->line[c->line_len++] = (char)byte;
  }
}

void chip_init(void) {
  chip_t *c = calloc(1, sizeof(chip_t));
  c->attr_lat = attr_init_float("latitude", -6.175392f);
  c->attr_lon = attr_init_float("longitude", 106.827153f);
  c->attr_delay = attr_init_float("fixDelay", 8.0f);
  c->attr_fix = attr_init("gpsFix", 1);
  c->gnss_on = false;  // seperti modul asli setelah dinyalakan; firmware mengirim AT+CGNSPWR=1
  const uart_config_t uart = {
    .rx = pin_init("RX", INPUT),
    .tx = pin_init("TX", INPUT_PULLUP),
    .baud_rate = 9600,
    .rx_data = on_rx,
    .write_done = on_write_done,
    .user_data = c,
  };
  c->uart = uart_init(&uart);
}
