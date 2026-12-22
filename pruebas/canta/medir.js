#!/usr/bin/env node
/* ============================================================
   Banco de pruebas de la captación de voz de Canta.

     node pruebas/canta/medir.js [--base <dir con canta-pitch*.js>] [--json salida.json] [--solo texto] [--otras] [--eco [--aec3 python]] [--respaldo]

   Corre el código REAL (el AudioWorklet y el estabilizador de
   canta-pitch.js) fuera del navegador, sobre voces con tono conocido:
   - sintéticas: el tono exacto se sabe porque lo fabricamos acá;
   - reales: las pistas de voz de app/canta-media/, contra la curva pyin
     de su canta.json (referencia buena, no perfecta). Necesita ffmpeg.

   Columnas (todo sobre lo que ve el usuario, o sea ya estabilizado):
     acierto  % de cuadros con voz a menos de 50 centésimas del tono real
     octava   % de cuadros con voz corridos en una octava (o dos)
     perdida  % de cuadros con voz en que no se mostró nada
     falsa    % de cuadros SIN voz (tras 0,3 s de silencio: la retención breve es a
              propósito) en que se mostró una nota
     cent     error típico (mediana) en centésimas
     tiembla  movimiento cuadro a cuadro del trazo en centésimas (p90)
     atraso   ms entre que cantas y que el tono aparece (el que mejor calza)
     CPU      ms de cálculo por segundo de audio
   --eco: solo parlante, con más variantes (retardo, distorsión, estéreo, audífonos).
     Con --aec3 <python> suma los casos que pasan por la cancelación de eco de Chrome:
     'navegador' = el detector recibe solo eso; '+crudo' = además el micrófono sin procesar.
   --respaldo mide el camino sin AudioWorklet (ScriptProcessor de 2048).
   No se publica en la app ni va al service worker.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { execFileSync } = require('child_process');

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const RAIZ = path.join(__dirname, '..', '..');
const BASE = path.resolve(arg('--base', path.join(RAIZ, 'app/tools/canta')));
const SOLO = arg('--solo', '');
const AEC3 = arg('--aec3', '');
const RESPALDO = process.argv.includes('--respaldo');
const MEDIA = path.join(RAIZ, 'app/canta-media');

/* ---------- azar repetible ---------- */
function azar(semilla) {
  let s = semilla >>> 0;
  const u = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { u, n: () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u()) };
}

/* ---------- código real ---------- */
// El worklet recibe bloques de 128. 'ref' es opcional (segunda entrada: lo que
// la app está tocando), por si el worklet la sabe usar.
function correrWorklet(x, sr, ref, crudo) {
  if (RESPALDO) return correrRespaldo(x, sr);
  const salida = [];
  const mundo = {
    sampleRate: sr, currentTime: 0, currentFrame: 0, console, Math, Float32Array, Float64Array, Int32Array,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: m => salida.push(Object.assign({}, m, { llega: mundo.currentTime + 128 / sr })), onmessage: null }; } },
    registerProcessor: (n, c) => { mundo.Clase = c; }
  };
  mundo.globalThis = mundo; mundo.self = mundo;
  vm.runInNewContext(fs.readFileSync(path.join(BASE, 'canta-pitch-worklet.js'), 'utf8'), mundo);
  const p = new mundo.Clase({ processorOptions: {} });
  const t0 = process.hrtime.bigint();
  for (let i = 0; i + 128 <= x.length; i += 128) {
    mundo.currentFrame = i; mundo.currentTime = i / sr;
    const ins = [[x.subarray(i, i + 128)]];
    ins.push(ref ? [ref.subarray(i, i + 128)] : [], crudo ? [crudo.subarray(i, i + 128)] : []);
    p.process(ins, [[new Float32Array(128)]], {});
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { cuadros: salida, cpu: ms / (x.length / sr) };
}
// Sin AudioWorklet: el mismo análisis en la página, en tandas de 2048. 'llega'
// es el final de la tanda: ahí recién se ve lo que venía adentro.
function correrRespaldo(x, sr) {
  const an = new (cargarPagina()._Analyzer)(sr), salida = []; let fin = 0;
  an.onFrame = f => salida.push(Object.assign({}, f, { llega: fin }));
  const t0 = process.hrtime.bigint();
  for (let i = 0; i + 2048 <= x.length; i += 2048) { fin = (i + 2048) / sr; an.feed(x.subarray(i, i + 2048), fin); }
  return { cuadros: salida, cpu: Number(process.hrtime.bigint() - t0) / 1e6 / (x.length / sr) };
}
function cargarPagina() {
  const w = { SB: {} };
  const mundo = { window: w, SB: w.SB, navigator: {}, console, Math, setInterval, clearInterval, Float32Array, Float64Array };
  vm.runInNewContext(fs.readFileSync(path.join(BASE, 'canta-pitch.js'), 'utf8'), mundo);
  return w.SB.cantaPitch;
}
const estabilizar = cuadros => cargarPagina()._probar(cuadros);

