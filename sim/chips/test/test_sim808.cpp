// Uji native chip SIM808: jawaban AT diurai dengan parser firmware asli (GpsNavigation.h).
#include <cstdio>
#include <cstring>
#include <string>
#include "../../firmware/GpsNavigation.h"
extern "C" { void chip_init(void); void mock_uart_send(const char *s); extern char mock_uart_out[]; extern int mock_uart_len; extern double mock_time_ns; }
static std::string take() { std::string s(mock_uart_out, mock_uart_len); mock_uart_len = 0; return s; }
int main() {
  int fails = 0;
  chip_init();
  mock_uart_send("AT\r\n");
  std::string r = take(); bool ok = r.find("OK") != std::string::npos; fails += !ok; printf("%s AT -> OK\n", ok ? "OK  " : "GAGAL");
  mock_uart_send("AT+CGNSPWR?\r\n");
  r = take(); ok = r.find("+CGNSPWR: 0") != std::string::npos; fails += !ok; printf("%s CGNSPWR awal 0\n", ok ? "OK  " : "GAGAL");
  mock_uart_send("AT+CGNSPWR=1\r\n"); take();
  mock_time_ns = 2e9;
  mock_uart_send("AT+CGNSINF\r\n");
  eloto::GpsNavigationReading g; r = take();
  ok = eloto::parseGpsNavigation(r.c_str(), g) && g.running && !g.fix; fails += !ok;
  printf("%s detik 2: GNSS jalan, belum fix (sats_view=%u)\n", ok ? "OK  " : "GAGAL", g.satellitesVisible);
  mock_time_ns = 9.25e9;
  mock_uart_send("AT+CGNSINF\r\n"); r = take();
  ok = eloto::parseGpsNavigation(r.c_str(), g) && g.fix; fails += !ok;
  printf("%s detik 9: FIX lat=%.6f lon=%.6f utc=%s hdop=%.1f used=%u\n", ok ? "OK  " : "GAGAL", g.latitude, g.longitude, g.utc.c_str(), g.hdop, g.satellitesUsed);
  ok = g.satellitesUsed >= 4 && g.hdopValid && g.hdop <= 2.5; fails += !ok; printf("%s akurat (gpsIsLocked)\n", ok ? "OK  " : "GAGAL");
  std::string utc1 = g.utc;
  mock_time_ns = 10.5e9; mock_uart_send("AT+CGNSINF\r\n"); r = take(); eloto::parseGpsNavigation(r.c_str(), g);
  ok = g.utc != utc1 && eloto::validGpsUtc(g.utc); fails += !ok; printf("%s UTC bergerak %s -> %s\n", ok ? "OK  " : "GAGAL", utc1.c_str(), g.utc.c_str());
  return fails;
}
