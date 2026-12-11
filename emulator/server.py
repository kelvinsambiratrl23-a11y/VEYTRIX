#!/usr/bin/env python3
"""E-LOTO Lab: editor lokal, compiler Arduino, dan proses ESP32 QEMU."""
import asyncio
from collections import deque
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import sys
from aiohttp import web, WSMsgType
from sd_image import make_image
from network import MockServer, session_config

ROOT = Path(__file__).resolve().parent
PROJECT = ROOT.parent
PORT = int(os.environ.get('ELOTO_LAB_PORT', '8801'))
CLI = os.environ.get('ARDUINO_CLI') or shutil.which('arduino-cli') or str(Path.home() / 'Applications/squashfs-root/resources/app/lib/backend/resources/arduino-cli')
ELOTO_SKETCH = ROOT / 'workspace/esp/esp.ino'
DEFAULT_PROJECT = 'e-loto-type-c-3s-baterai-biru'
# Kode awal proyek baru (seperti proyek baru di velxio: berkedip LED GPIO2).
BLANK_SKETCH = '''// Proyek baru E-LOTO Lab · ESP32
// Tambahkan komponen dengan tombol "+ Komponen", sambungkan kabel, lalu Compile dan Jalankan.

void setup() {
  Serial.begin(115200);
  pinMode(2, OUTPUT);
  Serial.println("Halo dari ESP32!");
}

void loop() {
  digitalWrite(2, HIGH);
  delay(500);
  digitalWrite(2, LOW);
  delay(500);
}
'''


def valid_id(project_id):
    if not isinstance(project_id, str) or not re.fullmatch(r'[a-z0-9-]{0,40}', project_id):
        raise web.HTTPBadRequest(text='ID proyek tidak valid')
    return project_id


def read_project(project_id):
    valid_id(project_id)
    path = PROJECT / 'proyek' / (project_id + '.json') if project_id else PROJECT / 'eloto-proyek.json'
    if not path.is_file(): raise web.HTTPNotFound(text='Proyek tidak ditemukan')
    return json.loads(path.read_text())


def project_index():
    try:
        data = json.loads((PROJECT / 'proyek/_daftar.json').read_text())
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


class Sketch:
    """Kode milik proyek. Proyek E-LOTO berbagi esp.ino; proyek baru (sketch: own) punya sketch.ino sendiri."""
    def __init__(self, project_id):
        valid_id(project_id)
        entry = project_index().get(project_id, {}) if project_id else {}
        self.own = isinstance(entry, dict) and entry.get('sketch') == 'own'
        if self.own:
            self.key, self.name = project_id, 'sketch.ino'
            self.path = ROOT / 'workspace/proyek' / project_id / 'sketch' / 'sketch.ino'
            self.build_dir = ROOT / 'build/proyek' / project_id
        else:
            self.key, self.name = 'eloto', 'esp.ino'
            self.path = ELOTO_SKETCH
            self.build_dir = ROOT / 'build/firmware'
        self.artifact = self.build_dir / (self.name + '.merged.bin')
        self.meta = self.build_dir / 'build.json'

    def source(self):
        if self.path.exists(): return self.path.read_text()
        source = PROJECT / 'esp.ino'
        return source.read_text() if not self.own and source.is_file() else BLANK_SKETCH

    def save(self, text):
        if not isinstance(text, str) or not text.strip() or len(text.encode()) > 1024 * 1024:
            raise web.HTTPBadRequest(text='Sketch kosong atau melebihi 1 MiB')
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix('.tmp'); temporary.write_text(text); temporary.replace(self.path)

    def build_info(self):
        if not self.meta.exists() or not self.artifact.exists(): return None
        try: return json.loads(self.meta.read_text())
        except ValueError: return None


