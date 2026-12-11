#!/usr/bin/env python3
"""Server lokal Studio Wiring E-LOTO.

- Menyajikan wiring.html (dan folder assets/) di http://127.0.0.1:8800/wiring.html
- Menyimpan proyek (komponen + kabel) ke eloto-proyek.json di folder ini lewat /api/project,
  sehingga semua browser yang membuka studio (Chrome, browser di VS Code, file://) memakai data
  yang sama dan saling memperbarui.
- Multi-proyek: proyek tambahan di folder proyek/<id>.json (daftar di proyek/_daftar.json),
  dibuka lewat wiring.html?proyek=<id>; /api/project?id=<id> dan /api/projects (daftar/buat/ganti nama/hapus).
  Proyek utama (tanpa id) tetap eloto-proyek.json.

Jalankan:  python3 studio_server.py      (atau ./buka-studio.sh)
Hanya mendengarkan di 127.0.0.1 (tidak bisa diakses dari komputer lain).
"""
import json
import os
import re
import shutil
import sys
import threading
import time
from functools import partial
from urllib.parse import parse_qs, urlparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
PROJECT_FILE = os.path.join(ROOT, "eloto-proyek.json")
BACKUP_DIR = os.path.join(ROOT, ".eloto-backup")  # setiap versi lama disimpan di sini
BACKUP_KEEP = 100
PORT = int(os.environ.get("ELOTO_STUDIO_PORT", "8800"))
MAX_BYTES = 32 * 1024 * 1024  # foto komponen custom (base64) bisa besar
API_PATH = "/api/project"
PROJECTS_PATH = "/api/projects"
PROJECTS_DIR = os.path.join(ROOT, "proyek")              # proyek tambahan: proyek/<id>.json
PROJECTS_INDEX = os.path.join(PROJECTS_DIR, "_daftar.json")
MAIN_NAME = "E-LOTO (utama)"
ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
INDEX_LOCK = threading.Lock()
# file:// mengirim Origin "null"; selain itu hanya halaman dari server ini sendiri.
ALLOWED_ORIGINS = {"null", "file://", f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"}


def stamp_now():
    return time.strftime("%Y%m%d-%H%M%S") + "-%03d" % (int(time.time() * 1000) % 1000)


def backup_previous_version(project_id=""):
    """Simpan versi sebelum ditimpa; hanya BACKUP_KEEP versi terakhir yang dipertahankan."""
    folder = BACKUP_DIR if not project_id else os.path.join(BACKUP_DIR, "proyek-" + project_id)
    os.makedirs(folder, exist_ok=True)
    shutil.copy2(project_path(project_id), os.path.join(folder, f"eloto-proyek-{stamp_now()}.json"))
    versions = sorted(name for name in os.listdir(folder) if name.startswith("eloto-proyek-"))
    for name in versions[:-BACKUP_KEEP]:
        os.remove(os.path.join(folder, name))


def project_path(project_id):
    return PROJECT_FILE if not project_id else os.path.join(PROJECTS_DIR, project_id + ".json")


def read_index():
    try:
        with open(PROJECTS_INDEX, encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def write_index(index):
    os.makedirs(PROJECTS_DIR, exist_ok=True)
    temporary = PROJECTS_INDEX + ".tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(index, handle, ensure_ascii=False, indent=2)
    os.replace(temporary, PROJECTS_INDEX)


def slug_for(name, index):
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:32].strip("-") or "proyek"
    if base == "utama":
        base = "proyek-utama"
    candidate, n = base, 2
    while candidate in index:
        candidate, n = f"{base}-{n}", n + 1
    return candidate


def write_project(project_id, data):
    path = project_path(project_id)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    temporary = path + ".tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
        handle.flush()
        os.fsync(handle.fileno())
    if os.path.exists(path):
        backup_previous_version(project_id)
    os.replace(temporary, path)


def is_project_data(data):
    return isinstance(data, dict) and isinstance(data.get("components"), list) and isinstance(data.get("wires"), list)


class StudioHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _origin_allowed(self):
        origin = self.headers.get("Origin")
        return origin is None or origin in ALLOWED_ORIGINS

    def _send_cors(self):
        origin = self.headers.get("Origin")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def _send_json(self, code, payload):
        body = payload if isinstance(payload, bytes) else json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self._send_cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _is_api(self):
        return self.path.split("?", 1)[0] == API_PATH

    def _is_projects(self):
        return self.path.split("?", 1)[0] == PROJECTS_PATH

    def _query_id(self):
        """id proyek dari ?id=...; "" = proyek utama; None = id tidak valid / tidak terdaftar."""
        value = (parse_qs(urlparse(self.path).query).get("id") or [""])[0].strip().lower()
        if not value:
            return ""
        if not ID_PATTERN.match(value) or value not in read_index():
            return None
        return value

    def _read_json_body(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BYTES:
            self._send_json(413, {"ok": False, "error": "ukuran data tidak valid"})
            return None
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(400, {"ok": False, "error": "JSON tidak valid"})
            return None

    def do_OPTIONS(self):
        if not (self._is_api() or self._is_projects()) or not self._origin_allowed():
            self.send_error(403)
            return
        self.send_response(204)
        self._send_cors()
        self.send_header("Access-Control-Allow-Methods", "GET, PUT, POST, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self):
        if self._is_projects():
            if not self._origin_allowed():
                self.send_error(403)
                return
            index = read_index()
            items = [{"id": "", "name": MAIN_NAME, "utama": True}] + [
                {"id": key, "name": value.get("name", key), "createdAt": value.get("createdAt")}
                for key, value in sorted(index.items(), key=lambda kv: kv[1].get("createdAt") or "")]
            self._send_json(200, {"ok": True, "projects": items})
            return
        if not self._is_api():
            super().do_GET()
            return
        if not self._origin_allowed():
            self.send_error(403)
            return
        project_id = self._query_id()
        if project_id is None:
            self._send_json(404, {"ok": False, "error": "proyek tidak ditemukan"})
            return
        path = project_path(project_id)
        if not os.path.exists(path):
            self.send_response(204)
            self._send_cors()
            self.end_headers()
            return
        with open(path, "rb") as handle:
            self._send_json(200, handle.read())

    def do_POST(self):
        """Buat proyek baru: {name, data}. Mengembalikan id untuk ?proyek=<id>."""
        if not self._is_projects() or not self._origin_allowed():
            self.send_error(403)
            return
        body = self._read_json_body()
        if body is None:
            return
        name = str(body.get("name") or "").strip()[:60]
        data = body.get("data")
        if not name or not is_project_data(data):
            self._send_json(400, {"ok": False, "error": "nama atau data proyek tidak valid"})
            return
        with INDEX_LOCK:
            index = read_index()
            project_id = slug_for(name, index)
            data["projectName"] = name
            write_project(project_id, data)
            index[project_id] = {"name": name, "createdAt": time.strftime("%Y-%m-%dT%H:%M:%S")}
            write_index(index)
        self.log_message("proyek baru: %s (%s)", project_id, name)
        self._send_json(200, {"ok": True, "id": project_id, "name": name})

    def do_PATCH(self):
        """Ganti nama proyek tambahan: {id, name}."""
        if not self._is_projects() or not self._origin_allowed():
            self.send_error(403)
            return
        body = self._read_json_body()
        if body is None:
            return
        project_id = str(body.get("id") or "")
        name = str(body.get("name") or "").strip()[:60]
        with INDEX_LOCK:
            index = read_index()
            if project_id not in index or not name:
                self._send_json(400, {"ok": False, "error": "proyek atau nama tidak valid"})
                return
            index[project_id]["name"] = name
            write_index(index)
        self._send_json(200, {"ok": True, "id": project_id, "name": name})

    def do_DELETE(self):
        """Hapus proyek tambahan: file dipindah ke .eloto-backup/terhapus/ (bisa dipulihkan manual)."""
        if not self._is_projects() or not self._origin_allowed():
            self.send_error(403)
            return
        project_id = self._query_id()
        if not project_id:
            self._send_json(400, {"ok": False, "error": "proyek utama tidak bisa dihapus"})
            return
        with INDEX_LOCK:
            index = read_index()
            path = project_path(project_id)
            if os.path.exists(path):
                trash = os.path.join(BACKUP_DIR, "terhapus")
                os.makedirs(trash, exist_ok=True)
                shutil.move(path, os.path.join(trash, f"{project_id}-{stamp_now()}.json"))
            index.pop(project_id, None)
            write_index(index)
        self.log_message("proyek dihapus (disimpan di .eloto-backup/terhapus): %s", project_id)
        self._send_json(200, {"ok": True})

    def do_PUT(self):
        if not self._is_api():
            self.send_error(404)
            return
        if not self._origin_allowed():
            self.send_error(403)
            return
        project_id = self._query_id()
        if project_id is None:
            # proyek terhapus/tidak terdaftar: jangan dibuat ulang diam-diam oleh tab lama
            self._send_json(404, {"ok": False, "error": "proyek tidak ditemukan"})
            return
        data = self._read_json_body()
        if data is None:
            return
        if not is_project_data(data):
            self._send_json(400, {"ok": False, "error": "bukan data proyek wiring"})
            return
        write_project(project_id, data)
        self.log_message("proyek%s disimpan: %d komponen, %d kabel",
                         " " + project_id if project_id else "", len(data["components"]), len(data["wires"]))
        self._send_json(200, {"ok": True, "savedAt": data.get("savedAt")})

    def log_request(self, code="-", size="-"):
        # GET berkala (sinkron tiap 2 detik) tidak dicatat; hanya galat.
        try:
            failed = int(code) >= 400
        except (TypeError, ValueError):
            failed = False
        if failed:
            super().log_request(code, size)

    def log_message(self, fmt, *args):
        sys.stderr.write("[studio] %s\n" % (fmt % args))


def main():
    handler = partial(StudioHandler, directory=ROOT)
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    except OSError as error:
        print(f"Port {PORT} sudah dipakai ({error}). Server studio mungkin sudah berjalan.")
        sys.exit(1)
    print(f"Studio Wiring E-LOTO: http://127.0.0.1:{PORT}/wiring.html")
    print(f"Proyek disimpan ke: {PROJECT_FILE}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
