/* Levantamiento · datos: estado, guardado local y exportación a JSON.
 *
 * Cada pieza guarda sus puntos en el marco de la cámara de su sesión («ar», en planta).
 * Notas, cotas y muebles de la pieza también van en ese marco, así se mueven con ella. */
(function (LV) {
  'use strict';
  const CLAVE = 'levantamiento.v1';
  const geo = LV.geo;

  const DEF = { puerta: { antepecho: 0, alto: 2.0 }, ventana: { antepecho: 0.9, alto: 1.1 } };
  const ALTURA_SUPUESTA = 2.4;

  // Muebles y artefactos típicos, con su medida habitual en planta (ancho × fondo, m).
  const MUEBLES = {
    mueble:       { nombre: 'Mueble',         ancho: 1.00, fondo: 0.50 },
    mesa:         { nombre: 'Mesa',           ancho: 1.20, fondo: 0.80 },
    silla:        { nombre: 'Silla',          ancho: 0.45, fondo: 0.45 },
    sofa:         { nombre: 'Sofá',           ancho: 2.00, fondo: 0.90 },
    cama:         { nombre: 'Cama 2 plazas',  ancho: 1.50, fondo: 2.00 },
    cama1:        { nombre: 'Cama 1 plaza',   ancho: 0.90, fondo: 1.90 },
    closet:       { nombre: 'Clóset',         ancho: 1.20, fondo: 0.60 },
    wc:           { nombre: 'WC',             ancho: 0.40, fondo: 0.70 },
    lavamanos:    { nombre: 'Lavamanos',      ancho: 0.50, fondo: 0.40 },
    ducha:        { nombre: 'Ducha',          ancho: 0.80, fondo: 0.80 },
    tina:         { nombre: 'Tina',           ancho: 1.60, fondo: 0.70 },
    cocina:       { nombre: 'Cocina',         ancho: 0.60, fondo: 0.60 },
    lavaplatos:   { nombre: 'Lavaplatos',     ancho: 1.20, fondo: 0.60 },
    refrigerador: { nombre: 'Refrigerador',   ancho: 0.70, fondo: 0.70 },
    lavadora:     { nombre: 'Lavadora',       ancho: 0.60, fondo: 0.60 }
  };

  let estado = cargar();

  function nuevoEstado() { return { version: 1, nombre: 'Levantamiento', recintos: [] }; }

  function completar(rec) {   // datos guardados con una versión anterior
    rec.notas = rec.notas || [];
    rec.cotas = rec.cotas || [];
    rec.elementos = rec.elementos || [];
    rec.vanos = rec.vanos || [];
    return rec;
  }
  function cargar() {
    try {
      const s = JSON.parse(localStorage.getItem(CLAVE));
      if (s && Array.isArray(s.recintos)) { s.recintos.forEach(completar); return s; }
    } catch (e) { /* dato corrupto: se parte de cero */ }
    return nuevoEstado();
  }
  function guardar() {
    try { localStorage.setItem(CLAVE, JSON.stringify(estado)); } catch (e) { console.warn('No se pudo guardar', e); }
  }
  function reemplazar(nuevo) { nuevo.recintos.forEach(completar); estado = nuevo; guardar(); }
  function borrarTodo() { estado = nuevoEstado(); guardar(); }

  let contador = Date.now();
  const nuevoId = p => p + (contador++).toString(36);

  function agregarRecinto(r) {
    const n = estado.recintos.length + 1;
    const rec = completar(Object.assign({
      id: nuevoId('r'), nombre: 'Pieza ' + n, sesion: 's0', ar: [], medidas: [],
      rectos: true, altura: null, alturaOrigen: null
    }, r));
    if (rec.ar.length >= 3 && geo.area(rec.ar) < 0) {   // siempre antihorario
      const n = rec.ar.length, viejas = rec.medidas || [];
      rec.ar.reverse();
      // al invertir, el lado i nuevo es el lado (n-2-i) viejo
      rec.medidas = rec.ar.map((_, i) => viejas[(n - 2 - i + 2 * n) % n] || null);
    }
    rec.medidas = rec.ar.map((_, i) => rec.medidas[i] || null);
    estado.recintos.push(rec);
    guardar();
    return rec;
  }

  /* ----- Vista: vértices ajustados, girados y ubicados en planta ----- */

  // Ajuste en el marco de la cámara (con memoria: se pide muchas veces por dibujo).
  const memo = new Map();
  function ajustado(rec) {
    const extras = rec.cotas.filter(c => c.ai != null && c.bi != null && c.valor > 0).map(c => ({ i: c.ai, j: c.bi, valor: c.valor }));
    const clave = JSON.stringify([rec.ar, rec.medidas, rec.rectos, extras]);
    let r = memo.get(clave);
    if (!r) {
      r = geo.ajustar(rec.ar, rec.medidas, rec.rectos, extras);
      if (memo.size > 200) memo.clear();
      memo.set(clave, r);
    }
    return r.map(p => p.slice());
  }

  // Cada sesión de cámara tiene su propio marco: se gira para que el primer lado de su
  // primera pieza quede horizontal, y las sesiones se ponen una al lado de la otra.
  function colocacion() {
    const sesiones = [];
    for (const r of estado.recintos) if (!sesiones.includes(r.sesion)) sesiones.push(r.sesion);
    const out = {};
    let x = 0;
    for (const s of sesiones) {
      const recs = estado.recintos.filter(r => r.sesion === s);
      const p0 = ajustado(recs[0]);
      const ang = p0.length >= 2 ? -Math.atan2(p0[1][1] - p0[0][1], p0[1][0] - p0[0][0]) : 0;
      let minx = Infinity, maxx = -Infinity, miny = Infinity;
      for (const r of recs) for (const p of ajustado(r)) {
        const q = geo.rotar(p, ang);
        minx = Math.min(minx, q[0]); maxx = Math.max(maxx, q[0]); miny = Math.min(miny, q[1]);
      }
      out[s] = { ang, dx: x - minx, dy: -miny };
      x += (maxx - minx) + 1.5;
    }
    return out;
  }

  const r3 = v => (v == null ? null : Math.round(v * 1000) / 1000);
  // Punto del marco de la cámara → planta, y al revés.
  function aPlanta(rec, col, p) { const c = col[rec.sesion], q = geo.rotar(p, c.ang); return [q[0] + c.dx, q[1] + c.dy]; }
  function dePlanta(rec, col, q) { const c = col[rec.sesion]; return geo.rotar([q[0] - c.dx, q[1] - c.dy], -c.ang); }
  function enPlanta(rec, col) { return ajustado(rec).map(p => aPlanta(rec, col, p).map(r3)); }

  function posVano(pts, v) {
    const n = pts.length, a = pts[v.arista % n], b = pts[(v.arista + 1) % n];
    const L = geo.dist(a, b) || 1;
    const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const t0 = Math.max(0, Math.min(L, v.t)), t1 = Math.max(0, Math.min(L, v.t + v.ancho));
    return { p0: [a[0] + u[0] * t0, a[1] + u[1] * t0], p1: [a[0] + u[0] * t1, a[1] + u[1] * t1], largo: L };
  }

  // Extremos de una cota en planta: si apunta a un vértice, sigue al vértice ajustado.
  function extremosCota(rec, col, c, pts) {
    pts = pts || enPlanta(rec, col);
    const a = c.ai != null && pts[c.ai] ? pts[c.ai] : aPlanta(rec, col, c.a);
    const b = c.bi != null && pts[c.bi] ? pts[c.bi] : aPlanta(rec, col, c.b);
    return [a, b];
  }

  // Las 4 esquinas de un mueble en planta, y su giro en planta (grados).
  function mueblePlanta(rec, col, e) {
    const c = aPlanta(rec, col, e.c), ang = e.ang + col[rec.sesion].ang;
    const ux = [Math.cos(ang), Math.sin(ang)], uy = [-Math.sin(ang), Math.cos(ang)];
    const w = e.ancho / 2, f = e.fondo / 2;
    const esq = [[-w, -f], [w, -f], [w, f], [-w, f]].map(([x, y]) => [c[0] + ux[0] * x + uy[0] * y, c[1] + ux[1] * x + uy[1] * y]);
    return { centro: c, esquinas: esq, giro: ang * 180 / Math.PI };
  }

  // Medidas de huincha que no calzan con el plano ajustado (no se pueden cumplir todas a la vez).
  function conflictos(rec) {
    const pts = ajustado(rec), n = pts.length, out = [];
    rec.medidas.forEach((m, i) => {
      if (!m) return;
      const L = geo.dist(pts[i], pts[(i + 1) % n]);
      if (Math.abs(L - m) > 0.02) out.push({ que: 'lado ' + (i + 1), medida: m, plano: L });
    });
    rec.cotas.forEach((c, k) => {
      if (!c.valor || c.ai == null || c.bi == null) return;
      const L = geo.dist(pts[c.ai], pts[c.bi]);
      if (Math.abs(L - c.valor) > 0.02) out.push({ que: 'cota ' + (k + 1), medida: c.valor, plano: L });
    });
    return out;
  }

  /* ----- Exportación ----- */
  function exportar() {
    const col = colocacion();
    const sesiones = [...new Set(estado.recintos.map(r => r.sesion))];
    const supuestos = [];
    const recintos = estado.recintos.map(rec => {
      const pts = enPlanta(rec, col);      // ya en sentido antihorario (se normaliza al crear)
      const n = pts.length;
      const aristas = pts.map((p, i) => ({
        desde: i, hasta: (i + 1) % n,
        largo: r3(geo.dist(p, pts[(i + 1) % n])),
        largo_camara: r3(geo.dist(rec.ar[i], rec.ar[(i + 1) % n])),
        largo_huincha: rec.medidas[i] || null
      }));
      const vanos = rec.vanos.map(v => {
        const pv = posVano(pts, v);
        return {
          tipo: v.tipo, arista: v.arista, desde: r3(Math.max(0, v.t)), ancho: r3(v.ancho),
          antepecho: r3(v.antepecho), alto: r3(v.alto),
          inicio: pv.p0.map(r3), fin: pv.p1.map(r3)
        };
      });
      const notas = rec.notas.map(t => ({ texto: t.texto, punto: aPlanta(rec, col, t.p).map(r3) }));
      const cotas = rec.cotas.map(c => {
        const [a, b] = extremosCota(rec, col, c, pts);
        return {
          desde: a.map(r3), hasta: b.map(r3), largo: r3(geo.dist(a, b)), largo_huincha: c.valor || null,
          vertices: c.ai != null && c.bi != null ? [c.ai, c.bi] : null, texto: c.texto || ''
        };
      });
      const elementos = rec.elementos.map(e => {
        const m = mueblePlanta(rec, col, e);
        return {
          tipo: e.tipo, nombre: e.nombre || (MUEBLES[e.tipo] || MUEBLES.mueble).nombre,
          centro: m.centro.map(r3), ancho: r3(e.ancho), fondo: r3(e.fondo), giro: r3(m.giro),
          esquinas: m.esquinas.map(p => p.map(r3))
        };
      });
      if (rec.altura == null) supuestos.push(`${rec.nombre}: altura de ${ALTURA_SUPUESTA} m, no medida`);
      const rect = geo.comoRectangulo(pts);
      return {
        id: rec.id,
        nombre: rec.nombre,
        sesion: sesiones.indexOf(rec.sesion) + 1,
        altura: r3(rec.altura ?? ALTURA_SUPUESTA),
        altura_origen: rec.altura == null ? 'supuesto' : (rec.alturaOrigen || 'camara'),
        angulos_rectos: !!rec.rectos,
        area: r3(Math.abs(geo.area(pts))),
        vertices: pts,
        aristas,
        rectangulo: rect && { x: r3(rect.x), y: r3(rect.y), ancho: r3(rect.ancho), fondo: r3(rect.fondo) },
        vanos, notas, cotas, elementos
      };
    });
    if (sesiones.length > 1) supuestos.push(`Hay ${sesiones.length} sesiones: las piezas de sesiones distintas quedan una al lado de la otra, no en su posición real.`);
    return {
      formato: 'levantamiento',
      version: 1,
      unidad: 'm',
      ejes: 'planta: x a la derecha, y hacia arriba; vértices en sentido antihorario; la arista i va del vértice i al i+1',
      creado: new Date().toISOString(),
      origen: 'Levantamiento (prototipo): cámara del celular con ARCore o huincha, corregido con medidas de huincha',
      nombre: estado.nombre,
      recintos,
      supuestos,
      nota: 'Levantamiento para dibujar, no certificado. Las medidas de huincha mandan sobre las de la cámara.'
    };
  }

  // Importa un JSON exportado por esta misma app (vuelve a dejarlo editable, ya en planta).
  function importar(obj) {
    if (!obj || obj.formato !== 'levantamiento' || !Array.isArray(obj.recintos)) throw new Error('No es un JSON de Levantamiento');
    const nuevo = nuevoEstado();
    nuevo.nombre = obj.nombre || 'Levantamiento';
    for (const r of obj.recintos) {
      if (!Array.isArray(r.vertices) || r.vertices.length < 3) continue;
      const vert = r.vertices.map(p => [+p[0], +p[1]]);
      nuevo.recintos.push({
        id: r.id || nuevoId('r'), nombre: r.nombre || 'Pieza', sesion: 's' + (r.sesion || 1),
        ar: vert,
        medidas: vert.map((_, i) => (r.aristas && r.aristas[i] && r.aristas[i].largo_huincha) || null),
        rectos: !!r.angulos_rectos,
        altura: r.altura_origen === 'supuesto' ? null : r.altura,
        alturaOrigen: r.altura_origen === 'supuesto' ? null : r.altura_origen,
        vanos: (r.vanos || []).map(v => ({ tipo: v.tipo, arista: v.arista, t: v.desde, ancho: v.ancho, antepecho: v.antepecho, alto: v.alto })),
        notas: (r.notas || []).map(t => ({ id: nuevoId('n'), texto: t.texto || '', p: t.punto })),
        cotas: (r.cotas || []).map(c => ({
          id: nuevoId('c'), a: c.desde, b: c.hasta, valor: c.largo_huincha || null, texto: c.texto || '',
          ai: c.vertices ? c.vertices[0] : null, bi: c.vertices ? c.vertices[1] : null
        })),
        elementos: (r.elementos || []).map(e => ({
          id: nuevoId('e'), tipo: e.tipo || 'mueble', nombre: e.nombre, c: e.centro, ancho: e.ancho, fondo: e.fondo,
          ang: (e.giro || 0) * Math.PI / 180
        }))
      });
    }
    reemplazar(nuevo);
  }

  function ejemplo() {
    // Un living de 4,20 × 3,60 m visto por la cámara con errores de unos cm, con puerta, ventana,
    // un sofá, una mesa y una nota; y un baño al lado con WC y lavamanos.
    const e = nuevoEstado();
    e.nombre = 'Ejemplo';
    e.recintos.push({
      id: 'r-ej1', nombre: 'Living', sesion: 's1', rectos: true,
      ar: [[0.02, -0.01], [4.17, 0.05], [4.23, 3.63], [-0.03, 3.57]],
      medidas: [4.20, 3.60, null, null], altura: 2.43, alturaOrigen: 'camara',
      vanos: [{ tipo: 'puerta', arista: 0, t: 0.35, ancho: 0.9, antepecho: 0, alto: 2.0 },
              { tipo: 'ventana', arista: 2, t: 1.1, ancho: 1.8, antepecho: 0.9, alto: 1.1 }],
      notas: [{ id: 'n-ej1', texto: 'Enchufe doble', p: [4.1, 1.8] }],
      cotas: [{ id: 'c-ej1', ai: 0, bi: 2, a: [0, 0], b: [4.2, 3.6], valor: null, texto: 'diagonal' }],
      elementos: [{ id: 'e-ej1', tipo: 'sofa', c: [2.1, 3.1], ancho: 2.0, fondo: 0.9, ang: 0 },
                  { id: 'e-ej2', tipo: 'mesa', c: [2.1, 1.6], ancho: 1.2, fondo: 0.8, ang: 0 }]
    });
    e.recintos.push({
      id: 'r-ej2', nombre: 'Baño', sesion: 's1', rectos: true,
      ar: [[4.32, 0.04], [6.08, 0.02], [6.12, 2.13], [4.35, 2.15]],
      medidas: [null, null, null, null], altura: null, alturaOrigen: null,
      vanos: [{ tipo: 'puerta', arista: 3, t: 0.6, ancho: 0.7, antepecho: 0, alto: 2.0 }],
      notas: [], cotas: [],
      elementos: [{ id: 'e-ej3', tipo: 'wc', c: [5.75, 1.7], ancho: 0.4, fondo: 0.7, ang: -Math.PI / 2 },
                  { id: 'e-ej4', tipo: 'lavamanos', c: [5.2, 0.3], ancho: 0.5, fondo: 0.4, ang: 0 }]
    });
    reemplazar(e);
  }

  LV.datos = {
    get estado() { return estado; }, guardar, borrarTodo, agregarRecinto, ajustado, colocacion,
    aPlanta, dePlanta, enPlanta, posVano, extremosCota, mueblePlanta, exportar, importar, ejemplo,
    DEF, MUEBLES, ALTURA_SUPUESTA, nuevoId, conflictos
  };
})(window.LV);
