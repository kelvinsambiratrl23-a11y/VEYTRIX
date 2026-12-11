// Custom chip Wokwi: layar TFT 3.5" ILI9488, SPI 4-kabel (CS, DC, SDI, SCK), 480x320.
//
// Panel ILI9488 aslinya potret 320x480 (GRAM: 320 kolom x 480 baris). Di box E-LOTO layar dipasang
// mendatar dan firmware memakai tft.setRotation(1) (MADCTL = MV|BGR), jadi framebuffer chip ini
// 480x320 dan menampilkan gambar tegak untuk rotasi 1. Rotasi lain tetap dipetakan sesuai MADCTL.
//
// Yang ditangani: SWRESET, CASET, PASET, RAMWR, RAMWRC, MADCTL, COLMOD (16/18 bit), pin RESET.
// Perintah lain (gamma, power, frame rate, ...) diterima lalu parameternya diabaikan.
// Warna ditampilkan seperti yang dikirim firmware (R,G,B); bit BGR dan inversi tidak dipakai
// karena di panel asli keduanya hanya kompensasi urutan warna panel.
#include "wokwi-api.h"
#include <stdlib.h>
#include <string.h>

#define GRAM_W 320
#define GRAM_H 480
#define FB_W 480
#define FB_H 320
#define SPI_CHUNK 1024
#define RUN_MAX 512

typedef struct {
  pin_t cs, dc, rst;
  spi_dev_t spi;
  buffer_t fb;
  uint8_t spi_buf[SPI_CHUNK];
  bool active;
  uint32_t buf_dc;          // nilai DC saat buffer SPI ini mulai diisi
  uint8_t cmd;
  uint32_t param_idx;
  uint8_t params[4];
  uint16_t xs, xe, ys, ye;  // jendela tulis (alamat MCU)
  uint16_t cx, cy;          // penunjuk tulis
  bool writing;
  uint8_t madctl;
  uint8_t bytes_per_pixel;  // 2 = 16 bit (565), 3 = 18 bit (666)
  uint8_t pix[3];
  uint8_t pix_idx;
  // potongan piksel bersebelahan di framebuffer, ditulis sekaligus
  uint32_t run[RUN_MAX];
  uint32_t run_len, run_x, run_y;
} chip_t;

static void run_flush(chip_t *c) {
  if (c->run_len) {
    buffer_write(c->fb, (c->run_y * FB_W + c->run_x) * 4, c->run, c->run_len * 4);
    c->run_len = 0;
  }
}

static void reset_registers(chip_t *c) {
  run_flush(c);
  c->madctl = 0;
  c->bytes_per_pixel = 3;
  c->xs = 0; c->xe = GRAM_W - 1;
  c->ys = 0; c->ye = GRAM_H - 1;
  c->cx = 0; c->cy = 0;
  c->writing = false;
  c->pix_idx = 0;
  c->param_idx = 0;
  c->cmd = 0;
}

static void store_pixel(chip_t *c, uint32_t rgba) {
  uint32_t a, b;  // a = kolom GRAM (0..319), b = baris GRAM (0..479)
  if (c->madctl & 0x20) { a = c->cy; b = c->cx; } else { a = c->cx; b = c->cy; }
  if (a < GRAM_W && b < GRAM_H) {
    if (c->madctl & 0x40) a = GRAM_W - 1 - a;
    if (c->madctl & 0x80) b = GRAM_H - 1 - b;
    // tampilan mendatar: X = baris GRAM, Y = kolom GRAM
    uint32_t x = b, y = a;
    if (c->run_len && (y != c->run_y || x != c->run_x + c->run_len || c->run_len >= RUN_MAX)) run_flush(c);
    if (!c->run_len) { c->run_x = x; c->run_y = y; }
    c->run[c->run_len++] = rgba;
  }
  // maju ke piksel berikut di dalam jendela (kembali ke awal bila habis, seperti ILI9488)
  if (++c->cx > c->xe) {
    c->cx = c->xs;
    if (++c->cy > c->ye) c->cy = c->ys;
  }
}

static inline uint32_t rgba(uint8_t r, uint8_t g, uint8_t b) {
  return (uint32_t)r | ((uint32_t)g << 8) | ((uint32_t)b << 16) | 0xFF000000u;
}

static void pixel_byte(chip_t *c, uint8_t v) {
  c->pix[c->pix_idx++] = v;
  if (c->pix_idx < c->bytes_per_pixel) return;
  c->pix_idx = 0;
  if (c->bytes_per_pixel == 3) {
    uint8_t r = c->pix[0] & 0xFC, g = c->pix[1] & 0xFC, b = c->pix[2] & 0xFC;
    store_pixel(c, rgba(r | (r >> 6), g | (g >> 6), b | (b >> 6)));
  } else {
    uint16_t p = ((uint16_t)c->pix[0] << 8) | c->pix[1];
    uint8_t r = (p >> 11) & 0x1F, g = (p >> 5) & 0x3F, b = p & 0x1F;
    store_pixel(c, rgba((r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)));
  }
}

