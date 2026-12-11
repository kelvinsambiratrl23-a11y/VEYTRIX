import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import AsyncMock, patch
from aiohttp import web

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class LifecycleTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / 'esp.ino').write_text('void setup() {}\nvoid loop() {}\n')
        self.patches = [patch.object(server, name, value) for name, value in {
            'ROOT': self.root, 'PROJECT': self.root,
            'SKETCH': self.root / 'workspace/esp/esp.ino',
            'ARTIFACT': self.root / 'build/firmware/esp.ino.merged.bin',
            'META': self.root / 'build/firmware/build.json',
        }.items()]
        for context in self.patches: context.start()

    def tearDown(self):
        for context in reversed(self.patches): context.stop()
        self.temp.cleanup()

    async def test_draft_does_not_overwrite_final(self):
        original = (self.root / 'esp.ino').read_text()
        server.save_source(original + '// edit\n')
        self.assertEqual((self.root / 'esp.ino').read_text(), original)
        self.assertIn('// edit', server.source())
        with self.assertRaises(web.HTTPBadRequest): server.save_source('')
        self.assertIn('// edit', server.source())

    async def test_changed_source_cannot_run_old_firmware(self):
        server.ARTIFACT.parent.mkdir(parents=True); server.ARTIFACT.write_bytes(b'old firmware')
        lab = server.Lab()
        lab.build = {'sha256': hashlib.sha256(b'older sketch').hexdigest()}
        with self.assertRaises(web.HTTPConflict): await lab.run('')
        self.assertIsNone(lab.worker)

    async def test_compile_failure_invalidates_previous_build(self):
        class Stream:
            async def __aiter__(self): yield b'error: invalid sketch\n'
        class Compiler:
            stdout = Stream()
            async def wait(self): return 1
        server.ARTIFACT.parent.mkdir(parents=True); server.ARTIFACT.write_bytes(b'previous')
        lab = server.Lab(); lab.build = {'sha256': hashlib.sha256(server.source().encode()).hexdigest()}
        server.META.write_text('{}')
        with patch('server.asyncio.create_subprocess_exec', new=AsyncMock(return_value=Compiler())):
            await lab.compile(server.source())
        self.assertIsNone(lab.build)
        self.assertFalse(server.META.exists())
        self.assertFalse(lab.busy)
        with self.assertRaises(web.HTTPConflict): await lab.run('')

    async def test_stop_clears_live_frame(self):
        lab = server.Lab(); lab.running = True; lab.frame = {'type': 'frame', 'data': 'old'}
        await lab.stop()
        self.assertFalse(lab.running)
        self.assertIsNone(lab.frame)

    async def test_workspace_lists_all_headers_as_readonly_references(self):
        headers = self.root / 'sim/firmware'; headers.mkdir(parents=True)
        for name in ('FirmwareSafety.h', 'ServerDefaults.h', 'LowMemoryTlsClient.h'):
            (headers / name).write_text('// ' + name)
        (headers / 'not-a-header.txt').write_text('do not list')
        (self.root / 'sim/sdcard').mkdir()
        (self.root / 'sim/sdcard/users.csv').write_text('0100000001,Supervisor,PENGAWAS,1,SPV01\n')
        (self.root / 'proyek').mkdir()
        (self.root / 'proyek/_daftar.json').write_text('{}')
        response = await server.workspace(None)
        files = json.loads(response.text)['files']
        self.assertEqual(files[0]['name'], 'esp.ino')
        self.assertFalse(files[0]['readonly'])
        self.assertEqual({f['name'] for f in files[1:]}, {p.name for p in headers.glob('*.h')})
        self.assertTrue(all(f['readonly'] for f in files[1:]))
        self.assertEqual(next(f for f in files if f['name'] == 'ServerDefaults.h')['content'], '// ServerDefaults.h')


if __name__ == '__main__': unittest.main()
