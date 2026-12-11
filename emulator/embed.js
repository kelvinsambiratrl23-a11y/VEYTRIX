// Kanvas Studio digunakan sebagai editor rangkaian; seluruh firmware berjalan pada QEMU parent.
(() => {
  const style = document.createElement('style');
  style.textContent = `header,aside,#simPanel,#canvasToolbar,#leftPanelToggle,#rightPanelToggle,.panel-toggle,.m-only{display:none!important}
    body{background:#202020!important}main{width:100%!important}#canvasBgSolid{fill:#202020}`;
  document.head.appendChild(style);
  let canvas, parentAction = false, running = false, frameData = null;
  const send = (type, payload = {}) => parent.postMessage({ elotoLab: true, type, ...payload }, location.origin);
  // Ekspor memakai frame QEMU yang sama dengan layar, tanpa meminta worker Studio lama.
  window.simCaptureTftFrame = async () => !running ? null : {
    state: sim.powered ? sim.status.tft : 'off',
    dataUrl: sim.powered && sim.status.tft === 'on' && frameData ? 'data:image/png;base64,' + frameData : null
  };
  // Papan KhursLabs baru = vektor shield asli + ESP32 DevKitC V4 (parts/khurslab-v4.json, id pin Studio tetap).
  async function useVectorKhurslab(comp) {
    if (!comp || (comp.type || comp.id) !== 'khurslab') return;
    try {
      const art = await (await fetch('/parts/khurslab-v4.json')).json();
      const h = comp.h, w = Math.round(h * art.aspect * 10) / 10;
      comp.x = Math.round(comp.x + (comp.w - w) / 2); comp.w = w;
      comp.pins.forEach((pin) => { const n = art.pins[pin.id]; if (n) { pin.rx = Math.round(n[0] * w * 10) / 10; pin.ry = Math.round(n[1] * h * 10) / 10; } });
      Object.assign(comp, { imageData: art.imageData, rawImageData: null, showPhoto: true, wokwiTexture: false, removeWhiteBg: false });
      delete comp.defaultPhoto;
      renderAll(); if (typeof scheduleAutosave === 'function') scheduleAutosave();
    } catch (error) { console.error('Papan vektor KhursLabs gagal dimuat', error); }
  }
  const wiringCanvas = document.getElementById('wiringCanvas');
  let fitRequest;
  function fitCanvas() {
    const bounds = wiringCanvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const width = 1700 * bounds.width / bounds.height;
    wiringCanvas.setAttribute('viewBox', `0 0 ${width} 1700`);
    for (const id of ['canvasBgSolid', 'canvasBgGrid']) {
      const background = document.getElementById(id);
      background.setAttribute('width', width); background.setAttribute('height', 1700);
    }
    window.mFitContent();
  }
  new ResizeObserver(() => {
    cancelAnimationFrame(fitRequest); fitRequest = requestAnimationFrame(fitCanvas);
  }).observe(wiringCanvas);
  addEventListener('keydown', (event) => { if (event.key === 'Escape') send('escape'); });
  const backend = { postMessage(message) {
    if (message.type === 'adc' && message.pin === 34) return;
    send('input', { message });
  }, terminate() {} };
  const originalKey = simKey;
  // Badge WiFi di board mengendalikan mode Lab yang sama dengan tombol parent.
  // Jangan jalankan saklar jaringan WASM milik Studio pada mesin QEMU.
  sim.online = false;
  window.simToggleOnline = (event) => { event?.preventDefault(); event?.stopPropagation(); send('network', { online: !sim.online }); };
  simKey = function (index, down, event) {
    const before = sim.key;
    originalKey(index, down, event);
    if (before === sim.key) return;
    if (before >= 0) send('key', { down: false });
    if (sim.key >= 0 && sim.status.keypadScale) send('key', {
      down: true, name: ['KANAN', 'BAWAH', 'ATAS', 'KIRI', 'OK'][sim.key],
      mv: Math.min(3300, SIM_KEY_LEVEL_MV[sim.key] * sim.status.keypadScale)
    });
  };
  const ensureCanvas = () => {
    if (!canvas) {
      canvas = document.createElement('canvas'); canvas.width = 480; canvas.height = 320;
      canvas.style.cssText = 'width:100%;height:100%;display:block';
      document.getElementById('simTftHost').replaceChildren(canvas);
    }
  };
  simPowerOn = function () {
    ensureCanvas(); sim.worker = backend;
    if (!parentAction) send('power', { on: true });
  };
  simPowerOff = function () {
    sim.worker = null;
    if (!parentAction) send('power', { on: false });
  };
  simFail = (text) => send('error', { message: text });
  window.addEventListener('message', async (event) => {
    if (event.source !== parent || event.origin !== location.origin || !event.data.elotoLab) return;
    const data = event.data;
    if (window.LabEngine && ['state', 'gpio', 'dir', 'ledc'].includes(data.type)) LabEngine.onMessage(data);
    if (data.type === 'getLibrary') { send('library', { lab: window.LabEngine ? await LabEngine.library() : [], eloto: await elotoLibrary() }); return; }
    if (data.type === 'addPart') {
      try {
        await LabEngine.addPart(data.partId);
        const part = LabParts.get(data.partId);
        send('partAdded', { name: part?.name, hint: part?.mountKind ? 'Seret ke soket shield KhursLabs sampai kotak hijau muncul, lalu lepas.' : part?.mount ? 'Pasang ESP32-DevKitC V4 dengan menyeretnya ke soket.' : undefined });
      }
      catch (error) { send('error', { message: error.message }); }
      return;
    }
    if (data.type === 'addLibrary') {
      // Board awal proyek baru: tunggu Studio selesai memuat proyek dari server agar tidak tertimpa.
      if (data.quiet) {
        for (let i = 0; i < 60 && !(typeof studioServerOk !== 'undefined' && studioServerOk); i++) await new Promise((r) => setTimeout(r, 200));
        await new Promise((r) => setTimeout(r, 400));
        if (components.length) return;
      }
      const template = getComponentLibrary().find((item) => item.id === data.templateId);
      if (!template) { send('error', { message: 'Komponen E-LOTO tidak ditemukan.' }); return; }
      addComponentFromCatalog(data.templateId);
      if (data.templateId === 'khurslab') await useVectorKhurslab(components[components.length - 1]);
      send('partAdded', { name: template.name, quiet: data.quiet === true });
      return;
    }
    if (data.type === 'state') {
      parentAction = true;
      try {
        if (!sim.cards.length) await simLoadCards();
        running = data.running;
        sim.online = data.online === true;
        if (!running) frameData = null;
        sim.active = running; sim.switchOn = running; sim.sound = false;
        sim.worker = running ? backend : null;
        if (running) ensureCanvas();
        simEvaluate(); renderAll();
        send('wiring', { tft: sim.status.tft, problems: sim.problems });
      } finally { parentAction = false; }
    } else if (data.type === 'network') {
      sim.online = data.online === true; simRenderOverlay();
    } else if (data.type === 'frame') {
      ensureCanvas();
      frameData = data.data;
      window.LabEngine?.setFrame?.(data.data);
      const image = new Image(); image.onload = () => canvas.getContext('2d').drawImage(image, 0, 0);
      image.src = 'data:image/png;base64,' + data.data;
    } else if (data.type === 'gpio') {
      if (data.pin === 25) { sim.relay = data.value; if (running) simEvaluate(); }
      else if (data.pin === 26) simSetBuzzer(data.value);   // buzzer E-LOTO: tanda ♪ di board (suara tetap mati)
    } else if (data.type === 'zoom') zoomCanvas(data.factor);
    else if (data.type === 'fit') fitCanvas();
    else if (data.type === 'legend') {
      try { send('legend', { id: data.id, ...(await buildLegendData()) }); }
      catch (error) { send('legend', { id: data.id, error: error.message }); }
    }
    else if (data.type === 'export') {
      try {
        if (data.format === 'json') {
          const blob = new Blob([JSON.stringify(buildProjectData(new Date().toISOString()), null, 2)], { type: 'application/json' });
          send('exported', { id: data.id, blob, filename: 'Proyek_Wiring_ELOTO_Custom.json', message: 'JSON proyek rangkaian diunduh.' });
        } else if (data.format === 'png' || data.format === 'transparent') {
          const transparent = data.format === 'transparent';
          const frame = await window.simCaptureTftFrame();
          const result = await exportHighResPNGWith(frame, transparent, false);
          send('exported', { id: data.id, blob: result.blob,
            filename: transparent ? 'Diagram_Wiring_ELOTO_Transparan_HD.png' : 'Diagram_Wiring_ELOTO_Final_HD.png',
            message: `PNG ${result.width}×${result.height}${transparent ? ' transparan' : ''} diunduh${frame?.dataUrl ? ' beserta isi TFT' : ''}.` });
        } else throw new Error('Format unduhan tidak dikenal.');
      } catch (error) { send('exported', { id: data.id, error: error.message }); }
    }
  });
  // Lembar legenda (Lab → tombol Legenda): salinan gambar rangkaian apa adanya (tanpa seleksi/zoom), judul & label pin
  // ditandai kelas agar bisa disembunyikan, plus daftar komponen (kotak badan global) & kabel untuk penomoran legenda.
  async function buildLegendData() {
    const prev = { comp: selectedCompId, wire: selectedWireId, view: { ...viewTransform } };
    selectedCompId = null; selectedWireId = null; resetZoomPan(); renderAll();
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 60)));
    try {
      // Batas isi = komponen + kabel + pin (lapisan simulasi/TFT di 0,0 tidak dihitung agar bingkai tidak kosong)
      const boxes = ['componentsLayer', 'wiresLayer', 'pinsAndHandlesLayer'].map((id) => document.getElementById(id).getBBox()).filter((b) => b.width > 0 && b.height > 0);
      const bx0 = Math.min(...boxes.map((b) => b.x)), by0 = Math.min(...boxes.map((b) => b.y));
      const bx1 = Math.max(...boxes.map((b) => b.x + b.width)), by1 = Math.max(...boxes.map((b) => b.y + b.height));
      const x0 = Math.floor(bx0 - 30), y0 = Math.floor(by0 - 30), w = Math.ceil(bx1 - bx0 + 60), h = Math.ceil(by1 - by0 + 60);
      const clone = svgEl.cloneNode(true);
      clone.removeAttribute('style'); clone.removeAttribute('class'); clone.removeAttribute('width'); clone.removeAttribute('height');
      clone.setAttribute('viewBox', `${x0} ${y0} ${w} ${h}`);
      ['#canvasBgSolid', '#canvasBgGrid'].forEach((sel) => { const bg = clone.querySelector(sel); if (bg) { bg.setAttribute('x', x0); bg.setAttribute('y', y0); bg.setAttribute('width', w); bg.setAttribute('height', h); } });
      clone.querySelector('#simLayer')?.remove(); clone.querySelectorAll('.lab-ov, foreignObject, #wirePreviewLayer, .waypoint-handle').forEach((n) => n.remove());
      const byId = new Map(components.map((c) => [c.id, c]));
      clone.querySelectorAll('#componentsLayer g.comp-group[data-comp-id]').forEach((g) => {
        const c = byId.get(g.getAttribute('data-comp-id'));
        [...g.children].forEach((k) => { if (k.tagName === 'g' && c && k.querySelector(':scope > text')?.textContent === c.name && k.querySelector(':scope > rect')) k.classList.add('lg-title'); });
      });
      clone.querySelectorAll('#pinsAndHandlesLayer g.pin-node > g').forEach((g) => g.classList.add('lg-pinlabel'));
      clone.querySelectorAll('[onmousedown],[onclick],[ondblclick]').forEach((n) => ['onmousedown', 'onclick', 'ondblclick'].forEach((a) => n.removeAttribute(a)));
      const cat = (c) => (typeof BUILTIN_COMPONENT_CATEGORIES !== 'undefined' && BUILTIN_COMPONENT_CATEGORIES[c.type || c.id]) || c.category || '';
      const comps = components.filter((c) => c.type !== 'junction').map((c) => {
        const r = ((Math.round((c.rotation || 0) / 90) % 4) + 4) % 4, bw = r % 2 ? c.h : c.w, bh = r % 2 ? c.w : c.h;
        return { id: c.id, name: c.name, type: c.type || c.id, category: cat(c), box: [c.x + c.w / 2 - bw / 2, c.y + c.h / 2 - bh / 2, bw, bh] };
      });
      const pinOf = (cid, pid) => { const p = byId.get(cid)?.pins.find((q) => q.id === pid); return { comp: cid, pin: pid, label: p?.label || pid }; };
      const list = wires.map((x) => ({ color: x.color || '#ef4444', a: pinOf(x.fromComp, x.fromPin), b: pinOf(x.toComp, x.toPin) }));
      return { svg: new XMLSerializer().serializeToString(clone), viewBox: [x0, y0, w, h], comps, wires: list,
        junctions: components.filter((c) => c.type === 'junction').length, background: document.getElementById('canvasBgSolid')?.getAttribute('fill') || '#1e1e1e' };
    } finally {
      selectedCompId = prev.comp; selectedWireId = prev.wire; viewTransform = prev.view; applyViewportTransform(); renderAll();
    }
  }
  // Pustaka komponen E-LOTO untuk jendela + Komponen: komponen bawaan memakai gambar vektor 2D yang sama gayanya
  // dengan komponen lain; hanya komponen buatan pengguna (dari foto) yang memakai fotonya.
  async function elotoLibrary() {
    const builtin = new Set(typeof builtinComponentCatalog !== 'undefined' ? builtinComponentCatalog : []);
    const thumb = (item) => new Promise((resolve) => {
      const ref = item.photoRef, src = builtin.has(item) ? null : item.imageData || ref?.href;
      if (!src) {
        // Komponen vektor bawaan Studio: pakai gambar 2D yang sama dengan di kanvas.
        try {
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 -12 ${item.w + 24} ${item.h + 24}">${renderComponentLeads(item)}${renderDefaultVectorGraphic(item)}</svg>`;
          return resolve('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
        } catch (_) { return resolve(null); }
      }
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement('canvas'), size = 112;
        const [sx, sy, sw, sh] = item.imageData || !ref ? [0, 0, image.naturalWidth, image.naturalHeight]
          : [ref.viewBox[0] * image.naturalWidth / ref.width, ref.viewBox[1] * image.naturalHeight / ref.height, ref.viewBox[2] * image.naturalWidth / ref.width, ref.viewBox[3] * image.naturalHeight / ref.height];
        const k = Math.min(size / sw, size / sh);
        canvas.width = Math.max(1, Math.round(sw * k)); canvas.height = Math.max(1, Math.round(sh * k));
        canvas.getContext('2d').drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        try { resolve(canvas.toDataURL('image/png')); } catch (_) { resolve(null); }
      };
      image.onerror = () => resolve(null);
      image.src = src;
    });
    return Promise.all(getComponentLibrary().map(async (item) => ({ id: item.id, name: item.name, category: item.category || 'Custom',
      pins: item.pins.length, thumb: await thumb(item) })));
  }
  addEventListener('load', () => send('ready'));
  if (document.readyState === 'complete') send('ready');
})();
