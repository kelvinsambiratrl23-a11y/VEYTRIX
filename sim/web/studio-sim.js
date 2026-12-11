// Simulasi alat E-LOTO di Studio Wiring.
// Firmware asli (sim/web/dist/eloto_sim.wasm) berjalan di worker; studio menjadi "alatnya":
//  - Tombol ON/OFF menyalakan/mematikan alat (daya dicek dari kabel baterai -> saklar -> KhursLabs).
//  - Setiap komponen dicek kabelnya terhadap pin yang dipakai firmware; kabel salah = komponen tidak bekerja.
//  - Layar TFT digambar ke foto TFT, keypad & kartu RFID bisa diklik, relay menggerakkan solenoid, buzzer berbunyi.
/* global components, wires, renderAll, svgEl */

const SIM_TFT_SCREEN = { x: 41.5, y: 13.5, w: 379.5, h: 254.5, baseW: 488, baseH: 280 };  // area kaca aktif pada foto
// Tombol modul (pengguna, 2026-11-18): SW1 = kanan, SW2 = atas, SW3 = bawah, SW4 = kiri, SW5 = OK.
// Firmware: KEY_1 kanan, KEY_2 bawah, KEY_3 atas, KEY_4 kiri, KEY_5 OK -> SW2 memberi tegangan pita KEY_3 dan
// SW3 pita KEY_2 (urutan tangga resistor modul: SW1, SW3, SW2, SW4, SW5). Nilai = tengah pita readADKeypadRaw().
const SIM_KEY_LEVEL_MV = [80, 1100, 530, 1670, 2300];  // SW1..SW5
const SIM_KEYPAD_CAPS = [[263, 69], [199, 37], [200.5, 103.6], [135, 70.3], [35.4, 74]];  // SW1..SW5, basis 300x148
const SIM_KEY_NAMES = ['KANAN', 'ATAS', 'BAWAH', 'KIRI', 'OK'];
const SIM_KEY_SHORTCUTS = { ArrowRight: 0, ArrowUp: 1, ArrowDown: 2, ArrowLeft: 3, Enter: 4, ' ': 4 };

const sim = {
  active: false, switchOn: false, usbConnected: false, dcConnected: false, powered: false, worker: null, relay: 0, buzzer: 0, key: -1, card: -1,
  links: { rfid: false, gpsUart: false, gpsAnt: false }, status: {}, problems: [], cards: [],
  nvs: '', files: null, sound: true, gpsSignal: true, sdInserted: true, audio: null, osc: null, gain: null,
  // Mode jaringan alat: Online = WiFi + server tiruan di dalam simulasi (tidak ada data ke server asli); Offline = tanpa WiFi
  online: (() => { try { return localStorage.getItem('eloto-sim-online') !== '0'; } catch (e) { return true; } })(),
};
window.simIsActive = () => sim.active;
window.simVisual = { solenoid: {}, indicatorOn: true };

// ------------------------------------------------------------------ jaringan listrik dari kabel diagram
function simBoardNet(pin) {
  const id = pin.id, label = String(pin.label || '').toUpperCase().trim();
  if (id === 'DC_POS') return 'VIN';
  if (id === 'DC_NEG') return 'GND';
  if (id.startsWith('RELAY_')) return null;
  if (label === 'GND' || id.startsWith('GND')) return 'GND';
  if (label === '5V') return '5V';
  if (label === '3.3V' || label === '3V3') return '3V3';
  const named = { CLK: 6, D0: 7, D1: 8, D2: 9, D3: 10, CMD: 11, RX: 3, TX: 1, VP: 36, VN: 39 };
  if (named[label] !== undefined) return 'G' + named[label];
  let m = /^D(\d+)$/.exec(label);
  if (m) return 'G' + m[1];
  m = /^U(\d+)\//.exec(label);
  if (m) return 'G' + m[1];
  m = /^(\d+)(\/|$)/.exec(label);
  if (m) return 'G' + m[1];
  return null;
}

function simNets(switchOn, relayOn) {
  const parent = new Map();
  const find = (a) => {
    if (!parent.has(a)) parent.set(a, a);
    let r = a;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(a) !== r) { const n = parent.get(a); parent.set(a, r); a = n; }
    return r;
  };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const board = simComp('khurslab');
  if (board) board.pins.forEach((p) => { const n = simBoardNet(p); if (n) union(board.id + ':' + p.id, 'NET:' + n); });
  const charger = simComp('charger');
  if (charger && charger.chargerStyle === 'usb-c-3s') union(charger.id + ':VIN_NEG', charger.id + ':BAT_NEG');
  components.filter((c) => (c.type || c.id) === 'voltage-sensor').forEach((c) => union(c.id + ':VIN_NEG', c.id + ':GND'));
  wires.forEach((w) => union(w.fromComp + ':' + w.fromPin, w.toComp + ':' + w.toPin));
  const sw = simComp('switch');
  if (sw && switchOn) union(sw.id + ':ATAS', sw.id + ':BAWAH');
  if (board) union(board.id + ':RELAY_COM', board.id + (relayOn ? ':RELAY_NO' : ':RELAY_NC'));
  // Dioda meneruskan jalur positif dari A ke K, tanpa menyatukan kedua net.
  // Model ini hanya memeriksa arah jalur; tegangan jatuh dan arus tidak dihitung.
  const forward = new Map();
  components.filter((c) => (c.type || c.id) === 'diode').forEach((c) => {
    const a = find(c.id + ':A'), k = find(c.id + ':K');
    if (!forward.has(a)) forward.set(a, []);
    forward.get(a).push(k);
  });
  const reaches = (source, target) => {
    const end = find(target), pending = [find(source)], seen = new Set();
    for (let i = 0; i < pending.length; i++) {
      const node = pending[i];
      if (node === end) return true;
      if (seen.has(node)) continue;
      seen.add(node);
      pending.push(...(forward.get(node) || []));
    }
    return false;
  };
  return { same: (a, b) => find(a) === find(b), reaches };
}

function simComp(type) { return components.find((c) => (c.type || c.id) === type); }
function simPin(type, pin) { const c = simComp(type); return c ? c.id + ':' + pin : '__tidak_ada__' + type + pin; }

