// Lembar legenda ala peta untuk Lab E-LOTO: gambar rangkaian (salinan dari Studio) dengan nomor di tiap komponen,
// panel LEGENDA (nomor → nama komponen, warna kabel, keterangan), dibuka di tab baru. Lembar wiring tidak diubah.
(() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const COLOR_NAMES = [['merah', '#ef4444'], ['merah', '#dc2626'], ['hitam', '#18181b'], ['hitam', '#111827'], ['abu-abu', '#6b7280'], ['abu-abu', '#9ca3af'],
    ['putih', '#f4f4f5'], ['kuning', '#facc15'], ['kuning', '#eab308'], ['oranye', '#f97316'], ['hijau', '#22c55e'], ['hijau', '#16a34a'],
    ['biru', '#3b82f6'], ['biru', '#2563eb'], ['ungu', '#a855f7'], ['ungu', '#8b5cf6'], ['cokelat', '#92400e'], ['merah muda', '#ec4899'], ['toska', '#14b8a6']];
  const rgb = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return null; const v = parseInt(m[1], 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
  const colorName = (hex) => {
    const c = rgb(hex); if (!c) return hex;
    let best = ['', 1e9]; for (const [name, ref] of COLOR_NAMES) { const r = rgb(ref), d = (c[0] - r[0]) ** 2 + (c[1] - r[1]) ** 2 + (c[2] - r[2]) ** 2; if (d < best[1]) best = [name, d]; }
    return best[0];
  };
  const isDark = (hex) => { const c = rgb(hex); return !!c && (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) < 60; };
  // Jenis kabel dari nama pin di kedua ujung (GND / daya / sinyal).
  const GND = /(^|[^A-Z0-9])(GND|NEG|HITAM|MINUS)|^−$|^-$/i, PWR = /(VCC|VIN|POS|MERAH|PLUS|5V|3V3|DC_|RELAY|ATAS|BAWAH|SOL_|^\+$)/i;
  const kind = (w) => [w.a, w.b].some((p) => GND.test(p.pin) || GND.test(p.label)) ? 'GND / negatif'
    : [w.a, w.b].some((p) => PWR.test(p.pin) || PWR.test(p.label)) ? 'Daya (+)' : 'Sinyal';

  // Nomor urut: baris demi baris (atas → bawah), kiri → kanan, seperti membaca peta.
  const CATEGORY = { 'voltage-sensor': 'Sensor', khurslab: 'Board', diode: 'Daya', solenoid: 'Aktuator', battery: 'Daya', charger: 'Daya', switch: 'Input' };
  function number(comps) {
    const rows = [], sorted = [...comps].sort((a, b) => a.box[1] - b.box[1]);
    for (const c of sorted) {
      const row = rows.find((r) => Math.abs(r.y - c.box[1]) < 150);
      if (row) row.items.push(c); else rows.push({ y: c.box[1], items: [c] });
    }
    return rows.flatMap((r) => r.items.sort((a, b) => a.box[0] - b.box[0])).map((c, i) => ({ ...c, category: c.category || CATEGORY[c.type] || '', no: i + 1 }));
  }

  function sheet(data, project) {
    const comps = number(data.comps), noOf = new Map(comps.map((c) => [c.id, c.no]));
    const W = 1700, H = 1202, M = 28, LW = 410, TOP = 112;
    const MX = M + 8, MY = TOP, MW = W - 2 * M - LW - 30, MH = H - TOP - M - 8;
    // Area gambar dilebarkan mengikuti rasio bingkai (isi tetap di tengah) agar grid latar memenuhi bingkai.
    let [vx, vy, vw, vh] = data.viewBox;
    if (vw / vh > MW / MH) { const nh = vw * MH / MW; vy -= (nh - vh) / 2; vh = nh; } else { const nw = vh * MW / MH; vx -= (nw - vw) / 2; vw = nw; }
    const s = MW / vw;
    const R = 14 / s, FS = 15 / s;   // jari-jari & huruf nomor ±14/15 px di lembar
    const badges = comps.map((c) => {
      const [x, y] = c.box, bx = x - R * 0.35, by = y - R * 0.35;
      return `<g class="lg-badge"><circle cx="${bx}" cy="${by}" r="${R}" fill="#ffffff" stroke="#111827" stroke-width="${2.2 / s}"/>`
        + `<text x="${bx}" y="${by}" text-anchor="middle" dominant-baseline="central" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="${FS}" fill="#111827">${c.no}</text></g>`;
    }).join('');
    const doc = new DOMParser().parseFromString(data.svg, 'image/svg+xml'), svgRoot = doc.documentElement;
    Object.entries({ x: MX, y: MY, width: MW, height: MH, viewBox: `${vx} ${vy} ${vw} ${vh}`, preserveAspectRatio: 'xMidYMid meet' }).forEach(([k, v]) => svgRoot.setAttribute(k, v));
    ['canvasBgSolid', 'canvasBgGrid'].forEach((id) => { const bg = svgRoot.querySelector('#' + id); if (bg) Object.entries({ x: vx, y: vy, width: vw, height: vh }).forEach(([k, v]) => bg.setAttribute(k, v)); });
    const map = new XMLSerializer().serializeToString(svgRoot).replace(/<\/svg>\s*$/, `<g id="lgBadges">${badges}</g></svg>`);

    // Warna kabel: kelompok per warna, jenis mayoritas, komponen (nomor) yang memakainya.
    const groups = new Map();   // dikelompokkan per NAMA warna (dua hex hitam berbeda = satu baris "Hitam")
    for (const w of data.wires) {
      const key = colorName(w.color);
      const g = groups.get(key) || { color: w.color, n: 0, kinds: {}, nos: new Set() };
      g.n++; const k = kind(w); g.kinds[k] = (g.kinds[k] || 0) + 1;
      [w.a.comp, w.b.comp].forEach((id) => { const no = noOf.get(id); if (no && !/khurslab/i.test(comps[no - 1].type)) g.nos.add(no); });
      groups.set(key, g);
    }
    const colorRows = [...groups.values()].sort((a, b) => b.n - a.n).map((g) => {
      const k = Object.entries(g.kinds).sort((a, b) => b[1] - a[1])[0][0];
      const nos = [...g.nos].sort((a, b) => a - b);
      return { color: g.color, title: `${colorName(g.color)[0].toUpperCase()}${colorName(g.color).slice(1)} · ${k}`, sub: `${g.n} kabel${nos.length ? ' · no. ' + nos.join(', ') : ''}` };
    });

    // Panel legenda (ukuran baris menyesuaikan jumlah isi agar muat)
    const LX = W - M - LW, LY = TOP, LH = H - TOP - M - 8;
    const need = 70 + comps.length * 31 + 60 + colorRows.length * 40 + 150;
    const k = Math.min(1, LH / need), row = 31 * k, crow = 40 * k, f = Math.max(11, 15 * k);
    let y = LY + 44 * k, out = '';
    out += `<text x="${LX + 20}" y="${y}" font-size="${22 * k + 4}" font-weight="800" letter-spacing="2" fill="#111827">LEGENDA</text>`;
    y += 14 * k; out += `<path d="M${LX + 20} ${y}H${LX + LW - 20}" stroke="#111827" stroke-width="1.5"/>`;
    y += 30 * k; out += `<text x="${LX + 20}" y="${y}" font-size="${f}" font-weight="700" fill="#374151">Komponen</text>`;
    y += 10 * k;
    for (const c of comps) {
      y += row;
      out += `<circle cx="${LX + 36}" cy="${y - f * 0.35}" r="${11 * k + 2}" fill="#fff" stroke="#111827" stroke-width="1.8"/>`
        + `<text x="${LX + 36}" y="${y - f * 0.35}" text-anchor="middle" dominant-baseline="central" font-size="${f - 1}" font-weight="800" fill="#111827">${c.no}</text>`
        + `<text x="${LX + 60}" y="${y}" font-size="${f}" fill="#111827">${esc(c.name)}</text>`
        + (c.category ? `<text x="${LX + LW - 20}" y="${y}" text-anchor="end" font-size="${f - 3}" fill="#6b7280">${esc(c.category)}</text>` : '');
    }
    y += 40 * k; out += `<text x="${LX + 20}" y="${y}" font-size="${f}" font-weight="700" fill="#374151">Warna kabel</text>`;
    y += 6 * k;
    for (const r of colorRows) {
      y += crow;
      const sy = y - f * 0.4;
      out += `<path d="M${LX + 22} ${sy}H${LX + 56}" stroke="${isDark(r.color) ? '#6b7280' : '#0b0f17'}" stroke-width="7" stroke-linecap="round"/>`
        + `<path d="M${LX + 22} ${sy}H${LX + 56}" stroke="${esc(r.color)}" stroke-width="4.2" stroke-linecap="round"/>`
        + `<text x="${LX + 68}" y="${y - 3 * k}" font-size="${f}" fill="#111827">${esc(r.title)}</text>`
        + `<text x="${LX + 68}" y="${y + 13 * k}" font-size="${f - 3}" fill="#6b7280">${esc(r.sub)}</text>`;
    }
    y += 44 * k; out += `<text x="${LX + 20}" y="${y}" font-size="${f}" font-weight="700" fill="#374151">Keterangan</text>`;
    y += 28 * k; out += `<circle cx="${LX + 39}" cy="${y - f * 0.35}" r="5" fill="#facc15" stroke="#111827" stroke-width="1.8"/><text x="${LX + 60}" y="${y}" font-size="${f - 1}" fill="#111827">Pin / terminal komponen</text>`;
    if (data.junctions) { y += 26 * k; out += `<circle cx="${LX + 39}" cy="${y - f * 0.35}" r="5" fill="#f97316" stroke="#090d16" stroke-width="2"/><text x="${LX + 60}" y="${y}" font-size="${f - 1}" fill="#111827">Titik sambung (cabang kabel)</text>`; }
    y += 26 * k; out += `<circle cx="${LX + 39}" cy="${y - f * 0.35}" r="9" fill="#fff" stroke="#111827" stroke-width="1.8"/><text x="${LX + 39}" y="${y - f * 0.35}" text-anchor="middle" dominant-baseline="central" font-size="10" font-weight="800">n</text><text x="${LX + 60}" y="${y}" font-size="${f - 1}" fill="#111827">Nomor komponen (lihat daftar)</text>`;

    const date = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    return `<svg id="sheet" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Inter,'Segoe UI',Arial,sans-serif">
      <rect width="${W}" height="${H}" fill="#ffffff"/>
      <rect x="${M - 12}" y="${M - 12}" width="${W - 2 * M + 24}" height="${H - 2 * M + 24}" fill="none" stroke="#111827" stroke-width="2.5"/>
      <rect x="${M - 6}" y="${M - 6}" width="${W - 2 * M + 12}" height="${H - 2 * M + 12}" fill="none" stroke="#111827" stroke-width="0.8"/>
      <text x="${MX + MW / 2}" y="${M + 40}" text-anchor="middle" font-size="34" font-weight="800" letter-spacing="3" fill="#111827">PETA RANGKAIAN E-LOTO</text>
      <text x="${MX + MW / 2}" y="${M + 68}" text-anchor="middle" font-size="17" fill="#4b5563">${esc(project)} · ${comps.length} komponen · ${data.wires.length} kabel</text>
      <text x="${W - M - 4}" y="${M + 40}" text-anchor="end" font-size="15" fill="#4b5563">${esc(date)}</text>
      <text x="${W - M - 4}" y="${M + 64}" text-anchor="end" font-size="13" fill="#9ca3af">Dibuat dari Lab E-LOTO</text>
      <rect x="${MX - 2}" y="${MY - 2}" width="${MW + 4}" height="${MH + 4}" fill="${esc(data.background)}" stroke="#111827" stroke-width="2"/>
      ${map}
      <rect x="${LX}" y="${LY - 2}" width="${LW}" height="${LH + 4}" fill="#f9fafb" stroke="#111827" stroke-width="2"/>
      ${out}
    </svg>`;
  }

  function page(svg, project) {
    return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Legenda · ${esc(project)}</title>
<style>
  html,body{margin:0;background:#525659;font:14px Inter,'Segoe UI',Arial,sans-serif}
  .bar{position:sticky;top:0;z-index:2;display:flex;gap:8px;align-items:center;padding:8px 14px;background:#1f2937;color:#e5e7eb;box-shadow:0 2px 8px #0006}
  .bar strong{margin-right:auto}
  .bar label{display:flex;gap:6px;align-items:center;cursor:pointer}
  .bar button{border:0;border-radius:6px;padding:7px 12px;font-weight:600;cursor:pointer;background:#374151;color:#fff}
  .bar button.primary{background:#2563eb}
  .wrap{padding:18px;display:flex;justify-content:center}
  #sheet{width:min(100%,1700px);height:auto;background:#fff;box-shadow:0 6px 30px #0008}
  #sheet .lg-title{display:var(--titles,none)} #sheet .lg-pinlabel{display:var(--pins,none)} #sheet #lgBadges{display:var(--badges,inline)}
  @media print{@page{size:A4 landscape;margin:6mm} html,body{background:#fff} .bar{display:none} .wrap{padding:0} #sheet{width:100%;box-shadow:none}}
</style></head><body>
<div class="bar"><strong>Lembar legenda · ${esc(project)}</strong>
  <label><input type="checkbox" id="tBadges" checked> Nomor</label>
  <label><input type="checkbox" id="tTitles"> Nama di gambar</label>
  <label><input type="checkbox" id="tPins"> Label pin</label>
  <button id="png">Unduh PNG</button><button id="pr" class="primary">Cetak / PDF</button></div>
<div class="wrap">${svg}</div>
<script>
  const root = document.documentElement.style;
  const bind = (id, v) => { const el = document.getElementById(id); const f = () => root.setProperty(v, el.checked ? 'inline' : 'none'); el.onchange = f; f(); };
  bind('tBadges', '--badges'); bind('tTitles', '--titles'); bind('tPins', '--pins');
  document.getElementById('pr').onclick = () => print();
  document.getElementById('png').onclick = () => {
    const src = document.getElementById('sheet').cloneNode(true), cs = getComputedStyle(document.documentElement);
    const show = (sel, v) => src.querySelectorAll(sel).forEach((n) => { if (cs.getPropertyValue(v).trim() === 'none') n.remove(); });
    show('.lg-title', '--titles'); show('.lg-pinlabel', '--pins'); show('#lgBadges', '--badges');
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(src)], { type: 'image/svg+xml;charset=utf-8' }));
    const img = new Image();
    img.onload = () => {
      const k = 2, c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
      const g = c.getContext('2d'); g.scale(k, k); g.drawImage(img, 0, 0); URL.revokeObjectURL(url);
      c.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'Legenda_Rangkaian_ELOTO.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
    };
    img.onerror = () => { document.getElementById('png').textContent = 'PNG gagal'; };
    img.src = url;
  };
<\/script></body></html>`;
  }

  async function open(request, project) {
    const win = window.open('', 'elotoLegenda');
    if (!win) throw new Error('Tab baru diblokir browser. Izinkan pop-up untuk Lab.');
    win.document.open(); win.document.write('<!doctype html><title>Legenda</title><body style="font:15px sans-serif;padding:24px;background:#111827;color:#e5e7eb">Menyiapkan lembar legenda…</body>'); win.document.close();
    try {
      const data = await request();
      const html = page(sheet(data, project), project);
      win.document.open(); win.document.write(html); win.document.close();
    } catch (error) {
      win.document.body.textContent = 'Lembar legenda gagal dibuat: ' + error.message;
    }
  }
  window.LabLegend = { open, sheet, number };
})();
