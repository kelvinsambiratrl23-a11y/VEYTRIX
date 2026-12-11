# Bangun custom chip Wokwi (C -> WebAssembly). Dijalankan di dalam image wokwi/builder-clang-wasm.
CHIPS  = ili9488 rdm6300 sim808 ad-keypad voltage-sensor
CFLAGS = --target=wasm32-unknown-wasi --sysroot /opt/wasi-libc -nostartfiles -O2 -Wall -Wno-unused-function -Werror \
         -Wl,--import-memory -Wl,--export-table -Wl,--no-entry

all: $(CHIPS:%=%.chip.wasm)

%.chip.wasm: src/%.c src/wokwi-api.h
	clang $(CFLAGS) -o $@ $<

clean:
	rm -f *.chip.wasm