// Model jalur daya: sisi baterai dan keluaran boost tidak dianggap satu net positif.
// Nilai keluaran adalah target diagram, bukan pengukuran tegangan atau jaminan arus perangkat fisik.
function simSupply(nets, problems) {
  const battery = simComp('battery'), charger = simComp('charger');
  const batP = simPin('battery', 'MERAH'), batN = simPin('battery', 'HITAM');
  if (charger && charger.chargerStyle === 'usb-c-3s') {
    const correctPack = battery && battery.batteryStyle === 'liion3s' && Number(battery.seriesCells) === 3 && Number(battery.nominalVoltage) >= 10.8 && Number(battery.nominalVoltage) <= 12.6;
    const correctWiring = nets.same(charger.id + ':BAT_POS', batP) && nets.same(charger.id + ':BAT_NEG', batN);
    const correctConfig = Number(charger.seriesCells) === 3 && Number(charger.chargeVoltage) === 12.6 && Number(charger.inputVoltage) === 5 && charger.chargeProfile === 'CC/CV';
    const joinedInput = nets.same(charger.id + ':VIN_POS', batP) || nets.same(charger.id + ':VIN_POS', charger.id + ':BAT_POS');
    if (!correctPack) problems.push('Charger Type-C 3S memerlukan pack Li-ion 3 sel. Periksa jenis dan jumlah sel baterai.');
    if (!correctWiring) problems.push('Type-C 3S: (+) baterai langsung ke B+ dan (−) baterai ke B−; periksa polaritas kedua kabel.');
    if (!correctConfig) problems.push('Type-C 3S: gunakan input USB 5 V dan charger khusus 3S 12,6 V CC/CV. LX-LCBST 1S tidak cocok.');
    if (joinedInput) problems.push('BAHAYA: input USB 5 V tersambung langsung ke (+) baterai 3S. Pisahkan VIN+ dan B+.');
    problems.push('Type-C 3S: pad pada diagram bersifat skematis; cocokkan modul fisik. Gunakan pack dengan BMS 3S. Simulasi tidak menghitung arus atau tegangan pengisian.');
    return { positive: batP, negative: batN, voltage: Number(battery && battery.nominalVoltage), available: Boolean(correctPack), boosted: false,
      chargeReady: Boolean(correctPack && correctWiring && correctConfig && !joinedInput) };
  }
  if (charger && charger.chargerStyle === 'dc-jack-3s') {
    const correctPack = battery && battery.batteryStyle === 'liion3s' && Number(battery.seriesCells) === 3 && Number(battery.nominalVoltage) >= 10.8 && Number(battery.nominalVoltage) <= 12.6;
    if (!correctPack) problems.push('Charger DC 3S memerlukan pack Li-ion 3 sel; jangan hubungkan ke baterai LiPo 1S.');
    if (charger.chargeProfile !== 'CC/CV' || Number(charger.outputVoltage) !== 12.6) problems.push('Jack DC harus menerima keluaran charger Li-ion 3S 12,6 V CC/CV. Jack DC sendiri tidak mengatur pengisian.');
    if (correctPack) problems.push('Pack 3S: 11,1 V nominal, 12,6 V penuh. Simulasi memeriksa jalur; D3 menurunkan tegangan pengisian. Arus dan tegangan nyata perlu diukur.');
    return { positive: batP, negative: batN, voltage: Number(battery && battery.nominalVoltage), available: Boolean(correctPack), boosted: false };
  }
  if (!charger || charger.chargerStyle !== 'usb-c-boost') {
    return { positive: batP, negative: batN, voltage: Number(battery && battery.nominalVoltage), available: true, boosted: false };
  }
  const positive = charger.id + ':OUT_POS', negative = charger.id + ':OUT_NEG';
  const correctBattery = nets.same(charger.id + ':BAT_POS', batP) && nets.same(charger.id + ':BAT_NEG', batN);
  const oneCell = battery && (Number(battery.seriesCells) || 1) === 1 && !(Number(battery.nominalVoltage) > 4.2);
  const voltage = Number(charger.outputVoltage);
  const validVoltage = Number.isFinite(voltage) && voltage > 0;
  // OUT+ tidak boleh disalurkan kembali ke sel, termasuk melalui dioda pengisian lama.
  const feedsBattery = nets.reaches(positive, batP) || nets.reaches(positive, batN) || nets.same(negative, batP);
  if (!correctBattery) problems.push('Modul USB-C: sambungkan (+) baterai langsung ke B+ dan (−) baterai langsung ke B−.');
  if (!oneCell) problems.push('Charger USB-C ini untuk Li-ion/LiPo 1S; periksa jumlah sel dan tegangan baterai.');
  if (!validVoltage) problems.push('Modul USB-C: tegangan keluaran boost belum ditetapkan pada diagram.');
  if (feedsBattery) problems.push('BAHAYA: keluaran boost menuju baterai. Baterai hanya ke B+/B−; beban hanya ke OUT+/OUT−.');
  if (correctBattery && oneCell && validVoltage && !feedsBattery) {
    problems.push(`Target boost ${voltage.toLocaleString('id-ID')} V pada diagram: setel dan ukur OUT+/OUT− dengan multimeter sebelum memasang beban. Kemampuan arus modul tetap perlu diuji pada beban nyata.`);
  }
  return { positive, negative, voltage, available: correctBattery && oneCell && validVoltage && !feedsBattery, boosted: true };
}

