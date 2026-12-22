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

/* ---------- cancelador de eco ----------
   Con parlantes el micrófono también oye a la app. Como sabemos EXACTAMENTE qué
   suena (llega por la segunda entrada), un filtro adaptativo aprende el camino
   parlante → pieza → micrófono y lo resta. Es solo para detectar el tono: la
   grabación no pasa por acá.
   Es un filtro de Kalman en frecuencia, por particiones: cada banda lleva su
   propia incertidumbre, así que aprende rápido cuando solo suena la app y frena
   sola cuando cantas encima. Por eso no te borra aunque cantes la misma melodía
   de la guía: tu voz nunca calza en fase con ella por mucho rato. El retardo no
   hay que estimarlo: las particiones que no aportan quedan en cero.
   Trabaja en bloques del largo del salto del detector: no agrega atraso. */
class CanceladorEco {
  constructor(sr, B) {                          // B: muestras por bloque, hasta 256
    const N = this.N = 512;
    this.B = B;
    this.P = Math.ceil(0.45 * sr / B);          // cubre 0,45 s: retardo + cola de la pieza
    this.K = Math.min(N / 2, Math.ceil(5000 / sr * N)); // sobre 5 kHz no hay nada que afinar
    this.seg = B / sr;                          // lo que dura un bloque
    this.cos = new Float32Array(N / 2); this.sen = new Float32Array(N / 2); this.inv = new Uint16Array(N);
    for (let i = 0; i < N / 2; i++) { this.cos[i] = Math.cos(2 * Math.PI * i / N); this.sen[i] = Math.sin(2 * Math.PI * i / N); }
    for (let i = 0; i < N; i++) for (let b = 1; b < N; b <<= 1) if (i & b) this.inv[i] |= (N >> 1) / b;
    const largo = this.P * this.K;
    this.Xr = new Float32Array(largo); this.Xi = new Float32Array(largo);   // historia de lo que sonó
    this.Wr = new Float32Array(largo); this.Wi = new Float32Array(largo);   // camino aprendido
    this.C = new Float32Array(largo);                                       // su incertidumbre
    this.ruido = new Float32Array(this.K); this.den = new Float32Array(this.K);
    this.a = new Float32Array(N); this.b = new Float32Array(N);
    this.ult = new Float32Array(N);             // últimas N muestras de lo que sonó
    this.sal = new Float32Array(B);
    this.cab = 0; this.turno = 0; this.callada = 1e9;
    this.reiniciar();
  }

  reiniciar() {
    this.Wr.fill(0); this.Wi.fill(0); this.C.fill(1); this.ruido.fill(0);
    this.my = this.yy = this.mm = 0;            // promedios largos (~3 s)
    this.fe = 0; this.dudas = 0;                // ¿de verdad hay eco?
    this.Er = this.Em = this.Ey = 0;            // energías cortas (~40 ms)
    this.c = 0; this.g = 1;
  }