/* ---------- voces sintéticas ---------- */
const hz = m => 440 * Math.pow(2, (m - 69) / 12);
// notas: [{m,d,sil}] — tono con ataque desde abajo, vibrato y consonante opcional
function cantar(sr, notas, o) {
  o = Object.assign({ vib: 0.35, vibHz: 5.5, soplo: 0.01, nivel: 0.12, inclina: 1.1, formantes: [[650, 90], [1150, 110], [2700, 170]], semilla: 7, consonante: true }, o);
  const R = azar(o.semilla);
  const dur = notas.reduce((a, n) => a + n.d + (n.sil || 0), 0) + 0.8;
  const N = Math.floor(dur * sr), x = new Float32Array(N), f0 = new Float32Array(N);
  let t0 = o.t0 == null ? 0.4 : o.t0, fase = R.u(), previa = null, deriva = 0;
  for (const n of notas) {
    const a = Math.floor(t0 * sr), b = Math.min(N, Math.floor((t0 + n.d) * sr));
    for (let i = a; i < b; i++) {
      const t = (i - a) / sr, T = (b - a) / sr;
      deriva = deriva * 0.9995 + R.n() * 0.0008;
      let m = n.m + deriva + o.vib * Math.min(1, t / 0.35) * Math.sin(2 * Math.PI * o.vibHz * t);
      const desde = n.liga && previa != null ? previa : n.m - 0.8;    // ligado o "scoop"
      m += (desde - n.m) * Math.exp(-t / 0.03);
      const f = hz(m); fase += f / sr;
      let s = 0;
      for (let h = 1; h * f < Math.min(5000, sr / 2); h++) {
        let g = Math.pow(h, -o.inclina);
        let F = 0.08; for (const [fc, bw] of o.formantes) F += 1 / (1 + Math.pow((h * f - fc) / bw, 2));
        s += g * F * Math.sin(2 * Math.PI * h * fase);
      }
      const env = Math.min(1, t / 0.04) * Math.min(1, (T - t) / 0.06);
      x[i] = env * s;
      if (env > 0.25) f0[i] = f;
    }
    if (o.consonante && n.sil) for (let i = Math.max(0, a - Math.floor(0.05 * sr)); i < a; i++) x[i] += 0.12 * R.n();
    previa = n.m; t0 += n.d + (n.sil || 0);
  }
  let e = 0, c = 0; for (let i = 0; i < N; i++) if (f0[i]) { e += x[i] * x[i]; c++; }
  const g = o.nivel / Math.sqrt(e / c);
  for (let i = 0; i < N; i++) x[i] = x[i] * g + (o.soplo ? (f0[i] ? o.soplo : 0) * R.n() : 0) + 0.0004 * R.n();
  return { x, sr, ref: t => { const i = Math.round(t * sr); return i >= 0 && i < N ? f0[i] : 0; } };
}
const escala = (raiz, d, sil) => [0, 2, 4, 5, 7, 9, 11, 12, 7, 0].map(k => ({ m: raiz + k, d: d || 0.7, sil: sil == null ? 0.15 : sil }));
function ruido(v, rel, semilla) {               // ruido rosado a 'rel' dB bajo la voz
  const R = azar(semilla || 3); let b0 = 0, b1 = 0, b2 = 0, e = 0; const n = new Float32Array(v.x.length);
  for (let i = 0; i < n.length; i++) { const w = R.n(); b0 = 0.99765 * b0 + w * 0.0990460; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; n[i] = b0 + b1 + b2 + w * 0.1848; e += n[i] * n[i]; }
  return sumar(v, n, rel);
}
function rmsVoz(v) { let e = 0, c = 0; for (let i = 0; i < v.x.length; i += 7) if (v.ref(i / v.sr)) { e += v.x[i] * v.x[i]; c++; } return Math.sqrt(e / Math.max(1, c)); }
function sumar(v, n, rel) {
  let e = 0; for (let i = 0; i < n.length; i++) e += n[i] * n[i];
  const g = rmsVoz(v) * Math.pow(10, -rel / 20) / Math.sqrt(e / n.length + 1e-12), x = new Float32Array(v.x.length);
  for (let i = 0; i < x.length; i++) x[i] = v.x[i] + g * (n[i] || 0);
  return Object.assign({}, v, { x });
}
function paso(v, fc) {                          // micrófono de teléfono: sin graves
  let x = v.x; for (let k = 0; k < 2; k++) { const a = Math.exp(-2 * Math.PI * fc / v.sr), y = new Float32Array(x.length); let p = 0, q = 0; for (let i = 0; i < x.length; i++) { q = a * (q + x[i] - p); p = x[i]; y[i] = q; } x = y; }
  return Object.assign({}, v, { x });
}
// impulso de una sala con retardo: convolución dispersa (ecos al azar que se apagan)
function sala(x, sr, seg, retardo, semilla, directo) {
  const R = azar(semilla), y = new Float32Array(x.length), n = 260, d0 = Math.round(retardo * sr);
  const taps = directo ? [[d0, 1]] : [];
  for (let k = 0; k < n; k++) { const t = 0.002 + R.u() * seg; taps.push([d0 + Math.round(t * sr), (R.u() < 0.5 ? -1 : 1) * 0.16 * Math.exp(-4.5 * t / seg)]); }
  for (const [d, g] of taps) for (let i = d; i < x.length; i++) y[i] += g * x[i - d];
  return y;
}

