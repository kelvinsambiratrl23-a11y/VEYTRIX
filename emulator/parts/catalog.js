// Katalog komponen E-LOTO Lab.
// - 50 komponen dari @wokwi/elements (MIT): gambar & posisi pin diambil oleh tools/gen-parts.sh.
// - Komponen lain (dioda, transistor, IC, regulator, gerbang logika, modul, breadboard, dll.)
//   digambar di file ini secara parametrik (kemasan standar: aksial, TO-92, TO-220, TO-3, DIP).
// Satuan gambar: px pada 3,78 px/mm (sama dengan Wokwi). Studio memperbesar PART_SCALE kali
// agar sebanding dengan foto board (pitch header 2,54 mm ≈ 19,7 unit di kanvas).
(function () {
  'use strict';
  const PITCH = 9.6;            // 2,54 mm
  const PART_SCALE = 2.05;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const svgWrap = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
  const text = (x, y, s, size = 4, fill = '#fff', anchor = 'middle', weight = 600) =>
    `<text x="${x}" y="${y}" font-family="Arial,Helvetica,sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;
  const lead = (x1, y1, x2, y2, c = '#b8b8b8', w = 1.1) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;

  // ---------------------------------------------------------------- kemasan
  function axial({ body = '#1c1c1c', band = '#c9c9c9', label = '', len = 22, dia = 9, glass = false }) {
    const w = 64, h = 12, x0 = (w - len) / 2, y0 = (h - dia) / 2;
    const fill = glass ? 'url(#g)' : body;
    const svg = svgWrap(w, h, `${glass ? `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb08a"/><stop offset=".5" stop-color="${body}"/><stop offset="1" stop-color="#8a2b12"/></linearGradient></defs>` : ''}
      ${lead(1, h / 2, x0 + 1, h / 2)}${lead(x0 + len - 1, h / 2, w - 1, h / 2)}
      <rect x="${x0}" y="${y0}" width="${len}" height="${dia}" rx="${dia / 2.4}" fill="${fill}" stroke="#000" stroke-width=".4"/>
      <rect x="${x0 + len - 6}" y="${y0}" width="3" height="${dia}" fill="${band}"/>
      ${label ? text(x0 + len / 2 - 2, h / 2 + 1.5, label, 3.2, glass ? '#3b1206' : '#ddd') : ''}`);
    return { w, h, svg, pins: [{ id: 'A', label: 'A', x: 1, y: h / 2 }, { id: 'K', label: 'K', x: w - 1, y: h / 2 }] };
  }

  function to92({ label, pins }) {
    const w = 22, h = 44;
    const xs = [w / 2 - PITCH, w / 2, w / 2 + PITCH];
    const svg = svgWrap(w, h, `${xs.map((x) => lead(x, 18, x, h - 1)).join('')}
      <path d="M2 4 H20 V14 A9 9 0 0 1 2 14 Z" fill="#202020" stroke="#000" stroke-width=".5"/>
      ${text(w / 2, 10, label, 3, '#d4d4d4')}`);
    return { w, h, svg, pins: pins.map((p, i) => ({ id: p, label: p, x: xs[i], y: h - 1 })) };
  }

  function to220({ label, pins, heatsink = false }) {
    const w = 40, h = 92;
    const xs = [w / 2 - PITCH, w / 2, w / 2 + PITCH];
    const svg = svgWrap(w, h, `${xs.map((x) => lead(x, 58, x, h - 1, '#c8c8c8', 1.6)).join('')}
      <rect x="1" y="1" width="38" height="25" rx="1" fill="${heatsink ? '#9aa3ad' : '#bfc4c9'}" stroke="#6b7280" stroke-width=".6"/>
      <circle cx="20" cy="12" r="6" fill="#2a2a2a" stroke="#6b7280" stroke-width=".6"/>
      <rect x="1" y="24" width="38" height="34" rx="1" fill="#1d1d1d" stroke="#000" stroke-width=".5"/>
      ${text(20, 38, label, 4.2, '#e5e5e5')}${text(20, 52, pins.join(' '), 3, '#9ca3af')}`);
    return { w, h, svg, pins: pins.map((p, i) => ({ id: p, label: p, x: xs[i], y: h - 1 })) };
  }

  function to3({ label }) {
    const w = 120, h = 82;
    const svg = svgWrap(w, h, `<path d="M8 41 C8 18 40 6 60 6 C80 6 112 18 112 41 C112 64 80 76 60 76 C40 76 8 64 8 41 Z" fill="#c7ccd2" stroke="#6b7280"/>
      <circle cx="16" cy="41" r="5" fill="#374151"/><circle cx="104" cy="41" r="5" fill="#374151"/>
      <circle cx="60" cy="41" r="22" fill="#d9dde2" stroke="#9ca3af"/>${text(60, 44, label, 6, '#374151')}
      ${lead(52, 62, 52, h - 1, '#c8c8c8', 1.8)}${lead(68, 62, 68, h - 1, '#c8c8c8', 1.8)}`);
    return { w, h, svg, pins: [{ id: 'B', label: 'B', x: 52, y: h - 1 }, { id: 'E', label: 'E', x: 68, y: h - 1 }, { id: 'C', label: 'C (casing)', x: 104, y: 41 }] };
  }

  // DIP tampak atas, takik di kiri: pin 1 kiri bawah, berlawanan arah jarum jam.
  function dip({ label, pins, body = '#1f1f1f' }) {
    const n = pins.length, half = n / 2;
    const w = half * PITCH + 6, h = 38, yTop = 4, yBot = h - 4;
    const xs = (i) => 3 + PITCH / 2 + i * PITCH;
    let legs = '';
    for (let i = 0; i < half; i++) legs += `<rect x="${xs(i) - 1.8}" y="0" width="3.6" height="7" fill="#c8c8c8"/><rect x="${xs(i) - 1.8}" y="${h - 7}" width="3.6" height="7" fill="#c8c8c8"/>`;
    const svg = svgWrap(w, h, `${legs}<rect x="1" y="6" width="${w - 2}" height="${h - 12}" rx="1.5" fill="${body}" stroke="#000" stroke-width=".5"/>
      <path d="M1 ${h / 2 - 4} A4 4 0 0 1 1 ${h / 2 + 4}" fill="#3a3a3a"/><circle cx="${xs(0)}" cy="${h - 11}" r="1.4" fill="#4a4a4a"/>
      ${text(w / 2, h / 2 + 1.6, label, 4.4, '#e5e5e5')}`);
    const out = [];
    for (let i = 0; i < half; i++) out.push({ id: pins[i], label: pins[i], x: xs(i), y: yBot + 3, num: i + 1 });
    for (let i = 0; i < half; i++) out.push({ id: pins[half + i], label: pins[half + i], x: xs(half - 1 - i), y: yTop - 3, num: half + i + 1 });
    // id unik bila nama pin berulang (mis. GND ganda)
    const seen = {};
    out.forEach((p) => { if (seen[p.id]) p.id = p.id + '.' + p.num; seen[p.id] = true; });
    return { w, h, svg, pins: out };
  }

  // Modul PCB generik dengan deretan header di satu sisi.
  function moduleBoard({ w, h, color = '#1e5aa8', label = '', sub = '', pins, side = 'top', extra = '' }) {
    const n = pins.length;
    const pos = (i) => {
      const t = (i - (n - 1) / 2) * PITCH;
      if (side === 'top') return { x: w / 2 + t, y: 4 };
      if (side === 'bottom') return { x: w / 2 + t, y: h - 4 };
      if (side === 'left') return { x: 4, y: h / 2 + t };
      return { x: w - 4, y: h / 2 + t };
    };
    const list = pins.map((p, i) => ({ id: p, label: p, ...pos(i) }));
    const holes = list.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="2.6" fill="#d4a017" stroke="#7a5b0a" stroke-width=".5"/><circle cx="${p.x}" cy="${p.y}" r="1.1" fill="#222"/>`).join('');
    const svg = svgWrap(w, h, `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="3" fill="${color}" stroke="#0b1220" stroke-width=".8"/>
      ${extra}${holes}${label ? text(w / 2, h / 2 + 2, label, 5, '#fff') : ''}${sub ? text(w / 2, h / 2 + 9, sub, 3.4, '#dbeafe', 'middle', 400) : ''}`);
    return { w, h, svg, pins: list };
  }

  const GATE_PATHS = {
    and: 'M10 4 H32 A18 18 0 0 1 32 40 H10 Z',
    or: 'M8 4 Q22 4 32 4 Q46 10 54 22 Q46 34 32 40 Q22 40 8 40 Q16 22 8 4 Z',
    not: 'M12 6 L46 22 L12 38 Z',
  };
  function gate(kind, inputs) {
    const base = kind.replace(/^n(?=and|or)|^x(?=n?or)/, '');
    const shape = kind === 'not' ? 'not' : (base.includes('or') ? 'or' : 'and');
    const inverted = kind === 'not' || kind.startsWith('nand') || kind.startsWith('nor') || kind === 'xnor';
    const isX = kind.startsWith('x');
    const h = Math.max(44, inputs * 12 + 8), w = 70, sy = h / 44;
    const ys = Array.from({ length: inputs }, (_, i) => h / 2 + (i - (inputs - 1) / 2) * (h - 12) / Math.max(1, inputs));
    const outX = shape === 'not' ? 46 : shape === 'or' ? 54 : 50;
    const body = `<g transform="translate(4 0) scale(1 ${sy})"><path d="${GATE_PATHS[shape]}" fill="#f8fafc" stroke="#111827" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
      ${isX ? '<path d="M3 4 Q11 22 3 40" fill="none" stroke="#111827" stroke-width="1.6" vector-effect="non-scaling-stroke"/>' : ''}</g>
      ${inverted ? `<circle cx="${outX + 7}" cy="${h / 2}" r="3" fill="#f8fafc" stroke="#111827" stroke-width="1.4"/>` : ''}`;
    const pins = ys.map((y, i) => ({ id: 'IN' + (i + 1), label: String.fromCharCode(65 + i), x: 1, y }));
    pins.push({ id: 'OUT', label: 'Y', x: w - 1, y: h / 2 });
    const wires = ys.map((y) => lead(1, y, 14, y, '#111827', 1.4)).join('') + lead(outX + (inverted ? 10 : 4), h / 2, w - 1, h / 2, '#111827', 1.4);
    const name = kind.toUpperCase();
    return { w, h, svg: svgWrap(w, h, `<rect width="${w}" height="${h}" rx="4" fill="#e5e7eb" opacity=".25"/>${wires}${body}${text(27, h - 2, name, 4, '#334155')}`), pins };
  }

  function flipflop(kind) {
    const defs = { d: [['D', 'CLK'], ['Q', 'QN']], t: [['T', 'CLK'], ['Q', 'QN']], jk: [['J', 'CLK', 'K'], ['Q', 'QN']] }[kind];
    const [ins, outs] = defs;
    const w = 64, h = 18 + Math.max(ins.length, outs.length) * 16;
    const yOf = (i, n) => 14 + i * ((h - 20) / Math.max(1, n - 1 || 1)) + (n === 1 ? (h - 28) / 2 : 0);
    const pins = ins.map((p, i) => ({ id: p, label: p, x: 1, y: yOf(i, ins.length) }))
      .concat(outs.map((p, i) => ({ id: p, label: p === 'QN' ? 'Q̅' : p, x: w - 1, y: yOf(i, outs.length) })));
    const svg = svgWrap(w, h, `<rect x="10" y="4" width="${w - 20}" height="${h - 8}" rx="2" fill="#f8fafc" stroke="#111827" stroke-width="1.4"/>
      ${pins.map((p) => lead(p.x, p.y, p.x < w / 2 ? 10 : w - 10, p.y, '#111827', 1.3) + text(p.x < w / 2 ? 14 : w - 14, p.y + 1.6, p.label, 4.2, '#111827', p.x < w / 2 ? 'start' : 'end')).join('')}
      ${text(w / 2, h - 7, kind.toUpperCase() + ' FF', 3.6, '#475569')}`);
    return { w, h, svg, pins };
  }

  function battery(kind) {
    if (kind === '9v') {
      const w = 54, h = 96;
      const svg = svgWrap(w, h, `<rect x="2" y="12" width="50" height="82" rx="4" fill="#1f2937"/><rect x="2" y="12" width="50" height="34" rx="4" fill="#f59e0b"/>
        ${text(27, 34, '9V', 12, '#111827', 'middle', 800)}${text(27, 70, 'BATTERY', 5, '#e5e7eb')}
        <rect x="9" y="3" width="12" height="10" rx="2" fill="#d1d5db" stroke="#6b7280"/><circle cx="38" cy="8" r="6" fill="#d1d5db" stroke="#6b7280"/>`);
      return { w, h, svg, pins: [{ id: '+', label: '+', x: 15, y: 3 }, { id: '-', label: '−', x: 38, y: 3 }] };
    }
    if (kind === 'aa') {
      const w = 84, h = 22;
      const svg = svgWrap(w, h, `<rect x="6" y="2" width="72" height="18" rx="3" fill="#111827"/><rect x="40" y="2" width="38" height="18" rx="3" fill="#ca8a04"/>
        <rect x="78" y="7" width="4" height="8" rx="1" fill="#d1d5db"/>${text(30, 14, 'AA 1.5V', 5, '#e5e7eb')}${text(72, 14, '+', 7, '#111827', 'middle', 800)}
        ${lead(1, 11, 6, 11)}${lead(82, 11, 83, 11)}`);
      return { w, h, svg, pins: [{ id: '-', label: '−', x: 1, y: 11 }, { id: '+', label: '+', x: 83, y: 11 }] };
    }
    const w = 86, h = 84;
    const svg = svgWrap(w, h, `<rect x="4" y="4" width="78" height="66" rx="8" fill="#1f2937"/><circle cx="43" cy="37" r="28" fill="#d1d5db" stroke="#9ca3af" stroke-width="1.5"/>
      ${text(43, 34, 'CR2032', 7, '#374151', 'middle', 800)}${text(43, 44, '3V  +', 6, '#374151')}
      ${lead(33, 70, 33, h - 1)}${lead(53, 70, 53, h - 1)}`);
    return { w, h, svg, pins: [{ id: '+', label: '+', x: 33, y: h - 1 }, { id: '-', label: '−', x: 53, y: h - 1 }] };
  }

  function instrument(kind, defaults) {
    const w = 132, h = 86;
    const title = kind === 'power-supply' ? 'POWER SUPPLY' : 'SIGNAL GEN';
    const display = kind === 'power-supply' ? `${Number(defaults.voltage).toFixed(2)} V` : `${defaults.frequency} Hz`;
    const svg = svgWrap(w, h, `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="6" fill="#e5e7eb" stroke="#6b7280"/>
      <rect x="10" y="12" width="70" height="26" rx="3" fill="#052e16"/>${text(45, 30, display, 10, '#4ade80', 'middle', 700)}
      ${text(45, 54, title, 6, '#374151', 'middle', 800)}
      <circle cx="104" cy="25" r="11" fill="#9ca3af" stroke="#4b5563"/><line x1="104" y1="25" x2="110" y2="18" stroke="#111827" stroke-width="2"/>
      <circle cx="96" cy="66" r="7" fill="#dc2626" stroke="#7f1d1d"/><circle cx="116" cy="66" r="7" fill="#111827" stroke="#000"/>
      ${text(96, 80, kind === 'power-supply' ? '+' : 'OUT', 5, '#374151')}${text(116, 80, kind === 'power-supply' ? '−' : 'GND', 5, '#374151')}`);
    return { w, h, svg, pins: [{ id: kind === 'power-supply' ? '+' : 'OUT', label: kind === 'power-supply' ? '+' : 'OUT', x: 96, y: 66 }, { id: kind === 'power-supply' ? '-' : 'GND', label: kind === 'power-supply' ? '−' : 'GND', x: 116, y: 66 }] };
  }

  function capacitor(kind, value) {
    if (kind === 'elec') {
      const w = 34, h = 66;
      const svg = svgWrap(w, h, `${lead(12, 44, 12, h - 1)}${lead(22, 44, 22, h - 1)}
        <rect x="3" y="2" width="28" height="44" rx="5" fill="#1d4ed8" stroke="#0b1f5c"/><rect x="22" y="2" width="9" height="44" rx="3" fill="#cbd5e1"/>
        ${text(26.5, 26, '−', 7, '#1e3a8a', 'middle', 800)}${text(12, 22, value + 'F', 4.4, '#e0e7ff')}`);
      return { w, h, svg, pins: [{ id: '+', label: '+', x: 12, y: h - 1 }, { id: '-', label: '−', x: 22, y: h - 1 }] };
    }
    if (kind === 'inductor') {
      const w = 64, h = 14;
      const svg = svgWrap(w, h, `${lead(1, 7, 18, 7)}${lead(46, 7, 63, 7)}<rect x="17" y="2" width="30" height="10" rx="4" fill="#3f7d3a" stroke="#14301a"/>
        ${text(32, 9, value + 'H', 3.6, '#ecfccb')}`);
      return { w, h, svg, pins: [{ id: '1', label: '1', x: 1, y: 7 }, { id: '2', label: '2', x: 63, y: 7 }] };
    }
    const w = 26, h = 46;
    const svg = svgWrap(w, h, `${lead(9, 22, 9, h - 1)}${lead(17, 22, 17, h - 1)}<ellipse cx="13" cy="13" rx="11" ry="11" fill="#e8a33a" stroke="#8a5a14"/>
      ${text(13, 15, value, 4.4, '#4a2c05')}`);
    return { w, h, svg, pins: [{ id: '1', label: '1', x: 9, y: h - 1 }, { id: '2', label: '2', x: 17, y: h - 1 }] };
  }

  function relaySpdt() {
    const w = 78, h = 64;
    const svg = svgWrap(w, h, `<rect x="2" y="2" width="74" height="50" rx="2" fill="#2563eb" stroke="#1e3a8a"/>${text(39, 22, 'RELAY', 7, '#fff', 'middle', 800)}${text(39, 32, 'SPDT 5V', 5, '#dbeafe')}
      ${[10, 22, 40, 56, 68].map((x) => lead(x, 52, x, h - 1, '#c8c8c8', 1.6)).join('')}`);
    const names = [['COIL1', 10], ['COIL2', 22], ['COM', 40], ['NO', 56], ['NC', 68]];
    return { w, h, svg, pins: names.map(([id, x]) => ({ id, label: id, x, y: h - 1 })), internal: [] };
  }

  function epaper(kind) {
    const spec = { 'epaper-1in54-bw': [48, 48, '1.54"'], 'epaper-2in13-bw': [64, 30, '2.13"'], 'epaper-2in13-bwr': [64, 30, '2.13"'], 'epaper-2in9-bw': [79, 37, '2.9"'],
      'epaper-2in9-bwr': [79, 37, '2.9"'], 'epaper-4in2-bw': [104, 78, '4.2"'], 'epaper-5in65-7c': [128, 96, '5.65"'], 'epaper-7in5-bw': [170, 102, '7.5"'] }[kind];
    const [sw, sh, size] = spec;
    const w = sw + 30, h = Math.max(sh + 22, 8 * PITCH + 10);
    return moduleBoard({ w, h, color: '#111827', side: 'left', pins: ['VCC', 'GND', 'DIN', 'CLK', 'CS', 'DC', 'RST', 'BUSY'],
      extra: `<rect x="22" y="${(h - sh) / 2}" width="${sw}" height="${sh}" fill="#e7e5df" stroke="#9ca3af"/>${text(22 + sw / 2, h / 2 + 2, 'e-Paper ' + size, 5, '#6b7280')}` });
  }

  function breadboard(mini) {
    const cols = mini ? 17 : 63, rows = 'abcdefghij';
    const left = 14, top = mini ? 10 : 30, w = left * 2 + (cols - 1) * PITCH, rowGap = PITCH;
    const yRow = (r) => top + r * rowGap + (r >= 5 ? PITCH * 1.5 : 0);
    const pins = [], internal = [];
    let holes = '';
    for (let c = 0; c < cols; c++) {
      const groupA = [], groupB = [];
      for (let r = 0; r < 10; r++) {
        const id = (c + 1) + rows[r], x = left + c * PITCH, y = yRow(r);
        pins.push({ id, label: id, x, y, hideLabel: true });
        (r < 5 ? groupA : groupB).push(id);
        holes += `<rect x="${x - 1.6}" y="${y - 1.6}" width="3.2" height="3.2" fill="#3f3f46"/>`;
      }
      internal.push(groupA, groupB);
    }
    let h = yRow(9) + (mini ? 10 : 30);
    if (!mini) {
      // rel daya atas & bawah: 25 kelompok 2x? disederhanakan: tiap rel tersambung penuh
      const rails = [['TP', 8], ['TN', 17], ['BP', h - 17], ['BN', h - 8]];
      rails.forEach(([name, y]) => {
        const group = [];
        for (let c = 0; c < 50; c++) {
          const x = left + 9.6 + c * PITCH * 1.2 + Math.floor(c / 5) * 4;
          if (x > w - 10) break;
          const id = name + (c + 1);
          pins.push({ id, label: id, x, y, hideLabel: true }); group.push(id);
          holes += `<rect x="${x - 1.6}" y="${y - 1.6}" width="3.2" height="3.2" fill="#3f3f46"/>`;
        }
        internal.push(group);
      });
    }
    const railLines = mini ? '' : `<line x1="10" y1="3" x2="${w - 10}" y2="3" stroke="#dc2626" stroke-width="1"/><line x1="10" y1="22" x2="${w - 10}" y2="22" stroke="#2563eb" stroke-width="1"/>
      <line x1="10" y1="${h - 22}" x2="${w - 10}" y2="${h - 22}" stroke="#dc2626" stroke-width="1"/><line x1="10" y1="${h - 3}" x2="${w - 10}" y2="${h - 3}" stroke="#2563eb" stroke-width="1"/>`;
    const svg = svgWrap(w, h, `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="4" fill="#f4f4f0" stroke="#d4d4d0"/>
      <rect x="4" y="${yRow(4) + 4}" width="${w - 8}" height="${PITCH * 1.5 - 8 + rowGap - 1}" fill="#e7e7e2"/>${railLines}${holes}`);
    return { w, h, svg, pins, internal };
  }

  // ---------------------------------------------------------------- board E-LOTO asli (vektor dari foto papan)
  // ESP32-DevKitC V4 38 pin (tata letak resmi Espressif) dan shield KhursLabs untuknya.
  // Urutan pin dilihat dari atas dengan antena ESP32 di kanan (USB di kiri).
  const DEVKITC_TOP = ['5V', 'CMD', 'D3', 'D2', '13', 'GND', '12', '14', '27', '26', '25', '33', '32', '35', '34', 'VN', 'VP', 'EN', '3V3'];
  const DEVKITC_BOTTOM = ['CLK', 'D0', 'D1', '15', '2', '0', '4', '16', '17', '5', '18', '19', 'GND', '21', 'RX', 'TX', '22', '23', 'GND'];
  // D0–D3/CLK/CMD = jalur flash SPI (GPIO6–11), bukan GPIO0–3.
  const DEVKITC_NET = { '5V': '5V', '3V3': '3V3', GND: 'GND', EN: null, VP: 'G36', VN: 'G39', CLK: 'G6', D0: 'G7', D1: 'G8', D2: 'G9', D3: 'G10', CMD: 'G11', RX: 'G3', TX: 'G1' };
  const devkitNet = (label) => (label in DEVKITC_NET ? DEVKITC_NET[label] : 'G' + label);
  const MMPX = 3.78;
  const r2 = (n) => Math.round(n * 100) / 100;
  const uniqueIds = (labels, prefix) => { const seen = {}; return labels.map((l) => { seen[l] = (seen[l] || 0) + 1; return l === 'GND' ? 'GND.' + prefix + seen[l] : l; }); };

  // ESP32-DevKitC V4: PCB 48,2 × 27,9 mm, antena modul menonjol sampai 54,4 mm; baris pin berjarak 25,4 mm.
  function devkitC() {
    const W = 54.4, H = 27.9, P0 = 1.24, ROW = [1.25, 26.65];
    const xs = (k) => P0 + 2.54 * k;
    const font = `font-family="'Liberation Sans',Arial,Helvetica,sans-serif"`;
    const silk = (x, y, s, size, rot = 0, anchor = 'middle', fill = '#f2f2f2') =>
      `<text x="${r2(x)}" y="${r2(y)}"${rot ? ` transform="rotate(${rot} ${r2(x)} ${r2(y)})"` : ''} ${font} font-size="${size}" font-weight="700" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;
    let pads = '', labels = '';
    [DEVKITC_TOP, DEVKITC_BOTTOM].forEach((row, r) => row.forEach((name, k) => {
      const x = xs(k), y = ROW[r];
      pads += `<circle cx="${r2(x)}" cy="${y}" r=".86" fill="#c9a43a"/><rect x="${r2(x - 0.32)}" y="${r2(y - 0.32)}" width=".64" height=".64" fill="#e6e6e6"/>`;
      labels += silk(r ? x + 0.34 : x - 0.34, r ? y - 1.15 : y + 1.15, name, 0.95, r ? -90 : 90, 'start');
    }));
    // Modul ESP32-WROOM-32 (18 × 25,5 mm) dengan pelindung logam dan area antena PCB.
    const mx = W - 25.5, my = (H - 18) / 2;
    let castell = '';
    for (let i = 0; i < 14; i++) {
      const x = mx + 1.5 + i * 1.27;
      castell += `<rect x="${r2(x - 0.4)}" y="${r2(my - 0.35)}" width=".8" height=".9" fill="#c9a43a"/><rect x="${r2(x - 0.4)}" y="${r2(my + 18 - 0.55)}" width=".8" height=".9" fill="#c9a43a"/>`;
    }
    for (let i = 0; i < 10; i++) castell += `<rect x="${r2(mx - 0.35)}" y="${r2(my + 3.3 + i * 1.27 - 0.4)}" width=".9" height=".8" fill="#c9a43a"/>`;
    let meander = `M${r2(W - 5.6)} ${r2(my + 1.6)}`;
    for (let i = 0; i < 6; i++) meander += ` V${r2(my + 16.4 - (i % 2) * 14.8)} h.9`;
    const svg = svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${MMPX})">
      <rect x="0" y="0" width="48.2" height="${H}" rx=".9" fill="#1b1d21" stroke="#0d0e10" stroke-width=".15"/>
      ${castell}
      <rect x="${mx}" y="${my}" width="25.5" height="18" rx=".4" fill="#202227" stroke="#0b0c0e" stroke-width=".12"/>
      <path d="${meander}" fill="none" stroke="#2c3036" stroke-width=".5"/>
      <rect x="${r2(mx + 0.9)}" y="${r2(my + 0.7)}" width="17.6" height="16.6" rx=".5" fill="#b9bdc2" stroke="#8d9298" stroke-width=".15"/>
      <rect x="${r2(mx + 1.3)}" y="${r2(my + 1.1)}" width="16.8" height="15.8" rx=".35" fill="none" stroke="#d6d9dc" stroke-width=".12"/>
      ${silk(mx + 9.7, my + 8.6, 'ESP32-WROOM-32', 1.55, 0, 'middle', '#5b6066')}
      <rect x="-0.6" y="${r2(H / 2 - 3.75)}" width="5.6" height="7.5" rx=".5" fill="#c3c6ca" stroke="#80858b" stroke-width=".15"/>
      <rect x="-0.6" y="${r2(H / 2 - 2.6)}" width="1.2" height="5.2" fill="#3a3d42"/>
      ${[[6.4, 7.0, 'EN'], [6.4, 20.9, 'BOOT']].map(([x, y, name]) => `<rect x="${r2(x - 2.1)}" y="${r2(y - 1.6)}" width="4.2" height="3.2" rx=".3" fill="#c3c6ca" stroke="#80858b" stroke-width=".12"/>
        <circle cx="${x}" cy="${y}" r="1.05" fill="#222"/>${silk(x + 2.9, y + 0.45, name, 1.05, 0, 'start')}`).join('')}
      <rect x="13.2" y="11.9" width="4" height="4" rx=".25" fill="#18191b" stroke="#3a3c40" stroke-width=".12"/>
      ${silk(15.2, 14.25, 'CP2102N', 0.7, 0, 'middle', '#8a8d92')}
      <rect x="19.6" y="17.6" width="6.5" height="3.5" rx=".2" fill="#18191b"/><rect x="21" y="16.4" width="3.7" height="1.2" fill="#c3c6ca"/>
      ${[20.5, 22.85, 25.2].map((x) => `<rect x="${x - 0.4}" y="21.1" width=".8" height="1.1" fill="#c3c6ca"/>`).join('')}
      ${silk(22.85, 19.8, 'AMS1117', 0.8, 0, 'middle', '#8a8d92')}
      <rect x="8.2" y="8.4" width="1.6" height=".8" fill="#d23b3b"/>${silk(10.3, 9.1, '5V', 0.9, 0, 'start')}
      ${pads}${labels}</g>`);
    const pins = [];
    const topIds = uniqueIds(DEVKITC_TOP, 'T'), botIds = uniqueIds(DEVKITC_BOTTOM, 'B');
    const nets = {};
    [[DEVKITC_TOP, topIds, ROW[0]], [DEVKITC_BOTTOM, botIds, ROW[1]]].forEach(([row, ids, y]) => row.forEach((name, k) => {
      pins.push({ id: ids[k], label: name, x: r2(xs(k) * MMPX), y: r2(y * MMPX) });
      nets[ids[k]] = devkitNet(name);
    }));
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg, pins, nets, hideLabels: true, mountKind: 'devkitc38', mountRows: { top: topIds, bottom: botIds } };
  }

  // Shield KhursLabs "ESP32 DEVKITC V4 38PIN · TF CARD 1CH RELAY SHIELD" (papan kosong, tanpa ESP32).
  // Digambar dari foto papan asli yang diluruskan: satuan P = 1/1000 lebar papan (68,58 × 55,88 mm).
  // Soket/header memakai grid 2,54 mm tepat; baris soket berjarak 25,4 mm sehingga DevKitC V4 pas terpasang.
  function khursShield() {
    const W = 68.58, H = 55.88, kx = W / 1000, ky = H / 810;
    const X = (mm) => r2(mm / kx), Y = (mm) => r2(mm / ky);
    const SILK = '#ebebe8', MASK = '#18191c';
    const font = `font-family="'Liberation Sans',Arial,Helvetica,sans-serif"`;
    const T = (x, y, s, size, o = {}) => `<text x="${x}" y="${y}"${o.rot ? ` transform="rotate(${o.rot} ${x} ${y})"` : ''} ${font} font-size="${size}" font-weight="${o.w || 600}" fill="${o.fill || SILK}" text-anchor="${o.a || 'middle'}"${o.dy ? ` dy="${o.dy}"` : ''}${o.len ? ` textLength="${o.len}" lengthAdjust="spacingAndGlyphs"` : ''}${o.it ? ' font-style="italic"' : ''}>${esc(s)}</text>`;
    const PL = (pts, w = 3) => `<polyline points="${pts}" fill="none" stroke="${SILK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
    const RB = (x0, y0, x1, y1, r = 4, w = 3) => `<rect x="${x0}" y="${y0}" width="${r2(x1 - x0)}" height="${r2(y1 - y0)}" rx="${r}" fill="none" stroke="${SILK}" stroke-width="${w}"/>`;
    // Komponen SMD 2 kaki: garis silk, badan, ujung timah, kode (dibaca atas→bawah bila tegak).
    const chip = (x0, y0, x1, y1, kind, code = '') => {
      const v = y1 - y0 > x1 - x0, ox0 = x0 + 5, oy0 = y0 + 5, ox1 = x1 - 5, oy1 = y1 - 5;
      const L = v ? oy1 - oy0 : ox1 - ox0, cap = r2(L * (kind === 'res' ? 0.17 : 0.2));
      const body = kind === 'res' ? '#141414' : kind === 'cap-light' ? '#e4dccb' : '#b98d5f';
      const end = kind === 'res' ? '#c4c4c2' : '#b9b8b3';
      const cx = r2((x0 + x1) / 2), cy = r2((y0 + y1) / 2);
      let s = RB(x0, y0, x1, y1, 4, 2.6) + `<rect x="${ox0}" y="${oy0}" width="${r2(ox1 - ox0)}" height="${r2(oy1 - oy0)}" rx="1.5" fill="${body}"/>`;
      s += v ? `<rect x="${ox0}" y="${oy0}" width="${r2(ox1 - ox0)}" height="${cap}" fill="${end}"/><rect x="${ox0}" y="${r2(oy1 - cap)}" width="${r2(ox1 - ox0)}" height="${cap}" fill="${end}"/>`
        : `<rect x="${ox0}" y="${oy0}" width="${cap}" height="${r2(oy1 - oy0)}" fill="${end}"/><rect x="${r2(ox1 - cap)}" y="${oy0}" width="${cap}" height="${r2(oy1 - oy0)}" fill="${end}"/>`;
      if (code) s += T(cx, cy, code, 9, { rot: v ? 90 : 0, w: 500, fill: '#e6e6e6', dy: 3.2, len: r2(L * 0.56) });
      return s;
    };
    const label = (x, y, s) => T(x, y, s, 15, { rot: 90 });
    const colX = (k) => X(7.62 + 2.54 * k);
    // Header jantan (kotak plastik per pin + ujung pin persegi) dan soket betina (lubang persegi).
    const male = (xs, y, color, edge) => xs.map((x) => `<path d="M${r2(x - 15.5)} ${r2(y - 18.4)}h31l3 3v30.8l-3 3h-31l-3-3v-30.8z" fill="${color}" stroke="${edge}" stroke-width="1.2"/>
      <rect x="${r2(x - 4.7)}" y="${r2(y - 4.7)}" width="9.4" height="9.4" fill="#d8d2bd" stroke="#8b846c" stroke-width=".8"/><rect x="${r2(x - 4.7)}" y="${r2(y - 4.7)}" width="9.4" height="3" fill="#f4f0e2"/>`).join('');
    const female = (xs, y) => `<rect x="${r2(xs[0] - 18.5)}" y="${r2(y - 18.4)}" width="${r2(xs[xs.length - 1] - xs[0] + 37)}" height="36.8" rx="1.5" fill="#121213" stroke="#050505" stroke-width="1.2"/>`
      + xs.map((x) => `<rect x="${r2(x - 7.2)}" y="${r2(y - 7.2)}" width="14.4" height="14.4" fill="#030303" stroke="#2e2e2e" stroke-width="1.4"/><rect x="${r2(x - 2.2)}" y="${r2(y - 2.2)}" width="4.4" height="4.4" fill="#8f8f8f" opacity=".55"/>`).join('');
    const cols19 = Array.from({ length: 19 }, (_, k) => colX(k));
    const ROW = { tm: Y(1.27), ts: Y(3.81), bs: Y(29.21), bm: Y(33.02) };
    const uartX = Array.from({ length: 6 }, (_, k) => X(17.78 + 2.54 * k)), uartY = Y(42.2);
    const powRows = [46.42, 48.96, 51.5, 54.04].map(Y);
    const C = { v3: X(17.78), g3: X(20.32), v5: X(23.81), g5: X(26.35), sa: X(29.87), sb: X(32.41) };
    const screws = [[930.5, 590.5], [931, 638.5], [931.5, 688.5]];

    const art = `
    <defs>
      <pattern id="kh" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H9M0 0V9" stroke="#30353c" stroke-width="1.7"/></pattern>
      <linearGradient id="jack" x1="0" x2="1"><stop offset="0" stop-color="#0d0d0e"/><stop offset=".45" stop-color="#3a3b3e"/><stop offset=".6" stop-color="#2a2b2d"/><stop offset="1" stop-color="#0b0b0c"/></linearGradient>
      <linearGradient id="sd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a3a4a1"/><stop offset="1" stop-color="#8a8b88"/></linearGradient>
    </defs>
    <path fill-rule="evenodd" fill="${MASK}" stroke="#2c2f34" stroke-width="2" d="M42 0H958A42 42 0 0 1 1000 42V768A42 42 0 0 1 958 810H42A42 42 0 0 1 0 768V42A42 42 0 0 1 42 0Z
      ${[[45, 42], [957, 41], [47, 767], [952, 765]].map(([x, y]) => `M${x - 23} ${y}a23 23 0 1 0 46 0a23 23 0 1 0 -46 0Z`).join(' ')}"/>
    <path fill="url(#kh)" d="M575 128H1000V810H446V500H575Z M92 436H820V462H92Z"/>
    ${[[45, 42], [957, 41], [47, 767], [952, 765]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="23" fill="${MASK}" opacity="0"/>`).join('')}

    <!-- microSD (TF) -->
    <g transform="rotate(180 41 88)">${T(24, 95, 'micro', 12, { w: 700, it: true, a: 'middle' })}${T(56, 97, 'SD', 21, { w: 800, it: true })}</g>
    <path d="M6 99H200l10 8V295l-22 4H6Z" fill="url(#sd)" stroke="#6f706d" stroke-width="2"/>
    <path d="M118 108h70v10h-70z" fill="#c9cac6"/><path d="M124 111h58" stroke="#5c5d5a" stroke-width="3"/>
    <path d="M6 299H188l4 20H50l-2-6H6Z" fill="#7f807d" stroke="#6a6b68" stroke-width="1.5"/>
    <rect x="58" y="283" width="36" height="26" fill="#b4b5b1" stroke="#6f706d" stroke-width="1.5"/>
    <rect x="198" y="312" width="16" height="11" fill="#c9c6bd"/><rect x="58" y="321" width="28" height="14" fill="#c9c6bd"/>
    ${[125, 139, 153, 169, 183, 199, 213, 229, 251].map((y) => `<rect x="209" y="${y - 3.5}" width="14" height="7" rx="3" fill="#cfccc2" stroke="#8d8a80" stroke-width="1"/>`).join('')}
    <circle cx="232" cy="273" r="4" fill="none" stroke="${SILK}" stroke-width="2.4"/>
    ${PL('0,314 24,314')}${PL('50,335 50,321 92,321 92,331 164,331 164,321')}

    <!-- komponen kiri atas -->
    ${chip(252, 116, 285, 180, 'res', '2153')}${label(293, 150, 'R8')}
    ${chip(305, 119, 332, 177, 'cap-light')}${label(340, 150, 'C2')}
    ${chip(352, 116, 385, 180, 'res', '1003')}${label(391, 150, 'R10')}
    ${chip(404, 123, 430, 175, 'res')}${label(437, 150, 'R6')}
    ${chip(253, 193, 284, 246, 'res')}${label(293, 221, 'R9')}
    <g>
      ${[315.4, 332, 348.8, 365.4].map((x) => `<rect x="${x - 4}" y="194" width="8" height="21" rx="2" fill="#bdbcb6"/><rect x="${x - 4}" y="279" width="8" height="30" rx="2" fill="#c9c8c2"/>`).join('')}
      <rect x="301" y="214" width="75" height="65" rx="2" fill="#151516" stroke="#0a0a0a" stroke-width="1.5"/>
      <circle cx="379" cy="210" r="4" fill="${SILK}"/>${PL('376,225 376,279')}${label(385, 246, 'U5')}
    </g>
    ${chip(405, 188, 430, 248, 'cap')}
    ${chip(255, 262, 284, 319, 'cap')}${label(293, 292, 'C7')}
    ${chip(405, 260, 430, 317, 'cap')}${label(441, 290, 'C15')}
    ${chip(252, 331, 284, 388, 'cap')}${label(293, 360, 'C8')}
    ${chip(302, 327, 332, 388, 'res', '1003')}${label(340, 358, 'R11')}
    ${chip(352, 327, 384, 388, 'res', '1003')}${label(391, 358, 'R5')}
    ${chip(404, 331, 430, 388, 'cap')}${label(439, 358, 'C1')}
    ${chip(23, 342, 55, 399, 'res', '1002')}${label(65, 373, 'R17')}
    ${chip(72, 342, 104, 399, 'res', '2001')}${label(115, 373, 'R16')}
    ${chip(122, 342, 154, 399, 'res', '1002')}${label(165, 373, 'R15')}
    ${chip(172, 342, 204, 399, 'res', '1002')}${label(215, 373, 'R14')}

    <!-- penurun tegangan & driver relay -->
    <rect x="445" y="180" width="97" height="91" rx="9" fill="#8e8e8b" stroke="#6b6b68" stroke-width="2"/>
    <rect x="450" y="185" width="87" height="81" rx="7" fill="none" stroke="#a7a7a3" stroke-width="1.5"/>
    ${T(497, 225, '4R7', 34, { rot: 90, w: 700, fill: '#5d5d5a' })}${label(548, 233, 'L1')}
    <rect x="472" y="275" width="46" height="12" fill="#bdbcb6"/>
    <rect x="476" y="298" width="40" height="74" rx="2" fill="#141414"/><rect x="484" y="290" width="24" height="9" fill="#bdbcb6"/><rect x="487" y="368" width="22" height="10" fill="#bdbcb6"/>
    ${PL('470,300 470,382 522,382 522,300')}${label(526, 340, 'D2')}
    ${T(498, 147, '▲', 11, { w: 400 })}${T(514, 147, '5V', 15)}
    <rect x="572" y="120" width="14" height="25" fill="#c3c2bc"/><rect x="651" y="120" width="14" height="25" fill="#c3c2bc"/><rect x="584" y="110" width="68" height="38" rx="2" fill="#141414"/>
    ${T(617, 103, 'D1', 15)}
    ${chip(557, 170, 593, 235, 'res', '2202')}${label(601, 204, 'R3')}
    ${chip(557, 249, 593, 313, 'res', '1001')}${label(601, 281, 'R4')}
    ${chip(557, 328, 593, 393, 'res', '2202')}${label(601, 356, 'R2')}
    <rect x="617" y="172" width="18" height="16" rx="2" fill="#d0c6aa"/><rect x="655" y="172" width="18" height="16" rx="2" fill="#d0c6aa"/>
    <rect x="620" y="283" width="20" height="40" rx="2" fill="#d6cdb3"/><rect x="655" y="283" width="22" height="40" rx="2" fill="#d6cdb3"/>
    <rect x="612" y="188" width="68" height="95" rx="2" fill="#26272a" stroke="#0b0b0c" stroke-width="3"/>
    <rect x="626" y="347" width="40" height="18" rx="2" fill="#141414"/><rect x="629" y="365" width="7" height="12" fill="#c3c2bc"/><rect x="656" y="365" width="7" height="12" fill="#c3c2bc"/><rect x="642" y="335" width="7" height="12" fill="#c3c2bc"/>
    ${T(680, 362, 'Q1', 15, { a: 'start' })}

    <!-- garis silk letak modul & antena ESP32 -->
    ${PL('572,132.5 530,132.5 530,390 892.5,390 892.5,130 812.5,130')}
    ${PL('652,152.5 590,152.5 590,382.5 812.5,382.5 812.5,139 667,139')}
    ${PL('812.5,144 875,144 875,172.5 845,172.5 845,205 875,205 875,250 845,250 845,280 875,280 875,325 845,325 845,355 875,355 875,375 812.5,375')}

    <!-- teks & logo KhursLabs -->
    ${['TF Card', 'pinout:', '5/CS', '23/MOSI', '18/SCK', '19/MISO'].map((s, i) => T(840, 30 + i * 15.6, s, 16, { a: 'start', w: 600 })).join('')}
    ${T(944, 274, 'KhursLabs', 40, { rot: -90, a: 'start', w: 800, len: 186 })}
    ${T(962, 274, 'Internet of Things Solutions', 13, { rot: -90, a: 'start', w: 500, len: 192 })}
    <g>
      <circle cx="937" cy="314" r="25" fill="#e4e4e2"/>
      <path d="M916 300c10 4 26 10 40 24M913 312c12 3 26 9 36 20M918 326c8 1 17 4 24 9" fill="none" stroke="${MASK}" stroke-width="4.5" stroke-linecap="round"/>
      <circle cx="930" cy="336" r="4.5" fill="none" stroke="#e4e4e2" stroke-width="2.4"/><circle cx="942" cy="336" r="4.5" fill="none" stroke="#e4e4e2" stroke-width="2.4"/>
    </g>

    <!-- soket ESP32 & header breakout -->
    ${PL('92,450 92,504 820,504 820,390')}
    ${male(cols19, ROW.tm, '#e7c24b', '#9b7d1f')}
    ${female(cols19, ROW.ts)}
    ${female(cols19, ROW.bs)}
    ${male(cols19, ROW.bm, '#e7c24b', '#9b7d1f')}

    <!-- buzzer (footprint kosong) -->
    <circle cx="912.5" cy="442.5" r="83" fill="none" stroke="${SILK}" stroke-width="3"/>
    <circle cx="912.5" cy="442.5" r="16" fill="none" stroke="${SILK}" stroke-width="3"/>
    ${[388.5, 496.5].map((y) => `<circle cx="912.5" cy="${y}" r="12.5" fill="#cfccc2" stroke="#8d8a80" stroke-width="1.5"/><circle cx="912.5" cy="${y}" r="4.5" fill="#6c6a64"/>`).join('')}
    ${T(941, 397, '+', 22, { w: 500 })}${T(915, 548, '26/Buzzer', 15)}

    <!-- kiri bawah: LED, R1, saklar, jack DC -->
    ${T(47, 424, 'Relay', 15)}${RB(15, 429, 74, 459, 4, 2.6)}
    <rect x="22" y="436" width="15" height="18" fill="#c7c4bb"/><rect x="52" y="436" width="15" height="18" fill="#c7c4bb"/><rect x="36" y="438" width="17" height="14" fill="#e9e7df" opacity=".9"/>
    ${T(48, 472, 'Power', 15)}${RB(15, 476, 78, 505, 4, 2.6)}
    <rect x="25" y="481" width="12" height="18" fill="#c7c4bb"/><rect x="60" y="481" width="12" height="18" fill="#c7c4bb"/><rect x="36" y="482" width="25" height="16" fill="#efeee8"/>
    ${chip(15, 515, 82, 547, 'res', '3300')}${label(92, 531, 'R1')}
    ${T(43, 562, 'ON', 15)}${T(47, 723, 'OFF', 15)}
    ${PL('33,575 15,575 15,697 33,697')}${PL('62,575 80,575 80,600')}${PL('5,607 15,607')}${PL('5,637 15,637')}
    <ellipse cx="49" cy="580" rx="12" ry="7" fill="#cfccc2" stroke="#8d8a80" stroke-width="1.2"/>
    ${[607, 635, 660].map((y) => `<circle cx="49" cy="${y}" r="8.5" fill="#cfccc2" stroke="#8d8a80" stroke-width="1.2"/>`).join('')}
    <ellipse cx="47" cy="692" rx="11" ry="7" fill="#cfccc2" stroke="#8d8a80" stroke-width="1.2"/>
    <path d="M158.5 516L197 583H120Z" fill="none" stroke="${SILK}" stroke-width="3.2" stroke-linejoin="round"/>
    <path d="M163 530L148 558H158L152 576L170 548H160Z" fill="${SILK}"/>
    ${T(158.5, 600, 'DC Supply', 15, { w: 700 })}
    ${PL('82,607 227,607 227,810')}
    <rect x="82" y="608" width="121" height="202" rx="3" fill="url(#jack)"/>
    <rect x="86" y="616" width="113" height="10" fill="#101011" opacity=".8"/>
    <rect x="208" y="622" width="30" height="56" rx="12" fill="#cfcfcb" stroke="#77776f" stroke-width="2"/><rect x="216" y="632" width="14" height="36" rx="7" fill="#5f5f5a"/>

    <!-- UART, catu 3V3/5V, I2C -->
    ${RB(241.7, 511.7, 461.7, 600, 0)}${PL('241.7,530 461.7,530')}${T(351.7, 526, 'UART', 14, { len: 52 })}
    ${['2/TX1', '4/RX1', '16/RX2', '17/TX2', '14/RX3', '13/TX3'].map((s, i) => T(r2(uartX[i] + 3), 594, s, 14, { rot: -90, a: 'start' })).join('')}
    ${PL('237,600 237,632 463,632 463,600')}
    ${male(uartX, uartY, '#e7c24b', '#9b7d1f')}
    ${RB(235, 638, 319, 806, 0)}${T(C.v3, 654, '3V3', 13)}${T(C.g3 + 3, 654, 'GND', 13)}
    ${RB(324, 638, 407, 806, 0)}${T(C.v5, 654, '5V', 13)}${T(C.g5 + 2, 654, 'GND', 13)}
    ${RB(412, 638, 560, 806, 0)}${T(505, 654, 'I2C', 13)}
    ${powRows.map((y) => male([C.v3], y, '#d81f1f', '#7d0e0e') + male([C.g3], y, '#232323', '#050505') + male([C.v5], y, '#d81f1f', '#7d0e0e') + male([C.g5], y, '#232323', '#050505') + male([C.sa, C.sb], y, '#e7c24b', '#9b7d1f')).join('')}
    ${['22/SCL', '21/SDA', '3V3', 'GND'].map((s, i) => T(494, r2(powRows[i] + 5), s, 14, { a: 'start' })).join('')}

    <!-- teks papan -->
    ${T(483, 537, 'ESP32 DEVKITC V4 38PIN', 30, { a: 'start', w: 500, len: 349 })}
    ${T(473, 566, 'TF CARD 1CH RELAY SHIELD', 30, { a: 'start', w: 500, len: 375 })}

    <!-- relay Songle SRD-05VDC-SL-C (19 × 15,5 mm) -->
    <rect x="588" y="570" width="277" height="225" rx="5" fill="#4a90d9" stroke="#2c69a8" stroke-width="2.5"/>
    <g transform="translate(588 570) scale(.885 .882) translate(-587 -568)" fill="none" stroke="#a9cdf1" stroke-width="2.4" opacity=".95">
      ${[0, 1, 2, 3].map((i) => `<path d="M${636 + i * 4} ${590 + i * 12}h56l-6 8h-56z" fill="#a9cdf1" stroke="none"/>`).join('')}
      <circle cx="706" cy="626" r="8"/><ellipse cx="642" cy="671" rx="32" ry="18"/>
      <path d="M703 655L722 690H684Z"/><circle cx="752.5" cy="690.5" r="13" stroke="#2c69a8"/><circle cx="870" cy="587" r="9"/>
    </g>
    <g transform="translate(588 570) scale(.885 .882) translate(-587 -568)" fill="#a9cdf1" ${font} font-weight="700">
      <text x="727" y="618" font-size="22" font-style="italic" textLength="104" lengthAdjust="spacingAndGlyphs">SONGLE</text>
      <text x="642" y="677" font-size="15" text-anchor="middle">CQC</text>
      <text x="783" y="688" font-size="20">c</text><text x="822" y="688" font-size="34" text-anchor="middle" transform="translate(1644 0) scale(-1 1)">R</text><text x="836" y="688" font-size="30">U</text>
      <text x="605" y="731" font-size="21" textLength="270" lengthAdjust="spacingAndGlyphs">10A 250VAC 10A 125VAC</text>
      <text x="605" y="764" font-size="21" textLength="270" lengthAdjust="spacingAndGlyphs">10A  30VDC  10A  28VDC</text>
      <text x="630" y="797" font-size="21" textLength="235" lengthAdjust="spacingAndGlyphs">SRD-05VDC-SL-C</text>
    </g>

    <!-- terminal relay NO/COM/NC -->
    ${RB(907, 562, 980, 712, 0)}${PL('955,562 955,712')}
    <rect x="909" y="565" width="45" height="145" rx="2" fill="#26282c"/>
    ${screws.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="14.5" fill="#cfcfca" stroke="#77776f" stroke-width="2"/><path d="M${x - 8} ${y}h16M${x} ${y - 8}v16" stroke="#6a6a64" stroke-width="3"/>`).join('')}
    ${[['NO', 590], ['COM', 639], ['NC', 688]].map(([s, y]) => T(992, y, s, 14, { rot: -90 })).join('')}
    ${T(930, 735, '25/Relay', 15)}`;
    const svg = svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${r2(kx * MMPX * 1e4) / 1e4} ${r2(ky * MMPX * 1e4) / 1e4})">${art}</g>`);

    // Pin (satuan px Wokwi = mm × 3,78)
    const pins = [], at = (id, label, xmm, ymm) => pins.push({ id, label, x: r2(xmm * MMPX), y: r2(ymm * MMPX) });
    DEVKITC_TOP.forEach((l, k) => at('T' + (k + 1), l, 7.62 + 2.54 * k, 1.27));
    DEVKITC_BOTTOM.forEach((l, k) => at('B' + (k + 1), l, 7.62 + 2.54 * k, 33.02));
    ['2/TX1', '4/RX1', '16/RX2', '17/TX2', '14/RX3', '13/TX3'].forEach((l, k) => at('UART' + (k + 1), l, 17.78 + 2.54 * k, 42.2));
    const rowsMm = [46.42, 48.96, 51.5, 54.04];
    rowsMm.forEach((y, r) => {
      at('P3V3_' + (r + 1), '3V3', 17.78, y); at('P3G_' + (r + 1), 'GND', 20.32, y);
      at('P5V_' + (r + 1), '5V', 23.81, y); at('P5G_' + (r + 1), 'GND', 26.35, y);
    });
    [['SCL', '22/SCL'], ['SDA', '21/SDA'], ['3V3', '3V3'], ['GND', 'GND']].forEach(([id, l], r) => { at('I2C_' + id + '_A', l, 29.87, rowsMm[r]); at('I2C_' + id + '_B', l, 32.41, rowsMm[r]); });
    [['NO', 590.5], ['COM', 638.5], ['NC', 688.5]].forEach(([id, py]) => at(id, id, 931 * kx, py * ky));
    at('DC_POS', 'DC +', 142 * kx, 650 * ky); at('DC_NEG', 'DC −', 142 * kx, 770 * ky);
    const find = (label, row) => row + ((row === 'T' ? DEVKITC_TOP : DEVKITC_BOTTOM).indexOf(label) + 1);
    const gnd = ['T6', 'B13', 'B19', 'DC_NEG', 'I2C_GND_A', 'I2C_GND_B', ...rowsMm.flatMap((_, r) => ['P3G_' + (r + 1), 'P5G_' + (r + 1)])];
    const internal = [
      gnd,
      ['T19', 'I2C_3V3_A', 'I2C_3V3_B', ...rowsMm.map((_, r) => 'P3V3_' + (r + 1))],
      ['T1', ...rowsMm.map((_, r) => 'P5V_' + (r + 1))],
      [find('2', 'B'), 'UART1'], [find('4', 'B'), 'UART2'], [find('16', 'B'), 'UART3'], [find('17', 'B'), 'UART4'],
      [find('14', 'T'), 'UART5'], [find('13', 'T'), 'UART6'],
      [find('22', 'B'), 'I2C_SCL_A', 'I2C_SCL_B'], [find('21', 'B'), 'I2C_SDA_A', 'I2C_SDA_B'],
    ];
    const sockets = { top: DEVKITC_TOP.map((_, k) => ({ x: r2((7.62 + 2.54 * k) * MMPX), y: r2(3.81 * MMPX) })),
      bottom: DEVKITC_BOTTOM.map((_, k) => ({ x: r2((7.62 + 2.54 * k) * MMPX), y: r2(29.21 * MMPX) })) };
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg, pins, internal,
      mount: { kind: 'devkitc38', sockets, top: DEVKITC_TOP.map((_, k) => 'T' + (k + 1)), bottom: DEVKITC_BOTTOM.map((_, k) => 'B' + (k + 1)) },
      marks: { relayBadge: [838 * kx, 590 * ky], relayLed: [44.5 * kx, 445 * ky], powerLed: [48.5 * kx, 490 * ky], buzzer: [912.5 * kx, 442.5 * ky], relayGpio: find('25', 'T'), buzzerGpio: find('26', 'T') } };
  }


  // TFT 3,5" SPI 480×320 ILI9488 — modul "3.5'' TFT SPI 480X320 V1.0" (LCDwiki MSP3520, dengan touch).
  // Semua ukuran dari gambar teknik resmi "LCM OUTLINE MSP3520 V1.0" (mm). Gambar resmi tampak portrait (J2 di bawah);
  // di sini diputar 90° berlawanan jarum jam: tampak depan, header J2 di kanan, pin 1 (VCC, pad kotak) di BAWAH.
  const TFT35_J2 = [['VCC', 'VCC'], ['GND', 'GND'], ['CS', 'CS'], ['RESET', 'RESET'], ['DC', 'DC/RS'], ['SDI', 'SDI(MOSI)'], ['SCK', 'SCK'],
    ['LED', 'LED'], ['SDO', 'SDO(MISO)'], ['T_CLK', 'T_CLK'], ['T_CS', 'T_CS'], ['T_DIN', 'T_DIN'], ['T_DO', 'T_DO'], ['T_IRQ', 'T_IRQ']];
  const TFT35_J4 = ['SD_CS', 'SD_MOSI', 'SD_MISO', 'SD_SCK'];
  const TFT35_AA = { x: 9.95, y: 3.69, w: 73.44, h: 48.96 };   // area aktif LCD (mm, tampak landscape)
  function tft35() {
    const W = 98, H = 56.34;
    const font = `font-family="'Liberation Sans',Arial,Helvetica,sans-serif"`;
    const holes = [[3, 3.42], [95, 3.42], [3, 52.92], [95, 52.92]];
    const hole = (x, y, r) => `M${r2(x - r)} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
    const j2 = TFT35_J2.map(([id, label], k) => ({ id, label, x: 96, y: r2(44.68 - 2.54 * k) }));
    const j4 = TFT35_J4.map((id, k) => ({ id, label: id, x: 2, y: r2(31.98 - 2.54 * k) }));
    const pad = (p, square) => (square
      ? `<rect x="${r2(p.x - 0.8)}" y="${r2(p.y - 0.8)}" width="1.6" height="1.6" fill="#d9dcdf"/>`
      : `<circle cx="${p.x}" cy="${p.y}" r=".8" fill="#d9dcdf"/>`) + `<circle cx="${p.x}" cy="${p.y}" r=".42" fill="#8e9296"/>`;
    const touch = [43.44, 40.94, 38.34, 35.74];
    const svg = svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${MMPX})">
      <path d="M0 0H${W}V${H}H0Z${holes.map(([x, y]) => hole(x, y, 1.6)).join('')}" fill="#d01c24" fill-rule="evenodd"/>
      ${holes.map(([x, y]) => `<path d="${hole(x, y, 2.35)}${hole(x, y, 1.6)}" fill="#dfe2e5" fill-rule="evenodd"/>`).join('')}
      <rect x="90.9" y="12.54" width="1.75" height="22.1" fill="#8a4f1c"/><rect x="90.9" y="6.94" width="1.75" height="2.5" fill="#8a4f1c"/>
      <rect x="6.54" y="0.42" width="84.96" height="55.5" fill="#aeaaac" stroke="#8f8b8d" stroke-width=".15"/>
      <rect x="6.64" y="0.67" width="84.36" height="55" fill="#c9c5c7" stroke="#a9a5a7" stroke-width=".12"/>
      <rect x="9.05" y="2.89" width="77.84" height="50.56" fill="#121315"/>
      <rect x="${TFT35_AA.x}" y="${TFT35_AA.y}" width="${TFT35_AA.w}" height="${TFT35_AA.h}" fill="#0b0d12"/>
      <rect x="87.6" y="34.9" width="3.9" height="9.4" fill="#c9a36a" opacity=".55"/>
      ${touch.map((y) => `<rect x="87.6" y="${r2(y - 0.25)}" width="3.9" height=".5" fill="#b8bcc0"/><rect x="${r2(89.98 - 0.68)}" y="${r2(y - 0.68)}" width="1.37" height="1.37" fill="#9aa0a6"/>`).join('')}
      <rect x="94.63" y="10.04" width="2.8" height="35.9" fill="none" stroke="#fff" stroke-width=".2"/><path d="M94.63 43.44h2.8" stroke="#fff" stroke-width=".2"/>
      <rect x=".74" y="22.94" width="2.47" height="10.25" fill="none" stroke="#fff" stroke-width=".2"/><path d="M.74 30.6h2.47" stroke="#fff" stroke-width=".2"/>
      <text x="96" y="47.6" transform="rotate(-90 96 47.6)" ${font} font-size="1.5" fill="#fff" text-anchor="end" dominant-baseline="central">J2</text>
      <text x="2" y="21.9" transform="rotate(-90 2 21.9)" ${font} font-size="1.5" fill="#fff" text-anchor="start" dominant-baseline="central">J4</text>
      ${j2.map((p, k) => pad(p, k === 0)).join('')}${j4.map((p, k) => pad(p, k === 0)).join('')}</g>`);
    const pins = [...j2, ...j4].map((p) => ({ id: p.id, label: p.label, x: r2(p.x * MMPX), y: r2(p.y * MMPX) }));
    const aa = TFT35_AA;
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg, pins, marks: { screen: [aa.x * MMPX, aa.y * MMPX, aa.w * MMPX, aa.h * MMPX].map(r2) } };
  }


  // RFID RDM6300 125 kHz. Garis besar & posisi pin dari gambar datasheet "RDM630 Specification" (38,5 × 19 mm):
  // P1 tepi atas kanan (pin 1 TX di kanan), P2 antena kiri bawah, P3 LED kanan bawah. Tata letak komponen dari foto
  // produk varian "RDM6300" (assets/rfid-rdm6300.png) yang diluruskan memakai 10 pad sebagai titik acuan (galat < 0,15 mm).
  function rdm6300() {
    const W = 38.5, H = 19;
    const font = `font-family="'Liberation Sans',Arial,Helvetica,sans-serif"`;
    const silk = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${r2(w)}" height="${r2(h)}" fill="none" stroke="#e4ece6" stroke-width=".16"/>`;
    const pad = (x, y, square, pin = true) => (square
      ? `<rect x="${r2(x - 0.75)}" y="${r2(y - 0.75)}" width="1.5" height="1.5" fill="#c9cbcc"/>`
      : `<circle cx="${r2(x)}" cy="${y}" r=".75" fill="#c9cbcc"/>`) + (pin ? `<circle cx="${r2(x)}" cy="${y}" r=".38" fill="#7d8184"/>` : `<circle cx="${r2(x)}" cy="${y}" r=".42" fill="#2a6547"/>`);
    const chip = (cx, cy, vertical, kind) => {
      const [w, h] = vertical ? [1.25, 2] : [2, 1.25], x = r2(cx - w / 2), y = r2(cy - h / 2);
      const body = kind === 'c' ? '#7a6253' : kind === 'w' ? '#e9e9e4' : '#1d1d1f';
      const ends = vertical ? `<rect x="${x}" y="${y}" width="${w}" height=".45" fill="#c9cbcc"/><rect x="${x}" y="${r2(y + h - 0.45)}" width="${w}" height=".45" fill="#c9cbcc"/>`
        : `<rect x="${x}" y="${y}" width=".45" height="${h}" fill="#c9cbcc"/><rect x="${r2(x + w - 0.45)}" y="${y}" width=".45" height="${h}" fill="#c9cbcc"/>`;
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${body}"/>${ends}` + silk(r2(x - 0.45), r2(y - 0.4), w + 0.9, h + 0.8);
    };
    const soic = (cx, cy) => {
      let leads = '';
      [-1.905, -0.635, 0.635, 1.905].forEach((d) => { leads += `<rect x="${r2(cx - 3)}" y="${r2(cy + d - 0.22)}" width="1.1" height=".44" fill="#c9cbcc"/><rect x="${r2(cx + 1.9)}" y="${r2(cy + d - 0.22)}" width="1.1" height=".44" fill="#c9cbcc"/>`; });
      return leads + `<rect x="${r2(cx - 1.95)}" y="${r2(cy - 2.45)}" width="3.9" height="4.9" rx=".25" fill="#262427"/>`;
    };
    const P1 = [['TX', 'TX'], ['RX', 'RX'], ['NC', 'NC'], ['GND', 'GND'], ['VCC', '+5V']].map(([id, label], k) => ({ id, label, x: r2(35.49 - 2.54 * k), y: 1.4 }));
    const P2 = [['ANT1', 'ANT1'], ['ANT2', 'ANT2']].map(([id, label], k) => ({ id, label, x: r2(2.3 + 2.54 * k), y: 17.6 }));
    const P3 = [['LED', 'LED'], ['P3_5V', '+5V'], ['P3_GND', 'GND']].map(([id, label], k) => ({ id, label, x: r2(35.49 - 2.54 * k), y: 17.6 }));
    const svg = svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${MMPX})">
      <rect width="${W}" height="${H}" rx=".4" fill="#2b7a50" stroke="#1d5a3a" stroke-width=".15"/>
      <text x="1.9" y="4.2" ${font} font-size="2.9" fill="#eef2ee" textLength="8.8" lengthAdjust="spacingAndGlyphs">RDM6300</text>
      ${silk(12, 0.55, 9.9, 2.4)}${[13, 15.54, 18.08, 20.62].map((x, k) => pad(x, 1.7, k === 0, false)).join('')}
      ${silk(24.05, 0.15, 12.72, 2.5)}<path d="M26.6 .15v2.5" stroke="#e4ece6" stroke-width=".16"/>
      ${silk(1.05, 16.3, 5.05, 2.55)}<path d="M3.57 16.3v2.55" stroke="#e4ece6" stroke-width=".16"/>
      ${silk(1.3, 13.05, 4.75, 2.6)}${pad(2.4, 14.35, false, false)}${pad(4.94, 14.35, false, false)}
      ${silk(29.12, 16.3, 7.65, 2.55)}<path d="M31.68 16.3v2.55M34.22 16.3v2.55" stroke="#e4ece6" stroke-width=".16"/>
      ${silk(32.2, 13.7, 3.3, 2)}${pad(33.05, 14.7, false, false)}${pad(34.75, 14.7, false, false)}
      ${chip(8.75, 4.5, false)}${chip(8.45, 6.35, false, 'w')}${chip(11.15, 8.6, true)}${chip(11.05, 12.1, true)}
      ${chip(13.35, 5.55, false, 'c')}${chip(16.6, 5.5, false)}${chip(19.8, 5.65, false)}${chip(22.2, 6.3, true, 'c')}
      ${chip(22.1, 9.9, true)}${chip(24.8, 9.05, false)}${chip(17.45, 14.55, true)}${chip(19.5, 14.55, true)}${chip(30.6, 14.5, false, 'c')}
      ${soic(16.85, 9.15)}${soic(31.3, 8.6)}
      <rect x="24.35" y="16.1" width="1.7" height="1.1" fill="#c9cbcc"/><rect x="26.9" y="12.25" width=".9" height=".9" fill="#c9cbcc"/>
      <rect x="22.65" y="12.5" width="4.4" height="3.7" rx=".3" fill="#1d1d1f"/>
      ${P1.map((p, k) => pad(p.x, p.y, k === 0)).join('')}${P2.map((p, k) => pad(p.x, p.y, k === 0)).join('')}${P3.map((p, k) => pad(p.x, p.y, k === 0)).join('')}</g>`);
    const pins = [...P1, ...P2, ...P3].map((p) => ({ id: p.id, label: p.label, x: r2(p.x * MMPX), y: r2(p.y * MMPX) }));
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg, pins, internal: [['VCC', 'P3_5V'], ['GND', 'P3_GND']] };
  }
  // Gambar mengikuti komponen Studio (basis satuan Studio; 1 satuan = 1/PART_SCALE px Lab) atas permintaan pengguna
  // 2026-12-11: pengguna memilih gambar Studio untuk solenoid, antena RFID, dan keypad AD.
  const SK = 1 / PART_SCALE;
  const studioArt = (W, H, body) => svgWrap(r2(W * SK), r2(H * SK), `<g transform="scale(${SK.toFixed(6)})">${body}</g>`);
  const studioPin = (id, label, x, y) => ({ id, label, x: r2(x * SK), y: r2(y * SK) });
  // Kabel bawaan (rumus kurva sama dengan COMPONENT_LEADS Studio): keluar tegak dari badan, masuk lurus ke ujung timah.
  function studioLead(from, to, color, width, edge, tip = 8) {
    const dx = to[0] - from[0], dy = to[1] - from[1];
    const dir = Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
    const t = [to[0] - dir[0] * tip, to[1] - dir[1] * tip], L = Math.min(80, Math.hypot(t[0] - from[0], t[1] - from[1]) * 0.9);
    const d = `M${from[0]} ${from[1]}C${from[0]} ${r2(from[1] - L / 3)} ${r2(t[0] - dir[0] * L / 3)} ${r2(t[1] - dir[1] * L / 3)} ${t[0]} ${t[1]}`;
    return (edge ? `<path d="${d}" fill="none" stroke="${edge}" stroke-width="${r2(width + 1.4)}" stroke-linecap="round"/>` : '')
      + `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`
      + `<line x1="${t[0]}" y1="${t[1]}" x2="${to[0] + dir[0]}" y2="${to[1] + dir[1]}" stroke="#d4d4d8" stroke-width="4"/>`;
  }
  // Antena koil 125 kHz (gaya diagram Studio, basis 200 × 110): bingkai koil merah, kabel merah/hitam, konektor JST 2 pin.
  function rfidCoil() {
    const W = 200, H = 110;
    const svg = studioArt(W, H, `
      <rect x="60" y="22" width="132" height="82" rx="3" fill="none" stroke="#e11d2e" stroke-width="7"/>
      <path d="M34 15 V46 H57" fill="none" stroke="#71717a" stroke-width="4.5" stroke-linejoin="round"/>
      <path d="M34 15 V46 H57" fill="none" stroke="#18181b" stroke-width="3" stroke-linejoin="round"/>
      <path d="M18 15 V58 H57" fill="none" stroke="#dc2626" stroke-width="3" stroke-linejoin="round"/>
      <rect x="8" y="0" width="36" height="14" rx="2" fill="#f5f5f4" stroke="#a8a29e" stroke-width="1.2"/>
      <rect x="15" y="3" width="6" height="6" fill="#d4af37"/><rect x="31" y="3" width="6" height="6" fill="#d4af37"/>
      <text x="126" y="67" text-anchor="middle" fill="#9ca3af" font-family="'DejaVu Sans Mono','Liberation Mono',monospace" font-size="9">125 kHz</text>`);
    return { w: r2(W * SK), h: r2(H * SK), svg, pins: [studioPin('ANT1', 'ANT1', 18, 6), studioPin('ANT2', 'ANT2', 34, 6)] };
  }

  // Papan SIM808 (JST 5 pin) milik pengguna, tampak atas. Ukuran papan 43 × 54 mm (data ElectroDragon untuk papan
  // sejenis); posisi komponen diukur dari foto produk (assets/gps-sim808.png) yang diluruskan ke bidang papan.
  // Modul SIM808 24 × 24 mm, JST XH tegak pitch 2,5 mm, regulator MIC29302 (TO-263-5). Tulisan sablon terbalik
  // 180° seperti papan aslinya. SN/IMEI modul (khas per unit) sengaja tidak digambar.
  // Urutan pin JST mengikuti Studio (VCC, TX, GND, RX, pin 5) — belum terverifikasi dari sumber resmi.
  function sim808() {
    const OX = 0.4, OY = 1.7, W = 43 + OX, H = 54 + OY;
    const mono = `font-family="'DejaVu Sans Mono','Liberation Mono',monospace"`;
    const sans = `font-family="'Liberation Sans',Arial,Helvetica,sans-serif"`;
    const SILK = '#dfe7ee', TIN = '#c9cccd';
    const txt = (x, y, s, size = 0.95, rot = 180, extra = '') => `<text x="${x}" y="${y}" ${sans} font-size="${size}" fill="${SILK}" text-anchor="middle" dominant-baseline="central"${rot ? ` transform="rotate(${rot} ${x} ${y})"` : ''}${extra}>${s}</text>`;
    const box = (x, y, w, h) => `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" fill="none" stroke="${SILK}" stroke-width=".13"/>`;
    // pasif SMD: (pusat, tegak?, jenis r=resistor c=kapasitor)
    const smd = (cx, cy, vertical, kind = 'r', size = [1.6, 0.8]) => {
      const [l, w] = size, [bw, bh] = vertical ? [w, l] : [l, w], x = r2(cx - bw / 2), y = r2(cy - bh / 2), e = 0.32;
      const body = kind === 'c' ? '#b88f62' : '#1f1f21';
      const ends = vertical
        ? `<rect x="${x}" y="${y}" width="${bw}" height="${e}" fill="${TIN}"/><rect x="${x}" y="${r2(y + bh - e)}" width="${bw}" height="${e}" fill="${TIN}"/>`
        : `<rect x="${x}" y="${y}" width="${e}" height="${bh}" fill="${TIN}"/><rect x="${r2(x + bw - e)}" y="${y}" width="${e}" height="${bh}" fill="${TIN}"/>`;
      return `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" fill="${body}"/>${ends}` + box(x - 0.35, y - 0.3, bw + 0.7, bh + 0.6);
    };
    const sot23 = (cx, cy) => `<rect x="${r2(cx - 1.37)}" y="${r2(cy - 0.22)}" width=".75" height=".44" fill="${TIN}"/>`
      + [-0.95, 0.95].map((d) => `<rect x="${r2(cx + 0.62)}" y="${r2(cy + d - 0.22)}" width=".75" height=".44" fill="${TIN}"/>`).join('')
      + `<rect x="${r2(cx - 0.65)}" y="${r2(cy - 1.45)}" width="1.3" height="2.9" rx=".1" fill="#1d1d1f"/>`;
    const ufl = (cx, cy) => `<rect x="${r2(cx - 1.85)}" y="${r2(cy - 1.85)}" width="3.7" height="3.7" fill="none" stroke="${SILK}" stroke-width=".13"/>`
      + `<rect x="${r2(cx - 1.5)}" y="${r2(cy - 0.5)}" width="3" height="1" fill="${TIN}"/>`
      + `<rect x="${r2(cx - 1.3)}" y="${r2(cy - 1.3)}" width="2.6" height="2.6" rx=".15" fill="#ece8dc"/>`
      + `<circle cx="${cx}" cy="${cy}" r="1" fill="#d6b04e"/><circle cx="${cx}" cy="${cy}" r=".62" fill="#efe2b8"/><circle cx="${cx}" cy="${cy}" r=".26" fill="#b88d2c"/>`;
    const holes = [[3.2, 3.2], [39.8, 3.2], [39.8, 50.8]];
    const ring = (x, y, r) => `M${r2(x - r)} ${y}a${r} ${r} 0 1 0 ${r2(2 * r)} 0a${r} ${r} 0 1 0 ${r2(-2 * r)} 0z`;
    // modul SIM808: PCB 24 × 24, pad LGA pitch 1 mm, kaleng pelindung + label
    const MX = 5.95, MY = 9.5, MC = [MX + 12, MY + 12];
    let pads = '';
    for (let i = 0; i < 22; i++) {
      const d = r2(-10.5 + i), a = r2(MC[0] + d - 0.27), b = r2(MC[1] + d - 0.27);
      pads += `<rect x="${a}" y="${MY - 0.7}" width=".55" height="1.1" fill="#cdb26a"/><rect x="${a}" y="${MY + 23.6}" width=".55" height="1.1" fill="#cdb26a"/>`
        + `<rect x="${MX - 0.7}" y="${b}" width="1.1" height=".55" fill="#cdb26a"/><rect x="${MX + 23.6}" y="${b}" width="1.1" height=".55" fill="#cdb26a"/>`;
    }
    const L = [MX + 0.8, MY + 0.8];   // pojok label 22,4 × 22,4
    const module = pads + `<rect x="${MX}" y="${MY}" width="24" height="24" rx=".3" fill="#4d6a3c"/>`
      + `<rect x="${MX + 0.35}" y="${MY + 0.35}" width="23.3" height="23.3" rx=".35" fill="#a39b8e"/>`
      + `<rect x="${L[0]}" y="${L[1]}" width="22.4" height="22.4" rx=".25" fill="#eef2f1"/>`
      + `<path d="M${L[0] + 0.12} ${L[1] + 0.15}H${L[0] + 22.08}V${L[1] + 1.05}H${L[0] + 9.95}Q${L[0] + 9.55} ${L[1] + 1.05} ${L[0] + 9.42} ${L[1] + 1.45}L${L[0] + 8.1} ${L[1] + 5.85}Q${L[0] + 7.98} ${L[1] + 6.28} ${L[0] + 7.55} ${L[1] + 6.28}H${L[0] + 0.12}Z" fill="#e3242b"/>`
      + `<text x="${L[0] + 9.52}" y="${L[1] + 5.38}" ${mono} font-size="2.45" fill="#222" textLength="10.75" lengthAdjust="spacingAndGlyphs">SIM808</text>`
      + `<text x="${L[0] + 0.43}" y="${L[1] + 7.92}" ${mono} font-size="1.45" fill="#222" textLength="19.1" lengthAdjust="spacingAndGlyphs">P/N:S2-1060C-Z1F09</text>`
      + `<text x="${L[0] + 0.43}" y="${L[1] + 13.09}" ${mono} font-size="1.45" fill="#222" textLength="20.2" lengthAdjust="spacingAndGlyphs">FCC ID:UDV-20160416</text>`
      + `<ellipse cx="${L[0] + 4.88}" cy="${L[1] + 16.58}" rx="2.5" ry="1.72" fill="none" stroke="#222" stroke-width=".2"/>`
      + [3.85, 4.5, 5.15].map((x) => `<path d="M${r2(L[0] + x + 0.5)} ${r2(L[1] + 16.0)}A.78 .78 0 1 0 ${r2(L[0] + x + 0.5)} ${r2(L[1] + 17.16)}" fill="none" stroke="#222" stroke-width=".26"/>`).join('')
      + `<circle cx="${L[0] + 6.55}" cy="${L[1] + 16.05}" r=".28" fill="none" stroke="#222" stroke-width=".07"/>`
      + `<path d="M${L[0] + 2.55} ${L[1] + 19.7}A.85 .85 0 1 0 ${L[0] + 2.55} ${L[1] + 20.94}M${L[0] + 4.05} ${L[1] + 19.7}A.85 .85 0 1 0 ${L[0] + 4.05} ${L[1] + 20.94}M${L[0] + 3.1} ${L[1] + 20.32}H${L[0] + 3.95}" fill="none" stroke="#222" stroke-width=".26"/>`
      + `<text x="${L[0] + 4.45}" y="${L[1] + 21.07}" ${sans} font-size="2.35" fill="#222" textLength="4.1" lengthAdjust="spacingAndGlyphs">0700</text>`;
    // regulator MIC29302 (TO-263-5)
    const mic = `<rect x="32" y="25" width="10.6" height="3.4" fill="${TIN}"/><rect x="32.6" y="24.6" width="9.4" height="3" rx=".2" fill="#b8b9b4"/>`
      + [33.7, 35.4, 37.1, 38.8, 40.5].map((x) => `<rect x="${r2(x - 0.55)}" y="13" width="1.1" height="2.3" fill="${TIN}"/><rect x="${r2(x - 0.4)}" y="14.4" width=".8" height="3.5" fill="#bfc0bc"/>`).join('')
      + `<rect x="32.02" y="17.8" width="10.16" height="8.3" rx=".25" fill="#2f2b2c"/>`
      + `<g fill="#8d8a88" ${sans} font-size="1.05" text-anchor="middle" transform="rotate(180 37.1 21.95)">`
      + `<rect x="34.4" y="19.75" width="1.6" height="1.05" fill="none" stroke="#8d8a88" stroke-width=".16"/><path d="M34.93 19.75v1.05M35.47 19.75v1.05" stroke="#8d8a88" stroke-width=".16"/>`
      + `<text x="37.3" y="20.72" textLength="2.3" lengthAdjust="spacingAndGlyphs">MIC</text>`
      + `<text x="37.1" y="22.3" textLength="5.8" lengthAdjust="spacingAndGlyphs">29302WU</text><text x="36.3" y="23.7" textLength="2.6" lengthAdjust="spacingAndGlyphs">1702</text></g>`;
    // konektor JST XH 5 pin tegak (B5B-XH-A): 14,9 × 5,75 mm, slot pengunci di sisi dalam papan
    const PX = [17.35, 19.85, 22.35, 24.85, 27.35], PY = 0.8;
    const jst = `<rect x="14.9" y="-1.55" width="14.9" height="5.75" rx=".2" fill="#f1f0ea" stroke="#c8c6bc" stroke-width=".12"/>`
      + `<rect x="15.6" y="-.85" width="13.5" height="3.6" rx=".15" fill="#dddbd2"/>`
      + PX.map((x) => `<rect x="${r2(x - 0.6)}" y="3.45" width="1.2" height=".75" fill="#c2c0b6"/><rect x="${r2(x - 0.32)}" y="${r2(PY - 0.32)}" width=".64" height=".64" fill="#b4b7b9" stroke="#8c8f91" stroke-width=".08"/>`).join('');
    // dudukan SIM (tutup logam), lubang kontak, kaki solder
    const simc = `<path d="M.2 36.8H16.6V47.4H18.8V53H.2Z" fill="#a39886" stroke="#7e7466" stroke-width=".12"/>`
      + [[3.76, 39.6], [3.76, 42.3], [3.76, 44.9], [11.74, 39.6], [11.74, 42.3], [11.74, 44.9]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".78" fill="#25262a"/><path d="M${r2(x - 0.55)} ${r2(y + 0.2)}h1.1v.3h-1.1z" fill="#d4a93a"/>`).join('')
      + `<ellipse cx=".2" cy="43" rx="1.35" ry="3" fill="#43464b"/>`
      + `<path d="M4.95 49.95h3.8v.45h-3.8zM2.6 50.85h2.35v.35H2.6zM5.67 50.4h.47v1.6h-.47zM2.6 52h3.55v.3H2.6zM6.25 51.55h.3v.5h-.3zM6.7 51.55h.3v.5h-.3z" fill="#2b2b2b"/>`
      + `<rect x="1.3" y="53" width="2.7" height="1.3" fill="${TIN}"/><rect x="14.2" y="53" width="2.7" height="1.2" fill="${TIN}"/><rect x="1" y="36.2" width="2.4" height=".7" fill="${TIN}"/>`
      + [38.1, 39.4, 40.7, 42, 43.35, 44.65].map((y) => `<rect x="16.9" y="${r2(y - 0.3)}" width="1.9" height=".6" fill="${TIN}"/>`).join('');
    const J2 = [['RST', 'RST', 36.86, 1], ['PPS', 'PPS', 39.4, 1], ['GND_J2', 'GND', 41.94, 0], ['V4', '4V', 44.48, 1]];
    const body = `<path d="M1 0H42A1 1 0 0 1 43 1V53A1 1 0 0 1 42 54H1A1 1 0 0 1 0 53V1A1 1 0 0 1 1 0Z${holes.map(([x, y]) => ring(x, y, 1.6)).join('')}" fill="#17456c" stroke="#0f3352" stroke-width=".12" fill-rule="evenodd"/>`
      + holes.map(([x, y]) => `<path d="${ring(x, y, 2.3)}${ring(x, y, 1.6)}" fill="${TIN}" fill-rule="evenodd"/><circle cx="${x}" cy="${y}" r="2.95" fill="none" stroke="${SILK}" stroke-width=".15"/>`).join('')
      // kiri: tantalum 477A (case D), pad PWRKEY/DTR, C3
      + `<rect x=".3" y="10.2" width="3.1" height="1.2" fill="${TIN}"/><rect x=".3" y="18.3" width="3.1" height="1.9" fill="${TIN}"/>`
      + `<rect x="-.3" y="11.2" width="4.3" height="7.3" rx=".25" fill="#d2a657"/><rect x="-.3" y="11.2" width="4.3" height=".9" fill="#c39548"/>`
      + `<text x="1.85" y="14.85" ${sans} font-size="1.5" fill="#4a3a1a" text-anchor="middle" dominant-baseline="central" transform="rotate(-90 1.85 14.85)" textLength="4" lengthAdjust="spacingAndGlyphs">477A</text>`
      + smd(1, 8.8, false, 'r', [1, 0.5]) + smd(3.5, 8.8, false, 'c', [1.6, 0.8])
      + smd(1, 23.1, true, 'r', [1, 0.5]) + smd(2.3, 23.1, true, 'c', [1, 0.5]) + smd(3.6, 23.1, true, 'r', [1, 0.5])
      + box(1.45, 25, 2.98, 2.95) + box(1.45, 27.95, 2.98, 2.95)
      + `<circle cx="2.5" cy="26.45" r=".8" fill="${TIN}"/><rect x="1.75" y="28.68" width="1.5" height="1.5" fill="${TIN}"/>`
      + txt(0.75, 26.3, 'PWRKEY', 0.9, 90) + txt(0.75, 29.4, 'DTR', 0.9, 90)
      + `<rect x=".86" y="31.7" width="3.1" height="1.66" fill="#8b6a4f"/><rect x=".86" y="31.7" width=".5" height="1.66" fill="${TIN}"/><rect x="3.46" y="31.7" width=".5" height="1.66" fill="${TIN}"/>`
      + txt(2.2, 34.6, 'C3')
      // atas: u.FL GSM (J3), transistor Q1/Q2, resistor, dioda
      + ufl(11.4, 2.4) + txt(11.5, 0.75, 'ANTA', 0.85) + txt(10.1, 4.65, 'J3')
      + sot23(18.88, 6.86) + sot23(25.49, 6.85) + txt(20.3, 4.75, 'Q2') + txt(26.8, 8.95, 'Q1')
      + smd(15.67, 6.08, false) + smd(15.67, 7.5, false) + smd(21.6, 6.9, true) + smd(23.3, 6.9, true) + smd(28.75, 6.1, false) + smd(28.75, 7.5, false)
      + txt(14.6, 4.4, 'R17', 0.8) + txt(16.6, 4.4, 'R19', 0.8) + txt(21.6, 8.95, 'R9', 0.8) + txt(23.3, 8.95, 'R8', 0.8) + txt(29.2, 4.75, 'R2', 0.8)
      + `<rect x="31.25" y=".3" width="1.8" height="1.25" fill="${TIN}"/><rect x="31.25" y="5.4" width="1.8" height="1.4" fill="${TIN}"/>`
      + `<rect x="30.85" y="1.2" width="2.6" height="4.3" rx=".15" fill="#1e1e20"/><rect x="30.85" y="4.75" width="2.6" height=".45" fill="#8e9092"/>`
      + txt(31.6, 7.75, 'J4')
      // kanan atas: pasif di sekitar regulator
      + [37.2, 40.1].map((x) => `<rect x="${r2(x - 0.9)}" y="6.9" width="1.8" height="1.1" fill="#cfc6b4"/>` + box(x - 1.25, 6.6, 2.5, 1.7)).join('')
      + [[34.1, 'r'], [35.7, 'r'], [37.4, 'c'], [38.9, 'c'], [40.4, 'r']].map(([x, k]) => smd(x, 10.1, true, k)).join('')
      + smd(32.4, 12.65, true) + mic + txt(31.2, 29.3, 'U1', 0.9)
      // LED NET/STA/PPS + resistor seri
      + [32.7, 34.7, 36.7].map((y) => smd(37.2, y, false) + `<rect x="39.45" y="${r2(y - 0.62)}" width="2" height="1.25" fill="#e8e6dc"/><rect x="39.45" y="${r2(y - 0.62)}" width=".35" height="1.25" fill="${TIN}"/><rect x="41.1" y="${r2(y - 0.62)}" width=".35" height="1.25" fill="${TIN}"/><rect x="40.2" y="${r2(y - 0.3)}" width=".5" height=".6" fill="#d9cf9c"/>` + box(39.05, y - 0.9, 2.8, 1.8)).join('')
      + txt(42.35, 32.7, 'NET', 0.85, 90) + txt(42.35, 34.7, 'STA', 0.85, 90) + txt(42.35, 36.7, 'PPS', 0.85, 90)
      + txt(34.6, 32.7, 'R6', 0.8) + txt(34.6, 34.7, 'R5', 0.8) + txt(34.6, 36.7, 'R4', 0.8)
      // kanan bawah: R10/R12, header J2, u.FL GPS (J5), SIMCARD
      + smd(32, 39.05, false, 'r', [2, 1.25]) + smd(35.25, 39.05, false, 'r', [2, 1.25]) + txt(31.9, 40.45, 'R10', 0.8) + txt(35.5, 40.45, 'R12', 0.8) + txt(30.2, 40.45, 'J9', 0.8)
      + `<circle cx="38.4" cy="38.85" r=".38" fill="none" stroke="${TIN}" stroke-width=".2"/>`
      + box(26.6, 35.55, 2.7, 10.25) + [38.13, 40.67, 43.21].map((y) => `<path d="M26.6 ${y}h2.7" stroke="${SILK}" stroke-width=".13"/>`).join('')
      + J2.map(([, label, y, sq]) => (sq ? `<rect x="27.13" y="${r2(y - 0.8)}" width="1.6" height="1.6" fill="${TIN}"/>` : `<circle cx="27.93" cy="${y}" r=".82" fill="${TIN}"/>`) + `<circle cx="27.93" cy="${y}" r=".42" fill="#e3e5e6"/>` + txt(25.65, y, label, 0.9, 90)).join('')
      + txt(29.9, 37, 'J2', 0.8) + txt(30, 44.7, 'J11', 0.8)
      + ufl(32.87, 43.05) + txt(34.2, 46.45, 'GPS ANTA', 0.9) + txt(37.2, 45.85, 'J5', 0.9)
      + `<path d="M25.2 48.3H29.6V51H26L25.2 50.2Z" fill="none" stroke="${SILK}" stroke-width=".15"/><path d="M26.2 49.65H28.7M26.75 49.2l-.55.45.55.45M28.15 49.2l.55.45-.55.45" fill="none" stroke="${SILK}" stroke-width=".15"/>`
      + txt(27.85, 52.05, 'SIMCARD', 1.3, 180, ' textLength="7" lengthAdjust="spacingAndGlyphs"')
      // bawah tengah: pasif kolom, IC proteksi SIM (SOT-23-6)
      + [[20.08, 38.2, 'c'], [20.08, 41.4, 'r'], [20.08, 44.5, 'r'], [20.08, 47.35, 'r'], [21.9, 41.4, 'r'], [21.9, 44.5, 'c'], [21.9, 47.35, 'c']].map(([x, y, k]) => smd(x, y, true, k)).join('')
      + txt(21.6, 39.2, 'C35', 0.75) + txt(23.1, 40.45, 'R18', 0.75) + txt(23.4, 42, 'C4', 0.75) + txt(23.1, 43.2, 'R15', 0.75) + txt(23.5, 45.3, 'C2', 0.75) + txt(19.9, 49.2, 'R11', 0.75) + txt(21.9, 49.2, 'C1', 0.75)
      + [50.85, 51.8, 52.75].map((y) => `<rect x="19.6" y="${r2(y - 0.2)}" width=".8" height=".4" fill="${TIN}"/><rect x="22.1" y="${r2(y - 0.2)}" width=".8" height=".4" fill="${TIN}"/>`).join('')
      + `<rect x="20.4" y="50.4" width="1.7" height="2.75" rx=".1" fill="#1e1e20"/><path d="M22.55 53.25l.4.65h-.8z" fill="${SILK}"/>` + txt(18.6, 53.55, 'J8', 0.8) + txt(11.2, 36.05, 'J7', 0.8)
      + simc + module + jst;
    const svg = svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${MMPX}) translate(${OX} ${OY})">${body}</g>`);
    const at = (id, label, x, y) => ({ id, label, x: r2((x + OX) * MMPX), y: r2((y + OY) * MMPX) });
    const pins = [['VCC', 'VCC (5V)'], ['TX', 'TX'], ['GND', 'GND'], ['RX', 'RX'], ['P5', 'Pin 5']].map(([id, label], k) => at(id, label, PX[k], PY))
      .concat([at('GPS_ANT', 'GPS ANT (J5)', 32.87, 43.05), at('GSM_ANT', 'GSM ANT (J3)', 11.4, 2.4)],
        J2.map(([id, label, y]) => at(id, label, 27.93, y)), [at('PWRKEY', 'PWRKEY', 2.5, 26.45), at('DTR', 'DTR', 2.5, 29.43)]);
    const mm = (x, y) => [r2(x + OX), r2(y + OY)];
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg, pins, internal: [['GND', 'GND_J2']],
      marks: { net: mm(40.45, 32.7), sta: mm(40.45, 34.7), pps: mm(40.45, 36.7) } };
  }

  // AD Keyboard 5 tombol milik pengguna (PCB hitam ±68 × 33 mm, sama dengan data Botland/Fluxworkshop). Tata letak
  // diambil dari ukuran foto modul di Studio (basis 300 × 148; header P1 pitch 2,54 mm = 11,15 satuan):
  // SW5 di kiri, SW4/SW2/SW3/SW1 membentuk silang, header P1 GND-VCC-OUT di kiri atas. Tombol taktil 12 × 12 mm.
  const ADKEY_CAPS = [[263, 69], [199, 37], [200.5, 103.6], [135, 70.3], [35.4, 74]];   // SW1..SW5
  function adKeyboard() {
    const U = 2.54 / 11.15, K = MMPX * U, W = 300, H = 148;   // 1 satuan basis = 0,228 mm
    const font = `font-family="'Liberation Sans',Arial,Helvetica,sans-serif"`;
    const ink = '#4a3a00', KIND = ['kanan', 'atas', 'bawah', 'kiri', 'ok'];   // SW1..SW5, tanda = fungsi tombol (sama dengan Studio)
    const sw = ([x, y], k) => `<rect x="${x - 27}" y="${y - 27}" width="54" height="54" rx="3" fill="#2a2b2f" stroke="#52525b"/>`
      + [[-26, -26], [20, -26], [-26, 20], [20, 20]].map(([dx, dy]) => `<rect x="${x + dx}" y="${y + dy}" width="6" height="6" fill="#a1a1aa"/>`).join('')
      + `<circle cx="${x}" cy="${y}" r="28" fill="#d4a017"/><circle cx="${x}" cy="${y - 2}" r="26" fill="#facc15"/>`
      + `<ellipse cx="${x - 8}" cy="${y - 11}" rx="10" ry="5" fill="#fde68a" opacity="0.7"/>`
      + (KIND[k] === 'ok' ? `<text x="${x}" y="${y + 3}" ${font} font-size="14" font-weight="800" fill="${ink}" text-anchor="middle">OK</text>`
        : `<polygon points="${({ kanan: [[-6, -9], [9, 0], [-6, 9]], kiri: [[6, -9], [-9, 0], [6, 9]], atas: [[-9, 6], [0, -9], [9, 6]], bawah: [[-9, -6], [0, 9], [9, -6]] })[KIND[k]].map(([dx, dy]) => `${x + dx},${y - 2 + dy}`).join(' ')}" fill="${ink}"/>`);
    const labels = [['SW1', 262, 108], ['SW2', 199, 8.5], ['SW3', 200.5, 140], ['SW4', 134, 110], ['SW5', 35, 112]];
    const svg = svgWrap(r2(W * K), r2(H * K), `<g transform="scale(${r2(K)})">
      <rect x="1" y="1" width="298" height="146" rx="4" fill="#141416" stroke="#2c2d31" stroke-width="1.5"/>
      ${[[13, 13], [287, 13], [13, 135], [287, 135]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="#f4f4f5"/><circle cx="${x}" cy="${y}" r="4.5" fill="#1f2937"/>`).join('')}
      ${[['R2', 217.4, 74.6], ['R4', 179, 74.6], ['C1', 145, 39], ['R3', 158.5, 116], ['R1', 85, 60], ['R5', 85, 90]].map(([t, x, y]) => `<rect x="${x - 5}" y="${y - 3}" width="10" height="6" rx="1" fill="#e4e4e7"/><text x="${x + 8}" y="${y + 2.5}" ${font} font-size="5.5" fill="#f4f4f5">${t}</text>`).join('')}
      ${ADKEY_CAPS.map(sw).join('')}
      ${labels.map(([t, x, y]) => `<text x="${x}" y="${y}" ${font} font-size="8" font-weight="700" fill="#f4f4f5" text-anchor="middle">${t}</text>`).join('')}
      <rect x="30" y="6" width="37" height="15" rx="1" fill="#1f1f22" stroke="#3f3f46"/>
      ${[37.4, 48.6, 59.7].map((x) => `<rect x="${x - 2.5}" y="10.8" width="5" height="5" fill="#c9a227"/>`).join('')}
      <text x="74" y="17" ${font} font-size="8" font-weight="700" fill="#f4f4f5">P1</text></g>`);
    const pins = [['GND', 'GND', 37.4], ['VCC', 'VCC (3.3V)', 48.6], ['OUT', 'OUT', 59.7]].map(([id, label, x]) => ({ id, label, x: r2(x * K), y: r2(13.3 * K) }));
    return { w: r2(W * K), h: r2(H * K), svg, pins, marks: { caps: ADKEY_CAPS.map(([x, y]) => [r2(x * K), r2(y * K)]), capR: r2(26 * K) } };
  }

  // Solenoid kunci 12 V tipe frame (gambar Studio, basis 170 × 66): lidah miring kiri, koil biru, blok kuningan,
  // kabel bawaan keluar dari koil ke ujung timah di kanan (warna mengikuti Studio). `alt` = bertegangan (lidah masuk).
  function solenoidLock() {
    const W = 170, H = 66;
    const draw = (pulled) => studioArt(W, H, `
      ${studioLead([98, 16], [164, 22], '#111113', 2.8, '#52525b')}${studioLead([106, 16], [164, 42], '#dc2626', 3)}
      <polygon points="4,46 30,16 46,16 46,54 4,54" fill="#cfd4da" stroke="#7b838d" stroke-width="1.5" stroke-linejoin="round" transform="translate(${pulled ? 28 : 0} 0)"/>
      <rect x="46" y="8" width="86" height="52" rx="2" fill="#b9bfc7" stroke="#6b7280" stroke-width="1.5"/>
      <rect x="52" y="14" width="74" height="40" rx="1" fill="#8e959e"/>
      <rect x="58" y="16" width="62" height="36" rx="5" fill="${pulled ? '#3b82f6' : '#1d4ed8'}" stroke="${pulled ? '#93c5fd' : '#1e3a8a'}" stroke-width="${pulled ? 2.5 : 1.2}"/>
      <rect x="62" y="20" width="54" height="8" rx="3" fill="#3b82f6" opacity="0.6"/>
      <rect x="132" y="27" width="11" height="14" rx="2" fill="#b7791f" stroke="#7c4a12" stroke-width="1"/>`);
    return { w: r2(W * SK), h: r2(H * SK), svg: draw(false), alt: draw(true), pins: [studioPin('SOL_POS', '+', 164, 22), studioPin('SOL_NEG', '−', 164, 42)] };
  }
  // Saklar tekan-kunci (latching) merah PBS-11A, panel Ø12 mm, tampak samping: tutup merah, bezel hitam, mur,
  // badan berulir, dua kaki solder. Ukuran total 30 × 16 mm (data penjual); proporsi dari foto produk.
  function pushLatch() {
    const W = 16, H = 30.6;
    const draw = (on) => svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${MMPX})">
      ${[5.3, 10.7].map((x) => `<rect x="${r2(x - 1.3)}" y="24" width="2.6" height="6.2" rx=".3" fill="#c9cbcc" stroke="#8c8f91" stroke-width=".15"/><circle cx="${x}" cy="28.4" r=".6" fill="#3a3d41"/>`).join('')}
      <rect x="2.75" y="18.4" width="10.5" height="6" rx=".6" fill="#1d1d1f"/>
      <rect x="2" y="12" width="12" height="6.6" fill="#232326"/>
      ${[12.9, 14.1, 15.3, 16.5, 17.7].map((y) => `<path d="M2 ${y}h12" stroke="#3a3a3e" stroke-width=".35"/>`).join('')}
      <rect x=".9" y="10" width="14.2" height="2.2" fill="#c3c7cb" stroke="#80868c" stroke-width=".15"/><path d="M8 10v2.2" stroke="#80868c" stroke-width=".2"/>
      <path d="M.2 10V7.6Q.2 4.6 3.4 4.6H12.6Q15.8 4.6 15.8 7.6V10Z" fill="#1c1c1e"/>
      <rect x="3.1" y="${on ? 2.2 : 0.4}" width="9.8" height="${on ? 2.6 : 4.4}" rx="1.4" fill="#d32222"/>
      <rect x="4" y="${on ? 2.6 : 0.9}" width="3" height="${on ? 1 : 1.6}" rx=".5" fill="#f26b6b" opacity=".6"/></g>`);
    const pins = [['ATAS', '+', 5.3], ['BAWAH', 'BAWAH', 10.7]].map(([id, label, x]) => ({ id, label, x: r2(x * MMPX), y: r2(29.6 * MMPX) }));
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg: draw(false), alt: draw(true), pins };
  }
  // Pak baterai Li-ion 3S (3 × 18650 seri, berdampingan) berbungkus PVC biru, kabel merah (+) / hitam (−) keluar
  // dari ujung kanan. Ukuran pak ±66,5 × 57 mm (sel 18650: Ø18,4 × 65,2 mm). Tegangan ikut slider "Baterai" Lab.
  function pack3s() {
    const L = 66.5, D = 19, W = L + 12, H = 3 * D;
    const cell = (k) => `<rect x="0" y="${k * D}" width="${L}" height="${D}" rx="3.2" fill="#2f7fd8" stroke="#1d5fae" stroke-width=".3"/>`
      + `<rect x="2" y="${r2(k * D + 3.2)}" width="${L - 4}" height="3.4" rx="1.7" fill="#ffffff" opacity=".18"/>`
      + `<rect x="2" y="${r2(k * D + 14)}" width="${L - 4}" height="3" rx="1.5" fill="#0f3f80" opacity=".25"/>`;
    const svg = svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${MMPX})">
      <path d="M${L} 9.5C${L + 6} 9.5 ${L + 5} 9.5 ${L + 11} 9.5" fill="none" stroke="#d62a2a" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M${L} 47.5C${L + 6} 47.5 ${L + 5} 47.5 ${L + 11} 47.5" fill="none" stroke="#1b1b1b" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M${L + 9.6} 9.5h1.8M${L + 9.6} 47.5h1.8" stroke="#c9cbcc" stroke-width="1.3"/>
      ${[0, 1, 2].map(cell).join('')}</g>`);
    const pin = (id, label, y) => ({ id, label, x: r2((L + 11.2) * MMPX), y: r2(y * MMPX) });
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg, pins: [pin('MERAH', '+', 9.5), pin('HITAM', '−', 47.5)] };
  }
  // Modul charger Type-C → 3S 12,6 V 1A (booster), PCB hitam 35 × 18 mm. Tata letak dari foto produk (Robu SKU 1794303):
  // pad VIN/GND kiri, USB-C kiri, induktor "100", dioda SS34, 2 IC SOP-8, LED OK/CR, pad GND/BAT kanan.
  function charger3s() {
    const W = 36.5, H = 17.9, OX = 1.4, font = `font-family="'Liberation Sans',Arial,sans-serif"`, SILK = '#e8e8e8', TIN = '#c9cccd';
    const txt = (x, y, s, size = 1.25, rot = -90) => `<text x="${x}" y="${y}" ${font} font-size="${size}" font-weight="700" fill="${SILK}" text-anchor="middle" dominant-baseline="central" transform="rotate(${rot} ${x} ${y})">${s}</text>`;
    const sop8 = (cx, cy) => [-1.905, -0.635, 0.635, 1.905].map((d) => `<rect x="${r2(cx + d - 0.22)}" y="${r2(cy - 3)}" width=".44" height="1.05" fill="${TIN}"/><rect x="${r2(cx + d - 0.22)}" y="${r2(cy + 1.95)}" width=".44" height="1.05" fill="${TIN}"/>`).join('')
      + `<rect x="${r2(cx - 2.45)}" y="${r2(cy - 1.95)}" width="4.9" height="3.9" rx=".2" fill="#1d1d1f"/><circle cx="${r2(cx - 1.8)}" cy="${r2(cy + 1.3)}" r=".25" fill="#333"/>`;
    const smd = (cx, cy, w, h, body, ends = true) => `<rect x="${r2(cx - w / 2)}" y="${r2(cy - h / 2)}" width="${w}" height="${h}" fill="${body}"/>`
      + (ends ? `<rect x="${r2(cx - w / 2)}" y="${r2(cy - h / 2)}" width="${w}" height=".4" fill="${TIN}"/><rect x="${r2(cx - w / 2)}" y="${r2(cy + h / 2 - 0.4)}" width="${w}" height=".4" fill="${TIN}"/>` : '')
      + `<rect x="${r2(cx - w / 2 - 0.3)}" y="${r2(cy - h / 2 - 0.3)}" width="${r2(w + 0.6)}" height="${r2(h + 0.6)}" fill="none" stroke="${SILK}" stroke-width=".12"/>`;
    const hole = (x, y, r) => `M${r2(x - r)} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
    const svg = svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${MMPX}) translate(${OX} 0)">
      <path d="M0 0H35.1V17.9H0Z${hole(33.5, 1.98, 1.2)}${hole(33.5, 16.15, 1.2)}" fill="#151515" fill-rule="evenodd"/>
      <path d="${hole(33.5, 1.98, 1.65)}${hole(33.5, 1.98, 1.2)}${hole(33.5, 16.15, 1.65)}${hole(33.5, 16.15, 1.2)}" fill="${TIN}" fill-rule="evenodd"/>
      ${[[1.18, 1.44], [1.18, 16.4]].map(([x, y]) => `<rect x="${r2(x - 0.8)}" y="${r2(y - 0.8)}" width="1.6" height="1.6" fill="${TIN}"/><circle cx="${x}" cy="${y}" r=".4" fill="#f1f1f1"/>`).join('')}
      ${txt(3.2, 1.95, 'VIN')}${txt(3.2, 15.9, 'GND')}
      <rect x="4.6" y="5.6" width="2.3" height="7.6" fill="${TIN}" opacity=".7"/>
      <rect x="-1.3" y="4.95" width="7.2" height="8.9" rx="1.1" fill="#c7c9cc" stroke="#8e9296" stroke-width=".2"/>
      <rect x="-1.3" y="4.95" width="1.1" height="8.9" rx=".5" fill="#9fa3a7"/><path d="M1 6.2h4M1 12.6h4" stroke="#a9adb1" stroke-width=".3"/>
      ${[7.86, 10, 11.87].map((x) => smd(x, 2.7, 1.25, 2.4, '#b39a7c')).join('')}
      ${txt(6.9, 7.06, 'RCS', 1.15)}
      <rect x="8.1" y="5.6" width="1.1" height="1.1" fill="${TIN}"/><rect x="8.1" y="8.3" width="1.1" height="1.1" fill="${TIN}"/>${smd(10.96, 7.33, 1.25, 2.5, '#1f1f21')}
      ${sop8(16.2, 5.72)}${sop8(22.03, 5.72)}
      ${[25.7, 27.8].map((x) => smd(x, 3.5, 0.9, 1.7, '#f1f1ec') + smd(x, 7.33, 0.9, 1.7, '#1f1f21')).join('')}
      ${[25.7, 27.8].map((x) => `<text x="${x}" y="7.33" ${font} font-size=".55" fill="#ddd" text-anchor="middle" dominant-baseline="central" transform="rotate(90 ${x} 7.33)">472</text>`).join('')}
      <text x="25.6" y="1.25" ${font} font-size="1.25" font-weight="700" fill="${SILK}" text-anchor="middle" dominant-baseline="central">OK</text>
      <text x="28.1" y="1.25" ${font} font-size="1.25" font-weight="700" fill="${SILK}" text-anchor="middle" dominant-baseline="central">CR</text>
      <rect x="7.3" y="10.3" width="1.3" height="7" fill="${TIN}"/><rect x="14.6" y="10.3" width="1.3" height="7" fill="${TIN}"/>
      <rect x="7.8" y="10.5" width="7.6" height="6.9" rx=".6" fill="#5c5c5e" stroke="#3a3a3c" stroke-width=".2"/>
      <text x="11.6" y="13.95" ${font} font-size="1.9" fill="#2c2c2e" text-anchor="middle" dominant-baseline="central" transform="rotate(180 11.6 13.95)">100</text>
      <rect x="16.4" y="12.2" width="6.4" height="3.6" fill="none" stroke="${SILK}" stroke-width=".15"/>
      <rect x="16.7" y="13" width="1.3" height="2" fill="${TIN}"/><rect x="21.2" y="13" width="1.3" height="2" fill="${TIN}"/>
      <rect x="17.5" y="12.7" width="4.3" height="2.6" fill="#1e1e20"/><rect x="17.7" y="12.7" width=".45" height="2.6" fill="#8e9092"/>
      <text x="19.85" y="14" ${font} font-size="1.1" fill="#d8d8d8" text-anchor="middle" dominant-baseline="central" transform="rotate(180 19.85 14)">SS34</text>
      <text x="19.6" y="16.6" ${font} font-size="1.05" fill="${SILK}" text-anchor="middle" dominant-baseline="central">D1</text>
      ${[24.4, 26.8, 29.25].map((x) => smd(x, 14.2, 1.7, 3.3, '#8a6a55')).join('')}
      ${[[4.5, 8.5], [9.6, 13.5]].map(([a, b]) => `<rect x="31.9" y="${a}" width="3" height="${r2(b - a)}" fill="${TIN}"/><circle cx="33.2" cy="${r2((a + b) / 2)}" r=".5" fill="#8f9396"/>`).join('')}
      ${txt(30.9, 2.4, 'GND')}${txt(30.9, 15.3, 'BAT')}</g>`);
    const at = (id, label, x, y) => ({ id, label, x: r2((x + OX) * MMPX), y: r2(y * MMPX) });
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg, internal: [['VIN_NEG', 'BAT_NEG']],
      pins: [at('VIN_POS', 'VIN (5V)', 1.18, 1.44), at('VIN_NEG', 'GND', 1.18, 16.4), at('BAT_NEG', 'B− (GND)', 33.2, 6.5), at('BAT_POS', 'B+ (BAT)', 33.2, 11.55)],
      marks: { ok: [25.7 + OX, 3.5], cr: [27.8 + OX, 3.5] } };
  }
  // Modul sensor tegangan 0–25 V (pembagi 30 kΩ "3002" / 7,5 kΩ "7501"), PCB biru 25,8 × 12,6 mm, terminal sekrup
  // 5 mm (GND atas, VCC bawah), header S / + (tidak tersambung) / −. Tata letak dari foto Components101.
  function voltageSensor() {
    const W = 25.8, H = 12.6, font = `font-family="'DejaVu Sans Mono','Liberation Mono',monospace"`, SILK = '#eef3ff', TIN = '#c9cccd';
    const res = (cy, code) => `<rect x="18.3" y="${r2(cy - 2.05)}" width="1.25" height="4.1" fill="none" stroke="${SILK}" stroke-width=".13"/>`
      + `<rect x="18.4" y="${r2(cy - 1.7)}" width="1.05" height="3.4" fill="#1d1d1f"/><rect x="18.4" y="${r2(cy - 1.7)}" width="1.05" height=".5" fill="${TIN}"/><rect x="18.4" y="${r2(cy + 1.2)}" width="1.05" height=".5" fill="${TIN}"/>`
      + `<text x="18.92" y="${cy}" ${font} font-size=".7" fill="#e6e6e6" text-anchor="middle" dominant-baseline="central" transform="rotate(90 18.92 ${cy})">${code}</text>`;
    const vias = Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return `<circle cx="${r2(13.85 + 2.52 * Math.cos(a))}" cy="${r2(6.03 + 2.52 * Math.sin(a))}" r=".55" fill="#f4f4f4"/>`; }).join('');
    const svg = svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${MMPX})">
      <rect width="${W}" height="${H}" fill="#1747b5" stroke="#0e3389" stroke-width=".12"/>
      <text x=".75" y="3" ${font} font-size="1" fill="${SILK}" text-anchor="middle" dominant-baseline="central" transform="rotate(-90 .75 3)">GND</text>
      <text x=".75" y="10.3" ${font} font-size="1" fill="${SILK}" text-anchor="middle" dominant-baseline="central" transform="rotate(-90 .75 10.3)">VCC</text>
      <path d="M2.2 .7H9.9V11.5H2.2" fill="none" stroke="${SILK}" stroke-width=".15"/>
      <text x="10.4" y="1.28" ${font} font-size="1.3" fill="${SILK}" textLength="13.2" lengthAdjust="spacingAndGlyphs">Voltage Sensor</text>
      <text x="10.4" y="11.45" ${font} font-size="1.3" fill="${SILK}" textLength="7.7" lengthAdjust="spacingAndGlyphs">VCC (25V)</text>
      <circle cx="13.85" cy="6.03" r="3.55" fill="#cfa640"/>${vias}<circle cx="13.85" cy="6.03" r="1.62" fill="#f4f4f4"/>
      ${res(3.97, '3002')}${res(9.9, '7501')}
      <rect x="21" y="2.86" width="2.6" height="7.64" fill="none" stroke="${SILK}" stroke-width=".13"/><path d="M21 5.4h2.6M21 7.9h2.6" stroke="${SILK}" stroke-width=".13"/>
      <text x="22.06" y="4.05" ${font} font-size="1.4" font-weight="700" fill="${SILK}" text-anchor="middle" dominant-baseline="central">S</text>
      <text x="22.06" y="6.75" ${font} font-size="1.4" font-weight="700" fill="${SILK}" text-anchor="middle" dominant-baseline="central">+</text>
      <text x="22.06" y="9.2" ${font} font-size="1.4" font-weight="700" fill="${SILK}" text-anchor="middle" dominant-baseline="central">−</text>
      <rect x="23.3" y="2.62" width="2.5" height="7.62" fill="#1b1b1d"/>${[3.89, 6.43, 8.97].map((y) => `<rect x="24.23" y="${r2(y - 0.32)}" width=".64" height=".64" fill="#c9b27a"/>`).join('')}
      <rect x="1.18" y="1.53" width="8.21" height="9.92" rx=".3" fill="#2a63d6" stroke="#173f99" stroke-width=".15"/>
      <rect x="6.3" y="1.53" width="3.09" height="9.92" fill="#2457c4"/><path d="M1.4 6.76H5.8" stroke="#123a8f" stroke-width=".55"/>
      ${[4.27, 9.24].map((y) => `<circle cx="4.77" cy="${y}" r="1.45" fill="#c9ccd0" stroke="#8d9196" stroke-width=".15"/><path d="M3.95 ${y}h1.64M4.77 ${r2(y - 0.82)}v1.64" stroke="#6e7378" stroke-width=".35"/><circle cx="7.48" cy="${r2(y + 0.1)}" r=".42" fill="#0f2a66"/>`).join('')}</g>`);
    const at = (id, label, x, y) => ({ id, label, x: r2(x * MMPX), y: r2(y * MMPX) });
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg, internal: [['VIN_NEG', 'GND']],
      pins: [at('VIN_NEG', 'GND (IN−)', 4.77, 4.27), at('VIN_POS', 'VCC (IN+ 0–25V)', 4.77, 9.24), at('OUT', 'S', 24.55, 3.89), at('NC', '+ (NC)', 24.55, 6.43), at('GND', '−', 24.55, 8.97)] };
  }
  // Antena GPS aktif 28 dB (datasheet Chang Hong / Adafruit 960): badan hitam 41,2 × 38,5 × 13,3 mm bertepi miring,
  // kabel RG174 hitam (aslinya 5 m, digambar pendek) dengan steker SMA male berlapis emas.
  function gpsAntenna() {
    const BX = 28, W = BX + 41.2 + 0.5, H = 56;
    const svg = svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${MMPX})">
      <path d="M${BX + 1} 19.2C20 19.2 22 50 15 50" fill="none" stroke="#111" stroke-width="2.8" stroke-linecap="round"/>
      <rect x="10.5" y="47.9" width="5" height="4.2" rx=".5" fill="#d4a93a" stroke="#8a6a12" stroke-width=".2"/>
      <rect x="6.4" y="47" width="4.2" height="6" fill="#e2bd52" stroke="#8a6a12" stroke-width=".2"/>
      <path d="M1.6 45.4h4.8v9.2H1.6z" fill="#d9b03f" stroke="#8a6a12" stroke-width=".2"/><path d="M1.6 47.7h4.8M1.6 52.3h4.8" stroke="#a88424" stroke-width=".25"/>
      <rect x=".4" y="49.5" width="1.3" height="1" fill="#e8d79a"/>
      <rect x="${BX}" y="0" width="41.2" height="38.5" rx="4.5" fill="#1d1e20" stroke="#0d0d0e" stroke-width=".3"/>
      <rect x="${BX + 5}" y="5" width="31.2" height="28.5" rx="3" fill="#2a2b2e"/>
      <path d="M${BX + 0.8} 0.8L${BX + 5.6} 5.6M${BX + 40.4} 0.8L${BX + 35.6} 5.6M${BX + 0.8} 37.7L${BX + 5.6} 32.9M${BX + 40.4} 37.7L${BX + 35.6} 32.9" stroke="#2f3033" stroke-width=".35"/></g>`);
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg, pins: [{ id: 'SMA', label: 'SMA', x: r2(1 * MMPX), y: r2(50 * MMPX) }] };
  }

  // Baterai LiPo 1S 3,7 V 7000 mAh, sel kantong "806095" (datasheet DNK806095: 60 × 97 × 8 mm, PCM di ujung tab,
  // kabel merah/hitam keluar di satu sudut ujung tab, opsi kabel lepas/flying leads). Digambar mendatar, ujung tab di kanan;
  // kantong aluminium perak + selotip kapton kuning menutup PCM. Tegangan ikut slider "Baterai" Lab (proyek 1 sel).
  function lipo1s() {
    const L = 97, H = 60, T = 91.6, W = L + 14.5;
    const svg = svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${MMPX})">
      <defs><linearGradient id="lipoFoil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e4e7ea"/><stop offset=".45" stop-color="#cfd3d7"/><stop offset="1" stop-color="#b9bec3"/></linearGradient></defs>
      <path d="M${L - 0.5} 3.2C${L + 5} 3.2 ${L + 6} 3.2 ${L + 12.5} 3.2" fill="none" stroke="#d62a2a" stroke-width="1.3" stroke-linecap="round"/>
      <path d="M${L - 0.5} 5.2C${L + 6} 5.2 ${L + 5} 13 ${L + 12.5} 13" fill="none" stroke="#1b1b1b" stroke-width="1.3" stroke-linecap="round"/>
      <path d="M${L + 11} 3.2h2.4M${L + 11} 13h2.4" stroke="#c9cbcc" stroke-width="1.05"/>
      <rect x="0" y="0" width="${T + 2}" height="${H}" rx="2.2" fill="url(#lipoFoil)" stroke="#9aa0a6" stroke-width=".3"/>
      <rect x="1.4" y="1.4" width="${T - 1.6}" height="${H - 2.8}" rx="1.6" fill="none" stroke="#a9aeb3" stroke-width=".35"/>
      <rect x="4" y="6" width="${T - 10}" height="3.2" rx="1.6" fill="#ffffff" opacity=".35"/>
      <rect x="${T - 1}" y=".4" width="${L - T + 0.6}" height="${H - 0.8}" rx=".8" fill="#e8b417" fill-opacity=".92" stroke="#b8860b" stroke-width=".25"/>
      <path d="M${T + 0.4} 4L${T + 4.6} 7M${T + 0.4} 30L${T + 4.6} 34M${T + 0.4} 50L${T + 4.6} 53" stroke="#f7d65a" stroke-width=".6" opacity=".8"/>
      <g font-family="'Liberation Sans',Arial,sans-serif" fill="#41464b" text-anchor="middle">
        <text x="${T / 2}" y="25" font-size="5" font-weight="700">806095 3.7V</text>
        <text x="${T / 2}" y="33" font-size="4.2">7000mAh 25.9Wh</text>
        <text x="${T / 2}" y="40" font-size="3">Li-Polymer · PCM</text>
        <text x="${T - 6}" y="8.6" font-size="4.6" font-weight="700">⊕</text>
        <text x="${T - 6}" y="${H - 4}" font-size="4.6" font-weight="700">⊖</text></g></g>`);
    const pin = (id, label, y) => ({ id, label, x: r2((L + 12.8) * MMPX), y: r2(y * MMPX) });
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg, pins: [pin('MERAH', '+ (merah)', 3.2), pin('HITAM', '− (hitam)', 13)] };
  }
  // Modul LX-LCBST: charger Li-ion 1S TP4056 (USB-C) + boost MT3608 4–28 V bertrimpot, PCB hitam 23,7 × 18,5 mm.
  // Tata letak dari foto tampak atas/bawah penjual (ElectroX BD, Abra PSM-187): USB-C di kiri atas, LED, dioda SS34,
  // trimpot, induktor "100"; pad lubang B− · 电池 · B+ · − · + di tepi bawah; pad IN−/IN+ (5 V) di SISI BELAKANG
  // di bawah USB-C (digambar garis putus-putus).
  function chargerLcbst() {
    const W = 23.7, BH = 18.5, OY = 1.7, H = BH + OY, SILK = '#ececec', TIN = '#c9cccd';
    const font = `font-family="'Liberation Sans',Arial,sans-serif"`;
    const cjk = `font-family="'Noto Sans CJK SC','Noto Sans CJK JP','Noto Serif CJK SC','Microsoft YaHei',sans-serif"`;
    const chip = (x, y, w, h, body, vert = true) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${body}"/>`
      + (vert ? `<rect x="${x}" y="${y}" width="${w}" height="${r2(h * 0.2)}" fill="${TIN}"/><rect x="${x}" y="${r2(y + h * 0.8)}" width="${w}" height="${r2(h * 0.2)}" fill="${TIN}"/>`
        : `<rect x="${x}" y="${y}" width="${r2(w * 0.2)}" height="${h}" fill="${TIN}"/><rect x="${r2(x + w * 0.8)}" y="${y}" width="${r2(w * 0.2)}" height="${h}" fill="${TIN}"/>`);
    const code = (x, y, s, rot) => `<text x="${x}" y="${y}" ${font} font-size=".42" fill="#e6e6e6" text-anchor="middle" dominant-baseline="central"${rot ? ` transform="rotate(${rot} ${x} ${y})"` : ''}>${s}</text>`;
    const pad = (x) => `<rect x="${r2(x - 1)}" y="16.26" width="2" height="2" fill="${TIN}"/><circle cx="${x}" cy="17.26" r=".55" fill="#f4f4f4"/>`;
    const svg = svgWrap(r2(W * MMPX), r2(H * MMPX), `<g transform="scale(${MMPX}) translate(0 ${OY})">
      <path d="M.25 0H${r2(W - 0.25)}Q${W} 0 ${W} .25V2.2A.8 .8 0 0 0 ${W} 3.8V${r2(BH - 0.25)}Q${W} ${BH} ${r2(W - 0.25)} ${BH}H.25Q0 ${BH} 0 ${r2(BH - 0.25)}V3.8A.8 .8 0 0 0 0 2.2V.25Q0 0 .25 0Z" fill="#151515"/>
      <rect x="1.35" y=".56" width=".73" height="5.4" rx=".3" fill="#b89a52"/><rect x="10.3" y=".56" width=".73" height="5.4" rx=".3" fill="#b89a52"/>
      ${[3.18, 4.46, 5.73, 6.83, 7.92, 9.02].map((x) => `<rect x="${r2(x - 0.28)}" y="5.25" width=".56" height="1.32" fill="${TIN}"/>`).join('')}
      <rect x="1.72" y="-1.69" width="8.69" height="7.13" rx=".55" fill="#c3c6c9" stroke="#8d9195" stroke-width=".12"/>
      <rect x="2.1" y="-1.5" width="7.9" height="1.6" rx=".5" fill="#dfe1e3"/><path d="M1.8 .02H10.35" stroke="#8d9195" stroke-width=".12"/>
      <rect x="3.9" y="3" width="1.1" height="1.9" rx=".25" fill="#aeb2b6"/><rect x="7.05" y="3" width="1.4" height="1.9" rx=".25" fill="#aeb2b6"/>
      ${[[4.12, 'IN+'], [8.18, 'IN−']].map(([x]) => `<rect x="${r2(x - 0.92)}" y=".72" width="1.85" height="1.85" fill="none" stroke="#f5d76e" stroke-width=".16" stroke-dasharray=".35 .25"/>`).join('')}
      ${chip(11.83, .19, .95, 1.87, '#1c1c1e')}${code(12.3, 1.12, '512', 90)}
      ${chip(13.2, .19, .92, 2.44, '#e9ecef')}${chip(14.57, .19, .92, 2.44, '#e9ecef')}
      ${chip(16.14, .19, .81, 1.87, '#1c1c1e')}${code(16.55, 1.12, '122', 90)}${chip(17.24, .19, .91, 1.87, '#1c1c1e')}${code(17.7, 1.12, '104', 90)}
      ${chip(18.77, .56, 3.03, 1.24, '#b39a7c', false)}
      <rect x="15.6" y="3.19" width="6.02" height="2.63" fill="#2a2a2c"/><rect x="15.6" y="3.45" width=".75" height="2.1" fill="${TIN}"/><rect x="20.87" y="3.45" width=".75" height="2.1" fill="${TIN}"/>
      <text x="18.6" y="4.5" ${font} font-size="1.05" fill="#9a9a9a" text-anchor="middle" dominant-baseline="central" transform="rotate(180 18.6 4.5)">SS34</text>
      <rect x="12.75" y="3.8" width=".9" height=".6" fill="${TIN}"/><rect x="11.95" y="7.9" width=".7" height=".6" fill="${TIN}"/><rect x="13.8" y="7.9" width=".7" height=".6" fill="${TIN}"/>
      <rect x="11.75" y="4.25" width="2.95" height="3.75" rx=".25" fill="#e9e7e1" stroke="#a6a29a" stroke-width=".12"/>
      <circle cx="13.22" cy="5.95" r="1.05" fill="#c4c6c8" stroke="#8a8d90" stroke-width=".12"/><circle cx="13.22" cy="5.95" r=".33" fill="#7d8083"/>
      <path d="M12.62 5.95h1.2M13.22 5.35v1.2" stroke="#6b6e71" stroke-width=".2"/>
      <rect x="17.97" y="6.75" width="2.2" height=".6" fill="${TIN}"/><rect x="17.2" y="14.55" width="3.3" height=".5" fill="${TIN}"/>
      <rect x="15.23" y="7.2" width="7.2" height="7.51" rx=".6" fill="#8f9194" stroke="#6c6e71" stroke-width=".15"/>
      <rect x="15.55" y="7.5" width="6.56" height="6.9" rx=".45" fill="#a3a5a8"/>
      <text x="18.83" y="10.95" ${font} font-size="2.15" fill="#4a4c4f" text-anchor="middle" dominant-baseline="central" transform="rotate(90 18.83 10.95)">100</text>
      ${[12.1, 13.03, 13.98].map((x) => `<rect x="${r2(x - 0.2)}" y="9.05" width=".4" height=".9" fill="${TIN}"/><rect x="${r2(x - 0.2)}" y="11.82" width=".4" height=".9" fill="${TIN}"/>`).join('')}
      <rect x="11.76" y="9.94" width="2.56" height="1.88" fill="#1d1d1f"/>
      ${chip(10.12, 7.32, .73, 2.25, '#1c1c1e')}${code(10.49, 8.45, '215', 90)}${chip(10.12, 11.07, .73, 1.69, '#1c1c1e')}
      ${chip(11.47, 13.43, 2.04, .83, '#1c1c1e', false)}${code(12.49, 13.85, '215')}
      ${[8.07, 9.38, 10.69, 12].map((y) => `<rect x="2.26" y="${r2(y - 0.22)}" width="1.65" height=".44" fill="${TIN}"/><rect x="7.82" y="${r2(y - 0.22)}" width="1.57" height=".44" fill="${TIN}"/>`).join('')}
      <rect x="3.91" y="7.43" width="3.91" height="4.95" rx=".15" fill="#1d1d1f"/><circle cx="2.81" cy="7.05" r=".2" fill="${SILK}"/>
      ${chip(.26, 6.57, 2.19, .93, '#1c1c1e', false)}${code(1.35, 7.03, '0')}
      ${chip(1.17, 8.07, .73, 2.25, '#1c1c1e')}
      ${chip(.44, 11.07, 1.28, 3, '#b39a7c')}${chip(6.72, 13.06, 1.31, 3.26, '#b39a7c')}
      <rect x="4.55" y="12.76" width=".4" height=".8" fill="${TIN}"/>${[3.8, 4.75, 5.73].map((x) => `<rect x="${r2(x - 0.2)}" y="15.15" width=".4" height=".8" fill="${TIN}"/>`).join('')}
      <rect x="3.36" y="13.51" width="2.74" height="1.69" fill="#1d1d1f"/>
      ${chip(16.33, 16.32, 3.1, 1.5, '#b39a7c', false)}
      ${[1.17, 9.75, 13.66, 22.28].map(pad).join('')}
      <g ${font} font-weight="700" fill="${SILK}" text-anchor="middle" font-size="1.35">
        <text x="1.4" y="15.9">B−</text><text x="9.75" y="15.9">B+</text><text x="13.66" y="15.75">−</text><text x="22.17" y="15.9">+</text></g>
      <text x="5.55" y="17.95" ${cjk} font-size="1.45" font-weight="700" fill="${SILK}" text-anchor="middle">电池</text></g>`);
    const at = (id, label, x, y) => ({ id, label, x: r2(x * MMPX), y: r2((y + OY) * MMPX) });
    return { w: r2(W * MMPX), h: r2(H * MMPX), svg, internal: [['VIN_NEG', 'BAT_NEG'], ['OUT_NEG', 'BAT_NEG']],
      pins: [at('BAT_NEG', 'B− (baterai)', 1.17, 17.26), at('BAT_POS', 'B+ (baterai)', 9.75, 17.26), at('OUT_NEG', '− (OUT−)', 13.66, 17.26), at('OUT_POS', '+ (OUT+ boost)', 22.28, 17.26),
        at('VIN_POS', 'IN+ (belakang)', 4.12, 1.64), at('VIN_NEG', 'IN− (belakang)', 8.18, 1.64)],
      marks: { ok: [13.66, 1.41 + OY], cr: [15.03, 1.41 + OY] } };
  }

  // ---------------------------------------------------------------- definisi komponen buatan sendiri
  const D = [];
  const add = (id, name, category, description, build, sim, props) => D.push({ id, name, category, description, build, sim, props: props || {} });
  // Board E-LOTO asli: ESP32-DevKitC V4 dapat dipasang ke soket shield KhursLabs (seret mendekat → terkunci).
  add('esp32-devkitc-v4', 'ESP32-DevKitC V4 (38 pin)', 'E-LOTO', 'Board ESP32 Espressif 38 pin; seret ke soket shield KhursLabs untuk memasang', devkitC, 'mcu-esp32');
  add('tft-35-ili9488', 'TFT 3.5" SPI 480×320 (ILI9488)', 'E-LOTO', 'Modul MSP3520 merah, 14 pin J2 + pad SD J4; ukuran dari gambar teknik resmi', tft35, 'tft-ili9488');
  add('rfid-rdm6300', 'RFID RDM6300 125 kHz', 'E-LOTO', 'Pembaca kartu EM4100, UART 9600 (TX); klik saat simulasi untuk menempel kartu', rdm6300, 'rdm6300');
  add('rfid-coil-125k', 'Antena Koil RFID 125 kHz', 'E-LOTO', 'Koil 45 × 34 mm untuk RDM6300; colok ke P2 (ANT1/ANT2)', rfidCoil, 'rfid-coil');
  add('sim808-module', 'Modul GSM/GPS SIM808 (JST 5 pin)', 'E-LOTO', 'Papan SIM808 43 × 54 mm + regulator MIC29302; LED NET/STA/PPS hidup saat diberi 5–12 V', sim808, 'sim808');
  add('ad-keyboard-5', 'AD Keyboard 5 Tombol', 'E-LOTO', 'Tangga resistor, satu keluaran analog (OUT → ADC); klik & tahan tombol saat simulasi', adKeyboard, 'adkey');
  add('solenoid-lock-12v', 'Solenoid Door Lock 12V', 'E-LOTO', 'Kunci solenoid 12 V (±650 mA); slug tertarik saat diberi 9–12 V', solenoidLock, 'solenoid-lock');
  add('push-latch-red', 'Saklar ON/OFF Merah (PBS-11A)', 'E-LOTO', 'Tombol tekan-kunci Ø12 mm, 2 kaki; klik saat simulasi untuk ON/OFF', pushLatch, 'latch-switch');
  add('battery-3s-pack', 'Baterai Biru 12 V · Li-ion 3S', 'E-LOTO', '3 × 18650 seri (11,1 V nominal, 12,6 V penuh); tegangan ikut slider Baterai', pack3s, 'pack3s');
  add('charger-typec-3s', 'Charger Type-C → 3S 12,6 V 1A', 'E-LOTO', 'Modul booster pengisi 3S; colok USB-C lewat sakelar Charger', charger3s, 'charger3s');
  add('voltage-sensor-25v', 'Sensor Tegangan 0–25 V (×5)', 'E-LOTO', 'Pembagi 30 kΩ / 7,5 kΩ: S = VCC ÷ 5', voltageSensor, 'vsensor');
  add('gps-antenna-active', 'Antena GPS Aktif 28 dB (SMA)', 'E-LOTO', 'Antena 1575,42 MHz 41 × 38,5 mm; colok ke GPS ANT SIM808 (perlu adaptor SMA→u.FL)', gpsAntenna, 'gps-antenna');
  add('lipo-1s-7000', 'Baterai LiPo 1S 3,7 V 7000 mAh', 'E-LOTO', 'Sel kantong 806095 (60 × 97 mm) ber-PCM; tegangan ikut slider Baterai (2,7–4,3 V)', lipo1s, 'lipo1s');
  add('charger-lx-lcbst', 'Charger LX-LCBST (TP4056 + Boost)', 'E-LOTO', 'Charger 1S USB-C 1 A + boost MT3608 (OUT diset 12 V); colok USB lewat sakelar Charger', chargerLcbst, 'lcbst', { vout: 12 });
  add('khurslabs-shield', 'Shield KhursLabs ESP32 (TF + Relay)', 'E-LOTO', 'Shield DevKitC V4 38 pin: TF card, relay GPIO25, buzzer GPIO26, UART, I2C, catu 3V3/5V', khursShield, 'khurslabs-shield');
  // Dioda
  add('diode-1n4007', '1N4007 (Penyearah 1 kV)', 'Analog', 'Dioda penyearah 1 A / 1000 V', () => axial({ label: '4007' }), 'diode');
  add('diode-1n4148', '1N4148 (Dioda Sinyal)', 'Analog', 'Dioda sinyal kecil kaca', () => axial({ body: '#d9562b', band: '#111', glass: true, label: '4148', len: 18, dia: 7 }), 'diode');
  add('zener-1n4733', '1N4733 (Zener 5,1 V)', 'Analog', 'Dioda zener 5,1 V', () => axial({ body: '#c2410c', band: '#111', glass: true, label: '5V1', len: 20, dia: 8 }), 'zener', { vz: 5.1 });
  add('diode-1n5817', '1N5817 (Schottky 20 V)', 'Analog', 'Dioda Schottky 1 A', () => axial({ band: '#9ca3af', label: '5817' }), 'diode', { vf: 0.3 });
  add('diode-1n5819', '1N5819 (Schottky 40 V)', 'Analog', 'Dioda Schottky 1 A', () => axial({ band: '#9ca3af', label: '5819' }), 'diode', { vf: 0.35 });
  add('diode', 'Dioda (umum)', 'Analog', 'Dioda silikon umum', () => axial({ label: 'D' }), 'diode');
  add('photodiode', 'Fotodioda', 'Sensor', 'Fotodioda 5 mm', () => { const p = to92({ label: 'PD', pins: ['A', 'K', ''] }); p.pins = p.pins.slice(0, 2); return p; }, 'photodiode', { lux: 500 });
  // Transistor TO-92
  add('bjt-2n2222', '2N2222 (NPN)', 'Analog', 'Transistor NPN serbaguna', () => to92({ label: '2N2222', pins: ['E', 'B', 'C'] }), 'npn');
  add('bjt-2n3906', '2N3906 (PNP)', 'Analog', 'Transistor PNP serbaguna', () => to92({ label: '2N3906', pins: ['E', 'B', 'C'] }), 'pnp');
  add('bjt-bc547', 'BC547 (NPN)', 'Analog', 'Transistor NPN sinyal kecil', () => to92({ label: 'BC547', pins: ['C', 'B', 'E'] }), 'npn');
  add('bjt-bc557', 'BC557 (PNP)', 'Analog', 'Transistor PNP sinyal kecil', () => to92({ label: 'BC557', pins: ['C', 'B', 'E'] }), 'pnp');
  add('mosfet-2n7000', '2N7000 (N-MOSFET)', 'Analog', 'MOSFET kanal-N sinyal kecil', () => to92({ label: '2N7000', pins: ['S', 'G', 'D'] }), 'nmos', { vth: 2.1 });
  add('bjt-2n3055', '2N3055 (NPN Daya)', 'Analog', 'Transistor daya TO-3', () => to3({ label: '2N3055' }), 'npn');
  // TO-220
  add('mosfet-irf540', 'IRF540 (N-MOSFET Daya)', 'Analog', 'MOSFET kanal-N 33 A', () => to220({ label: 'IRF540', pins: ['G', 'D', 'S'] }), 'nmos', { vth: 3 });
  add('mosfet-irf9540', 'IRF9540 (P-MOSFET)', 'Analog', 'MOSFET kanal-P daya', () => to220({ label: 'IRF9540', pins: ['G', 'D', 'S'] }), 'pmos', { vth: -3 });
  add('mosfet-fqp27p06', 'FQP27P06 (P-MOSFET)', 'Analog', 'MOSFET kanal-P 27 A', () => to220({ label: 'FQP27P06', pins: ['G', 'D', 'S'] }), 'pmos', { vth: -3 });
  add('reg-7805', '7805 (Regulator +5 V)', 'Daya', 'Regulator linear +5 V', () => to220({ label: 'L7805', pins: ['IN', 'GND', 'OUT'] }), 'regulator', { vout: 5 });
  add('reg-7812', '7812 (Regulator +12 V)', 'Daya', 'Regulator linear +12 V', () => to220({ label: 'L7812', pins: ['IN', 'GND', 'OUT'] }), 'regulator', { vout: 12 });
  add('reg-7905', '7905 (Regulator −5 V)', 'Daya', 'Regulator linear −5 V', () => to220({ label: 'L7905', pins: ['GND', 'IN', 'OUT'] }), 'regulator', { vout: -5 });
  add('reg-lm317', 'LM317 (Regulator Atur)', 'Daya', 'Regulator linear dapat diatur', () => to220({ label: 'LM317', pins: ['ADJ', 'OUT', 'IN'] }), 'regulator', { vout: 1.25 });
  // Optocoupler & IC analog (DIP pinout asli)
  add('opto-4n25', '4N25 (Optocoupler)', 'Analog', 'Optocoupler transistor DIP-6', () => dip({ label: '4N25', pins: ['A', 'K', 'NC', 'E', 'C', 'B'] }), 'opto');
  add('opto-pc817', 'PC817 (Optocoupler)', 'Analog', 'Optocoupler transistor DIP-4', () => dip({ label: 'PC817', pins: ['A', 'K', 'E', 'C'] }), 'opto');
  add('opamp-lm741', 'LM741 (Op-Amp)', 'Analog', 'Op-amp tunggal DIP-8', () => dip({ label: 'LM741', pins: ['OFS1', 'IN-', 'IN+', 'V-', 'OFS2', 'OUT', 'V+', 'NC'] }), 'opamp');
  add('opamp-lm358', 'LM358 (Op-Amp Ganda)', 'Analog', 'Op-amp ganda DIP-8', () => dip({ label: 'LM358', pins: ['OUT1', 'IN1-', 'IN1+', 'GND', 'IN2+', 'IN2-', 'OUT2', 'VCC'] }), 'opamp');
  add('opamp-tl072', 'TL072 (Op-Amp JFET)', 'Analog', 'Op-amp JFET ganda DIP-8', () => dip({ label: 'TL072', pins: ['OUT1', 'IN1-', 'IN1+', 'VCC-', 'IN2+', 'IN2-', 'OUT2', 'VCC+'] }), 'opamp');
  add('opamp-lm324', 'LM324 (Op-Amp Empat)', 'Analog', 'Op-amp empat DIP-14', () => dip({ label: 'LM324', pins: ['OUT1', 'IN1-', 'IN1+', 'VCC', 'IN2+', 'IN2-', 'OUT2', 'OUT3', 'IN3-', 'IN3+', 'GND', 'IN4+', 'IN4-', 'OUT4'] }), 'opamp');
  add('opamp-ideal', 'Op-Amp Ideal', 'Analog', 'Simbol op-amp ideal', () => {
    const w = 76, h = 60;
    return { w, h, svg: svgWrap(w, h, `<path d="M14 4 L66 30 L14 56 Z" fill="#f8fafc" stroke="#111827" stroke-width="1.6"/>${lead(1, 18, 14, 18, '#111827', 1.4)}${lead(1, 42, 14, 42, '#111827', 1.4)}${lead(66, 30, 75, 30, '#111827', 1.4)}
      ${text(19, 20, '+', 7, '#111827', 'start', 700)}${text(19, 45, '−', 7, '#111827', 'start', 700)}`),
    pins: [{ id: 'IN+', label: 'IN+', x: 1, y: 18 }, { id: 'IN-', label: 'IN−', x: 1, y: 42 }, { id: 'OUT', label: 'OUT', x: 75, y: 30 }] };
  }, 'opamp');
  // Baterai & instrumen
  add('battery-9v', 'Baterai 9 V', 'Daya', 'Baterai kotak 9 V', () => battery('9v'), 'battery', { voltage: 9 });
  add('battery-aa', 'Baterai AA 1,5 V', 'Daya', 'Baterai AA', () => battery('aa'), 'battery', { voltage: 1.5 });
  add('battery-coin-cell', 'Baterai Koin CR2032', 'Daya', 'Baterai koin 3 V', () => battery('coin'), 'battery', { voltage: 3 });
  add('power-supply', 'Catu Daya Teregulasi', 'Daya', 'Sumber DC dapat diatur', () => instrument('power-supply', { voltage: 5 }), 'battery', { voltage: 5 });
  add('signal-generator', 'Generator Sinyal', 'Daya', 'Sumber sinyal sinus/kotak', () => instrument('signal-generator', { frequency: 1000 }), 'siggen', { frequency: 1000, amplitude: 1, offset: 0 });
  // Display & modul
  const EPAPER = [['epaper-1in54-bw', 'ePaper 1,54" (200×200, H/P)'], ['epaper-2in13-bw', 'ePaper 2,13" (250×122, H/P)'], ['epaper-2in13-bwr', 'ePaper 2,13" (H/P/Merah)'],
    ['epaper-2in9-bw', 'ePaper 2,9" (296×128, H/P)'], ['epaper-2in9-bwr', 'ePaper 2,9" (H/P/Merah)'], ['epaper-4in2-bw', 'ePaper 4,2" (400×300, H/P)'],
    ['epaper-5in65-7c', 'ePaper 5,65" (600×448, 7 warna)'], ['epaper-7in5-bw', 'ePaper 7,5" (800×480, H/P)']];
  EPAPER.forEach(([id, name]) => add(id, name, 'Display', 'Panel e-Paper SPI', () => epaper(id), 'epaper', { panelKind: id }));
  add('ssd1306-i2c-4pin', 'OLED SSD1306 (I2C 4 pin)', 'Display', 'OLED 128x64 I2C 0x3C', () => moduleBoard({ w: 104, h: 96, color: '#1e3a8a', pins: ['GND', 'VCC', 'SCL', 'SDA'],
    extra: '<rect x="8" y="16" width="88" height="56" fill="#030712" stroke="#475569"/>' }), 'ssd1306', { address: 0x3c });
  add('motor-driver-l293d', 'L293D (Driver Motor H-Bridge)', 'Aktuator', 'Driver motor ganda DIP-16', () => dip({ label: 'L293D', pins: ['EN1,2', '1A', '1Y', 'GND', 'GND', '2Y', '2A', 'VCC2', '3A', '3Y', 'GND', 'GND', '4Y', '4A', 'EN3,4', 'VCC1'] }), 'l293d');
  add('relay', 'Relay SPDT 5 V', 'Aktuator', 'Relay koil 5 V, kontak COM/NO/NC', relaySpdt, 'relay-spdt');
  const HC = { '74hc00': ['74HC00', 'NAND'], '74hc02': ['74HC02', 'NOR'], '74hc04': ['74HC04', 'NOT'], '74hc08': ['74HC08', 'AND'], '74hc14': ['74HC14', 'NOT'], '74hc32': ['74HC32', 'OR'], '74hc86': ['74HC86', 'XOR'] };
  const quadPins = (nor) => nor ? ['1Y', '1A', '1B', '2Y', '2A', '2B', 'GND', '3A', '3B', '3Y', '4A', '4B', '4Y', 'VCC'] : ['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND', '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC'];
  const hexPins = ['1A', '1Y', '2A', '2Y', '3A', '3Y', 'GND', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VCC'];
  Object.entries(HC).forEach(([key, [label, fn]]) => add('ic-' + key, `${label} (${fn})`, 'Logika', `IC logika ${fn} DIP-14`,
    () => dip({ label, pins: fn === 'NOT' ? hexPins : quadPins(key === '74hc02') }), 'ic-logic', { fn, schmitt: key === '74hc14' }));
  add('74hc595', '74HC595 (Shift Register)', 'Logika', 'Shift register 8 bit DIP-16', () => dip({ label: '74HC595', pins: ['QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH', 'GND', 'QH\'', 'SRCLR', 'SRCLK', 'RCLK', 'OE', 'SER', 'QA', 'VCC'] }), '74hc595');
  ['and', 'nand', 'or', 'nor', 'xor', 'xnor', 'not'].forEach((k) => {
    const counts = (k === 'xor' || k === 'xnor') ? [2] : k === 'not' ? [1] : [2, 3, 4];
    counts.forEach((n) => add('logic-gate-' + k + (n > 2 ? '-' + n : ''), `Gerbang ${k.toUpperCase()}${n > 2 ? ` (${n} input)` : ''}`, 'Logika', `Gerbang logika ${k.toUpperCase()}`, () => gate(k, n), 'gate', { fn: k }));
  });
  ['d', 'jk', 't'].forEach((k) => add('flip-flop-' + k, `${k.toUpperCase()} Flip-Flop`, 'Logika', `Flip-flop ${k.toUpperCase()} picu tepi naik`, () => flipflop(k), 'flipflop', { fn: k }));
  add('a4988', 'A4988 (Driver Stepper)', 'Aktuator', 'Driver motor stepper bipolar', () => {
    const w = 62, h = 80, rowL = ['EN', 'MS1', 'MS2', 'MS3', 'RST', 'SLP', 'STEP', 'DIR'], rowR = ['VMOT', 'GND', '2B', '2A', '1A', '1B', 'VDD', 'GND.2'];
    const pins = rowL.map((p, i) => ({ id: p, label: p, x: 4, y: 6 + i * PITCH })).concat(rowR.map((p, i) => ({ id: p, label: p.replace('.2', ''), x: w - 4, y: 6 + i * PITCH })));
    const svg = svgWrap(w, h, `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="2" fill="#15803d" stroke="#052e16"/><rect x="18" y="26" width="26" height="26" fill="#111"/>
      <circle cx="31" cy="64" r="5" fill="#d4d4d8" stroke="#52525b"/>${text(31, 18, 'A4988', 5, '#fff')}
      ${pins.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="2.6" fill="#d4a017"/>`).join('')}`);
    return { w, h, svg, pins };
  }, 'a4988');
  add('ds3231', 'RTC DS3231', 'Modul', 'Jam waktu nyata presisi I2C 0x68', () => moduleBoard({ w: 72, h: 54, color: '#1d4ed8', label: 'DS3231', sub: 'RTC', pins: ['GND', 'VCC', 'SDA', 'SCL'], side: 'left' }), 'ds3231', { address: 0x68, temperature: 25 });
  add('bmp280', 'BMP280 (Tekanan + Suhu)', 'Sensor', 'Sensor tekanan & suhu I2C 0x76', () => moduleBoard({ w: 44, h: 50, color: '#6d28d9', label: 'BMP280', pins: ['VCC', 'GND', 'SCL', 'SDA'] }), 'bmp280', { address: 0x76 });
  add('gps-neo6m', 'GPS NEO-6M', 'Sensor', 'Modul GPS UART 9600 baud', () => moduleBoard({ w: 96, h: 92, color: '#1e40af', pins: ['VCC', 'RX', 'TX', 'GND'],
    extra: '<rect x="23" y="22" width="50" height="50" rx="3" fill="#c9b37e" stroke="#7c6a3a"/><rect x="38" y="37" width="20" height="20" fill="#d6d3d1"/>' }), 'gps-uart', { lat: -6.175392, lng: 106.827153 });
  add('breadboard', 'Breadboard (penuh, 830)', 'Pasif', 'Breadboard 830 lubang; baris 5 lubang tersambung', () => breadboard(false), 'breadboard');
  add('breadboard-mini', 'Breadboard Mini (170)', 'Pasif', 'Breadboard 170 lubang', () => breadboard(true), 'breadboard');
  [['cap-10p', '10p'], ['cap-22p', '22p'], ['cap-100p', '100p'], ['cap-1n', '1n'], ['cap-10n', '10n'], ['cap-100n', '100n'], ['cap-1u', '1u']].forEach(([id, v]) =>
    add(id, `Kapasitor ${v.replace('u', ' µ').replace(/([pn])$/, ' $1')}F`, 'Pasif', 'Kapasitor keramik', () => capacitor('ceramic', v), 'capacitor', { value: v }));
  add('capacitor', 'Kapasitor Keramik (atur)', 'Pasif', 'Kapasitor keramik, nilai dapat diubah', () => capacitor('ceramic', '1u'), 'capacitor', { value: '1u' });
  [['cap-elec-1u', '1u'], ['cap-elec-10u', '10u'], ['cap-elec-47u', '47u'], ['cap-elec-100u', '100u'], ['cap-elec-470u', '470u'], ['cap-elec-1000u', '1000u']].forEach(([id, v]) =>
    add(id, `Elco ${v.replace('u', ' µ')}F`, 'Pasif', 'Kapasitor elektrolit 25 V', () => capacitor('elec', v), 'capacitor', { value: v }));
  add('capacitor-electrolytic', 'Elco (atur)', 'Pasif', 'Kapasitor elektrolit, nilai dapat diubah', () => capacitor('elec', '10u'), 'capacitor', { value: '10u' });
  [['ind-100u', '100u'], ['ind-1m', '1m'], ['ind-10m', '10m']].forEach(([id, v]) => add(id, `Induktor ${v.replace('u', ' µ').replace('m', ' m')}H`, 'Pasif', 'Induktor aksial', () => capacitor('inductor', v), 'inductor', { value: v }));
  add('inductor', 'Induktor (atur)', 'Pasif', 'Induktor, nilai dapat diubah', () => capacitor('inductor', '1m'), 'inductor', { value: '1m' });

  // Perilaku simulasi untuk komponen Wokwi
  const WOKWI_SIM = {
    'wokwi-led': 'led', 'wokwi-rgb-led': 'rgb-led', 'wokwi-led-bar-graph': 'led-bar', 'wokwi-7segment': '7segment', 'wokwi-buzzer': 'buzzer',
    'wokwi-pushbutton': 'button', 'wokwi-pushbutton-6mm': 'button', 'wokwi-slide-switch': 'slide-switch', 'wokwi-dip-switch-8': 'dip-switch',
    'wokwi-tilt-switch': 'tilt', 'wokwi-potentiometer': 'pot', 'wokwi-slide-potentiometer': 'pot', 'wokwi-analog-joystick': 'joystick',
    'wokwi-photoresistor-sensor': 'analog-module', 'wokwi-ntc-temperature-sensor': 'ntc', 'wokwi-gas-sensor': 'analog-module', 'wokwi-flame-sensor': 'analog-module',
    'wokwi-big-sound-sensor': 'analog-module', 'wokwi-small-sound-sensor': 'analog-module', 'wokwi-heart-beat-sensor': 'heartbeat', 'wokwi-pir-motion-sensor': 'pir',
    'wokwi-ks2e-m-dc5': 'relay-ks2e', 'wokwi-servo': 'servo', 'wokwi-resistor': 'resistor', 'wokwi-stepper-motor': 'stepper', 'wokwi-biaxial-stepper': 'stepper',
    'wokwi-neopixel': 'neopixel', 'wokwi-led-ring': 'neopixel', 'wokwi-neopixel-matrix': 'neopixel', 'wokwi-ssd1306': 'ssd1306', 'wokwi-lcd1602': 'lcd', 'wokwi-lcd2004': 'lcd',
    'wokwi-ili9341': 'ili9341', 'wokwi-dht22': 'dht22', 'wokwi-hc-sr04': 'hcsr04', 'wokwi-mpu6050': 'mpu6050', 'wokwi-ds1307': 'ds1307', 'wokwi-hx711': 'hx711',
    'wokwi-ky-040': 'encoder', 'wokwi-membrane-keypad': 'keypad', 'wokwi-rotary-dialer': 'dialer', 'wokwi-ir-receiver': 'ir-receiver', 'wokwi-ir-remote': 'ir-remote',
    'wokwi-microsd-card': 'microsd', 'wokwi-esp32-devkit-v1': 'mcu-esp32',
    'wokwi-arduino-uno': 'mcu-other', 'wokwi-arduino-mega': 'mcu-other', 'wokwi-arduino-nano': 'mcu-other', 'wokwi-franzininho': 'mcu-other', 'wokwi-nano-rp2040-connect': 'mcu-other',
  };

  const toDataUrl = (svg) => 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
  const list = [];
  const byId = new Map();
  function register(part) { list.push(part); byId.set(part.id, part); }

  const ready = (async () => {
    const base = (document.currentScript && document.currentScript.src) || location.href;
    let wokwi = [];
    try {
      const response = await fetch(new URL('wokwi-parts.json', base));
      wokwi = await response.json();
    } catch (e) { console.error('Katalog Wokwi gagal dimuat', e); }
    wokwi.filter((x) => !x.error).forEach((x) => register({
      id: x.variant || x.tag.replace('wokwi-', ''), tag: x.tag, name: x.name, category: x.category, description: x.description, source: 'wokwi',
      w: x.w, h: x.h, svg: x.svg, attrs: x.attrs || {}, sim: WOKWI_SIM[x.tag] || null,
      pins: x.pins.map((p) => ({ id: p.name, label: p.name, x: p.x, y: p.y, signals: p.signals })),
    }));
    D.forEach((d) => {
      const built = d.build();
      register({ id: d.id, name: d.name, category: d.category, description: d.description, source: 'lab', w: built.w, h: built.h,
        svg: built.svg, pins: built.pins, internal: built.internal || [], sim: d.sim, props: d.props,
        nets: built.nets, hideLabels: built.hideLabels, mount: built.mount, mountKind: built.mountKind, mountRows: built.mountRows, marks: built.marks, alt: built.alt });
    });
    list.sort((a, b) => a.category.localeCompare(b.category, 'id') || a.name.localeCompare(b.name, 'id'));
    return list;
  })();

  window.LabParts = { ready, list, get: (id) => byId.get(id), toDataUrl, PART_SCALE, PITCH };
})();
