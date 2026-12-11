# E-LOTO Lab

Editor lokal baru untuk kode E-LOTO, rangkaian, dan emulasi CPU ESP32 melalui QEMU.
Jalankan dari folder WOKWI:

```bash
./buka-lab.sh
```

Buka **http://127.0.0.1:8801**, klik **Compile**, lalu **Jalankan**.
Pembuka `buka-studio.sh` juga mengarah ke editor baru ini. Launcher menyalakan server di
latar belakang bila belum aktif, lalu membuka browser. Gunakan `--no-open` untuk hanya
menyalakan server, atau `--foreground` untuk menjalankan server di terminal.
Tombol **Layar TFT** memperbesar tampilan 480×320. Keypad dan kartu dapat digunakan dari
panel perangkat maupun gambar rangkaian. Slider baterai dan saklar charger/GPS memberi
input ke periferal ESP32 virtual. Pilihan rangkaian menyediakan varian 1S + boost, DC 3S,
dan Type-C 3S, semuanya memakai indikator baterai TFT.
Klik **Perbesar** untuk menggunakan area kerja sebagai simulator besar; kontrol perangkat
pindah ke samping pada desktop. Ikon **Layar penuh** menggunakan seluruh layar browser,
dan **Ukuran normal** mengembalikan editor. Tombol **+ / −** mengatur zoom tab yang aktif,
termasuk TFT. Pembatas di antara editor dan simulator dapat digeser untuk mengatur lebar
panel, atau diklik dua kali untuk mengembalikan pembagian awal.
**Pas layar** mengembalikan zoom TFT atau menyesuaikan seluruh rangkaian ke area yang tersedia.
Saat tab **Rangkaian** diperbesar atau dibuka dengan **Layar penuh**, panel perangkat dan
toolbar editor disembunyikan sehingga kanvas memakai seluruh area kerja. Rangkaian otomatis
menyesuaikan ukuran area, termasuk saat berganti orientasi. **Ukuran normal** atau Esc
mengembalikan tampilan; keluar dari layar penuh browser memulihkan ukuran sebelumnya.
Menu **Unduh rangkaian** menyediakan PNG HD dengan latar, PNG HD transparan, dan JSON proyek,
seperti Studio sebelumnya. PNG mencakup seluruh komponen, kabel, label, serta frame TFT QEMU
yang sedang tampil; zoom dan posisi kanvas dikembalikan setelah ekspor. JSON menyimpan
komponen dan sambungan kabel, sedangkan kode tetap diunduh melalui **Unduh .ino**.
Tab tampilan, zoom TFT, pembagian panel, mode besar, lipatan konsol, dan ukuran huruf editor
disimpan di browser dan dipulihkan setelah refresh. Ukuran huruf dapat dipilih dari tab editor.
Explorer menampilkan seluruh header firmware sebagai referensi baca.

Ikon kamera pada TFT mengunduh frame asli 480×320 sebagai PNG saat emulator berjalan.
**Unduh log** menyimpan keluaran dari tab Serial Monitor atau Output compile yang aktif.
Fokuskan keypad atau layar TFT untuk memakai tombol panah dan Enter/Spasi. Enter/Spasi pada
tombol keypad yang sedang fokus menjalankan tombol tersebut. Pintasan ini tidak mengambil
tombol saat pengguna sedang menulis kode. **Ctrl+S** menyimpan draf dan **Ctrl+Enter** melakukan compile.

Klik keypad dipertahankan sekitar 1,8 detik dan diantrikan setelah pembaruan layar mereda,
agar pembacaan ADC serta debounce firmware sempat membaca tombol. Tombol yang
ditahan mengikuti durasi pengguna bila lebih lama.

Prasyarat: Linux x86-64, Python 3.10+, gcc, Node/npm, arduino-cli, core Arduino ESP32
dan pustaka firmware yang sudah digunakan proyek ini. Runtime memerlukan libgcrypt20,
libfdt, libz, dan glibc. `start.sh` memasang Monaco dan dependensi Python yang belum ada,
mengunduh runtime QEMU yang dipatok checksum, serta membangun model periferal native.
Konfigurasi yang telah diuji memakai Arduino ESP32 3.3.12 pada Linux x86-64.
Header firmware dibaca dari `~/Documents/ELOTO ESP/ELOTO_TA` atau `ELOTO_HEADERS`.

Editor mulai dari `../esp.ino`. Perubahan disimpan sebagai draf di
`workspace/esp/esp.ino`; file final sumber tidak ditimpa. Header pada explorer merupakan
referensi baca. Compile memakai core ESP32 lokal, **Flash DIO** dan **Huge APP**; firmware
hasil build dijalankan langsung oleh CPU Xtensa virtual. Kode yang berubah harus di-compile
ulang sebelum dapat dijalankan. Output compile dan Serial Monitor berasal dari proses asli.
Waktu CPU guest mengikuti jumlah instruksi (`icount`), untuk menjaga boot dua core tetap
stabil. Boot dan hitung mundur dapat lebih lambat daripada waktu nyata.

Setiap mulai menjalankan membuat flash dan kartu FAT16 32 MiB privat, dengan data awal dari
`../sim/sdcard`. Tulisan firmware hanya memengaruhi image sesi, bukan kartu SD contoh atau
perangkat fisik. **Mulai ulang** juga memulai sesi baru. Simulasi tidak menghitung arus atau
menjamin waktu/tegangan persis sama dengan hardware. Model perangkat saat ini mengikuti pin
E-LOTO final: TFT CS15/DC13/RST33, SD CS5, RFID UART1, SIM808 UART2, keypad34, baterai35,
charger32, relay25, buzzer26.
Editor rangkaian dapat memeriksa jalur daya lewat model Studio, tetapi pemetaan bus perangkat
QEMU masih memakai pin final tersebut; emulasi penyambungan perangkat ke pin lain belum tersedia.

Jaringan guest QEMU dibatasi ke mode terisolasi (`restrict=on`). Firmware dengan SSID bawaan
akan memakai alur offline. Mode jaringan online dan server tiruan Studio lama tidak digunakan
oleh mesin QEMU ini. Jangan menganggap request backend E-LOTO sudah teruji online di Lab.

Antarmuka baru memakai Monaco Editor (MIT) dan kanvas proyek Studio yang sudah ada.
Mesin `libqemu-xtensa` dan ROM diambil dari image publik Velxio (OCI digest dan hash file
dicatat dalam `runtime/provenance.json`). ABI callback mengikuti dokumentasi sumber Velxio;
lapisan Python dan adaptor model lokal ditulis untuk E-LOTO. QEMU berlisensi GPL-2.0;
informasi sumber yang sesuai disediakan oleh [panduan Velxio](https://github.com/davidmonterocrespo24/velxio/blob/master/docs/BUILD-QEMU.md).

Pengujian:

```bash
python3 -m unittest discover -s emulator/tests
node --test sim/web/test/diodes.test.js sim/chips/test/voltage-sensor.test.js
```

Verifikasi browser juga telah mencakup compile berhasil/gagal, penolakan firmware lama,
boot dan mulai ulang QEMU, SD/foto, keypad panel/rangkaian, tap pengawas dan mekanik,
charger pada ADC32, Stop, serta layout selebar 390 px. Respons layar dan tombol pada
firmware besar ini dapat memerlukan beberapa detik.
