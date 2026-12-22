#!/usr/bin/env node
/* ============================================================
   Banco de pruebas del PUNTAJE de Canta (hermano de medir.js, que mide el tono).

     node pruebas/canta/puntaje.js [--base <dir con canta.js y canta-pitch.js>] [--tempo 1]

   Corre el código REAL de canta.js (onPitchSample, notas, racha) y el
   estabilizador de canta-pitch.js, con un reloj de mentira y cantantes de
   mentira: cada uno canta la melodía de varias canciones de una manera
   conocida. Sirve para ver que el orden de los puntajes tenga sentido y que
   callarse o cantar al azar no premie.

   Cada celda: puntaje como % del máximo sin racha · % de notas verdes.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const RAIZ = path.join(__dirname, '..', '..'), PROPIA = path.join(RAIZ, 'app/tools/canta');
const BASE = path.resolve(arg('--base', PROPIA));
const TEMPO = +arg('--tempo', 1), LAT = 0.1;

function azar(s) { s >>>= 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ---------- la app, sin navegador ---------- */
function montar(notas, nivel, octavaLibre) {
  const reloj = { t: 0, pos0: 0, on: true, dur: 1e9 };
  const elem = { textContent: '' };
  const w = { SB: { registry: { register() {} }, music: { NOTES: [] }, ui: {} } };
  w.SB.cantaEngine = {
    ctx: () => ({ get currentTime() { return reloj.t; }, state: 'running' }),
    position: () => reloj.pos0 + reloj.t * TEMPO, tempo: () => TEMPO, semis: () => 0,
    playing: () => reloj.on, duration: () => reloj.dur, pause() {}
  };
  const mundo = { window: w, SB: w.SB, console, Math, setInterval, clearInterval, setTimeout, clearTimeout, performance: { now: () => reloj.t * 1000 },
    localStorage: { getItem: () => null, setItem() {} }, document: {}, navigator: {} };
  vm.createContext(mundo);
  vm.runInContext(fs.readFileSync(path.join(BASE, 'canta-pitch.js'), 'utf8'), mundo);
  // se asoma al estado interno sin que canta.js tenga que exponerlo
  const src = fs.readFileSync(path.join(BASE, 'canta.js'), 'utf8'), marca = /\n  SB\.canta = \{/;
  if (!marca.test(src)) throw new Error('no encontré dónde asomarme en canta.js');
  vm.runInContext(src.replace(marca, '\n  SB._p = { S: S, muestra: onPitchSample, cerrar: finalizeUpTo, vivo: typeof cerrarNotas === "function" ? cerrarNotas : finalizeUpTo, puntual: typeof Puntual === "function" && Puntual, reset: resetRunFrom, cfg: loadCfg };$&'), mundo);
  const p = w.SB._p, S = p.S;
  S.cfg = p.cfg(); S.cfg.nivel = nivel; S.cfg.octaveFree = octavaLibre !== false; S.cfg.latency = LAT;
  if (p.puntual) S.puntual = p.puntual();
  S.screen = 'play'; S.micMode = 'mic'; S.pkg = { id: 'x' };
  S.els = { score: elem, streak: elem, best: elem };
  S.notes = notas.map(n => ({ s: n.s, e: n.e, m: n.m, segs: [], hitT: 0, totT: 0, done: false, green: false, scored: false, pts: 0 }));
  return { reloj, p, S, estab: w.SB.cantaPitch._probar };
}

/* ---------- cantantes ----------
   Cada uno dice qué nota suena (midi o null) en el instante t de la canción,
   contando lo que él oye. 'n' es la nota de ese momento, 'k' su número. */
const CANTANTES = {
  'perfecto':                 () => ({ m: (t, n) => n && n.m }),
  'voz real (scoop+vibrato)': () => ({ m: (t, n, k, prev) => n && n.m + deslizar(t, n, prev, 0.05) + 0.4 * Math.sin(2 * Math.PI * 5.5 * t) }),
  'scoop lento (-2 st, 120ms)': () => ({ m: (t, n) => n && n.m - 2 * Math.exp(-(t - n.s) / 0.12) }),
  'vibrato ancho (±0,8)':     () => ({ m: (t, n) => n && n.m + 0.8 * Math.sin(2 * Math.PI * 5.5 * t) }),
  'octava abajo':             () => ({ m: (t, n) => n && n.m - 12 }),
  'dobla octavas (rango 12)': (ns) => { const c = ns.map(n => n.m).sort((a, b) => a - b)[ns.length >> 1]; return { m: (t, n) => { if (!n) return null; let m = n.m; while (m > c + 6) m -= 12; while (m < c - 6) m += 12; return m; } }; },
  'atrasado 80 ms':           () => ({ corre: 0.08, m: (t, n) => n && n.m }),
  'suelta antes (70 %)':      () => ({ m: (t, n) => n && t < n.s + 0.7 * (n.e - n.s) ? n.m : null }),
  'desafinado 60 cent':       () => ({ m: (t, n) => n && n.m + 0.6 }),
  'desafinado 120 cent':      () => ({ m: (t, n) => n && n.m + 1.2 }),
  'tritono arriba':           () => ({ m: (t, n) => n && n.m + 6 }),
  'canta 1 de cada 2 notas':  () => ({ m: (t, n, k) => n && k % 2 === 0 ? n.m : null }),
  'una sola nota siempre':    (ns) => { const c = ns.map(n => n.m).sort((a, b) => a - b)[ns.length >> 1]; return { m: () => c }; },
  'notas al azar':            (ns, u) => { const m = ns.map(() => ns[0].m - 8 + 16 * u()); return { m: (t, n, k) => n && m[k] }; },
  'sirena':                   (ns) => ({ m: t => ns[0].m + 8 * Math.sin(2 * Math.PI * t / 3) }),
  'habla (sin tono fijo)':    (ns, u) => { const f = [u(), u(), u()]; return { m: t => (t * 4 + f[0]) % 1 < 0.65 ? ns[0].m - 5 + 3 * Math.sin(t * 5.1 + 6 * f[1]) + 2 * Math.sin(t * 13.7 + 6 * f[2]) : null }; },
  'callado':                  () => ({ m: () => null })
};
function deslizar(t, n, prev, tau) {      // llega ligado desde la nota anterior, o desde abajo
  const desde = prev && n.s - prev.e < 0.05 ? Math.max(-4, Math.min(4, prev.m - n.m)) : -1;
  return desde * Math.exp(-(t - n.s) / tau);
}

/* ---------- una pasada ---------- */
const HOP = 256 * 3 / 48000;
// atasco: cada 'cada' s el hilo principal se queda pegado 'dura' s
function pasar(notas, quien, nivel, o) {
  o = o || {};
  const app = montar(notas, nivel, o.octavaLibre), u = azar(17), C = CANTANTES[quien](notas, u);
  const ini = notas[0].s - 1, fin = notas[notas.length - 1].e + 1.5;
  app.reloj.pos0 = ini;
  // el tono que entra: lo que se cantó LAT segundos (reales) antes, menos lo que ya demora el estabilizador
  const crudos = []; let k = 0;
  const N = Math.ceil((fin - ini) / TEMPO / HOP);
  for (let i = 1; i <= N; i++) {
    const t = i * HOP, tc = ini + (t - (LAT - 0.03) - (C.corre || 0)) * TEMPO;
    while (k < notas.length - 1 && notas[k].e <= tc) k++;
    const n = tc >= notas[k].s && tc < notas[k].e ? notas[k] : null;
    let m = C.m(tc, n, k, notas[k - 1]); if (m == null || !isFinite(m)) m = null;
    m = m == null || (!n && m === 0) ? null : m;
    const f0 = m == null ? 0 : 440 * Math.pow(2, (m + 0.06 * (u() - 0.5) - 69) / 12);
    crudos.push({ t, f0, clarity: f0 ? 0.9 : 0.1, rms: f0 ? 0.08 : 0.001 });
  }
  const est = app.estab(crudos);
  let prox = 0;
  const dibuja = () => app.p.vivo(ini + app.reloj.t * TEMPO - LAT * (app.p.puntual ? TEMPO : 1));
  est.forEach((e, i) => {
    let llega = crudos[i].t + 0.008;
    if (o.atasco) { const f = llega % o.atasco.cada; if (f < o.atasco.dura) llega += o.atasco.dura - f; }
    app.reloj.t = Math.max(app.reloj.t, llega);
    if (app.reloj.t >= prox) { prox = app.reloj.t + 1 / 60; dibuja(); }
    app.p.muestra(e, crudos[i]);
  });
  app.reloj.t += 3; app.p.cerrar(Infinity);
  const max = notas.reduce((a, n) => a + (n.e - n.s) * 100, 0);
  // sin racha: el puntaje de verdad la incluye, pero acá taparía el porcentaje
  let racha = 0, limpio = 0;
  app.S.notes.forEach(n => { if (!n.scored) return; limpio += n.pts / (1 + 0.1 * Math.min(racha, 10)); racha = n.green ? racha + 1 : 0; });
  return { pts: 100 * limpio / max, verdes: 100 * app.S.notes.filter(n => n.green).length / notas.length, puntaje: app.S.score, app };
}

/* ---------- melodías ---------- */
const MEDIA = path.join(RAIZ, 'app/canta-media');
const sint = (d, sil) => { const o = []; let t = 1; for (let r = 0; r < 4; r++) for (const k of [0, 2, 4, 5, 7, 9, 11, 12, 7, 4]) { o.push({ s: t, e: t + d, m: 57 + k }); t += d + sil; } return o; };
const cancion = p => { const id = fs.readdirSync(MEDIA).find(n => n.startsWith(p)); return JSON.parse(fs.readFileSync(path.join(MEDIA, id, 'canta.json'), 'utf8')).notes.slice(0, 200); };
const MELODIAS = { 'escala 0,7 s': sint(0.7, 0.15), 'corta 0,2 s': sint(0.2, 0), 'muy corta 0,1 s': sint(0.1, 0.05), 'larga 2 s': sint(2, 0.4), 'como-fue': cancion('como-fue'), 'al-lado': cancion('al-lado'), 'i-will': cancion('i-will') };

module.exports = { montar, pasar, MELODIAS, CANTANTES };
if (require.main === module) {
  for (const nivel of ['recreativo', 'avanzado', 'estricto']) {
    console.log('\n' + nivel.toUpperCase().padEnd(28) + Object.keys(MELODIAS).map(k => k.padStart(16)).join(''));
    for (const q of Object.keys(CANTANTES)) console.log(q.padEnd(28) + Object.keys(MELODIAS).map(k => { const r = pasar(MELODIAS[k], q, nivel); return (r.pts.toFixed(0) + ' · ' + r.verdes.toFixed(0)).padStart(16); }).join(''));
  }
}
