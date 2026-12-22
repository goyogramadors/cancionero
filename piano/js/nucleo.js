/* Piano Master: música, sonido, entradas (MIDI, micrófono, teclado del computador) y guardado. */
window.PM = window.PM || {};
{
  const PM = window.PM;

  // ---------- guardado ----------
  PM.store = {
    get(k, def) { try { const v = localStorage.getItem('pm_' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem('pm_' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };

  PM.ajustes = Object.assign({
    latinas: true,        // Do Re Mi o C D E
    volumen: 0.8,
    letras: matchMedia('(hover:hover) and (pointer:fine)').matches, // teclas del computador sobre el piano
    sonarMidi: true,      // sonar en el computador lo que llega por cable
    metronomo: false,
    ventana: 3.2,         // segundos de música visibles
    sensibilidad: 0.5,    // del micrófono, 0..1
    octavas: true,        // con micrófono, aceptar la nota en otra octava
  }, PM.store.get('ajustes', {}));
  PM.guardarAjustes = () => PM.store.set('ajustes', PM.ajustes);

  // ---------- música ----------
  const ES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
  const EN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const BASE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  PM.musica = {
    esNegra: m => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12),
    freq: m => 440 * Math.pow(2, (m - 69) / 12),
    nombre(m, oct) { return (PM.ajustes.latinas ? ES : EN)[m % 12] + (oct ? Math.floor(m / 12) - 1 : ''); },
    nota(s) {
      const r = /^([A-G])(#|b)?(-?\d)$/.exec(s);
      if (!r) throw new Error('Nota no reconocida: ' + s);
      return BASE[r[1]] + (r[2] === '#' ? 1 : r[2] === 'b' ? -1 : 0) + (Number(r[3]) + 1) * 12;
    },
  };

  // ---------- sonido ----------
  let ac = null, salida = null;
  const voces = new Map(), todas = new Set();
  let ondaGrave, ondaAguda;
  function contexto() {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      salida = ac.createGain();
      salida.gain.value = PM.ajustes.volumen;
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 4;
      salida.connect(comp); comp.connect(ac.destination);
      const onda = a => ac.createPeriodicWave(new Float32Array(a.length), new Float32Array(a));
      ondaGrave = onda([0, 1, .62, .42, .3, .2, .14, .09, .07, .04, .03]);
      ondaAguda = onda([0, 1, .34, .14, .06, .03]);
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }
  function voz(m, vel, cuando) {
    const c = contexto(), t = Math.max(c.currentTime, cuando || 0), f = PM.musica.freq(m);
    const g = c.createGain(), filtro = c.createBiquadFilter();
    filtro.type = 'lowpass';
    filtro.frequency.setValueAtTime(Math.min(14000, f * (4 + vel * 7)), t);
    filtro.frequency.setTargetAtTime(Math.min(7000, f * 2.4), t + .02, .45);
    const pico = .34 * vel * (m < 48 ? 1.15 : 1);
    const cola = Math.min(2.6, Math.max(.22, 1.1 * Math.pow(2, -(m - 60) / 18)));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(pico, t + .004);
    g.gain.setTargetAtTime(pico * .42, t + .006, .12);
    g.gain.setTargetAtTime(.00001, t + .3, cola);
    const oscs = [-1.2, 1.4].map(cent => {
      const o = c.createOscillator();
      o.setPeriodicWave(m < 66 ? ondaGrave : ondaAguda);
      o.frequency.value = f; o.detune.value = cent;
      o.connect(filtro); o.start(t); o.stop(t + 8);
      return o;
    });
    filtro.connect(g); g.connect(salida);
    const v = {
      fin(en) {
        const x = Math.max(c.currentTime, en || 0);
        if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(x); else g.gain.cancelScheduledValues(x);
        g.gain.setTargetAtTime(0, x, .07);
        oscs.forEach(o => { try { o.stop(x + .5); } catch (e) {} });
      },
    };
    todas.add(v);
    oscs[0].onended = () => { todas.delete(v); g.disconnect(); };
    return v;
  }
  const parlanteYMic = () => PM.entrada.estado.mic === 'escuchando' && !PM.ajustes.audifonos;
  PM.audio = {
    contexto,
    on(m, vel = .8) { PM.audio.off(m); voces.set(m, voz(m, vel)); },
    off(m) { const v = voces.get(m); if (v) { v.fin(); voces.delete(m); } },
    tocar(m, dur, vel = .7, retardo = 0) {
      const t = contexto().currentTime + retardo;
      if (parlanteYMic() && PM.vista !== 'tocar') PM.entrada.sordoHasta = Math.max(PM.entrada.sordoHasta, performance.now() + (retardo + dur + .25) * 1000);
      voz(m, vel, t).fin(t + Math.max(.08, dur));
    },
    click(fuerte) {
      if (parlanteYMic()) return; // el micrófono contaría el clic como una nota: queda sólo el pulso visual
      const c = contexto(), o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
      o.type = 'square'; o.frequency.value = fuerte ? 1760 : 1180;
      g.gain.setValueAtTime(fuerte ? .11 : .06, t); g.gain.exponentialRampToValueAtTime(.0001, t + .045);
      o.connect(g); g.connect(salida); o.start(t); o.stop(t + .06);
    },
    callar() { [...todas].forEach(v => v.fin()); voces.clear(); },
    volumen(v) { PM.ajustes.volumen = v; if (salida) salida.gain.value = v; },
  };

  // ---------- entradas ----------
  const oyentes = new Set();
  const apretadas = new Map(); // m -> fuente
  const E = PM.entrada = {
    apretadas,
    estado: { midi: 'apagado', midiNombre: '', mic: 'apagado', micNivel: 0, micNota: null },
    suscribir(fn) { oyentes.add(fn); return () => oyentes.delete(fn); },
    alCambiar: new Set(),
    on(m, vel, fuente) {
      if (fuente !== 'mic' && !(fuente === 'midi' && !PM.ajustes.sonarMidi)) { PM.audio.on(m, vel); E.sordoHasta = performance.now() + 350; }
      apretadas.set(m, fuente);
      const ev = { tipo: 'on', m, vel, fuente, t: performance.now() };
      [...oyentes].forEach(f => f(ev));
    },
    off(m, fuente) {
      if (!apretadas.has(m)) return;
      if (fuente !== 'mic') PM.audio.off(m);
      apretadas.delete(m);
      const ev = { tipo: 'off', m, vel: 0, fuente, t: performance.now() };
      [...oyentes].forEach(f => f(ev));
    },
  };
  const avisar = () => E.alCambiar.forEach(f => f(E.estado));

  // Teclado del computador
  const FILA1 = ['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM', 'Comma', 'KeyL', 'Period', 'Semicolon', 'Slash'];
  const FILA2 = ['KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU', 'KeyI', 'Digit9', 'KeyO', 'Digit0', 'KeyP', 'BracketLeft', 'Equal', 'BracketRight'];
  const LETRA = { Comma: ',', Period: '.', Semicolon: 'Ñ', Slash: '-', BracketLeft: '´', Equal: '¿', BracketRight: '+' };
  const mapa = {};
  FILA1.forEach((c, i) => mapa[c] = 48 + i);
  FILA2.forEach((c, i) => mapa[c] = 60 + i);
  const inverso = {};
  Object.keys(mapa).forEach(c => inverso[mapa[c]] = LETRA[c] || c.replace(/Key|Digit/, ''));
  E.octava = 0;
  E.letraDe = m => inverso[m - E.octava * 12] || '';
  E.acomodar = notas => { // elige la octava del computador que cubre más notas
    let mejor = 0, max = -1;
    for (const o of [0, 1, -1, 2, -2]) {
      const n = notas.filter(m => inverso[m - o * 12]).length;
      if (n > max) { max = n; mejor = o; }
    }
    E.octava = mejor;
  };
  const abajo = {};
  addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') return;
    if (!(e.code in mapa)) return;
    e.preventDefault();
    abajo[e.code] = mapa[e.code] + E.octava * 12;
    E.on(abajo[e.code], .8, 'teclado');
  });
  addEventListener('keyup', e => { if (abajo[e.code] != null) { E.off(abajo[e.code], 'teclado'); delete abajo[e.code]; } });
  addEventListener('blur', () => { Object.keys(abajo).forEach(c => { E.off(abajo[c], 'teclado'); delete abajo[c]; }); });

  // Piano por cable o Bluetooth (Web MIDI)
  E.conectarMidi = async () => {
    if (!navigator.requestMIDIAccess) { E.estado.midi = 'sin-soporte'; avisar(); return false; }
    try {
      const acc = await navigator.requestMIDIAccess();
      const conectar = () => {
        const nombres = [];
        acc.inputs.forEach(i => { nombres.push(i.name || 'Piano'); i.onmidimessage = mensaje; });
        E.estado.midi = nombres.length ? 'conectado' : 'sin-piano';
        E.estado.midiNombre = nombres.join(', ');
        avisar();
      };
      acc.onstatechange = conectar; conectar();
      return true;
    } catch (e) { E.estado.midi = 'bloqueado'; avisar(); return false; }
  };
  function mensaje(e) {
    const [s, m, v] = e.data, tipo = s & 0xf0;
    if (tipo === 0x90 && v > 0) E.on(m, .25 + .75 * v / 127, 'midi');
    else if (tipo === 0x80 || tipo === 0x90) E.off(m, 'midi');
  }

  // ---------- micrófono ----------
  // Dos lecturas de la misma señal: la altura de una nota sola (YIN) y, cuando el juego
  // espera un acorde, si la energía de cada nota pedida subió (E.escucharNotas).
  let flujo = null, an = null, anF = null, buf = null, esp = null, previo = null, timer = 0;
  let ultima = null, cand = null, veces = 0, rmsLento = 0, hfLento = 0, silencio = 0, ultimoAtaque = 0;
  E.sordoHasta = 0;             // mientras la app hace sonar algo, el micrófono no cuenta
  E.esperadas = () => [];       // el reproductor dice qué notas espera
  E.conectarMic = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { E.estado.mic = 'sin-soporte'; avisar(); return false; }
    E.estado.mic = 'pidiendo'; avisar();
    try {
      flujo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const c = contexto(), src = c.createMediaStreamSource(flujo);
      an = c.createAnalyser(); an.fftSize = 4096; an.smoothingTimeConstant = 0;
      anF = c.createAnalyser(); anF.fftSize = 8192; anF.smoothingTimeConstant = 0; anF.minDecibels = -110;
      src.connect(an); src.connect(anF);
      buf = new Float32Array(an.fftSize); esp = new Float32Array(anF.frequencyBinCount); previo = null;
      E._fuente = src;
      clearInterval(timer); timer = setInterval(oir, 25);
      E.estado.mic = 'escuchando'; avisar();
      return true;
    } catch (e) { E.estado.mic = e && e.name === 'NotFoundError' ? 'sin-microfono' : 'bloqueado'; avisar(); return false; }
  };
  E.apagarMic = () => {
    clearInterval(timer);
    if (flujo) flujo.getTracks().forEach(t => t.stop());
    if (E._fuente) E._fuente.disconnect();
    if (ultima != null) E.off(ultima, 'mic');
    flujo = null; ultima = null; E.estado.mic = 'apagado'; E.estado.micNivel = 0; avisar();
  };
  PM.detectarAltura = (x, sr, umbral = .16) => { // YIN; devuelve {f, claridad}
    const W = 1536, max = Math.min(x.length - W, Math.floor(sr / 60)), min = Math.floor(sr / 2200);
    const d = new Float32Array(max + 1);
    let acum = 0, tau = -1, mejor = 1, tMejor = -1;
    d[0] = 1;
    for (let t = 1; t <= max; t++) {
      let s = 0;
      for (let i = 0; i < W; i += 2) { const q = x[i] - x[i + t]; s += q * q; }
      acum += s; d[t] = acum ? s * t / acum : 1;
    }
    for (let t = min; t < max; t++) {
      if (d[t] < mejor) { mejor = d[t]; tMejor = t; }
      if (d[t] < umbral) { while (t + 1 < max && d[t + 1] < d[t]) t++; tau = t; break; }
    }
    if (tau < 0) { if (mejor > .3) return { f: 0, claridad: 0 }; tau = tMejor; }
    const a = d[tau - 1], b = d[tau], c = d[tau + 1], den = a + c - 2 * b;
    return { f: sr / (tau + (den ? (a - c) / (2 * den) : 0)), claridad: 1 - b };
  };
  function energia(espectro, m, sr, n) { // dB máximo en el fundamental y el segundo armónico
    let total = 0;
    for (const k of [1, 2]) {
      const b = PM.musica.freq(m) * k * n / sr;
      let p = -140;
      for (let i = Math.max(1, Math.floor(b * .985)); i <= Math.ceil(b * 1.015); i++) p = Math.max(p, espectro[i]);
      total += p * (k === 1 ? .7 : .3);
    }
    return total;
  }
  function oir() {
    if (!an) return;
    an.getFloatTimeDomainData(buf);
    let s = 0;
    for (let i = buf.length - 1024; i < buf.length; i++) s += buf[i] * buf[i];
    const rms = Math.sqrt(s / 1024), ahora = performance.now();
    E.estado.micNivel = rms;
    const piso = .022 * Math.pow(.06, PM.ajustes.sensibilidad); // 0 → 0.022, 1 → 0.0013
    const sr = ac.sampleRate;
    // Un golpe nuevo sube el volumen o, si la nota anterior todavía suena, los agudos
    let hf = 0;
    for (let i = buf.length - 1024; i < buf.length; i++) { const q = buf[i] - 2 * buf[i - 1] + buf[i - 2]; hf += q * q; }
    hf = Math.sqrt(hf / 1024);
    const ataque = rms > piso && ahora - ultimoAtaque > 120 && (rms > rmsLento * 1.45 || hf > hfLento * 1.9 && hf > piso * .06);
    hfLento = hf > hfLento ? hfLento * .5 + hf * .5 : hfLento * .88 + hf * .12;
    rmsLento = rms > rmsLento ? rmsLento * .6 + rms * .4 : rmsLento * .9 + rms * .1;
    if (ahora < E.sordoHasta) { cand = null; veces = 0; return; }
    if (ataque) ultimoAtaque = ahora;

    // Acordes: comparo el espectro con el de hace unos 100 ms
    const pedidas = E.esperadas();
    anF.getFloatFrequencyData(esp);
    if (!previo) previo = [];
    previo.push(new Float32Array(esp)); if (previo.length > 6) previo.shift();
    if (pedidas.length > 1 && ahora - ultimoAtaque < 260) {
      const antes = previo[0];
      const ruido = 20 * Math.log10(piso) - 34;
      for (const m of pedidas) {
        const e = energia(esp, m, sr, anF.fftSize);
        const lados = Math.max(energia(esp, m - 1, sr, anF.fftSize), energia(esp, m + 1, sr, anF.fftSize));
        if (e > ruido && e - energia(antes, m, sr, anF.fftSize) > 7 && e >= lados - 1) {
          E.on(m, .7, 'mic'); setTimeout(() => E.off(m, 'mic'), 160);
        }
      }
      E.estado.micNota = null;
      return;
    }

    if (rms < piso) {
      if (++silencio > 4 && ultima != null) { E.off(ultima, 'mic'); ultima = null; E.estado.micNota = null; }
      cand = null; veces = 0; return;
    }
    silencio = 0;
    if (ahora - ultimoAtaque < 58) { cand = null; veces = 0; return; } // el golpe todavía arrastra la nota anterior
    const { f, claridad } = PM.detectarAltura(buf.subarray(buf.length - 1536 - Math.floor(sr / 60)), sr);
    if (!f || claridad < .72) return;
    const m = Math.round(69 + 12 * Math.log2(f / 440));
    if (m < 24 || m > 108) return;
    if (m === cand) veces++; else { cand = m; veces = 1; }
    if (veces >= 2 && (m !== ultima || ahora - ultimoAtaque < 200 && E._ataqueUsado !== ultimoAtaque)) {
      if (ultima != null) E.off(ultima, 'mic');
      ultima = m; E._ataqueUsado = ultimoAtaque; E.estado.micNota = m;
      E.on(m, Math.min(1, .4 + rms * 4), 'mic');
    }
  }
}
