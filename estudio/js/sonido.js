/* ============================================================
   Mini Estudio — sonido: mezcla, reproducción, efectos, grabación
   y exportación. Cuelga de window.ME (ver CONTRATO.md).

   Velocidad y tono: reutiliza el procesador de Canta
   (app/tools/canta/canta-dsp.js, vocoder de fase), así la velocidad
   cambia SIN cambiar el tono. Si ese archivo no se puede cargar, se usa
   la velocidad simple del navegador (que sí sube o baja el tono) y se avisa.
   ============================================================ */
(function () {
  'use strict';
  var ME = window.ME, U = ME.util, P = ME.proyecto;
  var DSP_URL = '../app/tools/canta/canta-dsp.js';

  var A = ME.audio = {};
  var _ctx = null;
  A.ctx = function () {
    if (!_ctx) {
      var C = window.AudioContext || window.webkitAudioContext;
      _ctx = new C({ latencyHint: 'interactive' });
    }
    if (_ctx.state === 'suspended') _ctx.resume();
    return _ctx;
  };

  /* ---------------- audios: decodificar y procesar ---------------- */
  var originales = {};   // audioId -> AudioBuffer
  var procesados = {};   // clave -> Promise<AudioBuffer>
  var picos = {};        // audioId -> Float32Array (para dibujar la onda)

  A.decodificar = function (arrayBuffer) {
    var c = A.ctx();
    return new Promise(function (res, rej) {
      var p = c.decodeAudioData(arrayBuffer, res, function (e) { rej(e || new Error('No se pudo leer ese audio.')); });
      if (p && p.catch) p.catch(function () {});
    });
  };
  A.original = function (audioId) {
    if (originales[audioId]) return Promise.resolve(originales[audioId]);
    return ME.db.sacar('audios', audioId).then(function (reg) {
      if (!reg) throw new Error('Falta un audio del proyecto.');
      return reg.blob.arrayBuffer();
    }).then(A.decodificar).then(function (b) { originales[audioId] = b; return b; });
  };
  A.registrar = function (audioId, buffer) { originales[audioId] = buffer; };
  // Guarda un audio nuevo (Blob) y devuelve { id, buffer }
  A.guardarAudio = function (blob, nombre) {
    var id = U.id('a');
    return blob.arrayBuffer().then(A.decodificar).then(function (buf) {
      originales[id] = buf;
      return ME.db.poner('audios', { id: id, blob: blob, nombre: nombre || '', creado: Date.now() }).then(function () { return { id: id, buffer: buf }; });
    });
  };

  A.picos = function (audioId, n) {
    var b = originales[audioId];
    if (!b) return null;
    var k = audioId + '|' + n;
    if (picos[k]) return picos[k];
    var d = b.getChannelData(0), paso = Math.max(1, Math.floor(d.length / n)), out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var m = 0, j0 = i * paso, j1 = Math.min(d.length, j0 + paso);
      for (var j = j0; j < j1; j += 4) { var v = d[j] < 0 ? -d[j] : d[j]; if (v > m) m = v; }
      out[i] = m;
    }
    return (picos[k] = out);
  };

  // --- Worker de Canta (uno; los trabajos van en fila) ---
  var worker = null, sinDsp = false, cola = Promise.resolve(), sec = 0, pend = {};
  function getWorker() {
    if (worker || sinDsp) return worker;
    try {
      worker = new Worker(DSP_URL);
      worker.onmessage = function (e) {
        var m = e.data, p = pend[m.id];
        if (!p) return;
        if (m.progress != null) { if (p.prog) p.prog(m.progress); return; }
        delete pend[m.id];
        if (m.error) p.rej(new Error(m.error)); else p.res(m.channels);
      };
      worker.onerror = function () {
        sinDsp = true; worker = null;
        Object.keys(pend).forEach(function (k) { pend[k].rej(new Error('sin-dsp')); delete pend[k]; });
      };
    } catch (e) { sinDsp = true; worker = null; }
    return worker;
  }
  function estirar(buf, tempo, semis, voz, prog) {
    return new Promise(function (res, rej) {
      var w = getWorker();
      if (!w) { rej(new Error('sin-dsp')); return; }
      var id = ++sec, ch = [];
      for (var i = 0; i < buf.numberOfChannels; i++) ch.push(buf.getChannelData(i).slice());
      pend[id] = { res: res, rej: rej, prog: prog };
      w.postMessage({ cmd: 'process', id: id, channels: ch, sampleRate: buf.sampleRate, tempo: tempo, semis: semis, voz: voz }, ch.map(function (c) { return c.buffer; }));
    }).then(function (chs) {
      var out = A.ctx().createBuffer(chs.length, chs[0].length, buf.sampleRate);
      chs.forEach(function (c, i) { out.copyToChannel(c, i); });
      return out;
    });
  }
  A.dspDisponible = function () { return !sinDsp; };

  // Buffer de un tramo, ya con su velocidad y tono. Devuelve { buffer, rate }:
  // rate ≠ 1 sólo cuando no hubo procesador (el navegador cambia la velocidad a la antigua).
  A.bufferDeTramo = function (p, pista, clip, prog) {
    if (clip.ritmo) return ME.ritmos.render(clip.ritmo, p, clip.compasesLoop).then(function (b) { return { buffer: b, rate: 1 }; });
    var f = P.factor(p, clip), s = clip.semitonos || 0;
    return A.original(clip.audioId).then(function (orig) {
      if (Math.abs(f - 1) < 0.001 && !s) return { buffer: orig, rate: 1 };
      var k = clip.audioId + '|' + f + '|' + s;
      if (!procesados[k]) {
        procesados[k] = cola = cola.catch(function () {}).then(function () {
          return estirar(orig, f, s, pista.instrumento === 'voz', prog);
        });
        procesados[k].catch(function () { delete procesados[k]; });
      }
      return procesados[k].then(function (b) { return { buffer: b, rate: 1 }; }, function (e) {
        if (e.message === 'sin-dsp') return { buffer: orig, rate: f };
        throw e;
      });
    });
  };

  // Un loop exacto: 'largo' segundos del buffer desde 'desde', con silencio si falta
  // y un fundido de 4 ms en las puntas para que no haga clic al dar la vuelta.
  var loops = {};
  function bufferLoop(src, desde, largo, clave) {
    if (loops[clave]) return loops[clave];
    var sr = src.sampleRate, n = Math.max(1, Math.round(largo * sr)), i0 = Math.round(desde * sr);
    var out = A.ctx().createBuffer(src.numberOfChannels, n, sr), F = Math.min(Math.round(0.004 * sr), n >> 2);
    for (var c = 0; c < src.numberOfChannels; c++) {
      var s = src.getChannelData(c), d = out.getChannelData(c), m = Math.min(n, s.length - i0);
      if (m > 0) d.set(s.subarray(i0, i0 + m));
      for (var j = 0; j < F; j++) { var g = j / F; d[j] *= g; d[n - 1 - j] *= g; }
    }
    loops[clave] = out;
    var ks = Object.keys(loops); if (ks.length > 40) delete loops[ks[0]];
    return out;
  }

  /* ---------------- cadena de cada pista ----------------
     entrada -> limpiar (corte de graves + menos "barro") -> compresión ->
     brillo (presencia 3,5 kHz + aire 10 kHz) -> volumen -> paneo -> mezcla
                                               \-> reverb (sala) -/
     Los valores son los de la voz de Canta (canta-engine.js, cadenaVoz). */
  var salaCache = {};
  function sala(c) {
    if (salaCache.c === c) return salaCache.b;
    var sr = c.sampleRate, n = Math.floor(sr * 2.2), pre = Math.floor(sr * 0.02), b = c.createBuffer(2, n, sr);
    for (var ch = 0; ch < 2; ch++) {
      var d = b.getChannelData(ch);
      for (var i = pre; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - (i - pre) / (n - pre), 3);
    }
    salaCache = { c: c, b: b };
    return b;
  }
  function cadena(c, destino) {
    var n = {};
    n.entrada = c.createGain();
    n.hp = c.createBiquadFilter(); n.hp.type = 'highpass'; n.hp.Q.value = 0.7;
    n.barro = c.createBiquadFilter(); n.barro.type = 'peaking'; n.barro.frequency.value = 300; n.barro.Q.value = 1;
    n.comp = c.createDynamicsCompressor(); n.comp.knee.value = 12; n.comp.attack.value = 0.005; n.comp.release.value = 0.18;
    n.makeup = c.createGain();
    n.pres = c.createBiquadFilter(); n.pres.type = 'peaking'; n.pres.frequency.value = 3500; n.pres.Q.value = 0.9;
    n.aire = c.createBiquadFilter(); n.aire.type = 'highshelf'; n.aire.frequency.value = 10000;
    n.vol = c.createGain();
    n.pan = c.createStereoPanner ? c.createStereoPanner() : c.createGain();
    n.conv = c.createConvolver(); n.conv.buffer = sala(c); n.mojado = c.createGain();
    n.entrada.connect(n.hp); n.hp.connect(n.barro); n.barro.connect(n.comp); n.comp.connect(n.makeup);
    n.makeup.connect(n.pres); n.pres.connect(n.aire); n.aire.connect(n.vol);
    n.vol.connect(n.pan); n.pan.connect(destino);
    n.vol.connect(n.conv); n.conv.connect(n.mojado); n.mojado.connect(destino);
    return n;
  }
  function aplicar(n, t, audible) {
    var f = t.fx || {};
    n.hp.frequency.value = 25 + 135 * (f.limpiar || 0);
    n.barro.gain.value = -5 * (f.limpiar || 0);
    n.comp.threshold.value = -6 - 30 * (f.comp || 0);
    n.comp.ratio.value = 1 + 7 * (f.comp || 0);
    n.makeup.gain.value = Math.pow(10, 8 * (f.comp || 0) / 20);
    n.pres.gain.value = 5 * (f.brillo || 0);
    n.aire.gain.value = 6 * (f.brillo || 0);
    n.mojado.gain.value = 0.7 * (f.reverb || 0);
    n.vol.gain.value = audible ? t.vol * t.vol * 1.4 : 0;   // curva más natural que la lineal
    if (n.pan.pan) n.pan.pan.value = t.pan || 0;
  }
  function audible(p, t) {
    var haySolo = p.pistas.some(function (x) { return x.solo; });
    return !t.mute && (!haySolo || t.solo);
  }
  function salidaMaestra(c) {
    // un limitador suave al final: varias pistas juntas no saturan
    var lim = c.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
    var g = c.createGain(); g.gain.value = 0.9;
    g.connect(lim); lim.connect(c.destination);
    return g;
  }

  /* ---------------- reproducción ---------------- */
  var M = ME.motor = { tocando: false, posPausa: 0 };
  var vivo = null;   // { t0, desde, fuentes, nodos, maestra, metro }

  M.pos = function () { return M.tocando && vivo ? vivo.desde + (A.ctx().currentTime - vivo.t0) : M.posPausa; };

  // Deja listos los buffers de todos los tramos (puede tardar si hay que cambiar velocidad)
  M.preparar = function (p, alAvance) {
    var tareas = [], hechos = 0, total = 0;
    p.pistas.forEach(function (t) { t.clips.forEach(function (c) { total++; tareas.push({ t: t, c: c }); }); });
    return Promise.all(tareas.map(function (x) {
      return A.bufferDeTramo(p, x.t, x.c, function (pr) { if (alAvance) alAvance((hechos + pr) / total); })
        .then(function (r) { hechos++; if (alAvance) alAvance(hechos / total); return { t: x.t, c: x.c, r: r }; });
    }));
  };

  // Arma la mezcla en un contexto (el real o uno offline para exportar).
  function armar(c, p, lista, desde, t0, salida) {
    var nodos = {}, fuentes = [];
    p.pistas.forEach(function (t) { nodos[t.id] = cadena(c, salida); aplicar(nodos[t.id], t, audible(p, t)); });
    lista.forEach(function (x) {
      var e = P.extension(p, x.c), buf = x.r.buffer, rate = x.r.rate || 1;
      if (e.t1 <= desde) return;
      var src = c.createBufferSource(), cuando = t0 + Math.max(0, e.t0 - desde), dentro = Math.max(0, desde - e.t0);
      src.playbackRate.value = rate;
      if (e.vuelta) {
        var desdeBuf = x.c.recorte / (rate === 1 ? P.factor(p, x.c) : 1);
        var lb = x.c.ritmo ? buf   // el ritmo ya viene del largo exacto
          : bufferLoop(buf, desdeBuf, e.vuelta * rate, [x.c.audioId, buf.length, desdeBuf, e.vuelta, rate].join('|'));
        src.buffer = lb; src.loop = true; src.loopStart = 0; src.loopEnd = lb.duration;
        src.start(cuando, (dentro % e.vuelta) * rate);
        src.stop(t0 + (e.t1 - desde));
      } else {
        var ofs = (rate === 1 ? x.c.recorte / P.factor(p, x.c) : x.c.recorte) + dentro * rate;
        if (ofs >= buf.duration) return;
        src.buffer = buf;
        src.start(cuando, ofs);
      }
      src.connect(nodos[x.t.id].entrada);
      fuentes.push(src);
    });
    return { nodos: nodos, fuentes: fuentes };
  }

  M.tocar = function (p, desde, opciones) {
    opciones = opciones || {};
    M.parar(true);
    var c = A.ctx(), miSec = ++M._sec;
    M.ocupado = true;
    return M.preparar(p, opciones.alAvance).then(function (lista) {
      if (miSec !== M._sec) return;
      M.ocupado = false;
      var t0 = c.currentTime + 0.06 + (opciones.cuentaSeg || 0);
      var maestra = salidaMaestra(c);
      var r = armar(c, p, lista, desde, t0, maestra);
      vivo = { t0: t0, desde: desde, fuentes: r.fuentes, nodos: r.nodos, maestra: maestra, p: p };
      M.tocando = true;
      M.metronomo.arrancar(p, t0, desde, opciones.cuentaSeg || 0);
      return t0;
    }, function (e) { M.ocupado = false; throw e; });
  };
  M._sec = 0;
  M.parar = function (sinMoverCabezal) {
    M._sec++;
    if (vivo) {
      if (!sinMoverCabezal) M.posPausa = M.pos();
      vivo.fuentes.forEach(function (s) { try { s.stop(); } catch (e) {} s.disconnect(); });
      try { vivo.maestra.disconnect(); } catch (e) {}
      vivo = null;
    }
    M.metronomo.detener();
    M.tocando = false;
  };
  // Cambios de volumen, silencio, solo, paneo y efectos: al tiro, sin cortar
  M.actualizarMezcla = function (p) {
    if (!vivo) return;
    p.pistas.forEach(function (t) { if (vivo.nodos[t.id]) aplicar(vivo.nodos[t.id], t, audible(p, t)); });
  };

  /* ---------------- metrónomo ---------------- */
  var met = M.metronomo = { activo: ME.store.get('metro', false), vol: 0.5 };
  var metT = null;
  function clic(c, t, fuerte, destino) {
    var o = c.createOscillator(), g = c.createGain();
    o.frequency.value = fuerte ? 1760 : 1175;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(fuerte ? 0.5 * met.vol * 2 : 0.3 * met.vol * 2, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g); g.connect(destino || c.destination);
    o.start(t); o.stop(t + 0.06);
  }
  // Programa los clics por adelantado (cada 25 ms mira 120 ms hacia adelante).
  // 'cuenta' son segundos de cuenta regresiva antes de t0: esos siempre suenan.
  met.arrancar = function (p, t0, desde, cuenta) {
    met.detener();
    var c = A.ctx(), cmp = ME.COMPASES[p.compas] || ME.COMPASES['4/4'];
    var pulso = 60 / p.bpm, porCompas = cmp.pulsos;
    var n = Math.ceil((desde - cuenta) / pulso - 1e-6);
    function tic() {
      var ahora = c.currentTime;
      while (true) {
        var tc = t0 + (n * pulso - desde);
        if (tc > ahora + 0.12) break;
        var enCuenta = tc < t0 - 1e-4;
        if (tc >= ahora - 0.01 && (met.activo || enCuenta)) clic(c, tc, ((n % porCompas) + porCompas) % porCompas === 0);
        n++;
      }
    }
    tic(); metT = setInterval(tic, 25);
  };
  met.detener = function () { clearInterval(metT); metT = null; };

  /* ---------------- grabación ----------------
     Se captura el micrófono crudo con un AudioWorklet (muestra a muestra, con
     su instante exacto), para que lo grabado caiga justo en su compás. */
  var R = ME.grabadora = { stream: null, latencia: ME.store.get('latencia', null) };
  var WORKLET = "class G extends AudioWorkletProcessor{constructor(){super();this.on=true;this.port.onmessage=e=>{if(e.data==='fin')this.on=false;}}" +
    "process(i){const c=i[0]&&i[0][0];if(c&&this.on)this.port.postMessage({t:currentFrame,d:c.slice(0)});return this.on;}}registerProcessor('me-grabar',G);";
  var moduloListo = null;
  R.latenciaSugerida = function () {
    var c = A.ctx();
    return Math.round(((c.baseLatency || 0.01) + (c.outputLatency || 0.03) + 0.012) * 1000);
  };
  R.latenciaMs = function () { return R.latencia != null ? R.latencia : R.latenciaSugerida(); };
  R.abrirMic = function () {
    if (R.stream && R.stream.active) return Promise.resolve(R.stream);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error('Este navegador no deja usar el micrófono. Prueba con Chrome o abre la página con https.'));
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } })
      .then(function (s) { R.stream = s; return s; });
  };
  R.cerrarMic = function () { if (R.stream) R.stream.getTracks().forEach(function (t) { t.stop(); }); R.stream = null; };

  // Empieza a capturar. Devuelve { nivel(), terminar(desdeCtx, hastaCtx|null) -> Promise<AudioBuffer> }
  R.capturar = function () {
    var c = A.ctx();
    if (!c.audioWorklet) return Promise.reject(new Error('Este navegador no puede grabar aquí (falta AudioWorklet). Usa Chrome, Edge o un Safari reciente.'));
    if (!moduloListo) moduloListo = c.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })));
    return Promise.all([R.abrirMic(), moduloListo]).then(function (r) {
      var src = c.createMediaStreamSource(r[0]), nodo = new AudioWorkletNode(c, 'me-grabar', { numberOfInputs: 1, numberOfOutputs: 0 });
      var an = c.createAnalyser(); an.fftSize = 1024;
      var trozos = [];
      nodo.port.onmessage = function (e) { trozos.push(e.data); };
      src.connect(nodo); src.connect(an);
      var tmp = new Float32Array(1024);
      return {
        nivel: function () { an.getFloatTimeDomainData(tmp); var m = 0; for (var i = 0; i < tmp.length; i++) { var v = Math.abs(tmp[i]); if (v > m) m = v; } return m; },
        terminar: function (desde, hasta) {
          nodo.port.postMessage('fin');
          return new Promise(function (res) { setTimeout(res, 120); }).then(function () {
            src.disconnect(); nodo.port.onmessage = null;
            var sr = c.sampleRate, lat = R.latenciaMs() / 1000;
            var i0 = Math.round((desde + lat) * sr);
            var fin = hasta != null ? Math.round((hasta + lat) * sr) : (trozos.length ? trozos[trozos.length - 1].t + trozos[trozos.length - 1].d.length : i0);
            var n = Math.max(1, fin - i0), out = c.createBuffer(1, n, sr), d = out.getChannelData(0);
            trozos.forEach(function (tr) {
              var a = tr.t - i0;
              for (var k = 0; k < tr.d.length; k++) { var j = a + k; if (j >= 0 && j < n) d[j] = tr.d[k]; }
            });
            return out;
          });
        }
      };
    });
  };

  /* ---------------- archivos WAV ---------------- */
  A.wav = function (buf) {
    var nc = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate, bytes = n * nc * 2;
    var ab = new ArrayBuffer(44 + bytes), v = new DataView(ab), o = 0;
    function s(t) { for (var i = 0; i < t.length; i++) v.setUint8(o++, t.charCodeAt(i)); }
    s('RIFF'); v.setUint32(o, 36 + bytes, true); o += 4; s('WAVEfmt '); v.setUint32(o, 16, true); o += 4;
    v.setUint16(o, 1, true); o += 2; v.setUint16(o, nc, true); o += 2; v.setUint32(o, sr, true); o += 4;
    v.setUint32(o, sr * nc * 2, true); o += 4; v.setUint16(o, nc * 2, true); o += 2; v.setUint16(o, 16, true); o += 2;
    s('data'); v.setUint32(o, bytes, true); o += 4;
    var ch = []; for (var c = 0; c < nc; c++) ch.push(buf.getChannelData(c));
    for (var i = 0; i < n; i++) for (c = 0; c < nc; c++) {
      var x = Math.max(-1, Math.min(1, ch[c][i])); v.setInt16(o, x < 0 ? x * 32768 : x * 32767, true); o += 2;
    }
    return new Blob([ab], { type: 'audio/wav' });
  };

  /* ---------------- exportar la mezcla ---------------- */
  A.exportar = function (p, alAvance) {
    var total = P.compasesTotales(p) * P.segPorCompas(p) + 2.2;   // + cola de la reverb
    return M.preparar(p, alAvance).then(function (lista) {
      var sr = 44100, O = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      var oc = new O(2, Math.ceil(total * sr), sr);
      armar(oc, p, lista, 0, 0, salidaMaestra(oc));
      return oc.startRendering();
    }).then(function (buf) { return A.wav(buf); });
  };
})();
