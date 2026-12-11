"""Kartu FAT16 privat per sesi untuk ESP32 virtual (32 MiB)."""
from pathlib import Path
import struct

SECTOR = 512
SECTORS = 65536
CLUSTER = 2048
FAT_SECTORS = 64
ROOT_SECTOR = 1 + 2 * FAT_SECTORS
DATA_SECTOR = ROOT_SECTOR + 32


def make_image(folder: Path, target: Path, cells: int = 3, network_config: str | None = None):
    image = bytearray(SECTOR * SECTORS)
    image[:3] = b'\xeb\x3c\x90'
    image[3:11] = b'ELOTOLAB'
    struct.pack_into('<HBHBHHBHHHII', image, 11, 512, 4, 1, 2, 512, 0, 0xF8, FAT_SECTORS, 32, 64, 0, SECTORS)
    image[36] = 0x80
    image[38] = 0x29
    image[43:54] = b'ELOTO SD   '
    image[54:62] = b'FAT16   '
    image[510:512] = b'\x55\xaa'
    fat = bytearray(SECTOR * FAT_SECTORS)
    struct.pack_into('<HH', fat, 0, 0xFFF8, 0xFFFF)
    next_cluster = 2

    def allocate(data):
        nonlocal next_cluster
        count = max(1, (len(data) + CLUSTER - 1) // CLUSTER)
        first = next_cluster
        if first + count >= len(fat) // 2:
            raise ValueError('Isi kartu SD melebihi kapasitas 32 MiB')
        for i in range(count):
            cluster = first + i
            struct.pack_into('<H', fat, cluster * 2, cluster + 1 if i + 1 < count else 0xFFFF)
            offset = DATA_SECTOR * SECTOR + (cluster - 2) * CLUSTER
            chunk = data[i * CLUSTER:(i + 1) * CLUSTER]
            image[offset:offset + len(chunk)] = chunk
        next_cluster += count
        return first

    def entry(name, cluster, size, directory=False):
        result = bytearray(32)
        base, _, extension = name.upper().partition('.')
        result[:11] = base[:8].ljust(8).encode('ascii') + extension[:3].ljust(3).encode('ascii')
        result[11] = 0x10 if directory else 0x20
        struct.pack_into('<HI', result, 26, cluster, size)
        return result

    def build_directory(path, parent=0, root=False):
        cluster = 0 if root else allocate(bytes(CLUSTER))
        records = []
        if not root:
            dot = entry('DOT', cluster, 0, True); dot[:11] = b'.          '
            dotdot = entry('DOTDOT', parent, 0, True); dotdot[:11] = b'..         '
            records += [dot, dotdot]
        for child in sorted(path.iterdir()):
            if child.name.startswith('.') or child.name.lower() in ('session.json', 'session.json.bak', 'session.json.tmp'):
                continue
            if child.is_dir():
                records.append(entry(child.name, build_directory(child, cluster), 0, True))
            elif child.is_file():
                data = network_config.encode() if root and child.name.lower() == 'config.txt' and network_config is not None else child.read_bytes()
                records.append(entry(child.name, allocate(data), len(data)))
        if root and not any(p.name.lower() == 'config.txt' for p in path.iterdir()):
            data = (network_config if network_config is not None else f'BATTERY_CELLS={cells}\n').encode()
            records.append(entry('config.txt', allocate(data), len(data)))
        content = b''.join(records)
        capacity = 512 * 32 if root else CLUSTER
        if len(content) + 32 > capacity:
            raise ValueError(f'Terlalu banyak file dalam folder SD: {path.name}')
        offset = ROOT_SECTOR * SECTOR if root else DATA_SECTOR * SECTOR + (cluster - 2) * CLUSTER
        image[offset:offset + len(content)] = content
        return cluster

    build_directory(folder, root=True)
    for offset in (SECTOR, SECTOR * (1 + FAT_SECTORS)):
        image[offset:offset + len(fat)] = fat
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(image)
