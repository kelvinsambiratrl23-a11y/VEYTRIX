// Periferal E-LOTO untuk QEMU. Driver layar memakai model ILI9488 proyek ini.
#include <stdio.h>
#include <string.h>
#include "../sim/chips/src/ili9488.c"

static struct { const char *name; uint32_t value; pin_watch_config_t watch; } pins[16];
static int pin_count;
static spi_config_t spi_config;
static uint8_t *spi_buffer;
static uint32_t spi_length, spi_position;
static bool spi_active;
static uint8_t framebuffer[480 * 320 * 4];
static unsigned long frame_version;
static int gpio[40], routing[40];

pin_t pin_init(const char *name, uint32_t mode) {
  int p = pin_count++; pins[p].name = name; pins[p].value = mode == INPUT_PULLUP;
  return p;
}
uint32_t pin_read(pin_t p) { return pins[p].value; }
bool pin_watch(pin_t p, const pin_watch_config_t *watch) { pins[p].watch = *watch; return true; }
spi_dev_t spi_init(const spi_config_t *config) { spi_config = *config; return 1; }
void spi_start(spi_dev_t dev, uint8_t *data, uint32_t size) {
  (void)dev; spi_buffer = data; spi_length = size; spi_position = 0; spi_active = true;
}
void spi_stop(spi_dev_t dev) {
  (void)dev;
  if (!spi_active) return;
  spi_active = false; spi_config.done(spi_config.user_data, spi_buffer, spi_position);
}
buffer_t framebuffer_init(uint32_t *w, uint32_t *h) { *w = 480; *h = 320; return 1; }
void buffer_write(buffer_t fb, uint32_t offset, void *data, uint32_t size) {
  (void)fb;
  if (offset <= sizeof(framebuffer) && size <= sizeof(framebuffer) - offset) {
    memcpy(framebuffer + offset, data, size); frame_version++;
  }
}

static void tft_byte(uint8_t data) {
  if (!spi_active) return;
  spi_buffer[spi_position++] = data;
  if (spi_position == spi_length) {
    spi_active = false; spi_config.done(spi_config.user_data, spi_buffer, spi_position);
  }
}

// SDHC SPI: kartu menggunakan file FAT16 per sesi; seluruh tulis sesi tetap di file itu.
static FILE *card;
static uint8_t response[4096], command[6], write_data[512];
static unsigned rh, rt, command_size, write_size, crc_left;
static unsigned sector_index;
static int idle = 1, app_command, crc_enabled, write_phase, multi_write, multi_read;

