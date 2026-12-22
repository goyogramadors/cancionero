/* Importa MIDI (.mid), partituras MusicXML (.musicxml/.xml/.mxl) y, donde se puede, fotos o PDF de partituras. */
{
  const PM = window.PM;
  const limpio = s => s.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Sin título';

  // Deja la canción lista: ordena, saca duplicados, parte en cero y asigna id
  function terminar(c) {
    c.notas = c.notas.filter(n => n.m >= 21 && n.m <= 108 && n.d > 0).sort((a, b) => a.t - b.t || a.m - b.m);
    if (!c.notas.length) throw new Error('El archivo no trae notas de piano.');
    const vistas = new Set();
    c.notas = c.notas.filter(n => { const k = n.m + '@' + n.t.toFixed(3); if (vistas.has(k)) return false; vistas.add(k); return true; });
    const t0 = c.notas[0].t;
    if (t0 > 4) { const q = t0 - 1; c.notas.forEach(n => n.t -= q); if (c.pulsos) c.pulsos = c.pulsos.map(p => ({ ...p, t: p.t - q })).filter(p => p.t >= 0); }
    c.notas.forEach(n => { n.t = +n.t.toFixed(4); n.d = +Math.max(.05, n.d).toFixed(4); });
    if (c.pulsos) c.pulsos = c.pulsos.map(p => ({ t: +p.t.toFixed(4), f: p.f }));
    c.id = 'imp_' + Date.now().toString(36);
    c.importada = true;
    return c;
  }

  // ---------- MIDI ----------
  PM.leerMidi = (ab, nombre) => {
    const d = new DataView(ab); let p = 0;
    const txt = n => { let s = ''; while (n--) s += String.fromCharCode(d.getUint8(p++)); return s; };
    const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = v << 7 | b & 127; } while (b & 128); return v; };
    if (txt(4) !== 'MThd') throw new Error('Ese archivo no es un MIDI válido.');
    const lh = d.getUint32(p), ntr = d.getUint16(p + 6), div = d.getUint16(p + 8);
    if (div & 0x8000) throw new Error('Ese MIDI usa tiempo SMPTE, que no está soportado.');
    p += 4 + lh;
    const tempos = [], compases = [], pistas = [];
    let fin = 0;
    for (let i = 0; i < ntr && p + 8 <= d.byteLength; i++) {
      const tipo = txt(4), largo = d.getUint32(p); p += 4;
      const tope = Math.min(p + largo, d.byteLength);
      if (tipo !== 'MTrk') { p = tope; continue; }
      let tick = 0, rs = 0; const abiertas = {}, notas = [];
      while (p < tope) {
        tick += vlq();
        let st = d.getUint8(p);
        if (st < 128) st = rs; else { p++; if (st < 0xf0) rs = st; }
        if (st === 0xff) {
          const ty = d.getUint8(p++), l = vlq();
          if (ty === 0x51) tempos.push({ tick, us: d.getUint8(p) << 16 | d.getUint8(p + 1) << 8 | d.getUint8(p + 2) });
          if (ty === 0x58) compases.push({ tick, n: d.getUint8(p), q: Math.pow(2, d.getUint8(p + 1)) });
          p += l;
        } else if (st === 0xf0 || st === 0xf7) p += vlq();
        else {
          const hi = st & 0xf0, ch = st & 15, a = d.getUint8(p++);
          const b = hi === 0xc0 || hi === 0xd0 ? 0 : d.getUint8(p++);
          if (hi === 0x90 && b > 0) { if (ch !== 9) (abiertas[ch * 128 + a] = abiertas[ch * 128 + a] || []).push(tick); }
          else if (hi === 0x80 || hi === 0x90) {
            const ini = (abiertas[ch * 128 + a] || []).shift();
            if (ini != null) notas.push({ m: a, a: ini, b: tick, ch });
          }
        }
        fin = Math.max(fin, tick);
      }
      p = tope;
      if (notas.length) pistas.push(notas);
    }
    if (!pistas.length) throw new Error('El MIDI no trae notas.');
    tempos.sort((a, b) => a.tick - b.tick);
    if (!tempos.length || tempos[0].tick > 0) tempos.unshift({ tick: 0, us: 500000 });
    let s = 0;
    tempos.forEach((x, i) => { if (i) s += (x.tick - tempos[i - 1].tick) / div * tempos[i - 1].us / 1e6; x.s = s; });
    const seg = tk => { let i = tempos.length - 1; while (i > 0 && tempos[i].tick > tk) i--; return tempos[i].s + (tk - tempos[i].tick) / div * tempos[i].us / 1e6; };
    // Manos: una pista por mano, un canal por mano, o por altura
    let grupos = pistas;
    if (pistas.length === 1) {
      const porCanal = {}; pistas[0].forEach(n => (porCanal[n.ch] = porCanal[n.ch] || []).push(n));
      if (Object.keys(porCanal).length === 2) grupos = Object.values(porCanal);
    }
    const media = g => g.reduce((q, n) => q + n.m, 0) / g.length;
    const notas = [];
    if (grupos.length === 2) {
      const [x, y] = grupos, der = media(x) >= media(y) ? x : y;
      grupos.forEach(g => g.forEach(n => notas.push({ m: n.m, t: seg(n.a), d: seg(n.b) - seg(n.a), h: g === der ? 'R' : 'L' })));
    } else grupos.forEach(g => g.forEach(n => notas.push({ m: n.m, t: seg(n.a), d: seg(n.b) - seg(n.a), h: n.m >= 60 ? 'R' : 'L' })));
    compases.sort((a, b) => a.tick - b.tick);
    if (!compases.length || compases[0].tick > 0) compases.unshift({ tick: 0, n: 4, q: 4 });
    const pulsos = [];
    for (let i = 0; i < compases.length && pulsos.length < 6000; i++) {
      const paso = div * 4 / compases[i].q, hasta = i + 1 < compases.length ? compases[i + 1].tick : fin;
      for (let tk = compases[i].tick, k = 0; tk < hasta && pulsos.length < 6000; tk += paso, k++) pulsos.push({ t: seg(tk), f: k % compases[i].n === 0 });
    }
    return terminar({ titulo: limpio(nombre), autor: 'MIDI importado', bpm: Math.round(6e7 / tempos[0].us), compas: compases[0].n, notas, pulsos });
  };

  // ---------- MusicXML ----------
  PM.leerMusicXML = (texto, nombre) => {
    const doc = new DOMParser().parseFromString(texto, 'application/xml');
    if (doc.querySelector('parsererror') || !doc.querySelector('score-partwise')) throw new Error('No pude leer esa partitura. Expórtala como MusicXML (score-partwise).');
    const num = (el, sel, def) => { const x = el.querySelector(sel); return x ? parseFloat(x.textContent) : def; };
    const partes = [...doc.querySelectorAll('score-partwise > part')];
    const varias = partes.length > 1;
    const comp = []; // por compás: {largo, notas:[{m,b,d,h,liga}], bpm, ini, fin, finales}
    let compas = 4;
    partes.slice(0, 2).forEach((parte, ip) => {
      let div = 1, compasQ = 4, trans = 0;
      [...parte.children].filter(x => x.tagName === 'measure').forEach((ms, i) => {
        const c = comp[i] = comp[i] || { largo: 0, notas: [], bpm: null };
        let b = 0, ultimo = 0, max = 0;
        for (const el of ms.children) {
          if (el.tagName === 'attributes') {
            div = num(el, 'divisions', div);
            const n = num(el, 'time > beats', 0), q = num(el, 'time > beat-type', 4);
            if (n) { compasQ = n * 4 / q; if (!i) compas = n; c.pulso = 4 / q; }
            trans = num(el, 'transpose > chromatic', trans);
          } else if (el.tagName === 'backup') b -= num(el, 'duration', 0) / div;
          else if (el.tagName === 'forward') b += num(el, 'duration', 0) / div;
          else if (el.tagName === 'direction' || el.tagName === 'sound') {
            const so = el.tagName === 'sound' ? el : el.querySelector('sound[tempo]');
            const v = so && parseFloat(so.getAttribute('tempo')) || num(el, 'metronome > per-minute', 0);
            if (v > 0 && c.bpm == null) c.bpm = v;
          } else if (el.tagName === 'barline') {
            const r = el.querySelector('repeat'), e = el.querySelector('ending');
            if (r && r.getAttribute('direction') === 'forward') c.ini = true;
            if (r && r.getAttribute('direction') === 'backward') c.fin = Math.max(2, parseInt(r.getAttribute('times')) || 2);
            if (e && e.getAttribute('type') === 'start') c.casilla = (e.getAttribute('number') || '1').split(/[ ,]+/).map(Number);
            if (e && /stop|discontinue/.test(e.getAttribute('type'))) c.casillaFin = true;
          } else if (el.tagName === 'note') {
            if (el.querySelector('grace')) continue;
            const dur = num(el, 'duration', 0) / div, acorde = !!el.querySelector('chord');
            const ini = acorde ? ultimo : b;
            const paso = el.querySelector('pitch > step');
            if (paso && !el.querySelector('cue')) {
              const m = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[paso.textContent.trim()] + num(el, 'pitch > alter', 0) + (num(el, 'pitch > octave', 4) + 1) * 12 + trans;
              const ties = [...el.querySelectorAll('tie')].map(t => t.getAttribute('type'));
              const pent = num(el, 'staff', 1);
              c.notas.push({ m, b: ini, d: dur, h: varias ? (ip ? 'L' : 'R') : (pent > 1 ? 'L' : 'R'), viene: ties.includes('stop') });
            }
            if (!acorde) { ultimo = b; b += dur; }
          }
          max = Math.max(max, b);
        }
        c.largo = Math.max(c.largo, max || compasQ);
      });
    });
    // Repeticiones con casillas
    const orden = []; let i = 0, desde = 0, vuelta = 1, pasos = 0, casilla = null;
    while (i < comp.length && pasos++ < 3000) {
      const c = comp[i];
      if (c.ini && desde !== i) { desde = i; vuelta = 1; }
      if (c.casilla) casilla = c.casilla;
      if (!casilla || casilla.includes(vuelta)) orden.push(i);
      const salta = casilla && !casilla.includes(vuelta);
      if (c.casillaFin) casilla = null;
      if (c.fin && !salta && vuelta < c.fin) { vuelta++; i = desde; casilla = null; continue; }
      if (c.fin && !salta) { desde = i + 1; vuelta = 1; }
      i++;
    }
    let bpm = (comp.find(c => c.bpm) || {}).bpm || 90, t = 0; const bpm0 = bpm, notas = [], pulsos = [];
    let pulso = 1; const viva = {};
    for (const k of orden) {
      const c = comp[k]; if (c.bpm) bpm = c.bpm; if (c.pulso) pulso = c.pulso;
      const q = 60 / bpm;
      for (let b = 0; b < c.largo - .01; b += pulso) pulsos.push({ t: t + b * q, f: b === 0 });
      c.notas.slice().sort((x, y) => x.b - y.b).forEach(n => {
        const ini = t + n.b * q, ant = viva[n.m];
        if (n.viene && ant && Math.abs(ant.t + ant.d - ini) < .06) { ant.d += n.d * q; return; }
        const nn = { m: n.m, t: ini, d: n.d * q, h: n.h }; viva[n.m] = nn; notas.push(nn);
      });
      t += c.largo * q;
    }
    notas.forEach(n => n.d *= .96);
    const tx = s => { const e = doc.querySelector(s); return e ? e.textContent.trim() : ''; };
    return terminar({ titulo: tx('work > work-title') || tx('movement-title') || limpio(nombre), autor: tx('identification > creator[type="composer"]') || 'Partitura importada', bpm: Math.round(bpm0), compas, notas, pulsos });
  };

  // .mxl es un zip: leo el directorio central y descomprimo con el navegador
  PM.leerMxl = async (ab, nombre) => {
    const d = new DataView(ab), u8 = new Uint8Array(ab), dec = new TextDecoder();
    let e = ab.byteLength - 22; while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('El .mxl está dañado.');
    const n = d.getUint16(e + 10, true); let p = d.getUint32(e + 16, true); const arch = {};
    for (let i = 0; i < n; i++) {
      const met = d.getUint16(p + 10, true), tam = d.getUint32(p + 20, true), ln = d.getUint16(p + 28, true), lx = d.getUint16(p + 30, true), lc = d.getUint16(p + 32, true), of = d.getUint32(p + 42, true);
      const nom = dec.decode(u8.subarray(p + 46, p + 46 + ln));
      const ini = of + 30 + d.getUint16(of + 26, true) + d.getUint16(of + 28, true);
      arch[nom] = { met, datos: u8.slice(ini, ini + tam) };
      p += 46 + ln + lx + lc;
    }
    const texto = async a => a.met === 0 ? dec.decode(a.datos) : new Response(new Blob([a.datos]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    let raiz = Object.keys(arch).find(k => /\.(musicxml|xml)$/i.test(k) && !/^META-INF/i.test(k));
    if (arch['META-INF/container.xml']) { const m = /full-path="([^"]+)"/.exec(await texto(arch['META-INF/container.xml'])); if (m && arch[m[1]]) raiz = m[1]; }
    if (!raiz) throw new Error('No encontré la partitura dentro del .mxl.');
    return PM.leerMusicXML(await texto(arch[raiz]), nombre);
  };

  // ---------- foto o PDF (sólo dentro de claude.ai, donde la página le puede pedir a Claude que la lea) ----------
  let lector = null;
  PM.lectorFotos = (async () => {
    try {
      if (!window.claude || !window.claude.use) return null;
      const s = await window.claude.use('sample');
      if (s && (await s.limits()).images) lector = s;
    } catch (e) {}
    return lector;
  })();
  async function achicar(bm) {
    const k = Math.min(1, 1900 / Math.max(bm.width, bm.height)), c = document.createElement('canvas');
    c.width = bm.width * k; c.height = bm.height * k;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bm, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(r, 'image/jpeg', .9));
  }
  async function paginasPdf(file) {
    const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
    if (!window.pdfjsLib) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = base + 'pdf.min.js'; s.onload = ok; s.onerror = () => no(new Error('No pude cargar el lector de PDF.')); document.head.appendChild(s); });
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
    const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise, r = [];
    for (let i = 1; i <= Math.min(4, pdf.numPages); i++) {
      const pg = await pdf.getPage(i), vp = pg.getViewport({ scale: 2 }), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height;
      await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      r.push(await achicar(c));
    }
    return r;
  }
  PM.leerFoto = async (file, avisar) => {
    await PM.lectorFotos;
    if (!lector) throw new Error('Leer fotos o PDF de partituras sólo funciona en la versión publicada en claude.ai. Aquí usa un MIDI o un MusicXML (MuseScore exporta los dos).');
    avisar('Leyendo la partitura. Puede tardar un minuto…');
    const imgs = /pdf$/i.test(file.type || file.name) ? await paginasPdf(file) : [await achicar(await createImageBitmap(file))];
    const j = await lector.json(`Transcribe esta partitura de piano (páginas en orden) a JSON. Responde sólo el JSON:
{"titulo":string,"autor":string,"bpm":number,"compas":number,"compases":[{"R":string,"L":string}]}
"compas" es el numerador; un elemento por compás, en orden, expandiendo las repeticiones. R es el pentagrama superior y L el inferior.
Cada mano es una lista separada por espacios de NOTA:DURACION, con la duración en negras (corchea 0.5, blanca 2, negra con puntillo 1.5). Nota en cifrado inglés con octava, Do central = C4, con las alteraciones de la armadura ya aplicadas (F#4, Bb3). Acordes con +: C4+E4+G4:2. Silencios R:1. Une las ligaduras de prolongación en una sola nota si caen en el mismo compás. Cada mano debe sumar el largo del compás. Si hay dos voces en un pentagrama, combínalas lo mejor posible. Si no es una partitura, responde {"error":"motivo breve"}.`, { images: imgs, modelTier: 'complex' });
    if (!j || j.error || !Array.isArray(j.compases)) throw new Error(j && j.error ? 'No pude leerla: ' + String(j.error).slice(0, 160) : 'No pude leer esa partitura.');
    const sano = s => String(s || '').split(/\s+/).filter(x => /^(R|[A-G][#b]?\d(\+[A-G][#b]?\d)*)(:\d*\.?\d+)?$/.test(x)).join(' ');
    // Cada compás se alinea a su largo, así un error de lectura no corre el resto de la pieza
    const suma = s => s.split(' ').filter(Boolean).reduce((q, x) => q + (parseFloat(x.split(':')[1]) || 1), 0);
    let R = '', L = '';
    for (const c of j.compases) {
      const r = sano(c.R), l = sano(c.L), n = Math.max(suma(r), suma(l)) || 4;
      const lleno = s => s + (n - suma(s) > .01 ? ` R:${(n - suma(s)).toFixed(3)}` : '') + ' | ';
      R += lleno(r); L += lleno(l);
    }
    const c = PM.cancionDeTexto({ id: 'x', titulo: String(j.titulo || limpio(file.name)).slice(0, 90), autor: String(j.autor || 'Leída de una partitura').slice(0, 60), bpm: Math.min(220, Math.max(30, Number(j.bpm) || 80)), compas: Number(j.compas) || 4, R, L });
    c.aprox = true;
    return terminar(c);
  };

  PM.importarArchivo = async (file, avisar = () => {}) => {
    const n = file.name.toLowerCase();
    if (/\.(mid|midi|kar)$/.test(n)) return PM.leerMidi(await file.arrayBuffer(), file.name);
    if (/\.mxl$/.test(n)) return PM.leerMxl(await file.arrayBuffer(), file.name);
    if (/\.(musicxml|xml)$/.test(n)) {
      const u = new Uint8Array(await file.arrayBuffer());
      return PM.leerMusicXML(new TextDecoder(u[0] === 0xff ? 'utf-16le' : u[0] === 0xfe ? 'utf-16be' : 'utf-8').decode(u), file.name);
    }
    if (/\.(png|jpe?g|webp|pdf)$/.test(n)) return PM.leerFoto(file, avisar);
    throw new Error('Formato no soportado. Usa .mid, .musicxml, .xml o .mxl.');
  };
}