class Lab:
    def __init__(self):
        self.clients = set()
        self.history = deque(maxlen=400)
        self.worker = None
        self.compiler = None
        self.busy = False
        self.running = False
        self.project_id = DEFAULT_PROJECT
        self.frame = None
        self.online = False
        self.mock = None
        self.command_lock = asyncio.Lock()
        self.lifecycle_lock = asyncio.Lock()
        self.tasks = set()

    def task(self, coroutine):
        task = asyncio.create_task(coroutine); self.tasks.add(task); task.add_done_callback(self.tasks.discard)
        return task

    async def emit(self, event):
        if event['type'] in ('serial', 'compile', 'error'): self.history.append(event)
        if event['type'] == 'frame': self.frame = event
        for client in tuple(self.clients):
            try: await client.send_json(event)
            except (ConnectionError, RuntimeError): self.clients.discard(client)

    @property
    def build(self):
        return Sketch(self.project_id).build_info()

    async def status(self):
        await self.emit({'type': 'status', 'busy': self.busy, 'running': self.running,
                         'build': self.build, 'project': self.project_id, 'online': self.online})

    async def compile(self, text, project_id):
        sketch = Sketch(project_id)
        self.busy = True
        await self.stop()
        self.project_id = project_id
        sketch.meta.unlink(missing_ok=True)
        await self.status()
        try:
            sketch.save(text)
            if not sketch.own:
                headers = ROOT / 'workspace/ELOTO_TA'; headers.mkdir(parents=True, exist_ok=True)
                original = Path(os.environ.get('ELOTO_HEADERS', str(Path.home() / 'Documents/ELOTO ESP/ELOTO_TA')))
                for header in (PROJECT / 'sim/firmware').glob('*.h'):
                    shutil.copy2(original / header.name if (original / header.name).exists() else header, headers / header.name)
            sketch.build_dir.mkdir(parents=True, exist_ok=True)
            command = [CLI, 'compile', '--fqbn', 'esp32:esp32:esp32:PartitionScheme=huge_app,FlashMode=dio',
                       '--output-dir', str(sketch.build_dir), str(sketch.path.parent)]
            await self.emit({'type': 'compile', 'text': f'Membangun {sketch.name} untuk ESP32 · Flash DIO · Huge APP\n'})
            self.compiler = await asyncio.create_subprocess_exec(*command, stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT, start_new_session=True)
            async for line in self.compiler.stdout:
                await self.emit({'type': 'compile', 'text': line.decode(errors='replace')})
            result = await self.compiler.wait()
            if result or not sketch.artifact.exists():
                await self.emit({'type': 'compile_done', 'ok': False})
                return
            build = {'sha256': hashlib.sha256(text.encode()).hexdigest(), 'project': project_id,
                     'flash_bytes': sketch.artifact.stat().st_size, 'engine': 'QEMU ESP32', 'name': sketch.name}
            sketch.meta.write_text(json.dumps(build, indent=2))
            await self.emit({'type': 'compile', 'text': 'Compile berhasil. Firmware siap dijalankan.\n'})
            await self.emit({'type': 'compile_done', 'ok': True, 'build': build})
        except (OSError, ValueError) as error:
            await self.emit({'type': 'error', 'message': str(error)})
            await self.emit({'type': 'compile_done', 'ok': False})
        finally:
            self.busy = False; self.compiler = None
            await self.status()

    async def run(self, project_id):
        async with self.lifecycle_lock:
            await self._run(project_id)

    async def set_network(self, online):
        if type(online) is not bool: raise web.HTTPBadRequest(text='Mode jaringan tidak valid')
        async with self.lifecycle_lock:
            if self.busy: raise web.HTTPConflict(text='Tunggu compile selesai')
            if self.online == online: return
            previous = self.online
            self.online = online
            try:
                if self.running: await self._run(self.project_id)
                else: await self.status()
            except Exception:
                self.online = previous
                await self.status()
                raise

    async def _run(self, project_id):
        if self.busy: raise web.HTTPConflict(text='Compile masih berlangsung')
        sketch = Sketch(project_id)
        build = sketch.build_info()
        if not build: raise web.HTTPConflict(text='Compile sketch terlebih dahulu')
        if hashlib.sha256(sketch.source().encode()).hexdigest() != build['sha256']:
            raise web.HTTPConflict(text='Kode berubah. Compile ulang sebelum menjalankan')
        project = read_project(project_id)
        await self._stop()
        self.history = deque((event for event in self.history if event['type'] == 'compile'), maxlen=400)
        await self.emit({'type': 'session'})
        self.project_id = project_id
        self.frame = None
        session = ROOT / 'build/session'; session.mkdir(parents=True, exist_ok=True)
        # Firmware build tidak pernah dimutasi oleh NVS/flash dari guest.
        shutil.copy2(sketch.artifact, session / 'flash.bin')
        # Proyek baru boleh tanpa baterai E-LOTO.
        battery = next((c for c in project['components'] if (c.get('type') or c.get('id')) == 'battery'), None) or {}
        cells = int(battery.get('seriesCells', 3))
        sd_folder = PROJECT / 'sim/sdcard'
        make_image(sd_folder, session / 'sd.img', cells, session_config(sd_folder, cells, self.online))
        mock_port = None
        try:
            if self.online:
                self.mock = MockServer(sd_folder, self.emit)
                mock_port = await self.mock.start()
            self.worker = await asyncio.create_subprocess_exec(sys.executable, str(ROOT / 'qemu_worker.py'),
                stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                limit=2 * 1024 * 1024, start_new_session=True)
        except Exception:
            await self._stop()
            raise
        worker = self.worker
        config = {'firmware': str(session / 'flash.bin'), 'sdcard': str(session / 'sd.img'),
                  'battery_mv': round(float(battery.get('nominalVoltage', 11.1)) * 200), 'mock_port': mock_port,
                  'eloto': not sketch.own}
        worker.stdin.write((json.dumps(config) + '\n').encode()); await worker.stdin.drain()
        self.running = True
        await self.emit({'type': 'serial', 'text': '[LAB] Mode ONLINE · server tiruan lokal\n' if self.online else '[LAB] Mode OFFLINE · tanpa koneksi WiFi\n'})
        await self.status()
        self.task(self.read_worker(worker)); self.task(self.read_errors(worker))

    async def read_worker(self, worker):
        async for line in worker.stdout:
            if self.worker is not worker: continue
            try:
                event = json.loads(line)
                await self.emit(event)
            except (ValueError, UnicodeDecodeError):
                pass
        await worker.wait()
        if self.worker is worker:
            self.running = False; self.worker = None
            if worker.returncode:
                await self.emit({'type': 'error', 'message': f'Proses ESP32 berhenti (kode {worker.returncode}). Lihat Serial Monitor.'})
            await self.status()

    async def read_errors(self, worker):
        async for line in worker.stderr:
            if self.worker is not worker: continue
            text = line.decode(errors='replace')
            if text.strip() and 'Adding SPI flash' not in text:
                await self.emit({'type': 'serial', 'text': '[QEMU] ' + text})

    async def stop(self):
        async with self.lifecycle_lock:
            await self._stop()

    async def _stop(self):
        worker = self.worker
        self.worker = None; self.running = False
        self.frame = None
        if worker and worker.returncode is None:
            try:
                worker.stdin.write(b'{"cmd":"stop"}\n'); await worker.stdin.drain()
                await asyncio.wait_for(worker.wait(), 2)
            except (TimeoutError, BrokenPipeError, ConnectionResetError):
                if worker.returncode is None: worker.kill(); await worker.wait()
        if self.mock:
            await self.mock.close(); self.mock = None

    async def command(self, value):
        worker = self.worker
        if worker is None or worker.returncode is not None: return
        async with self.command_lock:
            worker.stdin.write((json.dumps(value) + '\n').encode())
            await worker.stdin.drain()


