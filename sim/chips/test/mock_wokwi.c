// Tiruan API chip Wokwi untuk menguji logika chip secara native (bukan bagian dari simulasi).
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../src/wokwi-api.h"

#define MAXP 32
typedef struct { const char *name; uint32_t value; float volt; pin_watch_config_t watch; bool watched; } mpin_t;
static mpin_t pins[MAXP]; static int npins;
double mock_time_ns = 0;

pin_t pin_init(const char *name, uint32_t mode) {
  pins[npins].name = name;
  pins[npins].value = (mode == INPUT_PULLUP) ? HIGH : LOW;
  return npins++;
}
pin_t mock_pin(const char *name) { for (int i = 0; i < npins; i++) if (!strcmp(pins[i].name, name)) return i; return -1; }
uint32_t pin_read(pin_t p) { return pins[p].value; }
void pin_write(pin_t p, uint32_t v) { pins[p].value = v; }
void pin_mode(pin_t p, uint32_t m) { (void)p; (void)m; }
bool pin_watch(pin_t p, const pin_watch_config_t *c) { pins[p].watch = *c; pins[p].watched = true; return true; }
void pin_watch_stop(pin_t p) { pins[p].watched = false; }
float pin_adc_read(pin_t p) { return pins[p].volt; }
float pin_dac_write(pin_t p, float v) { pins[p].volt = v; return v; }
float mock_volt(const char *name) { return pins[mock_pin(name)].volt; }
void mock_set(const char *name, uint32_t v) {
  pin_t p = mock_pin(name); uint32_t old = pins[p].value; pins[p].value = v;
  if (pins[p].watched && old != v) {
    uint32_t e = pins[p].watch.edge;
    if (e == BOTH || (e == RISING && v) || (e == FALLING && !v)) pins[p].watch.pin_change(pins[p].watch.user_data, p, v);
  }
}

// atribut: semua memakai nilai bawaan
uint32_t attr_init(const char *n, uint32_t d) { (void)n; return d; }
uint32_t attr_init_float(const char *n, float d) { (void)n; uint32_t u; memcpy(&u, &d, 4); return u; }
uint32_t attr_read(uint32_t a) { return a; }
float attr_read_float(uint32_t a) { float f; memcpy(&f, &a, 4); return f; }
string_t attr_string_init(const char *n) { (void)n; return STRING_NULL; }
uint32_t string_get_length(string_t s) { (void)s; return 0; }
uint32_t string_read(string_t s, char *b, uint32_t n) { (void)s; (void)b; (void)n; return 0; }

// UART: keluaran chip ditampung; write_done dipanggil langsung
uart_config_t uart_cfg; char mock_uart_out[65536]; int mock_uart_len;
uart_dev_t uart_init(const uart_config_t *c) { uart_cfg = *c; return 1; }
bool uart_write(uart_dev_t u, uint8_t *b, uint32_t n) {
  (void)u; memcpy(mock_uart_out + mock_uart_len, b, n); mock_uart_len += n;
  if (uart_cfg.write_done) uart_cfg.write_done(uart_cfg.user_data);
  return true;
}
void mock_uart_send(const char *s) { for (; *s; s++) uart_cfg.rx_data(uart_cfg.user_data, (uint8_t)*s); }

// SPI: buffer diisi byte demi byte; spi_stop memanggil done secara sinkron (asumsi perilaku Wokwi)
spi_config_t spi_cfg; uint8_t *spi_buf; uint32_t spi_count, spi_pos; bool spi_running;
spi_dev_t spi_init(const spi_config_t *c) { spi_cfg = *c; return 1; }
void spi_start(spi_dev_t s, uint8_t *b, uint32_t n) { (void)s; spi_buf = b; spi_count = n; spi_pos = 0; spi_running = true; }
void spi_stop(spi_dev_t s) { (void)s; if (!spi_running) return; spi_running = false; spi_cfg.done(spi_cfg.user_data, spi_buf, spi_pos); }
void mock_spi_byte(uint8_t v) {
  if (!spi_running) return;  // perangkat tidak dipilih: byte hilang
  spi_buf[spi_pos++] = v;
  if (spi_pos == spi_count) { spi_running = false; spi_cfg.done(spi_cfg.user_data, spi_buf, spi_pos); }
}

// timer: disimpan, dipicu manual oleh uji
timer_config_t timer_cfg; bool timer_running;
timer_t timer_init(const timer_config_t *c) { timer_cfg = *c; return 1; }
void timer_start(const timer_t t, uint32_t us, bool r) { (void)t; (void)us; (void)r; timer_running = true; }
void timer_start_ns_d(const timer_t t, double ns, bool r) { (void)t; (void)ns; (void)r; timer_running = true; }
void timer_stop(const timer_t t) { (void)t; timer_running = false; }
void mock_timer_fire(void) { if (timer_running) timer_cfg.callback(timer_cfg.user_data); }
double get_sim_nanos_d(void) { return mock_time_ns; }

// framebuffer 480x320 RGBA
uint8_t mock_fb[480 * 320 * 4]; uint32_t mock_fb_writes;
buffer_t framebuffer_init(uint32_t *w, uint32_t *h) { *w = 480; *h = 320; return 1; }
void buffer_write(buffer_t b, uint32_t off, void *d, uint32_t n) { (void)b; memcpy(mock_fb + off, d, n); mock_fb_writes++; }
void buffer_read(buffer_t b, uint32_t off, void *d, uint32_t n) { (void)b; memcpy(d, mock_fb + off, n); }
