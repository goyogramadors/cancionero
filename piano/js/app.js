/* Pantallas: biblioteca, lecciones, piano libre; ajustes y conexión del piano. */
{
  const PM = window.PM, $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  PM.estrellas = n => [0, 1, 2].map(i => `<svg class="estrella${i < n ? ' si' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9z"/></svg>`).join('') + `<span class="oculto">${n} de 3 estrellas</span>`;
  PM.leerColores();

  // ---------- navegación ----------
  const VISTAS = ['biblioteca', 'lecciones', 'libre', 'tocar'];
  PM.vista = '';
  PM.ir = v => { if (location.hash.slice(1) !== v) { try { history.pushState(null, '', '#' + v); } catch (e) { location.hash = v; } } mostrar(v); };
  function mostrar(v) {
    if (!VISTAS.includes(v)) v = 'biblioteca';
    if (v === 'tocar' && !PM.rep.cancion) { v = 'biblioteca'; }
    if (v === PM.vista) return;
    if (PM.vista === 'tocar') PM.cerrarCancion();
    if (PM.vista === 'lecciones' && PM.lecciones) PM.lecciones.desmontar();
    if (PM.vista === 'libre') libre(false);
    PM.vista = v;
    VISTAS.forEach(x => $('#v-' + x).hidden = x !== v);
    document.body.classList.toggle('tocando', v === 'tocar');
    document.querySelectorAll('nav a').forEach(a => a.toggleAttribute('aria-current', a.hash === '#' + v));
    scrollTo(0, 0);
    if (v === 'biblioteca') lista();
    if (v === 'lecciones') { if (PM.lecciones) PM.lecciones.montar($('#v-lecciones')); }
    if (v === 'libre') libre(true);
  }
  addEventListener('popstate', () => mostrar(location.hash.slice(1)));
  addEventListener('hashchange', () => mostrar(location.hash.slice(1)));
  document.querySelectorAll('nav a').forEach(a => a.addEventListener('click', e => { e.preventDefault(); PM.ir(a.hash.slice(1)); }));

  // ---------- biblioteca ----------
  const mmss = s => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
  function vista(c, w = 260, h = 74) { // miniatura del piano roll
    const fin = Math.min(24, Math.max(...c.notas.map(n => n.t + n.d))), ns = c.notas.filter(n => n.t < fin).slice(0, 220);
    const lo = Math.min(...ns.map(n => n.m)) - 1, hi = Math.max(...ns.map(n => n.m)) + 1;
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">` + ns.map(n => `<rect x="${(n.t / fin * w).toFixed(1)}" y="${((1 - (n.m - lo) / (hi - lo)) * (h - 6)).toFixed(1)}" width="${Math.max(2, Math.min(n.d, fin - n.t) / fin * w - 1).toFixed(1)}" height="4.5" rx="1.5" class="${n.h === 'L' ? 'i' : 'd'}"/>`).join('') + '</svg>';
  }
  function lista() {
    const pr = PM.store.get('progreso', {});
    const carta = c => {
      const p = pr[c.id] || {}, dur = Math.max(...c.notas.map(n => n.t + n.d));
      return `<li><button class="cancion" data-id="${esc(c.id)}">${vista(c)}<strong>${esc(c.titulo)}</strong><small>${esc(c.autor || '')} · ${mmss(dur)}</small><span class="fila">${PM.estrellas(p.estrellas || 0)}${p.practica ? '<em>practicada</em>' : ''}</span></button>${c.importada ? `<button class="borrar" data-borrar="${esc(c.id)}" aria-label="Quitar ${esc(c.titulo)}">Quitar</button>` : ''}</li>`;
    };
    const bloque = (t, cs) => cs.length ? `<h2>${t}</h2><ul class="canciones">${cs.map(carta).join('')}</ul>` : '';
    $('#canciones').innerHTML = bloque('Tus canciones', PM.importadas) + ['Para partir', 'Con las dos manos', 'Un paso más'].map((t, i) => bloque(t, PM.incluidas.filter(c => c.nivel === i + 1))).join('');
  }
  $('#canciones').addEventListener('click', e => {
    const b = e.target.closest('[data-borrar]');
    if (b) { const volver = PM.borrarImportada(b.dataset.borrar); lista(); aviso('Canción quitada.', 'Deshacer', () => { volver(); lista(); }); return; }
    const c = e.target.closest('[data-id]'); if (c) PM.abrirCancion(PM.buscarCancion(c.dataset.id), { modo: 'practicar' });
  });

  // ---------- avisos ----------
  let tAviso;
  function aviso(txt, accion, fn, fijo) {
    const a = $('#aviso'); a.textContent = txt; a.hidden = false; clearTimeout(tAviso);
    if (accion) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = accion; b.onclick = () => { a.hidden = true; fn(); }; a.append(b); }
    if (!fijo) tAviso = setTimeout(() => a.hidden = true, 7000);
  }
  PM.aviso = aviso;

  // ---------- cargar archivos ----------
  async function cargar(files) {
    let ult = null;
    for (const f of files) {
      try {
        aviso('Cargando ' + f.name + '…', null, null, true);
        const c = await PM.importarArchivo(f, t => aviso(t, null, null, true));
        const ok = PM.agregarImportada(c); ult = c;
        aviso(`«${c.titulo}» lista: ${c.notas.length} notas.` + (c.aprox ? ' Se leyó de una imagen, así que puede traer errores.' : '') + (ok ? '' : ' No quedó espacio para guardarla: estará sólo hasta que cierres la página.'));
      } catch (e) { aviso((e && e.code === 'not_granted') ? 'Para leer la partitura tienes que dar permiso a la página.' : (e && e.message) || 'No pude cargar ese archivo.'); }
    }
    if (PM.vista === 'biblioteca') lista();
    if (ult && files.length === 1) PM.abrirCancion(ult, { modo: 'escuchar', mano: 'R' });
  }
  $('#archivo').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) cargar(f); });
  addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('soltar'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('soltar'); });
  addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('soltar'); if (e.dataTransfer.files.length) cargar([...e.dataTransfer.files]); });
  PM.lectorFotos.then(s => { if (s) $('#carga-foto').hidden = false; });

  // ---------- conexión del piano ----------
  const E = PM.entrada;
  const TXT_MIC = { apagado: 'Usar micrófono', pidiendo: 'Esperando permiso…', escuchando: 'Escuchando tu piano', bloqueado: 'Micrófono bloqueado', 'sin-soporte': 'Micrófono no disponible', 'sin-microfono': 'No encuentro micrófono' };
  const TXT_MIDI = { apagado: 'Conectar por cable', conectado: 'Piano conectado', 'sin-piano': 'Enchufa el piano', bloqueado: 'Cable bloqueado aquí', 'sin-soporte': 'Navegador sin MIDI' };
  function conexiones() {
    document.querySelectorAll('.bt-mic').forEach(b => { b.classList.toggle('on', E.estado.mic === 'escuchando'); b.querySelector('span').textContent = TXT_MIC[E.estado.mic]; });
    document.querySelectorAll('.bt-midi').forEach(b => { b.classList.toggle('on', E.estado.midi === 'conectado'); b.querySelector('span').textContent = TXT_MIDI[E.estado.midi]; b.title = E.estado.midiNombre; });
  }
  E.alCambiar.add(conexiones);
  document.addEventListener('click', async e => {
    if (e.target.closest('.bt-mic')) {
      if (E.estado.mic === 'escuchando') return E.apagarMic();
      if (await E.conectarMic()) aviso('Listo: toca una nota y mira si la reconozco. Las notas sueltas funcionan mejor que los acordes.');
      else aviso(E.estado.mic === 'bloqueado' ? 'El navegador no dejó usar el micrófono. Revisa el permiso en el candado de la barra de direcciones.' : 'No pude usar un micrófono en este equipo.');
    }
    if (e.target.closest('.bt-midi')) {
      if (await E.conectarMidi()) aviso(E.estado.midi === 'conectado' ? 'Conectado: ' + E.estado.midiNombre : 'Enchufa el piano por USB y préndelo: se conecta solo.');
      else aviso('Aquí no se puede usar el cable. Abre Piano Master en Chrome o Edge desde su sitio web, o usa el micrófono.');
    }
  });
  setInterval(() => {
    if (E.estado.mic !== 'escuchando') return;
    const n = Math.min(1, Math.sqrt(E.estado.micNivel) * 2.4);
    document.querySelectorAll('.bt-mic').forEach(b => { b.style.setProperty('--n', n); b.querySelector('span').textContent = E.estado.micNota != null ? 'Oigo ' + PM.musica.nombre(E.estado.micNota, true) : TXT_MIC.escuchando; });
  }, 90);

  // ---------- piano libre ----------
  let tl = null, baja = null, rafL = 0, barras = [];
  function libre(si) {
    if (!si) { if (tl) tl.destruir(); tl = null; if (baja) baja(); cancelAnimationFrame(rafL); return; }
    const chico = innerWidth < 600; E.octava = 0;
    tl = PM.teclado($('#libre-teclado'), chico ? { lo: 60, hi: 76 } : { lo: 48, hi: 84 });
    barras = []; const cv = $('#libre-roll'), g = cv.getContext('2d');
    baja = E.suscribir(e => { if (e.tipo === 'on') barras.push({ m: e.m, a: e.t, b: null }); else { const b = barras.findLast(x => x.m === e.m && x.b == null); if (b) b.b = e.t; } nombreAcorde(); });
    const cuadro = t => {
      rafL = requestAnimationFrame(cuadro);
      const d = Math.min(2, devicePixelRatio || 1), r = cv.parentElement.getBoundingClientRect();
      if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, r.width, r.height);
      const geo = tl.geo; barras = barras.filter(b => b.b == null || (t - b.b) * .12 < r.height);
      for (const b of barras) { const k = geo.teclas[b.m]; if (!k) continue; const y1 = r.height - (b.b == null ? 0 : (t - b.b) * .12), y0 = r.height - (t - b.a) * .12; g.fillStyle = b.m < 60 ? PM.colores.izq : PM.colores.der; g.globalAlpha = .9; g.beginPath(); g.roundRect(k.x + 2, y0, k.w - 4, Math.max(4, y1 - y0), 5); g.fill(); }
      g.globalAlpha = 1;
    };
    rafL = requestAnimationFrame(cuadro); nombreAcorde();
  }
  const FORMAS = [['', '0,4,7'], [' menor', '0,3,7'], [' disminuido', '0,3,6'], [' aumentado', '0,4,8'], ['7', '0,4,7,10'], [' mayor 7', '0,4,7,11'], [' menor 7', '0,3,7,10'], [' sus4', '0,5,7'], [' sus2', '0,2,7']];
  function nombreAcorde() {
    const ms = [...E.apretadas.keys()].sort((a, b) => a - b), pcs = [...new Set(ms.map(m => m % 12))]; let t = '';
    if (ms.length === 1) t = PM.musica.nombre(ms[0], true);
    else if (ms.length) { t = ms.map(m => PM.musica.nombre(m)).join(' '); for (const r of [ms[0] % 12, ...pcs]) { const k = pcs.map(p => (p - r + 12) % 12).sort((a, b) => a - b).join(); const f = FORMAS.find(x => x[1] === k); if (f) { t = PM.musica.nombre(r) + f[0]; break; } } }
    $('#libre-nota').textContent = t || 'Toca algo';
  }

  // ---------- ajustes ----------
  const dlg = $('#ajustes'), A = PM.ajustes;
  document.querySelectorAll('.bt-ajustes').forEach(b => b.addEventListener('click', () => dlg.showModal()));
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  for (const el of dlg.querySelectorAll('[data-a]')) {
    const k = el.dataset.a, chk = el.type === 'checkbox';
    if (chk) el.checked = !!A[k]; else el.value = typeof A[k] === 'boolean' ? String(A[k]) : A[k];
    el.addEventListener('input', () => {
      A[k] = chk ? el.checked : el.tagName === 'SELECT' ? el.value === 'true' : parseFloat(el.value);
      if (k === 'volumen') PM.audio.volumen(A[k]);
      PM.guardarAjustes(); PM.redibujarTeclados();
    });
  }

  PM.iniciarReproductor(); conexiones();
  mostrar(location.hash.slice(1) || 'biblioteca');
}