lab = Lab()


@web.middleware
async def local_only(request, handler):
    if request.host.split(':')[0] not in ('localhost', '127.0.0.1'):
        raise web.HTTPForbidden(text='E-LOTO Lab hanya tersedia di localhost')
    origin = request.headers.get('Origin')
    if origin and origin not in (f'http://127.0.0.1:{PORT}', f'http://localhost:{PORT}'):
        raise web.HTTPForbidden(text='Origin tidak diizinkan')
    try:
        response = await handler(request)
        response.headers['Cache-Control'] = 'no-store'
        return response
    except web.HTTPException:
        raise
    except (OSError, ValueError, KeyError) as error:
        return web.json_response({'error': str(error)}, status=400)


async def workspace(request):
    project_id = request.query.get('project', lab.project_id)
    index = project_index()
    if project_id and project_id not in index: project_id = DEFAULT_PROJECT if DEFAULT_PROJECT in index else ''
    sketch = Sketch(project_id)
    if not lab.running and not lab.busy: lab.project_id = project_id
    files = [{'name': sketch.name, 'language': 'cpp', 'content': sketch.source(), 'readonly': False}]
    if not sketch.own:
        for header in sorted((PROJECT / 'sim/firmware').glob('*.h')):
            files.append({'name': header.name, 'language': 'cpp', 'content': header.read_text(), 'readonly': True})
    projects = [{'id': '', 'name': 'E-LOTO · LiPo 1S + Boost', 'own': False}]
    projects += [{'id': key, 'name': value['name'], 'own': value.get('sketch') == 'own'} for key, value in index.items()]
    cards = []
    users = PROJECT / 'sim/sdcard/users.csv'
    for line in (users.read_text().splitlines() if users.is_file() else []):
        row = line.split(',')
        if len(row) >= 3 and re.fullmatch('[0-9A-Fa-f]{10}', row[0]): cards.append({'uid': row[0], 'name': row[1], 'role': row[2]})
    board = index.get(project_id, {}).get('board') if sketch.own else None
    return web.json_response({'files': files, 'projects': projects, 'cards': cards, 'own': sketch.own, 'board': board,
        'project': project_id, 'build': sketch.build_info(), 'running': lab.running, 'busy': lab.busy, 'online': lab.online,
        'runningProject': lab.project_id if lab.running else None})


