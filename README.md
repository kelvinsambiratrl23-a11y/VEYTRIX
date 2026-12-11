# VEYTRIX — E-LOTO Lab & Studio Wiring

Alat web untuk merangkai dan mensimulasikan rangkaian ESP32 di browser.

- **Lab** (`emulator/`): editor kode + rangkaian, compile sketch Arduino ESP32, lalu jalankan di ESP32 virtual (QEMU).
  Katalog komponen di `emulator/parts/` (`catalog.js` = bentuk & pin, `engine.js` = perilaku simulasi, `legend.js` = legenda rangkaian).
- **Studio Wiring** (`wiring.html` + `studio_server.py`): kanvas penyusun kabel, ditampilkan di dalam Lab.

## Menjalankan

```bash
pip install -r emulator/requirements.txt
python3 emulator/install_runtime.py   # unduh runtime QEMU ESP32 (tidak disertakan di repo)
./buka-lab.sh                         # http://127.0.0.1:8801
```

Butuh `arduino-cli` dengan core ESP32 untuk compile. Detail lihat [emulator/README.md](emulator/README.md).

## Catatan

- Repo ini hanya berisi alat web. Firmware, data rangkaian, dan data proyek E-LOTO tidak disertakan;
  fitur yang bergantung padanya (proyek "E-LOTO" bawaan, kartu RFID contoh) kosong sampai file proyek sendiri ditambahkan.
- Proyek baru dibuat dari Lab (Proyek → Baru) dan tersimpan di `proyek/` serta `emulator/workspace/` (tidak ikut di-commit).