// ------------------------------------------------------------------ evaluasi rangkaian
function simEvaluate() {
  const nets = simNets(sim.switchOn, sim.powered && sim.relay === 1);
  const batP = simPin('battery', 'MERAH'), batN = simPin('battery', 'HITAM');
  const problems = [];
  const st = { tft: 'off', keypadScale: 0, solenoids: {}, indicator: false, relay: false, adc: { 32: 0, 35: 0, 36: 0, 39: 0 } };
  const battery = simComp('battery');
  const supply = simSupply(nets, problems);
  const nominal3S = battery && battery.batteryStyle === 'liion3s' && Number(battery.seriesCells) === 3 && supply.voltage >= 10.8 && supply.voltage <= 12.6;
  const lowVoltageSource = supply.voltage > 0 && supply.voltage < 12 && !nominal3S;
  if (lowVoltageSource && components.some((c) => (c.type || c.id) === 'solenoid')) {
    problems.push(`Catu ${supply.voltage.toLocaleString('id-ID')} V belum menyediakan 12 V untuk solenoid. Rangkaian memerlukan konverter step-up yang sesuai; simulasi board hanya memeriksa sambungan logika.`);
  }
  if (battery && battery.batteryStyle === 'lipo' && simComp('charger') && !supply.boosted) {
    problems.push('LiPo 1S memerlukan charger Li-ion/LiPo 1S dengan batas pengisian 4,2 V dan arus sesuai baterai. Jack DC dan dioda saja bukan pengatur pengisian.');
  }
  const has = (a, net) => nets.same(a, 'NET:' + net);
  const charger = simComp('charger'), indicator = simComp('indicator');
  const usbInput = charger && charger.pins.some((p) => p.id === 'VIN_POS') ? charger.id + ':VIN_POS' : null;
  const usbActive = Boolean(usbInput && sim.usbConnected);
  const dcInput = charger && charger.chargerStyle === 'dc-jack-3s' ? charger.id + ':PLUS' : null;
  const externalInput = usbInput || dcInput;
  const externalActive = usbActive || Boolean(dcInput && sim.dcConnected);
  const externalGround = dcInput ? charger.id + ':MINUS' : charger?.chargerStyle === 'usb-c-3s' ? charger.id + ':VIN_NEG' : supply.negative;
  const directShort = nets.same(batP, batN) || (supply.available && nets.same(supply.positive, supply.negative)) || (externalActive && nets.same(externalInput, externalGround));
  const short = nets.reaches(batP, batN) || (supply.available && nets.reaches(supply.positive, supply.negative)) || (externalActive && nets.reaches(externalInput, externalGround));
  const powered = supply.available && !short && nets.reaches(supply.positive, simPin('khurslab', 'DC_POS')) && nets.same(simPin('khurslab', 'DC_NEG'), supply.negative);
  if (directShort) problems.push('KORSLETING: (+) dan (−) catu daya tersambung langsung.');
  else if (short) problems.push('KORSLETING: jalur (+) ke (−) catu daya melewati dioda. Periksa polaritas A/K; dioda flyback harus K ke (+) solenoid dan A ke (−).');
  if (sim.switchOn && !powered && !short) problems.push(supply.boosted
    ? 'KhursLabs tidak mendapat daya: periksa B+/B− ke baterai, OUT+ ke saklar lalu KHURSLAB (+), dan OUT− ke KHURSLAB (−).'
    : 'KhursLabs tidak mendapat daya: periksa baterai (+) → saklar → KHURSLAB (+) dan baterai (−) → KHURSLAB (−).');
  const indicatorPin = indicator && indicator.indicatorWiring === 'diode-or' ? 'KBL1' : 'KBL2';
  const indicatorPositive = simPin('indicator', indicatorPin);
  st.indicator = !short && nets.same(simPin('indicator', 'KBL3'), supply.negative) &&
    ((supply.available && nets.reaches(supply.positive, indicatorPositive)) || (externalActive && nets.reaches(externalInput, indicatorPositive)));
  if (usbInput && supply.available && nets.reaches(supply.positive, usbInput)) problems.push('D1: arus balik dari boost menuju input USB 5 V. Katoda bergaris harus ke (+) indikator.');
  if (usbActive && !sim.switchOn && nets.reaches(usbInput, simPin('khurslab', 'DC_POS'))) problems.push('D2: input USB memberi daya balik ke alat saat saklar OFF. Katoda bergaris harus ke (+) indikator.');
  if (charger && charger.chargerStyle === 'usb-c-3s') {
    st.chargePath = Boolean(usbActive && supply.chargeReady && !short);
    if (usbActive && !st.chargePath && !short) problems.push('Jalur pengisian Type-C 3S belum sesuai: periksa B+/B−, input 5 V, serta setelan 3S 12,6 V.');
  }
  if (dcInput) {
    st.chargePath = Boolean(sim.dcConnected && !short && nets.reaches(dcInput, batP) && nets.same(externalGround, batN));
    if (nets.reaches(batP, dcInput)) problems.push('D3: baterai memberi arus balik ke jack DC. A harus ke (+) charger dan K bergaris ke (+) baterai.');
    if (sim.dcConnected && !st.chargePath && !short) problems.push('Jalur pengisian DC terputus: periksa D3 dari (+) charger ke (+) baterai dan ground bersama.');
    if (sim.dcConnected && !sim.switchOn && nets.reaches(dcInput, simPin('khurslab', 'DC_POS'))) problems.push('D2: charger DC memberi daya balik ke alat saat saklar OFF. Katoda bergaris harus ke (+) indikator.');
  }
  components.filter((c) => (c.type || c.id) === 'diode').forEach((c) => {
    ['A', 'K'].forEach((pin) => {
      const connected = wires.some((w) => (w.fromComp === c.id && w.fromPin === pin) || (w.toComp === c.id && w.toPin === pin));
      if (!connected) problems.push(`${c.name}: kaki ${pin} belum tersambung.`);
    });
  });
  if ((powered || externalActive) && indicator && !st.indicator) problems.push(`Indikator: periksa jalur (+) ke ${indicatorPin}, arah dioda A ke K, dan KBL3 ke (−) catu daya.`);

  const links = { rfid: false, gpsUart: false, gpsAnt: false };
  if (powered) {
    // Sensor pembagi tegangan: input tetap terpisah dari sinyal ADC (rasio bawaan ×5).
    const sensors = components.filter((c) => (c.type || c.id) === 'voltage-sensor');
    sensors.forEach((c) => {
      const ground = has(c.id + ':GND', 'GND');
      const gpio = Object.keys(st.adc).find((pin) => has(c.id + ':OUT', 'G' + pin));
      const expected = c.sensorRole === 'battery' ? 35 : c.sensorRole === 'charger' ? 32 : null;
      if (!ground) problems.push(`${c.name}: IN− / GND harus ke ground bersama.`);
      if (!gpio || (expected && Number(gpio) !== expected)) problems.push(`${c.name}: OUT harus ke GPIO${expected || ' ADC1 (32/35/36/39)'}.`);
      let volts = 0;
      if (!short && ground) {
        if (nets.reaches(batP, c.id + ':VIN_POS')) volts = Number(battery?.nominalVoltage) || 0;
        if (supply.available && nets.reaches(supply.positive, c.id + ':VIN_POS')) volts = Math.max(volts, supply.voltage || 0);
        if (externalActive && nets.reaches(externalInput, c.id + ':VIN_POS')) {
          volts = Math.max(volts, dcInput ? Number(charger.outputVoltage) : Number(charger.inputVoltage) || 5);
        }
      }
      const source = c.sensorRole === 'battery' ? batP : externalInput;
      if (source && !nets.same(source, c.id + ':VIN_POS')) problems.push(`${c.name}: IN+ harus langsung ke (+) ${c.sensorRole === 'battery' ? 'baterai' : 'input charger sebelum dioda'}.`);
      const ratio = Number(c.dividerRatio) || 5;
      if (gpio) st.adc[gpio] = Math.min(3100, Math.max(0, volts * 1000 / ratio));
    });
    const needGpio = (label, type, pin, gpio) => {
      if (has(simPin(type, pin), 'G' + gpio)) return true;
      problems.push(`${label}: ${pin} harus ke pin ${gpio} KhursLabs (GPIO${gpio}).`);
      return false;
    };
    const power = (label, type, vcc, gnd, allowed) => {
      const v = allowed.find((n) => has(simPin(type, vcc), n));
      const g = has(simPin(type, gnd), 'GND');
      if (!v) problems.push(`${label}: ${vcc} belum ke ${allowed.join(' / ')}.`);
      if (!g) problems.push(`${label}: ${gnd} belum ke GND.`);
      return v && g ? v : null;
    };
    // Layar TFT (pin sesuai User_Setup TFT_eSPI: CS15, DC13, RST33, SDI23, SCK18)
    if (simComp('tft')) {
      const p = power('TFT', 'tft', 'TFT_VCC', 'TFT_GND', ['5V', '3V3']);
      const led = has(simPin('tft', 'TFT_LED'), '5V') || has(simPin('tft', 'TFT_LED'), '3V3');
      if (p && !led) problems.push('TFT: LED (lampu latar) belum ke 5V / 3V3, layar gelap.');
      const data = [needGpio('TFT', 'tft', 'TFT_CS', 15), needGpio('TFT', 'tft', 'TFT_DC', 13),
        needGpio('TFT', 'tft', 'TFT_RESET', 33), needGpio('TFT', 'tft', 'TFT_SDI', 23), needGpio('TFT', 'tft', 'TFT_SCK', 18)].every(Boolean);
      st.tft = !p || !led ? 'dark' : (data ? 'on' : 'white');
    }
    // RFID RDM6300: TX -> GPIO14, butuh 5V dan antena
    if (simComp('rfid')) {
      const p = power('RFID', 'rfid', 'VCC', 'GND', ['5V']);
      const tx = needGpio('RFID', 'rfid', 'TX', 14);
      const a1 = simPin('rfid', 'ANT1'), a2 = simPin('rfid', 'ANT2');
      const b1 = simPin('rfid-antenna', 'ANT1'), b2 = simPin('rfid-antenna', 'ANT2');
      const ant = (nets.same(a1, b1) && nets.same(a2, b2)) || (nets.same(a1, b2) && nets.same(a2, b1));
      if (!ant) problems.push('RFID: antena belum tersambung ke ANT1 & ANT2.');
      links.rfid = !!(p && tx && ant);
    }
    // SIM808: TX -> GPIO16, RX -> GPIO17
    if (simComp('gps')) {
      const p = power('SIM808', 'gps', 'VCC', 'GND', ['5V']);
      const tx = needGpio('SIM808', 'gps', 'TX', 16), rx = needGpio('SIM808', 'gps', 'RX', 17);
      links.gpsUart = !!(p && tx && rx);
      links.gpsAnt = nets.same(simPin('gps', 'GPS_ANT'), simPin('gps-antenna', 'SMA'));
      if (!links.gpsAnt) problems.push('SIM808: antena GPS belum disambung ke GPS ANT (tidak akan dapat posisi).');
    }
    // Keypad AD: OUT -> GPIO34; tegangan keluaran mengikuti VCC
    if (simComp('keypad')) {
      const p = power('Keypad', 'keypad', 'VCC', 'GND', ['3V3', '5V']);
      const out = needGpio('Keypad', 'keypad', 'OUT', 34);
      if (p === '5V') problems.push('Keypad: VCC ke 5V membuat tegangan melebihi batas ADC ESP32 (3,3 V); sebagian tombol salah terbaca.');
      st.keypadScale = p && out ? (p === '5V' ? 5 / 3.3 : 1) : 0;
    }
    // Relay di board (GPIO25) -> solenoid
    st.relay = sim.relay === 1;
    components.filter((c) => (c.type || c.id) === 'solenoid').forEach((c) => {
      const on = !lowVoltageSource && nets.reaches(supply.positive, c.id + ':SOL_POS') && nets.same(c.id + ':SOL_NEG', supply.negative);
      st.solenoids[c.id] = on;
      if (st.relay && !on && !lowVoltageSource) problems.push(`${c.name}: tidak tertarik saat relay aktif (periksa COM ← +12V, NO → (+), (−) → ${supply.boosted ? 'OUT− modul boost' : 'GND baterai'}).`);
    });
  }
  const powerChanged = powered !== sim.powered;
  const sensorsChanged = JSON.stringify(st.adc) !== JSON.stringify(sim.status.adc);
  sim.status = st;
  sim.problems = problems;
  window.simVisual = { solenoid: st.solenoids, indicatorOn: st.indicator };
  if (JSON.stringify(links) !== JSON.stringify(sim.links)) {
    sim.links = links;
    if (sim.worker) sim.worker.postMessage({ type: 'link', links });
  }
  sim.powered = powered;
  if (powerChanged) { if (powered) simPowerOn(); else simPowerOff(); }
  else if (sensorsChanged && sim.worker) sim.worker.postMessage({ type: 'sensors', adc: st.adc });
  simSendKey();
  renderAll();
  simRenderPanel();
}

