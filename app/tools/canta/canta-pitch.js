/* ============================================================
   Canta — captura de la voz del usuario y estabilización del pitch.
   window.SB.cantaPitch

   Camino normal: getUserMedia (sin procesamiento de voz del
   navegador) → AudioWorklet (canta-pitch-worklet.js) que publica
   {t, f0, clarity, rms} crudos. Respaldo sin worklet: ScriptProcessor
   con el mismo YIN acá.

   Estabilización (para que el indicador no "se vuelva loco"):
   - compuerta de ruido adaptativa (piso de ruido medido × margen)
   - claridad mínima, más exigente para empezar una nota que para seguirla
   - un tono nuevo se confirma con 2 cuadros; una espiga suelta no pasa
   - suavizado que depende de la distancia: quieto en la nota sostenida,
     inmediato en el cambio, y aprende el ancho del vibrato para no seguirlo
   - saltos de octava (y otros armónicos) en duda: se corrigen, pero si la
     evidencia insiste, el que estaba mal era el trazo y se arrepiente
   - retención breve al cortarse la voz, para no parpadear

   Captura: si el micrófono se corta o el audio se suspende (llamada,
   cambio de pestaña, cable), se recupera sola con intentos contados y
   lo cuenta por opts.onEstado e info().estado.

   Modo prueba: genera el pitch desde una función (la melodía de la
   canción) sin usar micrófono; sirve para probar la interfaz.
   ============================================================ */
