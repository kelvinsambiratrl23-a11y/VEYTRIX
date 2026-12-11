#!/usr/bin/env python3
"""Satu proses ESP32 QEMU per sesi. stdin/stdout: protokol JSON lokal."""
import base64
import ctypes as C
import io
import json
import os
from pathlib import Path
import queue
import struct
import sys
import threading
import time
from contextlib import contextmanager

ROOT = Path(__file__).resolve().parent
ADC = {36: 0, 37: 1, 38: 2, 39: 3, 32: 4, 33: 5, 34: 6, 35: 7}


# Panic "Cache disabled but cached memory region accessed" pada sketch Arduino-ESP32 3.x di QEMU
# sebenarnya Interrupt Watchdog (TG1 WDT, sumber 20). IDF 5 memetakan WDT dan cache error ke CPU
# int 26 yang sama, lalu membedakannya lewat DPORT_PRO_INTR_STATUS_0 bit 20 — register yang tidak
# diisi QEMU, sehingga timeout WDT selalu tercetak sebagai "Cache error" (nomor core kosong).
# Timeout muncul karena vCPU emulasi sesekali tertahan di host (>300 ms waktu guest), mis. CPU0
# menunggu CPU1 di spi_flash_disable_interrupts_caches_and_other_cpu. Watchdog adalah pengaman
# waktu perangkat keras nyata; di emulator dimatikan dengan properti resmi QEMU Espressif.
WDT_OFF = ['-global', 'driver=timer.esp32.timg,property=wdt_disable,value=true']


def read_first_line(fd):
    # Baca per byte: sys.stdin.readline() ber-buffer dan bisa menelan perintah (watch/pin) yang
    # sudah menunggu di pipa saat boot, sehingga perintah itu hilang sebelum loop perintah dimulai.
    data = bytearray()
    while True:
        byte = os.read(fd, 1)
        if not byte or byte == b'\n': return bytes(data)
        data += byte


