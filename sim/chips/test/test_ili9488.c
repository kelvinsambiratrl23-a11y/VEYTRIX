// Uji native chip ILI9488: urutan byte SPI meniru TFT_eSPI (init ILI9488, setRotation(1), fillScreen, fillRect).
#include <stdio.h>
#include <stdint.h>
#include <stdbool.h>
void chip_init(void);
void mock_set(const char *name, uint32_t v);
void mock_spi_byte(uint8_t v);
extern uint8_t mock_fb[480 * 320 * 4];
extern uint32_t mock_fb_writes;

static void cmd(uint8_t c) { mock_set("DC", 0); mock_spi_byte(c); mock_set("DC", 1); }
static void data(uint8_t d) { mock_spi_byte(d); }
static void window(int x0, int y0, int x1, int y1) {
  cmd(0x2A); data(x0 >> 8); data(x0 & 255); data(x1 >> 8); data(x1 & 255);
  cmd(0x2B); data(y0 >> 8); data(y0 & 255); data(y1 >> 8); data(y1 & 255);
  cmd(0x2C);
}
static void fill(int x, int y, int w, int h, uint16_t c565) {
  window(x, y, x + w - 1, y + h - 1);
  uint8_t r = (c565 & 0xF800) >> 8, g = (c565 & 0x07E0) >> 3, b = (c565 & 0x001F) << 3;  // seperti TFT_eSPI 18 bit
  for (long i = 0; i < (long)w * h; i++) { data(r); data(g); data(b); }
}
static uint32_t px(int x, int y) { const uint8_t *p = &mock_fb[(y * 480 + x) * 4]; return (p[0] << 16) | (p[1] << 8) | p[2]; }

int main(void) {
  chip_init();
  mock_set("CS", 0);
  // reset hardware + init (ringkas: SWRESET, gamma, MADCTL 0x48, COLMOD 0x66, SLPOUT, DISPON)
  mock_set("RESET", 0); mock_set("RESET", 1);
  cmd(0x01);
  cmd(0xE0); for (int i = 0; i < 15; i++) data(i);
  cmd(0xC0); data(0x17); data(0x15);
  cmd(0x36); data(0x48);
  cmd(0x3A); data(0x66);
  cmd(0x11); cmd(0x29);
  mock_set("CS", 1);
  // kartu SD memakai bus yang sama saat CS TFT tinggi: byte harus diabaikan
  for (int i = 0; i < 100; i++) mock_spi_byte(0xAA);
  mock_set("CS", 0);
  cmd(0x36); data(0x28);            // setRotation(1): MV | BGR
  fill(0, 0, 480, 320, 0xFFFF);     // latar putih (ELOTO_BG)
  fill(0, 0, 480, 42, 0xF800);      // header merah
  fill(20, 60, 60, 40, 0x07E0);     // blok hijau kiri-atas
  fill(400, 250, 60, 50, 0x001F);   // blok biru kanan-bawah
  mock_set("CS", 1);

  int fails = 0;
  struct { int x, y; uint32_t want; const char *what; } checks[] = {
    { 5, 5, 0xFF0000, "header merah kiri-atas" }, { 470, 40, 0xFF0000, "header merah kanan" },
    { 240, 160, 0xFFFFFF, "latar putih tengah" }, { 479, 319, 0xFFFFFF, "pojok kanan-bawah putih" },
    { 25, 65, 0x00FF00, "hijau kiri-atas" }, { 79, 99, 0x00FF00, "ujung blok hijau" }, { 80, 100, 0xFFFFFF, "di luar blok hijau" },
    { 405, 255, 0x0000FF, "biru kanan-bawah" }, { 459, 299, 0x0000FF, "ujung blok biru" },
  };
  for (unsigned i = 0; i < sizeof(checks) / sizeof(checks[0]); i++) {
    uint32_t got = px(checks[i].x, checks[i].y);
    int ok = 1;  // toleransi 8: warna 565 dikirim sebagai 666 (0xF8 -> 0xFB), sama seperti di panel asli
    for (int sh = 0; sh < 24; sh += 8) {
      int a = (got >> sh) & 255, b = (checks[i].want >> sh) & 255;
      if (a - b > 8 || b - a > 8) ok = 0;
    }
    fails += !ok;
    printf("%s (%d,%d) %06X %s\n", ok ? "OK  " : "GAGAL", checks[i].x, checks[i].y, got, checks[i].what);
  }
  printf("buffer_write dipanggil %u kali\n", mock_fb_writes);
  FILE *f = fopen("ili9488_test.ppm", "wb");
  fprintf(f, "P6 480 320 255\n");
  for (int i = 0; i < 480 * 320; i++) fwrite(&mock_fb[i * 4], 1, 3, f);
  fclose(f);
  return fails ? 1 : 0;
}