/* ---------- voces reales ---------- */
function decodificar(archivo, sr, desde, dur, canales) {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(desde), '-t', String(dur), '-i', archivo, '-ac', String(canales || 1), '-ar', String(sr), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - b.length % 4));
}
function real(id, desde, dur, sr) {
  const dir = path.join(MEDIA, id), j = JSON.parse(fs.readFileSync(path.join(dir, 'canta.json'), 'utf8'));
  const x = decodificar(path.join(dir, j.files.vocals), sr, desde, dur), dt = j.f0.dt, V = j.f0.v;
  // solo se exige donde la referencia es estable (dos cuadros vecinos de acuerdo);
  // -1 = dudoso, no se cuenta ni a favor ni en contra
  const ref = t => {
    const k = (t + desde) / dt, i = Math.round(k), a = V[i - 1], b = V[i], c = V[i + 1];
    if (!a && !b && !c && !V[i - 2] && !V[i + 2]) return 0;
    if (!(a > 0 && b > 0 && c > 0) || Math.abs(a - b) > 1 || Math.abs(c - b) > 1) return -1;
    const i0 = Math.floor(k); return hz(V[i0] + (V[i0 + 1] - V[i0]) * (k - i0));
  };
  return { x, sr, ref, j, dir, desde, dur };
}
function conParlante(v, rel, retardo) {         // la app suena por parlante y el mic la oye
  const m = decodificar(path.join(v.dir, v.j.files.music), v.sr, v.desde, v.dur);
  const n = new Float32Array(v.x.length); n.set(m.subarray(0, n.length));
  return Object.assign(sumar(v, sala(n, v.sr, 0.25, retardo, 5, true), rel), { tocando: n });
}

