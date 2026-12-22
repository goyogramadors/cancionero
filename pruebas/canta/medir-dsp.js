#!/usr/bin/env node
/* ============================================================
   Banco de pruebas del cambio de tono y velocidad de Canta.

     node pruebas/canta/medir-dsp.js [--base <dir con canta-dsp.js>] [--casos "3|1,0|0.7"] [--real] [--rapido]

   Corre el canta-dsp.js REAL sobre audio fabricado acá. Como sabemos fabricar
   también la respuesta perfecta (la misma música tocada en el otro tono y a la
   otra velocidad), cada cifra se compara con ella y no con una opinión.

   Columnas (caso = semitonos|velocidad):
     cent     error de tono, en centésimas (peor de tres notas puras)
     dur      error de duración, ms
     golpe    error de los golpes de batería: mediana / peor, ms de la canción
     desfase  diferencia voz-música en el mismo instante: mediana / peor, ms
     ruido    lo que ensucia un acorde sostenido, dB bajo el acorde (más negativo, mejor)
     vaivén   oscilación de volumen de ese acorde, dB
     alias    lo que se devuelve como basura al subir un pitido agudo, dB (más negativo, mejor)
     dobles   golpes de más (+) o de menos (-) que se oyen, en %
     bat/mús/voz  distancia espectral a la respuesta perfecta, dB (menos es mejor);
              voz* = lo mismo, conservando el timbre (vocales sin efecto ardilla)
     x        segundos de proceso por minuto de audio estéreo
   --real: además mide el corrimiento de los ataques en canciones de canta-media.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { execFileSync } = require('child_process');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const hay = n => process.argv.includes(n);
const RAIZ = path.join(__dirname, '..', '..');
const BASE = path.resolve(arg('--base', path.join(RAIZ, 'app/tools/canta')));
const CASOS = arg('--casos', '3|1,-4|1,7|1,12|1,0|0.7,0|0.5,0|1.3,-3|0.8,12|0.5,-12|1.5').split(',').map(c => c.split('|').map(Number));
const SR = 44100;

const mundo = { window: {}, Math, Float32Array, Float64Array, Int32Array, Uint8Array, console };
mundo.window.SB = mundo.SB = {};
vm.runInNewContext(fs.readFileSync(path.join(BASE, 'canta-dsp.js'), 'utf8'), mundo);
const proc = (chs, tempo, semis, op) => mundo.SB.cantaDsp.processChannels(chs, SR, tempo, semis, null, op);

function azar(s) { return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const med = a => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1] || 0; };
const peor = a => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/* ---------- FFT y espectros ---------- */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j |= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let L = 2; L <= n; L <<= 1) { const H = L >> 1; for (let k = 0; k < H; k++) { const a = -2 * Math.PI * k / L, c = Math.cos(a), s = Math.sin(a); for (let i = k; i < n; i += L) { const j = i + H, r = re[j] * c - im[j] * s, m = re[j] * s + im[j] * c; re[j] = re[i] - r; im[j] = im[i] - m; re[i] += r; im[i] += m; } } }
}
function pot(x, at, N) {
  const re = new Float64Array(N), im = new Float64Array(N);
  // Blackman-Harris: lóbulos a -92 dB, para que la ventana no tape lo que se mide
  for (let i = 0; i < N; i++) { const a = 2 * Math.PI * i / N; re[i] = (x[at + i] || 0) * (0.35875 - 0.48829 * Math.cos(a) + 0.14128 * Math.cos(2 * a) - 0.01168 * Math.cos(3 * a)); }
  fft(re, im);
  const p = new Float64Array(N / 2); for (let k = 0; k < N / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k];
  return p;
}
// distancia entre espectros en bandas de 1/6 de octava, con piso 50 dB bajo el máximo
function distancia(a, b) {
  const N = 2048, n = Math.min(a.length, b.length), bordes = [];
  for (let f = 100; f < 16000; f *= Math.pow(2, 1 / 6)) bordes.push(f * N / SR);
  let tope = 0; const A = [], B = [];
  const band = p => { const r = []; for (let i = 0; i + 1 < bordes.length; i++) { let s = 0; const k0 = Math.floor(bordes[i]), k1 = Math.max(k0 + 1, Math.floor(bordes[i + 1])); for (let k = k0; k < k1; k++) s += p[k]; r.push(s); } return r; };
  for (let t = SR >> 1; t + N < n - (SR >> 1); t += 512) { const pa = band(pot(a, t, N)), pb = band(pot(b, t, N)); A.push(pa); B.push(pb); for (const v of pb) tope = Math.max(tope, v); }
  const piso = tope * 1e-5; let s = 0, m = 0;
  for (let i = 0; i < A.length; i++) for (let j = 0; j < A[i].length; j++) { if (A[i][j] < piso && B[i][j] < piso) continue; const d = 10 * Math.log10((A[i][j] + piso) / (B[i][j] + piso)); s += d * d; m++; }
  return Math.sqrt(s / m);
}

