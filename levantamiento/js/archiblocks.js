/* Levantamiento · traductor a una escena de Archiblocks (.json, formato versión 28).
 *
 * Formato y reglas según la guía de la sesión Archiblocks Automodelador (26-12-2026), leída del
 * código de crearcodex/projectbook:
 *  - recintos (`rooms`) por la cara interior: el polígono tal cual;
 *  - muros (`walls`) por su EJE: un lado sin vecino es muro exterior, corrido medio espesor hacia afuera;
 *    dos lados enfrentados de piezas distintas, a menos de 40 cm, son un tabique en la línea media,
 *    con el espesor medido;
 *  - vanos (`openings`) dentro de su muro, con `t` (0 a 1) = posición del CENTRO entre `a` y `b`;
 *  - `phase: 'existente'` en todo: es un levantamiento.
 * Los muebles, notas y cotas no tienen pieza en Archiblocks: quedan sólo en el levantamiento. */
(function (LV) {
  'use strict';
  const geo = LV.geo;
  const EXT = 0.15;            // espesor supuesto del muro exterior (no se ve desde adentro)
  const TABIQUE_MAX = 0.75;    // dos lados enfrentados a menos de esto son un tabique (adobe y albañilería gruesa)
  const TABIQUE_MIN = 0.08;    // espesor mínimo: lados que se tocan o se pasan por error de medida
  const COLORES = ['#dbeafe', '#dcfce7', '#fef3c7', '#fce7f3', '#e0e7ff', '#ccfbf1', '#fee2e2', '#ede9fe'];

  const P = p => ({ x: +p[0].toFixed(4), y: +p[1].toFixed(4) });
  const sum = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const resta = (a, b) => [a[0] - b[0], a[1] - b[1]];

  function cruceLineas(p1, d1, p2, d2) {
    const den = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(den) < 0.05) return null;   // casi paralelas
    const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den;
    return sum(p1, d1, t);
  }
  function centroide(p) {
    let cx = 0, cy = 0, s = 0;
    p.forEach((a, i) => { const b = p[(i + 1) % p.length], k = a[0] * b[1] - b[0] * a[1]; s += k; cx += (a[0] + b[0]) * k; cy += (a[1] + b[1]) * k; });
    return s ? P([cx / (3 * s), cy / (3 * s)]) : P(p[0]);
  }

  function convertir(lev) {
    const nivel = 'nivel-1';
    const recs = lev.recintos.filter(r => r.vertices && r.vertices.length >= 3);
    const supuestos = [`Muros exteriores de ${Math.round(EXT * 100)} cm de espesor (supuesto: no se ve desde adentro).`];

    // 1. Lados de todas las piezas
    const lados = [];
    recs.forEach((r, ri) => {
      const v = r.vertices, n = v.length;
      for (let i = 0; i < n; i++) {
        const a = v[i], b = v[(i + 1) % n], L = geo.dist(a, b);
        if (L < 1e-6) continue;
        const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
        lados.push({ ri, i, a, b, L, u, n: [u[1], -u[0]], tramos: [], h: r.altura });
      }
    });
    const ladoDe = (ri, i) => lados.find(l => l.ri === ri && l.i === i);

    // 2. Tabiques: lados antiparalelos, enfrentados, de piezas distintas
    const walls = [];
    let nt = 0, nm = 0;
    for (let x = 0; x < lados.length; x++) for (let y = x + 1; y < lados.length; y++) {
      const A = lados[x], B = lados[y];
      if (A.ri === B.ri || dot(A.u, B.u) > -0.996) continue;
      const d0 = dot(resta(B.a, A.a), A.n);
      if (d0 < -0.10 || d0 > TABIQUE_MAX + 0.1) continue;
      const s1 = dot(resta(B.a, A.a), A.u), s2 = dot(resta(B.b, A.a), A.u);
      const lo = Math.max(0, Math.min(s1, s2)), hi = Math.min(A.L, Math.max(s1, s2));
      if (hi - lo < 0.10) continue;
      // separación medida al medio del tramo compartido (los lados pueden no ser del todo paralelos)
      const pm = sum(A.a, A.u, (lo + hi) / 2);
      const pB = sum(B.a, B.u, dot(resta(pm, B.a), B.u));
      const d = dot(resta(pB, pm), A.n);
      if (d < -0.05 || d > TABIQUE_MAX) continue;
      const esp = Math.max(TABIQUE_MIN, d);
      const pa = sum(A.a, A.u, lo), pb = sum(A.a, A.u, hi);
      // si el tabique llega a una esquina exterior, se prolonga hasta el eje del muro exterior
      const ea = lo < 0.06 ? -EXT / 2 : 0, eb = A.L - hi < 0.06 ? EXT / 2 : 0;
      const w = {
        id: 't-' + (++nt), kind: 'tabique',
        a: P(sum(sum(pa, A.u, ea), A.n, d / 2)), b: P(sum(sum(pb, A.u, eb), A.n, d / 2)),
        thickness: +esp.toFixed(3), height: +Math.max(A.h, B.h).toFixed(3), baseZ: 0, levelId: nivel,
        openings: [], phase: 'existente'
      };
      walls.push(w);
      A.tramos.push({ lo, hi, w, izquierda: true, esp });
      // en B, el mismo tramo medido desde B.a
      const tb1 = dot(resta(pa, B.a), B.u), tb2 = dot(resta(pb, B.a), B.u);
      B.tramos.push({ lo: Math.max(0, Math.min(tb1, tb2)), hi: Math.min(B.L, Math.max(tb1, tb2)), w, izquierda: false, esp });
    }

    // 3. Muros exteriores: lo que queda de cada lado sin vecino, corrido medio espesor hacia afuera
    const m = EXT / 2;
    function libres(l) {
      const ocup = l.tramos.map(t => [t.lo, t.hi]).sort((p, q) => p[0] - q[0]);
      const out = []; let s = 0;
      for (const [lo, hi] of ocup) { if (lo - s > 0.05) out.push([s, lo]); s = Math.max(s, hi); }
      if (l.L - s > 0.05) out.push([s, l.L]);
      return out;
    }
    lados.forEach(l => { l.libres = libres(l); });
    for (const l of lados) {
      const nv = recs[l.ri].vertices.length;
      const prev = ladoDe(l.ri, (l.i - 1 + nv) % nv), next = ladoDe(l.ri, (l.i + 1) % nv);
      for (const [s0, s1] of l.libres) {
        let a = sum(sum(l.a, l.u, s0), l.n, m), b = sum(sum(l.a, l.u, s1), l.n, m);
        // En una esquina libre por los dos lados, los ejes se juntan en el mismo punto. Si al otro
        // lado de la esquina hay un tabique, el muro se alarga medio espesor para tapar la junta.
        const TOL = 0.06;
        if (s0 < TOL) {
          const c = prev && prev.libres.length && prev.L - prev.libres[prev.libres.length - 1][1] < TOL
            ? cruceLineas(sum(prev.a, prev.n, m), prev.u, sum(l.a, l.n, m), l.u) : null;
          // al otro lado de la esquina hay un tabique: llegar hasta su eje
          const t = prev && prev.tramos.find(x => !x.exterior && prev.L - x.hi < TOL);
          a = c || sum(sum(l.a, l.n, m), l.u, -Math.max(m, t ? t.esp / 2 + 0.01 : m));
        }
        if (l.L - s1 < TOL) {
          const c = next && next.libres.length && next.libres[0][0] < TOL
            ? cruceLineas(sum(l.a, l.n, m), l.u, sum(next.a, next.n, m), next.u) : null;
          const t = next && next.tramos.find(x => !x.exterior && x.lo < TOL);
          b = c || sum(sum(sum(l.a, l.u, l.L), l.n, m), l.u, Math.max(m, t ? t.esp / 2 + 0.01 : m));
        }
        const w = {
          id: 'm-' + (++nm), kind: 'muro', a: P(a), b: P(b), thickness: EXT,
          height: +(l.h || 2.4).toFixed(3), baseZ: 0, levelId: nivel, openings: [], phase: 'existente'
        };
        walls.push(w);
        l.tramos.push({ lo: s0, hi: s1, w, izquierda: true, exterior: true });
      }
    }

    // 4. Vanos: el centro medido, proyectado al eje de su muro
    let nv = 0, repetidos = 0;
    recs.forEach((r, ri) => (r.vanos || []).forEach(v => {
      const l = ladoDe(ri, v.arista); if (!l) return;
      const sc = v.desde + v.ancho / 2;
      const tramo = l.tramos.find(t => sc >= t.lo - 0.02 && sc <= t.hi + 0.02);
      if (!tramo) return;
      const w = tramo.w, wa = [w.a.x, w.a.y], wb = [w.b.x, w.b.y], d = resta(wb, wa), L2 = dot(d, d);
      const c = sum(l.a, l.u, sc);
      const t = Math.max(0, Math.min(1, dot(resta(c, wa), d) / L2));
      const largo = Math.sqrt(L2);
      if (w.openings.some(o => Math.abs(o.t - t) * largo < 0.3)) { repetidos++; return; }   // puerta vista desde las dos piezas
      const o = {
        id: 'v-' + (++nv), type: v.tipo === 'puerta' ? 'door' : 'window',
        width: +v.ancho.toFixed(3), height: +v.alto.toFixed(3), sill: +(v.antepecho || 0).toFixed(3),
        t: +t.toFixed(5), phase: 'existente'
      };
      // la puerta abre hacia la pieza donde se marcó (a la izquierda del lado, que es antihorario)
      if (o.type === 'door') o.swingSide = tramo.izquierda ? 1 : -1;
      w.openings.push(o);
    }));

    const rooms = recs.map((r, i) => ({
      id: 'recinto-' + (i + 1), name: r.nombre, polygon: r.vertices.map(P),
      area: +Math.abs(geo.area(r.vertices)).toFixed(4), centroid: centroide(r.vertices),
      color: COLORES[i % COLORES.length], levelId: nivel, phase: 'existente'
    }));
    const slabs = recs.map((r, i) => ({
      id: 'piso-' + (i + 1), kind: 'floor', polygon: r.vertices.map(P), thickness: 0.1, level: 0, levelId: nivel, phase: 'existente'
    }));

    return {
      version: 28,
      levels: [{ id: nivel, name: 'Piso 1', elevation: 0 }],
      activeLevelId: nivel,
      viewLevelId: nivel,
      views: [{ id: 'vista-1', name: 'Planta — Piso 1', kind: 'plan', levelId: nivel }],
      activeViewId: 'vista-1',
      walls, slabs, rooms,
      projectInfo: {
        nombre: lev.nombre || 'Levantamiento',
        origen: 'Levantamiento con la cámara del celular (no certificado)',
        supuestos: supuestos.concat(lev.supuestos || []),
        vanos_repetidos_omitidos: repetidos
      }
    };
  }

  LV.archiblocks = { convertir, EXT };
})(window.LV);