async def action(request):
    data = await request.json()
    name = request.match_info['action']
    project_id = valid_id(data.get('project', lab.project_id))
    if name == 'save':
        if lab.busy: raise web.HTTPConflict(text='Tunggu compile selesai')
        Sketch(project_id).save(data['source']); return web.json_response({'ok': True})
    if name == 'compile':
        if lab.busy: raise web.HTTPConflict(text='Compile masih berlangsung')
        text = data['source']; Sketch(project_id).save(text)
        lab.busy = True
        lab.task(lab.compile(text, project_id))
    elif name == 'run': await lab.run(data.get('project', DEFAULT_PROJECT))
    elif name == 'stop': await lab.stop(); await lab.status()
    elif name == 'network': await lab.set_network(data.get('online'))
    elif name == 'input':
        cmd = data.get('cmd')
        if cmd not in ('adc', 'card', 'gps', 'serial', 'pin', 'watch', 'parts', 'uart'): raise web.HTTPBadRequest(text='Input tidak dikenal')
        await lab.command(data)
    else: raise web.HTTPNotFound()
    return web.json_response({'ok': True})


async def websocket(request):
    socket = web.WebSocketResponse(heartbeat=25)
    await socket.prepare(request); lab.clients.add(socket)
    await socket.send_json({'type': 'status', 'busy': lab.busy, 'running': lab.running, 'build': lab.build, 'project': lab.project_id, 'online': lab.online})
    for event in list(lab.history): await socket.send_json(event)
    if lab.frame: await socket.send_json(lab.frame)
    try:
        async for message in socket:
            if message.type == WSMsgType.ERROR: break
    finally: lab.clients.discard(socket)
    return socket


async def legacy_project(request):
    project_id = request.query.get('id', '')
    if request.method == 'GET': return web.json_response(read_project(project_id))
    data = await request.json()
    if not isinstance(data.get('components'), list) or not isinstance(data.get('wires'), list):
        raise web.HTTPBadRequest(text='Format rangkaian tidak valid')
    read_project(project_id)
    sys.path.insert(0, str(PROJECT))
    import studio_server
    studio_server.write_project(project_id, data)
    return web.json_response({'ok': True})


async def studio_file(request):
    relative = request.match_info['path']
    allowed = relative == 'wiring.html' or relative.startswith(('assets/', 'sim/web/', 'sim/sdcard/'))
    path = (PROJECT / relative).resolve()
    if not allowed or not path.is_relative_to(PROJECT) or not path.is_file(): raise web.HTTPNotFound()
    if relative == 'wiring.html':
        text = path.read_text().replace('location.port === "8800" || STUDIO_CLOUD', 'true')
        text = text.replace('<script src="https://cdn.tailwindcss.com"></script>', '<link rel="stylesheet" href="/studio-tailwind.css">')
        text = re.sub(r'<link[^>]+href="https://fonts\.googleapis\.com/[^>]+>', '', text)
        # Katalog komponen (Wokwi MIT + gambar Lab) dan engine dimuat sebelum embed.js.
        text = text.replace('</body>', '<script src="/wokwi/wokwi-elements.bundle.min.js"></script><script src="/parts/catalog.js"></script>'
                            '<script src="/parts/engine.js"></script><script src="/embed.js"></script></body>')
        return web.Response(text=text, content_type='text/html')
    return web.FileResponse(path)


