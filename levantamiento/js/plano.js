/* Levantamiento · el plano en SVG: corregir medidas y poner notas, cotas y muebles. */
(function (LV) {
  'use strict';
  const geo = LV.geo, D = LV.datos;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.getElementById('svg');
  const panel = document.getElementById('panel');
  const $herr = document.getElementById('herramientas');
  let sel = null;            // {tipo:'recinto'|'arista'|'vano'|'nota'|'cota'|'mueble', id, i, k}
  let modo = 'elegir';       // elegir | nota | cota | mueble
  let cotaInicio = null;     // primer extremo de una cota en curso
  let tipoMueble = 'mueble';
  let tx = 0.2;              // tamaño de letra en metros (según el zoom)

  const fmt = v => (v == null || isNaN(v)) ? '—' : v.toFixed(2).replace('.', ',');
  const num = s => { const v = parseFloat(String(s).replace(',', '.')); return isFinite(v) ? v : null; };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function el(nombre, attrs, padre) {
    const e = document.createElementNS(NS, nombre);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (padre) padre.appendChild(e);
    return e;
  }

  // Coordenadas en planta (m) del puntero.
  function enPlantaDe(ev) {
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [q.x, -q.y];
  }
  // metros por píxel en pantalla
  function mpp() { const m = svg.getScreenCTM(); return m ? 1 / m.a : 0.01; }

  // La pieza que contiene el punto (o la más cercana).
  function piezaEn(p, col) {
    let mejor = null, dmin = Infinity;
    for (const r of D.estado.recintos) {
      const pts = D.enPlanta(r, col);
      if (dentro(pts, p)) return r;
      const d = geo.proyectarEnBorde(pts, p);
      if (d && d.d < dmin) { dmin = d.d; mejor = r; }
    }
    return mejor;
  }
  function dentro(pts, p) {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  // Vértice más cercano (a menos de 24 px): {rec, i, p}
  // Prefiere las esquinas de `prefer` (la pieza de la cota en curso, o la que está bajo el dedo).
  function verticeCerca(p, col, prefer) {
    const lim = 24 * mpp();
    let mejor = null;
    const recs = prefer ? [prefer, ...D.estado.recintos.filter(r => r !== prefer)] : D.estado.recintos;
    for (const r of recs) {
      D.enPlanta(r, col).forEach((q, i) => {
        const d = geo.dist(p, q);
        if (d < lim && (!mejor || d < mejor.d)) mejor = { rec: r, i, p: q, d };
      });
      if (r === prefer && mejor) return mejor;
    }
    return mejor;
  }

  /* ---------------- dibujo ---------------- */
  function dibujar() {
    const est = D.estado;
    svg.innerHTML = '';
    const hay = est.recintos.length > 0;
    document.getElementById('vacio').hidden = hay;
    document.getElementById('lienzo').hidden = !hay;
    $herr.hidden = !hay;
    if (!hay) { cerrarPanel(); return; }

    const col = D.colocacion();
    const formas = est.recintos.map(r => ({ r, pts: D.enPlanta(r, col) }));
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const f of formas) for (const p of f.pts) {
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
    }
    const m = 0.9;
    const W = (x1 - x0) + 2 * m, H = (y1 - y0) + 2 * m;
    svg.setAttribute('viewBox', `${x0 - m} ${-(y1 + m)} ${W} ${H}`);
    const caja = svg.getBoundingClientRect();
    const escala = caja.width ? Math.min(caja.width / W, caja.height / H) : 60;   // px por metro
    tx = Math.max(0.08, Math.min(0.5, 12 / escala));                              // letra de ~12 px
    const Y = p => [p[0], -p[1]];

    // grilla de 1 m
    const g = el('g', { class: 'grilla' }, svg);
    for (let x = Math.floor(x0 - m); x <= x1 + m; x++) el('line', { x1: x, y1: -(y1 + m), x2: x, y2: -(y0 - m) }, g);
    for (let y = Math.floor(y0 - m); y <= y1 + m; y++) el('line', { x1: x0 - m, y1: -y, x2: x1 + m, y2: -y }, g);

    const esSel = (tipo, id, i) => sel && sel.tipo === tipo && sel.id === id && (i == null || sel.i === i);

    for (const { r, pts } of formas) {
      const grupo = el('g', { class: 'recinto' + (esSel('recinto', r.id) ? ' sel' : '') }, svg);
      el('polygon', { points: pts.map(p => Y(p).join(',')).join(' '), class: 'relleno', 'data-r': r.id }, grupo);

      // muebles (debajo de los textos)
      r.elementos.forEach((e, k) => {
        const mp = D.mueblePlanta(r, col, e);
        const gm = el('g', { class: 'mueble' + (esSel('mueble', r.id, k) ? ' sel' : ''), 'data-r': r.id, 'data-k': k, 'data-t': 'mueble' }, grupo);
        el('polygon', { points: mp.esquinas.map(p => Y(p).join(',')).join(' ') }, gm);
        if (e.tipo === 'wc') {   // taza: elipse hacia el frente
          const c = mp.centro, a = mp.giro * Math.PI / 180;
          el('ellipse', { cx: c[0] - Math.sin(a) * e.fondo * 0.12, cy: -(c[1] + Math.cos(a) * e.fondo * 0.12), rx: e.ancho * 0.38, ry: e.fondo * 0.3,
            transform: `rotate(${-mp.giro} ${c[0] - Math.sin(a) * e.fondo * 0.12} ${-(c[1] + Math.cos(a) * e.fondo * 0.12)})` }, gm);
        }
        const t = el('text', { x: mp.centro[0], y: -mp.centro[1], class: 'mueble-txt', 'font-size': tx * 0.8, 'dominant-baseline': 'middle' }, gm);
        t.textContent = e.nombre || (D.MUEBLES[e.tipo] || D.MUEBLES.mueble).nombre;
      });

      // nombre y área al centro
      const c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
      const t1 = el('text', { x: c[0], y: -c[1], class: 'nombre', 'font-size': tx * 1.15, 'data-r': r.id }, grupo);
      t1.textContent = r.nombre;
      const t2 = el('text', { x: c[0], y: -c[1] + tx * 1.4, class: 'sub', 'font-size': tx * 0.9, 'data-r': r.id }, grupo);
      t2.textContent = fmt(Math.abs(geo.area(pts))) + ' m²  ·  h ' + (r.altura == null ? fmt(D.ALTURA_SUPUESTA) + '?' : fmt(r.altura));

      // lados
      pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length];
        el('line', { x1: a[0], y1: -a[1], x2: b[0], y2: -b[1], class: 'muro' + (esSel('arista', r.id, i) ? ' sel' : '') }, grupo);
        el('line', { x1: a[0], y1: -a[1], x2: b[0], y2: -b[1], class: 'toque', 'data-r': r.id, 'data-i': i, 'data-t': 'arista' }, grupo);
        const L = geo.dist(a, b);
        if (L < 0.05) return;
        const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L;   // normal hacia afuera (antihorario)
        const mx = (a[0] + b[0]) / 2 + nx * tx * 1.1, my = (a[1] + b[1]) / 2 + ny * tx * 1.1;
        const medida = r.medidas[i];
        const choca = medida && Math.abs(L - medida) > 0.02;
        texto(grupo, mx, my, a, b, medida ? (choca ? `${fmt(medida)}! (${fmt(L)})` : fmt(L)) : '≈' + fmt(L), 'cota' + (medida ? ' huincha' : '') + (choca ? ' choca' : ''), tx, { 'data-r': r.id, 'data-i': i, 'data-t': 'arista' });
      });

      // vanos
      r.vanos.forEach((v, k) => {
        const pv = D.posVano(pts, v);
        el('line', { x1: pv.p0[0], y1: -pv.p0[1], x2: pv.p1[0], y2: -pv.p1[1], class: 'hueco' }, grupo);
        const cls = (v.tipo === 'puerta' ? 'puerta' : 'ventana') + (esSel('vano', r.id, k) ? ' sel' : '');
        if (v.tipo === 'puerta') {
          const L = geo.dist(pv.p0, pv.p1) || 0.01;
          const u = [(pv.p1[0] - pv.p0[0]) / L, (pv.p1[1] - pv.p0[1]) / L];
          const adentro = [-u[1], u[0]];
          const h = [pv.p0[0] + adentro[0] * L, pv.p0[1] + adentro[1] * L];
          el('line', { x1: pv.p0[0], y1: -pv.p0[1], x2: h[0], y2: -h[1], class: cls }, grupo);
          el('path', { d: `M ${h[0]} ${-h[1]} A ${L} ${L} 0 0 1 ${pv.p1[0]} ${-pv.p1[1]}`, class: cls + ' arco' }, grupo);
        } else {
          el('line', { x1: pv.p0[0], y1: -pv.p0[1], x2: pv.p1[0], y2: -pv.p1[1], class: cls }, grupo);
        }
        el('line', { x1: pv.p0[0], y1: -pv.p0[1], x2: pv.p1[0], y2: -pv.p1[1], class: 'toque vano', 'data-r': r.id, 'data-k': k, 'data-t': 'vano' }, grupo);
      });

      // cotas
      r.cotas.forEach((cta, k) => {
        const [a, b] = D.extremosCota(r, col, cta, pts);
        const L = geo.dist(a, b);
        if (L < 0.02) return;
        const gc = el('g', { class: 'cota-l' + (esSel('cota', r.id, k) ? ' sel' : '') }, grupo);
        el('line', { x1: a[0], y1: -a[1], x2: b[0], y2: -b[1] }, gc);
        const nx = (b[1] - a[1]) / L * tx * 0.4, ny = -(b[0] - a[0]) / L * tx * 0.4;
        for (const p of [a, b]) el('line', { x1: p[0] - nx, y1: -(p[1] - ny), x2: p[0] + nx, y2: -(p[1] + ny) }, gc);
        el('line', { x1: a[0], y1: -a[1], x2: b[0], y2: -b[1], class: 'toque', 'data-r': r.id, 'data-k': k, 'data-t': 'cota' }, gc);
        const mx = (a[0] + b[0]) / 2 - nx * 1.6, my = (a[1] + b[1]) / 2 - ny * 1.6;
        const etiqueta = (cta.valor ? fmt(cta.valor) : '≈' + fmt(L)) + (cta.texto ? ' ' + cta.texto : '');
        texto(gc, mx, my, a, b, etiqueta, 'cota-txt' + (cta.valor ? ' huincha' : ''), tx * 0.9, { 'data-r': r.id, 'data-k': k, 'data-t': 'cota' });
      });

      // notas
      r.notas.forEach((n, k) => {
        const p = D.aPlanta(r, col, n.p);
        const gn = el('g', { class: 'nota' + (esSel('nota', r.id, k) ? ' sel' : ''), 'data-r': r.id, 'data-k': k, 'data-t': 'nota' }, grupo);
        el('circle', { cx: p[0], cy: -p[1], r: tx * 0.35 }, gn);
        const t = el('text', { x: p[0] + tx * 0.6, y: -p[1], class: 'nota-txt', 'font-size': tx * 0.9, 'dominant-baseline': 'middle' }, gn);
        t.textContent = n.texto || 'Nota ' + (k + 1);
      });
    }

    if (cotaInicio) {
      el('circle', { cx: cotaInicio.p[0], cy: -cotaInicio.p[1], r: tx * 0.4, class: 'marca' }, svg);
    }
  }

  function texto(padre, mx, my, a, b, contenido, cls, tam, datos) {
    let ang = Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180 / Math.PI;
    if (ang > 90) ang -= 180;
    if (ang < -90) ang += 180;
    const t = el('text', Object.assign({
      x: mx, y: -my, class: cls, 'font-size': tam, transform: `rotate(${ang} ${mx} ${-my})`, 'dominant-baseline': 'middle'
    }, datos), padre);
    t.textContent = contenido;
    return t;
  }

  /* ---------------- interacción ---------------- */
  function elegirModo(m) {
    modo = m; cotaInicio = null;
    $herr.querySelectorAll('[data-modo]').forEach(b => b.setAttribute('aria-pressed', b.dataset.modo === m ? 'true' : 'false'));
    const ayuda = {
      elegir: '', nota: 'Toca donde va la nota', cota: 'Toca el primer extremo (se pega a las esquinas)',
      mueble: 'Toca donde va el mueble'
    };
    document.getElementById('ayuda-modo').textContent = ayuda[m];
    if (m === 'mueble') panelMueblesNuevo();
    else if (m !== 'elegir') cerrarPanel();
    dibujar();
  }

  // Arrastrar muebles y notas; tocar para elegir.
  let arrastre = null;
  svg.addEventListener('pointerdown', ev => {
    arrastre = null;
    if (modo !== 'elegir') return;
    const g = ev.target.closest('[data-t="mueble"],[data-t="nota"]');
    if (!g) return;
    const r = D.estado.recintos.find(x => x.id === g.dataset.r);
    const k = +g.dataset.k;
    const obj = g.dataset.t === 'mueble' ? r.elementos[k] : r.notas[k];
    arrastre = { r, k, tipo: g.dataset.t, obj, p0: enPlantaDe(ev), orig: (g.dataset.t === 'mueble' ? obj.c : obj.p).slice(), movio: false };
    svg.setPointerCapture(ev.pointerId);
  });
  svg.addEventListener('pointermove', ev => {
    if (!arrastre) return;
    const p = enPlantaDe(ev);
    const d = [p[0] - arrastre.p0[0], p[1] - arrastre.p0[1]];
    if (!arrastre.movio && Math.hypot(...d) < 8 * mpp()) return;
    arrastre.movio = true;
    const col = D.colocacion();
    const o = D.aPlanta(arrastre.r, col, arrastre.orig);
    const nuevo = D.dePlanta(arrastre.r, col, [o[0] + d[0], o[1] + d[1]]);
    if (arrastre.tipo === 'mueble') arrastre.obj.c = nuevo; else arrastre.obj.p = nuevo;
    dibujar();
  });
  svg.addEventListener('pointercancel', () => {
    if (arrastre && arrastre.movio) D.guardar();
    arrastre = null; ultimoArrastre = null;
  });
  svg.addEventListener('pointerup', () => {
    if (arrastre && arrastre.movio) { D.guardar(); arrastre.fin = Date.now(); }
    ultimoArrastre = arrastre; arrastre = null;
  });
  let ultimoArrastre = null;

  svg.addEventListener('click', ev => {
    if (ultimoArrastre && ultimoArrastre.movio && Date.now() - ultimoArrastre.fin < 300) { seleccionar({ tipo: ultimoArrastre.tipo, id: ultimoArrastre.r.id, i: ultimoArrastre.k }); return; }
    const col = D.colocacion();
    const p = enPlantaDe(ev);
    if (modo === 'nota') {
      const r = piezaEn(p, col); if (!r) return;
      r.notas.push({ id: D.nuevoId('n'), texto: '', p: D.dePlanta(r, col, p) });
      D.guardar(); modo = 'elegir'; elegirModo('elegir');
      seleccionar({ tipo: 'nota', id: r.id, i: r.notas.length - 1 });
      return;
    }
    if (modo === 'cota') {
      const v = verticeCerca(p, col, cotaInicio ? cotaInicio.rec : piezaEn(p, col));
      const punto = v ? { rec: v.rec, i: v.i, p: v.p } : { rec: piezaEn(p, col), i: null, p };
      if (!punto.rec) return;
      if (!cotaInicio) { cotaInicio = punto; document.getElementById('ayuda-modo').textContent = 'Ahora el otro extremo'; dibujar(); return; }
      const r = cotaInicio.rec;
      const mismo = v && cotaInicio.i != null && v.rec === r && v.i !== cotaInicio.i;
      if (geo.dist(cotaInicio.p, punto.p) < 0.05) return;
      r.cotas.push({
        id: D.nuevoId('c'), a: D.dePlanta(r, col, cotaInicio.p), b: D.dePlanta(r, col, punto.p),
        ai: mismo ? cotaInicio.i : null, bi: mismo ? v.i : null, valor: null, texto: ''
      });
      D.guardar(); elegirModo('elegir');
      seleccionar({ tipo: 'cota', id: r.id, i: r.cotas.length - 1 });
      return;
    }
    if (modo === 'mueble') {
      const r = piezaEn(p, col); if (!r) return;
      const t = D.MUEBLES[tipoMueble] || D.MUEBLES.mueble;
      r.elementos.push({ id: D.nuevoId('e'), tipo: tipoMueble, c: D.dePlanta(r, col, p), ancho: t.ancho, fondo: t.fondo, ang: -col[r.sesion].ang });
      D.guardar(); elegirModo('elegir');
      seleccionar({ tipo: 'mueble', id: r.id, i: r.elementos.length - 1 });
      return;
    }
    // elegir
    const t = ev.target.closest('[data-t]') || ev.target.closest('[data-r]');
    if (!t) { cerrarPanel(); dibujar(); return; }
    const id = t.dataset.r, tipo = t.dataset.t;
    if (tipo === 'arista') seleccionar({ tipo, id, i: +t.dataset.i });
    else if (tipo) seleccionar({ tipo, id, i: +t.dataset.k });
    else seleccionar({ tipo: 'recinto', id });
  });

  function seleccionar(s) { sel = s; dibujar(); abrirPanel(); }
  function cerrarPanel() { sel = null; panel.hidden = true; panel.innerHTML = ''; document.body.classList.remove('con-panel'); }

  // Revisa una medida de huincha: metros, no centímetros, y no muy lejos de lo medido.
  function revisarMedida(v, referencia, boton) {
    if (v == null) return true;
    if (v > 20) { avisoPanel('¿Está en centímetros? Escríbela en metros, por ejemplo 4,20.'); return false; }
    if (referencia > 0 && Math.abs(v - referencia) / referencia > 0.25 && !boton.dataset.ok) {
      boton.dataset.ok = 1;
      avisoPanel(`Es muy distinta de lo medido (${fmt(referencia)} m). Si está bien, toca Guardar otra vez.`);
      return false;
    }
    return true;
  }
  function avisoPanel(t) {
    let p = document.getElementById('p-aviso');
    if (!p) { p = document.createElement('p'); p.id = 'p-aviso'; p.className = 'dato alerta'; panel.querySelector('.acciones').before(p); }
    p.textContent = t;
  }

  /* ---------------- paneles ---------------- */
  function opcionesMuebles(actual) {
    return Object.entries(D.MUEBLES).map(([k, v]) => `<option value="${k}" ${k === actual ? 'selected' : ''}>${v.nombre}</option>`).join('');
  }

  function panelMueblesNuevo() {
    sel = null;
    panel.innerHTML = `<h3>Agregar mueble</h3>
      <label>Qué es <select id="p-tipo-nuevo">${opcionesMuebles(tipoMueble)}</select></label>
      <p class="dato">Toca en el plano donde va. Después lo mueves arrastrándolo y le ajustas la medida.</p>
      <button class="cerrar" id="p-cerrar" aria-label="Cerrar">×</button>`;
    panel.hidden = false;
    document.body.classList.add('con-panel');
    document.getElementById('p-tipo-nuevo').onchange = e => { tipoMueble = e.target.value; };
    document.getElementById('p-cerrar').onclick = () => { cerrarPanel(); elegirModo('elegir'); };
  }

  function abrirPanel() {
    const r = sel && D.estado.recintos.find(x => x.id === sel.id);
    if (!r) return cerrarPanel();
    const col = D.colocacion();
    const pts = D.enPlanta(r, col);
    let html = '';
    if (sel.tipo === 'recinto') {
      html = `
        <h3>Pieza</h3>
        <label>Nombre <input id="p-nombre" value="${esc(r.nombre)}" maxlength="40"></label>
        <label>Altura de piso a cielo (m) <input id="p-altura" inputmode="decimal" value="${r.altura == null ? '' : fmt(r.altura)}" placeholder="${fmt(D.ALTURA_SUPUESTA)} si no la mides"></label>
        <label class="fila"><input type="checkbox" id="p-rectos" ${r.rectos ? 'checked' : ''}> Enderezar esquinas cercanas a 90°</label>
        <p class="dato">${pts.length} lados · ${fmt(Math.abs(geo.area(pts)))} m² · ${r.medidas.filter(Boolean).length + r.cotas.filter(c => c.valor && c.ai != null).length} medidas de huincha</p>
        ${D.conflictos(r).length ? `<p class="dato alerta">Estas medidas no calzan entre sí y el plano no puede cumplirlas todas: ${D.conflictos(r).map(c => `${c.que} ${fmt(c.medida)} m (queda ${fmt(c.plano)})`).join(', ')}. Revisa si alguna está mal anotada.</p>` : ''}
        <div class="acciones"><button class="btn" id="p-borrar">Borrar pieza</button><button class="btn primario" id="p-ok">Listo</button></div>`;
    } else if (sel.tipo === 'arista') {
      const L = geo.dist(pts[sel.i], pts[(sel.i + 1) % pts.length]);
      const Lc = geo.dist(r.ar[sel.i], r.ar[(sel.i + 1) % r.ar.length]);
      html = `
        <h3>${esc(r.nombre)} · lado ${sel.i + 1}</h3>
        <p class="dato">Medido: ${fmt(Lc)} m · en el plano: ${fmt(L)} m</p>
        <label>Medida con huincha (m) <input id="p-medida" inputmode="decimal" value="${r.medidas[sel.i] ? fmt(r.medidas[sel.i]) : ''}" placeholder="por ejemplo ${fmt(Lc)}"></label>
        <div class="acciones"><button class="btn" id="p-quitar">Quitar medida</button><button class="btn" id="p-vano">Agregar vano aquí</button><button class="btn primario" id="p-ok">Guardar</button></div>`;
    } else if (sel.tipo === 'vano') {
      const v = r.vanos[sel.i];
      if (!v) return cerrarPanel();
      html = `
        <h3>${v.tipo === 'puerta' ? 'Puerta' : 'Ventana'} · ${esc(r.nombre)}</h3>
        <label>Tipo <select id="p-tipo"><option value="puerta" ${v.tipo === 'puerta' ? 'selected' : ''}>Puerta</option><option value="ventana" ${v.tipo === 'ventana' ? 'selected' : ''}>Ventana</option></select></label>
        <label>Distancia desde la esquina ${v.arista + 1} del lado ${v.arista + 1}, yendo hacia la esquina ${(v.arista + 1) % pts.length + 1} (m) <input id="p-t" inputmode="decimal" value="${fmt(v.t)}"></label>
        <label>Ancho (m) <input id="p-ancho" inputmode="decimal" value="${fmt(v.ancho)}"></label>
        <label>Antepecho (m) <input id="p-antepecho" inputmode="decimal" value="${fmt(v.antepecho)}"></label>
        <label>Alto del vano (m) <input id="p-alto" inputmode="decimal" value="${fmt(v.alto)}"></label>
        <div class="acciones"><button class="btn" id="p-borrar">Borrar</button><button class="btn primario" id="p-ok">Guardar</button></div>`;
    } else if (sel.tipo === 'nota') {
      const n = r.notas[sel.i];
      if (!n) return cerrarPanel();
      html = `
        <h3>Nota · ${esc(r.nombre)}</h3>
        <label>Texto <input id="p-texto" value="${esc(n.texto)}" maxlength="120" placeholder="por ejemplo: enchufe, humedad, viga a la vista"></label>
        <p class="dato">Arrástrala en el plano para moverla.</p>
        <div class="acciones"><button class="btn" id="p-borrar">Borrar</button><button class="btn primario" id="p-ok">Guardar</button></div>`;
    } else if (sel.tipo === 'cota') {
      const c = r.cotas[sel.i];
      if (!c) return cerrarPanel();
      const [a, b] = D.extremosCota(r, col, c, pts);
      const entreEsquinas = c.ai != null && c.bi != null;
      html = `
        <h3>Cota · ${esc(r.nombre)}</h3>
        <p class="dato">En el plano: ${fmt(geo.dist(a, b))} m. ${entreEsquinas ? 'Va de esquina a esquina: su medida de huincha también corrige el plano (sirve mucho una diagonal).' : 'Es una cota de referencia: no mueve el plano.'}</p>
        <label>Medida con huincha (m) <input id="p-medida" inputmode="decimal" value="${c.valor ? fmt(c.valor) : ''}"></label>
        <label>Qué mide (opcional) <input id="p-texto" value="${esc(c.texto || '')}" maxlength="60" placeholder="por ejemplo: pilar, ancho del pasillo"></label>
        <div class="acciones"><button class="btn" id="p-borrar">Borrar</button><button class="btn primario" id="p-ok">Guardar</button></div>`;
    } else if (sel.tipo === 'mueble') {
      const e = r.elementos[sel.i];
      if (!e) return cerrarPanel();
      const giro = D.mueblePlanta(r, col, e).giro;
      html = `
        <h3>${esc(e.nombre || (D.MUEBLES[e.tipo] || D.MUEBLES.mueble).nombre)} · ${esc(r.nombre)}</h3>
        <label>Qué es <select id="p-tipo">${opcionesMuebles(e.tipo)}</select></label>
        <label>Nombre (opcional) <input id="p-texto" value="${esc(e.nombre || '')}" maxlength="40" placeholder="${esc((D.MUEBLES[e.tipo] || D.MUEBLES.mueble).nombre)}"></label>
        <div class="dos"><label>Ancho (m) <input id="p-ancho" inputmode="decimal" value="${fmt(e.ancho)}"></label>
        <label>Fondo (m) <input id="p-fondo" inputmode="decimal" value="${fmt(e.fondo)}"></label></div>
        <p class="dato">Giro: ${Math.round(((giro % 360) + 360) % 360)}°. Arrástralo en el plano para moverlo.</p>
        <div class="acciones"><button class="btn" id="p-borrar">Borrar</button><button class="btn" id="p-girar">Girar 90°</button><button class="btn primario" id="p-ok">Guardar</button></div>`;
    }
    panel.innerHTML = html + '<button class="cerrar" id="p-cerrar" aria-label="Cerrar">×</button>';
    panel.hidden = false;
    document.body.classList.add('con-panel');
    const $ = id => document.getElementById(id);
    $('p-cerrar').onclick = () => { cerrarPanel(); dibujar(); };
    const listo = () => { D.guardar(); cerrarPanel(); dibujar(); };
    const borrarDos = (fn) => {   // borrar pide un segundo toque
      $('p-borrar').onclick = () => {
        if (!$('p-borrar').dataset.ok) { $('p-borrar').dataset.ok = 1; $('p-borrar').textContent = '¿Seguro? Toca otra vez'; return; }
        fn(); listo();
      };
    };

    if (sel.tipo === 'recinto') {
      $('p-ok').onclick = () => {
        r.nombre = $('p-nombre').value.trim() || r.nombre;
        const h = num($('p-altura').value);
        if (h && h > 1 && h < 10) { if (h !== r.altura) { r.altura = h; r.alturaOrigen = 'huincha'; } }
        else if ($('p-altura').value.trim() === '') { r.altura = null; r.alturaOrigen = null; }
        r.rectos = $('p-rectos').checked;
        listo();
      };
      $('p-rectos').onchange = () => {
        const nombre = $('p-nombre').value, altura = $('p-altura').value;
        r.rectos = $('p-rectos').checked; D.guardar(); dibujar(); abrirPanel();
        $('p-nombre').value = nombre; $('p-altura').value = altura;
      };
      borrarDos(() => D.estado.recintos.splice(D.estado.recintos.indexOf(r), 1));
    } else if (sel.tipo === 'arista') {
      const i = sel.i;
      $('p-ok').onclick = () => {
        const v = num($('p-medida').value);
        if (!revisarMedida(v, geo.dist(r.ar[i], r.ar[(i + 1) % r.ar.length]), $('p-ok'))) return;
        r.medidas[i] = v && v > 0.05 ? v : null; listo();
      };
      $('p-quitar').onclick = () => { r.medidas[i] = null; listo(); };
      $('p-vano').onclick = () => {
        const L = geo.dist(pts[i], pts[(i + 1) % pts.length]);
        const ancho = Math.min(0.9, L * 0.8);
        r.vanos.push({ tipo: 'puerta', arista: i, t: Math.max(0, (L - ancho) / 2), ancho, antepecho: 0, alto: 2.0 });
        D.guardar();
        seleccionar({ tipo: 'vano', id: r.id, i: r.vanos.length - 1 });
      };
      $('p-medida').addEventListener('keydown', e => { if (e.key === 'Enter') $('p-ok').click(); });
    } else if (sel.tipo === 'vano') {
      const k = sel.i, v = r.vanos[k];
      $('p-tipo').onchange = () => {
        const d = D.DEF[$('p-tipo').value];
        $('p-antepecho').value = fmt(d.antepecho); $('p-alto').value = fmt(d.alto);
      };
      $('p-ok').onclick = () => {
        v.tipo = $('p-tipo').value;
        const L = geo.dist(pts[v.arista], pts[(v.arista + 1) % pts.length]);
        v.ancho = Math.min(L, Math.max(0.1, num($('p-ancho').value) ?? v.ancho));
        v.t = Math.min(L - v.ancho, Math.max(0, num($('p-t').value) ?? v.t));
        v.antepecho = Math.max(0, num($('p-antepecho').value) ?? v.antepecho);
        v.alto = Math.max(0.1, num($('p-alto').value) ?? v.alto);
        listo();
      };
      borrarDos(() => r.vanos.splice(k, 1));
    } else if (sel.tipo === 'nota') {
      const k = sel.i;
      $('p-ok').onclick = () => { r.notas[k].texto = $('p-texto').value.trim(); listo(); };
      $('p-texto').addEventListener('keydown', e => { if (e.key === 'Enter') $('p-ok').click(); });
      borrarDos(() => r.notas.splice(k, 1));
      if (!r.notas[k].texto) setTimeout(() => $('p-texto') && $('p-texto').focus(), 50);
    } else if (sel.tipo === 'cota') {
      const k = sel.i;
      $('p-ok').onclick = () => {
        const v = num($('p-medida').value);
        const [ca, cb] = D.extremosCota(r, D.colocacion(), r.cotas[k]);
        if (!revisarMedida(v, geo.dist(ca, cb), $('p-ok'))) return;
        r.cotas[k].valor = v && v > 0.02 ? v : null;
        r.cotas[k].texto = $('p-texto').value.trim();
        listo();
      };
      borrarDos(() => r.cotas.splice(k, 1));
    } else if (sel.tipo === 'mueble') {
      const k = sel.i, e = r.elementos[k];
      $('p-tipo').onchange = () => {
        const t = D.MUEBLES[$('p-tipo').value];
        $('p-ancho').value = fmt(t.ancho); $('p-fondo').value = fmt(t.fondo);
        $('p-texto').placeholder = t.nombre;
      };
      $('p-girar').onclick = () => { e.ang += Math.PI / 2; D.guardar(); dibujar(); abrirPanel(); };
      $('p-ok').onclick = () => {
        e.tipo = $('p-tipo').value;
        e.nombre = $('p-texto').value.trim() || undefined;
        e.ancho = Math.max(0.05, num($('p-ancho').value) ?? e.ancho);
        e.fondo = Math.max(0.05, num($('p-fondo').value) ?? e.fondo);
        listo();
      };
      borrarDos(() => r.elementos.splice(k, 1));
    }
  }

  /* ---------------- pieza con huincha (sin cámara) ---------------- */
  // Se dibuja la pieza dando la vuelta: largo de cada lado y hacia dónde se gira en cada esquina.
  function panelHuincha() {
    cerrarPanel(); elegirModo('elegir');
    const filas = [{ largo: '', giro: 90 }, { largo: '', giro: 90 }, { largo: '', giro: 90 }];
    let nombreH = 'Pieza ' + (D.estado.recintos.length + 1), alturaH = '';
    const giros = [[90, 'izquierda 90°'], [-90, 'derecha 90°'], [45, 'izquierda 45°'], [-45, 'derecha 45°'], [135, 'izquierda 135°'], [-135, 'derecha 135°']];
    function pintar() {
      panel.innerHTML = `<h3>Pieza con huincha</h3>
        <p class="dato">Párate en una esquina y da la vuelta a la pieza. Anota el largo de cada lado y hacia dónde giras al llegar a la esquina siguiente. El último lado lo cierra la app (no hace falta medirlo).</p>
        <label>Nombre <input id="h-nombre" value="${esc(nombreH)}" maxlength="40"></label>
        ${filas.map((f, i) => `<div class="dos lado"><label>Lado ${i + 1} (m) <input data-i="${i}" class="h-largo" inputmode="decimal" value="${esc(f.largo)}"></label>
          <label>Luego gira <select data-i="${i}" class="h-giro">${giros.map(([g, t]) => `<option value="${g}" ${g === f.giro ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>`).join('')}
        <label>Altura piso a cielo (m, opcional) <input id="h-altura" inputmode="decimal" value="${esc(alturaH)}"></label>
        <div class="acciones"><button class="btn" id="h-mas">+ Lado</button><button class="btn primario" id="h-crear">Crear pieza</button></div>
        <p class="dato" id="h-error"></p>
        <button class="cerrar" id="p-cerrar" aria-label="Cerrar">×</button>`;
      panel.hidden = false;
      document.body.classList.add('con-panel');
      const $ = id => document.getElementById(id);
      panel.querySelectorAll('.h-largo').forEach(i => i.oninput = () => { filas[+i.dataset.i].largo = i.value; });
      panel.querySelectorAll('.h-giro').forEach(s => s.onchange = () => { filas[+s.dataset.i].giro = +s.value; });
      $('p-cerrar').onclick = cerrarPanel;
      $('h-nombre').oninput = e => { nombreH = e.target.value; };
      $('h-altura').oninput = e => { alturaH = e.target.value; };
      $('h-mas').onclick = () => { filas.push({ largo: '', giro: 90 }); pintar(); };
      $('h-crear').onclick = () => {
        const todos = filas.map(f => ({ largo: num(f.largo), giro: f.giro }));
        let fin = todos.length; while (fin > 0 && !(todos[fin - 1].largo > 0.05)) fin--;
        const lados = todos.slice(0, fin);
        if (lados.some(l => !(l.largo > 0.05))) { $('h-error').textContent = 'Hay un lado vacío entre medio: complétalo o bórralo.'; return; }
        if (lados.some(l => l.largo > 30)) { $('h-error').textContent = 'Algún largo parece estar en centímetros: escríbelo en metros, por ejemplo 4,20.'; return; }
        if (lados.length < 2) { $('h-error').textContent = 'Anota al menos dos lados.'; return; }
        const pts = [[0, 0]];
        let ang = 0;
        lados.forEach((l, i) => {
          const p = pts[pts.length - 1];
          pts.push([p[0] + Math.cos(ang) * l.largo, p[1] + Math.sin(ang) * l.largo]);
          ang += l.giro * Math.PI / 180;
        });
        const per = lados.reduce((s, l) => s + l.largo, 0);
        const ultimo = pts[pts.length - 1];
        const cierra = geo.dist(ultimo, pts[0]) < Math.max(0.03, per * 0.03);
        if (cierra) pts.pop();
        if (pts.length < 3 || Math.abs(geo.area(pts)) < 0.3) { $('h-error').textContent = 'Con esos lados y giros no se forma una pieza: revisa los giros.'; return; }
        const medidas = pts.map((_, i) => (i < lados.length ? lados[i].largo : null));
        const h = num($('h-altura').value);
        const rec = D.agregarRecinto({
          nombre: $('h-nombre').value.trim() || undefined, sesion: D.nuevoId('h'), ar: pts, medidas,
          rectos: true, altura: h && h > 1 ? h : null, alturaOrigen: h && h > 1 ? 'huincha' : null
        });
        if (!$('h-nombre').value.trim()) rec.nombre = 'Pieza ' + D.estado.recintos.length;
        D.guardar();
        cerrarPanel(); dibujar();
        seleccionar({ tipo: 'recinto', id: rec.id });
      };
    }
    pintar();
  }

  $herr.querySelectorAll('[data-modo]').forEach(b => b.addEventListener('click', () => elegirModo(modo === b.dataset.modo ? 'elegir' : b.dataset.modo)));
  window.addEventListener('resize', () => dibujar());

  LV.plano = { dibujar, cerrarPanel, panelHuincha };
})(window.LV);
