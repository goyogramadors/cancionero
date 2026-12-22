/* ============================================================
   Canta — AudioWorklet de detección de pitch (voz del usuario).
   Corre en el hilo de audio: decima a ~16 kHz, acumula ventanas de
   64 ms y calcula YIN (CMNDF) por FFT con interpolación parabólica.
   Publica cada ~16 ms {t, f0, clarity, rms} más dos campos opcionales:
     cands  hasta 5 {f0, clarity} posibles, de mejor a peor (el primero
            es f0/clarity)
     tc     instante al que corresponde el tono: el centro de lo medido,
            ~28 ms antes que t
   La estabilización fina se hace en canta-pitch.js.
   Mensaje {cmd: 'fin'}: deja de trabajar y se puede liberar.
   Nota: el núcleo está copiado tal cual en canta-pitch.js para el
   respaldo con ScriptProcessor (los AudioWorklet no pueden compartir
   archivos sin módulos ES). Si cambias uno, cambia el otro:
   `node pruebas/canta/medir.js --respaldo` avisa si difieren.
   ============================================================ */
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

class CantaPitchProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.dec = new Decimador(sampleRate);
    this.det = new Detector(this.dec.srEff);
    this.fin = false;
    this.port.onmessage = (e) => { if (e.data && e.data.cmd === 'fin') this.fin = true; };
  }

  process(inputs) {
    if (this.fin) return false;
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      if (this.dec.mete(ch[i])) this.push(this.dec.y);
    }
    return true;
  }

  push(s) {
    const r = this.det.push(s);
    if (!r) return;
    this.port.postMessage({
      t: currentTime, tc: currentTime - r.centro,
      f0: r.f0, clarity: r.clarity, rms: r.rms, cands: r.cands
    });
  }
}
registerProcessor('canta-pitch', CantaPitchProcessor);
