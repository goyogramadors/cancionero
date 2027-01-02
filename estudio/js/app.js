/* ============================================================
   Mini Estudio — interfaz.
   ============================================================ */
(function () {
  'use strict';
  var ME = window.ME, U = ME.util, P = ME.proyecto, A = ME.audio, M = ME.motor, R = ME.grabadora, $ = U.$;

  var ICONOS = { voz: '🎤', guitarra: '🎸', piano: '🎹', bajo: '🎻', bateria: '🥁', otro: '🎵' };
  var NOMBRES_INST = { voz: 'Voz', guitarra: 'Guitarra', piano: 'Piano', bajo: 'Bajo', bateria: 'Batería', otro: 'Otro' };
  var PRESETS = [
    { n: 'Natural', fx: { limpiar: 0, comp: 0, brillo: 0, reverb: 0 } },
    { n: 'Voz de estudio', fx: { limpiar: 0.5, comp: 0.5, brillo: 0.4, reverb: 0.25 } },
    { n: 'Voz íntima', fx: { limpiar: 0.4, comp: 0.35, brillo: 0.2, reverb: 0.1 } },
    { n: 'Guitarra', fx: { limpiar: 0.3, comp: 0.3, brillo: 0.25, reverb: 0.15 } },
    { n: 'Piano', fx: { limpiar: 0.2, comp: 0.2, brillo: 0.1, reverb: 0.2 } },
    { n: 'Batería', fx: { limpiar: 0, comp: 0.25, brillo: 0.1, reverb: 0.05 } }
  ];
  var FX_INFO = [
    ['limpiar', 'Limpiar', 'Saca el retumbe de los graves, los golpes al micrófono y el sonido "embarrado".'],
    ['comp', 'Compresión', 'Empareja lo fuerte y lo suave: el sonido queda parejo y más adelante.'],
    ['brillo', 'Brillo', 'Más presencia y aire: se escucha más claro.'],
    ['reverb', 'Sala', 'Sensación de sala, como grabado en un estudio.']
  ];

  var S = { p: null, sel: null, zoom: ME.store.get('zoom', 70), alto: 78 };

  /* ================= guardar ================= */
  var tGuardar = null;
  function guardar() {
    clearTimeout(tGuardar);
    tGuardar = setTimeout(function () {
      S.p.actualizado = Date.now();
      ME.db.poner('proyectos', S.p).catch(function () { ME.aviso('No se pudo guardar en este navegador.'); });
      ME.store.set('ultimo', S.p.id);
    }, 400);
  }
  // Llama esto después de cambiar el proyecto. 'sonido' = hay que rearmar lo que suena.
  var tReinicio = null;
  function cambio(sonido) {
    guardar();
    dibujar();
    if (sonido && M.tocando) {
      clearTimeout(tReinicio);
      tReinicio = setTimeout(function () { tocar(M.pos()); }, 180);
    } else if (!sonido) M.actualizarMezcla(S.p);
  }

  /* ================= posiciones ================= */
  function spb() { return P.segPorCompas(S.p); }
  function pulsos() { return (ME.COMPASES[S.p.compas] || ME.COMPASES['4/4']).pulsos; }
  function cursorCompas() { return M.pos() / spb(); }
  function totalCompases() { return P.compasesTotales(S.p) + 4; }

  /* ================= dibujo ================= */
  function dibujar() {
    var p = S.p;
    S.alto = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--alto'), 10) || 78;
    $('#nombre').value = p.nombre;
    $('#bpm').value = p.bpm;
    $('#compas').value = p.compas;
    $('#b-metro').setAttribute('aria-pressed', M.metronomo.activo ? 'true' : 'false');
    $('#vacio').hidden = p.pistas.length > 0;
    var ancho = totalCompases() * S.zoom;
    var cab = $('#cabezas'), car = $('#carriles');
    cab.innerHTML = '';
    U.$$('.carril', car).forEach(function (n) { n.remove(); });
    car.style.width = ancho + 'px';
    p.pistas.forEach(function (t) {
      var h = document.createElement('div');
      h.className = 'cabeza' + (S.sel && S.sel.pista === t.id && !S.sel.clip ? ' sel' : '');
      h.style.setProperty('--c', t.color);
      h.dataset.id = t.id;
      h.innerHTML =
        '<div class="f1"><span class="ico" title="' + NOMBRES_INST[t.instrumento] + '">' + (ICONOS[t.instrumento] || '🎵') + '</span>' +
        '<input class="tnombre" value="' + U.esc(t.nombre) + '" aria-label="Nombre de la pista" maxlength="40">' +
        '</div><div class="f2">' +
        '<button class="ms m' + (t.mute ? ' on' : '') + '" title="M = silenciar: esta pista deja de sonar" aria-label="Silenciar ' + U.esc(t.nombre) + '" aria-pressed="' + t.mute + '">M</button>' +
        '<button class="ms s' + (t.solo ? ' on' : '') + '" title="S = solo: suena sólo esta pista" aria-label="Sólo ' + U.esc(t.nombre) + '" aria-pressed="' + t.solo + '">S</button>' +
        '<input type="range" class="vol" min="0" max="100" value="' + Math.round(t.vol * 100) + '" aria-label="Volumen de ' + U.esc(t.nombre) + '">' +
        '<button class="engranaje bfx" title="Ajustes de la pista: volumen y sonido" aria-label="Ajustes de ' + U.esc(t.nombre) + '">⚙</button></div>';
      cab.appendChild(h);

      var c = document.createElement('div');
      c.className = 'carril'; c.dataset.id = t.id;
      c.style.backgroundSize = (S.zoom) + 'px 100%, ' + (S.zoom / pulsos()) + 'px 100%';
      t.clips.forEach(function (cl) { c.appendChild(dibujarClip(t, cl)); });
      car.appendChild(c);
    });
    dibujarRegla();
    moverCabezal();
  }

  function dibujarClip(t, cl) {
    var p = S.p, e = P.extension(p, cl), s = spb();
    var d = document.createElement('div');
    d.className = 'clip' + (cl.modo === 'loop' ? ' loop' : '') + (S.sel && S.sel.clip === cl.id ? ' sel' : '');
    d.dataset.id = cl.id; d.dataset.pista = t.id;
    d.style.left = (e.t0 / s * S.zoom) + 'px';
    var w = (e.t1 - e.t0) / s * S.zoom;
    d.style.width = Math.max(14, w) + 'px';
    d.style.setProperty('--c', t.color);
    var cv = document.createElement('canvas');
    d.appendChild(cv);
    var et = document.createElement('span');
    et.className = 'et';
    var nombre = cl.ritmo ? (ME.ritmos.estilo(cl.ritmo.estilo) || {}).nombre : (cl.nombre || t.nombre);
    var f = P.factor(p, cl);
    et.textContent = (cl.modo === 'loop' ? '↻ ' : '') + nombre + (Math.abs(f - 1) > 0.004 && !cl.ritmo ? ' · ' + Math.round(f * 100) + '%' : '') + (cl.semitonos ? ' · ' + (cl.semitonos > 0 ? '+' : '') + cl.semitonos : '');
    d.appendChild(et);
    var eng = document.createElement('button');
    eng.className = 'engranaje ceng'; eng.textContent = '⚙'; eng.title = 'Editar este tramo'; eng.setAttribute('aria-label', 'Editar ' + (nombre || 'tramo'));
    d.appendChild(eng);
    if (cl.modo === 'loop') {
      var asa = document.createElement('i'); asa.className = 'asa'; asa.title = 'Arrastra para repetir más o menos'; d.appendChild(asa);
    }
    requestAnimationFrame(function () { pintarOnda(cv, cl, e, w); });
    return d;
  }

  function pintarOnda(cv, cl, e, w) {
    var h = S.alto - 26, dpr = window.devicePixelRatio || 1;
    w = Math.min(Math.max(14, w), 8000);
    cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px';
    var g = cv.getContext('2d'); g.scale(dpr, dpr);
    g.fillStyle = 'rgba(0,0,0,.42)';
    var s = spb(), f = P.factor(S.p, cl);
    if (cl.ritmo) {   // un dibujo simple de golpes
      var est = ME.ritmos.estilo(cl.ritmo.estilo);
      if (!est) return;
      var vueltaPx = e.vuelta / s * S.zoom, ks = Object.keys(est.partes);
      for (var x0 = 0; x0 < w; x0 += vueltaPx) {
        ks.forEach(function (k, fila) {
          var pat = est.partes[k], paso = vueltaPx / pat.length;
          for (var i = 0; i < pat.length; i++) if (pat[i] !== '.') {
            var hh = (pat[i] === 'X' ? 1 : pat[i] === 'x' ? 0.7 : 0.4) * (h / ks.length - 2);
            g.fillRect(x0 + i * paso, (fila + 1) * h / ks.length - hh, Math.max(1.5, paso * 0.5), hh);
          }
        });
      }
      return;
    }
    var buf = null;
    try { buf = A.picos(cl.audioId, 1); } catch (er) {}
    if (!buf) { A.original(cl.audioId).then(function () { pintarOnda(cv, cl, e, w); }, function () {}); return; }
    var dur = cl.duracion, pxSeg = S.zoom / s * f;   // pixeles por segundo del audio original
    var n = Math.ceil(dur * pxSeg), pk = A.picos(cl.audioId, Math.max(1, n)), mid = h / 2;
    function tramo(xIni, segIni, segFin) {
      for (var x = 0; x < (segFin - segIni) * pxSeg && xIni + x < w; x++) {
        var v = pk[Math.floor(segIni * pxSeg + x)] || 0;
        g.fillRect(xIni + x, mid - v * mid, 1, Math.max(1, v * h));
      }
    }
    if (cl.modo === 'loop') {
      var vpx = e.vuelta / s * S.zoom;
      for (var x1 = 0; x1 < w; x1 += vpx) {
        tramo(x1, cl.recorte, Math.min(dur, cl.recorte + e.vuelta * f));
        if (x1 > 0) { g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(x1, 0, 1, h); g.fillStyle = 'rgba(0,0,0,.42)'; }
      }
    } else tramo(0, cl.recorte, dur);
  }

  function dibujarRegla() {
    var cv = $('#regla'), w = totalCompases() * S.zoom, dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = 26 * dpr; cv.style.width = w + 'px'; cv.style.height = '26px';
    var g = cv.getContext('2d'); g.scale(dpr, dpr);
    g.fillStyle = '#6b665c'; g.font = '600 11px Outfit, system-ui, sans-serif';
    var pz = pulsos(), cada = S.zoom < 30 ? 4 : S.zoom < 50 ? 2 : 1;
    for (var b = 0; b < totalCompases(); b++) {
      var x = b * S.zoom;
      g.fillRect(x, 10, 1, 16);
      if (b % cada === 0) g.fillText(String(b + 1), x + 4, 12);
      if (S.zoom >= 40) for (var k = 1; k < pz; k++) g.fillRect(x + k * S.zoom / pz, 20, 1, 6);
    }
  }

  function moverCabezal() {
    var pos = M.pos(), s = spb(), x = pos / s * S.zoom;
    $('#cabezal').style.transform = 'translateX(' + x + 'px)';
    var bar = Math.floor(pos / s + 1e-6), pulso = Math.floor((pos / s - bar) * pulsos() + 1e-6);
    $('#pos-compas').textContent = (bar + 1) + '.' + (pulso + 1);
    $('#pos-seg').textContent = U.seg(pos);
    if (M.tocando) {
      var sc = $('#carriles-scroll');
      if (x > sc.scrollLeft + sc.clientWidth - 40 || x < sc.scrollLeft) sc.scrollLeft = Math.max(0, x - 60);
      if (pos > P.compasesTotales(S.p) * s + 0.3 && !grab) { M.parar(); M.posPausa = 0; estadoTocar(); }
    }
  }
  (function anim() { if (M.tocando) moverCabezal(); requestAnimationFrame(anim); })();

  /* ================= transporte ================= */
  function estadoTocar() {
    var b = $('#b-tocar');
    b.classList.toggle('tocando', M.tocando || !!M.ocupado);
    b.querySelector('.tx').textContent = M.ocupado ? 'Preparando…' : M.tocando ? 'Pausa' : 'Tocar';
    moverCabezal();
  }
  function tocar(desde, opc) {
    opc = opc || {};
    var aviso = null;
    opc.alAvance = function (x) {
      if (x < 1 && M.ocupado) { aviso = true; ME.aviso('Ajustando velocidades… ' + Math.round(x * 100) + ' %', 0); }
    };
    var pr = M.tocar(S.p, Math.max(0, desde), opc);
    estadoTocar();
    return pr.then(function (t0) {
      if (aviso) $('#aviso').hidden = true;
      if (!A.dspDisponible() && S.p.pistas.some(function (t) { return t.clips.some(function (c) { return !c.ritmo && Math.abs(P.factor(S.p, c) - 1) > 0.004; }); }))
        ME.aviso('Aquí no pude cargar el ajuste fino de velocidad: al cambiarla, también cambia el tono.');
      estadoTocar();
      return t0;
    }, function (e) { estadoTocar(); ME.aviso(e.message || 'No se pudo tocar.'); throw e; });
  }
  $('#b-tocar').onclick = function () {
    if (grab) return pararGrabacion();
    if (M.tocando || M.ocupado) { M.parar(); estadoTocar(); return; }
    tocar(M.posPausa).catch(function () {});
  };
  $('#b-inicio').onclick = function () { var t = M.tocando; M.parar(); M.posPausa = 0; if (t) tocar(0); estadoTocar(); $('#carriles-scroll').scrollLeft = 0; };
  document.addEventListener('keydown', function (e) {
    if (e.target.closest('input,select,textarea') || !$('#modal').hidden) return;
    if (e.code === 'Space') { e.preventDefault(); $('#b-tocar').click(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel && S.sel.clip) { borrarClip(); }
    else if (e.key === 'Escape') cerrarPanel();
  });

  function ponerBpm(v) {
    v = Math.round(U.lim(+v || S.p.bpm, 30, 250));
    if (v === S.p.bpm) { $('#bpm').value = v; return; }
    var pos = M.pos() / spb();     // mantener el cabezal en el mismo compás
    S.p.bpm = v;
    M.posPausa = pos * spb();
    if (M.tocando) { clearTimeout(tReinicio); tReinicio = setTimeout(function () { tocar(pos * spb()); }, 250); }
    guardar(); dibujar(); if (S.sel && S.sel.clip) abrirPanelClip();
  }
  $('#bpm').onchange = function () { ponerBpm(this.value); };
  $('#bpm-menos').onclick = function () { ponerBpm(S.p.bpm - 1); };
  $('#bpm-mas').onclick = function () { ponerBpm(S.p.bpm + 1); };
  $('#compas').onchange = function () { S.p.compas = this.value; cambio(true); };
  $('#b-metro').onclick = function () {
    M.metronomo.activo = !M.metronomo.activo; ME.store.set('metro', M.metronomo.activo);
    this.setAttribute('aria-pressed', M.metronomo.activo);
    if (M.tocando) tocar(M.pos());
  };
  function zoom(f) { S.zoom = U.lim(Math.round(S.zoom * f), 16, 260); ME.store.set('zoom', S.zoom); dibujar(); }
  $('#zoom-menos').onclick = function () { zoom(1 / 1.3); };
  $('#zoom-mas').onclick = function () { zoom(1.3); };
  $('#nombre').onchange = function () { S.p.nombre = this.value.trim() || 'Mi canción'; guardar(); };

  // scroll: la regla sigue a los carriles
  $('#carriles-scroll').addEventListener('scroll', function () { $('#regla-scroll').scrollLeft = this.scrollLeft; });
  function irA(clientX) {
    var r = $('#carriles').getBoundingClientRect(), b = Math.max(0, (clientX - r.left) / S.zoom);
    b = Math.round(b * pulsos()) / pulsos();
    var t = b * spb();
    if (M.tocando) tocar(t); else { M.posPausa = t; moverCabezal(); }
  }
  $('#regla').addEventListener('pointerdown', function (e) {
    var r = $('#carriles').getBoundingClientRect(), b = Math.max(0, (e.clientX - r.left + 0) / S.zoom);
    irA(e.clientX - 0); void b;
  });

  /* ================= pistas: cabezas ================= */
  function pista(id) { for (var i = 0; i < S.p.pistas.length; i++) if (S.p.pistas[i].id === id) return S.p.pistas[i]; return null; }
  function clipDe(t, id) { for (var i = 0; i < t.clips.length; i++) if (t.clips[i].id === id) return t.clips[i]; return null; }
  $('#cabezas').addEventListener('input', function (e) {
    var h = e.target.closest('.cabeza'); if (!h) return; var t = pista(h.dataset.id);
    if (e.target.classList.contains('vol')) { t.vol = e.target.value / 100; M.actualizarMezcla(S.p); guardar(); }
  });
  $('#cabezas').addEventListener('change', function (e) {
    var h = e.target.closest('.cabeza'); if (!h) return; var t = pista(h.dataset.id);
    if (e.target.classList.contains('tnombre')) { t.nombre = e.target.value.trim() || t.nombre; cambio(); }
  });
  $('#cabezas').addEventListener('click', function (e) {
    var h = e.target.closest('.cabeza'); if (!h) return; var t = pista(h.dataset.id);
    if (e.target.classList.contains('m')) { t.mute = !t.mute; cambio(); }
    else if (e.target.classList.contains('s')) { t.solo = !t.solo; cambio(); }
    else if (e.target.closest('.bfx') || e.target.classList.contains('ico')) { S.sel = { pista: t.id }; dibujar(); abrirPanelPista(); }
  });

  /* ================= tramos: arrastrar y elegir ================= */
  var arr = null;
  $('#carriles').addEventListener('pointerdown', function (e) {
    var d = e.target.closest('.clip');
    if (!d) { if (e.target.closest('.carril') || e.target === $('#carriles')) { irA(e.clientX); if (S.sel) { S.sel = null; cerrarPanel(); dibujar(); } } return; }
    var t = pista(d.dataset.pista), cl = clipDe(t, d.dataset.id);
    if (e.target.closest('.ceng')) { e.preventDefault(); S.sel = { pista: t.id, clip: cl.id }; dibujar(); abrirPanelClip(); return; }
    arr = { d: d, t: t, cl: cl, x: e.clientX, umbral: e.pointerType === 'touch' ? 14 : 5, ini: cl.inicio, hasta: cl.hasta, asa: e.target.classList.contains('asa'), movido: false };
    d.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  $('#carriles').addEventListener('pointermove', function (e) {
    if (!arr) return;
    var dx = e.clientX - arr.x;
    if (Math.abs(dx) > arr.umbral) arr.movido = true;
    if (!arr.movido) return;
    var db = dx / S.zoom, cl = arr.cl, s = spb();
    if (arr.asa) {
      cl.hasta = Math.max(cl.inicio + cl.compasesLoop, Math.round(arr.hasta + db));
    } else {
      var paso = 1 / pulsos(), nuevo = Math.max(0, Math.round((arr.ini + db) / paso) * paso);
      if (cl.modo === 'loop') cl.hasta = arr.hasta + (nuevo - arr.ini);
      cl.inicio = nuevo;
    }
    var ex = P.extension(S.p, cl);
    arr.d.style.left = (ex.t0 / s * S.zoom) + 'px';
    if (arr.asa) { arr.d.style.width = ((ex.t1 - ex.t0) / s * S.zoom) + 'px'; }
  });
  function soltar() {
    if (!arr) return;
    var a = arr; arr = null;
    if (a.movido) { cambio(true); return; }
    S.sel = { pista: a.t.id, clip: a.cl.id };
    dibujar(); abrirPanelClip();
  }
  $('#carriles').addEventListener('pointerup', soltar);
  $('#carriles').addEventListener('pointercancel', soltar);

  /* ================= panel de un tramo ================= */
  function cerrarPanel() { $('#panel').hidden = true; document.body.classList.remove('con-panel'); }
  function abrirPanel(html) {
    var pn = $('#panel');
    pn.innerHTML = '<button class="cerrar" aria-label="Cerrar">×</button>' + html;
    pn.hidden = false; document.body.classList.add('con-panel');
    pn.querySelector('.cerrar').onclick = function () { S.sel = null; cerrarPanel(); dibujar(); };
    return pn;
  }
  function selClip() { if (!S.sel || !S.sel.clip) return null; var t = pista(S.sel.pista); return t ? { t: t, cl: clipDe(t, S.sel.clip) } : null; }

  function abrirPanelClip() {
    var x = selClip(); if (!x || !x.cl) return cerrarPanel();
    var t = x.t, cl = x.cl, f = P.factor(S.p, cl), esR = !!cl.ritmo;
    var html = '<h3>' + (esR ? '🥁 Ritmo' : 'Tramo de ' + U.esc(t.nombre)) + '</h3><div class="filas">';
    if (esR) {
      html += '<label class="fila"><span>Estilo</span><select id="c-estilo">' + ME.ritmos.estilos().map(function (e) {
        return '<option value="' + e.id + '"' + (e.id === cl.ritmo.estilo ? ' selected' : '') + '>' + e.nombre + ' (' + e.compas + ')</option>'; }).join('') + '</select></label>' +
        '<p class="nota">El ritmo sigue solo el tempo de la canción. Arrastra la manilla del borde derecho para que dure más o menos.</p>';
    } else {
      html += '<div class="fila"><span>Cómo suena</span><div class="seg" id="c-modo"><button data-v="completa" aria-pressed="' + (cl.modo !== 'loop') + '">Una vez, entero</button><button data-v="loop" aria-pressed="' + (cl.modo === 'loop') + '">En loop</button></div></div>';
      if (cl.modo === 'loop') html += '<div class="fila"><span>Largo del loop</span><div class="paso"><button id="c-lmenos">−</button><b>' + cl.compasesLoop + (cl.compasesLoop === 1 ? ' compás' : ' compases') + '</b><button id="c-lmas">+</button></div></div>';
      html += '<div class="fila"><span>Velocidad</span><div class="vel"><input type="range" id="c-vel" min="50" max="150" step="1" value="' + Math.round(f * 100) + '"><output id="c-velt">' + Math.round(f * 100) + ' %</output></div></div>' +
        '<div class="fila botones"><button class="btn" id="c-cuadrar" title="Ajusta la velocidad para que el tramo dure un número exacto de compases">Cuadrar con el compás</button>' +
        '<label class="check"><input type="checkbox" id="c-sigue"' + (cl.sigue ? ' checked' : '') + '> Seguir el tempo de la canción</label></div>' +
        '<div class="fila"><span>Tono</span><div class="paso"><button id="c-tmenos">−</button><b>' + (cl.semitonos > 0 ? '+' : '') + (cl.semitonos || 0) + ' semitonos</b><button id="c-tmas">+</button></div></div>' +
        '<div class="fila"><span>Empezar el audio en</span><div class="vel"><input type="range" id="c-rec" min="0" max="' + Math.max(0.1, cl.duracion - 0.1).toFixed(2) + '" step="0.01" value="' + cl.recorte + '"><output id="c-rect">' + cl.recorte.toFixed(2) + ' s</output></div></div>';
    }
    html += '</div><div class="acciones"><button class="btn" id="c-dup">Duplicar</button><button class="btn peligro" id="c-borrar">Borrar</button></div>';
    var pn = abrirPanel(html);
    function on(id, ev, fn) { var el = pn.querySelector(id); if (el) el['on' + ev] = fn; }
    on('#c-estilo', 'change', function () {
      cl.ritmo.estilo = this.value; var e = ME.ritmos.estilo(this.value);
      cl.compasesLoop = e.compases || 1;
      if (e.compas !== S.p.compas) preguntarCompas(e, function () { cambio(true); abrirPanelClip(); }); else cambio(true);
    });
    U.$$('#c-modo button', pn).forEach(function (b) { b.onclick = function () {
      if (b.dataset.v === cl.modo) return;
      cl.modo = b.dataset.v;
      if (cl.modo === 'loop') {
        var n = Math.max(1, Math.round((cl.duracion - cl.recorte) / f / spb()));
        cl.compasesLoop = Math.min(n, 8); cl.hasta = Math.max(cl.inicio + cl.compasesLoop * 4, P.compasesTotales(S.p));
      }
      cambio(true); abrirPanelClip();
    }; });
    on('#c-lmenos', 'click', function () { cl.compasesLoop = Math.max(1, cl.compasesLoop - 1); cl.hasta = Math.max(cl.hasta, cl.inicio + cl.compasesLoop); cambio(true); abrirPanelClip(); });
    on('#c-lmas', 'click', function () { cl.compasesLoop = Math.min(64, cl.compasesLoop + 1); cl.hasta = Math.max(cl.hasta, cl.inicio + cl.compasesLoop); cambio(true); abrirPanelClip(); });
    on('#c-vel', 'input', function () { pn.querySelector('#c-velt').textContent = this.value + ' %'; });
    on('#c-vel', 'change', function () {
      var nuevo = this.value / 100, extra = cl.sigue && cl.bpmRef ? S.p.bpm / cl.bpmRef : 1;
      cl.velocidad = nuevo / extra; cambio(true); abrirPanelClip();
    });
    on('#c-sigue', 'change', function () {
      var actual = P.factor(S.p, cl);
      cl.sigue = this.checked; cl.bpmRef = S.p.bpm; cl.velocidad = actual;   // no cambia cómo suena ahora
      cambio(); abrirPanelClip();
      ME.aviso(cl.sigue ? 'Ahora, si cambias el tempo, este tramo se acelera o frena con la canción.' : 'Este tramo ya no cambia con el tempo.');
    });
    on('#c-cuadrar', 'click', function () {
      var largo = cl.modo === 'loop' ? cl.compasesLoop * spb() * P.factor(S.p, cl) : (cl.duracion - cl.recorte);
      var n = Math.max(1, Math.round(largo / spb()));
      var nuevo = largo / (n * spb());
      if (nuevo < 0.5 || nuevo > 1.5) { ME.aviso('Queda muy lejos de un compás exacto: cambia el tempo de la canción primero.'); return; }
      cl.velocidad = nuevo; cl.sigue = true; cl.bpmRef = S.p.bpm;
      if (cl.modo === 'loop') { cl.compasesLoop = n; cl.hasta = Math.max(cl.hasta, cl.inicio + n); }
      cambio(true); abrirPanelClip();
      ME.aviso('Listo: dura ' + n + (n === 1 ? ' compás justo' : ' compases justos') + ' (velocidad ' + Math.round(nuevo * 100) + ' %).');
    });
    on('#c-tmenos', 'click', function () { cl.semitonos = Math.max(-12, (cl.semitonos || 0) - 1); cambio(true); abrirPanelClip(); });
    on('#c-tmas', 'click', function () { cl.semitonos = Math.min(12, (cl.semitonos || 0) + 1); cambio(true); abrirPanelClip(); });
    on('#c-rec', 'input', function () { pn.querySelector('#c-rect').textContent = (+this.value).toFixed(2) + ' s'; });
    on('#c-rec', 'change', function () { cl.recorte = +this.value; cambio(true); });
    on('#c-dup', 'click', function () {
      var n = U.copia(cl); n.id = U.id('c');
      var e = P.extension(S.p, cl), largo = Math.ceil((e.t1 - e.t0) / spb() - 1e-6);
      n.inicio = cl.inicio + largo; if (n.modo === 'loop') n.hasta = cl.hasta + largo;
      t.clips.push(n); S.sel.clip = n.id; cambio(true); abrirPanelClip();
    });
    on('#c-borrar', 'click', function () { borrarClip(); });
  }
  function borrarClip() {
    var x = selClip(); if (!x) return;
    x.t.clips = x.t.clips.filter(function (c) { return c.id !== x.cl.id; });
    S.sel = null; cerrarPanel(); cambio(true);
    ME.aviso('Tramo borrado.');
  }

  /* ================= panel de una pista (su sonido) ================= */
  function abrirPanelPista() {
    var t = pista(S.sel && S.sel.pista); if (!t) return cerrarPanel();
    var html = '<h3>' + ICONOS[t.instrumento] + ' ' + U.esc(t.nombre) + '</h3>' +
      '<div class="fila"><span>Volumen</span><input type="range" id="p-vol" min="0" max="100" value="' + Math.round(t.vol * 100) + '"></div>' +
      '<div class="fila"><span>Instrumento</span><select id="p-inst">' + Object.keys(NOMBRES_INST).map(function (k) { return '<option value="' + k + '"' + (k === t.instrumento ? ' selected' : '') + '>' + ICONOS[k] + ' ' + NOMBRES_INST[k] + '</option>'; }).join('') + '</select></div>' +
      '<div class="fila"><span>Ajustes rápidos</span><div class="chips">' + PRESETS.map(function (pr, i) { return '<button class="chip" data-i="' + i + '">' + pr.n + '</button>'; }).join('') + '</div></div>' +
      FX_INFO.map(function (f) { return '<div class="fila" title="' + f[2] + '"><span>' + f[1] + '<small>' + f[2] + '</small></span><input type="range" min="0" max="100" data-fx="' + f[0] + '" value="' + Math.round((t.fx[f[0]] || 0) * 100) + '"></div>'; }).join('') +
      '<div class="fila"><span>Izquierda · Derecha</span><input type="range" id="p-pan" min="-100" max="100" value="' + Math.round((t.pan || 0) * 100) + '"></div>' +
      '<div class="acciones"><button class="btn" id="p-grabar">🎤 Grabar en esta pista</button><button class="btn peligro" id="p-borrar">Borrar pista</button></div>';
    var pn = abrirPanel(html);
    pn.querySelector('#p-inst').onchange = function () { t.instrumento = this.value; cambio(); abrirPanelPista(); };
    U.$$('.chip', pn).forEach(function (b) { b.onclick = function () { t.fx = U.copia(PRESETS[+b.dataset.i].fx); cambio(); abrirPanelPista(); ME.aviso('Ajuste "' + PRESETS[+b.dataset.i].n + '" aplicado.'); }; });
    U.$$('[data-fx]', pn).forEach(function (r) { r.oninput = function () { t.fx[r.dataset.fx] = r.value / 100; M.actualizarMezcla(S.p); guardar(); }; });
    pn.querySelector('#p-vol').oninput = function () { t.vol = this.value / 100; M.actualizarMezcla(S.p); guardar(); var v = U.$('.cabeza[data-id="' + t.id + '"] .vol'); if (v) v.value = this.value; };
    pn.querySelector('#p-pan').oninput = function () { t.pan = this.value / 100; M.actualizarMezcla(S.p); guardar(); };
    pn.querySelector('#p-grabar').onclick = function () { dialogoGrabar(t.id); };
    var b = pn.querySelector('#p-borrar');
    b.onclick = function () {
      if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = '¿Seguro? Toca otra vez'; return; }
      S.p.pistas = S.p.pistas.filter(function (x) { return x !== t; }); S.sel = null; cerrarPanel(); cambio(true);
    };
  }

  /* ================= ventanas ================= */
  function modal(html, alAbrir) {
    var m = $('#modal'), c = $('#modal-caja');
    c.innerHTML = '<button class="cerrar" aria-label="Cerrar">×</button>' + html;
    m.hidden = false;
    c.querySelector('.cerrar').onclick = cerrarModal;
    if (alAbrir) alAbrir(c);
    return c;
  }
  function cerrarModal() { $('#modal').hidden = true; if (probando) { try { probando.stop(); } catch (e) {} probando = null; } }
  $('#modal').addEventListener('pointerdown', function (e) { if (e.target === this) cerrarModal(); });

  function preguntarCompas(e, listo) {
    var hayAudio = S.p.pistas.some(function (t) { return t.tipo !== 'ritmo' && t.clips.length; });
    if (!hayAudio) { S.p.compas = e.compas; S.p.bpm = e.bpm; listo(); return; }
    modal('<h2>Cambiar el compás</h2><p>El ritmo <b>' + e.nombre + '</b> va en ' + e.compas + ' y tu canción está en ' + S.p.compas + '.</p>' +
      '<div class="acciones"><button class="btn primario" id="q-si">Pasar la canción a ' + e.compas + '</button><button class="btn" id="q-no">Dejar ' + S.p.compas + '</button></div>', function (c) {
      c.querySelector('#q-si').onclick = function () { S.p.compas = e.compas; cerrarModal(); listo(); };
      c.querySelector('#q-no').onclick = function () { cerrarModal(); listo(); };
    });
  }

  /* --- ritmos --- */
  var probando = null;
  $('#a-ritmo').onclick = function () {
    modal('<h2>Elige un ritmo</h2><p class="nota">Toca ▶ para escucharlo. Al usarlo queda en loop durante toda la canción; después puedes moverlo, alargarlo o acortarlo.</p><div class="ritmos">' +
      ME.ritmos.estilos().map(function (e) {
        return '<div class="ritmo"><button class="btn icono probar" data-id="' + e.id + '" aria-label="Escuchar ' + e.nombre + '">▶</button><div><b>' + e.nombre + '</b> <small>' + e.compas + ' · ' + e.bpm + ' BPM</small><span>' + e.desc + '</span></div><button class="btn primario usar" data-id="' + e.id + '">Usar</button></div>';
      }).join('') + '</div><p class="nota chica">Sonidos de la Versilian Community Sample Library (dominio público, CC0).</p>', function (c) {
      U.$$('.probar', c).forEach(function (b) { b.onclick = function () {
        if (probando) { try { probando.stop(); } catch (er) {} probando = null; }
        var hay = S.p.pistas.some(function (t) { return t.clips.length; });
        ME.ritmos.probar(b.dataset.id, hay ? S.p.bpm : null).then(function (s) { probando = s; }, function (er) { ME.aviso(er.message); });
      }; });
      U.$$('.usar', c).forEach(function (b) { b.onclick = function () { cerrarModal(); agregarRitmo(b.dataset.id); }; });
    });
  };
  function agregarRitmo(id) {
    var e = ME.ritmos.estilo(id);
    preguntarCompas(e, function () {
      var t = P.nuevaPista(S.p, { nombre: 'Ritmo', tipo: 'ritmo', instrumento: 'bateria', vol: 0.7, fx: U.copia(PRESETS[5].fx) });
      var n = e.compases || 1;
      t.clips.push(P.nuevoClip({ ritmo: { estilo: id }, modo: 'loop', compasesLoop: n, inicio: 0, hasta: Math.max(16, P.compasesTotales(S.p)) }));
      cambio(true);
      ME.aviso('Ritmo ' + e.nombre + ' agregado. Ajusta el tempo arriba si lo quieres más lento o más rápido.');
    });
  }

  /* --- subir audio --- */
  $('#a-subir').onclick = function () { $('#archivo').click(); };
  $('#archivo').onchange = function () {
    var fs = Array.prototype.slice.call(this.files); this.value = '';
    agregarArchivos(fs.map(function (f) { return { nombre: f.name.replace(/\.[^.]+$/, ''), blob: f, instrumento: 'otro' }; }));
  };
  // Crea una pista por audio, todas desde el cursor. partes: [{nombre, blob, instrumento, mute}]
  function agregarArchivos(partes) {
    if (!partes.length) return Promise.resolve();
    ME.aviso('Cargando ' + (partes.length === 1 ? 'el audio' : partes.length + ' audios') + '…', 0);
    var inicio = Math.floor(cursorCompas());
    return partes.reduce(function (pr, x) {
      return pr.then(function () {
        return A.guardarAudio(x.blob, x.nombre).then(function (r) {
          var t = P.nuevaPista(S.p, { nombre: x.nombre.slice(0, 40), instrumento: x.instrumento || 'otro', mute: !!x.mute });
          t.clips.push(P.nuevoClip({ audioId: r.id, inicio: inicio, modo: 'completa', duracion: r.buffer.duration, nombre: x.nombre.slice(0, 40) }));
        });
      });
    }, Promise.resolve()).then(function () { cambio(true); ME.aviso('Listo.'); },
      function (e) { cambio(true); ME.aviso('No pude leer ese audio: ' + (e.message || 'formato no soportado')); });
  }
  ['dragover', 'drop'].forEach(function (ev) { document.addEventListener(ev, function (e) {
    if (!e.dataTransfer || !Array.prototype.some.call(e.dataTransfer.types || [], function (t) { return t === 'Files'; })) return;
    e.preventDefault();
    if (ev === 'drop') agregarArchivos(Array.prototype.slice.call(e.dataTransfer.files).filter(function (f) { return /^audio|video/.test(f.type) || /\.(mp3|wav|m4a|ogg|flac|aac|webm)$/i.test(f.name); })
      .map(function (f) { return { nombre: f.name.replace(/\.[^.]+$/, ''), blob: f, instrumento: 'otro' }; }));
  }); });

  /* --- canciones de Canta --- */
  $('#a-canta').onclick = function () {
    var c = modal('<h2>Canción de Canta</h2><p class="nota">Son las canciones que ya preparaste en Canta, con la voz y la música separadas. Llegan como dos pistas: la música, y la voz original silenciada (por si la quieres de guía).</p><div class="lista" id="lc">Buscando canciones…</div>');
    ME.fuentes.cantaLista().then(function (l) {
      var cont = c.querySelector('#lc');
      if (!l.length) { cont.textContent = 'No hay canciones preparadas todavía.'; return; }
      cont.innerHTML = l.map(function (s) { return '<button class="item" data-id="' + U.esc(s.id) + '"><b>' + U.esc(s.title) + '</b><span>' + U.esc(s.artist || '') + ' · ' + U.seg(s.duration) + '</span></button>'; }).join('');
      U.$$('.item', cont).forEach(function (b) { b.onclick = function () {
        cont.innerHTML = 'Trayendo la canción…';
        ME.fuentes.cantaPaquete(b.dataset.id).then(function (pk) { cerrarModal(); return agregarArchivos(pk.partes); }, function (e) { cont.textContent = e.message; });
      }; });
    }, function (e) { c.querySelector('#lc').textContent = e.message + ' Mini Estudio tiene que estar en el mismo sitio que Cancionero.'; });
  };

  /* --- separar instrumentos (motor local) --- */
  $('#a-separar').onclick = function () {
    var c = modal('<h2>Separar instrumentos</h2><div id="sp">Buscando el motor de Cancionero en tu computador…</div>');
    var sp = c.querySelector('#sp');
    ME.fuentes.motor().then(function (est) {
      if (!est) {
        sp.innerHTML = '<p>Separar instrumentos lo hace el <b>motor de Cancionero</b>, que corre en tu computador (usa Demucs, el mismo separador de Canta). En el sitio publicado no está.</p>' +
          '<ol><li>En tu PC, haz doble clic en <code>canta-prep\\motor.bat</code>.</li><li>Abre Mini Estudio desde <a href="' + ME.fuentes.urlMotor + '">' + ME.fuentes.urlMotor + '</a>.</li><li>Vuelve a tocar <b>Separar instrumentos</b>.</li></ol>' +
          '<p class="nota">Mientras tanto puedes usar las canciones que ya separaste para Canta (botón <b>Canción de Canta</b>).</p>';
        return;
      }
      sp.innerHTML = '<p>Elige un audio (mp3, wav, m4a o un video). Demucs lo separa en pistas que llegan a tu canción, cada una por su lado.</p>' +
        '<div class="seg" id="sp-mod"><button data-v="6" aria-pressed="true">6 pistas: voz, batería, bajo, guitarra, piano y resto</button><button data-v="4" aria-pressed="false">4 pistas: voz, batería, bajo y resto</button></div>' +
        '<p class="nota">Puede tardar varios minutos según tu computador. Una canción de 4 minutos en un PC sin tarjeta gráfica: unos 5 a 10.</p>' +
        '<label class="btn primario">Elegir audio<input type="file" id="sp-arch" accept="audio/*,video/*" hidden></label><div id="sp-av"></div>';
      var modelo = '6';
      U.$$('#sp-mod button', sp).forEach(function (b) { b.onclick = function () { modelo = b.dataset.v; U.$$('#sp-mod button', sp).forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); }; });
      sp.querySelector('#sp-arch').onchange = function () {
        var f = this.files[0]; if (!f) return;
        var av = sp.querySelector('#sp-av');
        av.innerHTML = '<div class="barra-av"><i style="width:2%"></i></div><small>Subiendo…</small>';
        ME.fuentes.separar(f, modelo, function (t) {
          av.querySelector('i').style.width = Math.max(2, t.pct || 0) + '%';
          av.querySelector('small').textContent = (t.etapa || 'Separando') + '…';
        }).then(function (partes) { cerrarModal(); return agregarArchivos(partes); }, function (e) { av.innerHTML = '<p class="error">' + U.esc(e.message) + '</p>'; });
      };
    });
  };

  /* ================= grabar ================= */
  var grab = null;
  $('#b-grabar').onclick = function () { if (grab) pararGrabacion(); else dialogoGrabar(S.sel && S.sel.pista && pista(S.sel.pista) && pista(S.sel.pista).tipo !== 'ritmo' ? S.sel.pista : null); };
  $('#a-grabar').onclick = function () { dialogoGrabar(null); };
  function dialogoGrabar(pistaId) {
    var audioPistas = S.p.pistas.filter(function (t) { return t.tipo !== 'ritmo'; });
    var ult = ME.store.get('grabar', { modo: 'libre', n: 4, inst: 'voz' });
    var inicio = Math.floor(cursorCompas() + 1e-6);
    modal('<h2>Grabar</h2>' +
      '<div class="fila"><span>¿En qué pista?</span><select id="g-pista"><optgroup label="Pista nueva">' +
      Object.keys(NOMBRES_INST).filter(function (k) { return k !== 'bateria'; }).map(function (k) { return '<option value="nueva:' + k + '"' + (!pistaId && ult.inst === k ? ' selected' : '') + '>' + ICONOS[k] + ' ' + NOMBRES_INST[k] + ' (nueva)</option>'; }).join('') + '</optgroup>' +
      (audioPistas.length ? '<optgroup label="Pistas que ya tienes">' + audioPistas.map(function (t) { return '<option value="' + t.id + '"' + (t.id === pistaId ? ' selected' : '') + '>' + ICONOS[t.instrumento] + ' ' + U.esc(t.nombre) + '</option>'; }).join('') + '</optgroup>' : '') + '</select></div>' +
      '<div class="fila"><span>¿Qué vas a grabar?</span><div class="seg" id="g-modo"><button data-v="libre" aria-pressed="' + (ult.modo !== 'loop') + '">Libre, hasta que pare</button><button data-v="loop" aria-pressed="' + (ult.modo === 'loop') + '">Un loop</button></div></div>' +
      '<div class="fila" id="g-largo"' + (ult.modo === 'loop' ? '' : ' hidden') + '><span>Largo del loop</span><div class="seg" id="g-n">' + [1, 2, 4, 8].map(function (n) { return '<button data-v="' + n + '" aria-pressed="' + (ult.n === n) + '">' + n + (n === 1 ? ' compás' : ' compases') + '</button>'; }).join('') + '</div></div>' +
      '<p class="nota" id="g-nota"></p>' +
      '<p class="nota">💡 Usa <b>audífonos</b>: si no, el micrófono graba también lo que suena por el parlante. Antes de empezar suena un compás de cuenta.</p>' +
      '<div class="acciones"><button class="btn grabar grande" id="g-ok"><span class="punto"></span> Empezar a grabar</button></div>', function (c) {
      var modo = ult.modo, n = ult.n;
      function nota() {
        var seg = n * spb();
        c.querySelector('#g-nota').textContent = 'Empieza en el compás ' + (inicio + 1) + ' (donde está el cabezal). ' +
          (modo === 'loop' ? 'Graba ' + n + (n === 1 ? ' compás' : ' compases') + ' (' + seg.toFixed(1) + ' s a ' + S.p.bpm + ' BPM), para solo, y queda repitiéndose.' : 'Graba hasta que toques Parar.');
      }
      nota();
      U.$$('#g-modo button', c).forEach(function (b) { b.onclick = function () { modo = b.dataset.v; U.$$('#g-modo button', c).forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); c.querySelector('#g-largo').hidden = modo !== 'loop'; nota(); }; });
      U.$$('#g-n button', c).forEach(function (b) { b.onclick = function () { n = +b.dataset.v; U.$$('#g-n button', c).forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); nota(); }; });
      c.querySelector('#g-ok').onclick = function () {
        var v = c.querySelector('#g-pista').value, t;
        if (v.indexOf('nueva:') === 0) {
          var inst = v.slice(6);
          ult.inst = inst;
          t = { nueva: true, instrumento: inst };
        } else t = pista(v);
        ult.modo = modo; ult.n = n; ME.store.set('grabar', ult);
        cerrarModal();
        empezarGrabacion(t, modo, n, inicio);
      };
    });
  }

  function empezarGrabacion(destino, modo, n, inicio) {
    var c = A.ctx(), s = spb();
    var hayOtras = S.p.pistas.some(function (t) { return t.clips.length && !t.mute; });
    $('#grabando').hidden = false; $('#gr-texto').textContent = 'Pidiendo el micrófono…'; $('#gr-info').textContent = '';
    R.capturar().then(function (cap) {
      grab = { cap: cap, destino: destino, modo: modo, n: n, inicio: inicio, t0: null };
      document.body.classList.add('grabando-on');
      var metroAntes = M.metronomo.activo;
      if (!hayOtras) M.metronomo.activo = true;   // sin nada sonando, el metrónomo te lleva el ritmo
      return tocar(inicio * s, { cuentaSeg: s }).then(function (t0) {
        M.metronomo.activo = metroAntes;
        grab.t0 = t0;
        var fin = modo === 'loop' ? t0 + n * s : null;
        grab.fin = fin;
        (function medir() {
          if (!grab) return;
          var ahora = c.currentTime;
          if (ahora < t0) { $('#gr-texto').textContent = 'Prepárate… ' + Math.ceil((t0 - ahora) / (60 / S.p.bpm)); }
          else { $('#gr-texto').textContent = '● Grabando' + (fin ? ' · faltan ' + Math.max(0, fin - ahora).toFixed(1) + ' s' : ' · ' + U.seg(ahora - t0)); }
          var nv = cap.nivel();
          $('#gr-nivel').style.width = Math.min(100, nv * 110) + '%';
          $('#gr-nivel').classList.toggle('alto', nv > 0.95);
          $('#gr-info').textContent = nv > 0.95 ? 'Muy fuerte: aléjate un poco del micrófono' : nv < 0.02 && ahora > t0 + 1 ? 'No te escucho: revisa el micrófono' : '';
          if (fin && ahora >= fin + 0.05) { pararGrabacion(); return; }
          requestAnimationFrame(medir);
        })();
      });
    }).catch(function (e) {
      grab = null; $('#grabando').hidden = true; document.body.classList.remove('grabando-on');
      M.parar(); estadoTocar();
      ME.aviso(e && e.name === 'NotAllowedError' ? 'No me diste permiso para el micrófono. Revisa el candado junto a la dirección.' : (e.message || 'No se pudo grabar.'), 6000);
    });
  }

  function pararGrabacion() {
    if (!grab) return;
    var g = grab, c = A.ctx(), ahora = c.currentTime;
    grab = null;
    M.parar(true); M.posPausa = g.inicio * spb(); estadoTocar();
    $('#gr-texto').textContent = 'Guardando…';
    if (!g.t0 || ahora < g.t0 + 0.2) {   // paró durante la cuenta
      g.cap.terminar(0, 0); $('#grabando').hidden = true; document.body.classList.remove('grabando-on'); return;
    }
    var hasta = g.fin ? Math.min(g.fin, Math.max(ahora, g.fin)) : ahora;
    g.cap.terminar(g.t0, hasta).then(function (buf) {
      var blob = A.wav(buf);
      return A.guardarAudio(blob, 'Grabación').then(function (r) {
        var t = g.destino;
        if (t.nueva) t = P.nuevaPista(S.p, { nombre: NOMBRES_INST[t.instrumento], instrumento: t.instrumento, fx: U.copia(t.instrumento === 'voz' ? PRESETS[1].fx : t.instrumento === 'guitarra' ? PRESETS[3].fx : t.instrumento === 'piano' ? PRESETS[4].fx : PRESETS[0].fx) });
        var cl = P.nuevoClip({ audioId: r.id, inicio: g.inicio, duracion: r.buffer.duration, sigue: true, bpmRef: S.p.bpm, nombre: 'Toma ' + (t.clips.length + 1) });
        if (g.modo === 'loop') { cl.modo = 'loop'; cl.compasesLoop = g.n; cl.hasta = Math.max(g.inicio + g.n * 4, P.compasesTotales(S.p)); }
        t.clips.push(cl);
        S.sel = { pista: t.id, clip: cl.id };
        cambio(true); abrirPanelClip();
        ME.aviso(g.modo === 'loop' ? 'Loop grabado: ya queda repitiéndose. Tócalo para escucharlo.' : 'Grabado. Toca ▶ para escucharlo.');
      });
    }).catch(function (e) { ME.aviso('No se pudo guardar la grabación: ' + e.message); })
      .then(function () { $('#grabando').hidden = true; document.body.classList.remove('grabando-on'); });
  }
  $('#gr-parar').onclick = function () { if (grab) pararGrabacion(); };

  /* ================= proyectos ================= */
  $('#b-proyectos').onclick = function () {
    ME.db.todos('proyectos').then(function (l) {
      l.sort(function (a, b) { return b.actualizado - a.actualizado; });
      var c = modal('<h2>Mis canciones</h2><div class="acciones izq"><button class="btn primario" id="pr-nueva">+ Canción nueva</button></div><div class="lista">' +
        l.map(function (p) { return '<div class="item' + (p.id === S.p.id ? ' actual' : '') + '"><button class="abrir" data-id="' + p.id + '"><b>' + U.esc(p.nombre) + '</b><span>' + p.pistas.length + ' pista' + (p.pistas.length === 1 ? '' : 's') + ' · ' + new Date(p.actualizado).toLocaleDateString('es-CL') + '</span></button><button class="btn chico peligro borrar" data-id="' + p.id + '">Borrar</button></div>'; }).join('') + '</div>');
      c.querySelector('#pr-nueva').onclick = function () { cerrarModal(); abrir(P.nuevo('Canción ' + (l.length + 1))); guardar(); };
      U.$$('.abrir', c).forEach(function (b) { b.onclick = function () { ME.db.sacar('proyectos', b.dataset.id).then(function (p) { cerrarModal(); abrir(p); }); }; });
      U.$$('.borrar', c).forEach(function (b) { b.onclick = function () {
        if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = '¿Seguro?'; return; }
        ME.db.sacar('proyectos', b.dataset.id).then(function (p) {
          // borra también sus audios, salvo los que use otra canción
          return ME.db.todos('proyectos').then(function (todos) {
            var usados = {};
            todos.forEach(function (q) { if (q.id !== p.id) q.pistas.forEach(function (t) { t.clips.forEach(function (cl) { if (cl.audioId) usados[cl.audioId] = 1; }); }); });
            var bor = [];
            p.pistas.forEach(function (t) { t.clips.forEach(function (cl) { if (cl.audioId && !usados[cl.audioId]) bor.push(ME.db.borrar('audios', cl.audioId)); }); });
            return Promise.all(bor).then(function () { return ME.db.borrar('proyectos', p.id); });
          });
        }).then(function () {
          if (b.dataset.id === S.p.id) abrir(P.nuevo());
          $('#b-proyectos').click();
        });
      }; });
    });
  };
  $('#b-exportar').onclick = function () {
    if (!S.p.pistas.some(function (t) { return t.clips.length; })) { ME.aviso('Todavía no hay nada que exportar.'); return; }
    M.parar(); estadoTocar();
    ME.aviso('Mezclando…', 0);
    A.exportar(S.p, function (x) { ME.aviso('Mezclando… ' + Math.round(x * 100) + ' %', 0); }).then(function (blob) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = (S.p.nombre || 'mezcla').replace(/[\\/:*?"<>|]/g, '') + '.wav';
      document.body.appendChild(a); a.click(); setTimeout(function () { a.remove(); }, 1000);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 20000);
      ME.aviso('Listo: se descargó ' + a.download);
    }, function (e) { ME.aviso('No se pudo exportar: ' + e.message); });
  };
  $('#b-ajustes').onclick = function () {
    var c = modal('<h2>Ajustes</h2>' +
      '<div class="fila"><span>Retardo del micrófono<small>Si lo que grabas queda un poco atrasado respecto al ritmo, sube este número; si queda adelantado, bájalo. Sugerido para este equipo: ' + R.latenciaSugerida() + ' ms.</small></span><div class="paso"><button id="l-menos">−</button><b id="l-val">' + R.latenciaMs() + ' ms</b><button id="l-mas">+</button></div></div>' +
      '<div class="fila"><span>Volumen del metrónomo</span><input type="range" id="m-vol" min="0" max="100" value="' + Math.round(M.metronomo.vol * 100) + '"></div>' +
      '<div class="acciones izq"><button class="btn" id="l-def">Volver al retardo sugerido</button></div>');
    function lat(v) { R.latencia = U.lim(v, 0, 600); ME.store.set('latencia', R.latencia); c.querySelector('#l-val').textContent = R.latencia + ' ms'; }
    c.querySelector('#l-menos').onclick = function () { lat(R.latenciaMs() - 5); };
    c.querySelector('#l-mas').onclick = function () { lat(R.latenciaMs() + 5); };
    c.querySelector('#l-def').onclick = function () { R.latencia = null; ME.store.set('latencia', null); c.querySelector('#l-val').textContent = R.latenciaMs() + ' ms'; };
    c.querySelector('#m-vol').oninput = function () { M.metronomo.vol = this.value / 100; ME.store.set('metroVol', M.metronomo.vol); };
  };
  M.metronomo.vol = ME.store.get('metroVol', 0.5);
  $('#b-ayuda').onclick = function () {
    modal('<h2>Cómo se usa</h2><ol class="ayuda">' +
      '<li><b>Elige el tempo y el compás</b> arriba (o deja que los ponga el ritmo que elijas).</li>' +
      '<li><b>Ritmo:</b> suma una batería. Queda repitiéndose en toda la canción.</li>' +
      '<li><b>Grabar:</b> elige "Un loop" para una base corta (por ejemplo 4 compases de guitarra) que se repite sola, o "Libre" para una parte larga, como la voz de toda la canción. Graba siempre desde donde está el cabezal.</li>' +
      '<li><b>Mover un tramo:</b> arrástralo. Para que un loop dure más, tira de la manilla de su borde derecho.</li>' +
      '<li><b>Tocar un tramo</b> abre sus opciones: loop o entero, velocidad (sin cambiar el tono), "Cuadrar con el compás", tono y desde dónde empieza.</li>' +
      '<li><b>⚙ de la pista</b>: ajustes rápidos como "Voz de estudio", o a mano: Limpiar, Compresión, Brillo y Sala.</li>' +
      '<li><b>M</b> (silenciar): esa pista deja de sonar. <b>S</b> (solo): suena sólo esa pista y las demás se callan. El <b>⚙</b> de cada pista abre su volumen y su sonido; el ⚙ de cada tramo, sus opciones.</li>' +
      '<li><b>Exportar mezcla</b> descarga la canción en un archivo WAV.</li></ol>' +
      '<p class="nota">Todo se guarda solo en este navegador. Barra espaciadora: tocar o pausar.</p>');
  };

  /* ================= arranque ================= */
  function abrir(p) {
    M.parar(); M.posPausa = 0;
    S.p = p; S.sel = null; cerrarPanel();
    p.pistas.forEach(function (t) { t.clips.forEach(function (c) { if (c.audioId) A.original(c.audioId).then(function () {}, function () {}); }); });
    estadoTocar(); dibujar();
  }
  var ult = ME.store.get('ultimo', null);
  (ult ? ME.db.sacar('proyectos', ult) : Promise.resolve(null)).catch(function () { return null; }).then(function (p) {
    abrir(p || P.nuevo());
    if (!p) $('#b-ayuda').click();
  });
  window.addEventListener('resize', function () { dibujar(); });
  // para pruebas y para otras apps del mismo sitio (ver CONTRATO.md)
  ME.app = { estado: S, abrir: abrir, cambio: cambio, agregarArchivos: agregarArchivos, agregarRitmo: agregarRitmo };
})();
