/* Levantamiento · geometría y ajuste de la planta.
 * Todo en metros, en planta: x hacia la derecha, y hacia arriba. */
window.LV = window.LV || {};
(function (LV) {
  'use strict';

  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

  function area(pts) {          // con signo: positiva si va en sentido antihorario
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return s / 2;
  }

  // Ángulo interior en el vértice i, en grados (polígono antihorario).
  function anguloInterior(pts, i) {
    const n = pts.length;
    const p = pts[(i - 1 + n) % n], c = pts[i], q = pts[(i + 1) % n];
    const a1 = Math.atan2(p[1] - c[1], p[0] - c[0]);
    const a2 = Math.atan2(q[1] - c[1], q[0] - c[0]);
    let d = (a1 - a2) * 180 / Math.PI;
    while (d < 0) d += 360;
    while (d >= 360) d -= 360;
    return area(pts) >= 0 ? d : 360 - d;
  }

  // Punto más cercano sobre el borde del polígono: {arista, t (m desde el vértice), d}.
  function proyectarEnBorde(pts, p) {
    let mejor = null;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const L = dist(a, b);
      if (L < 1e-6) continue;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      let t = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
      t = Math.max(0, Math.min(L, t));
      const q = [a[0] + ux * t, a[1] + uy * t];
      const d = dist(p, q);
      if (!mejor || d < mejor.d) mejor = { arista: i, t, d };
    }
    return mejor;
  }

  // Resuelve A x = b (Gauss con pivoteo parcial). A se modifica.
  function resolver(A, b) {
    const n = b.length;
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      if (Math.abs(A[piv][c]) < 1e-12) continue;
      [A[c], A[piv]] = [A[piv], A[c]];
      [b[c], b[piv]] = [b[piv], b[c]];
      for (let r = c + 1; r < n; r++) {
        const f = A[r][c] / A[c][c];
        if (!f) continue;
        for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = b[r];
      for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
      x[r] = Math.abs(A[r][r]) < 1e-12 ? 0 : s / A[r][r];
    }
    return x;
  }

  /* Ajuste por mínimos cuadrados.
   * - Cada vértice tiende a quedarse donde lo midió la cámara (σ ≈ 5 cm).
   * - Cada lado con medida de huincha tiende a ese largo (σ ≈ 5 mm).
   * - Cada cota de huincha entre dos vértices (por ejemplo una diagonal) también.
   * - Con ángulos rectos, cada esquina que la cámara vio entre 75° y 105° tiende a 90°.
   * Devuelve los vértices ajustados. */
  const SIGMA_AR = 0.05, SIGMA_HUINCHA = 0.005, SIGMA_RECTO = 0.005;

  function ajustar(ptsAR, medidas, rectos, extras) {
    extras = (extras || []).filter(e => e.valor > 0 && e.i !== e.j && e.i < ptsAR.length && e.j < ptsAR.length);
    const n = ptsAR.length;
    if (n < 3) return ptsAR.map(p => p.slice());
    const esquinas = [];
    if (rectos) {
      for (let i = 0; i < n; i++) {
        const a = anguloInterior(ptsAR, i);
        if (Math.abs(a - 90) <= 15 || Math.abs(a - 270) <= 15) esquinas.push(i);
      }
    }
    const P = i => [x[2 * (i % n)], x[2 * (i % n) + 1]];
    let x = [];
    ptsAR.forEach(p => x.push(p[0], p[1]));

    function residuos(v) {
      const Q = i => [v[2 * (i % n)], v[2 * (i % n) + 1]];
      const r = [];
      for (let i = 0; i < n; i++) {
        r.push((v[2 * i] - ptsAR[i][0]) / SIGMA_AR, (v[2 * i + 1] - ptsAR[i][1]) / SIGMA_AR);
      }
      for (let i = 0; i < n; i++) {
        const m = medidas[i];
        if (m > 0) r.push((dist(Q(i), Q(i + 1)) - m) / SIGMA_HUINCHA);
      }
      for (const e of extras) r.push((dist(Q(e.i), Q(e.j)) - e.valor) / SIGMA_HUINCHA);   // diagonales y otras cotas entre vértices
      for (const i of esquinas) {
        const c = Q(i), p = Q(i - 1 + n), q = Q(i + 1);
        const ax = p[0] - c[0], ay = p[1] - c[1], bx = q[0] - c[0], by = q[1] - c[1];
        const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
        if (la < 1e-6 || lb < 1e-6) continue;
        // coseno del ángulo por el largo medio: un error en metros, comparable
        r.push(((ax * bx + ay * by) / (la * lb)) * Math.sqrt(la * lb) / SIGMA_RECTO);
      }
      return r;
    }

    for (let it = 0; it < 30; it++) {
      const r0 = residuos(x);
      const m = r0.length, k = x.length, h = 1e-6;
      const J = Array.from({ length: m }, () => new Array(k).fill(0));
      for (let j = 0; j < k; j++) {
        const xx = x.slice(); xx[j] += h;
        const r1 = residuos(xx);
        for (let i = 0; i < m; i++) J[i][j] = (r1[i] - r0[i]) / h;
      }
      const A = Array.from({ length: k }, () => new Array(k).fill(0));
      const g = new Array(k).fill(0);
      for (let i = 0; i < m; i++) {
        for (let a = 0; a < k; a++) {
          const Ja = J[i][a];
          if (!Ja) continue;
          g[a] -= Ja * r0[i];
          for (let b = 0; b < k; b++) A[a][b] += Ja * J[i][b];
        }
      }
      for (let a = 0; a < k; a++) A[a][a] += 1e-9;
      const dx = resolver(A, g);
      let paso = 0;
      for (let j = 0; j < k; j++) { x[j] += dx[j]; paso = Math.max(paso, Math.abs(dx[j])); }
      if (paso < 1e-7) break;
    }
    const out = [];
    for (let i = 0; i < n; i++) out.push(P(i));
    return out;
  }

  function rotar(p, ang) {
    const c = Math.cos(ang), s = Math.sin(ang);
    return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  }

  // Si el polígono es casi un rectángulo: {x, y, ancho, fondo} alineado a los ejes (ya girado).
  function comoRectangulo(pts) {
    if (pts.length !== 4) return null;
    for (let i = 0; i < 4; i++) if (Math.abs(anguloInterior(pts, i) - 90) > 3) return null;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    // los lados deben ir casi paralelos a los ejes
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4];
      if (Math.min(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) > 0.03) return null;
    }
    return { x: x0, y: y0, ancho: x1 - x0, fondo: y1 - y0 };
  }

  LV.geo = { dist, area, anguloInterior, proyectarEnBorde, ajustar, rotar, comoRectangulo };
})(window.LV);