  fft(re, im) {                                 // compleja, en el lugar
    const N = this.N, inv = this.inv, C = this.cos, S = this.sen;
    for (let i = 0; i < N; i++) {
      const j = inv[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let h = 1, paso = N >> 1; h < N; h <<= 1, paso >>= 1) {
      for (let k = 0, w = 0; k < h; k++, w += paso) {
        const c = C[w], s = S[w];
        for (let i = k; i < N; i += h << 1) {
          const j = i + h, xr = re[j] * c + im[j] * s, xi = im[j] * c - re[j] * s;
          re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi;
        }
      }
    }
  }

  // Un bloque de micrófono, el mismo de lo que sonó y, si se consiguió, el del
  // micrófono crudo. Devuelve el bloque limpio, o el mismo 'mic' intacto si no hay
  // nada que restar o no se está seguro. Lo crudo importa: la cancelación del
  // navegador deja solo a la app callada, pero cuando cantas encima también muerde
  // tu voz; restando sobre lo crudo, no.
  bloque(mic, ref, crudo) {
    const { B, N, P, K, a, b, Xr, Xi, Wr, Wi, C, ruido, den, sal, ult } = this;
    let e = 0;
    for (let i = 0; i < B; i++) e += ref[i] * ref[i];
    ult.copyWithin(0, B); ult.set(ref, N - B);
    if (e < 1e-6) { if (++this.callada > P) return mic; }   // no suena nada: gratis
    else {
      if (this.callada > P) { Xr.fill(0); Xi.fill(0); }
      this.callada = 0;
    }
    this.cab = (this.cab + P - 1) % P;
    a.set(ult); b.fill(0);
    this.fft(a, b);
    const cab = this.cab * K;
    for (let k = 0; k < K; k++) { Xr[cab + k] = a[k]; Xi[cab + k] = b[k]; }

    // Tras 20 s sin encontrar eco (audífonos), mirar solo un rato de cada tanto
    if (this.fe) this.dudas = 0;
    else {
      this.dudas += this.seg;
      if (this.dudas > 20 && this.dudas % 15 > 5) return mic;
    }

    // eco estimado = suma de particiones; de paso, cuánto de esa suma es incierto
    a.fill(0); b.fill(0); den.fill(0);
    for (let p = 0; p < P; p++) {
      const w = p * K, x = ((this.cab + p) % P) * K;
      for (let k = 0; k < K; k++) {
        const xr = Xr[x + k], xi = Xi[x + k], wr = Wr[w + k], wi = Wi[w + k];
        a[k] += xr * wr - xi * wi; b[k] += xr * wi + xi * wr;
        den[k] += (xr * xr + xi * xi) * C[w + k];
      }
    }
    b[0] = 0;
    for (let k = 1; k < K; k++) { a[N - k] = a[k]; b[N - k] = b[k]; b[k] = -b[k]; }
    this.fft(a, b);                             // con el signo cambiado, es la inversa
    let em = 0, er = 0, ey = 0, my = 0;
    for (let i = 0; i < B; i++) {
      const m = crudo[i], y = a[N - B + i] / N, r = sal[i] = m - y;
      em += m * m; er += r * r; ey += y * y; my += m * y;
    }
    if (!(er < 1e9)) { this.reiniciar(); return mic; }      // dato roto (NaN): no arrastrarlo

    // aprender del error, con paso chico donde hay voz u otra cosa encima
    a.fill(0); b.fill(0); a.set(sal, N - B);
    this.fft(a, b);
    for (let k = 0; k < K; k++) {
      ruido[k] += (a[k] * a[k] + b[k] * b[k] - ruido[k]) * 0.3;
      den[k] = 1 / (den[k] + 2 * ruido[k] + 1e-6);
    }
    const OLV = 0.9985, OLV2 = OLV * OLV;       // olvido: sigue al que mueve el teléfono
    for (let p = 0; p < P; p++) {
      const w = p * K, x = ((this.cab + p) % P) * K;
      for (let k = 0; k < K; k++) {
        const xr = Xr[x + k], xi = Xi[x + k], c = C[w + k], m = c * den[k];
        const wr = Wr[w + k] = OLV * (Wr[w + k] + m * (xr * a[k] + xi * b[k]));
        const wi = Wi[w + k] = OLV * (Wi[w + k] + m * (xr * b[k] - xi * a[k]));
        C[w + k] = OLV2 * c * (1 - 0.5 * m * (xr * xr + xi * xi)) + (1 - OLV2) * (wr * wr + wi * wi);
      }
    }
    this.recortar(this.turno, (this.turno + 1) % P);
    this.turno = (this.turno + 2) % P;

    // ¿El eco que predije está de verdad en el micrófono? Si está, mic·eco ≈ eco·eco.
    // Con audífonos el filtro solo inventa y esa razón anda por cualquier parte.
    this.my += (my - this.my) * 0.005; this.yy += (ey - this.yy) * 0.005; this.mm += (em - this.mm) * 0.005;
    const cuadra = this.yy > 1e-9 && this.yy > 0.003 * this.mm && this.my > 0.6 * this.yy && this.my < 1.5 * this.yy;
    this.fe = Math.max(0, Math.min(1, this.fe + (cuadra ? 0.01 * (1 - this.fe) : -0.02 * this.fe - 1e-4)));
    // y si ahora mismo restar deja MÁS sonido del que había, tampoco se resta
    this.Er += (er - this.Er) * 0.4; this.Em += (em - this.Em) * 0.4; this.Ey += (ey - this.Ey) * 0.4;
    const c0 = this.c, g0 = this.g;
    const c = this.c = this.Er > this.Em ? 0 : Math.max(0, Math.min(1, 2 * this.fe - 0.5));
    // Lo que queda 10 dB bajo el eco que había es sobra de eco, no tu voz
    const g = this.g = this.Er < 0.1 * c * this.Ey ? 0.05 : 1;
    if (!c && !c0) return mic;
    for (let i = 0; i < B; i++) {               // cambios de a poco, sin escalones
      const t = i / B;
      sal[i] = mic[i] + (c0 + (c - c0) * t) * (sal[i] * (g0 + (g - g0) * t) - mic[i]);
    }
    return sal;
  }

  // La respuesta de cada partición dura B muestras; borrar lo que se pasó. Va de a
  // dos por bloque: una en la parte real y otra en la imaginaria de la misma FFT.
  recortar(p, q) {
    const { N, B, K, a, b, Wr, Wi } = this, u = p * K, v = q * K;
    a.fill(0); b.fill(0);
    for (let k = 0; k < K; k++) {
      const pr = Wr[u + k], pi = k ? Wi[u + k] : 0, qr = Wr[v + k], qi = k ? Wi[v + k] : 0;
      a[k] = pr - qi; b[k] = -(pi + qr);
      if (k) { a[N - k] = pr + qi; b[N - k] = pi - qr; }
    }
    this.fft(a, b);
    for (let i = 0; i < B; i++) { a[i] /= N; b[i] /= -N; }
    a.fill(0, B); b.fill(0, B);
    this.fft(a, b);
    for (let k = 0; k < K; k++) {
      const j = (N - k) % N;
      Wr[u + k] = 0.5 * (a[k] + a[j]); Wi[u + k] = 0.5 * (b[k] - b[j]);
      Wr[v + k] = 0.5 * (b[k] + b[j]); Wi[v + k] = 0.5 * (a[j] - a[k]);
    }
  }
}

class CantaPitchProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.dec = new Decimador(sampleRate);
    this.det = new Detector(this.dec.srEff);
    this.fin = false;
    const B = this.det.HOP;
    this.eco = new CanceladorEco(this.dec.srEff, B); this.decRef = new Decimador(sampleRate); this.decCrudo = new Decimador(sampleRate);
    this.mic = new Float32Array(B); this.crudo = new Float32Array(B); this.ref = new Float32Array(B);
    this.desde = this.nEco = (B - this.det.W % B) % B;
    this.port.onmessage = (e) => { if (e.data && e.data.cmd === 'fin') this.fin = true; };
  }

  process(inputs) {
    if (this.fin) return false;
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    // opcionales: 1 = lo que suena por el parlante, 2 = micrófono sin procesar
    const re = inputs[1] && inputs[1][0], cr = inputs[2] && inputs[2][0];
    for (let i = 0; i < ch.length; i++) {
      this.decRef.mete(re ? re[i] : 0);
      if (cr) this.decCrudo.mete(cr[i]);
      if (this.dec.mete(ch[i])) this.limpia(this.dec.y, this.decRef.y, cr ? this.decCrudo.y : this.dec.y);
    }
    return true;
  }

  // Junta un bloque del largo del salto del detector y le pasa el resultado
  limpia(s, r, c) {
    this.mic[this.nEco] = s; this.crudo[this.nEco] = c; this.ref[this.nEco] = r;
    if (++this.nEco < this.mic.length) return;
    const x = this.eco.bloque(this.mic, this.ref, this.crudo);
    for (let i = this.desde; i < x.length; i++) this.push(x[i]);
    this.desde = this.nEco = 0;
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