// ------------------------------------------------------------------ daya & worker
let simScriptsReady = null;
function simLoadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = resolve;
    el.onerror = () => reject(new Error('Gagal memuat ' + src + ' (sudah jalankan ./sim/web/build.sh?)'));
    document.head.appendChild(el);
  });
}
// Cadangan tanpa Worker: firmware dijalankan di thread utama halaman (tetap bergantian dengan klik/tampilan)
async function simMainThreadBackend() {
  if (!simScriptsReady) simScriptsReady = simLoadScript('sim/web/dist/eloto_sim.js').then(() => simLoadScript('sim/web/eloto-runner.js'));
  await simScriptsReady;
  const fake = { onmessage: null };
  const runner = ElotoRunner((msg) => setTimeout(() => fake.onmessage && fake.onmessage({ data: msg }), 0));
  fake.postMessage = (m) => runner.handle(m);
  fake.terminate = () => runner.handle({ type: 'halt' });
  return fake;
}

async function simPowerOn() {
  const token = {};
  sim.powerToken = token;
  const host = document.getElementById('simTftHost');
  host.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 320;
  canvas.style.cssText = 'width:100%;height:100%;display:block';
  host.appendChild(canvas);
  const msg = {
    type: 'start', files: sim.files, nvs: sim.nvs, cards: sim.cards.map((c) => c.uid),
    links: sim.links, sdInserted: sim.sdInserted, gpsSignal: sim.gpsSignal, online: sim.online,
    adc: sim.status.adc, batteryCells: Number(simComp('battery')?.seriesCells) || 3,
  };
  simSerial('\n[SIM] ===== Daya ON: ESP32 boot =====\n');
  try {
    let backend;
    if (/^https?:$/.test(location.protocol) && typeof Worker !== 'undefined' && canvas.transferControlToOffscreen) {
      backend = new Worker('sim/web/eloto-worker.js');
      backend.onerror = (e) => simFail('Worker simulasi error: ' + (e.message || 'tidak diketahui'));
      const offscreen = canvas.transferControlToOffscreen();
      msg.canvas = offscreen;
      backend.onmessage = (e) => simOnWorkerMessage(backend, e.data);
      backend.postMessage(msg, [offscreen]);
    } else {
      backend = await simMainThreadBackend();
      if (sim.powerToken !== token || !sim.powered) { backend.terminate(); return; }
      backend.onmessage = (e) => simOnWorkerMessage(backend, e.data);
      msg.canvas = canvas;
      backend.postMessage(msg);
    }
    if (sim.powerToken !== token || !sim.powered) { backend.terminate(); return; }
    sim.worker = backend;
  } catch (e) {
    simFail(String(e && e.message || e));
  }
}

function simFail(text) {
  simSerial('\n[SIM] GAGAL: ' + text + '\n');
  if (!sim.problems.includes('Simulasi gagal: ' + text)) sim.problems.unshift('Simulasi gagal: ' + text);
  simRenderPanel();
  document.getElementById('statusHint').textContent = 'Simulasi gagal: ' + text;
}

function simPowerOff() {
  const worker = sim.worker;
  sim.worker = null;
  sim.powerToken = null;
  sim.relay = 0;
  simSetBuzzer(0);
  const host = document.getElementById('simTftHost');
  if (host) host.innerHTML = '';
  if (!worker) return;
  let finished = false;
  const finish = () => { if (!finished) { finished = true; worker.terminate(); } };
  // NVS & kartu SD disimpan sesaat sebelum daya putus agar siklus berikutnya melanjutkan isinya
  worker.onmessage = (e) => { if (e.data.type === 'snapshot') { sim.nvs = e.data.nvs; sim.files = e.data.files; finish(); } };
  worker.postMessage({ type: 'snapshot' });
  setTimeout(finish, 500);
  simSerial('\n[SIM] ===== Daya OFF =====\n');
}

function simOnWorkerMessage(worker, m) {
  if (worker !== sim.worker) return;
  if (m.type === 'frame') { const done = simFrameWaiters[m.id]; delete simFrameWaiters[m.id]; if (done) done(m.blob); return; }
  if (m.type === 'serial') simSerial(m.text);
  else if (m.type === 'ready') {
    worker.postMessage({ type: 'sensors', adc: sim.status.adc });
    worker.postMessage({ type: 'link', links: sim.links });
    simSendKey();
  }
  else if (m.type === 'error') simFail(m.text);
  else if (m.type === 'gpio') {
    if (m.pin === 25) { sim.relay = m.value; simEvaluate(); }
    else if (m.pin === 26) simSetBuzzer(m.value);
  }
}

// Gambar layar TFT saat ini untuk Download PNG: { state: 'on'|'white'|'off', dataUrl } atau null bila simulasi tidak jalan
const simFrameWaiters = {};
let simFrameSeq = 0;
window.simCaptureTftFrame = () => new Promise((resolve) => {
  if (!sim.active) { resolve(null); return; }
  const state = sim.powered ? sim.status.tft : 'off';
  if (state !== 'on' || !sim.worker) { resolve({ state, dataUrl: null }); return; }
  const id = ++simFrameSeq;
  const timer = setTimeout(() => { delete simFrameWaiters[id]; resolve({ state, dataUrl: null }); }, 2000);
  simFrameWaiters[id] = (blob) => {
    clearTimeout(timer);
    if (!blob) { resolve({ state, dataUrl: null }); return; }
    const reader = new FileReader();
    reader.onload = () => resolve({ state, dataUrl: reader.result });
    reader.onerror = () => resolve({ state, dataUrl: null });
    reader.readAsDataURL(blob);
  };
  sim.worker.postMessage({ type: 'frame', id });
});