def main():
    config = json.loads(read_first_line(0))
    input_fd = os.dup(0)
    output_fd = os.dup(1)
    # QEMU -nographic memiliki stdio sendiri. Pisahkan kanal kontrol JSON.
    null = os.open(os.devnull, os.O_RDWR)
    os.dup2(null, 0); os.dup2(null, 1); os.close(null)
    output = os.fdopen(output_fd, 'w', buffering=1)
    events = queue.Queue(maxsize=10000)
    stopped = threading.Event()

    def emit(kind, **data):
        try:
            events.put_nowait({'type': kind, **data})
        except queue.Full:
            pass

    def writer():
        while not stopped.is_set():
            try:
                output.write(json.dumps(events.get(timeout=0.2)) + '\n')
                output.flush()
            except queue.Empty:
                continue
            except BrokenPipeError:
                os._exit(0)

    threading.Thread(target=writer, daemon=True).start()
    models = C.CDLL(str(ROOT / 'build/models.so'))
    models.model_init.argtypes = [C.c_char_p]
    models.model_frame.restype = C.POINTER(C.c_uint8)
    models.model_frame_version.restype = C.c_ulong
    if not models.model_init(os.fsencode(config['sdcard'])):
        emit('error', message='Kartu SD virtual tidak dapat dibuka')
        time.sleep(0.1); return
    lib = C.CDLL(str(ROOT / 'runtime/libqemu-xtensa.so'))
    lib.qemu_init.argtypes = [C.c_int, C.POINTER(C.c_char_p), C.c_void_p]
    lib.qemu_init.restype = None
    lib.qemu_main_loop.restype = None
    lib.qemu_picsimlab_uart_receive.argtypes = [C.c_int, C.POINTER(C.c_uint8), C.c_int]
    lib.qemu_picsimlab_set_apin.argtypes = [C.c_int, C.c_int]
    lib.qemu_picsimlab_set_pin.argtypes = [C.c_int, C.c_int]
    lib.qemu_picsimlab_get_internals.argtypes = [C.c_int]
    lib.qemu_picsimlab_get_internals.restype = C.c_void_p
    lib.bql_lock_impl.argtypes = [C.c_char_p, C.c_int]
    lib.bql_locked.restype = C.c_bool
    lib.bql_unlock.restype = None

    @contextmanager
    def locked():
        acquire = not lib.bql_locked()
        if acquire: lib.bql_lock_impl(b'eloto-lab', 0)
        try: yield
        finally:
            if acquire: lib.bql_unlock()

    def uart_send(index, data):
        buffer = (C.c_uint8 * len(data)).from_buffer_copy(data)
        with locked(): lib.qemu_picsimlab_uart_receive(index, buffer, len(data))

    def set_adc(pin, millivolts):
        if pin in ADC:
            raw = round(max(0, min(3300, float(millivolts))) * 4095 / 3300)
            lib.qemu_picsimlab_set_apin(ADC[pin], raw)

    uart_buffers = [bytearray(), bytearray(), bytearray()]
    gps_commands = bytearray()
    gps_enabled = True
    gps_power = True
    replies = queue.Queue()

    def gps_answer(command):
        nonlocal gps_power
        command = command.strip().upper()
        if command.startswith('AT+CGNSPWR='):
            gps_power = command.endswith('1')
        if command == 'AT+CGNSPWR?':
            response = f'\r\n+CGNSPWR: {int(gps_power)}\r\n\r\nOK\r\n'
        elif command.startswith('AT+CGNSINF'):
            utc = time.strftime('%Y%m%d%H%M%S', time.gmtime()) + '.000'
            if gps_enabled and gps_power:
                response = f'\r\n+CGNSINF: 1,1,{utc},-6.175392,106.827153,12.500,0.00,0.0,1,,0.9,1.3,0.9,,12,9,,,42,,\r\n\r\nOK\r\n'
            else:
                response = f'\r\n+CGNSINF: {int(gps_power)},0,{utc},,,,0.00,0.0,0,,,,,,8,0,,,24,,\r\n\r\nOK\r\n'
        else:
            response = '\r\nOK\r\n'
        replies.put((2, response.encode()))

    WRITE = C.CFUNCTYPE(None, C.c_int, C.c_int)
    I2C = C.CFUNCTYPE(C.c_int, C.c_uint8, C.c_uint8, C.c_uint16)
    SPI = C.CFUNCTYPE(C.c_uint8, C.c_uint8, C.c_uint16)
    UART = C.CFUNCTYPE(None, C.c_uint8, C.c_uint8)
    RMT = C.CFUNCTYPE(None, C.c_uint8, C.c_uint32, C.c_uint32)
    MATRIX = C.CFUNCTYPE(None, C.c_int, C.c_int)
    BATCH = C.CFUNCTYPE(None, C.c_uint8, C.POINTER(C.c_uint8), C.c_int)

    class Callbacks(C.Structure):
        _fields_ = [('write', WRITE), ('direction', WRITE), ('i2c', I2C), ('spi', SPI),
                    ('uart', UART), ('pinmap', C.c_void_p), ('rmt', RMT),
                    ('matrix', MATRIX), ('batch', BATCH)]

    # Komponen Lab: pin yang dipantau (LED, relay, buzzer, ...) dan sinyal LEDC per pin.
    eloto = config.get('eloto', True)
    levels = [0] * 40
    watched = set((25, 26) if eloto else ())
    pending = {}
    budget = [0.0, time.monotonic()]   # token bucket: ±1500 kejadian GPIO/detik ke UI
    routing = {}

    def push_gpio(pin, value):
        now = time.monotonic()
        budget[0] = min(300.0, budget[0] + (now - budget[1]) * 1500); budget[1] = now
        if budget[0] >= 1:
            budget[0] -= 1; pending.pop(pin, None); emit('gpio', pin=pin, value=value)
        else:
            pending[pin] = value

    @WRITE
    def gpio(slot, value):
        pin = slot - 1
        models.model_gpio(pin, value)
        if 0 <= pin < 40:
            levels[pin] = value & 1
            if pin in watched: push_gpio(pin, value & 1)

    LEDC_FIRST, LEDC_LAST = 71, 86   # LEDC_HS_SIG_OUT0..7, LEDC_LS_SIG_OUT0..7
    ledc_duty = {}

    dirs = [None] * 40

    @WRITE
    def direction(slot, value):
        if 1 <= slot <= 40:
            pin = slot - 1
            if dirs[pin] != value:
                dirs[pin] = value
                if pin in watched: emit('dir', pin=pin, value=value)
            return
        if slot != -1 or value == -1 or (value & 0xF000) != 0x5000: return
        channel, duty = (value >> 8) & 0x0F, float(value & 0xFF)
        try:
            pointer = lib.qemu_picsimlab_get_internals(6)
            if pointer:
                exact = float((C.c_float * 16).from_address(pointer)[channel])
                if 100.0 < exact < 101.0: exact = 100.0
                if 0.0 <= exact <= 100.0: duty = round(exact, 2)
        except (OSError, ValueError):
            pass
        ledc_duty[channel] = duty
        pins = [p for p, signal in routing.items() if signal == LEDC_FIRST + channel]
        emit('ledc', channel=channel, duty=duty, pins=pins)

    @MATRIX
    def matrix(pin, signal):
        models.model_route(pin, signal)
        if 0 <= pin < 40:
            previous = routing.get(pin)
            routing[pin] = signal
            if LEDC_FIRST <= signal <= LEDC_LAST and previous != signal:
                channel = signal - LEDC_FIRST
                emit('ledc', channel=channel, duty=ledc_duty.get(channel, 0.0), pins=[pin])

    @UART
    def uart(index, value):
        if index == 2:
            if value in (10, 13):
                if gps_commands:
                    gps_answer(gps_commands.decode(errors='replace')); gps_commands.clear()
            elif len(gps_commands) < 256:
                gps_commands.append(value)
        elif index == 0:
            uart_buffers[0].append(value)

    pinmap = (C.c_int16 * 41)(40, *range(40))
    callbacks = Callbacks(gpio, direction, I2C(lambda b, a, e: 0xff),
        C.cast(models.model_spi, SPI), uart, C.cast(pinmap, C.c_void_p),
        RMT(lambda c, a, v: None), matrix, C.cast(models.model_spi_batch, BATCH))
    lib.qemu_picsimlab_register_callbacks.argtypes = [C.POINTER(Callbacks)]
    lib.qemu_picsimlab_register_callbacks(C.byref(callbacks))

    session = Path(config['sdcard']).parent
    # eFuse dengan MAC lokal yang valid; ESP-IDF memeriksa CRC8 pabrik saat WiFi dimulai.
    mac = bytes.fromhex('246f285e1001')
    crc = 0
    for byte in mac:
        crc ^= byte
        for _ in range(8): crc = (crc >> 1) ^ 0x8c if crc & 1 else crc >> 1
    words = [0] * 31
    words[1] = mac[5] | mac[4] << 8 | mac[3] << 16 | mac[2] << 24
    words[2] = mac[1] | mac[0] << 8 | crc << 16
    efuse = session / 'efuse.bin'; efuse.write_bytes(struct.pack('<31I', *words))
    # Firmware E-LOTO: waktu guest berbasis instruksi (sudah teruji untuk firmware ini).
    # Sketch proyek baru: waktu host, seperti velxio untuk sketch Arduino.
    timing = ['-icount', 'shift=auto,align=off,sleep=on'] if config.get('eloto', True) else []
    args = ['qemu', '-M', 'esp32-picsimlab', '-nographic', '-L', str(ROOT / 'runtime'), *timing, *WDT_OFF,
        # Jaringan tetap terisolasi; online hanya meneruskan ke server tiruan lokal.
        '-drive', f'file={config["firmware"]},if=mtd,format=raw',
        '-drive', f'file={efuse},if=none,format=raw,id=efuse',
        '-global', 'driver=nvram.esp32.efuse,property=drive,value=efuse',
        '-nic', 'user,model=esp32_wifi,restrict=on,net=192.168.4.0/24' +
        (f',guestfwd=tcp:192.168.4.100:80-tcp:127.0.0.1:{int(config["mock_port"])}' if config.get('mock_port') else '')]
    encoded = [os.fsencode(arg) for arg in args]
    argv = (C.c_char_p * (len(encoded) + 1))(*encoded, None)
    booted = threading.Event()

    def boot():
        emit('system', state='booting', engine='QEMU ESP32 Xtensa LX6')
        lib.qemu_init(len(encoded), argv, None)
        if eloto: set_adc(34, 3300); set_adc(35, config.get('battery_mv', 2220)); set_adc(32, 0)
        booted.set()
        emit('system', state='running', engine='QEMU ESP32 Xtensa LX6')
        lib.qemu_main_loop()
        emit('system', state='stopped')

    threading.Thread(target=boot, daemon=True).start()
    if not booted.wait(30):
        emit('error', message='ESP32 tidak selesai memulai QEMU dalam 30 detik'); time.sleep(0.1); return

    def peripherals():
        from PIL import Image
        previous = -1
        panic_at = None
        cache_reboots = 0
        serial_tail = ''
        while not stopped.wait(0.12):
            with locked():
                serial = bytes(uart_buffers[0]); uart_buffers[0].clear()
                version = models.model_frame_version()
                frame = C.string_at(models.model_frame(), 480 * 320 * 4) if version != previous else None
            if serial:
                text = serial.decode(errors='replace')
                emit('serial', text=text)
                serial_tail = (serial_tail + text)[-4096:]
                # Panic cache saat boot: ESP32 reboot sendiri; matikan proses hanya bila berulang terus.
                cache_panic = 'Cache disabled but cached memory region accessed' in serial_tail
                if cache_panic and 'Rebooting...' in serial_tail:
                    cache_reboots += 1
                    serial_tail = ''
                    if cache_reboots <= 5:
                        emit('serial', text=f'\n[LAB] Panic cache flash saat boot; ESP32 dimulai ulang otomatis ({cache_reboots}/5)\n')
                        continue
                    if panic_at is None:
                        panic_at = time.monotonic()
                        emit('error', message='ESP32 gagal boot berulang (panic cache flash). Klik Mulai ulang.')
                elif panic_at is None and not cache_panic and ('Guru Meditation Error' in serial_tail or 'abort() was called' in serial_tail):
                    panic_at = time.monotonic()
                    emit('error', message='Firmware ESP32 mengalami panic. Periksa Serial Monitor, lalu mulai ulang.')
            if panic_at is not None and time.monotonic() - panic_at > 2:
                os._exit(1)
            if frame:
                image = Image.frombytes('RGBA', (480, 320), frame)
                data = io.BytesIO(); image.save(data, format='PNG')
                emit('frame', data=base64.b64encode(data.getvalue()).decode())
                previous = version
            try:
                while True:
                    index, data = replies.get_nowait(); uart_send(index, data)
            except queue.Empty:
                pass
            # GPIO yang tertahan karena laju kejadian terlalu tinggi: kirim level terakhir.
            for pin in list(pending):
                value = pending.pop(pin, None)
                if value is not None: emit('gpio', pin=pin, value=value)

    threading.Thread(target=peripherals, daemon=True).start()
    for raw in os.fdopen(input_fd):
        try:
            cmd = json.loads(raw)
            if cmd['cmd'] == 'stop': break
            if cmd['cmd'] == 'adc':
                with locked(): set_adc(int(cmd['pin']), float(cmd['mv']))
            elif cmd['cmd'] == 'gps': gps_enabled = bool(cmd['enabled'])
            elif cmd['cmd'] == 'card':
                uid = str(cmd['uid']).upper()
                if len(uid) != 10 or any(c not in '0123456789ABCDEF' for c in uid): continue
                checksum = 0
                for value in bytes.fromhex(uid): checksum ^= value
                uart_send(1, b'\x02' + uid.encode() + f'{checksum:02X}'.encode() + b'\x03')
            elif cmd['cmd'] == 'serial': uart_send(0, str(cmd.get('text', '')).encode() + b'\n')
            elif cmd['cmd'] == 'watch':
                pins = {int(p) for p in cmd.get('pins', []) if 0 <= int(p) < 40}
                watched.clear(); watched.update(pins | ({25, 26} if eloto else set()))
                for pin in sorted(pins):
                    if dirs[pin] is not None: emit('dir', pin=pin, value=dirs[pin])
                    emit('gpio', pin=pin, value=levels[pin])
                for pin, signal in routing.items():
                    if pin in pins and LEDC_FIRST <= signal <= LEDC_LAST:
                        channel = signal - LEDC_FIRST
                        emit('ledc', channel=channel, duty=ledc_duty.get(channel, 0.0), pins=[pin])
            elif cmd['cmd'] == 'pin':
                pin, level = int(cmd['pin']), 1 if cmd.get('level') else 0
                if 0 <= pin < 40:
                    with locked(): lib.qemu_picsimlab_set_pin(pin + 1, level)
            elif cmd['cmd'] == 'uart':
                index = int(cmd.get('index', 2))
                if index in (0, 1, 2): uart_send(index, str(cmd.get('text', '')).encode())
        except (KeyError, ValueError, TypeError) as exc:
            emit('error', message=str(exc))
    stopped.set()
    # Satu proses adalah satu mesin; parent menunggu/menutup proses ini, tanpa inisialisasi ulang QEMU.
    os._exit(0)


if __name__ == '__main__':
    main()
