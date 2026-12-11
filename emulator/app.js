/* global monaco, require */
(() => {
  const $ = (id) => document.getElementById(id);
  const preferenceKey = 'eloto-lab-layout-v1';
  let preferences = {};
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey));
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) preferences = saved;
  } catch (_) { /* Penyimpanan browser boleh tidak tersedia. */ }
  const savedNumber = (key, fallback, min, max) => Number.isFinite(preferences[key]) ? Math.max(min, Math.min(max, preferences[key])) : fallback;
  function remember(values) {
    preferences = { ...preferences, ...values };
    try { localStorage.setItem(preferenceKey, JSON.stringify(preferences)); } catch (_) { /* Tetap dapat digunakan tanpa penyimpanan. */ }
  }
  const state = { files: [], models: new Map(), editor: null, active: 'esp.ino', source: '',
    build: null, busy: false, running: false, connected: false, dirty: true, console: 'serial',
    project: '', main: 'esp.ino', own: false, board: null, pendingBoard: null, library: null, cards: [], frame: null, socket: null, unsaved: false, view: 'circuit', online: false, networkPending: false,
    tftZoom: savedNumber('tftZoom', 1, 0.5, 3), fontSize: [12, 14, 16, 18].includes(preferences.fontSize) ? preferences.fontSize : 14 };
  const keys = { ATAS: 1100, BAWAH: 530, KIRI: 1670, KANAN: 80, OK: 2300 };
  let saveTimer, toastTimer, pressedKey, physicalGesture, heldKeyboardKey, keyQueue = Promise.resolve(), keySession = 0, lastFrameAt = 0;
  let circuitReady = false, exportSequence = 0, pendingExport = null, exportTimer, problemAt = 0, pickerCategory = 'Semua';
  const icon = (kind) => `<span class="file-type ${kind === 'H' ? 'header' : ''}">${kind}</span>`;
  function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 4500); }
  async function api(action, data = {}) {
    const response = await fetch('/api/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (!response.ok) {
      const text = await response.text();
      try { throw new Error(JSON.parse(text).error || text); } catch (error) { if (error instanceof SyntaxError) throw new Error(text); throw error; }
    }
    return response.json();
  }
  const hash = async (text) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))).map((x) => x.toString(16).padStart(2, '0')).join('');
  function sketch() { return state.models.get(state.main)?.getValue() ?? state.source; }
  function post(data) { $('circuitFrame').contentWindow?.postMessage({ elotoLab: true, ...data }, location.origin); }
  function append(channel, text) {
    const panel = $(channel + 'Console');
    if (panel.querySelector('.console-welcome')) panel.textContent = '';
    const bottom = panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 40;
    panel.textContent = (panel.textContent + text).slice(-160000);
    if (bottom) panel.scrollTop = panel.scrollHeight;
  }
  function controls() {
    $('compileBtn').disabled = state.busy || state.networkPending || !state.connected;
    $('compileBtn').classList.toggle('loading', state.busy);
    $('runBtn').disabled = state.busy || state.networkPending || !state.build || state.dirty || state.running || !state.connected;
    $('stopBtn').disabled = !state.running;
    $('resetBtn').disabled = !state.running || state.dirty || state.networkPending;
    $('tapBtn').disabled = !state.running;
    $('projectSelect').disabled = state.busy || state.networkPending;
    $('networkBtn').disabled = state.busy || state.networkPending || !state.connected;
    $('networkBtn').setAttribute('aria-pressed', String(state.online));
    $('networkLabel').textContent = state.networkPending ? 'Mengganti mode…' : state.online ? 'WiFi: Online' : 'WiFi: Offline';
    $('networkBtn').title = (state.online ? 'Mode online dengan server tiruan lokal. Klik untuk offline.' : 'Mode offline. Klik untuk online dengan server tiruan lokal.') + ' Mengganti mode memulai ulang ESP32 dan sesi alat.';
    $('saveBtn').disabled = state.busy;
    if (state.editor) state.editor.updateOptions({ readOnly: state.busy || state.active !== state.main });
    $('stateDot').className = 'dot ' + (state.busy ? 'amber' : state.running ? 'green' : '');
    $('stateText').textContent = state.busy ? 'Membangun firmware…' : state.running ? 'ESP32 sedang berjalan' : state.dirty && state.build ? 'Kode berubah · compile ulang' : state.build ? 'Firmware siap dijalankan' : 'Siap untuk compile';
    $('firmwareStatus').textContent = state.build ? `Flash ${(state.build.flash_bytes / 1024 / 1024).toFixed(0)} MB · DIO · Huge APP` : 'Belum di-compile';
    $('simulationBadge').innerHTML = `<span class="dot ${state.running ? 'green' : ''}"></span><span>${state.running ? 'QEMU · ESP32 menyala' : 'ESP32 berhenti'}</span>`;
  }
  function selectConsole(name) {
    state.console = name;
    document.querySelectorAll('.console-tab').forEach((button) => button.classList.toggle('active', button.dataset.console === name));
    $('serialConsole').hidden = name !== 'serial'; $('compileConsole').hidden = name !== 'compile';
    $('serialForm').hidden = name !== 'serial'; $('consoleCount').textContent = name === 'serial' ? '115200 baud' : 'Arduino ESP32 · 3.x';
  }
  async function changed() {
    state.source = sketch(); state.unsaved = true; state.dirty = true;
    $('draftStatus').textContent = 'Draf berubah'; controls();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      if (state.busy) return;
      try {
        await api('save', { source: state.source, project: state.project }); state.unsaved = false;
        state.dirty = !state.build || await hash(state.source) !== state.build.sha256;
        $('draftStatus').textContent = 'Draf tersimpan'; controls();
      } catch (error) { toast(error.message); }
    }, 1000);
  }
  function activateFile(name) {
    const file = state.files.find((f) => f.name === name); if (!file) return;
    state.active = name;
    $('activeFilename').textContent = name; $('fileReadonly').textContent = file.readonly ? 'referensi' : '';
    document.querySelectorAll('.file-button').forEach((button) => button.classList.toggle('active', button.dataset.file === name));
    if (state.editor) { state.editor.setModel(state.models.get(name)); state.editor.updateOptions({ readOnly: file.readonly || state.busy }); }
    else { $('fallbackEditor').value = file.readonly ? file.content : state.source; $('fallbackEditor').readOnly = file.readonly; }
  }
  function editorFontSize() {
    $('editorFontSize').value = state.fontSize;
    state.editor?.updateOptions({ fontSize: state.fontSize, lineHeight: Math.round(state.fontSize * 1.7) });
    const fallback = $('fallbackEditor');
    if (fallback) fallback.style.fontSize = state.fontSize + 'px';
  }
  function initEditor() {
    $('fallbackEditor').value = state.source;
    $('fallbackEditor').addEventListener('input', () => { if (state.active === state.main) { state.source = $('fallbackEditor').value; changed(); } });
    if (typeof require === 'undefined') return;
    require.config({ paths: { vs: '/monaco/vs' } });
    require(['vs/editor/editor.main'], () => {
      monaco.editor.defineTheme('eloto-lab', { base: 'vs-dark', inherit: true, rules: [], colors: {
        'editor.background': '#1e1e1e', 'editorLineNumber.foreground': '#858585', 'editorLineNumber.activeForeground': '#d4d4d4',
        'editor.lineHighlightBackground': '#252525', 'editor.selectionBackground': '#3a3d41', 'editorCursor.foreground': '#dedede',
        'editorIndentGuide.background1': '#353535', 'editorWidget.background': '#252526', 'scrollbarSlider.background': '#79797955' } });
      createModels();
      $('fallbackEditor').remove();
      state.editor = monaco.editor.create($('editor'), { model: state.models.get(state.active), theme: 'eloto-lab', fontSize: state.fontSize,
        fontFamily: '"Droid Sans Mono", "SFMono-Regular", Consolas, monospace', lineHeight: Math.round(state.fontSize * 1.7), automaticLayout: true,
        minimap: { enabled: false }, padding: { top: 15 }, scrollBeyondLastLine: false, smoothScrolling: true,
        renderLineHighlight: 'line', bracketPairColorization: { enabled: true }, tabSize: 4,
        scrollbar: { verticalScrollbarSize: 7, horizontalScrollbarSize: 7 } });
      state.editor.onDidChangeCursorPosition((e) => $('cursorPosition').textContent = `Ln ${e.position.lineNumber}, Col ${e.position.column}`);
      activateFile(state.active);
    }, () => toast('Editor sederhana aktif. Compile tetap tersedia.'));
  }
  // Model Monaco per proyek: URI memuat ID proyek agar pergantian proyek tidak bentrok.
  function createModels() {
    const previous = new Map(state.models);
    state.models.clear();
    for (const file of state.files) state.models.set(file.name, monaco.editor.createModel(file.readonly ? file.content : state.source, file.language,
      monaco.Uri.parse('file:///lab/' + (state.project || 'eloto') + '/' + Date.now() + '/' + file.name)));
    state.models.get(state.main).onDidChangeContent(changed);
    if (state.editor) state.editor.setModel(state.models.get(state.active) || state.models.get(state.main));
    previous.forEach((model) => model.dispose());
  }
  function setFiles(files) {
    state.files = files; state.main = files[0].name; state.source = files[0].content; state.active = state.main;
    $('fileList').replaceChildren();
    for (const file of files) {
      const button = document.createElement('button'); button.className = 'file-button'; button.dataset.file = file.name;
      button.innerHTML = icon(file.readonly ? 'H' : 'C++');
      const label = document.createElement('span'); label.className = 'file-name'; label.textContent = file.name;
      button.append(label); button.title = file.name; button.onclick = () => activateFile(file.name); $('fileList').append(button);
    }
    if (state.editor && window.monaco) createModels();
    activateFile(state.main);
  }
  function applyProjectMode() {
    const name = $('projectSelect').selectedOptions[0]?.textContent || 'Proyek';
    $('projectTitle').textContent = state.own ? name : 'Interlock keselamatan';
    $('projectSubtitle').textContent = state.own ? 'ESP32 · proyek sendiri' : 'ESP32 · RFID · GPS · TFT';
    $('fileNoteTitle').textContent = state.own ? 'Kode proyek' : 'Firmware E-LOTO';
    $('fileNoteText').textContent = state.own ? 'sketch.ino milik proyek ini. Firmware E-LOTO tidak berubah.' : 'Draf tersimpan di workspace Lab. Kode final sumber tetap tersedia.';
    document.querySelector('.peripherals').hidden = state.own;
    $('draftStatus').textContent = state.own ? 'sketch.ino' : 'esp.ino final';
  }
  async function loadWorkspace(projectId) {
    const response = await fetch('/api/workspace' + (projectId === undefined ? '' : '?project=' + encodeURIComponent(projectId)));
    if (!response.ok) throw new Error('Workspace tidak dapat dimuat');
    const data = await response.json();
    state.project = data.project; state.own = data.own === true; state.board = data.board || null;
    state.build = data.build; state.online = data.online === true; state.unsaved = false;
    setFiles(data.files);
    state.dirty = !state.build || await hash(state.source) !== state.build.sha256;
    return data;
  }
  async function switchProject(projectId) {
    if (state.busy) return;
    if (state.running) await stop();
    clearTimeout(saveTimer);
    if (state.unsaved) { try { await api('save', { source: sketch(), project: state.project }); } catch (_) { /* tetap pindah */ } }
    try { await loadWorkspace(projectId); }
    catch (error) { toast(error.message); $('projectSelect').value = state.project; return; }
    $('projectSelect').value = state.project;
    $('chargerToggle').checked = false; updateBatteryRange(); applyProjectMode(); openCircuit(); controls();
  }
  async function compile() {
    if (state.busy || state.networkPending) return;
    clearTimeout(saveTimer); state.busy = true; controls(); selectConsole('compile');
    $('compileConsole').textContent = '';
    try { await api('compile', { source: sketch(), project: state.project }); state.unsaved = false; }
    catch (error) { state.busy = false; controls(); toast(error.message); }
  }
  async function run() {
    try { await api('run', { project: state.project }); selectConsole('serial'); }
    catch (error) { toast(error.message); }
  }
  async function setNetwork(online) {
    if (state.busy || state.networkPending || !state.connected || online === state.online) return;
    state.networkPending = true; controls();
    toast(state.running ? 'Memulai ulang ESP32 dan sesi alat dalam mode ' + (online ? 'online…' : 'offline…') : 'Mengatur mode ' + (online ? 'online…' : 'offline…'));
    try {
      await api('network', { online }); state.online = online;
      post({ type: 'network', online });
      toast(online ? 'Mode online aktif. WiFi virtual dan server tiruan lokal siap digunakan.' : 'Mode offline aktif. Alat memakai database SD.');
    } catch (error) { toast(error.message); }
    finally { state.networkPending = false; controls(); }
  }
  async function stop() { try { await api('stop'); } catch (error) { toast(error.message); } }
  async function save() {
    if (state.busy) return;
    try {
      clearTimeout(saveTimer); await api('save', { source: sketch(), project: state.project }); state.unsaved = false;
      $('draftStatus').textContent = 'Draf tersimpan'; toast('Draf disimpan di workspace Lab.');
    } catch (error) { toast(error.message); }
  }
  function download(blob, filename) {
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function input(data) { return state.running ? api('input', data).catch((error) => toast(error.message)) : Promise.resolve(); }
  function battery() { const volts = Number($('batterySlider').value); $('batteryValue').value = volts.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' V'; input({ cmd: 'adc', pin: 35, mv: volts * 200 }); }
  function charger() { input({ cmd: 'adc', pin: 32, mv: $('chargerToggle').checked ? (state.project.includes('dc-12v') ? 2520 : 1000) : 0 }); }
  function press(name, millivolts = keys[name]) {
    if (!state.running || physicalGesture) return;
    let finish;
    const released = new Promise((resolve) => finish = resolve);
    const gesture = { session: keySession, finish }; physicalGesture = gesture;
    // Pertahankan level ADC cukup lama untuk 16 sampel firmware pada CPU virtual.
    // Klik berurutan tetap berurutan; tahan lama tetap mengikuti pointer pengguna.
    keyQueue = keyQueue.then(async () => {
      const waitUntil = performance.now() + 6000;
      while (state.running && gesture.session === keySession && performance.now() < waitUntil && performance.now() - lastFrameAt < 500) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (!state.running || gesture.session !== keySession) return;
      pressedKey = name; document.querySelector(`[data-key="${name}"]`)?.classList.add('pressed');
      await input({ cmd: 'adc', pin: 34, mv: millivolts });
      await new Promise((resolve) => setTimeout(resolve, 1800)); await released;
      if (state.running && gesture.session === keySession) await input({ cmd: 'adc', pin: 34, mv: 3300 });
      pressedKey = null; document.querySelector(`[data-key="${name}"]`)?.classList.remove('pressed');
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
  }
  function release() { physicalGesture?.finish(); physicalGesture = null; }
  function clearInputs() {
    keySession++; release(); pressedKey = null; heldKeyboardKey = null;
    lastFrameAt = performance.now();
    document.querySelectorAll('.pressed').forEach((e) => e.classList.remove('pressed'));
    state.frame = null; $('tftImage').hidden = true; $('screenEmpty').hidden = false;
    $('captureTft').disabled = true;
    $('relayStatus').textContent = 'Relay OFF'; $('relayStatus').classList.remove('on');
  }
  function openCircuit() {
    circuitReady = false; pendingExport = null; clearTimeout(exportTimer);
    $('downloadCircuit').disabled = true; $('addPartBtn').disabled = true; $('legendBtn').disabled = true;
    $('circuitExportMenu').hidePopover();
    $('circuitFrame').src = '/studio/wiring.html' + (state.project ? '?proyek=' + encodeURIComponent(state.project) : '');
  }
  function updateBatteryRange() {
    const one = !state.project;
    $('batterySlider').min = one ? 2.7 : 8; $('batterySlider').max = one ? 4.3 : 13;
    $('batterySlider').value = one ? 3.7 : 11.1; battery();
  }
  function socket() {
    const ws = new WebSocket(`ws://${location.host}/api/events`); state.socket = ws;
    ws.onopen = () => { state.connected = true; $('connectionDot').className = 'dot green'; $('connectionText').textContent = 'Backend terhubung'; controls(); };
    ws.onclose = () => { state.connected = false; $('connectionDot').className = 'dot red'; $('connectionText').textContent = 'Backend terputus'; controls(); setTimeout(socket, 2000); };
    ws.onmessage = async (message) => {
      const event = JSON.parse(message.data);
      if (event.type === 'status') {
        const wasRunning = state.running;
        state.busy = event.busy; state.running = event.running; state.build = event.build; state.online = event.online === true;
        state.dirty = !state.build || await hash(sketch()) !== state.build.sha256;
        controls(); post({ type: 'state', running: state.running, online: state.online });
        if (state.running && !wasRunning) { $('tftImage').hidden = true; $('screenEmpty').hidden = false; }
        if (!state.running) clearInputs();
      } else if (event.type === 'session') { clearInputs(); $('serialConsole').textContent = ''; }
      else if (event.type === 'compile') append('compile', event.text);
      else if (event.type === 'serial') append('serial', event.text);
      else if (event.type === 'compile_done') {
        state.busy = false;
        if (event.ok) { state.build = event.build; state.dirty = false; $('draftStatus').textContent = 'Firmware terbaru'; toast('Compile berhasil. ESP32 siap dijalankan.'); }
        else toast('Compile gagal. Periksa pesan error di output compile.');
        controls();
      } else if (event.type === 'frame') {
        if (!state.running) return;
        lastFrameAt = performance.now();
        state.frame = event.data; $('tftImage').src = 'data:image/png;base64,' + event.data;
        $('captureTft').disabled = false;
        $('tftImage').hidden = false; $('screenEmpty').hidden = true; post({ type: 'frame', data: event.data });
      } else if (event.type === 'gpio') {
        post(event);
        if (event.pin === 25) { $('relayStatus').textContent = event.value ? 'Relay ON' : 'Relay OFF'; $('relayStatus').classList.toggle('on', !!event.value); }
      } else if (event.type === 'dir' || event.type === 'ledc') post(event);
      else if (event.type === 'system' && event.state === 'running') {
        // Perangkat virtual E-LOTO (baterai, charger, GPS) hanya untuk firmware E-LOTO.
        if (!state.own) { battery(); charger(); input({ cmd: 'gps', enabled: $('gpsToggle').checked }); }
      } else if (event.type === 'error') { append('serial', '[ERROR] ' + event.message + '\n'); toast(event.message); }
    };
  }
  $('compileBtn').onclick = compile; $('runBtn').onclick = run; $('stopBtn').onclick = stop; $('resetBtn').onclick = run;
  $('saveBtn').onclick = save;
  $('networkBtn').onclick = () => setNetwork(!state.online);
  $('downloadBtn').onclick = () => download(new Blob([sketch()], { type: 'text/plain;charset=utf-8' }), state.main);
  function positionExportMenu() {
    const menu = $('circuitExportMenu'), bounds = $('downloadCircuit').getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, bounds.right - menu.offsetWidth)) + 'px';
    menu.style.top = Math.max(8, Math.min(innerHeight - menu.offsetHeight - 8, bounds.bottom + 6)) + 'px';
  }
  $('circuitExportMenu').addEventListener('toggle', (event) => { if (event.newState === 'open') positionExportMenu(); });
  addEventListener('resize', () => { if ($('circuitExportMenu').matches(':popover-open')) positionExportMenu(); });
  document.querySelectorAll('[data-circuit-export]').forEach((button) => button.onclick = () => {
    $('circuitExportMenu').hidePopover();
    if (!circuitReady || pendingExport !== null) return;
    pendingExport = ++exportSequence; $('downloadCircuit').disabled = true;
    toast(button.dataset.circuitExport === 'json' ? 'Menyiapkan JSON proyek…' : 'Membuat gambar rangkaian HD…');
    post({ type: 'export', id: pendingExport, format: button.dataset.circuitExport });
    exportTimer = setTimeout(() => {
      pendingExport = null; $('downloadCircuit').disabled = !circuitReady;
      toast('Unduhan belum selesai. Coba lagi setelah rangkaian dimuat.');
    }, 30000);
  });
  // Lembar legenda ala peta (tab baru): gambar rangkaian bernomor + daftar komponen & warna kabel (parts/legend.js).
  const legendWaits = new Map();
  const requestLegend = () => new Promise((resolve, reject) => {
    const id = ++exportSequence; legendWaits.set(id, { resolve, reject }); post({ type: 'legend', id });
    setTimeout(() => { if (legendWaits.delete(id)) reject(new Error('Rangkaian belum siap. Coba lagi setelah rangkaian dimuat.')); }, 20000);
  });
  $('legendBtn').onclick = () => { if (circuitReady) LabLegend.open(requestLegend, $('projectSelect').selectedOptions[0]?.textContent || 'Rangkaian'); };
  $('editorFontSize').onchange = () => { state.fontSize = Number($('editorFontSize').value); editorFontSize(); remember({ fontSize: state.fontSize }); };
  $('captureTft').onclick = () => {
    if (!state.frame) return;
    const bytes = Uint8Array.from(atob(state.frame), (char) => char.charCodeAt(0));
    download(new Blob([bytes], { type: 'image/png' }), 'eloto-tft.png');
  };
  $('downloadLog').onclick = () => {
    const panel = $(state.console + 'Console');
    if (!panel.textContent.trim() || panel.querySelector('.console-welcome')) return toast('Belum ada keluaran untuk diunduh.');
    download(new Blob([panel.textContent], { type: 'text/plain;charset=utf-8' }), `eloto-${state.console}.log`);
  };
  $('openBtn').onclick = () => $('openInput').click();
  $('openInput').onchange = async () => { const file = $('openInput').files[0]; if (!file) return; if (file.size > 1024 * 1024) return toast('Berkas melebihi 1 MiB'); const text = await file.text(); activateFile(state.main); if (state.editor) state.models.get(state.main).setValue(text); else { state.source = text; $('fallbackEditor').value = text; changed(); } };
  $('projectSelect').onchange = () => switchProject($('projectSelect').value);
  $('batterySlider').oninput = battery; $('chargerToggle').onchange = charger;
  $('gpsToggle').onchange = () => input({ cmd: 'gps', enabled: $('gpsToggle').checked });
  $('tapBtn').onclick = () => { const card = state.cards[Number($('cardSelect').value)]; if (card) { input({ cmd: 'card', uid: card.uid }); toast('Kartu ' + card.name + ' ditempel'); } };
  function zoom(factor) {
    if (state.view === 'circuit') return post({ type: 'zoom', factor });
    state.tftZoom = Math.max(0.5, Math.min(3, state.tftZoom * factor));
    $('tftView').style.setProperty('--tft-zoom', state.tftZoom);
    remember({ tftZoom: state.tftZoom });
  }
  $('zoomIn').onclick = () => zoom(1.2); $('zoomOut').onclick = () => zoom(1 / 1.2);
  $('fitView').onclick = () => {
    if (state.view === 'circuit') return post({ type: 'fit' });
    state.tftZoom = 1; $('tftView').style.setProperty('--tft-zoom', 1);
    $('tftView').scrollTo(0, 0); remember({ tftZoom: 1 });
  };
  let expandedBeforeFullscreen = null;
  // Desktop lebar: Perangkat Virtual di dock bawah (sebelah Serial Monitor) agar rangkaian memakai seluruh panel kanan.
  // Mode Perbesar & layar sempit: kembali di dalam panel simulator.
  const wideDock = matchMedia('(min-width: 1151px)');
  function placePeripherals() {
    const panel = document.querySelector('.peripherals');
    const target = wideDock.matches && !document.body.classList.contains('simulation-expanded') ? $('bottomDock') : $('simulationSection');
    if (panel && panel.parentElement !== target) target.appendChild(panel);
  }
  wideDock.addEventListener('change', placePeripherals);
  function expandSimulation(expanded, persist = true) {
    document.body.classList.toggle('simulation-expanded', expanded);
    placePeripherals();
    document.body.classList.toggle('circuit-expanded', expanded && state.view === 'circuit');
    $('expandSimulation').setAttribute('aria-pressed', String(expanded));
    $('expandLabel').textContent = expanded ? 'Ukuran normal' : 'Perbesar';
    $('expandSimulation').title = expanded ? 'Kembali ke editor dan simulator' : 'Perbesar area simulator';
    if (persist) remember({ expanded });
    requestAnimationFrame(() => state.editor?.layout());
  }
  $('expandSimulation').onclick = async () => {
    if (document.fullscreenElement) {
      expandedBeforeFullscreen = false;
      remember({ expanded: false });
      await document.exitFullscreen();
    } else expandSimulation(!document.body.classList.contains('simulation-expanded'));
  };
  $('fullscreenBtn').onclick = async () => {
    try {
      if (document.fullscreenElement) return await document.exitFullscreen();
      expandedBeforeFullscreen = document.body.classList.contains('simulation-expanded');
      expandSimulation(true, false);
      if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else toast('Area simulator diperbesar. Layar penuh browser dapat dibuka lewat F11.');
    } catch (error) {
      expandedBeforeFullscreen = null;
      toast('Area simulator diperbesar. Gunakan F11 untuk layar penuh browser.');
    }
  };
  document.addEventListener('fullscreenchange', () => {
    const active = !!document.fullscreenElement;
    $('fullscreenBtn').setAttribute('aria-pressed', String(active));
    $('fullscreenBtn').title = $('fullscreenBtn').ariaLabel = active ? 'Keluar layar penuh' : 'Layar penuh';
    $('fullscreenLabel').textContent = active ? 'Keluar layar penuh' : 'Layar penuh';
    if (!active && expandedBeforeFullscreen !== null) {
      expandSimulation(expandedBeforeFullscreen, false); expandedBeforeFullscreen = null;
    }
  });
  addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if ($('circuitExportMenu').matches(':popover-open')) {
      event.preventDefault(); $('circuitExportMenu').hidePopover(); return;
    }
    if (!document.fullscreenElement && document.body.classList.contains('simulation-expanded')) expandSimulation(false);
  });
  placePeripherals();
  const divider = $('workspaceDivider');
  let panelShare = savedNumber('editorShare2', 40, 25, 75), resizingPanels = false;
  function resizePanels(share) {
    const width = document.querySelector('.workspace').clientWidth;
    if (width < 821) return;
    const minimum = Math.max(25, 300 / width * 100), maximum = Math.min(75, 100 - 320 / width * 100);
    panelShare = Math.max(minimum, Math.min(maximum, share));
    document.querySelector('.workspace').style.setProperty('--editor-share', panelShare + '%');
    divider.setAttribute('aria-valuenow', Math.round(panelShare));
  }
  divider.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault(); divider.setPointerCapture(event.pointerId);
    resizingPanels = true; document.body.classList.add('resizing-panels');
  });
  addEventListener('pointermove', (event) => {
    if (!resizingPanels) return;
    const bounds = document.querySelector('.workspace').getBoundingClientRect();
    resizePanels((event.clientX - bounds.left) / bounds.width * 100);
  }, true);
  function finishResize() {
    if (resizingPanels) remember({ editorShare2: panelShare });
    resizingPanels = false; document.body.classList.remove('resizing-panels');
  }
  addEventListener('pointerup', finishResize, true); addEventListener('pointercancel', finishResize, true);
  divider.addEventListener('lostpointercapture', (event) => { if (!event.buttons) finishResize(); });
  addEventListener('blur', finishResize);
  divider.addEventListener('dblclick', () => { resizePanels(40); remember({ editorShare2: panelShare }); });
  divider.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault(); resizePanels(panelShare + (event.key === 'ArrowLeft' ? -2 : 2)); remember({ editorShare2: panelShare });
  });
  addEventListener('resize', () => resizePanels(panelShare));
  document.querySelectorAll('[data-key]').forEach((button) => button.addEventListener('pointerdown', (event) => { event.preventDefault(); button.focus({ preventScroll: true }); button.setPointerCapture(event.pointerId); press(button.dataset.key); }));
  addEventListener('pointerup', release); addEventListener('pointercancel', release);
  addEventListener('blur', () => { release(); heldKeyboardKey = null; });
  addEventListener('keydown', (event) => {
    if (heldKeyboardKey && heldKeyboardKey === (event.code || event.key)) { event.preventDefault(); return; }
    if (!state.running || event.repeat || event.ctrlKey || event.metaKey || event.altKey || heldKeyboardKey) return;
    const target = event.target;
    if (!target.closest?.('.keypad, #tftView') || (target.closest('button') && !target.dataset.key)) return;
    let key = { ArrowUp: 'ATAS', ArrowDown: 'BAWAH', ArrowLeft: 'KIRI', ArrowRight: 'KANAN', Enter: 'OK', ' ': 'OK' }[event.key];
    if (!key) return;
    if ((event.key === 'Enter' || event.key === ' ') && target.dataset.key) key = target.dataset.key;
    event.preventDefault(); heldKeyboardKey = event.code || event.key; press(key);
  });
  addEventListener('keyup', (event) => {
    if (heldKeyboardKey !== (event.code || event.key)) return;
    event.preventDefault(); release(); heldKeyboardKey = null;
  });
  function selectView(view, persist = true) {
    state.view = view;
    document.body.classList.toggle('circuit-expanded', view === 'circuit' && document.body.classList.contains('simulation-expanded'));
    $('downloadCircuit').hidden = view !== 'circuit'; $('legendBtn').hidden = view !== 'circuit';
    $('circuitExportMenu').hidePopover();
    document.querySelectorAll('[data-view]').forEach((button) => { const active = button.dataset.view === view; button.classList.toggle('active', active); button.setAttribute('aria-selected', String(active)); });
    $('circuitFrame').hidden = view !== 'circuit'; $('tftView').hidden = view !== 'tft';
    for (const [id, label] of [['zoomIn', 'Perbesar'], ['zoomOut', 'Perkecil']]) {
      $(id).title = label + (state.view === 'tft' ? ' layar TFT' : ' rangkaian');
      $(id).setAttribute('aria-label', $(id).title);
    }
    if (persist) remember({ view });
  }
  document.querySelectorAll('[data-view]').forEach((button) => button.onclick = () => selectView(button.dataset.view));
  document.querySelectorAll('[data-console]').forEach((button) => button.onclick = () => selectConsole(button.dataset.console));
  $('clearConsole').onclick = () => $(state.console + 'Console').textContent = '';
  $('collapseConsole').onclick = () => remember({ consoleCollapsed: document.querySelector('.console').classList.toggle('collapsed') });
  $('serialForm').onsubmit = (event) => { event.preventDefault(); const text = $('serialText').value; if (text) { input({ cmd: 'serial', text }); $('serialText').value = ''; } };
  addEventListener('keydown', (event) => {
    if (event.altKey || event.shiftKey || (!event.ctrlKey && !event.metaKey)) return;
    if (event.key !== 'Enter' && event.key.toLowerCase() !== 's') return;
    event.preventDefault(); event.stopPropagation();
    if (event.repeat) return;
    if (event.key === 'Enter') compile(); else save();
  }, true);
  addEventListener('message', (event) => {
    if (event.source !== $('circuitFrame').contentWindow || event.origin !== location.origin || !event.data.elotoLab) return;
    const data = event.data;
    if (data.type === 'ready') {
      circuitReady = true; $('downloadCircuit').disabled = pendingExport !== null; $('addPartBtn').disabled = false; $('legendBtn').disabled = false;
      post({ type: 'state', running: state.running, online: state.online }); if (state.frame) post({ type: 'frame', data: state.frame });
      if (state.pendingBoard) { post({ type: 'addLibrary', templateId: state.pendingBoard, quiet: true }); state.pendingBoard = null; }
    }
    else if (data.type === 'labInput') { const { type, ...command } = data; input(command); }
    else if (data.type === 'labProblem') { if (performance.now() - problemAt > 5000) { problemAt = performance.now(); toast(data.message); append('serial', '[RANGKAIAN] ' + data.message + '\n'); } }
    else if (data.type === 'library') onLibrary(data);
    else if (data.type === 'partAdded') { if (!data.quiet) toast((data.name || 'Komponen') + ' ditambahkan. ' + (data.hint || 'Sambungkan pinnya dengan kabel.')); }
    else if (data.type === 'toast') toast(data.message);
    else if (data.type === 'error') toast(data.message);
    else if (data.type === 'network') setNetwork(data.online === true);
    else if (data.type === 'legend') { const wait = legendWaits.get(data.id); if (wait) { legendWaits.delete(data.id); if (data.error) wait.reject(new Error(data.error)); else wait.resolve(data); } }
    else if (data.type === 'exported' && data.id === pendingExport) {
      pendingExport = null; clearTimeout(exportTimer); $('downloadCircuit').disabled = !circuitReady;
      if (data.error) return toast('Unduhan gagal: ' + data.error);
      if (!(data.blob instanceof Blob)) return toast('Unduhan gagal: hasil rangkaian tidak tersedia.');
      download(data.blob, data.filename); toast(data.message);
    }
    else if (data.type === 'escape' && !document.fullscreenElement) expandSimulation(false);
    else if (data.type === 'power') { if (data.on && !state.running) run(); else if (!data.on && state.running) stop(); }
    else if (data.type === 'key') { if (data.down && data.name in keys) press(data.name, data.mv); else release(); }
    else if (data.type === 'input') {
      const m = data.message;
      if (m.type === 'adc' && !(m.pin === 34 && pressedKey) && !state.own) input({ cmd: 'adc', pin: m.pin, mv: m.mv });
      else if (m.type === 'sensors') for (const [pin, mv] of Object.entries(m.adc || {})) {
        if (Number(pin) !== 34 || !pressedKey) input({ cmd: 'adc', pin: Number(pin), mv });
      }
      else if (m.type === 'card' && m.pressed && state.cards[m.index]) input({ cmd: 'card', uid: state.cards[m.index].uid });
    }
  });
  // ---------------------------------------------------------------- + Komponen (gaya velxio)
  // Perilaku yang sudah dihidupkan engine tahap 1 (parts/engine.js).
  const SIM_READY = new Set(['tft-ili9488', 'rdm6300', 'sim808', 'adkey', 'solenoid-lock', 'latch-switch', 'pack3s', 'charger3s', 'lipo1s', 'lcbst', 'vsensor', 'gps-antenna', 'led', 'rgb-led', 'led-bar', '7segment', 'buzzer', 'button', 'slide-switch', 'dip-switch', 'pot', 'joystick', 'servo',
    'stepper', 'keypad', 'encoder', 'analog-module', 'ntc', 'pir', 'tilt', 'heartbeat', 'relay-ks2e', 'resistor', 'battery', 'regulator', 'diode',
    'zener', 'npn', 'pnp', 'nmos', 'pmos', 'opto', 'gate', 'ic-logic', 'flipflop', '74hc595', 'l293d', 'opamp', 'a4988', 'relay-spdt',
    'breadboard', 'inductor', 'capacitor', 'mcu-esp32', 'siggen', 'khurslabs-shield']);
  const CATEGORY_ORDER = ['E-LOTO', 'Board', 'Input', 'Output', 'Display', 'Sensor', 'Modul', 'Aktuator', 'Analog', 'Logika', 'Daya', 'Pasif'];
  const thumbs = new Map();
  function partThumb(item) {
    if (item.thumb !== undefined && item.kind === 'E-LOTO') return item.thumb;
    if (!thumbs.has(item.id)) { const part = window.LabParts?.get(item.id); thumbs.set(item.id, part ? LabParts.toDataUrl(part.svg) : null); }
    return thumbs.get(item.id);
  }
  function onLibrary(data) {
    const lab = (data.lab || []).map((p) => ({ id: p.id, kind: p.source === 'wokwi' ? 'Wokwi' : 'Lab', name: p.name, category: p.category,
      description: p.description || '', status: SIM_READY.has(p.sim) ? 'live' : 'view' }));
    // Komponen E-LOTO dihidupkan simulasi Studio (firmware asli + aturan kabel E-LOTO).
    const eloto = (data.eloto || []).map((x) => ({ id: x.id, kind: 'E-LOTO', name: x.name, category: 'E-LOTO', thumb: x.thumb,
      description: `${x.category} · ${x.pins} pin`, status: 'live' }));
    state.library = [...eloto, ...lab];
    renderPicker();
  }
  function renderPicker() {
    if (!state.library) return;
    const query = $('partSearch').value.trim().toLocaleLowerCase('id');
    const matches = (item) => !query || `${item.name} ${item.category} ${item.description} ${item.id} ${item.kind}`.toLocaleLowerCase('id').includes(query);
    const counts = new Map();
    state.library.filter(matches).forEach((item) => counts.set(item.category, (counts.get(item.category) || 0) + 1));
    const categories = ['Semua', ...[...counts.keys()].sort((a, b) => ((CATEGORY_ORDER.indexOf(a) + 99) % 99) - ((CATEGORY_ORDER.indexOf(b) + 99) % 99) || a.localeCompare(b, 'id'))];
    if (!categories.includes(pickerCategory)) pickerCategory = 'Semua';
    $('partCategories').replaceChildren(...categories.map((name) => {
      const button = document.createElement('button'); button.type = 'button';
      button.setAttribute('aria-pressed', String(name === pickerCategory));
      button.append(name); const small = document.createElement('small');
      small.textContent = name === 'Semua' ? [...counts.values()].reduce((a, b) => a + b, 0) : counts.get(name); button.append(small);
      button.onclick = () => { pickerCategory = name; renderPicker(); };
      return button;
    }));
    const list = state.library.filter((item) => matches(item) && (pickerCategory === 'Semua' || item.category === pickerCategory));
    $('partPickerCount').textContent = `${state.library.length} komponen · ${state.library.filter((x) => x.status === 'live').length} sudah hidup di simulasi`;
    if (!list.length) { const empty = document.createElement('p'); empty.className = 'picker-empty'; empty.textContent = 'Komponen tidak ditemukan.'; $('partGrid').replaceChildren(empty); return; }
    $('partGrid').replaceChildren(...list.map((item) => {
      const card = document.createElement('button'); card.type = 'button'; card.className = 'part-card';
      card.title = `${item.name}\n${item.description}\nSumber: ${item.kind}`;
      const box = document.createElement('div'), src = partThumb(item);
      box.className = 'part-thumb' + (src ? '' : ' none');
      if (src) { const image = document.createElement('img'); image.alt = ''; image.loading = 'lazy'; image.src = src; box.append(image); } else box.textContent = '▣';
      const name = document.createElement('span'); name.className = 'part-name'; name.textContent = item.name;
      const meta = document.createElement('span'); meta.className = 'part-meta';
      const where = document.createElement('span'); where.textContent = item.kind === 'E-LOTO' ? item.description : `${item.category} · ${item.kind}`;
      const pill = document.createElement('span'); pill.className = 'sim-pill' + (item.status === 'view' ? ' off' : '');
      pill.textContent = item.status === 'view' ? 'TAMPILAN' : 'HIDUP';
      meta.append(where, pill); card.append(box, name, meta);
      card.onclick = () => {
        post(item.kind === 'E-LOTO' ? { type: 'addLibrary', templateId: item.id } : { type: 'addPart', partId: item.id });
        $('partPicker').close();
      };
      return card;
    }));
  }
  function openPicker() {
    if (!circuitReady) return toast('Rangkaian masih dimuat…');
    if (state.running) toast('Komponen dapat ditambah saat berjalan; susun kabel lebih mudah saat ESP32 berhenti.');
    $('partSearch').value = ''; $('partPicker').showModal(); $('partSearch').focus();
    if (state.library) renderPicker(); else { $('partPickerCount').textContent = 'Memuat katalog…'; post({ type: 'getLibrary' }); }
  }
  $('addPartBtn').onclick = openPicker;
  $('partSearch').oninput = renderPicker;
  $('partSearch').onkeydown = (event) => { if (event.key === 'Enter') { event.preventDefault(); $('partGrid').querySelector('.part-card')?.click(); } };
  document.querySelectorAll('dialog [data-close]').forEach((button) => button.onclick = () => button.closest('dialog').close());
  document.querySelectorAll('dialog.lab-dialog').forEach((dialog) => dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); }));
  addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'a' || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable], .monaco-editor')) return;
    event.preventDefault(); openPicker();
  });
  // ---------------------------------------------------------------- Proyek baru
  $('newProjectBtn').onclick = () => {
    $('newProjectForm').reset(); $('newProjectError').hidden = true;
    $('copyHint').textContent = state.own ? 'Komponen, kabel, dan kode proyek ini ikut disalin' : 'Komponen dan kabel ikut disalin; kode mulai dari contoh berkedip (firmware E-LOTO tetap di proyek E-LOTO)';
    $('newProjectBoardField').hidden = false;
    $('newProjectDialog').showModal(); $('newProjectName').focus();
  };
  $('newProjectForm').addEventListener('change', () => { $('newProjectBoardField').hidden = $('newProjectForm').template.value !== 'kosong'; });
  $('newProjectForm').onsubmit = async (event) => {
    event.preventDefault();
    const name = $('newProjectName').value.trim(), template = $('newProjectForm').template.value, board = $('newProjectBoard').value;
    if (!name) return;
    $('newProjectSubmit').disabled = true; $('newProjectError').hidden = true;
    try {
      if (template === 'salin' && state.unsaved) await api('save', { source: sketch(), project: state.project });
      const response = await fetch('/api/projects/new', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, template, from: state.project, board }) });
      if (!response.ok) throw new Error((await response.text()) || 'Proyek gagal dibuat');
      const created = await response.json();
      $('projectSelect').add(new Option(created.name, created.id));
      state.pendingBoard = template === 'kosong' && board !== 'none' ? board : null;
      $('newProjectDialog').close();
      await switchProject(created.id);
      toast(`Proyek "${created.name}" dibuat. Tambahkan komponen dengan + Komponen.`);
    } catch (error) { $('newProjectError').textContent = error.message; $('newProjectError').hidden = false; }
    finally { $('newProjectSubmit').disabled = false; }
  };
  async function init() {
    const data = await loadWorkspace(); state.cards = data.cards;
    for (const project of data.projects) $('projectSelect').add(new Option(project.name, project.id));
    $('projectSelect').value = state.project;
    data.cards.forEach((card, index) => $('cardSelect').add(new Option(`${card.name} · ${card.role}`, index)));
    initEditor(); editorFontSize(); activateFile(state.main); updateBatteryRange(); applyProjectMode(); openCircuit(); socket(); controls();
    selectView(preferences.view === 'tft' ? 'tft' : 'circuit', false);
    $('tftView').style.setProperty('--tft-zoom', state.tftZoom);
    expandSimulation(preferences.expanded === true, false); resizePanels(panelShare);
    document.querySelector('.console').classList.toggle('collapsed', preferences.consoleCollapsed === true);
  }
  init().catch((error) => { toast(error.message); $('stateText').textContent = 'Workspace gagal dimuat'; });
})();