// ------------------------------------------------------------------ masukan: tombol, kartu, saklar
function simSendKey() {
  if (!sim.worker) return;
  const scale = sim.status.keypadScale || 0;
  let mv = 3300;  // tanpa tombol / keypad tidak tersambung = tidak ada tombol
  if (scale && sim.key >= 0) mv = Math.min(3300, SIM_KEY_LEVEL_MV[sim.key] * scale);
  sim.worker.postMessage({ type: 'adc', pin: 34, mv });
}
function simKey(index, down, evt) {
  if (evt) { evt.preventDefault(); evt.stopPropagation(); }
  const next = down ? index : (sim.key === index ? -1 : sim.key);
  if (next === sim.key) return;
  sim.key = next;
  simSendKey();
  simRenderOverlay();
}
function simCard(index, down, evt) {
  if (evt) { evt.preventDefault(); evt.stopPropagation(); }
  const next = down ? index : (sim.card === index ? -1 : sim.card);
  if (next === sim.card) return;
  if (sim.worker) {
    if (sim.card >= 0) sim.worker.postMessage({ type: 'card', index: sim.card, pressed: false });
    if (next >= 0) sim.worker.postMessage({ type: 'card', index: next, pressed: true });
  }
  sim.card = next;
  simRenderOverlay();
}
function simToggleSwitch(evt) {
  if (evt) { evt.preventDefault(); evt.stopPropagation(); }
  sim.switchOn = !sim.switchOn;
  simEvaluate();
}

// ------------------------------------------------------------------ buzzer (suara) & monitor serial
function simSetBuzzer(on) {
  sim.buzzer = on ? 1 : 0;
  if (on && sim.sound) {
    try {
      if (!sim.audio) sim.audio = new (window.AudioContext || window.webkitAudioContext)();
      if (!sim.osc) {
        sim.osc = sim.audio.createOscillator();
        sim.gain = sim.audio.createGain();
        sim.osc.type = 'square';
        sim.osc.frequency.value = 2700;
        sim.gain.gain.value = 0.04;
        sim.osc.connect(sim.gain).connect(sim.audio.destination);
        sim.osc.start();
      }
    } catch (e) { /* audio tidak tersedia */ }
  } else if (sim.osc) {
    try { sim.osc.stop(); } catch (e) { /* sudah berhenti */ }
    sim.osc = null;
  }
  const tag = document.getElementById('simBuzzTag');
  if (tag) tag.style.display = sim.buzzer ? '' : 'none';
}

function simSerial(text) {
  const pre = document.getElementById('simSerial');
  if (!pre) return;
  const atBottom = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 20;
  pre.textContent += text;
  if (pre.textContent.length > 60000) pre.textContent = pre.textContent.slice(-40000);
  if (atBottom) pre.scrollTop = pre.scrollHeight;
}

// ------------------------------------------------------------------ tampilan di kanvas studio
function simCompTransform(c) {
  return `translate(${c.x}, ${c.y}) rotate(${c.rotation || 0}, ${c.w / 2}, ${c.h / 2})`;
}
function escSim(s) { return String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }

window.renderSimLayer = function () {
  const group = document.getElementById('simTftGroup');
  const fo = document.getElementById('simTftFO');
  const host = document.getElementById('simTftHost');
  if (!group) return;
  const tft = simComp('tft');
  if (!sim.active || !tft) {
    group.style.display = 'none';
    document.getElementById('simOverlay').innerHTML = '';
    return;
  }
  group.style.display = '';
  group.setAttribute('transform', simCompTransform(tft));
  fo.setAttribute('x', SIM_TFT_SCREEN.x * tft.w / SIM_TFT_SCREEN.baseW);
  fo.setAttribute('y', SIM_TFT_SCREEN.y * tft.h / SIM_TFT_SCREEN.baseH);
  fo.setAttribute('width', SIM_TFT_SCREEN.w * tft.w / SIM_TFT_SCREEN.baseW);
  fo.setAttribute('height', SIM_TFT_SCREEN.h * tft.h / SIM_TFT_SCREEN.baseH);
  const state = sim.powered ? sim.status.tft : 'off';
  host.style.background = state === 'white' ? '#f4f6f8' : '#050607';
  const canvas = host.querySelector('canvas');
  if (canvas) canvas.style.visibility = state === 'on' ? 'visible' : 'hidden';
  simRenderOverlay();
};