static void process_byte(chip_t *c, uint8_t v, bool data) {
  if (!data) {
    run_flush(c);
    c->cmd = v;
    c->param_idx = 0;
    c->writing = false;
    c->pix_idx = 0;
    if (v == 0x01) reset_registers(c);                                     // SWRESET
    else if (v == 0x2C) { c->writing = true; c->cx = c->xs; c->cy = c->ys; } // RAMWR
    else if (v == 0x3C) c->writing = true;                                 // RAMWRC
    return;
  }
  if (c->writing) {
    pixel_byte(c, v);
    return;
  }
  switch (c->cmd) {
    case 0x2A:  // CASET
    case 0x2B:  // PASET
      if (c->param_idx < 4) c->params[c->param_idx] = v;
      if (++c->param_idx == 4) {
        uint16_t s = ((uint16_t)c->params[0] << 8) | c->params[1];
        uint16_t e = ((uint16_t)c->params[2] << 8) | c->params[3];
        if (c->cmd == 0x2A) { c->xs = s; c->xe = e; } else { c->ys = s; c->ye = e; }
      }
      break;
    case 0x36:  // MADCTL
      if (c->param_idx++ == 0) c->madctl = v;
      break;
    case 0x3A:  // COLMOD: 0x55 = 16 bit, 0x66 = 18 bit (SPI selalu 3 byte untuk 18/24 bit)
      if (c->param_idx++ == 0) c->bytes_per_pixel = ((v & 0x07) == 0x05) ? 2 : 3;
      break;
    default:
      c->param_idx++;
      break;
  }
}

static void spi_begin(chip_t *c) {
  c->buf_dc = pin_read(c->dc);
  c->active = true;
  spi_start(c->spi, c->spi_buf, SPI_CHUNK);
}

static void on_spi_done(void *user_data, uint8_t *buffer, uint32_t count) {
  chip_t *c = user_data;
  bool data = c->buf_dc != 0;
  for (uint32_t i = 0; i < count; i++) process_byte(c, buffer[i], data);
  run_flush(c);
  if (pin_read(c->cs) == LOW) spi_begin(c);
  else c->active = false;
}

static void on_cs_change(void *user_data, pin_t pin, uint32_t value) {
  chip_t *c = user_data;
  if (value == LOW) {
    if (!c->active) spi_begin(c);
  } else if (c->active) {
    spi_stop(c->spi);  // sisa byte diproses di on_spi_done
  }
}

// DC berubah di antara byte (perintah <-> data): tutup buffer agar tiap byte diproses dengan DC yang benar
static void on_dc_change(void *user_data, pin_t pin, uint32_t value) {
  chip_t *c = user_data;
  if (c->active && pin_read(c->cs) == LOW) spi_stop(c->spi);
}

static void on_reset_change(void *user_data, pin_t pin, uint32_t value) {
  if (value == LOW) reset_registers((chip_t *)user_data);
}

void chip_init(void) {
  chip_t *c = calloc(1, sizeof(chip_t));
  c->cs = pin_init("CS", INPUT_PULLUP);
  c->dc = pin_init("DC", INPUT);
  c->rst = pin_init("RESET", INPUT_PULLUP);
  reset_registers(c);

  uint32_t w = 0, h = 0;
  c->fb = framebuffer_init(&w, &h);
  // layar mati (hitam) sampai firmware menggambar
  _Static_assert(FB_W <= RUN_MAX, "satu baris harus muat di buffer run");
  for (uint32_t x = 0; x < FB_W; x++) c->run[x] = 0xFF000000u;
  for (uint32_t y = 0; y < FB_H; y++) buffer_write(c->fb, y * FB_W * 4, c->run, FB_W * 4);

  const spi_config_t spi = {
    .sck = pin_init("SCK", INPUT),
    .mosi = pin_init("SDI", INPUT),
    .miso = NO_PIN,  // SDO ILI9488 tidak dipakai (tidak tri-state, bentrok dengan kartu SD)
    .mode = 0,
    .done = on_spi_done,
    .user_data = c,
  };
  c->spi = spi_init(&spi);

  const pin_watch_config_t cs_watch = { .edge = BOTH, .pin_change = on_cs_change, .user_data = c };
  pin_watch(c->cs, &cs_watch);
  const pin_watch_config_t dc_watch = { .edge = BOTH, .pin_change = on_dc_change, .user_data = c };
  pin_watch(c->dc, &dc_watch);
  const pin_watch_config_t rst_watch = { .edge = FALLING, .pin_change = on_reset_change, .user_data = c };
  pin_watch(c->rst, &rst_watch);

  if (pin_read(c->cs) == LOW) spi_begin(c);
}
