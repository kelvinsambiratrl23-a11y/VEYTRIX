// Jalankan sesudah ./sim/build.sh: node --test sim/chips/test/voltage-sensor.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('Chip sensor Wokwi membagi sumber ×5 dan membatasi keluaran ADC', async () => {
  const memory = new WebAssembly.Memory({ initial: 256 });
  let voltage, output, callback, userData, timerInterval;
  const names = [];
  const { instance } = await WebAssembly.instantiate(fs.readFileSync(path.join(__dirname, '../voltage-sensor.chip.wasm')), {
    env: {
      memory,
      pinInit(ptr) {
        const bytes = new Uint8Array(memory.buffer);
        const end = bytes.indexOf(0, ptr);
        names.push(new TextDecoder().decode(bytes.subarray(ptr, end)));
        return names.length - 1;
      },
      attrInitFloat(ptr, initial) { voltage = initial; return 1; },
      attrReadFloat() { return voltage; },
      pinDACWrite(pin, volts) { assert.equal(names[pin], 'OUT'); output = volts; return volts; },
      timerInit(ptr) {
        const data = new DataView(memory.buffer);
        userData = data.getUint32(ptr, true); callback = data.getUint32(ptr + 4, true);
        return 1;
      },
      timerStart(id, micros, repeat) { assert.equal(repeat, 1); timerInterval = micros; },
    },
  });
  instance.exports.chipInit();
  assert.ok(Math.abs(output - 2.22) < 0.0001);
  assert.equal(timerInterval, 100000);
  for (const [source, expected] of [[0, 0], [5, 1], [12.6, 2.52], [-1, 0], [20, 3.1]]) {
    voltage = source;
    instance.exports.__indirect_function_table.get(callback)(userData);
    assert.ok(Math.abs(output - expected) < 0.0001, `sumber ${source} V → ${expected} V`);
  }
});