/* ---------- música fabricada (tono y velocidad a pedido) ---------- */
const DUR = 12;
const GOLPES = []; for (let t = 0.6, i = 0; t < DUR - 0.6; i++) { GOLPES.push(t); t += [0.25, 0.25, 0.5, 0.375, 0.125][i % 5]; }
// batería: cuerpo grave que cae + ruido. "tonal" = con la afinación movida, como la movería el proceso ideal
function bateria(x, tempo, rho, amp) {
  GOLPES.forEach((t, g) => {
    const r = azar(100 + g), i0 = Math.round(t / tempo * SR), caja = g % 2; let lp = 0, fase = 0;
    for (let i = 0; i < 0.12 * SR && i0 + i < x.length; i++) {
      const s = i / SR, f = (caja ? 190 : 60 + 90 * Math.exp(-s * 40)) * rho; fase += 2 * Math.PI * f / SR;
      const n = r() * 2 - 1; lp += (n - lp) * (caja ? 0.9 : 0.3);
      x[i0 + i] += amp * (Math.sin(fase) * Math.exp(-s * 35) + lp * Math.exp(-s * (caja ? 45 : 200)));
    }
  });
}
function acorde(x, tempo, rho, amp) {
  const AC = [[110, 220, 277.2, 329.6], [146.8, 220, 293.7, 349.2], [98, 196, 246.9, 392]];
  const fases = AC[0].map((_, i) => i * 1.3);
  for (let i = 0; i < x.length; i++) {
    const ac = AC[Math.floor(i / SR * tempo / 2) % 3];
    for (let v = 0; v < 4; v++) { fases[v] += 2 * Math.PI * ac[v] * rho / SR; for (let h = 1; h <= 6; h++) x[i] += amp * Math.sin(h * fases[v] + h * h) / h / 4; }
  }
}
// voz: pulso glótico con vibrato por formantes que cambian de vocal
function voz(x, tempo, rho, amp, fmt) {
  const V = [[730, 1090, 2440], [300, 2200, 3000], [500, 900, 2400]], est = V[0].map(() => [0, 0]); let fase = 0; const r = azar(7);
  for (let i = 0; i < x.length; i++) {
    const t = i / SR * tempo, k = Math.floor(t / 0.8), u = t / 0.8 - k;
    const f0 = [196, 220, 261.6, 246.9][k % 4] * rho * Math.pow(2, 0.4 / 12 * Math.sin(2 * Math.PI * 5.5 * t));
    fase += f0 / SR; if (fase >= 1) fase -= 1;
    const env = Math.min(1, u / 0.06, (1 - u) / 0.08) * (k % 5 === 4 ? 0 : 1);
    // pulsos con antialias simple: armónicos hasta 12 kHz con caída 1/h
    let g = 0; if (env > 0) { const H = Math.floor(12000 / f0); for (let h = 1; h <= H; h++) g += Math.cos(2 * Math.PI * h * fase) / h; }
    g = env * (g + 0.02 * (r() * 2 - 1));
    let y = 0;
    for (let q = 0; q < 3; q++) { const F = V[k % 3][q] * fmt, R = Math.exp(-Math.PI * 90 * fmt / SR), e = est[q], z = g * (1 - R) + 2 * R * Math.cos(2 * Math.PI * F / SR) * e[0] - R * R * e[1]; e[1] = e[0]; e[0] = z; y += z / (q + 1); }
    x[i] += amp * y;
  }
}
const nuevo = tempo => new Float32Array(Math.round(DUR * SR / tempo));
const hacer = (tempo, rho, ...fs) => { const x = nuevo(tempo); fs.forEach(f => f(x, tempo, rho)); return x; };

