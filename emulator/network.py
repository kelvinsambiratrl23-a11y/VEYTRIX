"""Server E-LOTO tiruan lokal, hanya untuk jaringan privat mesin QEMU."""
from collections import deque
import csv
from pathlib import Path
from urllib.parse import unquote

from aiohttp import web

GUEST_SERVER = '192.168.4.100'
VIRTUAL_SSID = 'Velxio-GUEST'


def session_config(folder: Path, cells: int, online: bool) -> str:
    """Ganti pengaturan jaringan hanya di image SD sesi, bukan SD contoh."""
    original = folder / 'config.txt'
    text = original.read_text() if original.exists() else f'BATTERY_CELLS={cells}\n'
    # Profil berindeks selalu didahulukan firmware. Kosongkan seluruh profil
    # sebelum menambahkan satu profil virtual agar tidak menuju jaringan asli.
    text += '\n# Pengaturan jaringan E-LOTO Lab untuk sesi ini\n'
    for index in range(1, 6):
        text += f'WIFI_{index}_SSID=\nWIFI_{index}_PASS=\n'
    ssid = VIRTUAL_SSID if online else 'ELOTO-Lab-Offline'
    return text + f'SSID={ssid}\nPASS=\nWIFI_1_SSID={ssid}\nWIFI_1_PASS=\nSERVER_URL=http://{GUEST_SERVER}\n'


class MockServer:
    def __init__(self, folder: Path, emit):
        self.folder = folder
        self.emit = emit
        self.runner = None
        self.requests = deque(maxlen=200)
        self.users = []
        for row in csv.reader((folder / 'users.csv').read_text().splitlines()):
            if len(row) < 5 or len(row[0]) != 10 or any(c not in '0123456789abcdefABCDEF' for c in row[0]):
                continue
            self.users.append({'rfid_uid': row[0].upper(), 'nama': row[1], 'role': row[2] or 'MEKANIK', 'sid': row[4]})

    def user(self, identifier):
        key = str(identifier).strip().upper()
        if not key: return None
        return next((u for u in self.users if key == u['sid'].upper() or
                     key.lstrip('0') == u['rfid_uid'].lstrip('0')), None)

    def photo(self, user):
        if user is None: return None
        folder = (self.folder / 'foto').resolve()
        path = (folder / (user['sid'] + '.jpg')).resolve()
        return path if path.is_relative_to(folder) and path.is_file() and path.stat().st_size <= 60000 else None

    async def start(self):
        app = web.Application(client_max_size=64 * 1024)
        app.router.add_route('*', '/{path:.*}', self.handle)
        self.runner = web.AppRunner(app, keepalive_timeout=3600)
        await self.runner.setup()
        site = web.TCPSite(self.runner, '127.0.0.1', 0)
        await site.start()
        return site._server.sockets[0].getsockname()[1]

    async def close(self):
        if self.runner:
            await self.runner.cleanup()
            self.runner = None

    async def handle(self, request):
        parts = [unquote(p) for p in request.path.strip('/').split('/')]
        method = request.method
        status, body, note = 404, {'success': False, 'message': 'Endpoint tidak dikenal'}, ''
        content_type = 'application/json'
        if len(parts) == 4 and parts[:2] == ['api', 'boxes']:
            box = request.headers.get('X-Device-Id') or parts[2]
            if parts[3] == 'device-handshake' and method == 'GET':
                status, body, note = 200, {'success': True, 'data': {'contract': 'eloto-device-v1', 'id_box': box}}, f'box {box} dikenali'
            elif parts[3] == 'telemetry' and method == 'POST':
                try:
                    payload = await request.json()
                    if not isinstance(payload, dict): raise ValueError('objek JSON diperlukan')
                    status, body = 200, {'success': True, 'message': 'Telemetri diterima'}
                    note = f"event {payload.get('event', '?')} uid {payload.get('uid', '')}"
                except (ValueError, TypeError):
                    status, body = 400, {'success': False, 'message': 'JSON tidak valid'}
        elif parts == ['api', 'users'] and method == 'GET':
            status, body, note = 200, {'success': True, 'data': [{**u, 'has_photo': self.photo(u) is not None} for u in self.users]}, f'{len(self.users)} personel'
        elif parts == ['api', 'users', 'check-card'] and method == 'POST':
            try:
                payload = await request.json()
                if not isinstance(payload, dict): raise ValueError('objek JSON diperlukan')
                user = self.user(payload.get('rfid_uid', ''))
                status = 200 if user else 404
                body = {'success': bool(user), 'is_valid': bool(user)}
                if user: body['data'] = {key: user[key] for key in ('nama', 'sid', 'role')}
                else: body['message'] = 'Kartu tidak terdaftar'
                note = user['nama'] if user else 'kartu tidak terdaftar'
            except (ValueError, TypeError):
                status, body = 400, {'success': False, 'message': 'JSON tidak valid'}
        elif len(parts) == 4 and parts[:3] == ['api', 'users', 'photo'] and method == 'GET':
            path = self.photo(self.user(parts[3]))
            if path:
                status, body, content_type, note = 200, path.read_bytes(), 'image/jpeg', path.name
            else:
                body = {'success': False, 'message': 'Foto tidak ada'}
        elif len(parts) == 4 and parts[:2] == ['api', 'commands']:
            if parts[3] == 'pending' and method == 'GET':
                status, body = 200, {'success': True, 'data': {'pending_cmd': None}}
            elif parts[3] == 'clear' and method == 'PATCH':
                status, body = 200, {'success': True}
        event = {'method': method, 'path': request.path, 'status': status}
        self.requests.append(event)
        await self.emit({'type': 'serial', 'text': f'[SERVER TIRUAN] {method} {request.path} -> {status}' + (f' · {note}' if note else '') + '\n'})
        if isinstance(body, bytes): return web.Response(body=body, status=status, content_type=content_type)
        return web.json_response(body, status=status)
