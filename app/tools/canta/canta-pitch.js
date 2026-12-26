/* ============================================================
   Canta — captura de la voz del usuario y estabilización del pitch.
   window.SB.cantaPitch

   Camino normal: getUserMedia (sin procesamiento de voz del
   navegador) → AudioWorklet (canta-pitch-worklet.js) que publica
   {t, f0, clarity, rms} crudos (más cands y tc, opcionales). Respaldo sin worklet: ScriptProcessor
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
    ref: null, crudo: null, crudoNode: null,   // para restar lo que suena por el parlante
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
  /* --- núcleo del detector: idéntico en canta-pitch-worklet.js y canta-pitch.js --- */
  // Baja la tasa a ~16 kHz sea cual sea la del equipo (44,1/48/96 kHz, 16 kHz de
  // Bluetooth). Filtra antes de botar muestras (si no, las "s" y los platillos se
  // pliegan sobre la voz) y saca lo que está bajo 100 Hz: retumbe, golpes y zumbido.
  // A una voz grave le quedan sus armónicos, que bastan para saber el período.
  function Decimador(sr) {
    this.factor = Math.max(1, Math.round(sr / 16000));
    this.srEff = sr / this.factor;
    this.y = 0;                             // última muestra de salida
    var L = this.factor === 1 ? 1 : 9 * this.factor | 1, m = (L - 1) / 2, fc = 4000 / sr, s = 0, i;
    this.h = new Float32Array(L);
    for (i = 0; i < L; i++) {               // seno cardinal con ventana de Hamming
      var k = i - m;
      this.h[i] = (0.54 + 0.46 * Math.cos(Math.PI * k / (m + 1))) *
        (k ? Math.sin(2 * Math.PI * fc * k) / (Math.PI * k) : 2 * fc);
      s += this.h[i];
    }
    for (i = 0; i < L; i++) this.h[i] /= s;
    this.L = L; this.z = new Float32Array(2 * L); this.p = 0; this.n = 0;
    var w = 2 * Math.PI * 100 / this.srEff, al = Math.sin(w) / Math.SQRT2, a0 = 1 + al;
    this.b = (1 + Math.cos(w)) / 2 / a0; this.a1 = -2 * Math.cos(w) / a0; this.a2 = (1 - al) / a0;
    this.s1 = 0; this.s2 = 0;
  }
  // Entra una muestra; true cuando hay una nueva de salida en .y
  Decimador.prototype.mete = function (x) {
    var L = this.L, z = this.z, h = this.h;
    z[this.p] = x; z[this.p + L] = x;       // doble copia: se lee de corrido, sin módulo
    if (++this.p === L) this.p = 0;
    if (++this.n < this.factor) return false;
    this.n = 0;
    var s = 0, p = this.p;
    for (var i = 0; i < L; i++) s += h[i] * z[p + i];
    s *= this.b;
    var y = s + this.s1;
    // el silencio digital tiene que salir en cero exacto, no en una cola infinita
    if (y < 1e-15 && y > -1e-15) y = 0;
    this.s1 = this.s2 - 2 * s - this.a1 * y;
    this.s2 = s - this.a2 * y;
    this.y = y;
    return true;
  };

  // YIN con la diferencia calculada por FFT: cuesta menos que hacerla a mano y
  // entrega la curva completa, así se comparan todos los períodos candidatos en
  // vez de quedarse con el primero que baje de un umbral fijo.
  function Detector(sr) {
    var W = Math.round(0.064 * sr), M = 256, i;
    while (M < W) M *= 2;
    this.sr = sr; this.W = W; this.M = M;
    this.HOP = Math.round(0.016 * sr);
    this.tauMin = Math.floor(sr / 1500);
    this.tauMax = Math.floor(sr / 62);
    this.buf = new Float32Array(W); this.falta = W;
    this.cola = new Float32Array(this.HOP); this.nCola = 0;
    this.d = new Float64Array(this.tauMax + 1);
    this.re = new Float64Array(M); this.im = new Float64Array(M);
    this.cos = new Float64Array(M / 2); this.sen = new Float64Array(M / 2);
    for (i = 0; i < M / 2; i++) {
      this.cos[i] = Math.cos(2 * Math.PI * i / M); this.sen[i] = -Math.sin(2 * Math.PI * i / M);
    }
    this.rev = new Uint16Array(M);
    for (i = 1; i < M; i++) this.rev[i] = (this.rev[i >> 1] >> 1) | (i & 1 ? M >> 1 : 0);
    this.antes = 0;                         // f0 del cuadro anterior, 0 si no hubo voz
  }
  // Entra una muestra decimada; devuelve un cuadro cada ~16 ms, o null
  Detector.prototype.push = function (s) {
    if (this.falta) {
      this.buf[this.W - this.falta] = s;
      return --this.falta ? null : this.analyze();
    }
    this.cola[this.nCola++] = s;
    if (this.nCola < this.HOP) return null;
    this.nCola = 0;
    this.buf.copyWithin(0, this.HOP);
    this.buf.set(this.cola, this.W - this.HOP);
    return this.analyze();
  };
  Detector.prototype.fft = function () {
    var M = this.M, re = this.re, im = this.im, rev = this.rev, C = this.cos, S = this.sen, i, j, t;
    for (i = 1; i < M; i++) {
      j = rev[i];
      if (j > i) { t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (var h = 1, salto = M >> 1; h < M; h <<= 1, salto >>= 1) {
      for (var k = 0, q = 0; k < h; k++, q += salto) {
        var c = C[q], s = S[q];
        for (i = k; i < M; i += 2 * h) {
          j = i + h;
          var a = re[j] * c - im[j] * s, b = re[j] * s + im[j] * c;
          re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b;
        }
      }
    }
  };
  // Valor de la curva entre dos muestras (Lagrange de 6 puntos alrededor de t)
  function entre(d, t, corre) {
    var a = corre < 0 ? -3 : -2, s = 0;
    for (var i = a; i < a + 6; i++) {
      var p = d[t + i];
      for (var j = a; j < a + 6; j++) if (j !== i) p *= (corre - j) / (i - j);
      s += p;
    }
    return s;
  }
  // {f0, clarity, rms, cands: [{f0, clarity}] de mejor a peor, centro}: 'centro' es
  // a cuántos segundos del final de la ventana está lo que se midió
  Detector.prototype.analyze = function () {
    var x = this.buf, W = this.W, M = this.M, T = this.tauMax, d = this.d, re = this.re, im = this.im;
    var ini = T, i, t, e = 0;               // x[ini..W): lo más reciente, que se compara con su pasado
    for (i = 0; i < W; i++) e += x[i] * x[i];
    var r = { f0: 0, clarity: 0, rms: Math.sqrt(e / W), cands: [], centro: W / 2 / this.sr };
    if (r.rms < 0.003) { this.antes = 0; return r; }   // silencio evidente: ni calcular

    // correlación de x[T..W) contra x entero: las dos señales van en una sola FFT
    // (parte real e imaginaria) y la vuelta es otra igual
    for (i = 0; i < M; i++) {
      im[i] = i < W ? x[i] : 0;
      re[i] = i >= ini && i < W ? x[i] : 0;
    }
    this.fft();
    for (i = 0; i <= M / 2; i++) {
      var j = (M - i) % M;
      var ar = (re[i] + re[j]) / 2, ai = (im[i] - im[j]) / 2;
      var br = (im[i] + im[j]) / 2, bi = (re[j] - re[i]) / 2;
      re[i] = re[j] = ar * br + ai * bi;
      im[j] = ai * br - ar * bi; im[i] = -im[j];
    }
    this.fft();

    var e0 = 0, suma = 0;
    for (i = ini; i < W; i++) e0 += x[i] * x[i];
    var et = e0;
    d[0] = 1;
    for (t = 1; t <= T; t++) {
      et += x[ini - t] * x[ini - t] - x[W - t] * x[W - t];
      var v = Math.max(0, e0 + et - 2 * re[t] / M);
      suma += v;
      d[t] = v * t / (suma || 1e-12);       // CMNDF
    }

    // Cada valle es un período posible. Uno largo tiene que ser bastante mejor que
    // uno corto (si no, es un múltiplo del verdadero: octava abajo), y pesa un poco
    // haber estado cerca en el cuadro anterior. La raíz agranda las diferencias
    // entre valles casi perfectos, donde el armónico fuerte se delata.
    var c = [];
    for (t = this.tauMin; t < T; t++) {
      if (d[t] >= 0.6 || d[t] > d[t - 1] || d[t] >= d[t + 1]) continue;
      var curva = d[t - 1] + d[t + 1] - 2 * d[t], dif = d[t - 1] - d[t + 1];
      var corre = curva > 1e-12 ? 0.5 * dif / curva : 0;
      var val = Math.max(0, d[t] - 0.25 * dif * corre), tau = t + corre;
      // en los agudos el valle es más angosto que una muestra y la parábola lo ve
      // menos hondo de lo que es: ahí ganaba la octava de abajo
      if (t < 32) val = Math.max(0, Math.min(val, entre(d, t, corre)));
      var costo = Math.sqrt(val) + 0.08 * Math.log2(tau / this.tauMin);
      if (this.antes) costo += 0.08 * Math.min(1, Math.abs(Math.log2(tau * this.antes / this.sr)));
      c.push({ f0: this.sr / tau, clarity: 1 - val, costo: costo });
    }
    c.sort(function (a, b) { return a.costo - b.costo; });
    for (i = 0; i < c.length && i < 5; i++) r.cands.push({ f0: c[i].f0, clarity: c[i].clarity });
    if (c.length) {
      r.f0 = c[0].f0; r.clarity = c[0].clarity;
      r.centro = (W - T + this.sr / r.f0) / 2 / this.sr;
    }
    this.antes = r.clarity >= 0.6 ? r.f0 : 0;
    return r;
  };
  /* --- fin del núcleo --- */

  // Una tanda del ScriptProcessor trae varios cuadros: cada uno lleva su propia
  // hora, contada hacia atrás desde el final de la tanda.
  function Analyzer(sr) {
    this.sr = sr; this.onFrame = null; this.t = 0;
    this.dec = new Decimador(sr);
    this.det = new Detector(this.dec.srEff);
  }
  Analyzer.prototype.feed = function (samples, tFin) {
    for (var i = 0; i < samples.length; i++) {
      if (!this.dec.mete(samples[i])) continue;
      var r = this.det.push(this.dec.y);
      if (!r) continue;
      // nunca retrocede, aunque el reloj del navegador venga a tirones
      this.t = Math.max(this.t, tFin - (samples.length - 1 - i) / this.sr);
      this.onFrame({
        t: this.t, tc: this.t - r.centro,
        f0: r.f0, clarity: r.clarity, rms: r.rms, cands: r.cands
      });
    }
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
    // sin este aviso el worklet seguiría vivo en el hilo de audio
    if (St.node && St.node.port) { try { St.node.port.postMessage({ cmd: 'fin' }); } catch (e) {} }
    if (St.ref) { try { St.ref.disconnect(St.node); } catch (e) {} St.ref = null; }
    if (St.crudo) { cerrar(St.crudo); St.crudo = null; }
    ['node', 'srcNode', 'crudoNode', 'oido', 'sink'].forEach(function (k) {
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
        node = new AudioWorkletNode(ctx, 'canta-pitch', { numberOfInputs: 3 });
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
      var an = new Analyzer(ctx.sampleRate);
      an.onFrame = recibir;
      node = ctx.createScriptProcessor(opts.antiguo ? 4096 : 2048, 1, 1);
      node.onaudioprocess = function (e) {
        if (toma !== St.toma) return;
        var x = e.inputBuffer.getChannelData(0);
        mirarOnda(x, 0.99);
        an.feed(x, ctx.currentTime);
      };
    }
    St.node = node;
    St.srcNode.connect(node);
    // lo que suena, para descontarlo del micrófono. Con audífonos no hay nada
    // que descontar, y el respaldo sin worklet tiene una sola entrada
    if (opts.referencia && !opts.audifonos && node.numberOfInputs > 1) {
      opts.referencia.connect(node, 0, 1);
      St.ref = opts.referencia;
      if (cfg.echoCancellation) sumarCrudo(node, cfg.deviceId, toma);
    }
    node.connect(St.sink);
    return true;
  }

  // La cancelación de eco del navegador muerde la voz cuando cantas encima de la
  // música. Como el detector sabe restar lo que suena, se le da además el mismo
  // micrófono SIN procesar; la grabación sigue con el de siempre. Es un extra: si
  // algo falla, el detector sigue con lo que tenía. Solo en Chrome y parientes: en
  // Safari una segunda captura puede apagar la primera o volver a pedir permiso.
  async function sumarCrudo(node, id, toma) {
    if (!navigator.userAgentData) return;
    var audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
    if (id) audio.deviceId = { exact: id };
    var s = null;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: audio });
      if (toma !== St.toma || s.getAudioTracks()[0].getSettings().echoCancellation !== false) { cerrar(s); return; }
      St.crudoNode = St.ctx.createMediaStreamSource(s);
      St.crudoNode.connect(node, 0, 2);
      St.crudo = s;
    } catch (e) { if (s) cerrar(s); }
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
    // opts: {deviceId, audifonos, antiguo, referencia, onEstado(estado)} — referencia
    // es un AudioNode con lo que suena por el parlante; con audífonos se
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

    // solo para medir el respaldo desde pruebas/canta/medir.js
    _Analyzer: Analyzer,

    // solo para medir el estabilizador con cuadros sintéticos (ver README).
    // No lo usan las herramientas.
    _probar(cuadros) {
      resetStab();
      return cuadros.map(function (c) { return stabilize(c); });
    }
  };
})();