/* ---------- medidas ---------- */
function tono(x, f) { // frecuencia por avance de fase entre dos ventanas, buscando cerca de f
  const N = 16384, a = x.length >> 2, D = 4096; let mejor = 0, mp = -1;
  const p = pot(x, a, N); for (let k = Math.floor(f * 0.94 * N / SR); k < f * 1.06 * N / SR; k++) if (p[k] > mp) { mp = p[k]; mejor = k; }
  const l = i => Math.log(p[i] + 1e-30), d = (l(mejor - 1) - l(mejor + 1)) / (2 * (l(mejor - 1) - 2 * l(mejor) + l(mejor + 1)));
  return (mejor + d) * SR / N;
}
// ataques: subida de energía aguda en pasos de 1 ms cerca de cada instante esperado
function agudos(x) { const n = Math.floor(x.length / 44), e = new Float32Array(n); let p = 0, q = 0; for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < 44; k++) { const v = x[i * 44 + k], d = v - 2 * p + q; q = p; p = v; s += d * d; } e[i] = Math.sqrt(s / 44); } return e; }
// calza la envolvente procesada con la perfecta alrededor de cada golpe
function corrimientos(y, ideal, tiempos, tempo) {
  const a = agudos(y), b = agudos(ideal), P = 44 / SR * 1000;
  return tiempos.map(t => { const c = Math.round(t / tempo * SR / 44); let m = -1, mo = 0; for (let o = -45; o <= 45; o++) { let s = 0, e = 0; for (let k = -8; k < 25; k++) { const v = a[c + k + o] || 0; s += v * (b[c + k] || 0); e += v * v; } s /= Math.sqrt(e + 1e-12); if (s > m) { m = s; mo = o; } } return mo * P * tempo; });
}
function contarGolpes(y) { const e = agudos(y), tope = [...e].sort((a, b) => a - b)[Math.floor(e.length * 0.98)]; let n = 0, u = -99; for (let i = 6; i < e.length; i++) { const antes = (e[i - 3] + e[i - 4] + e[i - 5]) / 3; if (e[i] > tope * 0.25 && e[i] > 2.2 * antes && i - u > 12) { n++; u = i; } } return n; }
function pureza(y, fs) { // energía fuera de los parciales / energía de los parciales
  const N = 32768; let den = 0, fu = 0;
  for (let at = N; at + N < y.length - N; at += N) { const p = pot(y, at, N); for (let k = 40; k < N / 2; k++) { const f = k * SR / N; if (fs.some(g => Math.abs(f - g) < 12)) den += p[k]; else fu += p[k]; } }
  return 10 * Math.log10(fu / den + 1e-14);
}
function vaiven(y) { const W = Math.round(SR * 0.05), v = []; for (let i = SR; i + W < y.length - SR; i += W) { let s = 0; for (let k = 0; k < W; k++) s += y[i + k] ** 2; v.push(10 * Math.log10(s / W + 1e-12)); } const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); }
const seno = (fs, amp) => { const x = new Float32Array(DUR * SR); fs.forEach((f, j) => { for (let i = 0; i < x.length; i++) x[i] += amp * Math.sin(2 * Math.PI * f * i / SR + j); }); return x; };