async def create_project(request):
    """Proyek baru: rangkaian kosong (atau salinan) + kode sendiri (sketch.ino)."""
    data = await request.json()
    name = str(data.get('name') or '').strip()[:60]
    if not name: raise web.HTTPBadRequest(text='Nama proyek wajib diisi')
    template = data.get('template', 'kosong')
    if template not in ('kosong', 'salin'): raise web.HTTPBadRequest(text='Template tidak dikenal')
    board = data.get('board') if data.get('board') in ('esp32-devkit-v1', 'khurslab-shield', 'khurslab', 'none') else 'esp32-devkit-v1'
    sys.path.insert(0, str(PROJECT))
    import studio_server
    if template == 'salin':
        base = read_project(valid_id(str(data.get('from') or '')))
        payload = {'components': base.get('components', []), 'wires': base.get('wires', [])}
        # Firmware E-LOTO butuh header khusus; salinan proyek sendiri mulai dari contoh berkedip.
        origin = Sketch(str(data.get('from') or ''))
        source_text = origin.source() if origin.own else BLANK_SKETCH
    else:
        payload = {'components': [], 'wires': []}
        source_text = BLANK_SKETCH
    from datetime import datetime, timezone
    payload['savedAt'] = datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
    with studio_server.INDEX_LOCK:
        index = studio_server.read_index()
        project_id = studio_server.slug_for(name, index)
        payload['projectName'] = name
        studio_server.write_project(project_id, payload)
        index[project_id] = {'name': name, 'createdAt': payload['savedAt'], 'sketch': 'own', 'board': board}
        studio_server.write_index(index)
    Sketch(project_id).save(source_text)
    return web.json_response({'ok': True, 'id': project_id, 'name': name, 'board': board if template == 'kosong' else None})


async def project_list(request):
    index = project_index()
    return web.json_response({'ok': True, 'projects': [{'id': '', 'name': 'E-LOTO (utama)', 'utama': True}] + [{'id': key, 'name': value['name']} for key,value in index.items()]})


async def cleanup(app):
    await lab.stop()
    if lab.compiler and lab.compiler.returncode is None:
        os.killpg(lab.compiler.pid, signal.SIGTERM)
        await lab.compiler.wait()
    for task in tuple(lab.tasks): task.cancel()


async def shutdown(app):
    for client in tuple(lab.clients):
        await client.close(code=1001, message=b'E-LOTO Lab stopped')


def create_app():
    app = web.Application(middlewares=[local_only], client_max_size=2 * 1024 * 1024)
    app.router.add_get('/api/workspace', workspace)
    app.router.add_post('/api/{action:save|compile|run|stop|input|network}', action)
    app.router.add_get('/api/events', websocket)
    app.router.add_route('*', '/api/project', legacy_project)
    app.router.add_get('/api/projects', project_list)
    app.router.add_post('/api/projects/new', create_project)
    app.router.add_static('/parts/', ROOT / 'parts', show_index=False)
    app.router.add_static('/wokwi/', ROOT / 'node_modules/@wokwi/elements/dist', show_index=False)
    app.router.add_get('/studio/{path:.*}', studio_file)
    app.router.add_static('/monaco/', ROOT / 'node_modules/monaco-editor/min', show_index=False)
    for name in ('app.js', 'app.css', 'embed.js', 'studio-tailwind.css'):
        app.router.add_get('/' + name, lambda request, name=name: web.FileResponse(ROOT / name))
    app.router.add_get('/', lambda request: web.FileResponse(ROOT / 'index.html'))
    app.on_cleanup.append(cleanup)
    app.on_shutdown.append(shutdown)
    return app


if __name__ == '__main__':
    print(f'E-LOTO Lab: http://127.0.0.1:{PORT}', flush=True)
    web.run_app(create_app(), host='127.0.0.1', port=PORT, print=None)
