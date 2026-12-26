/* ============================================================
   Canta — DSP: velocidad y tono de las pistas.
   Archivo de doble uso:
   - Como Worker: new Worker('tools/canta/canta-dsp.js') → procesa
     fuera del hilo de la interfaz (camino normal).
   - Como <script> clásico (respaldo para file://): expone
     SB.cantaDsp.processChannels().
   Sin dependencias. Se mide con: node pruebas/canta/medir-dsp.js

   Matemática: para tempo τ (1 = normal, 2 = doble velocidad) y
   tono ρ = 2^(semitonos/12):
     1) Remuestreo por ρ (sube el tono ρ y divide la duración por ρ).
     2) Estirado por s = ρ/τ con vocoder de fase (no toca el tono).
   Resultado: duración D/τ y tono ×ρ, que es lo pedido.

   El vocoder va cuadro a cuadro en posiciones calculadas, sin buscar
   "el mejor empalme": por eso la voz y la música, que se procesan por
   separado, caen en el mismo instante. Los dos pasos trabajan por
   trozos: en un teléfono no hay memoria para una copia intermedia.
   ============================================================ */
(function () {
  'use strict';
  var IS_WORKER = (typeof importScripts === 'function') && (typeof window === 'undefined');

  /* ---------- FFT compleja (Stockham, base 4) ----------
     Orden natural de entrada y salida; pisa la entrada. Devuelve en cuál par de
     arreglos quedó el resultado: false = la entrada, true = tr/ti. */
  function crearFFT(N) {
    var tr = arreglo(N), ti = arreglo(N), pasos = [], n, i;
    for (n = N; n >= 4; n >>= 2) {
      var m = n >> 2, w = new Float64Array(6 * m);
      for (i = 0; i < m; i++) for (var k = 1; k <= 3; k++) {
        w[6 * i + 2 * k - 2] = Math.cos(2 * Math.PI * i * k / n);
        w[6 * i + 2 * k - 1] = -Math.sin(2 * Math.PI * i * k / n);
      }
      pasos.push(w);
    }
    return {
      tr: tr, ti: ti,
      hacer: function (xr, xi) {
        var a = xr, b = xi, c = tr, d = ti, s = 1, t;
        for (var j = 0; j < pasos.length; j++) {
          paso4(a, b, c, d, N, s, pasos[j]);
          t = a; a = c; c = t; t = b; b = d; d = t; s *= 4;
        }
        if (s < N) { paso2(a, b, c, d, N >> 1); a = c; }
        return a === tr;
      }
    };
  }
  function paso4(xr, xi, yr, yi, N, s, w) {
    var Q = N >> 2, m = Q / s, i = 0, o = 0, p, q;
    for (p = 0; p < m; p++) {
      var c1 = w[6 * p], s1 = w[6 * p + 1], c2 = w[6 * p + 2], s2 = w[6 * p + 3], c3 = w[6 * p + 4], s3 = w[6 * p + 5];
      for (q = 0; q < s; q++, i++, o++) {
        var ar = xr[i], ai = xi[i], br = xr[i + Q], bi = xi[i + Q];
        var cr = xr[i + 2 * Q], ci = xi[i + 2 * Q], dr = xr[i + 3 * Q], di = xi[i + 3 * Q];
        var er = ar + cr, ei = ai + ci, fr = ar - cr, fi = ai - ci;
        var gr = br + dr, gi = bi + di, hr = di - bi, hi = br - dr;
        yr[o] = er + gr; yi[o] = ei + gi;
        var ur = fr - hr, ui = fi - hi, vr = er - gr, vi = ei - gi, zr = fr + hr, zi = fi + hi;
        yr[o + s] = ur * c1 - ui * s1; yi[o + s] = ur * s1 + ui * c1;
        yr[o + 2 * s] = vr * c2 - vi * s2; yi[o + 2 * s] = vr * s2 + vi * c2;
        yr[o + 3 * s] = zr * c3 - zi * s3; yi[o + 3 * s] = zr * s3 + zi * c3;
      }
      o += 3 * s;
    }
  }
  function paso2(xr, xi, yr, yi, M) {
    for (var q = 0; q < M; q++) {
      var a = xr[q], b = xi[q], c = xr[q + M], d = xi[q + M];
      yr[q] = a + c; yi[q] = b + d; yr[q + M] = a - c; yi[q + M] = b - d;
    }
  }

  /* ---------- remuestreo por trozos ----------
     Sinc con ventana de Kaiser. Al subir el tono, lo que quedaría sobre el
     límite (Nyquist) se filtra: si no, vuelve como un chirrido desafinado.
     leer(c, desde, n, destino) entrega la señal ya remuestreada; 'desde' solo
     puede avanzar (más MARGEN hacia atrás), y fuera de la señal hay silencio. */
  function crearLector(channels, rho, margen, trozo) {
    var inLen = channels[0].length, FASES = 1024;
    var igual = Math.abs(rho - 1) < 1e-9;
    var corte = 0.94 * Math.min(1, 1 / rho);
    var M = igual ? 0 : 2 * Math.ceil(5 / Math.min(1, 1 / rho)), T = 2 * M, tabla = null, f, k;
    if (!igual) {
      tabla = new Float32Array(FASES * T);
      var bes = function (x) { var s = 1, t = 1; for (var i = 1; i < 30; i++) { t *= (x / 2 / i) * (x / 2 / i); s += t; } return s; };
      for (f = 0; f < FASES; f++) {
        var suma = 0;
        for (k = 0; k < T; k++) {
          var d = k - M + 1 - (f + 0.5) / FASES, r = d / M;
          var v = Math.abs(r) >= 1 ? 0 : (d === 0 ? 1 : Math.sin(Math.PI * corte * d) / (Math.PI * corte * d)) * bes(7 * Math.sqrt(1 - r * r));
          tabla[f * T + k] = v; suma += v;
        }
        for (k = 0; k < T; k++) tabla[f * T + k] /= suma;   // ganancia pareja en todas las fases
      }
    }
    var CAP = 4 * (margen + trozo) + 8192;
    var bufs = channels.map(function () { return new Float32Array(CAP); });
    var b0 = -margen - trozo, b1 = b0;             // el tramo [b0, b1) está calculado
    function hasta(fin) {
      if (fin <= b1) return;
      fin = Math.max(fin, b1 + 4096);
      if (fin - b0 > CAP) {
        var nb = b1 - margen - trozo;
        bufs.forEach(function (b) { b.copyWithin(0, nb - b0, b1 - b0); });
        b0 = nb;
      }
      for (var c = 0; c < channels.length; c++) {
        var x = channels[c], y = bufs[c];
        if (!igual) { convolucion(x, y, b1, fin, b0, rho, tabla, T, FASES); continue; }
        y.fill(0, b1 - b0, fin - b0);
        var j0 = Math.max(0, b1), j1 = Math.min(fin, inLen);
        if (j1 > j0) y.set(x.subarray(j0, j1), j0 - b0);
      }
      b1 = fin;
    }
    return { hasta: hasta, buf: function (c) { return bufs[c]; }, ini: function () { return b0; } };
  }

  function convolucion(x, y, desde, hasta, b0, rho, tabla, T, FASES) {
    var inLen = x.length, M = T >> 1, j, q, max = 0;
    // un trozo callado (la voz, en los interludios) no se calcula
    var i1 = Math.min(inLen, Math.ceil(hasta * rho) + M);
    for (q = Math.max(0, Math.floor(desde * rho) - M); q < i1 && max < 2e-5; q++) max = Math.abs(x[q]);
    if (max < 2e-5) { y.fill(0, desde - b0, hasta - b0); return; }
    for (j = desde; j < hasta; j++) {
      var pos = j * rho, i0 = Math.floor(pos), h = ((pos - i0) * FASES | 0) * T, a = i0 - M + 1;
      var s = 0, r = 0, u = 0, v = 0;
      if (a >= 0 && a + T <= inLen) {
        // de a cuatro: T siempre es múltiplo de 4
        for (q = 0; q < T; q += 4) {
          s += x[a + q] * tabla[h + q]; r += x[a + q + 1] * tabla[h + q + 1];
          u += x[a + q + 2] * tabla[h + q + 2]; v += x[a + q + 3] * tabla[h + q + 3];
        }
      } else if (a > -T && a < inLen) {
        for (q = 0; q < T; q++) if (a + q >= 0 && a + q < inLen) s += x[a + q] * tabla[h + q];
      }
      y[j - b0] = s + r + u + v;
    }
  }

  /* ---------- ataques ----------
     Instantes (en muestras de la entrada) donde la energía salta de golpe en
     alguna banda: baterías, rasgueos, consonantes. */
  function ataques(channels, sr) {
    var P = Math.round(sr * 0.003), n = Math.floor(channels[0].length / P), i, k, c;
    var e = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    var kg = 1 - Math.exp(-2 * Math.PI * 180 / sr), ka = 1 - Math.exp(-2 * Math.PI * 2500 / sr);
    var g = 0, a = 0, tot = 0;
    for (i = 0; i < n; i++) {
      var s0 = 0, s1 = 0, s2 = 0;
      for (k = i * P; k < (i + 1) * P; k++) {
        var v = 0; for (c = 0; c < channels.length; c++) v += channels[c][k];
        g += (v - g) * kg; a += (v - a) * ka;
        s0 += g * g; s1 += (a - g) * (a - g); s2 += (v - a) * (v - a);
      }
      e[0][i] = s0; e[1][i] = s1; e[2][i] = s2; tot += s0 + s1 + s2;
    }
    var piso = tot / Math.max(1, n) * 0.003 + 1e-9, nov = new Float32Array(n);
    for (i = 6; i < n - 2; i++) {
      for (c = 0; c < 3; c++) {
        var b = e[c], antes = Math.max(b[i - 2], b[i - 3], b[i - 4], b[i - 5], b[i - 6]);
        var d = Math.log((Math.max(b[i], b[i + 1]) + piso) / (antes + piso));
        if (d > 0.7) nov[i] += d;
      }
    }
    var res = [];
    for (i = 6; i < n - 6; i++) {
      if (nov[i] < UMB) continue;
      var es = true;
      for (k = -5; k <= 5; k++) if (nov[i + k] > nov[i] || (k < 0 && nov[i + k] === nov[i])) es = false;
      if (es) res.push({ t: (i + 0.5) * P, v: nov[i] });
    }
    return res;
  }
  // Ajustes, elegidos con medir-dsp.js
  var UMB = 1.4;                      // cuánto tiene que saltar la energía para ser un ataque
  var IZQ = 0.25, DER = 0.35;         // trozo que se copia sin estirar antes y después del ataque (en cuadros)
  var NV = 2048, NM = 4096;           // cuadro: ~46 ms para la voz (vibrato, consonantes), ~93 ms para la música (separa notas graves)
  var RT = 4;                         // energía ×RT de un cuadro a otro = ataque en ese pico
  var BLO = 8, BLD = 60, AGU = 4000;  // desde AGU Hz, bloques de al menos BLO bins o 1/BLD de su altura
  var CALLADO = 1e-9;                 // -90 dB: no se oye

  /* ---------- mapa de tiempos ----------
     El tiempo de salida es s veces el de entrada, salvo un ratito alrededor de
     cada ataque, que se copia sin estirar (un golpe estirado se embarra o suena
     dos veces). El ataque mismo queda clavado en su instante exacto. */
  function mapa(ats, s, izq, der) {
    var orden = ats.slice().sort(function (a, b) { return b.v - a.v; }), ok = [];
    var MIN = 0.25 * (izq + der);
    orden.forEach(function (a) {
      var lo = 0, hi = ok.length;
      while (lo < hi) { var m = (lo + hi) >> 1; if (ok[m].t < a.t) lo = m + 1; else hi = m; }
      var falta = (izq + der + MIN) * Math.max(1, 1 / s);
      if (lo > 0 && a.t - ok[lo - 1].t < falta) return;
      if (lo < ok.length && ok[lo].t - a.t < falta) return;
      ok.splice(lo, 0, a);
    });
    // nudos (salida, entrada)
    var xs = [-1e9], ys = [-1e9 / s];
    ok.forEach(function (a) {
      if (a.t < izq * Math.max(1, 1 / s) + 1) return;
      xs.push(a.t * s - izq, a.t * s + der); ys.push(a.t - izq, a.t + der);
    });
    if (xs.length > 1) { xs[0] = 0; ys[0] = 0; }
    xs.push(xs[xs.length - 1] + 1e9); ys.push(ys[ys.length - 1] + 1e9 / s);
    return { xs: xs, ys: ys };
  }

  function processChannels(channels, sampleRate, tempo, semis, onProgress, op) {
    var rho = Math.pow(2, semis / 12), s = rho / tempo;
    if (Math.abs(tempo - 1) < 1e-6 && semis === 0) {
      return channels.map(function (c) { return c.slice(); });
    }
    var voz = !!(op && op.voz), nCh = channels.length;
    var inLen = channels[0].length, outLen = Math.floor(inLen / tempo);
    var N = (voz ? NV : NM) * (sampleRate > 64000 ? 2 : 1);
    // ya remuestreada, la música está ρ veces más aguda y más corta: subiendo
    // mucho, medio cuadro ve lo mismo y separa mejor los golpes
    if (!voz && rho > 1.55) N /= 2;
    var H = Math.round(N / 3), N2 = N >> 1;
    var out = [], i;
    for (i = 0; i < nCh; i++) out.push(new Float32Array(outLen));
    if (nCh > 2) {   // no pasa en la práctica; de a dos canales
      for (i = 0; i < nCh; i += 2) processChannels(channels.slice(i, i + 2), sampleRate, tempo, semis, null, op).forEach(function (o, q) { out[i + q] = o; });
      return out;
    }
    var lec = crearLector(channels, rho, H, N), fft = crearFFT(N);
    var ats = ataques(channels, sampleRate);
    ats.forEach(function (a) { a.t /= rho; });
    var mp = mapa(ats, s, IZQ * N, DER * N), nudo = 0;
    var ven = new Float64Array(N);
    for (i = 0; i < N; i++) ven[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    // Los dos canales viajan en una sola FFT: izquierdo en la parte real, derecho
    // en la imaginaria. Girar el bin k por R y el -k por conj(R) los gira a ambos
    // igual, y así no se mueve la imagen estéreo.
    var X = par(N), P = par(N), Y = par(N), Z = par(N);   // cuadro, el anterior, lo emitido, y su copia para la inversa
    var E = arreglo(N2 + 1);
    var fmt = voz && semis !== 0 ? crearFormantes(N, sampleRate, rho) : null;

    function cuadro(p, d) {
      lec.hasta(p + N);
      var e = ventanear(lec.buf(0), nCh > 1 ? lec.buf(1) : null, p - lec.ini(), ven, d.r, d.i, N);
      if (e < CALLADO * N) { d.r.fill(0); d.i.fill(0); return false; }
      if (fft.hacer(d.r, d.i)) { d.r.set(fft.tr); d.i.set(fft.ti); }
      return true;
    }
    var ant = null, prog = 0, agudo = Math.round(AGU * N / sampleRate);
    for (var t = -1; t * H - N2 < outLen; t++) {
      var xo = t * H;
      while (nudo < mp.xs.length - 2 && mp.xs[nudo + 1] <= xo) nudo++;
      var u = mp.ys[nudo] + (xo - mp.xs[nudo]) * (mp.ys[nudo + 1] - mp.ys[nudo]) / (mp.xs[nudo + 1] - mp.xs[nudo]);
      var p = Math.round(u) - N2;
      if (p < -N) p = -N;             // antes del comienzo no hay nada que leer
      if (ant != null && p < ant) p = ant;
      if (onProgress && xo / outLen - prog > 0.04) { prog = xo / outLen; onProgress(prog); }
      var q = P; P = X; X = q;
      if (!cuadro(p, X)) {   // la pista de voz pasa buena parte de la canción callada: no se calcula
        Y.r.fill(0); Y.i.fill(0); ant = p;
        continue;
      }
      energia(X.r, X.i, E, N);
      if (ant == null) { Y.r.set(X.r); Y.i.set(X.i); }
      else continuar(X, P, Y, E, N, H, p - ant, agudo);
      ant = p;
      if (fmt) fmt(E, Y, Z); else { Z.r.set(Y.r); Z.i.set(Y.i); }
      // la inversa es la directa con las partes cambiadas
      var enT = fft.hacer(Z.i, Z.r), o0 = xo - N2;
      sumar(enT ? fft.ti : Z.r, out[0], o0, ven, 8 * H / (3 * N * N), N, outLen);
      if (nCh > 1) sumar(enT ? fft.tr : Z.i, out[1], o0, ven, 8 * H / (3 * N * N), N, outLen);
    }
    return out;
  }
  // Arreglos de 2^n que empiezan todos a la misma altura se pisan en la caché
  // del procesador: cada uno parte corrido respecto del anterior.
  var corrido = 0;
  function arreglo(N) {
    corrido = (corrido + 40) % 480;
    return new Float64Array(N + 480).subarray(corrido, corrido + N);
  }
  function par(N) { return { r: arreglo(N), i: arreglo(N) }; }
  function ventanear(a, b, o, ven, re, im, N) {
    var i, v, e = 0;
    for (i = 0; i < N; i++) { v = a[o + i] * ven[i]; re[i] = v; e += v * v; }
    if (b) for (i = 0; i < N; i++) { v = b[o + i] * ven[i]; im[i] = v; e += v * v; } else im.fill(0);
    return e;
  }
  function sumar(x, y, o, ven, esc, N, largo) {
    var a = Math.max(0, -o), b = Math.min(N, largo - o);
    for (var i = a; i < b; i++) y[o + i] += x[i] * ven[i] * esc;
  }
  function energia(r, i, E, N) {
    var N2 = N >> 1;
    E[0] = 2 * (r[0] * r[0] + i[0] * i[0]);
    for (var k = 1, n = N - 1; k <= N2; k++, n--) E[k] = r[k] * r[k] + i[k] * i[k] + r[n] * r[n] + i[n] * i[n];
  }
  // cada pico del espectro (una nota, un armónico) arrastra a sus vecinos
  function continuar(X, P, Y, E, N, H, Ha, agudo) {
    var N2 = N >> 1, ini = 0, pk = -1, val = 0, vk = 0, k;
    for (k = 2; k < agudo; k++) {
      var e = E[k];
      if (e > E[k - 1] && e >= E[k + 1] && e > E[k - 2] && e >= E[k + 2]) {
        if (pk >= 0) { girar(X, P, Y, E, N, H, Ha, ini, vk, pk); ini = vk; }
        pk = k; val = e; vk = k;
      } else if (e < val) { val = e; vk = k; }
    }
    if (pk >= 0) { girar(X, P, Y, E, N, H, Ha, ini, agudo, pk); ini = agudo; }
    // arriba ya no hay notas que separar, sino soplido y platillos: van por
    // bloques cada vez más anchos, siguiendo lo más fuerte de cada uno
    while (ini <= N2) {
      var fin = Math.min(N2 + 1, ini + Math.max(BLO, Math.round(ini / BLD)));
      if (N2 - fin < BLO) fin = N2 + 1;
      pk = Math.min(ini + 1, N2 - 1);
      for (k = pk + 1; k < fin && k < N2; k++) if (E[k] > E[pk]) pk = k;
      girar(X, P, Y, E, N, H, Ha, ini, fin, Math.max(1, pk));
      ini = fin;
    }
  }
  var SENO = new Float64Array(8192 + 2048 + 1);
  for (var iS = 0; iS < SENO.length; iS++) SENO[iS] = Math.sin(2 * Math.PI * (iS + 0.5) / 8192);
  // ángulo de (x, y) en vueltas, con error bajo 0,0000001
  function vuelta(y, x) {
    var ax = Math.abs(x), ay = Math.abs(y), inv = ay > ax, r = inv ? ax / ay : ay / (ax + 1e-300), q = r * r;
    var a = r * (0.15915441 + q * (-0.05302773 + q * (0.03153372 + q * (-0.02108412 + q * (0.0127024 + q * (-0.00536769 + q * 0.00108905))))));
    if (inv) a = 0.25 - a;
    if (x < 0) a = 0.5 - a;
    return y < 0 ? -a : a;
  }
  // Gira los bins [ini, fin) para que el pico pk continúe la onda ya emitida:
  // el giro que ya traía, más lo que la nota avanza en la diferencia de pasos.
  function girar(X, P, Y, E, N, H, Ha, ini, fin, pk) {
    var xr = X.r, xi = X.i, pr = P.r, pi = P.i, yr = Y.r, yi = Y.i;
    var gr = 0, gi = 0, dr = 0, di = 0, ea = 0, eb = 0, k, n;
    for (k = pk - 1; k <= pk + 1; k++) {
      n = (N - k) & (N - 1);
      var a1 = pr[k], b1 = pi[k], a2 = pr[n], b2 = pi[n];
      gr += yr[k] * a1 + yi[k] * b1 + yr[n] * a2 + yi[n] * b2;
      gi += yi[k] * a1 - yr[k] * b1 - yi[n] * a2 + yr[n] * b2;
      dr += xr[k] * a1 + xi[k] * b1 + xr[n] * a2 + xi[n] * b2;
      di += xi[k] * a1 - xr[k] * b1 - xi[n] * a2 + xr[n] * b2;
      ea += E[k]; eb += a1 * a1 + b1 * b1 + a2 * a2 + b2 * b2;
    }
    var m = Math.sqrt(gr * gr + gi * gi);
    // energía que recién aparece: es un ataque, y se copia tal cual es
    if (m < 1e-12 || ea > RT * eb) { gr = 1; gi = 0; }
    else {
      gr /= m; gi /= m;
      if (Ha !== H) {
        // frecuencia fina del pico: primero por la forma de la ventana (resuelve
        // cuántas vueltas dio) y luego por el avance de fase medido
        var lado = E[pk + 1] > E[pk - 1] ? 1 : -1, r = Math.sqrt(E[pk + lado] / (E[pk] + 1e-30));
        var w = 1 / N * (pk + lado * Math.max(0, (2 * r - 1) / (r + 1)));
        // todo en vueltas (no radianes): hay cientos de picos por cuadro y las
        // funciones de Math se llevaban la mitad del tiempo
        var dev = vuelta(di, dr) - w * Ha;
        dev -= Math.floor(dev + 0.5);
        var an = (w + dev / Ha) * (H - Ha), j = ((an - Math.floor(an)) * 8192) | 0, co = SENO[j + 2048], se = SENO[j], t = gr;
        gr = t * co - gi * se; gi = t * se + gi * co;
      }
    }
    if (ini === 0) { yr[0] = xr[0] * gr; yi[0] = xi[0] * gr; ini = 1; }
    for (k = ini, n = N - ini; k < fin; k++, n--) {
      var u = xr[k], v = xi[k], z = xr[n], q = xi[n];
      yr[k] = u * gr - v * gi; yi[k] = u * gi + v * gr;
      yr[n] = z * gr + q * gi; yi[n] = q * gr - z * gi;
    }
  }

  /* ---------- timbre de la voz ----------
     Al subir el tono, las resonancias de la boca suben también y la voz suena a
     ardilla. Se mide el contorno del espectro y se devuelve a su lugar. */
  function crearFormantes(N, sr, rho) {
    var N2 = N >> 1, ac = new Float64Array(N2 + 2), en = new Float64Array(N2 + 1), tm = new Float64Array(N2 + 1);
    var W = 200 * N / sr;
    return function (E, Y, Z) {
      // promediar justo el ancho entre dos armónicos borra los armónicos y deja
      // el contorno: hay que saber cuánto es (el tono de la voz en este cuadro)
      var sep = separacion(E, 70 * N / sr, 4000 * N / sr);
      if (sep > 0) W += 0.5 * (Math.min(sep, 700 * N / sr) - W);
      suavizar(E, tm, ac, N2, Math.max(1, Math.round(W / 2))); suavizar(tm, en, ac, N2, Math.max(1, Math.round(W / 4)));
      reponer(en, Y.r, Y.i, Z.r, Z.i, N, rho);
    };
  }
  // distancia típica entre los picos fuertes del espectro, en bins (0 = no hay)
  function separacion(E, desde, hasta) {
    var k, max = 0, ult = -1, d = [];
    for (k = desde | 0; k < hasta; k++) if (E[k] > max) max = E[k];
    if (max < 1e-9) return 0;
    for (k = Math.max(2, desde | 0); k < hasta; k++) {
      if (E[k] > max * 1e-3 && E[k] > E[k - 1] && E[k] >= E[k + 1] && E[k] > E[k - 2] && E[k] >= E[k + 2]) {
        if (ult > 0 && k - ult >= desde) d.push(k - ult);
        ult = k;
      }
    }
    if (d.length < 2) return 0;
    d.sort(function (a, b) { return a - b; });
    return d[d.length >> 1];
  }
  function suavizar(x, y, ac, N2, W) {
    var k, s = 0, inv = 1 / (2 * W + 1), fin = N2 - W;
    for (k = 0; k <= N2; k++) { ac[k] = s; s += x[k]; }
    ac[N2 + 1] = s;
    for (k = 0; k < W; k++) y[k] = ac[k + W + 1] / (k + W + 1);
    for (; k <= fin; k++) y[k] = (ac[k + W + 1] - ac[k - W]) * inv;
    for (; k <= N2; k++) y[k] = (s - ac[k - W]) / (N2 - k + W + 1);
  }
  function reponer(en, yr, yi, zr, zi, N, rho) {
    var N2 = N >> 1, g = 1, k, max = 0, tope = N2 * 0.9, PASO = 4;
    for (k = 0; k <= N2; k++) if (en[k] > max) max = en[k];
    var piso = max * 1e-7 + 1e-12;
    zr[0] = yr[0]; zi[0] = yi[0];
    for (k = 1; k <= N2; k++) {
      // el contorno es suave: basta calcular la ganancia cada 4 bins
      if (k % PASO === 1) {
        var j = (k + 1.5) * rho, i = j | 0;
        if (i < tope) { g = Math.sqrt((en[i] + piso) / (en[Math.min(N2, k + 1)] + piso)); if (g > 8) g = 8; }
      }
      var n = N - k;
      zr[k] = yr[k] * g; zi[k] = yi[k] * g;
      if (n !== k) { zr[n] = yr[n] * g; zi[n] = yi[n] * g; }
    }
  }

  if (IS_WORKER) {
    self.onmessage = function (e) {
      var m = e.data;
      if (!m || m.cmd !== 'process') return;
      try {
        var out = processChannels(m.channels, m.sampleRate, m.tempo, m.semis, function (p) {
          self.postMessage({ id: m.id, progress: p });
        }, { voz: m.voz });
        self.postMessage({ id: m.id, done: true, channels: out },
          out.map(function (c) { return c.buffer; }));
      } catch (err) {
        self.postMessage({ id: m.id, error: String(err && err.message || err) });
      }
    };
  } else {
    window.SB = window.SB || {};
    SB.cantaDsp = { processChannels: processChannels };
  }
})();
