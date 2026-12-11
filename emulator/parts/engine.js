// E-LOTO Lab · engine komponen di dalam kanvas Studio (iframe).
// - Menambah komponen katalog Lab (LabParts) ke kanvas sebagai komponen Studio biasa.
// - Membangun jaringan listrik dari kabel, lalu menghidupkan komponen mengikuti pin ESP32 di QEMU.
// Model tahap 1: tingkat saklar + pembagi resistor (bukan simulasi analog penuh). Batasannya:
// arus tidak dihitung, op-amp = pembanding, kapasitor = terbuka, induktor = hubung singkat.
(() => {
  'use strict';
  if (!window.LabParts) return;
  const SCALE = LabParts.PART_SCALE;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const send = (type, payload = {}) => parent.postMessage({ elotoLab: true, type, ...payload }, location.origin);
  const S = {
    running: false, gpio: new Array(40).fill(0), dir: new Array(40).fill(null), pwm: new Map(), ledcPins: new Map(),
    parts: new Map(),       // compId -> keadaan interaktif (ditekan, nilai potensio, sensor, dll.)
    live: new Map(),        // compId -> { tag, holder, el }
    visual: new Map(),      // compId -> level pin untuk overlay komponen logika
    sent: new Map(), adcSent: new Map(), watch: '', problems: '', closures: [], scheduled: false,
    mounts: [], snap: null,   // DevKit yang terpasang di shield; petunjuk kunci saat diseret
  };
  const MMPX_ = 3.78;
  const HIGH = 3.3;
  const partOf = (c) => (c && c.labPart ? LabParts.get(c.labPart) : null);
  const state = (c) => { let s = S.parts.get(c.id); if (!s) { s = {}; S.parts.set(c.id, s); } return s; };
  const round1 = (v) => Math.round(v * 10) / 10;

  // ------------------------------------------------------------ menambah komponen
  function labelSide(pin, p) {
    const d = { down: p.h - pin.y, up: pin.y, left: pin.x, right: p.w - pin.x };
    const m = Math.min(d.down, d.up, d.left, d.right);
    return m === d.down ? 'down' : m === d.up ? 'up' : m === d.left ? 'left' : 'right';
  }
  async function addPart(partId) {
    await LabParts.ready;
    const p = LabParts.get(partId);
    if (!p) throw new Error('Komponen tidak dikenal: ' + partId);
    const w = round1(p.w * SCALE), h = round1(p.h * SCALE);
    pushUndoSnapshot();
    const where = findComponentPlacement({ w, h }, 1350, 260);
    const many = p.pins.length > 60 || p.hideLabels;   // label pin sudah tercetak di gambar
    const comp = {
      id: makeComponentId('lab'), type: 'lab-' + p.id, labPart: p.id, name: p.name, category: p.category,
      x: where.x, y: where.y, w, h, rotation: 0, imageData: LabParts.toDataUrl(p.svg), rawImageData: null, wokwiTexture: false,
      labProps: { ...(p.props || {}), ...(p.attrs || {}) },
      pins: p.pins.map((pin) => ({ id: pin.id, label: pin.label, rx: round1(pin.x * SCALE), ry: round1(pin.y * SCALE),
        labelSide: labelSide(pin, p), ...(many ? { hideLabel: true } : {}) })),
    };
    components.push(comp);
    selectedCompId = comp.id; selectedWireId = null;
    renderAll();
    return comp.id;
  }

  // ------------------------------------------------------------ peta pin board ESP32
  const DEVKIT_NAMES = { TX0: 1, RX0: 3, TX2: 17, RX2: 16, VP: 36, VN: 39 };
  function boardNet(c, pin) {
    const type = c.type || c.id;
    // DC+ shield KhursLabs = masukan regulator (6–24 V), bukan pin VIN 5 V ESP32 → jaring sendiri, tidak dipaksa 5 V.
    if (type === 'khurslab' && pin.id === 'DC_POS') return 'DCIN';
    if (type === 'khurslab' || type === 'esp32-devkit-v1') return simBoardNet(pin);
    const p = partOf(c);
    if (!p || p.sim !== 'mcu-esp32') return null;
    if (p.nets) return p.nets[pin.id] ?? null;
    const id = pin.id.toUpperCase();
    if (id.startsWith('GND')) return 'GND';
    if (id === 'VIN' || id === '3V3') return id;
    const m = /^D(\d+)$/.exec(id);
    if (m) return 'G' + m[1];
    return DEVKIT_NAMES[id] !== undefined ? 'G' + DEVKIT_NAMES[id] : null;
  }
  const isBoard = (c) => ['khurslab', 'esp32-devkit-v1'].includes(c.type || c.id) || partOf(c)?.sim === 'mcu-esp32';

  // ------------------------------------------------------------ union-find
  function makeUF() {
    const parent = new Map();
    const find = (a) => {
      if (!parent.has(a)) parent.set(a, a);
      let r = a;
      while (parent.get(r) !== r) r = parent.get(r);
      while (parent.get(a) !== r) { const n = parent.get(a); parent.set(a, r); a = n; }
      return r;
    };
    return { find, union: (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); }, parent };
  }
  const key = (c, pin) => c.id + ':' + pin;

  // Sambungan dalam komponen yang selalu ada / bergantung keadaan saklar.
  function staticLinks(c, p, link) {
    if (p.internal) p.internal.forEach((group) => group.slice(1).forEach((pin) => link(key(c, group[0]), key(c, pin))));
    const byBase = new Map();
    c.pins.forEach((pin) => {
      const base = pin.id.replace(/\.\d+$/, '');
      if (byBase.has(base)) link(key(c, byBase.get(base)), key(c, pin.id)); else byBase.set(base, pin.id);
    });
    if (p.sim === 'button') { link(key(c, '1.l'), key(c, '1.r')); link(key(c, '2.l'), key(c, '2.r')); }
    if (p.sim === 'inductor') link(key(c, '1'), key(c, '2'));
  }
  function switchLinks(c, p, link) {
    const s = state(c);
    if (p.sim === 'button' && s.pressed) link(key(c, '1.l'), key(c, '2.l'));
    else if (p.sim === 'latch-switch' && s.on) link(key(c, 'ATAS'), key(c, 'BAWAH'));
    else if (p.sim === 'slide-switch') link(key(c, '2'), key(c, s.value ? '3' : '1'));
    else if (p.sim === 'dip-switch') (s.values || []).forEach((v, i) => { if (v) link(key(c, (i + 1) + 'a'), key(c, (i + 1) + 'b')); });
    else if (p.sim === 'keypad' && s.key) link(key(c, 'R' + (s.key.row + 1)), key(c, 'C' + (s.key.column + 1)));
    else if (p.sim === 'joystick' && s.pressed) link(key(c, 'SEL'), key(c, 'GND'));
    else if (p.sim === 'encoder' && s.pressed) link(key(c, 'SW'), key(c, 'GND'));
  }


  // ------------------------------------------------------------ pasang ESP32-DevKitC ke soket shield KhursLabs
  // Terpasang = pin DevKit tepat di atas soket (rotasi & skala sama). Saat terpasang, tiap pin DevKit tersambung
  // ke header breakout shield di sebelahnya; shield ikut membawa DevKit ketika digeser.
  const MOUNT_TOL = 3, SNAP_DIST = 30;
  function toGlobal(c, rx, ry) {
    const cx = c.w / 2, cy = c.h / 2, rad = ((c.rotation || 0) * Math.PI) / 180, dx = rx - cx, dy = ry - cy;
    return { x: c.x + dx * Math.cos(rad) - dy * Math.sin(rad) + cx, y: c.y + dx * Math.sin(rad) + dy * Math.cos(rad) + cy };
  }
  const pinAt = (c, id) => { const pin = c.pins.find((q) => q.id === id); return pin ? toGlobal(c, pin.rx, pin.ry) : null; };
  const socketAt = (c, p, s) => toGlobal(c, (s.x * c.w) / p.w, (s.y * c.h) / p.h);
  // Geseran DevKit agar pin pertama & terakhir tepat di soket; null bila rotasi/skala tidak cocok.
  function mountOffset(dev, dp, sh, sp) {
    if (((dev.rotation || 0) - (sh.rotation || 0)) % 360 !== 0 || Math.abs(dev.w / dp.w - sh.w / sp.w) > 0.01) return null;
    const a = pinAt(dev, dp.mountRows.top[0]), b = socketAt(sh, sp, sp.mount.sockets.top[0]);
    const a2 = pinAt(dev, dp.mountRows.bottom[18]), b2 = socketAt(sh, sp, sp.mount.sockets.bottom[18]);
    if (!a || !a2) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    return Math.hypot(b2.x - a2.x - dx, b2.y - a2.y - dy) < 2 ? { dx, dy } : null;
  }
  function mounts() {
    const out = [], used = new Set();
    for (const dev of components) {
      const dp = partOf(dev);
      if (!dp?.mountKind) continue;
      for (const sh of components) {
        const sp = partOf(sh);
        if (!sp?.mount || sp.mount.kind !== dp.mountKind || used.has(sh.id)) continue;
        const o = mountOffset(dev, dp, sh, sp);
        if (o && Math.hypot(o.dx, o.dy) <= MOUNT_TOL) { out.push({ dev, dp, shield: sh, sp }); used.add(sh.id); break; }
      }
    }
    return out;
  }
  // Shield terdekat untuk DevKit yang sedang diseret (posisi dev + ox/oy).
  function findSnap(dev, ox = 0, oy = 0) {
    const dp = partOf(dev);
    if (!dp?.mountKind) return null;
    const taken = new Set(mounts().filter((m) => m.dev !== dev).map((m) => m.shield.id));
    let best = null;
    for (const sh of components) {
      const sp = partOf(sh);
      if (sh === dev || !sp?.mount || sp.mount.kind !== dp.mountKind || taken.has(sh.id)) continue;
      const o = mountOffset(dev, dp, sh, sp);
      if (!o) continue;
      const dist = Math.hypot(o.dx - ox, o.dy - oy);
      if (dist <= SNAP_DIST && (!best || dist < best.dist)) best = { shield: sh, dx: o.dx - ox, dy: o.dy - oy, dist };
    }
    return best;
  }
  let carry = null;   // DevKit yang ikut saat shield diseret
  document.getElementById('componentsLayer')?.addEventListener('mousedown', (event) => {
    carry = null;
    const g = event.target.closest?.('g.comp-group');
    const c = g && components.find((x) => x.id === g.dataset.compId);
    if (!partOf(c)?.mount) return;
    const items = mounts().filter((m) => m.shield === c).map((m) => ({ dev: m.dev, x: m.dev.x, y: m.dev.y, wires: snapshotCompWires(m.dev.id) }));
    if (items.length) carry = { shield: c, items };
  }, true);
  // Fase capture: berjalan sebelum Studio menggeser & menggambar ulang, jadi cukup satu kali render.
  addEventListener('mousemove', (event) => {
    const d = typeof dragState !== 'undefined' && dragState;
    if (!d || d.type !== 'COMP') return;
    const c = components.find((x) => x.id === d.compId);
    if (!c) return;
    const pt = getSvgCoords(event);
    const nx = Math.round(d.origX + (pt.x - d.startX)), ny = Math.round(d.origY + (pt.y - d.startY));
    if (carry && carry.shield === c) {
      carry.items.forEach((it) => { it.dev.x = it.x + nx - d.origX; it.dev.y = it.y + ny - d.origY; realignWiresFromSnapshot(it.wires); });
    } else if (partOf(c)?.mountKind) {
      const snap = findSnap(c, nx - c.x, ny - c.y);
      S.snap = snap ? { shield: snap.shield.id, dev: c.id } : null;
    }
  }, true);
  addEventListener('mouseup', () => {
    const d = typeof dragState !== 'undefined' && dragState;
    const c = d && d.type === 'COMP' && components.find((x) => x.id === d.compId);
    if (c && partOf(c)?.mountKind && (c.x !== d.origX || c.y !== d.origY)) {
      const snap = findSnap(c);
      if (snap) {
        c.x = Math.round(c.x + snap.dx); c.y = Math.round(c.y + snap.dy);
        // Label nama DevKit ditumpuk di atas label shield agar tidak bertabrakan.
        c.titleOffsetY = Math.round(snap.shield.y - c.y - 30); c.labMountTitle = true;
        // DevKit digambar di atas shield.
        components.splice(components.indexOf(c), 1);
        components.splice(components.indexOf(snap.shield) + 1, 0, c);
        if (d.wireSnapshot) realignWiresFromSnapshot(d.wireSnapshot);
        send('toast', { message: `${c.name} terpasang di ${snap.shield.name}.` });
      } else if (c.labMountTitle) { delete c.titleOffsetY; delete c.labMountTitle; }
    }
    if (S.snap) { S.snap = null; }
    carry = null;
    if (S.running) schedule();
  }, true);
  function drawSnapHint() {
    document.querySelectorAll('#componentsLayer g.lab-snap').forEach((el) => el.remove());
    if (!S.snap) return;
    const sh = components.find((x) => x.id === S.snap.shield), sp = partOf(sh);
    const g = sh && document.querySelector(`#componentsLayer g.comp-group[data-comp-id="${CSS.escape(sh.id)}"]`);
    if (!g || !sp) return;
    const kx = sh.w / sp.w, ky = sh.h / sp.h, t = sp.mount.sockets.top, b = sp.mount.sockets.bottom;
    const x0 = t[0].x * kx - 14, x1 = t[18].x * kx + 14, y0 = t[0].y * ky - 14, y1 = b[0].y * ky + 14;
    const hint = document.createElementNS(SVGNS, 'g');
    hint.setAttribute('class', 'lab-snap'); hint.setAttribute('pointer-events', 'none');
    hint.innerHTML = `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="8" fill="#22c55e" fill-opacity=".12" stroke="#22c55e" stroke-width="3" stroke-dasharray="10 6"/>`
      + [...t, ...b].map((s) => `<circle cx="${s.x * kx}" cy="${s.y * ky}" r="4" fill="#22c55e"/>`).join('');
    g.appendChild(hint);
  }

  // ------------------------------------------------------------ evaluasi rangkaian
  function evaluate() {
    S.scheduled = false;
    if (!S.running) return;
    S.mounts = mounts();
    let closures = S.closures;
    let result;
    for (let pass = 0; pass < 8; pass++) {
      result = solve(closures);
      const next = conduction(result);
      const same = next.length === closures.length && next.every((x, i) => x === closures[i]);
      closures = next;
      if (same) break;
    }
    S.closures = closures;
    if (edges(result)) result = solve(closures);   // flip-flop/shift register berubah -> hitung ulang keluaran
    apply(result);
  }
  function schedule() { if (!S.scheduled) { S.scheduled = true; requestAnimationFrame(evaluate); } }

  function solve(closures) {
    const uf = makeUF();
    const parts = [];
    for (const c of components) {
      if (isBoard(c)) c.pins.forEach((pin) => { const n = boardNet(c, pin); if (n) uf.union(key(c, pin.id), 'NET:' + n); });
      if ((c.type || c.id) === 'khurslab') {
        // Relay 1CH shield: firmware E-LOTO menggerakkan PIN_RELAY = GPIO25 (aktif HIGH) → COM ke NO, selain itu ke NC.
        const to = S.dir[25] === 1 && S.gpio[25] ? 'RELAY_NO' : 'RELAY_NC';
        if (c.pins.some((pin) => pin.id === 'RELAY_COM') && c.pins.some((pin) => pin.id === to)) uf.union(key(c, 'RELAY_COM'), key(c, to));
      }
      const p = partOf(c);
      if (p && p.sim !== 'mcu-esp32') { parts.push([c, p]); staticLinks(c, p, uf.union); switchLinks(c, p, uf.union); }
    }
    S.mounts.forEach((m) => ['top', 'bottom'].forEach((row) => m.dp.mountRows[row].forEach((id, k) => uf.union(key(m.dev, id), key(m.shield, m.sp.mount[row][k])))));
    wires.forEach((w) => uf.union(w.fromComp + ':' + w.fromPin, w.toComp + ':' + w.toPin));
    closures.forEach((pair) => { const [a, b] = pair.split('|'); uf.union(a, b); });
    const V = new Map(), weak = new Map(), duty = new Map(), shorts = [];
    const net = (k) => uf.find(k);
    const v = (k) => { const n = net(k); return V.has(n) ? V.get(n) : weak.has(n) ? weak.get(n) : null; };
    const strong = (k, value, pwm) => {
      const n = net(k);
      if (V.has(n)) { if (Math.abs(V.get(n) - value) > 0.25 && !shorts.includes(n)) shorts.push(n); return false; }
      V.set(n, value); if (pwm !== undefined) duty.set(n, pwm); return true;
    };
    // Sumber tetap: rel daya board (ESP32 menyala lewat USB saat simulasi berjalan).
    [['GND', 0], ['3V3', 3.3], ['5V', 5], ['VIN', 5]].forEach(([name, value]) => { if (uf.parent.has('NET:' + name)) strong('NET:' + name, value); });
    for (let g = 0; g < 40; g++) {
      if (S.dir[g] !== 1 || !uf.parent.has('NET:G' + g)) continue;
      const pwm = S.pwm.get(g);
      if (pwm !== undefined) strong('NET:G' + g, pwm > 0 ? HIGH : 0, pwm > 0 && pwm < 1 ? pwm : undefined);
      else strong('NET:G' + g, S.gpio[g] ? HIGH : 0);
    }
    const ctx = { uf, V, weak, duty, net, v, strong, parts, shorts };
    // Sumber bergantung tegangan lain (baterai, regulator, gerbang, sensor): ulangi sampai stabil.
    for (let round = 0; round < 12; round++) {
      let changed = false;
      for (const [c, p] of parts) if (sources(c, p, ctx)) changed = true;
      if (!changed) break;
    }
    resistive(ctx);
    return ctx;
  }

  const supply = (ctx, c, names, fallback) => { for (const n of names) { const value = ctx.v(key(c, n)); if (value !== null) return value; } return fallback; };
  const logic = (ctx, k, vdd = HIGH) => { const value = ctx.v(k); return value !== null && value >= vdd / 2; };

  // Mengembalikan true bila ada tegangan baru yang ditetapkan.
  function sources(c, p, ctx) {
    const { v, strong } = ctx, s = state(c), props = c.labProps || {};
    const set = (pin, value, pwm) => value !== null && value !== undefined && !Number.isNaN(value) && !ctx.V.has(ctx.net(key(c, pin))) && strong(key(c, pin), value, pwm);
    const gnd = () => v(key(c, 'GND')), vcc = () => supply(ctx, c, ['VCC', 'VDD', '5V', 'V+', '3V3', 'VIN'], null);
    switch (p.sim) {
      case 'battery': {
        const plus = v(key(c, '+')), minus = v(key(c, '-')), e = Number(props.voltage) || 9;
        if (minus !== null && plus === null) return set('+', minus + e);
        if (plus !== null && minus === null) return set('-', plus - e);
        return false;
      }
      case 'regulator': {
        const g = v(key(c, p.pins.some((q) => q.id === 'GND') ? 'GND' : 'ADJ')), vin = v(key(c, 'IN')), out = Number(props.vout) || 5;
        if (g === null || vin === null || Math.abs(vin - g) < Math.abs(out) + 1.2) return false;
        return set('OUT', g + out);
      }
      case 'pack3s': {
        // Pak 3S: tegangan mengikuti slider "Baterai" di panel Lab (8–13 V), bawaan 11,1 V.
        const plus = v(key(c, 'MERAH')), minus = v(key(c, 'HITAM')), e = packVolts(s);
        if (minus !== null && plus === null) return set('MERAH', minus + e);
        if (plus !== null && minus === null) return set('HITAM', plus - e);
        return false;
      }
      case 'lipo1s': {
        // Sel LiPo 1S: tegangan ikut slider "Baterai" proyek 1 sel (2,7–4,3 V), bawaan 3,7 V.
        const plus = v(key(c, 'MERAH')), minus = v(key(c, 'HITAM')), e = packVolts(s, 1);
        if (minus !== null && plus === null) return set('MERAH', minus + e);
        if (plus !== null && minus === null) return set('HITAM', plus - e);
        return false;
      }
      case 'lcbst': {
        // LX-LCBST: USB-C tercolok → pad IN+ = IN− + 5 V. Boost MT3608 jalan dari B+ (≥ 2,5 V, batas PCM) atau dari
        // USB: OUT+ = OUT− + vout (trimpot, bawaan 12 V). B−, OUT−, IN− satu ground (jalur internal).
        const g = v(key(c, 'VIN_NEG')), usb = usbPlugged(s);
        let changed = usb && g !== null ? set('VIN_POS', g + 5) : false;
        const bp = v(key(c, 'BAT_POS')), bn = v(key(c, 'BAT_NEG')), out = Number(props.vout) || 12;
        const base = bn ?? (usb ? g : null);
        if (base !== null && ((bp !== null && bp - bn >= 2.5) || (usb && g !== null))) changed = set('OUT_POS', base + out) || changed;
        return changed;
      }
      case 'charger3s': {
        // USB-C tercolok (sakelar "Charger" Lab) → pad VIN = GND + 5 V. Keluaran BAT tidak dipaksa (baterai = sumber).
        const g = v(key(c, 'VIN_NEG'));
        return usbPlugged(s) && g !== null ? set('VIN_POS', g + 5) : false;
      }
      case 'vsensor': {
        // Pembagi 30k/7,5k: S = IN− + (IN+ − IN−) / 5.
        const lo = v(key(c, 'VIN_NEG')), hi = v(key(c, 'VIN_POS'));
        return lo === null || hi === null ? false : set('OUT', lo + (hi - lo) / 5);
      }
      case 'adkey': {
        // Tangga resistor modul: tanpa tombol OUT = VCC (pull-up); nilai per tombol dikalibrasi pada VCC 3,3 V
        // (sama dengan pita readADKeypadRaw() firmware E-LOTO) dan ikut berskala dengan VCC seperti modul asli.
        const lo = gnd(), hi = v(key(c, 'VCC'));
        if (lo === null || hi === null) return false;
        return set('OUT', lo + (hi - lo) * (s.key >= 0 ? ADKEY_MV[s.key] / 3300 : 1));
      }
      case 'siggen': { const g = v(key(c, 'GND')); return g === null ? false : set('OUT', g + (Number(props.offset) || 0) + (Number(props.amplitude) || 1), 0.5); }
      case 'pot': {
        const lo = gnd(), hi = v(key(c, 'VCC'));
        if (lo === null || hi === null) return false;
        const frac = s.frac ?? 0.5;
        return set('SIG', lo + (hi - lo) * frac);
      }
      case 'joystick': {
        const lo = gnd(), hi = v(key(c, 'VCC'));
        if (lo === null || hi === null) return false;
        const a = set('HORZ', lo + (hi - lo) * (0.5 - (s.x || 0) / 2)), b = set('VERT', lo + (hi - lo) * (0.5 + (s.y || 0) / 2));
        return a || b;
      }
      case 'analog-module': case 'heartbeat': {
        const lo = gnd(), hi = vcc();
        if (lo === null || hi === null) return false;
        const level = p.sim === 'heartbeat' ? (s.beat ? 0.8 : 0.2) : (s.level ?? 0.3);
        const ao = p.pins.find((q) => /^A(OUT|O)$/.test(q.id)), dout = p.pins.find((q) => /^D(OUT|O)$/.test(q.id));
        const out = p.pins.find((q) => q.id === 'OUT');
        let changed = false;
        if (ao && set(ao.id, lo + (hi - lo) * level)) changed = true;
        // Keluaran digital modul (komparator LM393) aktif-rendah saat ambang terlampaui.
        if (dout && set(dout.id, level >= (s.threshold ?? 0.5) ? lo : hi)) changed = true;
        if (out && set('OUT', lo + (hi - lo) * level)) changed = true;
        return changed;
      }
      case 'ntc': {
        const lo = gnd(), hi = vcc();
        if (lo === null || hi === null) return false;
        const t = (s.celsius ?? 25) + 273.15, r = 10000 * Math.exp(3950 * (1 / t - 1 / 298.15));
        return set('OUT', lo + (hi - lo) * r / (r + 10000));
      }
      case 'pir': case 'tilt': {
        const lo = gnd(), hi = vcc();
        if (lo === null || hi === null) return false;
        return set('OUT', s.active ? hi : lo);
      }
      case 'encoder': {
        const lo = gnd(), hi = vcc();
        if (lo === null || hi === null) return false;
        const phase = s.phase || 0;   // 0..3, urutan Gray CLK/DT
        const a = set('CLK', [hi, lo, lo, hi][phase]), b = set('DT', [hi, hi, lo, lo][phase]);
        return a || b;
      }
      case 'gate': {
        const ins = p.pins.filter((q) => q.id.startsWith('IN')).map((q) => logic(ctx, key(c, q.id)));
        return set('OUT', gate(props.fn, ins) ? HIGH : 0);
      }
      case 'ic-logic': {
        const lo = gnd(), hi = v(key(c, 'VCC'));
        if (lo === null || hi === null || hi - lo < 1.8) return false;
        let changed = false;
        const units = new Set(p.pins.map((q) => /^(\d)Y$/.exec(q.id)?.[1]).filter(Boolean));
        units.forEach((u) => {
          const ins = p.pins.filter((q) => new RegExp('^' + u + '[A-D]$').test(q.id)).map((q) => logic(ctx, key(c, q.id), hi));
          if (set(u + 'Y', gate(String(props.fn).toLowerCase(), ins) ? hi : lo)) changed = true;
        });
        return changed;
      }
      case 'flipflop': return set('Q', s.q ? HIGH : 0) | set('QN', s.q ? 0 : HIGH);
      case '74hc595': {
        const lo = gnd(), hi = v(key(c, 'VCC'));
        if (lo === null || hi === null || hi - lo < 1.8) return false;
        let changed = set("QH'", (s.shift || 0) & 0x80 ? hi : lo);
        if (!logic(ctx, key(c, 'OE'), hi)) ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'].forEach((q, i) => { if (set(q, ((s.latch || 0) >> i) & 1 ? hi : lo)) changed = true; });
        return changed;
      }
      case 'l293d': {
        const lo = gnd(), vm = v(key(c, 'VCC2'));
        if (lo === null || vm === null || v(key(c, 'VCC1')) === null) return false;
        let changed = false;
        [['EN1,2', 1], ['EN1,2', 2], ['EN3,4', 3], ['EN3,4', 4]].forEach(([en, i]) => {
          if (logic(ctx, key(c, en)) && set(i + 'Y', logic(ctx, key(c, i + 'A')) ? vm : lo)) changed = true;
        });
        return changed;
      }
      case 'opamp': {
        let changed = false;
        const hi = supply(ctx, c, ['V+', 'VCC', 'VCC+'], HIGH), lo = supply(ctx, c, ['V-', 'GND', 'VCC-'], 0);
        p.pins.filter((q) => /^IN\d*\+$/.test(q.id)).forEach((q) => {
          const n = q.id.slice(2, -1), plus = v(key(c, q.id)), minus = v(key(c, 'IN' + n + '-'));
          if (plus === null || minus === null) return;
          if (set('OUT' + n, plus > minus ? hi : lo)) changed = true;
        });
        return changed;
      }
      case 'diode': case 'zener': case 'photodiode': {
        // Arah maju: katoda mengikuti anoda dikurangi Vf bila katoda belum ditentukan sumber lain.
        const a = ctx.V.get(ctx.net(key(c, 'A'))), k = ctx.net(key(c, 'K'));
        if (a === undefined || ctx.V.has(k) || ctx.weak.has(k) || p.sim === 'photodiode') return false;
        ctx.weak.set(k, a - (Number(props.vf) || 0.7)); return true;
      }
      default: return false;
    }
  }
  // Kontrol di halaman induk Lab (slider Baterai, sakelar Charger/GPS); tanpa halaman induk pakai keadaan komponen.
  const parentEl = (id) => { try { return window.parent.document.getElementById(id); } catch (_) { return null; } };
  // Slider "Baterai" Lab: 8–13 V pada proyek 3S, 2,7–4,3 V pada proyek LiPo 1 sel; dipakai hanya bila rentangnya cocok.
  const packSlider = (cells) => { const el = parentEl('batterySlider'); return el && (cells === 1 ? Number(el.max) <= 5 : Number(el.max) >= 12) ? el : null; };
  const packVolts = (s, cells = 3) => { const el = packSlider(cells); return el ? Number(el.value) : (s.volts ?? (cells === 1 ? 3.7 : 11.1)); };
  const usbPlugged = (s) => { const el = parentEl('chargerToggle'); return el ? el.checked : !!s.usb; };
  ['batterySlider', 'chargerToggle', 'gpsToggle'].forEach((id) => parentEl(id)?.addEventListener(id === 'batterySlider' ? 'input' : 'change', () => {
    if (id === 'gpsToggle') S.gpsSent = undefined;
    if (S.running) schedule();
  }));
  const ADKEY_MV = [80, 1100, 530, 1670, 2300];   // SW1..SW5 (kanan, atas, bawah, kiri, OK)
  function gate(fn, ins) {
    const and = ins.every(Boolean), or = ins.some(Boolean), xor = ins.filter(Boolean).length % 2 === 1;
    return { and, nand: !and, or, nor: !or, xor, xnor: !xor, not: !ins[0], buffer: !!ins[0] }[fn] ?? false;
  }

  // Simpul tanpa sumber kuat mengikuti resistor (pull-up/down, pembagi tegangan).
  function resistive(ctx) {
    const links = [];
    for (const [c, p] of ctx.parts) {
      if (p.sim !== 'resistor') continue;
      const r = Math.max(1, Number(c.labProps?.value) || 1000);
      links.push([ctx.net(key(c, '1')), ctx.net(key(c, '2')), 1 / r]);
    }
    if (!links.length) return;
    const known = (n) => ctx.V.has(n);
    const est = new Map();
    for (let i = 0; i < 60; i++) {
      const sum = new Map(), g = new Map();
      for (const [a, b, gg] of links) {
        for (const [x, y] of [[a, b], [b, a]]) {
          if (known(x)) continue;
          const vy = known(y) ? ctx.V.get(y) : est.get(y);
          if (vy === undefined) continue;
          sum.set(x, (sum.get(x) || 0) + vy * gg); g.set(x, (g.get(x) || 0) + gg);
        }
      }
      let delta = 0;
      sum.forEach((total, n) => { const value = total / g.get(n); delta = Math.max(delta, Math.abs((est.get(n) ?? 99) - value)); est.set(n, value); });
      if (delta < 1e-4) break;
    }
    est.forEach((value, n) => { if (!ctx.weak.has(n)) ctx.weak.set(n, value); });
    // Duty PWM ikut lewat resistor (LED dengan resistor seri tetap meredup sesuai PWM).
    for (let i = 0; i < 4; i++) for (const [a, b] of links) {
      if (ctx.duty.has(a) && !ctx.duty.has(b) && !known(b)) ctx.duty.set(b, ctx.duty.get(a));
      if (ctx.duty.has(b) && !ctx.duty.has(a) && !known(a)) ctx.duty.set(a, ctx.duty.get(b));
    }
  }

  // Transistor/relay/optocoupler: tentukan sambungan saklar untuk iterasi berikutnya.
  function conduction(ctx) {
    const out = [];
    const v = (c, pin) => ctx.v(key(c, pin));
    const pair = (c, a, b) => out.push(key(c, a) + '|' + key(c, b));
    for (const [c, p] of ctx.parts) {
      const props = c.labProps || {};
      const d = (a, b) => { const x = v(c, a), y = v(c, b); return x === null || y === null ? null : x - y; };
      switch (p.sim) {
        case 'npn': if ((d('B', 'E') ?? 0) >= 0.6) pair(c, 'C', 'E'); break;
        case 'pnp': if ((d('E', 'B') ?? 0) >= 0.6) pair(c, 'C', 'E'); break;
        case 'nmos': if ((d('G', 'S') ?? 0) >= Math.abs(Number(props.vth) || 2)) pair(c, 'D', 'S'); break;
        case 'pmos': if ((d('S', 'G') ?? 0) >= Math.abs(Number(props.vth) || 2)) pair(c, 'D', 'S'); break;
        case 'opto': if ((d('A', 'K') ?? 0) >= 1) pair(c, 'C', 'E'); break;
        case 'relay-spdt': pair(c, 'COM', Math.abs(d('COIL1', 'COIL2') ?? 0) >= 3 ? 'NO' : 'NC'); break;
        case 'khurslabs-shield': pair(c, 'COM', (v(c, p.marks.relayGpio) ?? 0) >= 1.5 ? 'NO' : 'NC'); break;
        case 'relay-ks2e': {
          const on = Math.abs(d('COIL1', 'COIL2') ?? 0) >= 3;
          pair(c, 'P1', on ? 'NO1' : 'NC1'); pair(c, 'P2', on ? 'NO2' : 'NC2'); break;
        }
        default: break;
      }
    }
    return out.sort();
  }

  // Komponen picu tepi (flip-flop, 74HC595, A4988). true bila keadaan berubah.
  function edges(ctx) {
    let changed = false;
    const rise = (c, s, pin, vdd = HIGH) => {
      const now = logic(ctx, key(c, pin), vdd), before = s['prev_' + pin];
      s['prev_' + pin] = now;
      return now && before === false;
    };
    for (const [c, p] of ctx.parts) {
      const s = state(c), props = c.labProps || {};
      if (p.sim === 'flipflop') {
        if (rise(c, s, 'CLK')) {
          const q = !!s.q;
          if (props.fn === 'd') s.q = logic(ctx, key(c, 'D'));
          else if (props.fn === 't') s.q = logic(ctx, key(c, 'T')) ? !q : q;
          else { const j = logic(ctx, key(c, 'J')), k = logic(ctx, key(c, 'K')); s.q = j && k ? !q : j ? true : k ? false : q; }
          if (s.q !== q) changed = true;
        }
      } else if (p.sim === '74hc595') {
        const hi = ctx.v(key(c, 'VCC')) ?? HIGH;
        if (!logic(ctx, key(c, 'SRCLR'), hi)) { if (s.shift) changed = true; s.shift = 0; }
        if (rise(c, s, 'SRCLK', hi)) { s.shift = ((s.shift || 0) << 1 | (logic(ctx, key(c, 'SER'), hi) ? 1 : 0)) & 0xff; changed = true; }
        if (rise(c, s, 'RCLK', hi)) { if (s.latch !== s.shift) changed = true; s.latch = s.shift || 0; }
      } else if (p.sim === 'a4988') {
        const enabled = !logic(ctx, key(c, 'EN')) && logic(ctx, key(c, 'SLP')) && logic(ctx, key(c, 'RST'));
        if (rise(c, s, 'STEP') && enabled) { s.steps = (s.steps || 0) + (logic(ctx, key(c, 'DIR')) ? 1 : -1); changed = true; }
      }
    }
    return changed;
  }

  // ------------------------------------------------------------ hasil -> tampilan & input ESP32
  function apply(ctx) {
    const v = (c, pin) => ctx.v(key(c, pin));
    const dutyOf = (c, pin) => ctx.duty.get(ctx.net(key(c, pin)));
    const live = (c) => S.live.get(c.id)?.el;
    const vis = new Map();
    for (const [c, p] of ctx.parts) {
      const el = live(c), props = c.labProps || {};
      const diodeOn = (a, k, vf) => { const x = v(c, a), y = v(c, k); return x !== null && y !== null && x - y >= vf; };
      const brightness = (a, k) => dutyOf(c, a) ?? dutyOf(c, k) ?? 1;
      switch (p.sim) {
        case 'led': {
          const vf = { blue: 2.6, white: 2.6, purple: 2.6 }[props.color] || 1.7, on = diodeOn('A', 'C', vf);
          if (el) { el.value = on; el.brightness = on ? brightness('A', 'C') : 0; }
          break;
        }
        case 'rgb-led': {
          const com = v(c, 'COM'), anode = com !== null && com > 1.5;
          const ch = (pin) => (anode ? diodeOn('COM', pin, 1.7) : diodeOn(pin, 'COM', 1.7)) ? (dutyOf(c, pin) ?? 1) * (anode ? -1 : 1) : 0;
          if (el) { const f = (x) => Math.abs(x); el.ledRed = f(ch('R')); el.ledGreen = f(ch('G')); el.ledBlue = f(ch('B')); }
          break;
        }
        case 'led-bar': if (el) el.values = Array.from({ length: 10 }, (_, i) => (diodeOn('A' + (i + 1), 'C' + (i + 1), 1.7) ? 1 : 0)); break;
        case '7segment': {
          const com = v(c, 'COM.1') ?? v(c, 'COM.2'), anode = com !== null && com > 1.5;
          if (el) el.values = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'].map((s) => ((anode ? diodeOn('COM.1', s, 1.7) : diodeOn(s, 'COM.1', 1.7)) ? 1 : 0));
          break;
        }
        case 'buzzer': if (el) { const a = v(c, '1'), b = v(c, '2'); el.hasSignal = a !== null && b !== null && Math.abs(a - b) > 1; } break;
        case 'servo': {
          const pw = dutyOf(c, 'PWM');
          if (el && pw !== undefined && v(c, 'V+') !== null) el.angle = Math.max(0, Math.min(180, (pw * 20000 - 544) / (2400 - 544) * 180));
          break;
        }
        case 'stepper': {
          const driver = ctx.parts.find(([d, dp]) => dp.sim === 'a4988' && ['1A', '1B', '2A', '2B'].some((q) => p.pins.some((sp) => ctx.net(key(d, q)) === ctx.net(key(c, sp.id)))));
          if (el && driver) el.angle = ((state(driver[0]).steps || 0) * 1.8) % 360;
          break;
        }
        case 'rdm6300': {
          // Modul asli butuh 5 V, koil antena di P2, dan TX ke pin RX ESP32 agar ID kartu sampai ke firmware.
          const gnd = v(c, 'GND'), vcc = v(c, 'VCC');
          const coilNets = ctx.parts.filter(([, q]) => q.sim === 'rfid-coil').map(([a]) => [ctx.net(key(a, 'ANT1')), ctx.net(key(a, 'ANT2'))]);
          const m1 = ctx.net(key(c, 'ANT1')), m2 = ctx.net(key(c, 'ANT2'));
          state(c).rfid = { powered: gnd !== null && vcc !== null && vcc - gnd >= 4.5, tx: gpioOfNet(ctx, key(c, 'TX')),
            ant: m1 !== m2 && coilNets.some(([a, b]) => (a === m1 && b === m2) || (a === m2 && b === m1)) };
          if (state(c).readAt && Date.now() - state(c).readAt < 900) vis.set(c.id, { rfidRead: true });
          break;
        }
        case 'solenoid-lock': {
          const dv = Math.abs((v(c, 'SOL_POS') ?? 0) - (v(c, 'SOL_NEG') ?? 0));
          if (v(c, 'SOL_POS') !== null && v(c, 'SOL_NEG') !== null && dv >= 8) vis.set(c.id, { alt: true, badge: 'Terbuka · ' + dv.toFixed(1) + ' V' });
          break;
        }
        case 'latch-switch': if (state(c).on) vis.set(c.id, { alt: true, badge: 'ON' }); break;
        case 'charger3s': {
          const usb = usbPlugged(state(c)), bp = v(c, 'BAT_POS'), bn = v(c, 'BAT_NEG');
          const bat = bp !== null && bn !== null ? bp - bn : null, full = bat === null || bat >= 12.5;
          if (usb) vis.set(c.id, { chg: { cr: !full, ok: full } });
          break;
        }
        case 'lcbst': {
          // TP4056: LED merah = mengisi, LED hijau = penuh (berhenti ±4,2 V); keduanya padam tanpa USB.
          const usb = usbPlugged(state(c)), bp = v(c, 'BAT_POS'), bn = v(c, 'BAT_NEG');
          const bat = bp !== null && bn !== null ? bp - bn : null, full = bat === null || bat >= 4.15;
          if (usb) vis.set(c.id, { chg: { cr: !full, ok: full } });
          break;
        }
        case 'adkey': if (state(c).key >= 0) vis.set(c.id, { adkey: state(c).key }); break;
        case 'sim808': {
          // Papan SIM808: catu 5–12 V di VCC/GND (MIC29302 → 4 V ke modul). STA menyala saat modul hidup, NET berkedip
          // 64 ms tiap 3 s (terdaftar di jaringan), PPS berkedip 1 Hz saat GPS fix (sakelar GPS di panel Lab).
          const gnd = v(c, 'GND'), vcc = v(c, 'VCC');
          const powered = gnd !== null && vcc !== null && vcc - gnd >= 4.5;
          const antNet = ctx.net(key(c, 'GPS_ANT'));
          const ant = ctx.parts.some(([a, q]) => q.sim === 'gps-antenna' && ctx.net(key(a, 'SMA')) === antNet);
          state(c).gsm = { powered, ant, volts: powered ? vcc - gnd : 0, tx: gpioOfNet(ctx, key(c, 'TX')), rx: gpioOfNet(ctx, key(c, 'RX')) };
          // Tanpa antena GPS aktif tersambung, modul tidak mendapat fix walau sakelar GPS Lab menyala.
          const want = gpsFix() && ant && powered;
          if (S.gpsSent !== want) { S.gpsSent = want; send('labInput', { cmd: 'gps', enabled: want }); }
          if (powered) vis.set(c.id, { sim808: true });
          break;
        }
        case 'tft-ili9488': {
          // Layar menyala putih bila VCC/GND & LED (backlight) tersambung; isi frame ILI9488 dari QEMU tampil
          // hanya bila jalur SPI (SCK, SDI, CS, DC) tersambung ke GPIO ESP32 — seperti modul asli.
          const gnd = v(c, 'GND'), vcc = v(c, 'VCC'), led = v(c, 'LED');
          const powered = gnd !== null && vcc !== null && vcc - gnd >= 3;
          const bl = powered && led !== null && led - gnd >= 2.5;
          const spi = ['SCK', 'SDI', 'CS', 'DC'].every((pin) => gpioOfNet(ctx, key(c, pin)) >= 0);
          vis.set(c.id, { tft: true, bl, spi });
          break;
        }
        case 'khurslabs-shield': {
          const g = (pin) => v(c, pin);
          vis.set(c.id, { shield: true, power: g('T19') !== null && g('T19') > 3, relay: (g(p.marks.relayGpio) ?? 0) >= 1.5,
            buzz: (g(p.marks.buzzerGpio) ?? 0) >= 1.5 || dutyOf(c, p.marks.buzzerGpio) > 0 });
          break;
        }
        case 'relay-spdt': case 'relay-ks2e': case 'npn': case 'pnp': case 'nmos': case 'pmos': case 'opto':
        case 'gate': case 'ic-logic': case 'flipflop': case '74hc595': case 'l293d': case 'opamp': case 'a4988': {
          const levels = {};
          c.pins.forEach((pin) => { const value = v(c, pin.id); if (value !== null) levels[pin.id] = value >= 1.5 ? 1 : 0; });
          const closed = S.closures.filter((x) => x.startsWith(c.id + ':')).length > 0;
          vis.set(c.id, { levels, closed });
          break;
        }
        default: break;
      }
    }
    S.visual = vis;
    drawOverlays();
    // Input ESP32 dari rangkaian (pin yang tidak sedang output).
    const watched = [], partRoots = new Set();
    for (const [c, p] of ctx.parts) {
      if (p.sim === 'breadboard') continue;
      // Shield: hanya driver relay & buzzer yang membaca GPIO; header lain hanya jalur tembaga.
      const ids = p.sim === 'khurslabs-shield' ? [p.marks.relayGpio, p.marks.buzzerGpio] : c.pins.map((pin) => pin.id);
      ids.forEach((id) => partRoots.add(ctx.net(key(c, id))));
    }
    for (let g = 0; g < 40; g++) {
      const n = 'NET:G' + g;
      if (!ctx.uf.parent.has(n)) continue;
      const root = ctx.net(n);
      if (!partRoots.has(root)) continue;
      watched.push(g);
      if (S.dir[g] === 1) continue;
      const value = ctx.v(n);
      const level = value === null ? floatingLevel(ctx, root) : value >= 1.65 ? 1 : 0;
      if (S.sent.get(g) !== level) { S.sent.set(g, level); send('labInput', { cmd: 'pin', pin: g, level }); }
      if (g >= 32 && g <= 39 && value !== null) {
        const mv = Math.round(Math.max(0, Math.min(3.3, value)) * 1000);
        if (Math.abs((S.adcSent.get(g) ?? -999) - mv) >= 10) { S.adcSent.set(g, mv); send('labInput', { cmd: 'adc', pin: g, mv }); }
      }
    }
    const watchKey = watched.join(',');
    if (watchKey !== S.watch) { S.watch = watchKey; send('labInput', { cmd: 'watch', pins: watched }); }
    const problems = ctx.shorts.map((n) => netName(ctx, n)).join(', ');
    if (problems !== S.problems) { S.problems = problems; if (problems) send('labProblem', { message: 'Korsleting: sumber tegangan berbeda bertemu di ' + problems }); }
  }
  function gpioOfNet(ctx, k) {
    const root = ctx.net(k);
    for (let g = 0; g < 40; g++) if (ctx.uf.parent.has('NET:G' + g) && ctx.net('NET:G' + g) === root) return g;
    return -1;
  }
  // Pin input mengambang: anggap pull-up internal (pola tombol ke GND), kecuali saklar terbuka menuju rel positif.
  function floatingLevel(ctx, root) {
    for (const [c, p] of ctx.parts) {
      if (!['button', 'slide-switch', 'dip-switch', 'keypad'].includes(p.sim)) continue;
      const pins = c.pins.map((q) => q.id);
      if (!pins.some((q) => ctx.net(key(c, q)) === root)) continue;
      if (pins.some((q) => { const value = ctx.V.get(ctx.net(key(c, q))); return value !== undefined && value > 1.5; })) return 0;
    }
    return 1;
  }
  function netName(ctx, root) {
    for (const name of ['GND', '3V3', '5V', 'VIN']) if (ctx.uf.parent.has('NET:' + name) && ctx.net('NET:' + name) === root) return name;
    for (let g = 0; g < 40; g++) if (ctx.uf.parent.has('NET:G' + g) && ctx.net('NET:G' + g) === root) return 'GPIO' + g;
    return 'jalur komponen';
  }

  // ------------------------------------------------------------ elemen hidup (Wokwi) & overlay
  const LIVE = new Set(['led', 'rgb-led', 'led-bar', '7segment', 'buzzer', 'button', 'slide-switch', 'dip-switch', 'pot', 'joystick',
    'servo', 'stepper', 'keypad', 'encoder', 'analog-module', 'ntc', 'pir', 'tilt', 'heartbeat', 'relay-ks2e']);
  const measured = new Map();   // tag+variant -> offset svg terbesar di dalam elemen
  function createLive(c, p) {
    const el = document.createElement(p.tag);
    Object.entries(p.attrs || {}).forEach(([k, val]) => el.setAttribute(k, val));
    if (c.labProps?.color && p.sim === 'led') el.setAttribute('color', c.labProps.color);
    const holder = document.createElement('div');
    holder.style.cssText = `position:absolute;left:0;top:0;width:${p.w}px;height:${p.h}px;transform-origin:0 0;line-height:0`;
    holder.appendChild(el);
    const s = state(c);
    const touch = () => schedule();
    if (p.sim === 'button') {
      el.addEventListener('button-press', () => { s.pressed = true; touch(); });
      el.addEventListener('button-release', () => { s.pressed = false; touch(); });
    } else if (p.sim === 'slide-switch') el.addEventListener('input', () => { s.value = el.value; touch(); });
    else if (p.sim === 'dip-switch') el.addEventListener('switch-change', () => { s.values = [...el.values]; touch(); });
    else if (p.sim === 'pot') el.addEventListener('input', () => { s.frac = (el.value - el.min) / ((el.max - el.min) || 1); touch(); });
    else if (p.sim === 'joystick') {
      el.addEventListener('input', () => { s.x = el.xValue; s.y = el.yValue; touch(); });
      el.addEventListener('button-press', () => { s.pressed = true; touch(); });
      el.addEventListener('button-release', () => { s.pressed = false; touch(); });
    } else if (p.sim === 'keypad') {
      el.addEventListener('button-press', (e) => { s.key = e.detail; touch(); });
      el.addEventListener('button-release', () => { s.key = null; touch(); });
    } else if (p.sim === 'encoder') {
      const step = (dir) => {
        // Satu detent = 4 transisi Gray; beri jeda agar firmware sempat membaca tiap tepi.
        let n = 0;
        const tick = () => { s.phase = ((s.phase || 0) + (dir > 0 ? 1 : 3)) % 4; evaluate(); if (++n < 4) setTimeout(tick, 4); };
        tick();
      };
      el.addEventListener('rotate-cw', () => step(1)); el.addEventListener('rotate-ccw', () => step(-1));
      el.addEventListener('button-press', () => { s.pressed = true; touch(); });
      el.addEventListener('button-release', () => { s.pressed = false; touch(); });
    }
    if (p.sim === 'pot') { el.value = Math.round((el.min ?? 0) + ((s.frac ?? 0.5) * ((el.max ?? 1023) - (el.min ?? 0)))); }
    return { tag: p.tag, holder, el };
  }
  async function alignLive(live, p) {
    const k = p.tag + JSON.stringify(p.attrs || {});
    if (!measured.has(k)) {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;left:-5000px;top:0;line-height:0';
      const el = document.createElement(p.tag);
      Object.entries(p.attrs || {}).forEach(([a, val]) => el.setAttribute(a, val));
      probe.appendChild(el); document.body.appendChild(probe);
      try { await el.updateComplete; } catch (_) { /* elemen tanpa Lit */ }
      await new Promise((r) => setTimeout(r, 30));
      const svgs = [...(el.shadowRoot || el).querySelectorAll(':scope > svg, :scope > * > svg')];
      const big = svgs.map((svg) => [svg, svg.getBoundingClientRect()]).sort((a, b) => b[1].width * b[1].height - a[1].width * a[1].height)[0];
      const base = el.getBoundingClientRect();
      measured.set(k, big ? { dx: big[1].left - base.left, dy: big[1].top - base.top } : { dx: 0, dy: 0 });
      probe.remove();
    }
    const { dx, dy } = measured.get(k);
    live.el.style.cssText = `display:inline-block;transform:translate(${-dx}px,${-dy}px)`;
  }

  function mountLive(c, p, g) {
    let live = S.live.get(c.id);
    if (!live || live.tag !== p.tag) {
      live = createLive(c, p); S.live.set(c.id, live);
      alignLive(live, p).then(schedule);
    }
    live.holder.style.transform = `scale(${c.w / p.w}, ${c.h / p.h})`;
    const image = g.querySelector(':scope > image');
    if (image) image.setAttribute('opacity', '0');
    const fo = document.createElementNS(SVGNS, 'foreignObject');
    fo.setAttribute('x', 0); fo.setAttribute('y', 0); fo.setAttribute('width', c.w); fo.setAttribute('height', c.h);
    fo.setAttribute('class', 'lab-live');
    fo.style.overflow = 'visible';
    fo.appendChild(live.holder);
    if (image) image.after(fo); else g.prepend(fo);
  }

  function drawOverlays() {
    for (const c of components) {
      const g = document.querySelector(`#componentsLayer g.comp-group[data-comp-id="${CSS.escape(c.id)}"]`);
      if (!g) continue;
      g.querySelector(':scope > g.lab-ov')?.remove();
      const info = S.running && S.visual.get(c.id);
      const base = partOf(c)?.alt && g.querySelector(':scope > image, :scope > g > image');
      // Komponen dicermin (Studio): gambar & koordinat pin tercermin → overlay gambar ikut dicermin, teks badge tidak.
      const M = (svg) => c.mirror ? `<g transform="translate(${c.w} 0) scale(-1 1)">${svg}</g>` : svg;
      if (base) base.setAttribute('opacity', info && info.alt ? '0' : '1');
      if (!info) continue;
      const ov = document.createElementNS(SVGNS, 'g');
      ov.setAttribute('class', 'lab-ov'); ov.setAttribute('pointer-events', 'none');
      let html = '';
      if (info.rfidRead) {
        html += `<rect x="-3" y="-3" width="${c.w + 6}" height="${c.h + 6}" rx="6" fill="none" stroke="#22c55e" stroke-width="3"/>`
          + `<rect x="${c.w / 2 - 46}" y="-22" width="92" height="17" rx="4" fill="#16a34a"/><text x="${c.w / 2}" y="-9.5" font-size="11" font-weight="700" text-anchor="middle" fill="#fff" font-family="Arial">Kartu dibaca</text>`;
        ov.innerHTML = html; g.appendChild(ov); continue;
      }
      if (info.tft) {
        const p = partOf(c), k = c.w / p.w, [x, y, w, h] = p.marks.screen.map((n) => n * k);
        if (info.bl) html += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#f4f6f8"/>`;
        if (info.bl && info.spi && S.frame) html += `<image href="${S.frame}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none"/>`;
        ov.innerHTML = html; g.appendChild(ov); continue;
      }
      if (info.alt) {
        const p = partOf(c);
        p.altUrl = p.altUrl || LabParts.toDataUrl(p.alt);
        html += M(`<image href="${p.altUrl}" x="0" y="0" width="${c.w}" height="${c.h}" preserveAspectRatio="none"/>`);
        if (info.badge) { const bw = info.badge.length * 6.2 + 14; html += `<rect x="${c.w / 2 - bw / 2}" y="-22" width="${bw}" height="17" rx="4" fill="#16a34a"/><text x="${c.w / 2}" y="-9.5" font-size="11" font-weight="700" text-anchor="middle" fill="#fff" font-family="Arial">${info.badge}</text>`; }
        ov.innerHTML = html; g.appendChild(ov); continue;
      }
      if (info.chg) {
        const p = partOf(c), k = c.w / (p.w / MMPX_);
        const lamp = ([x, y], on, color) => on ? `<circle cx="${x * k}" cy="${y * k}" r="${2 * k}" fill="${color}" opacity=".35"/><rect x="${(x - 0.45) * k}" y="${(y - 0.85) * k}" width="${0.9 * k}" height="${1.7 * k}" fill="${color}"/>` : '';
        html += lamp(p.marks.cr, info.chg.cr, '#ff3b30') + lamp(p.marks.ok, info.chg.ok, '#22c55e');
        ov.innerHTML = M(html); g.appendChild(ov); continue;
      }
      if (info.adkey !== undefined) {
        const p = partOf(c), k = c.w / p.w, [x, y] = p.marks.caps[info.adkey], r = p.marks.capR * k;
        html += `<circle cx="${x * k}" cy="${y * k}" r="${r}" fill="#78350f" opacity=".45"/><circle cx="${x * k}" cy="${y * k}" r="${r + 3}" fill="none" stroke="#22c55e" stroke-width="2.5"/>`;
        ov.innerHTML = html; g.appendChild(ov); continue;
      }
      if (info.sim808) {
        const p = partOf(c), k = c.w / (p.w / MMPX_), { net, pps } = sim808Phase(state(c).gsm?.ant);
        const lamp = ([x, y], on) => on ? `<circle cx="${x * k}" cy="${y * k}" r="${2.4 * k}" fill="#ff3b30" opacity=".35"/><rect x="${(x - 0.75) * k}" y="${(y - 0.5) * k}" width="${1.5 * k}" height="${k}" rx="${0.2 * k}" fill="#ff6b5e"/>` : '';
        html += lamp(p.marks.sta, true) + lamp(p.marks.net, net) + lamp(p.marks.pps, pps);
        ov.innerHTML = M(html); g.appendChild(ov); continue;
      }
      if (info.shield) {
        const p = partOf(c), k = c.w / (p.w / MMPX_), at = ([x, y]) => [x * k, y * k];
        const glow = ([x, y], on) => on ? `<circle cx="${x}" cy="${y}" r="9" fill="#ff3b30" opacity=".35"/><circle cx="${x}" cy="${y}" r="3.6" fill="#ff6b5e"/>` : '';
        html += glow(at(p.marks.powerLed), info.power) + glow(at(p.marks.relayLed), info.relay);
        if (info.buzz) { const [x, y] = at(p.marks.buzzer); html += `<text x="${x}" y="${y + 9}" font-size="26" text-anchor="middle" fill="#facc15" font-family="Arial">♪</text>`; }
        if (info.relay) { const [x, y] = at(p.marks.relayBadge); html += `<rect x="${x - 15}" y="${y - 8}" width="30" height="15" rx="3" fill="#16a34a"/><text x="${x}" y="${y + 3.5}" font-size="10" font-weight="700" text-anchor="middle" fill="#fff" font-family="Arial">ON</text>`; }
        ov.innerHTML = html; g.appendChild(ov); continue;
      }
      c.pins.forEach((pin) => {
        if (!(pin.id in info.levels)) return;
        html += `<circle cx="${pin.rx}" cy="${pin.ry}" r="3.2" fill="${info.levels[pin.id] ? '#22c55e' : '#334155'}" stroke="#0b1220" stroke-width="1"/>`;
      });
      if (info.closed) html += `<rect x="${c.w - 26}" y="4" width="22" height="12" rx="3" fill="#16a34a"/><text x="${c.w - 15}" y="13" font-size="8" font-weight="700" text-anchor="middle" fill="#fff" font-family="Arial">ON</text>`;
      ov.innerHTML = html;
      g.appendChild(ov);
    }
  }

  function decorate() {
    const exporting = typeof exportPhotoRefsAsVector !== 'undefined' && exportPhotoRefsAsVector;
    for (const c of components) {
      const p = partOf(c);
      if (!p || !p.tag || !S.running || exporting || !LIVE.has(p.sim)) continue;
      const g = document.querySelector(`#componentsLayer g.comp-group[data-comp-id="${CSS.escape(c.id)}"]`);
      if (g) mountLive(c, p, g);
    }
    drawOverlays();
    drawSnapHint();
  }
  const originalRender = window.renderComponentsLayer;
  window.renderComponentsLayer = function () { originalRender.apply(this, arguments); try { decorate(); } catch (e) { console.error(e); } };

  // ------------------------------------------------------------ panel sensor (klik komponen saat simulasi)
  const PANEL = {
    'analog-module': { label: 'Tingkat sensor', key: 'level', min: 0, max: 1, step: 0.01, fmt: (x) => Math.round(x * 100) + ' %' },
    ntc: { label: 'Suhu', key: 'celsius', min: -40, max: 125, step: 0.5, fmt: (x) => x.toFixed(1) + ' °C' },
    heartbeat: { label: 'Detak', key: 'bpm', min: 30, max: 180, step: 1, fmt: (x) => x + ' bpm' },
    pir: { toggle: 'active', on: 'Ada gerakan', off: 'Tidak ada gerakan' },
    tilt: { toggle: 'active', on: 'Miring', off: 'Tegak' },
    rdm6300: { cards: true },
    sim808: { gsm: true },
    pack3s: { pack: true },
    charger3s: { usb: true },
    lipo1s: { pack: true, cells: 1 },
    lcbst: { usb: true },
  };
  // Status GPS fix ikut sakelar "GPS" di panel Lab (halaman induk); tanpa sakelar dianggap fix.
  function gpsFix() {
    try { const t = window.parent.document.getElementById('gpsToggle'); return t ? t.checked : true; } catch (_) { return true; }
  }
  const sim808Phase = (ant = true) => { const t = performance.now(); return { net: t % 3064 < 64, pps: ant && gpsFix() && t % 1000 < 100 }; };
  let ledPhase = '';
  setInterval(() => {   // kedip LED NET/PPS papan SIM808
    if (!S.running || ![...S.visual.values()].some((x) => x && x.sim808)) return;
    const { net, pps } = sim808Phase(), now = net + ',' + pps;
    if (now !== ledPhase) { ledPhase = now; drawOverlays(); }
  }, 30);
  let panel;
  function showPanel(c, p, x, y) {
    const spec = PANEL[p.sim];
    panel?.remove();
    if (!spec) return;
    const s = state(c);
    panel = document.createElement('div');
    panel.style.cssText = `position:fixed;left:${Math.min(innerWidth - 230, x + 12)}px;top:${Math.min(innerHeight - 110, y + 12)}px;z-index:60;width:210px;background:#111827;border:1px solid #4b5563;border-radius:8px;padding:10px 12px;font:12px Inter,system-ui,sans-serif;color:#e5e7eb;box-shadow:0 8px 24px #0008`;
    const title = document.createElement('div'); title.textContent = c.name; title.style.cssText = 'font-weight:700;margin-bottom:8px';
    const close = document.createElement('button'); close.textContent = '×'; close.setAttribute('aria-label', 'Tutup');
    close.style.cssText = 'position:absolute;right:6px;top:4px;background:none;border:0;color:#9ca3af;font-size:16px;cursor:pointer';
    close.onclick = () => panel.remove();
    panel.append(title, close);
    if (spec.cards) {
      const r = s.rfid || {};
      const why = !r.powered ? 'Belum ada daya 5 V di VCC/GND.' : !r.ant ? 'Koil antena belum tersambung ke P2 (ANT1/ANT2).' : r.tx < 0 ? 'Pin TX belum ke GPIO ESP32.' : '';
      const note = document.createElement('div'); note.style.cssText = 'margin-bottom:6px;color:' + (why ? '#fca5a5' : '#86efac');
      note.textContent = why || 'Siap. TX → GPIO' + r.tx + '. Pilih kartu untuk ditempel:';
      panel.append(note);
      const cards = (typeof sim !== 'undefined' && sim.cards) || [];
      if (!cards.length) { const empty = document.createElement('div'); empty.textContent = 'Daftar kartu (users.csv) belum dimuat.'; panel.append(empty); }
      cards.forEach((card) => {
        const button = document.createElement('button');
        button.textContent = `${card.name} · ${card.uid}`; button.disabled = !!why;
        button.style.cssText = `display:block;width:100%;margin-top:4px;border:0;border-radius:6px;padding:6px;text-align:left;cursor:${why ? 'not-allowed' : 'pointer'};color:#fff;background:${why ? '#374151' : '#1d4ed8'};font:12px Inter,system-ui,sans-serif`;
        button.onclick = () => { send('labInput', { cmd: 'card', uid: card.uid }); send('toast', { message: 'Kartu ' + card.name + ' ditempel ke RDM6300' }); s.readAt = Date.now(); schedule(); setTimeout(schedule, 950); };
        panel.append(button);
      });
    } else if (spec.pack) {
      const cells = spec.cells || 3, el = packSlider(cells);
      const label = document.createElement('label'); label.style.cssText = 'display:flex;justify-content:space-between;margin-bottom:6px';
      const out = document.createElement('output'), range = document.createElement('input');
      Object.assign(range, cells === 1 ? { type: 'range', min: 2.7, max: 4.3, step: 0.01 } : { type: 'range', min: 8, max: 13, step: 0.05 }); range.style.width = '100%';
      range.value = packVolts(s, cells);
      const sync = () => { out.textContent = Number(range.value).toFixed(2) + ' V'; };
      range.oninput = () => { sync(); if (el) { el.value = range.value; el.dispatchEvent(new Event('input')); } else { s.volts = Number(range.value); schedule(); } };
      label.append(cells === 1 ? 'Tegangan sel (1S: 3,0–4,2 V)' : 'Tegangan pak (3S: 9–12,6 V)', out); panel.append(label, range); sync();
    } else if (spec.usb) {
      const el = parentEl('chargerToggle'), button = document.createElement('button');
      const paint = () => { const on = usbPlugged(s); button.textContent = on ? 'USB-C tercolok (5 V)' : 'USB-C tidak tercolok'; button.style.background = on ? '#16a34a' : '#374151'; };
      button.style.cssText = 'width:100%;border:0;border-radius:6px;color:#fff;padding:7px;cursor:pointer;font-weight:600';
      button.onclick = () => { if (el) { el.checked = !el.checked; el.dispatchEvent(new Event('change')); } else { s.usb = !s.usb; schedule(); } paint(); };
      paint(); panel.append(button);
    } else if (spec.gsm) {
      const r = s.gsm || {};
      const line = (text, ok) => { const d = document.createElement('div'); d.textContent = text; d.style.cssText = 'margin-bottom:4px;color:' + (ok ? '#86efac' : '#fca5a5'); panel.append(d); };
      line(r.powered ? `Daya ${r.volts.toFixed(1)} V → modul hidup (STA menyala)` : 'Belum ada daya 5–12 V di VCC/GND.', r.powered);
      line(r.tx >= 0 ? `TX modul → GPIO${r.tx} (RX ESP32)` : 'TX modul belum ke GPIO ESP32.', r.tx >= 0);
      line(r.rx >= 0 ? `RX modul ← GPIO${r.rx} (TX ESP32)` : 'RX modul belum ke GPIO ESP32.', r.rx >= 0);
      line(r.ant ? 'Antena GPS aktif tersambung ke J5' : 'Antena GPS belum tersambung ke GPS ANT (J5) → tidak ada fix.', r.ant);
      const button = document.createElement('button');
      const paint = () => { const fix = gpsFix(); button.textContent = fix ? 'GPS fix: ada (PPS berkedip)' : 'GPS fix: belum ada'; button.style.background = fix ? '#16a34a' : '#374151'; };
      button.style.cssText = 'width:100%;margin-top:4px;border:0;border-radius:6px;color:#fff;padding:7px;cursor:pointer;font-weight:600';
      button.onclick = () => {
        const fix = !gpsFix();
        try { const t = window.parent.document.getElementById('gpsToggle'); if (t) { t.checked = fix; t.dispatchEvent(new Event('change')); } else send('labInput', { cmd: 'gps', enabled: fix }); } catch (_) { send('labInput', { cmd: 'gps', enabled: fix }); }
        paint(); drawOverlays();
      };
      paint(); panel.append(button);
    } else if (spec.toggle) {
      const button = document.createElement('button');
      const paint = () => { button.textContent = s[spec.toggle] ? spec.on : spec.off; button.style.background = s[spec.toggle] ? '#16a34a' : '#374151'; };
      button.style.cssText = 'width:100%;border:0;border-radius:6px;color:#fff;padding:7px;cursor:pointer;font-weight:600';
      button.onclick = () => { s[spec.toggle] = !s[spec.toggle]; paint(); schedule(); };
      paint(); panel.append(button);
    } else {
      const label = document.createElement('label'); label.style.cssText = 'display:flex;justify-content:space-between;margin-bottom:6px';
      const out = document.createElement('output');
      const range = document.createElement('input');
      Object.assign(range, { type: 'range', min: spec.min, max: spec.max, step: spec.step });
      range.value = s[spec.key] ?? { level: 0.3, celsius: 25, bpm: 72 }[spec.key];
      range.style.width = '100%';
      const sync = () => { s[spec.key] = Number(range.value); out.textContent = spec.fmt(Number(range.value)); schedule(); };
      range.oninput = sync; label.append(spec.label, out); panel.append(label, range); sync();
    }
    document.body.appendChild(panel);
  }
  document.getElementById('componentsLayer')?.addEventListener('mousedown', (event) => {
    if (!S.running) return;
    const g = event.target.closest?.('g.comp-group');
    const c = g && components.find((x) => x.id === g.dataset.compId);
    const p = partOf(c);
    if (p && p.sim === 'adkey') return adkeyDown(event, g, c, p);
    if (p && p.sim === 'latch-switch') {
      event.preventDefault(); event.stopPropagation();
      const s = state(c); s.on = !s.on; schedule();
      return send('toast', { message: c.name + ': ' + (s.on ? 'ON (terkunci tertekan)' : 'OFF') });
    }
    if (p && PANEL[p.sim]) showPanel(c, p, event.clientX, event.clientY);
  }, true);
  // AD Keyboard: tekan langsung tutup tombolnya. Level ADC ditahan minimal 1,8 s (sama dengan tombol Lab) agar
  // 16 sampel firmware pada CPU virtual sempat terbaca.
  const ADKEY_NAMES = ['SW1 (kanan)', 'SW2 (atas)', 'SW3 (bawah)', 'SW4 (kiri)', 'SW5 (OK)'];
  function adkeyDown(event, g, c, p) {
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(g.getScreenCTM().inverse());
    const k = c.w / p.w, hit = p.marks.caps.findIndex(([x, y]) => Math.hypot(local.x / k - x, local.y / k - y) <= p.marks.capR * 1.15);
    if (hit < 0) return;
    event.preventDefault(); event.stopPropagation();
    const s = state(c), at = performance.now();
    clearTimeout(s.releaseTimer);
    s.key = hit; schedule();
    send('toast', { message: 'AD Keyboard: ' + ADKEY_NAMES[hit] + ' ditekan' });
    addEventListener('mouseup', () => {
      s.releaseTimer = setTimeout(() => { if (s.key === hit) { s.key = -1; schedule(); } }, Math.max(0, 1800 - (performance.now() - at)));
    }, { once: true });
  }
  setInterval(() => {   // denyut sensor detak jantung
    if (!S.running) return;
    let any = false;
    for (const c of components) {
      if (partOf(c)?.sim !== 'heartbeat') continue;
      const s = state(c), period = 60000 / (s.bpm || 72);
      const beat = (performance.now() % period) < 120;
      if (beat !== !!s.beat) { s.beat = beat; any = true; }
    }
    if (any) evaluate();
  }, 20);

  // ------------------------------------------------------------ pesan dari Lab (QEMU)
  function onMessage(data) {
    if (data.type === 'state') {
      const was = S.running;
      S.running = !!data.running;
      if (S.running && !was) { S.sent.clear(); S.adcSent.clear(); S.watch = ''; S.closures = []; }
      if (!S.running) {
        S.frame = null;
        S.live.clear(); S.visual = new Map(); S.gpsSent = undefined; panel?.remove();
        S.gpio.fill(0); S.dir.fill(null); S.pwm.clear(); S.ledcPins.clear();
      }
      if (S.running !== was) renderAll();
      schedule();
    } else if (data.type === 'gpio') {
      S.gpio[data.pin] = data.value ? 1 : 0;
      // Komponen picu tepi butuh setiap tepi: evaluasi langsung, selain itu gabungkan per frame.
      if (components.some((c) => ['flipflop', '74hc595', 'a4988'].includes(partOf(c)?.sim))) evaluate(); else schedule();
    } else if (data.type === 'dir') { S.dir[data.pin] = data.value; schedule(); }
    else if (data.type === 'ledc') {
      const before = S.ledcPins.get(data.channel) || [];
      before.forEach((pin) => { if (!(data.pins || []).includes(pin)) S.pwm.delete(pin); });
      S.ledcPins.set(data.channel, data.pins || []);
      (data.pins || []).forEach((pin) => S.pwm.set(pin, Math.max(0, Math.min(1, data.duty / 100))));
      schedule();
    }
  }

  // Frame layar ILI9488 dari QEMU (480×320) untuk part TFT 3.5".
  function setFrame(b64) {
    S.frame = 'data:image/png;base64,' + b64;
    if (S.running && components.some((c) => partOf(c)?.sim === 'tft-ili9488')) drawOverlays();
  }
  window.LabEngine = { addPart, onMessage, evaluate, schedule, setFrame, state: S,
    library: async () => (await LabParts.ready).map((p) => ({ id: p.id, name: p.name, category: p.category, description: p.description, source: p.source, sim: p.sim })) };
  // Perubahan kabel/komponen saat simulasi berjalan -> evaluasi ulang.
  const originalWires = window.renderWiresLayer;
  if (originalWires) window.renderWiresLayer = function () { originalWires.apply(this, arguments); if (S.running) schedule(); };
})();