/* ---------- parlante de verdad (--eco) ----------
   Suena lo mismo que en la app (voz guía a 0,6 + música) y canta otra persona:
   una voz sintética que sigue las notas de la canción con su propio pulso, o la
   misma pista deformada en tiempo y tono ("otra toma"). Nunca la guía tal cual:
   sería idéntica a la referencia, y eso no pasa con nadie de carne y hueso. */
function karaoke(id, desde, o) {
  o = Object.assign({ rel: 3, retardo: 0.18, corre: 0, quien: 'sint' }, o);
  const sr = 48000, dur = 45, r = real(id, desde, dur, sr), N = r.x.length, R = azar(31);
  const mus = decodificar(path.join(r.dir, r.j.files.music), sr, desde, dur), toca = new Float32Array(N);
  for (let i = 0; i < N; i++) toca[i] = 0.6 * r.x[i] + (mus[i] || 0);
  let v;
  if (o.quien === 'toma') {                     // atraso que va y viene: hasta ±30 centésimas de desafinación
    const D = t => 0.09 + 0.009 * Math.sin(2 * Math.PI * 0.31 * t) + 0.02 * Math.sin(2 * Math.PI * 0.07 * t), x = new Float32Array(N);
    for (let i = 0; i < N; i++) { const p = i - D(i / sr) * sr, k = Math.floor(p); if (k >= 0) x[i] = r.x[k] + (r.x[k + 1] - r.x[k]) * (p - k); }
    v = { x, sr, ref: t => r.ref(t - D(t)) };
  } else {
    const ns = r.j.notes.filter(n => n.s >= desde + 0.5 && n.e < desde + dur - 1), notas = []; let fin = 0, t0 = 0;
    ns.forEach((n, i) => {
      const s = Math.max(fin, n.s - desde + 0.04 * R.n()), e = Math.max(s + 0.08, n.e - desde + 0.03 * R.n());
      if (i) notas[i - 1].sil = s - fin; else t0 = s;
      notas.push({ m: n.m + o.corre + 0.15 * R.n(), d: e - s }); fin = e;
    });
    const c = cantar(sr, notas, { t0, semilla: 77 }); const x = new Float32Array(N); x.set(c.x.subarray(0, N));
    v = { x, sr, ref: c.ref };
  }
  let par = toca;                               // lo que de verdad sale por el parlante
  if (o.distorsion) { par = new Float32Array(N); for (let i = 0; i < N; i++) { const z = toca[i] * 3; par[i] = Math.tanh(z + 0.25 * z * z) / 3; } }
  if (o.deriva) { const y = new Float32Array(N); for (let i = 0; i < N; i++) { const p = i * (1 - o.deriva), k = Math.floor(p); y[i] = par[k] + ((par[k + 1] || 0) - par[k]) * (p - k); } par = y; }
  let eco = sala(par, sr, 0.25, o.retardo, 5, true);
  if (o.estereo) {                              // cada parlante por su camino; la referencia es la mezcla
    const lr = decodificar(path.join(r.dir, r.j.files.music), sr, desde, dur, 2), L = new Float32Array(N), D = new Float32Array(N);
    for (let i = 0; i < N; i++) { L[i] = 0.3 * r.x[i] + 0.5 * (lr[2 * i] || 0); D[i] = 0.3 * r.x[i] + 0.5 * (lr[2 * i + 1] || 0); }
    eco = sala(L, sr, 0.25, o.retardo, 5, true); const d = sala(D, sr, 0.25, o.retardo + 0.0006, 21, true);
    for (let i = 0; i < N; i++) eco[i] += d[i];
  }
  if (o.salto) { const b = sala(par, sr, 0.25, o.retardo + o.salto, 8, true); eco.set(b.subarray(N >> 1), N >> 1); }
  let e = 0; for (let i = 0; i < N; i++) e += eco[i] * eco[i];
  const g = o.sinEco ? 0 : rmsVoz(v) * Math.pow(10, -o.rel / 20) / Math.sqrt(e / N), voz = v.x, x = new Float32Array(N), RR = azar(4);
  if (o.callado) { voz.fill(0); v.ref = () => 0; }
  for (let i = 0; i < N; i++) { eco[i] *= g; x[i] = voz[i] + eco[i] + 0.0004 * RR.n(); }
  return Object.assign(v, { x: o.navegador ? aec3(x, toca) : x, tocando: toca, crudo: o.navegador === 2 ? x : null });
}
// La cancelación de eco del navegador, la verdadera: el AEC3 de WebRTC que trae
// Chrome, vía el paquete 'livekit' de Python (pip install livekit numpy en un venv).
function aec3(mic, toca) {
  const d = fs.mkdtempSync(path.join(require('os').tmpdir(), 'canta-aec3-')), f = n => path.join(d, n);
  try {
    for (const [n, x] of [['m', mic], ['r', toca]]) fs.writeFileSync(f(n), Buffer.from(x.buffer));
    execFileSync(AEC3, ['-c', `
import sys, numpy as np
from livekit import rtc
a = rtc.apm.AudioProcessingModule(echo_cancellation=True, noise_suppression=False, high_pass_filter=True, auto_gain_control=False)
m, r = np.fromfile(sys.argv[1], 'f4'), np.fromfile(sys.argv[2], 'f4'); o = np.zeros_like(m)
q = lambda z: bytearray(np.clip(z * 32767, -32767, 32767).astype('i2').tobytes())
for i in range(0, len(m) - 479, 480):
    a.process_reverse_stream(rtc.AudioFrame(q(r[i:i+480]), 48000, 1, 480))
    a.set_stream_delay_ms(180)
    g = rtc.AudioFrame(q(m[i:i+480]), 48000, 1, 480); a.process_stream(g)
    o[i:i+480] = np.frombuffer(g.data, 'i2') / 32767
o.tofile(sys.argv[3])`, f('m'), f('r'), f('o')]);
    const b = fs.readFileSync(f('o')); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
}

/* ---------- medición ---------- */
function medir(v) {
  const { cuadros, cpu } = correrWorklet(v.x, v.sr, v.tocando, v.crudo);
  const est = estabilizar(cuadros);
  const cent = (m, f) => 100 * (m - (69 + 12 * Math.log2(f / 440)));
  // atraso: contra el momento en que el dato LLEGA, no contra su marca de tiempo
  const puntaje = L => { let ok = 0, n = 0; est.forEach((e, i) => { const f = v.ref(cuadros[i].llega - L); if (f > 0) { n++; if (e.midi != null && Math.abs(cent(e.midi, f)) < 50) ok++; } }); return ok / Math.max(1, n); };
  let L = 0, mejor = -1; for (let l = 0; l <= 0.25; l += 0.005) { const s = puntaje(l); if (s > mejor + 1e-9) { mejor = s; L = l; } }
  let n = 0, ok = 0, oct = 0, per = 0, sil = 0, fal = 0; const err = [], mov = []; let ant = null;
  est.forEach((e, i) => {
    const f = v.ref(cuadros[i].llega - L);
    if (f < 0) { ant = null; return; }
    if (!f) { ant = null; const t = cuadros[i].llega - L; for (let a = 0.05; a <= 0.3; a += 0.05) if (v.ref(t - a)) return; sil++; if (e.midi != null) fal++; ant = null; return; }
    n++;
    if (e.midi == null) { per++; ant = null; return; }
    const c = cent(e.midi, f), k = Math.round(c / 1200);
    if (Math.abs(c) < 50) { ok++; err.push(Math.abs(c)); } else if (k && Math.abs(c - 1200 * k) < 100) oct++;
    if (ant != null) mov.push(Math.abs(e.midi - ant) * 100); ant = e.midi;
  });
  const q = (a, p) => a.length ? a.sort((x, y) => x - y)[Math.floor(p * (a.length - 1))] : NaN, pc = (a, b) => b ? 100 * a / b : 0;
  return { acierto: pc(ok, n), octava: pc(oct, n), perdida: pc(per, n), falsa: pc(fal, sil), cent: q(err, 0.5), tiembla: q(mov, 0.9), atraso: L * 1000, CPU: cpu };
}

/* ---------- casos ---------- */
// Los vocalizos no sirven acá: su pista de voz viene vacía (todo está en music).
// --otras usa canciones que NO se deben mirar al ajustar umbrales: es el control
// de que una mejora no quedó calzada a las cuatro de siempre.
const OTRAS = process.argv.includes('--otras');
const IDS = fs.readdirSync(MEDIA).filter(n => fs.existsSync(path.join(MEDIA, n, 'canta.json')));
const buscar = p => IDS.find(n => n.startsWith(p));
const REALES = (OTRAS
  ? [['continentales', 40], ['turista', 60], ['suspicious-minds', 60], ['rie-chinito', 60], ['algo-contigo', 60], ['blues-a-dos', 50]]
  : [['como-fue', 40], ['alfonsina-y-el-mar', 60], ['i-will-survive', 40], ['al-lado-del-camino', 60], ['toy-story', 25], ['la-despedida', 50]])
  .map(([p, d]) => [buscar(p), d]).filter(x => x[0]);
const ECO = process.argv.includes('--eco');
const casos = ECO ? REALES.slice(0, 2).reduce((a, [id, d]) => a.concat([
  ['unísono', {}], ['tercera abajo', { corre: -4 }], ['otra toma', { quien: 'toma' }], ['otra toma, parlante bajo', { quien: 'toma', rel: 12 }],
  ['parlante más fuerte que tú', { rel: -3 }], ['parlante mucho más fuerte', { corre: -4, rel: -9 }], ['tercera abajo, retardo salta', { corre: -4, salto: 0.05 }], ['tercera abajo, distorsión', { corre: -4, distorsion: true }],
  ['tercera abajo, relojes 100 ppm', { corre: -4, deriva: 1e-4 }],
  ['tercera abajo, estéreo', { corre: -4, estereo: true }],
  ['navegador: tercera abajo', { corre: -4, navegador: 1 }], ['navegador: otra toma', { quien: 'toma', navegador: 1 }], ['navegador: tú más bajo', { corre: -4, rel: -3, navegador: 1 }],
  ['+crudo: tercera abajo', { corre: -4, navegador: 2 }], ['+crudo: otra toma', { quien: 'toma', navegador: 2 }], ['+crudo: tú más bajo', { corre: -4, rel: -3, navegador: 2 }],
  ['audífonos: unísono', { sinEco: true }], ['audífonos: otra toma', { quien: 'toma', sinEco: true }],
  ['callado', { callado: true }], ['callado, distorsión', { callado: true, distorsion: true }], ['navegador: callado', { callado: true, navegador: 1 }], ['+crudo: callado', { callado: true, navegador: 2 }]
].filter(c => AEC3 || !c[1].navegador).map(([n, o]) => [id.slice(0, 4) + ' ' + n, () => karaoke(id, d, o)])), []) : [
  ['limpia 48k', () => cantar(48000, escala(57))],
  ['limpia 44.1k', () => cantar(44100, escala(57))],
  ['nota larga con vibrato', () => cantar(48000, [{ m: 60, d: 5, sil: 0.3 }, { m: 55, d: 5 }], { vib: 0.5 })],
  ['grave (bajo) mic teléfono', () => paso(cantar(48000, escala(40, 0.7)), 220)],
  ['aguda (soprano)', () => cantar(48000, escala(74, 0.6))],
  ['rápida ligada', () => cantar(48000, [0, 2, 4, 5, 7, 5, 4, 2, 0, 4, 7, 12, 7, 4, 0].map(k => ({ m: 57 + k, d: 0.18, liga: true })), { vib: 0 })],
  ['soplada', () => cantar(48000, escala(62), { soplo: 0.05, inclina: 1.6 })],
  ['despacito (volumen bajo)', () => cantar(48000, escala(60), { nivel: 0.012, soplo: 0.001 })],
  ['ruido pieza 15 dB', () => ruido(cantar(48000, escala(57)), 15)],
  ['ruido fuerte 6 dB', () => ruido(cantar(48000, escala(57)), 6)],
  ['agudos silbantes (s, platillos)', () => { const v = cantar(48000, escala(57)), R = azar(11), n = new Float32Array(v.x.length); let p = 0; for (let i = 0; i < n.length; i++) { const w = R.n(); n[i] = w - p; p = w; } return sumar(v, n, 6); }],
  ['pieza con eco', () => { const v = cantar(48000, escala(57)); return Object.assign({}, v, { x: sala(v.x, 48000, 0.4, 0, 9, true) }); }],
  ...REALES.map(([id, d]) => ['real: ' + id, () => real(id, d, 45, 48000)]),
  ...REALES.slice(0, 4).map(([id, d]) => ['parlante 10 dB: ' + id, () => conParlante(real(id, d, 45, 48000), 10, 0.06)]),
  ...REALES.slice(0, 2).map(([id, d]) => ['parlante 3 dB: ' + id, () => conParlante(real(id, d, 45, 48000), 3, 0.06)]),
  // nadie canta: todo lo que se muestre es la app escuchándose a sí misma
  ...REALES.slice(0, 2).map(([id, d]) => ['callado: ' + id, () => { const v = conParlante(real(id, d, 45, 48000), 10, 0.06), x = new Float32Array(v.x.length); const y = real(id, d, 45, 48000).x; for (let i = 0; i < x.length; i++) x[i] = v.x[i] - y[i]; return Object.assign({}, v, { x, ref: () => 0 }); }])
];

const F = { acierto: 1, octava: 1, perdida: 1, falsa: 1, cent: 1, tiembla: 1, atraso: 0, CPU: 1 }, res = {};
if (RESPALDO && !process.env.CANTA_UNO) {       // el núcleo está copiado en dos archivos: que siga igual
  const nucleo = a => (/--- núcleo[^]*--- fin del núcleo/.exec(fs.readFileSync(path.join(BASE, a), 'utf8')) || [''])[0].replace(/^ +/gm, '');
  if (nucleo('canta-pitch-worklet.js') !== nucleo('canta-pitch.js')) { console.error('OJO: el núcleo del detector difiere entre canta-pitch-worklet.js y canta-pitch.js'); process.exitCode = 1; }
}
if (!process.env.CANTA_UNO) console.log('caso'.padEnd(36) + Object.keys(F).map(k => k.padStart(9)).join(''));
if (!process.env.CANTA_UNO) {                   // cada caso en su proceso, varios a la vez
  const { spawn } = require('child_process'), os = require('os');
  const cola = casos.map(c => c[0]).filter(n => n.includes(SOLO)), listos = {};
  const uno = async () => { let n; while ((n = cola.shift())) await new Promise(r => {
    const h = spawn(process.execPath, [__filename, '--base', BASE].concat(OTRAS ? ['--otras'] : [], ECO ? ['--eco'] : [], RESPALDO ? ['--respaldo'] : [], AEC3 ? ['--aec3', AEC3] : []), { env: Object.assign({}, process.env, { CANTA_UNO: n }), stdio: ['ignore', 'pipe', 'inherit'] });
    let s = ''; h.stdout.on('data', d => s += d); h.on('close', () => { try { listos[n] = JSON.parse(s, (k, z) => z === null ? NaN : z); } catch (e) { console.error('falló: ' + n); process.exitCode = 1; } r(); }); }); };
  Promise.all(Array.from({ length: Math.max(1, Math.min(4, os.cpus().length)) }, uno)).then(() => {
    for (const [n] of casos) if (listos[n]) fila(n, res[n] = listos[n]);
    const V = Object.values(res), media = {}; for (const k in F) { const a = V.map(r => r[k]).filter(z => !isNaN(z)); media[k] = a.reduce((p, z) => p + z, 0) / a.length; }
    fila('PROMEDIO', media);
    if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(res, null, 1));
  });
} else process.stdout.write(JSON.stringify(medir(casos.find(c => c[0] === process.env.CANTA_UNO)[1]())));
function fila(n, r) { console.log(n.slice(0, 35).padEnd(36) + Object.keys(F).map(k => r[k].toFixed(F[k]).padStart(9)).join('')); }
