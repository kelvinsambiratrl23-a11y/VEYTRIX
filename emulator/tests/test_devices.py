import ctypes
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from sd_image import make_image


class DeviceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        folder = Path(cls.temp.name)
        cls.card = folder / 'card.img'
        make_image(ROOT.parent / 'sim/sdcard', cls.card)
        lib = folder / 'models.so'
        subprocess.run(['gcc', '-shared', '-fPIC', '-O2', '-std=c11', '-w', str(ROOT / 'models.c'), '-o', str(lib)], check=True)
        cls.models = ctypes.CDLL(str(lib))
        cls.models.model_init.argtypes = [ctypes.c_char_p]
        cls.models.model_spi.argtypes = [ctypes.c_uint8, ctypes.c_uint16]
        cls.models.model_spi.restype = ctypes.c_uint8
        cls.models.model_frame.restype = ctypes.POINTER(ctypes.c_uint8)
        assert cls.models.model_init(str(cls.card).encode())

    @classmethod
    def tearDownClass(cls): cls.temp.cleanup()

    def byte(self, value=255): return self.models.model_spi(1, value << 8)

    def cmd(self, number, argument=0):
        self.models.model_gpio(5, 1); self.models.model_gpio(15, 1)
        self.models.model_gpio(5, 0)
        for value in [0x40 | number, *argument.to_bytes(4, 'big'), 0x95]: self.byte(value)
        for _ in range(10):
            value = self.byte()
            if value != 255: return value
        self.fail(f'Kartu tidak menjawab CMD{number}')

    def test_sd_init_and_read_boot_sector(self):
        self.assertEqual(self.cmd(0), 1)
        self.assertEqual(self.cmd(8), 1)
        self.assertEqual(bytes(self.byte() for _ in range(4)), bytes([0, 0, 1, 0xaa]))
        self.assertEqual(self.cmd(55), 1)
        self.assertEqual(self.cmd(41, 0x40000000), 0)
        self.assertEqual(self.cmd(58), 0)
        self.assertEqual(self.byte() & 0x40, 0x40)
        self.assertEqual(self.cmd(17, 0), 0)
        self.assertEqual(self.byte(), 0xfe)
        boot = bytes(self.byte() for _ in range(512))
        self.assertEqual(boot[510:512], b'\x55\xaa')
        self.assertEqual(boot[54:62], b'FAT16   ')

    def test_sd_write_roundtrip(self):
        payload = bytes(i % 256 for i in range(512))
        self.assertEqual(self.cmd(24, 123), 0)
        self.byte(0xfe)
        for value in payload: self.byte(value)
        self.byte(); self.byte()
        self.assertEqual(self.byte() & 0x1f, 5)
        self.assertEqual(self.cmd(17, 123), 0)
        self.assertEqual(self.byte(), 0xfe)
        self.assertEqual(bytes(self.byte() for _ in range(512)), payload)

    def test_tft_pixel_and_chip_select(self):
        self.models.model_gpio(5, 1); self.models.model_gpio(15, 0)
        def command(number, data):
            self.models.model_gpio(13, 0); self.byte(number)
            self.models.model_gpio(13, 1)
            for value in data: self.byte(value)
        command(0x36, [0x20]); command(0x2a, [0, 0, 1, 223]); command(0x2b, [0, 0, 1, 63])
        command(0x2c, [255, 0, 0]); self.models.model_gpio(15, 1)
        frame = ctypes.string_at(self.models.model_frame(), 480 * 320 * 4)
        self.assertEqual(frame[:4], bytes([255, 0, 0, 255]))
        self.byte(255)
        self.assertEqual(ctypes.string_at(self.models.model_frame(), 4), frame[:4])


class FatImageTests(unittest.TestCase):
    def test_files_and_cell_configuration(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp); sd = folder / 'sd'; sd.mkdir()
            (sd / 'users.csv').write_bytes(b'0100000001,PENGAWAS,PENGAWAS,1,SPV01\n')
            card = folder / 'card.img'; make_image(sd, card, cells=1)
            image = card.read_bytes()
            self.assertEqual(len(image), 32 * 1024 * 1024)
            root = (1 + 2 * 64) * 512
            entries = [image[root + i * 32:root + (i + 1) * 32] for i in range(2)]
            self.assertEqual({entry[:11] for entry in entries}, {b'USERS   CSV', b'CONFIG  TXT'})
            entry = next(e for e in entries if e[:11] == b'CONFIG  TXT')
            cluster, size = struct.unpack_from('<HI', entry, 26)
            offset = (1 + 2 * 64 + 32) * 512 + (cluster - 2) * 2048
            self.assertEqual(image[offset:offset + size], b'BATTERY_CELLS=1\n')


if __name__ == '__main__': unittest.main()
