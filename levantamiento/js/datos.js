/* Levantamiento · datos: estado, guardado local y exportación a JSON. */
(function (LV) {
  'use strict';
  const CLAVE = 'levantamiento.v1';
  const geo = LV.geo;

  const DEF = { puerta: { antepecho: 0, alto: 2.0 }, ventana: { antepecho: 0.9, alto: 1.1 } };
  const ALTURA_SUPUESTA = 2.4;

  let estado = cargar();

  function nuevoEstado() { return { version: 1, nombre: 'Levantamiento', recintos: [] }; }

  function cargar() {
    try {
      const s = JSON.parse(localStorage.getItem(CLAVE));
      if (s && Array.isArray(s.recintos)) return s;
    } catch (e) { /* dato corrupto: se parte de cero */ }
    return nuevoEstado();
  }
  function guardar() {
    try { localStorage.setItem(CLAVE, JSON.stringify(estado)); } catch (e) { console.warn('No se pudo guardar', e); }
  }
  function reemplazar(nuevo) { estado = nuevo; guardar(); }
  function borrarTodo() { estado = nuevoEstado(); guardar(); }

  let contador = Date.now();
  const nuevoId = p => p + (contador++).toString(36);

  function agregarRecinto(r) {
    const n = estado.recintos.length + 1;
    const rec = Object.assign({
      id: nuevoId('r'), nombre: 'Pieza ' + n, sesion: 's0', ar: [], medidas: [],
      rectos: true, altura: null, alturaOrigen: null, vanos: []
    }, r);
    if (rec.ar.length >= 3 && geo.area(rec.ar) < 0) {   // siempre antihorario
      rec.ar.reverse();
      rec.medidas = [];
    }
    rec.medidas = rec.ar.map((_, i) => rec.medidas[i] || null);
    estado.recintos.push(rec);
    guardar();
    return rec;
  }

  /* ----- Vista: vértices ajustados, girados y ubicados en planta ----- */

  // Ajuste en el marco de la cámara.
  function ajustado(rec) { return geo.ajustar(rec.ar, rec.medidas, rec.rectos); }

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

  function enPlanta(rec, col) {
    const c = col[rec.sesion];
    const r6 = v => Math.round(v * 1000) / 1000;
    return ajustado(rec).map(p => {
      const q = geo.rotar(p, c.ang);
      return [r6(q[0] + c.dx), r6(q[1] + c.dy)];
    });
  }

  function posVano(pts, v) {
    const n = pts.length, a = pts[v.arista % n], b = pts[(v.arista + 1) % n];
    const L = geo.dist(a, b) || 1;
    const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const t0 = Math.max(0, Math.min(L, v.t)), t1 = Math.max(0, Math.min(L, v.t + v.ancho));
    return { p0: [a[0] + u[0] * t0, a[1] + u[1] * t0], p1: [a[0] + u[0] * t1, a[1] + u[1] * t1], largo: L };
  }

  /* ----- Exportación ----- */
  function exportar() {
    const col = colocacion();
    const sesiones = [...new Set(estado.recintos.map(r => r.sesion))];
    const r3 = v => (v == null ? null : Math.round(v * 1000) / 1000);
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
      const ptsO = pts;
      if (rec.altura == null) supuestos.push(`${rec.nombre}: altura de ${ALTURA_SUPUESTA} m, no medida`);
      const rect = geo.comoRectangulo(ptsO);
      return {
        id: rec.id,
        nombre: rec.nombre,
        sesion: sesiones.indexOf(rec.sesion) + 1,
        altura: r3(rec.altura ?? ALTURA_SUPUESTA),
        altura_origen: rec.altura == null ? 'supuesto' : (rec.alturaOrigen || 'camara'),
        angulos_rectos: !!rec.rectos,
        area: r3(Math.abs(geo.area(ptsO))),
        vertices: ptsO,
        aristas,
        rectangulo: rect && { x: r3(rect.x), y: r3(rect.y), ancho: r3(rect.ancho), fondo: r3(rect.fondo) },
        vanos
      };
    });
    if (sesiones.length > 1) supuestos.push(`Hay ${sesiones.length} sesiones de cámara: las piezas de sesiones distintas quedan una al lado de la otra, no en su posición real.`);
    return {
      formato: 'levantamiento',
      version: 1,
      unidad: 'm',
      ejes: 'planta: x a la derecha, y hacia arriba; vértices en sentido antihorario; la arista i va del vértice i al i+1',
      creado: new Date().toISOString(),
      origen: 'Levantamiento (prototipo): cámara del celular con ARCore, corregido con medidas de huincha',
      nombre: estado.nombre,
      recintos,
      supuestos,
      nota: 'Levantamiento para dibujar, no certificado. Las medidas de huincha mandan sobre las de la cámara.'
    };
  }

  // Importa un JSON exportado por esta misma app (vuelve a dejarlo editable).
  function importar(obj) {
    if (!obj || obj.formato !== 'levantamiento' || !Array.isArray(obj.recintos)) throw new Error('No es un JSON de Levantamiento');
    const nuevo = nuevoEstado();
    nuevo.nombre = obj.nombre || 'Levantamiento';
    for (const r of obj.recintos) {
      nuevo.recintos.push({
        id: r.id || nuevoId('r'), nombre: r.nombre, sesion: 's' + (r.sesion || 1),
        ar: r.vertices.map(p => p.slice()),
        medidas: r.aristas.map(a => a.largo_huincha || null),
        rectos: !!r.angulos_rectos,
        altura: r.altura_origen === 'supuesto' ? null : r.altura,
        alturaOrigen: r.altura_origen === 'supuesto' ? null : r.altura_origen,
        vanos: (r.vanos || []).map(v => ({ tipo: v.tipo, arista: v.arista, t: v.desde, ancho: v.ancho, antepecho: v.antepecho, alto: v.alto }))
      });
    }
    reemplazar(nuevo);
  }

  function ejemplo() {
    // Un living de 4,20 × 3,60 m medido "a mano alzada" por la cámara (con errores de unos cm),
    // con una puerta y una ventana, y un baño al lado sin cerrar el ángulo.
    const e = nuevoEstado();
    e.nombre = 'Ejemplo';
    e.recintos.push({
      id: 'r-ej1', nombre: 'Living', sesion: 's1', rectos: true,
      ar: [[0.02, -0.01], [4.17, 0.05], [4.23, 3.63], [-0.03, 3.57]],
      medidas: [4.20, 3.60, null, null], altura: 2.43, alturaOrigen: 'camara',
      vanos: [{ tipo: 'puerta', arista: 0, t: 0.35, ancho: 0.9, antepecho: 0, alto: 2.0 },
              { tipo: 'ventana', arista: 2, t: 1.1, ancho: 1.8, antepecho: 0.9, alto: 1.1 }]
    });
    e.recintos.push({
      id: 'r-ej2', nombre: 'Baño', sesion: 's1', rectos: true,
      ar: [[4.32, 0.04], [6.08, 0.02], [6.12, 2.13], [4.35, 2.15]],
      medidas: [null, null, null, null], altura: null, alturaOrigen: null,
      vanos: [{ tipo: 'puerta', arista: 3, t: 0.6, ancho: 0.7, antepecho: 0, alto: 2.0 }]
    });
    reemplazar(e);
  }

  LV.datos = {
    get estado() { return estado; }, guardar, borrarTodo, agregarRecinto, ajustado, colocacion,
    enPlanta, posVano, exportar, importar, ejemplo, DEF, ALTURA_SUPUESTA, nuevoId
  };
})(window.LV);
