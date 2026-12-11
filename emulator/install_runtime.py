#!/usr/bin/env python3
"""Pasang runtime QEMU dari layer OCI publik Velxio yang dipatok SHA-256."""
import hashlib
import io
import json
from pathlib import Path
import tarfile
import urllib.request

ROOT = Path(__file__).resolve().parent
REPOSITORY = 'davidmonterocrespo24/velxio'
IMAGE = 'sha256:e188ec928fbc92f7130787fb56bd75001aa901c7449e9d74b1010863627fdfbc'
LAYER = 'sha256:0b9710888b45e38a3caae637090623c75563bbd23c4a2b5b78e9e478f27e85e0'
FILES = {
    'libqemu-xtensa.so': '36a7720d318a237a4852599c3263d7dd8b5705d9a126801087d6a42a33e88114',
    'esp32-v3-rom.bin': '9115bbcd03da9f54d3baca5ad94d588a43da54ed332347137ba3dc9010df258b',
    'esp32-v3-rom-app.bin': '6d3240e7cdb1ec9c1d683515e0a8578e9fb8ece3e7736cb9a996512c656e8442',
}


def valid(path, digest):
    return path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == digest


def main():
    runtime = ROOT / 'runtime'; runtime.mkdir(exist_ok=True)
    if not all(valid(runtime / name, digest) for name, digest in FILES.items()):
        print('Mengunduh runtime ESP32 QEMU (~31 MB)…', flush=True)
        url = f'https://ghcr.io/token?scope=repository:{REPOSITORY}:pull&service=ghcr.io'
        with urllib.request.urlopen(url, timeout=30) as response:
            token = json.load(response)['token']
        request = urllib.request.Request(f'https://ghcr.io/v2/{REPOSITORY}/blobs/{LAYER}', headers={'Authorization': 'Bearer ' + token})
        with urllib.request.urlopen(request, timeout=120) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != LAYER.split(':')[1]:
            raise SystemExit('Checksum layer runtime tidak cocok')
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
            for member in archive:
                name = Path(member.name).name
                if member.isfile() and name in FILES:
                    payload = archive.extractfile(member).read()
                    if hashlib.sha256(payload).hexdigest() != FILES[name]:
                        raise SystemExit(f'Checksum tidak cocok: {name}')
                    (runtime / name).write_bytes(payload)
    if not all(valid(runtime / name, digest) for name, digest in FILES.items()):
        raise SystemExit('Runtime belum lengkap')
    (runtime / 'provenance.json').write_text(json.dumps({
        'source': f'ghcr.io/{REPOSITORY}@{IMAGE}', 'layer': LAYER, 'files': FILES,
        'engine_license': 'GPL-2.0',
        'source_reference': 'https://github.com/davidmonterocrespo24/velxio/blob/master/docs/BUILD-QEMU.md',
    }, indent=2) + '\n')
    print('Runtime ESP32 QEMU terverifikasi.')


if __name__ == '__main__': main()