static void push(uint8_t value) { response[rt++ % sizeof(response)] = value; }
static uint8_t pop(void) { return rh == rt ? 0xff : response[rh++ % sizeof(response)]; }
static uint16_t crc16(const uint8_t *data, unsigned size) {
  uint16_t crc = 0;
  while (size--) {
    crc ^= (uint16_t)*data++ << 8;
    for (unsigned i=0;i<8;i++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
  }
  return crc;
}
static void block(const uint8_t *data, unsigned size) {
  push(0xfe); for (unsigned i=0;i<size;i++) push(data[i]);
  uint16_t crc = crc16(data, size); push(crc >> 8); push(crc);
}
static void read_sector(unsigned index) {
  uint8_t data[512] = {0};
  if (card && index < 65536 && !fseek(card, (long)index * 512, SEEK_SET)) fread(data, 1, 512, card);
  block(data, 512);
}
static void execute_command(void) {
  unsigned cmd = command[0] & 63;
  unsigned arg = (unsigned)command[1] << 24 | (unsigned)command[2] << 16 | (unsigned)command[3] << 8 | command[4];
  int app = app_command; app_command = 0;
  push(0xff); // SD Ncr: R1 muncul sesudah satu byte jeda.
  if (app && cmd == 41) { idle = 0; push(0); return; }
  if (app && cmd == 51) { uint8_t scr[8] = {2, 0x35}; push(idle); block(scr, 8); return; }
  if (app && cmd == 13) { uint8_t status[64] = {0}; push(idle); push(0); block(status, 64); return; }
  switch (cmd) {
    case 0: idle = 1; multi_read = multi_write = write_phase = 0; push(1); break;
    case 8: push(idle); push(0); push(0); push(1); push(0xaa); break;
    case 9: {
      uint8_t csd[16] = {0x40,0x0e,0,0x32,0x5b,0x59,0,0,0,63,0x7f,0x80,0x0a,0x40,0,1};
      push(idle); block(csd, 16); break;
    }
    case 10: { uint8_t cid[16] = {3, 'E','L','E','L','O','T','O',0x10,0,0,0,1,1,0x21,1}; push(idle); block(cid,16); break; }
    case 12: multi_read = 0; rh=rt=0; push(0xff); push(0); push(0xff); break;
    case 13: push(idle); push(0); break;
    case 16: push(idle); break;
    case 17: push(0); read_sector(arg); break;
    case 18: sector_index=arg; multi_read=1; push(0); read_sector(sector_index++); break;
    case 24: case 25: sector_index=arg; write_phase=1; multi_write=cmd==25; push(0); break;
    case 55: app_command=1; push(idle); break;
    case 58: push(idle); push(0xc0); push(0xff); push(0x80); push(0); break;
    case 59: crc_enabled=arg & 1; push(idle); break;
    default: push(idle); break;
  }
}
static uint8_t sd_byte(uint8_t data) {
  uint8_t out = pop();
  if (write_phase == 1) {
    if (data == 0xfe || data == 0xfc) { write_phase=2; write_size=0; }
    else if (data == 0xfd) { write_phase=0; multi_write=0; push(0xff); }
  } else if (write_phase == 2) {
    write_data[write_size++] = data;
    if (write_size == 512) { write_phase=3; crc_left=2; }
  } else if (write_phase == 3) {
    if (!--crc_left) {
      int ok = card && sector_index < 65536 && !fseek(card, (long)sector_index*512, SEEK_SET) && fwrite(write_data,1,512,card)==512;
      if (card) fflush(card);
      sector_index++; push(ok ? 0x05 : 0x0d); push(0); push(0xff);
      write_phase = multi_write ? 1 : 0;
    }
  } else if (command_size || (data & 0xc0) == 0x40) {
    command[command_size++] = data;
    if (command_size == 6) { command_size=0; execute_command(); }
  } else if (multi_read && rh == rt) read_sector(sector_index++);
  return out;
}

void model_gpio(int pin, int value) {
  if (pin < 0 || pin >= 40) return;
  int old=gpio[pin]; gpio[pin]=!!value;
  if (pin == 5 && value && old != value) { command_size=0; rh=rt=0; multi_read=0; }
  const char *name=pin==15 ? "CS" : pin==13 ? "DC" : pin==33 ? "RESET" : NULL;
  if (!name) return;
  for (int p=0;p<pin_count;p++) if (!strcmp(pins[p].name,name)) {
    unsigned previous=pins[p].value; pins[p].value=!!value;
    if (previous != pins[p].value && pins[p].watch.pin_change) {
      unsigned edge=value ? RISING : FALLING;
      if (pins[p].watch.edge & edge) pins[p].watch.pin_change(pins[p].watch.user_data,p,value);
    }
    break;
  }
}
void model_route(int pin, int signal) { if (pin>=0 && pin<40) routing[pin]=signal; }
uint8_t model_spi(uint8_t bus, uint16_t event) {
  if ((event & 0xff) == 1) {
    int cs=(event>>9)&3, value=(event>>8)&1;
    int signal = (bus == 0 || bus == 2) ? (cs==0?11:cs==1?61:62) : 68+cs;
    for (int pin=0;pin<40;pin++) if (routing[pin]==signal) model_gpio(pin,value);
    return 0xff;
  }
  uint8_t data=event>>8;
  if (!gpio[5] && card) return sd_byte(data);
  if (!gpio[15]) tft_byte(data);
  return 0xff;
}
void model_spi_batch(uint8_t bus, const uint8_t *data, int size) {
  for (int i=0;i<size;i++) model_spi(bus,(uint16_t)data[i]<<8);
}
int model_init(const char *sd_path) {
  for (int i=0;i<40;i++) { gpio[i]=1; routing[i]=-1; }
  chip_init(); card=fopen(sd_path,"r+b"); return card != NULL;
}
const uint8_t *model_frame(void) { run_flush((chip_t*)spi_config.user_data); return framebuffer; }
unsigned long model_frame_version(void) { return frame_version; }