function simRenderOverlay() {
  const layer = document.getElementById('simOverlay');
  if (!layer || !sim.active) return;
  let html = '';
  // Tombol ON/OFF: klik untuk menyalakan/mematikan
  const sw = simComp('switch');
  if (sw) {
    const k = sw.w / 160, r = 31 * k;
    html += `<g transform="${simCompTransform(sw)}" style="cursor:pointer" onpointerdown="simToggleSwitch(event)">
      <title>Klik untuk ${sim.switchOn ? 'MEMATIKAN' : 'MENYALAKAN'} alat</title>
      <circle cx="${80 * k}" cy="${82 * k}" r="${r + 7 * k}" fill="none" stroke="${sim.switchOn ? '#22c55e' : '#71717a'}" stroke-width="${4 * k}" ${sim.switchOn ? 'filter="url(#compShadow)"' : ''}/>
      <circle cx="${80 * k}" cy="${82 * k}" r="${r}" fill="${sim.switchOn ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0)'}"/>
      <rect x="${80 * k - 26}" y="${-30}" width="52" height="18" rx="4" fill="${sim.switchOn ? '#16a34a' : '#3f3f46'}"/>
      <text x="${80 * k}" y="${-17}" text-anchor="middle" fill="#fff" font-family="Inter, sans-serif" font-size="11" font-weight="700">${sim.switchOn ? 'ON' : 'OFF'}</text>
    </g>`;
  }
  // Keypad: 5 tombol bisa ditekan (tahan = tombol ditahan)
  const kp = simComp('keypad');
  if (kp) {
    const sx = kp.w / 300, sy = kp.h / 148;
    html += `<g transform="${simCompTransform(kp)}">`;
    SIM_KEYPAD_CAPS.forEach(([x, y], i) => {
      const pressed = sim.key === i;
      html += `<g style="cursor:pointer" onpointerdown="simKey(${i}, true, event)" onpointerup="simKey(${i}, false, event)" onpointerleave="simKey(${i}, false, event)">
        <title>SW${i + 1} = ${SIM_KEY_NAMES[i]} menurut program</title>
        <circle cx="${x * sx}" cy="${y * sy}" r="${28 * Math.min(sx, sy)}" fill="${pressed ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.001)'}" stroke="${pressed ? '#fde047' : 'none'}" stroke-width="2"/>
      </g>`;
    });
    html += '</g>';
  }
  // Kartu RFID di samping antena (tahan = kartu ditempel)
  const ant = simComp('rfid-antenna') || simComp('rfid');
  if (ant && sim.cards.length) {
    // kolom kartu di kanan antena, melewati kabel sinyal RFID yang memutar di sisi kanan modul
    const x0 = ant.x + ant.w + 70, y0 = ant.y;
    const roleOf = (r) => /PENGAWAS|SPV|SUPERVISOR/i.test(r) ? ['PENGAWAS', '#ef4444'] : /FUEL|BBM/i.test(r) ? ['PETUGAS BBM', '#22c55e'] : ['MEKANIK', '#3b82f6'];
    sim.cards.forEach((c, i) => {
      const held = sim.card === i, y = y0 + i * 30;
      const [roleText, roleColor] = roleOf(c.role || '');
      html += `<g style="cursor:pointer" onpointerdown="simCard(${i}, true, event)" onpointerup="simCard(${i}, false, event)" onpointerleave="simCard(${i}, false, event)">
        <title>Tahan untuk menempel kartu ${escSim(c.uid)} (tombol ${i + 1})</title>
        <rect x="${x0}" y="${y}" width="210" height="24" rx="5" fill="${held ? '#16a34a' : '#f8fafc'}" stroke="${held ? '#bbf7d0' : roleColor}" stroke-width="1.5"/>
        <rect x="${x0 + 6}" y="${y + 6}" width="14" height="12" rx="2" fill="${held ? '#bbf7d0' : roleColor}"/>
        <text x="${x0 + 26}" y="${y + 16}" fill="${held ? '#fff' : '#111827'}" font-family="Inter, sans-serif" font-size="9.5" font-weight="700">${i + 1}. ${escSim(c.name.slice(0, 18))}</text>
        <text x="${x0 + 204}" y="${y + 16}" text-anchor="end" fill="${held ? '#dcfce7' : roleColor}" font-family="Inter, sans-serif" font-size="8.5" font-weight="700">${roleText}</text>
      </g>`;
    });
  }
  // Penanda relay & buzzer di board
  const board = simComp('khurslab');
  if (board) {
    const k = board.w / 465;
    html += `<g transform="${simCompTransform(board)}" pointer-events="none">
      <rect x="${40 * k}" y="${452 * k}" width="${74 * k}" height="${16 * k}" rx="3" fill="${sim.powered && sim.relay ? '#16a34a' : '#3f3f46'}" opacity="0.92"/>
      <text x="${77 * k}" y="${463.5 * k}" text-anchor="middle" fill="#fff" font-family="Inter, sans-serif" font-size="${9 * k}" font-weight="700">RELAY ${sim.powered && sim.relay ? 'ON' : 'OFF'}</text>
      <g id="simBuzzTag" style="display:${sim.buzzer ? '' : 'none'}"><circle cx="${300 * k}" cy="${448 * k}" r="${12 * k}" fill="#facc15"/><text x="${300 * k}" y="${453 * k}" text-anchor="middle" font-size="${14 * k}">♪</text></g>
      <circle cx="${16 * k}" cy="${16 * k}" r="${6 * k}" fill="${sim.powered ? '#22c55e' : '#3f3f46'}"><title>Daya board</title></circle>
    </g>
    <g transform="${simCompTransform(board)}" style="cursor:pointer" onpointerdown="simToggleOnline(event)">
      <title>${sim.online ? 'WiFi NYALA (mode ONLINE) · klik untuk mematikan' : 'WiFi MATI (mode OFFLINE) · klik untuk menyalakan'}</title>
      <g transform="translate(${30 * k}, ${4 * k})">
        <rect width="86" height="26" rx="6" fill="${sim.online ? '#0284c7' : '#3f3f46'}" stroke="#fff" stroke-width="1.2" opacity="0.95"/>
        <g transform="translate(6, 4) scale(0.75)" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" color="#fff">${simWifiPaths(!sim.online)}</g>
        <text x="55" y="17.5" text-anchor="middle" fill="#fff" font-family="Inter, sans-serif" font-size="11" font-weight="800">${sim.online ? 'ONLINE' : 'OFFLINE'}</text>
      </g>
    </g>`;
  }
  layer.innerHTML = html;
}

// ------------------------------------------------------------------ panel simulasi
function simRenderPanel() {
  const st = document.getElementById('simStatus');
  if (!st) return;
  const items = [];
  items.push(`<div class="flex items-center gap-2"><span class="inline-block w-2.5 h-2.5 rounded-full ${sim.powered ? 'bg-emerald-400' : 'bg-neutral-600'}"></span>
    <b>${sim.powered ? 'ALAT MENYALA' : (sim.switchOn ? 'SAKLAR ON, TAPI TIDAK ADA DAYA' : 'ALAT MATI · klik Tombol ON/OFF')}</b></div>`);
  if (simComp('charger')?.pins.some((p) => p.id === 'VIN_POS')) {
    items.push(`<button type="button" class="rounded border border-neutral-600 px-2 py-1 text-[11px]" onclick="simToggleUsb()">USB Type-C 5 V: ${sim.usbConnected ? 'tersambung · klik untuk lepas' : 'terlepas · klik untuk sambung'}</button>`);
    if (simComp('charger').chargerStyle === 'usb-c-3s' && sim.usbConnected) items.push(`<div class="text-[11px] text-neutral-400">Jalur pengisian 3S: ${sim.status.chargePath ? 'tersambung' : 'terputus'}</div>`);
  }
  if (simComp('charger')?.chargerStyle === 'dc-jack-3s') {
    items.push(`<button type="button" class="rounded border border-neutral-600 px-2 py-1 text-[11px]" onclick="simToggleDc()">Charger DC 12,6 V: ${sim.dcConnected ? 'tersambung · klik untuk lepas' : 'terlepas · klik untuk sambung'}</button>`);
    if (sim.dcConnected) items.push(`<div class="text-[11px] text-neutral-400">Jalur pengisian: ${sim.status.chargePath ? 'tersambung' : 'terputus'}</div>`);
  }
  if (sim.powered) {
    const sol = Object.values(sim.status.solenoids || {});
    items.push(`<div class="text-[11px] text-neutral-400">Sensor baterai: ${((sim.status.adc[35] || 0) * 5 / 1000).toFixed(2)} V · Input charger: ${((sim.status.adc[32] || 0) * 5 / 1000).toFixed(2)} V</div>`);
    items.push(`<div class="text-[11px] text-neutral-400">Relay: <b class="${sim.relay ? 'text-emerald-300' : ''}">${sim.relay ? 'ON' : 'OFF'}</b> · Solenoid tertarik: ${sol.filter(Boolean).length}/${sol.length} · RFID: ${sim.links.rfid ? 'siap' : 'tidak bekerja'} · GPS: ${sim.links.gpsUart ? (sim.links.gpsAnt ? 'siap' : 'tanpa antena') : 'tidak bekerja'} · Jaringan: <b class="${sim.online ? 'text-sky-300' : 'text-amber-300'}">${sim.online ? 'ONLINE (server tiruan)' : 'OFFLINE'}</b></div>`);
  }
  if (sim.problems.length) {
    items.push('<div class="mt-1 rounded border border-amber-500/40 bg-amber-500/10 p-1.5 text-[11px] text-amber-200 space-y-0.5">' +
      sim.problems.map((p) => `<div>⚠ ${escSim(p)}</div>`).join('') + '</div>');
  } else if (sim.powered) {
    items.push('<div class="text-[11px] text-emerald-300">✓ Semua sambungan sesuai pin program.</div>');
  }
  st.innerHTML = items.join('');
  simRenderMobileControls();
}
function simToggleUsb() {
  if (!sim.active) return;
  sim.usbConnected = !sim.usbConnected;
  simEvaluate();
}
function simToggleDc() {
  if (!sim.active) return;
  sim.dcConnected = !sim.dcConnected;
  simEvaluate();
}