(function () {
  window.SB = window.SB || {};

  var St = {
    ctx: null, stream: null, srcNode: null, node: null, sink: null,
    onSample: null, mode: null, timer: null,
    startSeq: 0,        // invalida un start() en curso cuando llega stop()
    opts: null, onEstado: null, estado: null, info: null,
    abriendo: false, negado: false, intentos: [], espera: null, oyendo: false,
    oido: null, onda32: null, tOnda: 0, sat: [], tSat: -9, ceros: 0,
    toma: 0,            // número de conexión: descarta cuadros de una anterior
    testFn: null
    // el estado del estabilizador lo arma resetStab()
  };

  /* ---------- estabilizador ---------- */
  var PISO_INICIAL = 0.002;
  var CUADRO = 0.016;            // s: ritmo de análisis al que se calibraron las ganancias
  var CLARO_INICIO = 0.70;       // claridad para empezar una nota…
  var CLARO_SIGUE = 0.58;        // …y para seguirla: el vibrato y las consonantes la bajan
  var RETEN_RUIDO = 0.28;        // s que se aguanta un bache con sonido (consonante)
  var RETEN_SILENCIO = 0.20;     // s si además hay silencio: ahí la nota terminó
  var SALTO = 2;                 // semitonos: más que esto es otra nota y se confirma
  var CONFIRMA = 0.032;          // s de acuerdo para aceptar una nota nueva
  var CONFIRMA_LEJOS = 0.064;    // …si queda a más de 7,5 semitonos
  // El detector se equivoca en múltiplos del período: la voz se lee a una
  // octava, octava y quinta, dos octavas, dos octavas y tercera.
  var ARMONICOS = [12, 19.02, 24, 27.86];
  var DUDA = 0.16;               // s de evidencia para aceptar que la octava era otra
  var DUDA_JOVEN = 0.064;        // …si la nota recién parte: su primer cuadro es el menos confiable

  function resetStab() {
    St.out = null;               // tono mostrado
    St.tOut = -9;                // última vez que lo respaldó un cuadro con voz
    St.tNota = -9;               // cuándo partió la nota
    St.pend = null;              // {m, dur}: tono nuevo por confirmar
    St.contra = 0;               // s de evidencia de que la octava mostrada es la equivocada
    St.claro = 1;                // claridad típica de la nota en su octava
    St.vib = 0; St.onda = null;  // ancho del vibrato, y la media onda en curso
    St.nivel = 0;                // volumen reciente de la voz
    St.paso = CUADRO; St.tAnt = null;
    // el piso de ruido TAMBIEN se reinicia: solo sube y nunca bajaba solo,
    // asi que un ruido fuerte al empezar dejaba la compuerta tan alta que la
    // voz no volvia a pasar, ni al cambiar de cancion ni al reabrir el mic
    St.noiseFloor = PISO_INICIAL;
  }

  function notaEn(now, m, claridad) {
    St.out = m; St.tOut = St.tNota = now;
    St.pend = null; St.contra = 0; St.claro = claridad; St.onda = null;
    return { t: now, midi: m };
  }

  // Ganancia del suavizado. Cerca del tono mostrado casi no se mueve; lejos lo
  // sigue al tiro. "Cerca" se agranda con el vibrato medido: se dibuja el
  // centro de la nota, que es lo que se oye, y no cada ondulación.
  function ganancia(m, paso) {
    var e = Math.abs(m - St.out), lado = m > St.out ? 1 : -1, o = St.onda;
    if (!o || o.lado !== lado) {
      if (o && o.dur > 0.04 && o.dur < 0.16) St.vib += 0.5 * (o.pico - St.vib);
      o = St.onda = { lado: lado, pico: 0, dur: 0 };
    }
    o.pico = Math.max(o.pico, e); o.dur += paso;
    if (o.dur > 0.2) St.vib *= 0.9;         // dejó de oscilar: no era (o ya no es) vibrato
    var zona = Math.max(0.4, Math.min(1.2, 1.4 * St.vib));
    var g = 0.2 + 0.8 * Math.min(1, Math.max(0, (e - zona) / 0.65));
    return 1 - Math.pow(1 - Math.min(0.999, g), paso / CUADRO);
  }

  function stabilize(raw) {
    var now = raw.t;
    // ritmo real de los cuadros: el respaldo los entrega en tandas con la misma hora
    if (St.tAnt != null) St.paso += 0.03 * (Math.min(0.1, Math.max(0, now - St.tAnt)) - St.paso);
    St.tAnt = now;
    var paso = Math.max(0.004, St.paso);

    // piso de ruido: baja rápido, y solo SUBE con cuadros sin voz clara —
    // una nota sostenida larga no debe levantar el piso hasta enmudecerse sola
    if (raw.rms < St.noiseFloor) St.noiseFloor = St.noiseFloor * 0.7 + raw.rms * 0.3;
    else if (raw.clarity < 0.5) St.noiseFloor = St.noiseFloor * 0.995 + raw.rms * 0.005;
    // la compuerta también mira el volumen de la voz: 26 dB más abajo ya es cola o eco
    var suena = raw.rms >= Math.max(0.004, St.noiseFloor * 3.5, St.nivel * 0.05);
    var sigue = St.out != null && now - St.tOut < RETEN_RUIDO;
    var voz = suena && raw.f0 >= 60 && raw.f0 <= 1600 &&
              raw.clarity >= (sigue ? CLARO_SIGUE : CLARO_INICIO);

    if (!voz) {
      if (St.out != null && now - St.tOut < (suena ? RETEN_RUIDO : RETEN_SILENCIO)) {
        return { t: now, midi: St.out, held: true };
      }
      St.out = null; St.pend = null; St.contra = 0; St.vib = 0; St.onda = null;
      St.nivel *= Math.exp(-paso / 3);
      return { t: now, midi: null };
    }
    St.nivel += (raw.rms - St.nivel) * (raw.rms > St.nivel ? 0.1 : 0.01);
    if (!sigue) St.out = null;

    var m = 69 + 12 * Math.log2(raw.f0 / 440);
    if (St.out != null) {
      var d = m - St.out, corr = 0, i;
      for (i = 0; i < ARMONICOS.length; i++) {
        if (Math.abs(Math.abs(d) - ARMONICOS[i]) < 1) corr = d > 0 ? -ARMONICOS[i] : ARMONICOS[i];
      }
      // si el detector ofrece alternativas, vale la que calza con la nota
      if (!corr && Math.abs(d) > SALTO && raw.cands) {
        for (i = 0; i < raw.cands.length; i++) {
          var k = raw.cands[i], mk = k.f0 > 0 ? 69 + 12 * Math.log2(k.f0 / 440) : -99;
          if (Math.abs(mk - St.out) < 1 && k.clarity >= raw.clarity - 0.1) { corr = mk - m; break; }
        }
      }
      if (corr) {
        // Se corrige a la octava que se venía mostrando, pero se lleva la
        // cuenta: si el primer cuadro de la nota salió mal, los que llegan en
        // "otra octava" son los buenos. Una lectura más nítida que la nota
        // pesa más; una más sucia (el error típico), menos.
        St.contra += paso * Math.max(0.25, Math.min(3, 1 + 8 * (raw.clarity - St.claro)));
        var joven = now - St.tNota < 0.15;
        if (St.contra > (joven ? DUDA_JOVEN : DUDA) - 0.001) return notaEn(now, m, raw.clarity);
        m += corr;
      } else if (Math.abs(d) < 1.5) {
        St.contra = Math.max(0, St.contra - paso);
        St.claro += 0.15 * (raw.clarity - St.claro);
      }
      if (Math.abs(m - St.out) <= SALTO) {
        St.pend = null;
        St.out += ganancia(m, paso) * (m - St.out);
        St.tOut = now;
        return { t: now, midi: St.out };
      }
    }
    // nota nueva: que dos lecturas seguidas estén de acuerdo
    if (St.pend && Math.abs(m - St.pend.m) < 1.2) { St.pend.dur += paso; St.pend.m = m; }
    else St.pend = { m: m, dur: paso };
    var falta = St.out != null && Math.abs(m - St.out) > 7.5 ? CONFIRMA_LEJOS : CONFIRMA;
    if (St.pend.dur >= falta - 0.2 * paso) return notaEn(now, m, raw.clarity);
    return St.out != null ? { t: now, midi: St.out, held: true } : { t: now, midi: null };
  }

  function emit(raw) {
    if (!St.onSample) return;
    St.onSample(stabilize(raw), raw);
  }

  /* ---------- YIN de respaldo (ScriptProcessor), igual al worklet ---------- */
  function Analyzer(srEff) {
    this.srEff = srEff; this.W = 1024; this.HOP = 256;
    this.buf = new Float32Array(this.W); this.filled = 0;
    this.hopBuf = new Float32Array(this.HOP); this.hopFill = 0;
    this.acc = 0; this.accN = 0;
    this.tauMin = Math.max(2, Math.floor(srEff / 1000));
    this.tauMax = Math.floor(srEff / 65);
    this.d = new Float32Array(this.tauMax + 1);
    this.onFrame = null;
  }
  Analyzer.prototype.feed = function (samples) {
    for (var i = 0; i < samples.length; i++) {
      this.acc += samples[i];
      if (++this.accN === 3) {
        var s = this.acc / 3; this.acc = 0; this.accN = 0;
        this.push(s);
      }
    }
  };
  Analyzer.prototype.push = function (s) {
    var W = this.W, HOP = this.HOP;
    if (this.filled < W) {
      this.buf[this.filled++] = s;
      if (this.filled === W) this.analyze();
      return;
    }
    this.hopBuf[this.hopFill++] = s;
    if (this.hopFill === HOP) {
      this.buf.copyWithin(0, HOP);
      this.buf.set(this.hopBuf, W - HOP);
      this.hopFill = 0;
      this.analyze();
    }
  };
  Analyzer.prototype.analyze = function () {
    var x = this.buf, W = this.W, tauMax = this.tauMax, tauMin = this.tauMin;
    var N = W - tauMax, i, rms = 0;
    for (i = 0; i < W; i++) rms += x[i] * x[i];
    rms = Math.sqrt(rms / W);
    if (rms < 0.003) { this.onFrame({ f0: 0, clarity: 0, rms: rms }); return; }
    var d = this.d, running = 0, tauBest = -1, valBest = 1e9;
    for (var tau = 1; tau <= tauMax; tau++) {
      var sum = 0;
      for (i = 0; i < N; i++) { var df = x[i] - x[i + tau]; sum += df * df; }
      running += sum;
      var cm = sum * tau / (running || 1e-12);
      d[tau] = cm;
      if (tau >= tauMin) {
        if (cm < valBest) { valBest = cm; tauBest = tau; }
        if (cm < 0.15 && tau + 1 <= tauMax) {
          var t2 = tau;
          while (t2 + 1 <= tauMax) {
            var sum2 = 0;
            for (i = 0; i < N; i++) { var d2 = x[i] - x[i + t2 + 1]; sum2 += d2 * d2; }
            running += sum2;
            var cm2 = sum2 * (t2 + 1) / running;
            d[t2 + 1] = cm2;
            if (cm2 < d[t2]) t2++; else break;
          }
          tauBest = t2; valBest = d[t2];
          break;
        }
      }
    }
    if (tauBest < 0) { this.onFrame({ f0: 0, clarity: 0, rms: rms }); return; }
    var tf = tauBest;
    if (tauBest > tauMin && tauBest < tauMax) {
      var a = d[tauBest - 1], b = d[tauBest], c = d[tauBest + 1];
      var den = a + c - 2 * b;
      if (Math.abs(den) > 1e-12) tf += 0.5 * (a - c) / den;
    }
    this.onFrame({ f0: this.srEff / tf, clarity: Math.max(0, Math.min(1, 1 - valBest)), rms: rms });
  };

  /* ---------- captura ---------- */
  // Estados que ve la interfaz (opts.onEstado y info().estado):
  //   pidiendo      esperando el permiso o la conexión
  //   activo        escuchando
  //   silenciado    conectado, pero el sistema no entrega sonido (llamada, tecla mute)
  //   suspendido    el navegador pausó el audio; vuelve solo o con un toque
  //   reconectando  se cortó y se está abriendo de nuevo
  //   perdido       no se pudo recuperar: hay que prender el micrófono de nuevo
  function ponerEstado(e) {
    if (St.estado === e) return;
    St.estado = e;
    if (St.onEstado) { try { St.onEstado(e); } catch (x) {} }
  }

  function pistaViva() {
    var p = St.stream && St.stream.getAudioTracks()[0];
    return p && p.readyState !== 'ended' ? p : null;
  }

  // El estado sale siempre de mirar lo que hay, no de recordar eventos: iOS se
  // salta algunos y los manda en cualquier orden.
  function mirarEstado() {
    if (St.mode !== 'mic' || St.abriendo || !St.node) return;
    var p = pistaViva();
    if (!p) return;                       // de eso se encarga reconectar()
    if (St.ctx.state !== 'running') ponerEstado('suspendido');
    else ponerEstado(p.muted || St.ceros > 2.5 ? 'silenciado' : 'activo');
  }

  function despertar() {
    if (St.mode !== 'mic' || !St.ctx || document.hidden) return;
    var s = St.ctx.state;                 // 'suspended', o 'interrupted' en iPhone
    if (s !== 'running' && s !== 'closed' && St.ctx.resume) {
      try { var r = St.ctx.resume(); if (r && r.catch) r.catch(function () {}); } catch (e) {}
    }
  }

  // Al volver a la pestaña o al terminar una interrupción: despertar el audio y,
  // si el micrófono volvió muerto, abrirlo de nuevo. En iPhone la pista a veces
  // queda muda para siempre; se le da un momento antes de reemplazarla.
  function revisar() {
    if (St.mode !== 'mic' || document.hidden) return;
    despertar();
    if (St.abriendo) return;
    if (!pistaViva()) { reconectar(); return; }
    mirarEstado();
    if (St.estado !== 'silenciado' || St.espera) return;
    St.espera = setTimeout(function () {
      St.espera = null;
      mirarEstado();
      if (St.estado === 'silenciado' && !document.hidden) reconectar();
    }, 2000);
  }

  function alCortarse(toma) {
    if (toma !== St.toma || St.mode !== 'mic') return;
    // que el punto no quede pegado en la última nota
    if (St.onSample) St.onSample({ t: St.ctx.currentTime, midi: null }, null);
    ponerEstado('reconectando');
    if (!document.hidden) reconectar();   // si está oculta, lo hace revisar() al volver
  }

  function alCambiarAparatos() { if (!pistaViva()) revisar(); }
  function alCambiarCtx() { mirarEstado(); if (St.ctx && St.ctx.state === 'running') revisar(); }

  var OYENTES = [
    [function () { return document; }, 'visibilitychange', revisar],
    [function () { return window; }, 'pageshow', revisar],
    [function () { return document; }, 'pointerdown', despertar],
    [function () { return document; }, 'touchend', despertar],  // iOS 12 no tiene pointerdown
    [function () { return document; }, 'keydown', despertar],
    [function () { return St.ctx; }, 'statechange', alCambiarCtx],
    [function () { return navigator.mediaDevices; }, 'devicechange', alCambiarAparatos]
  ];
  function oyentes(poner) {
    if (St.oyendo === poner) return;
    St.oyendo = poner;
    OYENTES.forEach(function (o) {
      var a = o[0](), f = poner ? 'addEventListener' : 'removeEventListener';
      if (a && a[f]) a[f](o[1], o[2]);
    });
  }

  function negado(e) { return !!e && (e.name === 'NotAllowedError' || e.name === 'SecurityError'); }

  async function pedirStream(opts) {
    // opts.antiguo (iPhone 6 y similares, casilla "Equipo antiguo"): en iOS la
    // cancelación de eco activa el modo de llamada y la reproducción suena
    // saturada, así que ahí va siempre apagada, y el análisis usa bloques más
    // grandes para que el procesador lento no corte el audio. Sin la casilla
    // todo funciona como siempre.
    // Supresión de ruido y ganancia automática NO: deforman el canto.
    // Cancelación de eco: SÍ con parlantes (si no, la app se escucha a sí
    // misma), pero NO con audífonos — el cancelador atenúa el micrófono cada
    // vez que suena la música, y eso corta la voz a pedazos.
    var audio = {
      echoCancellation: !opts.audifonos && !opts.antiguo,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1
    };
    if (opts.deviceId) audio.deviceId = { exact: opts.deviceId };
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: audio });
    } catch (e) {
      // el dispositivo elegido ya no está (se desconectó la interfaz): volver
      // al de por defecto en vez de quedarse sin micrófono. Si lo que pasó es
      // que dijiste que no, no se pregunta por segunda vez.
      if (!opts.deviceId || negado(e)) throw e;
      delete audio.deviceId;
      return await navigator.mediaDevices.getUserMedia({ audio: audio });
    }
  }

  // Suelta micrófono y nodos, sin tocar la sesión (a quién se avisa, el modo)
  function soltar() {
    St.toma++;
    if (St.espera) { clearTimeout(St.espera); St.espera = null; }
    ['node', 'srcNode', 'oido', 'sink'].forEach(function (k) {
      if (St[k]) { try { St[k].disconnect(); } catch (e) {} St[k] = null; }
    });
    if (St.stream) { St.stream.getTracks().forEach(function (t) { t.stop(); }); St.stream = null; }
    St.ceros = 0; St.sat = []; St.tSat = -9;
  }

  // Entrada saturada: dos o más muestras seguidas pegadas al tope. Los cuadros
  // solo traen volumen medio, así que se mira la onda aparte.
  function mirarOnda(x, tope) {
    var n = 0, i, t = St.ctx.currentTime;
    for (i = 0; i < x.length; i++) {
      n = x[i] >= tope || x[i] <= -tope ? n + 1 : 0;
      if (n === 2) { St.sat.push(t); break; }
    }
    while (St.sat.length && t - St.sat[0] > 2) St.sat.shift();
    if (St.sat.length >= 3) St.tSat = t;  // un golpe suelto al micrófono no cuenta
  }

  function recibir(cuadro) {
    // ceros exactos = no hay micrófono detrás; una pieza callada nunca da cero
    var antes = St.ceros;
    St.ceros = cuadro.rms === 0 ? St.ceros + St.paso : 0;
    if ((antes > 2.5) !== (St.ceros > 2.5)) mirarEstado();
    if (St.oido && cuadro.t - St.tOnda >= 0.07) {
      St.tOnda = cuadro.t;
      St.oido.getFloatTimeDomainData(St.onda32);
      mirarOnda(St.onda32, 0.99);
    }
    emit(cuadro);
  }

  // Conecta un stream ya concedido. Devuelve false si mientras tanto la sesión
  // cambió: en ese caso lo armado acá se suelta sin tocar lo que haya ahora.
  async function conectar(stream, seq) {
    var ctx = St.ctx, opts = St.opts;
    soltar();
    var toma = St.toma;
    St.stream = stream;
    var pista = stream.getAudioTracks()[0];
    var cfg = {};
    try { cfg = pista.getSettings(); } catch (e) { /* navegador antiguo */ }
    St.info = { eco: cfg.echoCancellation, micHz: cfg.sampleRate, hz: ctx.sampleRate };
    pista.addEventListener('ended', function () { alCortarse(toma); });
    pista.addEventListener('mute', function () { if (toma === St.toma) mirarEstado(); });
    pista.addEventListener('unmute', function () { if (toma === St.toma) mirarEstado(); });
    St.srcNode = ctx.createMediaStreamSource(stream);
    St.sink = ctx.createGain(); St.sink.gain.value = 0; // no reproducir el mic
    St.sink.connect(ctx.destination);
    var node = null;
    if (ctx.audioWorklet) {
      try {
        await ctx.audioWorklet.addModule(window.SB_CANTA_WORKLET_URL || 'tools/canta/canta-pitch-worklet.js');
        if (seq !== St.startSeq || toma !== St.toma) return false; // nos detuvieron: stop() ya soltó todo
        node = new AudioWorkletNode(ctx, 'canta-pitch');
        node.port.onmessage = function (e) { if (toma === St.toma) recibir(e.data); };
      } catch (e) { node = null; /* cae al respaldo */ }
      if (seq !== St.startSeq || toma !== St.toma) return false;
    }
    if (node && ctx.createAnalyser) {
      var oido = ctx.createAnalyser();
      if (oido.getFloatTimeDomainData) {
        oido.fftSize = 4096;              // 85 ms: con una mirada cada 70 ms no se escapa nada
        St.onda32 = new Float32Array(oido.fftSize); St.tOnda = 0;
        St.srcNode.connect(oido); oido.connect(St.sink);
        St.oido = oido;
      }
    }
    if (!node) {
      var an = new Analyzer(ctx.sampleRate / 3);
      an.onFrame = function (f) { f.t = ctx.currentTime; recibir(f); };
      node = ctx.createScriptProcessor(opts.antiguo ? 4096 : 2048, 1, 1);
      node.onaudioprocess = function (e) {
        if (toma !== St.toma) return;
        var x = e.inputBuffer.getChannelData(0);
        mirarOnda(x, 0.99);
        an.feed(x);
      };
    }
    St.node = node;
    St.srcNode.connect(node);
    node.connect(St.sink);
    return true;
  }

  // Abrir de nuevo tras un corte. Con intentos contados: en Safari cada
  // getUserMedia puede volver a preguntar, y un micrófono que falla no debe
  // convertirse en una lluvia de permisos.
  async function reconectar() {
    if (St.mode !== 'mic' || St.abriendo || St.negado) return;
    var ahora = Date.now(), seq = St.startSeq;
    St.intentos = St.intentos.filter(function (t) { return ahora - t < 60000; });
    if (St.intentos.length >= 3) { soltar(); ponerEstado('perdido'); return; }
    St.intentos.push(ahora);
    St.abriendo = true;
    soltar();
    resetStab();
    ponerEstado('reconectando');
    var stream = null, ok = false;
    try {
      stream = await pedirStream(St.opts);
      if (seq !== St.startSeq) { cerrar(stream); return; }
      ok = await conectar(stream, seq);
    } catch (e) {
      if (stream) cerrar(stream);
      if (seq === St.startSeq) St.negado = negado(e);
    }
    if (seq !== St.startSeq) return;
    St.abriendo = false;
    if (ok && pistaViva()) { despertar(); mirarEstado(); }
    else { soltar(); ponerEstado('perdido'); }   // si aparece otro aparato, alCambiarAparatos() reintenta
  }

  function cerrar(stream) { stream.getTracks().forEach(function (t) { t.stop(); }); }

  /* ---------- API ---------- */
  SB.cantaPitch = {
    // Micrófonos disponibles. Ojo: los nombres solo aparecen DESPUÉS de que el
    // usuario dio permiso, así que conviene llamarla con el mic ya andando.
    async listarMicrofonos() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
      try {
        var ds = await navigator.mediaDevices.enumerateDevices();
        return ds.filter(function (d) { return d.kind === 'audioinput'; })
          .map(function (d, i) {
            return { id: d.deviceId, nombre: d.label || ('Micrófono ' + (i + 1)) };
          });
      } catch (e) { return []; }
    },

    // mode: 'mic' | 'test'. onSample(estable, crudo) — estable = {t, midi|null}
    // opts: {deviceId, audifonos, antiguo, onEstado(estado)} — con audífonos se
    // apaga la cancelación de eco; los estados están descritos en ponerEstado()
    async start(audioCtx, mode, onSample, opts) {
      this.stop();
      var seq = ++St.startSeq; // si stop() corre durante los await, abortamos
      opts = opts || {};
      St.ctx = audioCtx; St.onSample = onSample; St.mode = mode; St.opts = opts;
      St.onEstado = opts.onEstado || null;
      if (mode === 'test') {
        St.timer = setInterval(function () {
          var t = audioCtx.currentTime;
          var m = St.testFn ? St.testFn(t) : null;
          if (St.onSample) St.onSample({ t: t, midi: m }, null);
        }, 20);
        return;
      }
      St.intentos = []; St.negado = false; St.abriendo = true;
      ponerEstado('pidiendo');
      var stream = null;
      try {
        stream = await pedirStream(opts);
        if (seq !== St.startSeq) { cerrar(stream); return; }
        if (!await conectar(stream, seq)) return;
      } catch (e) {
        // no dejar el micrófono tomado si falló lo de después
        if (stream) cerrar(stream);
        // un intento ya reemplazado no le avisa a nadie: quien llama apagaría el nuevo
        if (seq !== St.startSeq) return;
        this.stop();
        throw e;
      }
      St.abriendo = false;
      oyentes(true);
      if (!pistaViva()) { alCortarse(St.toma); return; }  // se cortó mientras se conectaba
      despertar();
      mirarEstado();
    },

    setTestMelody(fn) { St.testFn = fn; },

    // Lo que el navegador realmente concedió (eco, frecuencias) y cómo está la
    // captura ahora: estado, y saturado si en los últimos 2 s la voz llegó
    // recortada. null si no hay micrófono abierto.
    info() {
      if (!St.info) return null;
      return {
        eco: St.info.eco, micHz: St.info.micHz, hz: St.info.hz, estado: St.estado,
        saturado: !!St.ctx && St.ctx.currentTime - St.tSat < 2
      };
    },

    stop() {
      St.startSeq++;
      if (St.timer) { clearInterval(St.timer); St.timer = null; }
      oyentes(false);
      soltar();
      St.onSample = null; St.mode = null; St.info = null;
      St.abriendo = false;
      St.onEstado = null; St.estado = null;
      resetStab();
    },

    active() { return !!(St.timer || St.node); },

    // el MediaStream vivo del micrófono, para poder grabarlo (null en modo
    // prueba o con el micrófono apagado)
    stream() { return St.stream; },

    // solo para medir el estabilizador con cuadros sintéticos (ver README).
    // No lo usan las herramientas.
    _probar(cuadros) {
      resetStab();
      return cuadros.map(function (c) { return stabilize(c); });
    }
  };
})();
