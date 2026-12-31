/* Levantamiento · captura con la cámara en realidad aumentada (WebXR + ARCore en Chrome Android).
 *
 * La pieza se marca por MUROS, no por esquinas: por cada muro se marcan dos puntos donde se vea
 * (al pie del muro, en el piso, o sobre el muro mismo, por encima de los muebles). Las esquinas
 * salen de cruzar cada muro con el siguiente, así que una esquina tapada por un mueble no importa.
 * No se graba video ni fotos: sólo se guardan los puntos marcados. */
(function (LV) {
  'use strict';
  const D = LV.datos, geo = LV.geo;
  const capa = document.getElementById('capa-ar');
  const canvas = document.getElementById('gl');
  const $estado = document.getElementById('ar-estado');
  const $medida = document.getElementById('ar-medida');

  let sesion = null, gl = null, refLocal = null, viewerRef = null, fuenteHit = null, prog = null, buf = null;
  let salirSinGuardar = false;
  let modo = 'muro';
  let mira = null;          // último impacto: {pos:[x,y,z], normal:[x,y,z], horizontal, matriz}
  let pisosY = [];          // alturas de superficies horizontales vistas (para estimar el piso)
  let pisoAnterior = null;  // piso de la pieza anterior, mientras la nueva junta muestras
  let sesionId = null;
  let pieza = null;         // pieza en curso: {muros:[[p,q]...], pendiente, altura, vanos:[], vanoPend}
  let cerradas = [];        // piezas cerradas en esta sesión (para dibujarlas): {pts, y, h}
  let alSalir = null;
  let camDir = [0, 1];     // hacia dónde mira la cámara, en planta
  let cam = [0, 0, 0];      // posición de la cámara en el cuadro actual (para el grosor de las líneas)
  let escuadra = localStorage.getItem('levantamiento.escuadra') !== 'no';
  const ESCUADRA_TOL = 8 * Math.PI / 180;   // hasta 8° fuera de escuadra se endereza

  const soportado = async () => {
    if (!navigator.xr || !window.isSecureContext) return false;
    try { return await navigator.xr.isSessionSupported('immersive-ar'); } catch (e) { return false; }
  };

  function piezaNueva() { return { muros: [], pendiente: null, altura: null, vanos: [], vanoPend: null, notas: [], cotas: [], muebles: [] }; }

  function pisoY() {
    if (pisosY.length < 5) return pisoAnterior ?? (pisosY.length ? Math.min(...pisosY) : null);
    const s = pisosY.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length * 0.1)];
  }
  const plano = p => [p[0], -p[2]];

  /* ---------- geometría de la pieza en curso ---------- */
  function lineaDe(m) { const a = plano(m[0]), b = plano(m[1]); return { a, b }; }
  function cruce(l1, l2) {
    const d1 = [l1.b[0] - l1.a[0], l1.b[1] - l1.a[1]], d2 = [l2.b[0] - l2.a[0], l2.b[1] - l2.a[1]];
    const den = d1[0] * d2[1] - d1[1] * d2[0];
    const n1 = Math.hypot(...d1), n2 = Math.hypot(...d2);
    if (!n1 || !n2 || Math.abs(den) / (n1 * n2) < Math.sin(10 * Math.PI / 180)) {
      return [(l1.b[0] + l2.a[0]) / 2, (l1.b[1] + l2.a[1]) / 2];   // casi paralelos: punto medio
    }
    const t = ((l2.a[0] - l1.a[0]) * d2[1] - (l2.a[1] - l1.a[1]) * d2[0]) / den;
    return [l1.a[0] + d1[0] * t, l1.a[1] + d1[1] * t];
  }
  // Vértice i = cruce del muro i-1 con el muro i. Lado i (vértice i → i+1) va sobre el muro i.
  function poligono(muros, cerrado) {
    const L = muros.map(lineaDe), n = L.length;
    if (n < 2) return L.length ? [L[0].a, L[0].b] : [];
    const pts = [];
    if (cerrado) { for (let i = 0; i < n; i++) pts.push(cruce(L[(i - 1 + n) % n], L[i])); }
    else {
      pts.push(L[0].a);
      for (let i = 1; i < n; i++) pts.push(cruce(L[i - 1], L[i]));
      pts.push(L[n - 1].b);
    }
    return pts;
  }

  // Dirección de referencia para la escuadra: el muro anterior de esta pieza o, si es el primero,
  // el último muro de la pieza anterior (así las piezas de una misma casa quedan alineadas).
  function muroReferencia() {
    if (pieza.muros.length) return pieza.muros[pieza.muros.length - 1];
    for (let i = cerradas.length - 1; i >= 0; i--) { const m = cerradas[i].copia.muros; if (m.length) return m[m.length - 1]; }
    return null;
  }
  function anguloMuro(m) { const l = lineaDe(m); return Math.atan2(l.b[1] - l.a[1], l.b[0] - l.a[0]); }
  // Endereza el segundo punto de un muro para que quede paralelo o perpendicular a la referencia.
  function aEscuadra(pend, pos) {
    const ref = escuadra && muroReferencia();
    if (!ref) return null;
    const a = plano(pend), b = plano(pos), L = geo.dist(a, b);
    if (L < 0.1) return null;
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), q = Math.PI / 2;
    let dif = (ang - anguloMuro(ref)) % q; if (dif > q / 2) dif -= q; if (dif < -q / 2) dif += q;
    if (Math.abs(dif) > ESCUADRA_TOL) return null;
    const n = ang - dif, c = [a[0] + Math.cos(n) * L, a[1] + Math.sin(n) * L];
    return [c[0], pos[1], -c[1]];
  }

  /* ---------- acciones ---------- */
  function marcar() {
    if (!mira) { aviso('Todavía no reconozco la superficie: mueve el teléfono despacio'); return; }
    const y0 = pisoY();
    if (modo === 'muro') {
      const enPiso = mira.horizontal && y0 != null && Math.abs(mira.pos[1] - y0) < 0.12;
      if (mira.horizontal && !enPiso) { aviso('Eso parece un mueble: marca el pie del muro o el muro mismo'); return; }
      if (!pieza.pendiente) { pieza.pendiente = mira.pos.slice(); aviso('Ahora otro punto del mismo muro, lo más lejos posible'); }
      else {
        const fin = (mira.recto || mira.pos).slice();
        if (geo.dist(plano(pieza.pendiente), plano(fin)) < 0.25) { aviso('Separa más los dos puntos del muro (al menos 25 cm)'); return; }
        pieza.muros.push([pieza.pendiente, fin]);
        pieza.pendiente = null;
        aviso(`Muro ${pieza.muros.length} listo${mira.recto ? ' (a escuadra)' : ''}. Sigue con el muro de al lado` + (pieza.muros.length >= 3 ? ', o Cerrar pieza' : ''));
      }
    } else if (modo === 'altura') {
      if (y0 == null) { aviso('Primero apunta al piso un momento'); return; }
      if (mira.horizontal && mira.normal[1] > 0) { aviso('Apunta al muro, justo bajo la línea del cielo'); return; }
      const h = mira.pos[1] - y0;
      if (h < 1.5 || h > 8) { aviso('Esa altura no parece un cielo (' + h.toFixed(2) + ' m)'); return; }
      pieza.altura = h;
      aviso('Altura ' + h.toFixed(2).replace('.', ',') + ' m');
    } else if (modo === 'nota') {
      pieza.notas.push({ id: D.nuevoId('n'), texto: '', p: plano(mira.pos) });
      aviso(`Nota ${pieza.notas.length} marcada: el texto lo escribes después en el plano`);
    } else if (modo === 'cota' || modo === 'mueble') {   // dos puntos
      if (!pieza.vanoPend) { pieza.vanoPend = { tipo: modo, p: mira.pos.slice() }; aviso(modo === 'cota' ? 'Ahora el otro extremo' : 'Ahora la esquina opuesta del mueble'); return; }
      const a = plano(pieza.vanoPend.p), b = plano(mira.pos);
      pieza.vanoPend = null;
      if (geo.dist(a, b) < 0.05) { aviso('Los dos puntos quedaron muy juntos'); return; }
      if (modo === 'cota') {
        pieza.cotas.push({ id: D.nuevoId('c'), a, b, ai: null, bi: null, valor: null, texto: '' });
        aviso('Cota de ' + geo.dist(a, b).toFixed(2).replace('.', ',') + ' m');
      } else {
        // rectángulo alineado con el muro marcado más cercano
        const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        let ang = 0, dmin = Infinity;
        for (const m of pieza.muros) {
          const l = lineaDe(m), d = geo.proyectarEnBorde([l.a, l.b], c);
          if (d && d.d < dmin) { dmin = d.d; ang = Math.atan2(l.b[1] - l.a[1], l.b[0] - l.a[0]); }
        }
        const ux = [Math.cos(ang), Math.sin(ang)], uy = [-Math.sin(ang), Math.cos(ang)];
        const d = [b[0] - a[0], b[1] - a[1]];
        const ancho = Math.abs(d[0] * ux[0] + d[1] * ux[1]), fondo = Math.abs(d[0] * uy[0] + d[1] * uy[1]);
        pieza.muebles.push({ id: D.nuevoId('e'), tipo: 'mueble', c, ancho: Math.max(0.1, ancho), fondo: Math.max(0.1, fondo), ang });
        aviso('Mueble de ' + ancho.toFixed(2).replace('.', ',') + ' × ' + fondo.toFixed(2).replace('.', ',') + ' m: elige qué es en el plano');
      }
    } else {                                    // puerta o ventana: dos puntos, uno por borde
      if (!pieza.vanoPend) { pieza.vanoPend = { tipo: modo, p: mira.pos.slice() }; aviso('Ahora el otro borde del vano'); }
      else {
        pieza.vanos.push({ tipo: pieza.vanoPend.tipo, a: pieza.vanoPend.p, b: mira.pos.slice() });
        pieza.vanoPend = null;
        aviso((modo === 'puerta' ? 'Puerta' : 'Ventana') + ' marcada');
      }
    }
  }

  function deshacer() {
    const lista = { puerta: pieza.vanos, ventana: pieza.vanos, nota: pieza.notas, cota: pieza.cotas, mueble: pieza.muebles }[modo];
    if (pieza.vanoPend) pieza.vanoPend = null;
    else if (lista && lista.length) lista.pop();
    else if (pieza.pendiente) pieza.pendiente = null;
    else if (pieza.muros.length) pieza.muros.pop();
    else if (pieza.vanos.length) pieza.vanos.pop();
    else if (cerradas.length) {   // reabrir la última pieza cerrada en esta sesión
      const c = cerradas.pop();
      const i = D.estado.recintos.indexOf(c.rec);
      if (i >= 0) { D.estado.recintos.splice(i, 1); D.guardar(); }
      pieza = c.copia;
      aviso(c.rec.nombre + ' reabierta: sigue marcando o vuelve a cerrarla');
      return;
    }
    aviso('Deshecho');
  }

  // Cierra la pieza en curso y la guarda. Devuelve true si se guardó.
  function cerrarPieza() {
    if (pieza.pendiente) { aviso('Falta el segundo punto del último muro'); return false; }
    if (pieza.muros.length < 3) { aviso('Marca al menos 3 muros'); return false; }
    let pts = poligono(pieza.muros, true);
    if (Math.abs(geo.area(pts)) < 0.5) { aviso('La pieza salió muy chica: revisa el orden de los muros'); return false; }
    if (seCruza(pts)) { aviso('Los muros se cruzan: deben ir en orden, dando la vuelta. Usa Deshacer'); return false; }
    const copia = JSON.parse(JSON.stringify(pieza));
    const rec = D.agregarRecinto({ sesion: sesionId, ar: pts, altura: pieza.altura, alturaOrigen: pieza.altura ? 'camara' : null });
    pts = rec.ar;   // puede haberse invertido para quedar antihoraria
    for (const v of pieza.vanos) {
      const a = geo.proyectarEnBorde(pts, plano(v.a)), b = geo.proyectarEnBorde(pts, plano(v.b));
      const arista = a.arista;
      const L = geo.dist(pts[arista], pts[(arista + 1) % pts.length]);
      const tb = b.arista === arista ? b.t : (geo.proyectarEnBorde([pts[arista], pts[(arista + 1) % pts.length]], plano(v.b)).t);
      const t0 = Math.min(a.t, tb), t1 = Math.max(a.t, tb);
      const d = D.DEF[v.tipo];
      rec.vanos.push({ tipo: v.tipo, arista, t: t0, ancho: Math.max(0.3, Math.min(L, t1 - t0)), antepecho: d.antepecho, alto: d.alto });
    }
    rec.notas.push(...pieza.notas);
    rec.cotas.push(...pieza.cotas);
    rec.elementos.push(...pieza.muebles);
    D.guardar();
    cerradas.push({ pts, y: pisoY() ?? 0, h: pieza.altura || D.ALTURA_SUPUESTA, rec, copia });
    pieza = piezaNueva();
    // cada pieza mide su propio piso (puede haber un escalón); el anterior queda de respaldo
    pisoAnterior = pisoY(); pisosY = [];
    elegirModo('muro');
    aviso(`${rec.nombre} guardada (${Math.abs(geo.area(pts)).toFixed(1).replace('.', ',')} m²). Nueva pieza o Terminar`);
    return true;
  }

  function seCruza(pts) {
    const n = pts.length;
    const cruzan = (a, b, c, d) => {
      const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
      return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
    };
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (cruzan(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
    return false;
  }

  let avisoHasta = 0;
  function aviso(t) { $estado.textContent = t; avisoHasta = performance.now() + 3500; }

  function elegirModo(m) {
    modo = m;
    capa.querySelectorAll('[data-modo]').forEach(b => b.setAttribute('aria-pressed', b.dataset.modo === m ? 'true' : 'false'));
    pieza.vanoPend = null;
    const b = capa.querySelector('[data-modo="' + m + '"]'), $m = document.getElementById('ar-modo');
    if (b && $m) $m.innerHTML = b.innerHTML + ' <b class="flecha">▴</b>';
    menuModos(false);
    const txt = {
      muro: 'Marca dos puntos de cada muro, donde se vea. Da la vuelta a la pieza en orden',
      altura: 'Apunta al muro, justo bajo la línea del cielo, y marca',
      puerta: 'Marca un borde de la puerta y después el otro',
      ventana: 'Marca un borde de la ventana y después el otro',
      mueble: 'Marca dos esquinas opuestas del mueble (encima o al pie)',
      nota: 'Apunta y marca: queda una nota en ese lugar',
      cota: 'Marca los dos extremos de lo que quieres medir'
    };
    aviso(txt[m]);
  }

  /* ---------- WebGL mínimo: líneas de color ---------- */
  function prepararGL() {
    const vs = 'attribute vec3 p; uniform mat4 P, V, M; void main(){ gl_Position = P*V*M*vec4(p,1.0); }';
    const fs = 'precision mediump float; uniform vec4 c; void main(){ gl_FragColor = c; }';
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    buf = gl.createBuffer();
  }
  const I4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  function lineas(vertices, color, modoGL, M) {
    if (!vertices.length) return;
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'M'), false, M || I4);
    gl.uniform4fv(gl.getUniformLocation(prog, 'c'), color);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.DYNAMIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(modoGL, 0, vertices.length / 3);
  }
  const CIRCULO = (() => { const v = []; for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2; v.push(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08); } return v; })();
  const CRUZ = [-0.03, 0, 0, 0.03, 0, 0, 0, 0, -0.03, 0, 0, 0.03];
  function poste(p, alto, out) { out.push(p[0], p[1], p[2], p[0], p[1] + alto, p[2]); }

  // WebGL en Android dibuja las líneas de 1 píxel: los trazos se hacen con triángulos de cara a la
  // cámara, con un ancho proporcional a la distancia para que se vean siempre del mismo grosor.
  // "segs" son pares de puntos [x,y,z]; "g" es el grosor (≈ milésimas de radián: 0,004 ≈ 4 píxeles).
  function trazo(segs, color, g) {
    const t = [];
    for (let i = 0; i + 5 < segs.length; i += 6) {
      const a = [segs[i], segs[i + 1], segs[i + 2]], b = [segs[i + 3], segs[i + 4], segs[i + 5]];
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const m = [(a[0] + b[0]) / 2 - cam[0], (a[1] + b[1]) / 2 - cam[1], (a[2] + b[2]) / 2 - cam[2]];
      let s = [d[1] * m[2] - d[2] * m[1], d[2] * m[0] - d[0] * m[2], d[0] * m[1] - d[1] * m[0]];
      const n = Math.hypot(s[0], s[1], s[2]); if (!n) continue;
      s = [s[0] / n, s[1] / n, s[2] / n];
      const w = p => g * Math.max(0.2, Math.hypot(p[0] - cam[0], p[1] - cam[1], p[2] - cam[2])) / 2;
      const wa = w(a), wb = w(b);
      const a1 = [a[0] + s[0] * wa, a[1] + s[1] * wa, a[2] + s[2] * wa], a2 = [a[0] - s[0] * wa, a[1] - s[1] * wa, a[2] - s[2] * wa];
      const b1 = [b[0] + s[0] * wb, b[1] + s[1] * wb, b[2] + s[2] * wb], b2 = [b[0] - s[0] * wb, b[1] - s[1] * wb, b[2] - s[2] * wb];
      t.push(...a1, ...a2, ...b1, ...b1, ...a2, ...b2);
    }
    lineas(t, color, gl.TRIANGLES);
  }
  function aSegs(v, cerrado) {   // [x,y,z, x,y,z, ...] en tira → pares
    const s = [], n = v.length / 3;
    for (let i = 0; i < n - 1; i++) s.push(v[3 * i], v[3 * i + 1], v[3 * i + 2], v[3 * i + 3], v[3 * i + 4], v[3 * i + 5]);
    if (cerrado && n > 2) s.push(v[3 * n - 3], v[3 * n - 2], v[3 * n - 1], v[0], v[1], v[2]);
    return s;
  }
  function transformar(v, M) {
    const o = [];
    for (let i = 0; i < v.length; i += 3) {
      const x = v[i], y = v[i + 1], z = v[i + 2];
      o.push(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]);
    }
    return o;
  }
  const FINO = 0.003, NORMAL = 0.005, GRUESO = 0.009;

  function alturaGuia() { return pieza.altura || (cerradas.length ? cerradas[cerradas.length - 1].h : D.ALTURA_SUPUESTA); }

  // Guía de esquina en la mira: la arista vertical (piso a cielo) y las dos del piso, la del muro
  // que se viene marcando más gruesa y la perpendicular (el muro que sigue) más fina.
  function guiaEsquina(y0) {
    if (!mira || !mira.valido || modo !== 'muro') return;
    const P3 = mira.recto || mira.pos, P = plano(P3);
    let u = null;
    if (pieza.pendiente) {
      const a = plano(pieza.pendiente), L = geo.dist(a, P);
      if (L > 0.05) u = [(P[0] - a[0]) / L, (P[1] - a[1]) / L];
    } else if (!mira.horizontal) {             // apuntando al muro: su dirección sale de la normal
      const n = plano(mira.normal), L = Math.hypot(n[0], n[1]);
      if (L > 0.3) u = [-n[1] / L, n[0] / L];
    } else {
      const ref = muroReferencia();
      if (ref) { const g = anguloMuro(ref) + (pieza.muros.length ? Math.PI / 2 : 0); u = [Math.cos(g), Math.sin(g)]; }
    }
    const y = y0 + 0.01, h = alturaGuia();
    trazo([P[0], y0, -P[1], P[0], y0 + h, -P[1]], [1, 1, 1, 0.9], NORMAL);   // arista vertical
    if (!u) return;
    const w = [-u[1], u[0]], R = 1.5;
    const pt = (q, k, v) => [q[0] + v[0] * k, y, -(q[1] + v[1] * k)];
    const atras = pieza.pendiente ? 0 : R;     // con un punto pendiente, el muro viene desde atrás
    const colMuro = mira.recto ? [0.2, 1, 0.5, 1] : [1, 0.85, 0.1, 1];
    trazo([...pt(P, -R, u), ...pt(P, atras ? R : 0.4, u)], colMuro, GRUESO);
    trazo([...pt(P, -R, w), ...pt(P, R, w)], [1, 1, 1, 0.75], FINO);
    // y la línea del cielo, sobre el muro que se viene marcando
    const yc = y0 + h, c = q => [q[0], yc, q[2]];
    trazo([...c(pt(P, -R, u)), ...c(pt(P, atras ? R : 0.4, u))], [1, 1, 1, 0.5], FINO);
  }

  function dibujarEscena() {
    const y0 = pisoY() ?? (mira ? mira.pos[1] : 0);
    const BL = [1, 1, 1, 1], AM = [1, 0.85, 0.1, 1], VE = [0.2, 1, 0.5, 1], GR = [1, 1, 1, 0.5];
    // piezas ya cerradas: contorno en el piso y en el cielo
    for (const c of cerradas) {
      const v = []; c.pts.forEach(p => v.push(p[0], c.y, -p[1]));
      trazo(aSegs(v, true), VE, NORMAL);
      const w = []; c.pts.forEach(p => w.push(p[0], c.y + c.h, -p[1])); trazo(aSegs(w, true), GR, FINO);
    }
    // muros marcados de la pieza en curso
    const seg = [];
    for (const m of pieza.muros) { seg.push(...m[0], ...m[1]); poste(m[0], 0.15, seg); poste(m[1], 0.15, seg); }
    trazo(seg, BL, NORMAL);
    // contorno estimado en el piso
    if (pieza.muros.length >= 2) {
      const pts = poligono(pieza.muros, false), v = [];
      pts.forEach(p => v.push(p[0], y0, -p[1]));
      trazo(aSegs(v, false), AM, GRUESO);
    }
    // vanos
    const vv = [];
    for (const x of pieza.vanos) { vv.push(...x.a, ...x.b); poste(x.a, 0.4, vv); poste(x.b, 0.4, vv); }
    trazo(vv, [0.4, 0.8, 1, 1], NORMAL);
    // muebles, cotas y notas
    const y1 = y0 + 0.02, mv = [];
    for (const e of pieza.muebles) {
      const ux = [Math.cos(e.ang), Math.sin(e.ang)], uy = [-Math.sin(e.ang), Math.cos(e.ang)];
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [e.c[0] + (ux[0] * sx * e.ancho + uy[0] * sy * e.fondo) / 2, e.c[1] + (ux[1] * sx * e.ancho + uy[1] * sy * e.fondo) / 2]);
      for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; mv.push(a[0], y1, -a[1], b[0], y1, -b[1]); }
    }
    for (const c of pieza.cotas) mv.push(c.a[0], y1, -c.a[1], c.b[0], y1, -c.b[1]);
    for (const n of pieza.notas) mv.push(n.p[0], y0, -n.p[1], n.p[0], y0 + 0.5, -n.p[1]);
    trazo(mv, [1, 0.5, 0.9, 1], NORMAL);
    // punto pendiente y línea elástica hasta la mira (verde si quedó a escuadra)
    const pend = pieza.pendiente || (pieza.vanoPend && pieza.vanoPend.p);
    if (pend && mira) trazo([...pend, ...(mira.recto || mira.pos)], mira.recto ? VE : AM, GRUESO);
    guiaEsquina(y0);
    // mira
    if (mira) {
      trazo(aSegs(transformar(CIRCULO, mira.matriz), true), !mira.valido ? [1, 0.3, 0.3, 1] : mira.estimado ? AM : BL, NORMAL);
      trazo(transformar(CRUZ, mira.matriz), BL, FINO);
    }
  }

  /* ---------- miniatura del plano en curso (canvas 2D, en planta) ---------- */
  const $mini = document.getElementById('ar-mini');
  let nCuadro = 0, vista = null;   // vista = {cx, cy, esc} suavizada para que no salte
  function miniatura() {
    if (!$mini || !pieza) return;
    const r = window.devicePixelRatio || 1, W = $mini.clientWidth, H = $mini.clientHeight;
    if (!W || !H) return;
    if ($mini.width !== Math.round(W * r)) { $mini.width = Math.round(W * r); $mini.height = Math.round(H * r); }
    const g = $mini.getContext('2d');
    g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
    // lo que se dibuja, en planta
    const abierta = pieza.muros.length >= 2 ? poligono(pieza.muros, false) : pieza.muros.map(lineaDe).flatMap(l => [l.a, l.b]);
    const pc = plano(cam), pm = mira ? plano(mira.recto || mira.pos) : null, pp = pieza.pendiente ? plano(pieza.pendiente) : null;
    const todos = [pc]; cerradas.forEach(c => todos.push(...c.pts)); todos.push(...abierta);
    if (pm) todos.push(pm); if (pp) todos.push(pp);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of todos) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    const span = Math.max(4, x1 - x0, y1 - y0) * 1.15, obj = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, esc: Math.min(W, H) / span };
    if (!vista) vista = obj;
    else { const k = 0.15; vista = { cx: vista.cx + (obj.cx - vista.cx) * k, cy: vista.cy + (obj.cy - vista.cy) * k, esc: Math.min(obj.esc, vista.esc + (obj.esc - vista.esc) * k) }; }
    const X = q => [W / 2 + (q[0] - vista.cx) * vista.esc, H / 2 - (q[1] - vista.cy) * vista.esc];
    const linea = (pts, color, ancho, cerrar, rel) => {
      if (pts.length < 2) return;
      g.beginPath(); pts.forEach((q, i) => { const s = X(q); i ? g.lineTo(s[0], s[1]) : g.moveTo(s[0], s[1]); });
      if (cerrar) g.closePath();
      if (rel) { g.fillStyle = rel; g.fill(); }
      g.strokeStyle = color; g.lineWidth = ancho; g.lineJoin = 'round'; g.stroke();
    };
    for (const c of cerradas) {
      linea(c.pts, '#3f6', 2, true, 'rgba(60,255,120,.15)');
      const e = c.rec.elementos || [];
      for (const m of e) { const ux = [Math.cos(m.ang), Math.sin(m.ang)], uy = [-ux[1], ux[0]]; linea([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [m.c[0] + (ux[0] * a * m.ancho + uy[0] * b * m.fondo) / 2, m.c[1] + (ux[1] * a * m.ancho + uy[1] * b * m.fondo) / 2]), 'rgba(255,128,230,.8)', 1, true); }
    }
    if (pieza.muros.length >= 2) linea(abierta, '#ffd91a', 2.5, false);
    for (const m of pieza.muros) { const l = lineaDe(m); linea([l.a, l.b], '#fff', 1.5, false); }
    for (const v of pieza.vanos) linea([plano(v.a), plano(v.b)], '#6cf', 3, false);
    for (const m of pieza.muebles) { const ux = [Math.cos(m.ang), Math.sin(m.ang)], uy = [-ux[1], ux[0]]; linea([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [m.c[0] + (ux[0] * a * m.ancho + uy[0] * b * m.fondo) / 2, m.c[1] + (ux[1] * a * m.ancho + uy[1] * b * m.fondo) / 2]), 'rgba(255,128,230,.9)', 1, true); }
    if (pp && pm) linea([pp, pm], mira.recto ? '#3f6' : '#ffd91a', 1.5, false);
    // cámara: punto con un cono hacia donde mira
    const sc = X(pc), d = camDir, a = Math.atan2(-d[1], d[0]);
    g.fillStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.moveTo(sc[0], sc[1]); g.arc(sc[0], sc[1], 18, a - 0.5, a + 0.5); g.closePath(); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(sc[0], sc[1], 3.5, 0, 7); g.fill();
    if (pm) { const s = X(pm); g.strokeStyle = mira.valido ? '#fff' : '#f55'; g.lineWidth = 1.5; g.beginPath(); g.arc(s[0], s[1], 4, 0, 7); g.stroke(); }
    // escala: 1 m
    const m1 = vista.esc; g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(6, H - 7); g.lineTo(6 + m1, H - 7); g.stroke();
    g.fillStyle = '#fff'; g.font = '9px system-ui, sans-serif'; g.fillText('1 m', 8 + m1, H - 4);
  }
  if ($mini) $mini.addEventListener('click', () => { $mini.classList.toggle('grande'); vista = null; });

  function textoMedida() {
    const y0 = pisoY();
    if (!mira) return '';
    if (modo === 'altura' && y0 != null) return 'Altura ' + (mira.pos[1] - y0).toFixed(2).replace('.', ',') + ' m';
    const pend = pieza.pendiente || (pieza.vanoPend && pieza.vanoPend.p);
    if (pend) return geo.dist(plano(pend), plano(mira.recto || mira.pos)).toFixed(2).replace('.', ',') + ' m' + (mira.recto ? ' ⊾' : '');
    return pieza.muros.length ? `${pieza.muros.length} muro${pieza.muros.length > 1 ? 's' : ''}` : '';
  }

  function cuadro(t, frame) {
    if (!sesion) return;
    sesion.requestAnimationFrame(cuadro);
    const pose = frame.getViewerPose(refLocal);
    const capaGL = sesion.renderState.baseLayer;
    gl.bindFramebuffer(gl.FRAMEBUFFER, capaGL.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!pose) return;

    const pc = pose.transform && pose.transform.position; if (pc) cam = [pc.x, pc.y, pc.z];
    if (pose.transform && pose.transform.matrix) { const m = pose.transform.matrix, f = [-m[8], m[10]], L = Math.hypot(f[0], f[1]); if (L > 0.1) camDir = [f[0] / L, f[1] / L]; }
    mira = null;
    const hits = fuenteHit ? frame.getHitTestResults(fuenteHit) : [];
    if (hits.length) {
      const hp = hits[0].getPose(refLocal);
      if (hp) {
        const m = hp.transform.matrix;
        const normal = [m[4], m[5], m[6]];            // eje Y de la pose = normal de la superficie
        const pos = [m[12], m[13], m[14]];
        const horizontal = Math.abs(normal[1]) > 0.75;
        if (horizontal && normal[1] > 0) { pisosY.push(pos[1]); if (pisosY.length > 400) pisosY.shift(); }
        const y0 = pisoY();
        const valido = modo !== 'muro' || !horizontal || (y0 != null && Math.abs(pos[1] - y0) < 0.12);
        mira = { pos, normal, horizontal, matriz: m, valido };
      }
    }

    // Sin impacto (piso liso, cerca de un muro): se prolonga la mirada hasta el plano del piso.
    if (!mira && (modo === 'muro' || modo === 'puerta' || modo === 'ventana' || modo === 'cota' || modo === 'nota')) {
      const y0 = pisoY(), vp = viewerRef && frame.getPose(viewerRef, refLocal);
      if (y0 != null && vp) {
        const m = vp.transform.matrix, o = [m[12], m[13], m[14]], dir = [-m[8], -m[9], -m[10]];
        if (dir[1] < -0.15) {
          const t = (y0 - o[1]) / dir[1];
          if (t > 0 && t < 8) {
            const pos = [o[0] + dir[0] * t, y0, o[2] + dir[2] * t];
            const matriz = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, pos[0], pos[1], pos[2], 1]);
            mira = { pos, normal: [0, 1, 0], horizontal: true, matriz, valido: true, estimado: true };
          }
        }
      }
    }

    if (mira && mira.valido && modo === 'muro' && pieza.pendiente) mira.recto = aEscuadra(pieza.pendiente, mira.pos);

    gl.useProgram(prog);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (const vista of pose.views) {
      const vp = capaGL.getViewport(vista);
      gl.viewport(vp.x, vp.y, vp.width, vp.height);
      gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'P'), false, vista.projectionMatrix);
      gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'V'), false, vista.transform.inverse.matrix);
      dibujarEscena();
    }
    $medida.textContent = textoMedida();
    if ((nCuadro++ % 3) === 0) miniatura();
    if (performance.now() > avisoHasta && !mira) $estado.textContent = 'Apunta al piso o a un muro y mueve el teléfono despacio';
  }

  async function iniciar(fin) {
    alSalir = fin;
    sesionId = D.nuevoId('s');
    pieza = piezaNueva(); cerradas = []; vista = null; pisosY = []; pisoAnterior = null; salirSinGuardar = false;
    // La capa se muestra recién cuando la cámara abrió: si no abre, no debe quedar encima de la página.
    capa.hidden = true;
    const pedido = navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay', 'anchors'],
      domOverlay: { root: capa }
    });
    // Algunas ventanas (la que abre otra app por encima de Chrome) dejan el pedido colgado sin responder.
    let vencido = false;
    const plazo = new Promise((_, rechazar) => setTimeout(() => {
      vencido = true;
      const e = new Error('la cámara no respondió'); e.name = 'TimeoutError'; rechazar(e);
    }, 15000));
    pedido.then(s => { if (vencido) s.end().catch(() => {}); }, () => {});
    sesion = await Promise.race([pedido, plazo]);
    capa.hidden = false;
    sesion.addEventListener('end', terminado);
    try {
      if (!sesion.domOverlayState) throw new Error('este navegador abre la cámara, pero no muestra botones encima. Actualiza Chrome');
      gl = gl || canvas.getContext('webgl', { xrCompatible: true, alpha: true });
      if (!gl) throw new Error('el teléfono no entregó WebGL');
      if (gl.makeXRCompatible) await gl.makeXRCompatible();
      if (!prog) prepararGL();
      sesion.updateRenderState({ baseLayer: new XRWebGLLayer(sesion, gl) });
      refLocal = await sesion.requestReferenceSpace('local');
      viewerRef = await sesion.requestReferenceSpace('viewer');
      fuenteHit = await sesion.requestHitTestSource({ space: viewerRef });
    } catch (e) {
      const s = sesion;
      alSalir = null;
      if (s) { try { await s.end(); } catch (_) { /* ya terminada */ } }
      sesion = null; capa.hidden = true;
      throw e;
    }
    // tocar la pantalla (fuera de los botones) también marca
    sesion.addEventListener('select', () => marcar());
    elegirModo('muro');
    sesion.requestAnimationFrame(cuadro);
  }

  // La sesión puede terminar sola (botón Atrás, bloqueo de pantalla, otra app): se guarda lo que se pueda.
  function terminado() {
    let perdida = null;
    if (pieza && !salirSinGuardar) {
      pieza.pendiente = null; pieza.vanoPend = null;
      const algo = pieza.muros.length || pieza.vanos.length || pieza.notas.length || pieza.cotas.length || pieza.muebles.length;
      if (pieza.muros.length >= 3) { if (!cerrarPieza()) perdida = 'La última pieza no se pudo cerrar y no se guardó.'; }
      else if (algo) perdida = 'La última pieza tenía menos de 3 muros y no se guardó.';
    }
    sesion = null; fuenteHit = null; mira = null; pieza = piezaNueva(); salirSinGuardar = false;
    capa.hidden = true;
    if (alSalir) alSalir(perdida);
  }

  // Botones de la capa: no deben generar además un "select" de WebXR.
  capa.addEventListener('beforexrselect', e => e.preventDefault());
  capa.querySelectorAll('[data-modo]').forEach(b => b.addEventListener('click', () => elegirModo(b.dataset.modo)));
  function menuModos(abrir) {
    const $l = document.getElementById('ar-modos'), $b = document.getElementById('ar-modo');
    if (!$l) return;
    if (abrir == null) abrir = $l.hidden;
    $l.hidden = !abrir; $b.setAttribute('aria-expanded', abrir ? 'true' : 'false');
  }
  document.getElementById('ar-modo').onclick = () => menuModos();
  const $esc = document.getElementById('ar-escuadra');
  $esc.setAttribute('aria-pressed', escuadra ? 'true' : 'false');
  $esc.onclick = () => {
    escuadra = !escuadra;
    localStorage.setItem('levantamiento.escuadra', escuadra ? 'si' : 'no');
    $esc.setAttribute('aria-pressed', escuadra ? 'true' : 'false');
    aviso(escuadra ? 'Escuadra encendida: los muros casi rectos se enderezan solos' : 'Escuadra apagada: los muros quedan como los marques');
  };
  document.getElementById('ar-marcar').onclick = marcar;
  document.getElementById('ar-deshacer').onclick = deshacer;
  document.getElementById('ar-cerrar').onclick = cerrarPieza;
  document.getElementById('ar-nueva').onclick = () => {
    if (pieza.muros.length && !cerrarPieza()) return;
    aviso('Nueva pieza: marca dos puntos de cada muro');
  };
  let avisoSalir = 0;
  document.getElementById('ar-salir').onclick = () => {
    const algo = pieza.muros.length || pieza.vanos.length || pieza.notas.length || pieza.cotas.length || pieza.muebles.length;
    if (algo && performance.now() - avisoSalir > 6000) {
      if (pieza.muros.length >= 3 && !pieza.pendiente && cerrarPieza()) { if (sesion) sesion.end(); return; }
      avisoSalir = performance.now();
      aviso('Esta pieza no está completa (' + pieza.muros.length + ' muros). Toca Terminar otra vez para salir sin guardarla');
      return;
    }
    salirSinGuardar = true;
    if (sesion) sesion.end();
  };

  LV.ar = { soportado, iniciar, _poligono: poligono, _aEscuadra: aEscuadra };
})(window.LV);