// ------------------------------------------------------------------ HP: kendali alat di panel (layar TFT langsung, saklar, keypad, kartu)
const simIsMobile = () => window.matchMedia('(max-width: 767px)').matches;
function simRenderMobileControls() {
  const sw = document.getElementById('simMobileSwitch');
  if (!sw) return;
  sw.className = 'flex-1 rounded-lg px-2 py-3 text-sm font-bold text-white ' + (sim.switchOn ? 'bg-emerald-600' : 'bg-neutral-700');
  sw.textContent = sim.switchOn ? '⏻ ON · tekan untuk OFF' : '⏻ OFF · tekan untuk ON';
  const box = document.getElementById('simMobileCards');
  const roleOf = (r) => /PENGAWAS|SPV|SUPERVISOR/i.test(r) ? ['PENGAWAS', '#ef4444'] : /FUEL|BBM/i.test(r) ? ['PETUGAS BBM', '#22c55e'] : ['MEKANIK', '#3b82f6'];
  const key = sim.cards.map((c) => c.uid + c.name).join('|') + '#' + sim.card;
  if (box && box.dataset.key !== key) {
    box.dataset.key = key;
    box.innerHTML = sim.cards.map((c, i) => {
      const [role, color] = roleOf(c.role || '');
      const held = sim.card === i;
      return `<button type="button" class="sim-mcard flex items-center gap-1.5 rounded-md border px-2 py-2 text-left" data-card="${i}"
        style="border-color:${color};background:${held ? '#16a34a' : '#f8fafc'};color:${held ? '#fff' : '#111827'}">
        <span class="h-3 w-3 shrink-0 rounded-sm" style="background:${color}"></span>
        <span class="min-w-0 flex-1"><b class="block truncate text-[11px]">${i + 1}. ${escSim(c.name)}</b><span class="text-[9px] font-bold" style="color:${held ? '#dcfce7' : color}">${role}</span></span>
      </button>`;
    }).join('');
  }
}
// keypad & kartu di panel HP: tekan = ditekan/ditempel, lepas = dilepas
document.addEventListener('pointerdown', (evt) => {
  const k = evt.target.closest && evt.target.closest('.sim-mkey');
  const c = evt.target.closest && evt.target.closest('.sim-mcard');
  if (k) simKey(Number(k.dataset.simkey), true, evt);
  else if (c) simCard(Number(c.dataset.card), true, evt);
});
['pointerup', 'pointercancel'].forEach((type) => document.addEventListener(type, () => {
  if (sim.key >= 0) simKey(sim.key, false);
  if (sim.card >= 0) simCard(sim.card, false);
}));
// layar TFT langsung di panel HP (±3 gambar/detik, hanya saat panel terlihat)
let simMobileBusy = false;
setInterval(() => {
  const img = document.getElementById('simMobileTft');
  const body = document.getElementById('simPanelBody');
  if (!img || !sim.active || !simIsMobile() || (body && body.classList.contains('hidden')) || simMobileBusy) return;
  const state = sim.powered ? sim.status.tft : 'off';
  document.getElementById('simMobileTftBox').style.background = state === 'white' ? '#f4f6f8' : '#050607';
  const note = document.getElementById('simMobileTftNote');
  if (state !== 'on') {
    img.style.visibility = 'hidden';
    note.style.display = '';
    note.textContent = sim.powered ? 'Layar menyala…' : 'Layar mati · tekan ON/OFF';
    return;
  }
  simMobileBusy = true;
  window.simCaptureTftFrame().then((f) => {
    simMobileBusy = false;
    if (f && f.dataUrl) { img.src = f.dataUrl; img.style.visibility = 'visible'; note.style.display = 'none'; }
  }, () => { simMobileBusy = false; });
}, 330);

const SIM_DEFAULT_USERS = '0100000001,PENGAWAS SIMULASI,PENGAWAS,1,SPV01\n0100000002,MEKANIK A SIMULASI,MEKANIK,0,MEK01\n' +
  '0100000003,MEKANIK B SIMULASI,MEKANIK,0,MEK02\n0100000004,PETUGAS BBM SIMULASI,FUELMAN,0,BBM01\n';