const F = (v, d, n) => (v >= 0 && d < 0 ? '' : '') + v.toFixed(Math.abs(d)).padStart(n);
console.log('caso'.padEnd(9) + '  cent    dur  golpe        desfase       ruido vaivén  alias dobles   bat   mús   voz  voz*     x');
for (const [semis, tempo] of CASOS) {
  const rho = Math.pow(2, semis / 12);
  const mono = (x, op) => proc([x], tempo, semis, op)[0];
  const cent = peor([110, 440, 2000].map(f => 1200 * Math.log2(tono(mono(seno([f], 0.5)), f * rho) / (f * rho))));
  const fs3 = [130.8, 196, 311.1, 466.2]; // partes sin relación simple, separadas
  const ac = mono(seno(fs3, 0.2)); const ruido = pureza(ac, fs3.map(f => f * rho));
  const pito = mono(seno([Math.min(20000, 14000)], 0.5));
  // sobre Nyquist nada debería quedar; si cabe, se cuenta lo que no es el pitido
  const fp = 14000 * rho, alias = fp > SR / 2 ? 10 * Math.log10(pito.reduce((s, v) => s + v * v, 0) / pito.length / 0.125 + 1e-14) : pureza(pito, [fp]);
  const sB = (x, t, r) => bateria(x, t, r, 0.6), sA = (x, t, r) => acorde(x, t, r, 0.25), sV = (x, t, r) => voz(x, t, r, 1.2, r), sVf = (x, t, r) => voz(x, t, r, 1.2, 1);
  const m0 = hacer(1, 1, sB, sA), mI = hacer(tempo, rho, sB, sA), mP = mono(m0);
  const v0 = hacer(1, 1, sV), vI = hacer(tempo, rho, sV), vP = mono(v0), vF = mono(v0, { voz: true }), vFI = hacer(tempo, rho, sVf);
  // mismo golpe (un clic, como una "t" o una "k") metido en la voz: ¿cae junto con el de la música?
  const clic = (x, t, r) => bateria(x, t, r, 0.25), vc = mono(hacer(1, 1, sV, clic), { voz: true }), vcI = hacer(tempo, rho, sVf, clic);
  const cm = corrimientos(mP, mI, GOLPES, tempo), cv = corrimientos(vc, vcI, GOLPES, tempo), dif = cm.map((c, i) => c - cv[i]);
  const bP = mono(hacer(1, 1, sB)), bI = hacer(tempo, rho, sB);
  const largo = []; for (let k = 0; k < 2; k++) { const x = new Float32Array(60 * SR); for (let i = 0; i < x.length; i++) x[i] = m0[i % m0.length] * (k ? 0.8 : 1); largo.push(x); }
  if (!hay('--rapido')) proc(largo, tempo, semis);
  const t0 = process.hrtime.bigint(); proc(largo, tempo, semis); const seg = Number(process.hrtime.bigint() - t0) / 1e9;
  const nI = contarGolpes(mI), nP = contarGolpes(mP);
  console.log((semis + '|' + tempo).padEnd(9) + F(cent, 1, 6) + F((mP.length - mI.length) / SR * 1000, 1, 7) +
    '  ' + (med(cm.map(Math.abs)).toFixed(1) + ' / ' + peor(cm).toFixed(1)).padEnd(12) + ' ' + (med(dif.map(Math.abs)).toFixed(1) + ' / ' + peor(dif).toFixed(1)).padEnd(12) +
    F(ruido, 1, 6) + F(vaiven(ac), 2, 7) + F(alias, 1, 7) + F(100 * (nP - nI) / nI, 0, 7) +
    F(distancia(bP, bI), 2, 6) + F(distancia(mP, mI), 2, 6) + F(distancia(vP, vI), 2, 6) + F(distancia(vF, vFI), 2, 6) + F(seg, 2, 6));
}

/* ---------- canciones de verdad ---------- */
// No hay respuesta perfecta, pero la envolvente de la canción estirada debe calzar
// con la original: se comparan trozos de 1 s y se busca el corrimiento.
if (hay('--real')) {
  const leer = f => { const b = execFileSync('ffmpeg', ['-v', 'error', '-ss', '40', '-t', '40', '-i', f, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  const env = (x, paso) => { const n = Math.floor(x.length / paso), e = new Float32Array(n); let p = 0; for (let i = 0; i < n; i++) { let s = 0; const a = Math.floor(i * paso), b = Math.floor((i + 1) * paso); for (let k = a; k < b; k++) { const d = x[k] - p; p = x[k]; s += d * d; } e[i] = Math.log(1e-3 + Math.sqrt(s / (b - a))); } const d = new Float32Array(n); for (let i = 3; i < n; i++) d[i] = Math.max(0, e[i] - e[i - 3]); return d; };
  for (const id of ['como-fue', 'i-will-survive', 'blues-a-dos-mujeres']) {
    const D = path.join(RAIZ, 'app/canta-media', id), pistas = [leer(D + '/vocals.m4a'), leer(D + '/music.m4a')];
    for (const [semis, tempo] of CASOS.slice(0, 1).concat(CASOS.filter(c => c[1] !== 1).slice(0, 2))) {
      const r = pistas.map((x, q) => {
        const y = proc([x], tempo, semis, { voz: q === 0 })[0], P = SR / 500, a = env(x, P), b = env(y, P / tempo), out = [];
        for (let i = 100; i + 600 < a.length; i += 250) { let m = 0, mo = null, act = 0; for (let k = 0; k < 500; k++) act += a[i + k] ** 2; if (act < 2) continue; for (let o = -25; o <= 25; o++) { let s = 0; for (let k = 0; k < 500; k++) s += a[i + k] * b[i + k + o]; if (s > m) { m = s; mo = o; } } out.push(mo * 2); }
        return med(out.map(Math.abs)) + ' / ' + peor(out);
      });
      console.log(id.padEnd(22), (semis + '|' + tempo).padEnd(8), 'corrimiento por segundo, ms (mediana / peor): voz', r[0], '  música', r[1]);
    }
  }
}
