/* Levantamiento · el plano en SVG y los paneles para corregirlo. */
(function (LV) {
  'use strict';
  const geo = LV.geo, D = LV.datos;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.getElementById('svg');
  const panel = document.getElementById('panel');
  let sel = null;   // {tipo:'recinto'|'arista'|'vano', id, i}

  const fmt = v => (v == null || isNaN(v)) ? '—' : v.toFixed(2).replace('.', ',');
  const num = s => { const v = parseFloat(String(s).replace(',', '.')); return isFinite(v) ? v : null; };

  function el(nombre, attrs, padre) {
    const e = document.createElementNS(NS, nombre);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (padre) padre.appendChild(e);
    return e;
  }

  function dibujar() {
    const est = D.estado;
    svg.innerHTML = '';
    document.getElementById('vacio').hidden = est.recintos.length > 0;
    document.getElementById('lienzo').hidden = est.recintos.length === 0;
    if (!est.recintos.length) { cerrarPanel(); return; }

    const col = D.colocacion();
    const formas = est.recintos.map(r => ({ r, pts: D.enPlanta(r, col) }));
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const f of formas) for (const p of f.pts) {
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
    }
    const m = 0.9;
    const W = (x1 - x0) + 2 * m, H = (y1 - y0) + 2 * m;
    svg.setAttribute('viewBox', `${x0 - m} ${-(y1 + m)} ${W} ${H}`);
    const tx = Math.max(0.16, Math.min(0.32, Math.max(W, H) / 32));   // tamaño de letra en metros
    const Y = p => [p[0], -p[1]];

    // grilla de 1 m
    const g = el('g', { class: 'grilla' }, svg);
    for (let x = Math.floor(x0 - m); x <= x1 + m; x++) el('line', { x1: x, y1: -(y1 + m), x2: x, y2: -(y0 - m) }, g);
    for (let y = Math.floor(y0 - m); y <= y1 + m; y++) el('line', { x1: x0 - m, y1: -y, x2: x1 + m, y2: -y }, g);

    for (const { r, pts } of formas) {
      const grupo = el('g', { class: 'recinto' + (sel && sel.id === r.id && sel.tipo === 'recinto' ? ' sel' : '') }, svg);
      const poly = el('polygon', { points: pts.map(p => Y(p).join(',')).join(' '), class: 'relleno' }, grupo);
      poly.addEventListener('click', () => seleccionar({ tipo: 'recinto', id: r.id }));

      // nombre y área al centro
      const c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
      const t1 = el('text', { x: c[0], y: -c[1], class: 'nombre', 'font-size': tx * 1.15 }, grupo);
      t1.textContent = r.nombre;
      const t2 = el('text', { x: c[0], y: -c[1] + tx * 1.4, class: 'sub', 'font-size': tx * 0.9 }, grupo);
      t2.textContent = fmt(Math.abs(geo.area(pts))) + ' m²  ·  h ' + (r.altura == null ? D.ALTURA_SUPUESTA.toFixed(2).replace('.', ',') + '?' : fmt(r.altura));
      [t1, t2].forEach(t => t.addEventListener('click', () => seleccionar({ tipo: 'recinto', id: r.id })));

      // lados
      pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length];
        const esSel = sel && sel.tipo === 'arista' && sel.id === r.id && sel.i === i;
        el('line', { x1: a[0], y1: -a[1], x2: b[0], y2: -b[1], class: 'muro' + (esSel ? ' sel' : '') }, grupo);
        const toque = el('line', { x1: a[0], y1: -a[1], x2: b[0], y2: -b[1], class: 'toque' }, grupo);
        toque.addEventListener('click', ev => { ev.stopPropagation(); seleccionar({ tipo: 'arista', id: r.id, i }); });
        const L = geo.dist(a, b);
        if (L < 0.05) return;
        const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L;   // normal hacia afuera (antihorario)
        const mx = (a[0] + b[0]) / 2 + nx * tx * 1.1, my = (a[1] + b[1]) / 2 + ny * tx * 1.1;
        let ang = Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180 / Math.PI;
        if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
        const medida = r.medidas[i];
        const t = el('text', {
          x: mx, y: -my, class: 'cota' + (medida ? ' huincha' : ''), 'font-size': tx,
          transform: `rotate(${ang} ${mx} ${-my})`, 'dominant-baseline': 'middle'
        }, grupo);
        t.textContent = medida ? fmt(L) : '≈' + fmt(L);
        t.addEventListener('click', ev => { ev.stopPropagation(); seleccionar({ tipo: 'arista', id: r.id, i }); });
      });

      // vanos
      r.vanos.forEach((v, k) => {
        const pv = D.posVano(pts, v);
        const esSel = sel && sel.tipo === 'vano' && sel.id === r.id && sel.i === k;
        el('line', { x1: pv.p0[0], y1: -pv.p0[1], x2: pv.p1[0], y2: -pv.p1[1], class: 'hueco' }, grupo);
        const cls = (v.tipo === 'puerta' ? 'puerta' : 'ventana') + (esSel ? ' sel' : '');
        if (v.tipo === 'puerta') {
          // hoja abierta a 90° hacia adentro y su arco
          const L = geo.dist(pv.p0, pv.p1) || 0.01;
          const u = [(pv.p1[0] - pv.p0[0]) / L, (pv.p1[1] - pv.p0[1]) / L];
          const adentro = [-u[1], u[0]];
          const h = [pv.p0[0] + adentro[0] * L, pv.p0[1] + adentro[1] * L];
          el('line', { x1: pv.p0[0], y1: -pv.p0[1], x2: h[0], y2: -h[1], class: cls }, grupo);
          el('path', { d: `M ${h[0]} ${-h[1]} A ${L} ${L} 0 0 1 ${pv.p1[0]} ${-pv.p1[1]}`, class: cls + ' arco' }, grupo);
        } else {
          el('line', { x1: pv.p0[0], y1: -pv.p0[1], x2: pv.p1[0], y2: -pv.p1[1], class: cls }, grupo);
        }
        const toque = el('line', { x1: pv.p0[0], y1: -pv.p0[1], x2: pv.p1[0], y2: -pv.p1[1], class: 'toque vano' }, grupo);
        toque.addEventListener('click', ev => { ev.stopPropagation(); seleccionar({ tipo: 'vano', id: r.id, i: k }); });
      });
    }
  }

  function seleccionar(s) { sel = s; dibujar(); abrirPanel(); }
  function cerrarPanel() { sel = null; panel.hidden = true; panel.innerHTML = ''; }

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
        <p class="dato">${pts.length} lados · ${fmt(Math.abs(geo.area(pts)))} m² · ${r.medidas.filter(Boolean).length} medidas de huincha</p>
        <div class="acciones"><button class="btn" id="p-borrar">Borrar pieza</button><button class="btn primario" id="p-ok">Listo</button></div>`;
    } else if (sel.tipo === 'arista') {
      const L = geo.dist(pts[sel.i], pts[(sel.i + 1) % pts.length]);
      const Lc = geo.dist(r.ar[sel.i], r.ar[(sel.i + 1) % r.ar.length]);
      html = `
        <h3>${esc(r.nombre)} · lado ${sel.i + 1}</h3>
        <p class="dato">Cámara: ${fmt(Lc)} m · en el plano: ${fmt(L)} m</p>
        <label>Medida con huincha (m) <input id="p-medida" inputmode="decimal" value="${r.medidas[sel.i] ? fmt(r.medidas[sel.i]) : ''}" placeholder="por ejemplo ${fmt(Lc)}"></label>
        <div class="acciones"><button class="btn" id="p-quitar">Quitar medida</button><button class="btn" id="p-vano">Agregar vano aquí</button><button class="btn primario" id="p-ok">Guardar</button></div>`;
    } else {
      const v = r.vanos[sel.i];
      html = `
        <h3>${v.tipo === 'puerta' ? 'Puerta' : 'Ventana'} · ${esc(r.nombre)}</h3>
        <label>Tipo <select id="p-tipo"><option value="puerta" ${v.tipo === 'puerta' ? 'selected' : ''}>Puerta</option><option value="ventana" ${v.tipo === 'ventana' ? 'selected' : ''}>Ventana</option></select></label>
        <label>Distancia desde la esquina (m) <input id="p-t" inputmode="decimal" value="${fmt(v.t)}"></label>
        <label>Ancho (m) <input id="p-ancho" inputmode="decimal" value="${fmt(v.ancho)}"></label>
        <label>Antepecho (m) <input id="p-antepecho" inputmode="decimal" value="${fmt(v.antepecho)}"></label>
        <label>Alto del vano (m) <input id="p-alto" inputmode="decimal" value="${fmt(v.alto)}"></label>
        <div class="acciones"><button class="btn" id="p-borrar">Borrar</button><button class="btn primario" id="p-ok">Guardar</button></div>`;
    }
    panel.innerHTML = html + '<button class="cerrar" id="p-cerrar" aria-label="Cerrar">×</button>';
    panel.hidden = false;
    const $ = id => document.getElementById(id);
    $('p-cerrar').onclick = cerrarPanel;

    if (sel.tipo === 'recinto') {
      $('p-ok').onclick = () => {
        r.nombre = $('p-nombre').value.trim() || r.nombre;
        const h = num($('p-altura').value);
        if (h && h > 1 && h < 10) { if (h !== r.altura) { r.altura = h; r.alturaOrigen = 'huincha'; } }
        else if ($('p-altura').value.trim() === '') { r.altura = null; r.alturaOrigen = null; }
        r.rectos = $('p-rectos').checked;
        D.guardar(); cerrarPanel(); dibujar();
      };
      $('p-rectos').onchange = () => { r.rectos = $('p-rectos').checked; D.guardar(); dibujar(); abrirPanel(); };
      $('p-borrar').onclick = () => {
        if (!$('p-borrar').dataset.ok) { $('p-borrar').dataset.ok = 1; $('p-borrar').textContent = '¿Seguro? Toca otra vez'; return; }
        D.estado.recintos.splice(D.estado.recintos.indexOf(r), 1); D.guardar(); cerrarPanel(); dibujar();
      };
    } else if (sel.tipo === 'arista') {
      const i = sel.i;
      $('p-ok').onclick = () => {
        const v = num($('p-medida').value);
        r.medidas[i] = v && v > 0.05 ? v : null;
        D.guardar(); cerrarPanel(); dibujar();
      };
      $('p-quitar').onclick = () => { r.medidas[i] = null; D.guardar(); cerrarPanel(); dibujar(); };
      $('p-vano').onclick = () => {
        const L = geo.dist(pts[i], pts[(i + 1) % pts.length]);
        const ancho = Math.min(0.9, L * 0.8);
        r.vanos.push({ tipo: 'puerta', arista: i, t: Math.max(0, (L - ancho) / 2), ancho, antepecho: 0, alto: 2.0 });
        D.guardar();
        seleccionar({ tipo: 'vano', id: r.id, i: r.vanos.length - 1 });
      };
      setTimeout(() => $('p-medida').focus(), 50);
    } else {
      const k = sel.i, v = r.vanos[k];
      $('p-tipo').onchange = () => {
        const d = D.DEF[$('p-tipo').value];
        $('p-antepecho').value = fmt(d.antepecho); $('p-alto').value = fmt(d.alto);
      };
      $('p-ok').onclick = () => {
        v.tipo = $('p-tipo').value;
        v.t = Math.max(0, num($('p-t').value) ?? v.t);
        v.ancho = Math.max(0.1, num($('p-ancho').value) ?? v.ancho);
        v.antepecho = Math.max(0, num($('p-antepecho').value) ?? v.antepecho);
        v.alto = Math.max(0.1, num($('p-alto').value) ?? v.alto);
        D.guardar(); cerrarPanel(); dibujar();
      };
      $('p-borrar').onclick = () => { r.vanos.splice(k, 1); D.guardar(); cerrarPanel(); dibujar(); };
    }
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  LV.plano = { dibujar, cerrarPanel };
})(window.LV);