function simBase64Bytes(text) {
  const bin = atob(text.replace(/^base64:/, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
// Isi kartu SD simulasi = folder sim/sdcard/ (users.csv + foto/<SID>.jpg yang tampil di TFT saat kartu ditap).
// Lewat http dibaca langsung; lewat file:// (fetch diblokir) memakai salinan sim/web/sdcard-data.js.
async function simLoadCards() {
  try {
    const bundle = window.ELOTO_SDCARD || {};
    let text = bundle['users.csv'] || SIM_DEFAULT_USERS;
    let live = false;
    try {
      const res = await fetch('sim/sdcard/users.csv', { cache: 'no-store' });
      if (res.ok) { text = await res.text(); live = true; }
    } catch (e) { /* file:// */ }
    const rows = text.split(/\r?\n/).map((l) => l.split(',')).filter((f) => f.length >= 3 && /^[0-9A-Fa-f]{10}$/.test(f[0]));
    if (!sim.files) {
      const files = { '/sd/users.csv': new TextEncoder().encode(text) };
      for (const f of rows) {
        const sid = String(f[4] || '').trim().toUpperCase();
        if (!/^[A-Z0-9_-]{1,8}$/.test(sid)) continue;
        let data = null;
        if (live) {
          try {
            const res = await fetch(`sim/sdcard/foto/${sid}.jpg`, { cache: 'no-store' });
            if (res.ok) data = new Uint8Array(await res.arrayBuffer());
          } catch (e) { /* tanpa foto */ }
        }
        if (!data && bundle[`foto/${sid}.jpg`]) data = simBase64Bytes(bundle[`foto/${sid}.jpg`]);
        if (data) files[`/sd/foto/${sid}.jpg`] = data;
      }
      sim.files = files;
    }
    sim.cards = rows.slice(0, 8).map((f) => ({ uid: f[0].toUpperCase(), name: f[1], role: f[2] }));
  } catch (e) {
    sim.cards = [];
  }
}

// ------------------------------------------------------------------ mulai / berhenti mode simulasi
async function simStart() {
  document.getElementById('simPanel').classList.remove('hidden');
  if (!sim.cards.length) await simLoadCards();
  sim.active = true;
  sim.switchOn = false;
  selectedCompId = null;  // sembunyikan tombol hapus & pegangan skala selama simulasi
  selectedWireId = null;
  document.body.classList.add('sim-running');
  document.getElementById('simPanel').classList.remove('hidden');
  document.getElementById('simRunBtn').innerHTML = '■ Stop Simulasi';
  document.getElementById('statusHint').textContent = 'Mode simulasi: klik Tombol ON/OFF untuk menyalakan alat. Keypad & kartu bisa diklik.';
  simEvaluate();
}
function simStop() {
  sim.switchOn = false;
  sim.usbConnected = false;
  sim.dcConnected = false;
  if (sim.powered) { sim.powered = false; simPowerOff(); }
  sim.active = false;
  sim.key = -1;
  sim.card = -1;
  window.simVisual = { solenoid: {}, indicatorOn: true };
  document.body.classList.remove('sim-running');
  document.getElementById('simPanel').classList.add('hidden');
  document.getElementById('simRunBtn').innerHTML = '▶ Jalankan Alat';
  document.getElementById('statusHint').textContent = 'Simulasi dihentikan. Diagram bisa diedit lagi.';
  renderAll();
}
window.simToggleRun = () => {
  try {
    const result = sim.active ? simStop() : simStart();
    if (result && result.catch) result.catch((e) => simFail(String(e && e.message || e)));
  } catch (e) {
    simFail(String(e && e.message || e));
  }
};
window.simResetMemory = () => {
  sim.nvs = '';
  sim.files = null;
  simLoadCards().then(() => simSerial('\n[SIM] Memori alat (NVS & kartu SD) dikembalikan ke awal. Berlaku saat alat dinyalakan berikutnya.\n'));
};
window.simSetOption = (name, value) => {
  sim[name] = value;
  if (name === 'gpsSignal' && sim.worker) sim.worker.postMessage({ type: 'gpsSignal', on: value });
  if (name === 'sound' && !value) simSetBuzzer(0);
  if (name === 'sdInserted') simSerial(`\n[SIM] Kartu SD ${value ? 'dipasang' : 'dicabut'} (berlaku saat alat dinyalakan berikutnya).\n`);
  if (name === 'online') {
    if (sim.worker) sim.worker.postMessage({ type: 'online', on: value });
    try { localStorage.setItem('eloto-sim-online', value ? '1' : '0'); } catch (e) { /* abaikan */ }
    simSerial(value
      ? '\n[SIM] Mode jaringan: ONLINE · WiFi tersambung ke server tiruan di browser (data tidak dikirim ke server asli).\n'
      : '\n[SIM] Mode jaringan: OFFLINE · WiFi tidak ditemukan, alat memakai alur MODE OFFLINE.\n');
    simRenderPanel();
    simRenderNetButtons();
    simRenderOverlay();
  }
};

// ------------------------------------------------------------------ logo WiFi: nyala = mode ONLINE, mati = mode OFFLINE
function simWifiPaths(off) {
  return '<path d="M2.5 8.5a14 14 0 0 1 19 0"/><path d="M5.5 12a9.5 9.5 0 0 1 13 0"/><path d="M8.6 15.4a5 5 0 0 1 6.8 0"/>' +
    '<circle cx="12" cy="19" r="1.4" fill="currentColor" stroke="none"/>' + (off ? '<path d="M3.5 3.5l17 17" stroke-width="2.6"/>' : '');
}
function simWifiIcon(off, size) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">${simWifiPaths(off)}</svg>`;
}
window.simToggleOnline = (evt) => {
  if (evt) { evt.preventDefault(); evt.stopPropagation(); }
  window.simSetOption('online', !sim.online);
};
function simRenderNetButtons() {
  const title = sim.online
    ? 'WiFi NYALA = mode ONLINE: alat tersambung ke server tiruan di browser (cek kartu, telemetri, foto). Klik untuk mematikan WiFi (mode OFFLINE).'
    : 'WiFi MATI = mode OFFLINE: alat tanpa jaringan (MODE OFFLINE). Klik untuk menyalakan WiFi (mode ONLINE).';
  const top = document.getElementById('simWifiBtn');
  if (top) {
    top.className = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shadow transition ' +
      (sim.online ? 'bg-sky-600 hover:bg-sky-500 text-white' : 'bg-neutral-700 hover:bg-neutral-600 text-neutral-300');
    top.innerHTML = `${simWifiIcon(!sim.online, 16)}<span>${sim.online ? 'ONLINE' : 'OFFLINE'}</span>`;
    top.title = title;
    top.setAttribute('aria-pressed', sim.online ? 'true' : 'false');
  }
  const panel = document.getElementById('simWifiPanelBtn');
  if (panel) {
    panel.className = 'flex items-center gap-1 rounded px-2 py-0.5 font-bold ' +
      (sim.online ? 'bg-sky-600 text-white hover:bg-sky-500' : 'bg-neutral-700 text-neutral-300 hover:bg-neutral-600');
    panel.innerHTML = `${simWifiIcon(!sim.online, 13)}<span>WiFi ${sim.online ? 'ON · ONLINE' : 'OFF · OFFLINE'}</span>`;
    panel.title = title;
    panel.setAttribute('aria-pressed', sim.online ? 'true' : 'false');
  }
}
simRenderNetButtons();
function alertSim(text) { document.getElementById('statusHint').textContent = text; }

// Keyboard selama simulasi: panah/Enter/Spasi = keypad, 1-8 = kartu (ditangkap lebih dulu dari pintasan editor)
window.addEventListener('keydown', (evt) => {
  if (!sim.active || (evt.target && /INPUT|TEXTAREA|SELECT/.test(evt.target.tagName))) return;
  if (SIM_KEY_SHORTCUTS[evt.key] !== undefined) {
    evt.preventDefault(); evt.stopImmediatePropagation();
    if (!evt.repeat) simKey(SIM_KEY_SHORTCUTS[evt.key], true);
  } else if (/^[1-8]$/.test(evt.key) && Number(evt.key) <= sim.cards.length) {
    evt.preventDefault(); evt.stopImmediatePropagation();
    if (!evt.repeat) simCard(Number(evt.key) - 1, true);
  } else if (['Delete', 'Backspace', 'f', 'F'].includes(evt.key) || (evt.ctrlKey && evt.key.toLowerCase() === 'z')) {
    evt.stopImmediatePropagation();  // edit dikunci selama simulasi
  }
}, true);
window.addEventListener('keyup', (evt) => {
  if (!sim.active) return;
  if (SIM_KEY_SHORTCUTS[evt.key] !== undefined) { evt.preventDefault(); evt.stopImmediatePropagation(); simKey(SIM_KEY_SHORTCUTS[evt.key], false); }
  else if (/^[1-8]$/.test(evt.key)) { evt.stopImmediatePropagation(); simCard(Number(evt.key) - 1, false); }
}, true);

// ------------------------------------------------------------------ panel: bisa digeser & dikecilkan (posisi diingat)
window.simTogglePanelBody = (evt) => {
  if (evt) evt.stopPropagation();
  const body = document.getElementById('simPanelBody');
  const collapsed = !body.classList.contains('hidden');
  body.classList.toggle('hidden', collapsed);
  document.getElementById('simPanelToggle').textContent = collapsed ? '+' : '–';
  try { localStorage.setItem('eloto-sim-panel-collapsed', collapsed ? '1' : '0'); } catch (e) { /* abaikan */ }
};
(function setupSimPanelDrag() {
  const panel = document.getElementById('simPanel');
  const header = document.getElementById('simPanelHeader');
  if (!panel || !header) return;
  const place = (left, top) => {
    const parent = panel.offsetParent || document.body;
    const maxLeft = Math.max(0, parent.clientWidth - panel.offsetWidth);
    const maxTop = Math.max(0, parent.clientHeight - 40);
    panel.style.left = Math.min(Math.max(0, left), maxLeft) + 'px';
    panel.style.top = Math.min(Math.max(0, top), maxTop) + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
  };
  try {
    const saved = JSON.parse(localStorage.getItem('eloto-sim-panel-pos') || 'null');
    if (saved) requestAnimationFrame(() => place(saved.left, saved.top));
    if (localStorage.getItem('eloto-sim-panel-collapsed') === '1') {
      document.getElementById('simPanelBody').classList.add('hidden');
      document.getElementById('simPanelToggle').textContent = '+';
    }
  } catch (e) { /* abaikan */ }
  header.addEventListener('pointerdown', (evt) => {
    if (evt.target.closest('button') || simIsMobile()) return;  // di HP panel tetap di bawah layar
    evt.preventDefault();
    const startX = evt.clientX, startY = evt.clientY;
    const startLeft = panel.offsetLeft, startTop = panel.offsetTop;
    const move = (e) => place(startLeft + e.clientX - startX, startTop + e.clientY - startY);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      try { localStorage.setItem('eloto-sim-panel-pos', JSON.stringify({ left: panel.offsetLeft, top: panel.offsetTop })); } catch (e) { /* abaikan */ }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
})();
