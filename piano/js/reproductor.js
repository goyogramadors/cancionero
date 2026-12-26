/* Piano roll: la música cae hacia el teclado. Modos escuchar, practicar (espera) y desafío (puntaje). */
{
  const PM = window.PM, $ = s => document.querySelector(s), neg = PM.musica.esNegra, C = PM.colores;
  const JUSTO = .075, BIEN = .19, LAT_MIC = .085; // segundos reales
  let S = null;        // canción
  let N = [];          // notas de esta pasada
  let tec = null, cv, g, W = 0, H = 0, mini, mg, op = {}, hold = 0;
  const G = { modo: 'practicar', mano: 'R', vel: 1, t: 0, corre: false, espera: false, a: null, b: null, fin: 0 };
  let pts, efectos = [], chispas = [], pulso = 0, ip = 0, ultimoAcierto = 0, previoT = 0, bloqueo = null;
  PM.rep = { G, get notas() { return N; }, get puntos() { return pts; }, get cancion() { return S; } };

  const conMic = () => PM.entrada.estado.mic === 'escuchando';
  const suenaAcomp = () => !conMic() || G.modo === 'escuchar' || PM.ajustes.audifonos;

  function pulsosDe(c) {
    if (c.pulsos && c.pulsos.length) return c.pulsos;
    const q = 60 / c.bpm, paso = c.compas % 1 ? .5 : 1, n = Math.round(c.compas / paso), r = [];
    for (let i = -Math.round((c.anacrusa || 0) / paso); ; i++) {
      const t = (i * paso + (c.anacrusa || 0)) * q; if (t > G.fin + .01) break;
      r.push({ t, f: ((i % n) + n) % n === 0 });
    }
    return r;
  }
  let pulsos = [], tAyuda = 0;

  PM.abrirCancion = (c, o = {}) => {
    S = c; op = o;
    G.modo = o.modo || G.modo; G.vel = PM.store.get('vel_' + c.id, 1); G.a = G.b = null;
    const hayL = c.notas.some(n => n.h === 'L'), hayR = c.notas.some(n => n.h === 'R');
    G.dos = hayL && hayR;
    G.mano = !G.dos ? 'B' : o.mano || 'R';
    G.fin = Math.max(...c.notas.map(n => n.t + n.d));
    pulsos = pulsosDe(c);
    $('#rep-titulo').textContent = c.titulo; $('#rep-autor').textContent = c.autor || '';
    $('#rep-aprox').hidden = !c.aprox;
    PM.ir('tocar');
    let lo = Math.min(...c.notas.map(n => n.m)) - 1, hi = Math.max(...c.notas.map(n => n.m)) + 1;
    const min = innerWidth < 600 ? 14 : 24;
    while (hi - lo < min) { if (hi < 108) hi++; if (hi - lo < min && lo > 21) lo--; }
    if (tec) tec.destruir();
    tec = PM.teclado($('#rep-teclado'), { lo, hi });
    medir(); acomodar(); reiniciar(); pintarControles();
  };
  function acomodar() { PM.entrada.acomodar(S.notas.filter(n => G.mano === 'B' || n.h === G.mano).map(n => n.m)); if (tec) tec.redibujar(); }
  const esMia = n => G.modo !== 'escuchar' && (G.mano === 'B' || n.h === G.mano);

  function reiniciar(desde) {
    PM.audio.callar();
    const ini = desde != null ? desde : G.a != null ? G.a : null;
    G.t = ini != null ? ini - .8 : -Math.min(2, PM.ajustes.ventana * .6);
    N = S.notas.map(n => ({ ...n, mia: esMia(n), est: ini != null && n.t < ini - .01 ? 3 : 0, son: ini != null && n.t < ini - .01 }));
    ip = 0; G.espera = false; efectos = []; chispas = [];
    pts = { justo: 0, bien: 0, falla: 0, malas: 0, racha: 0, max: 0, puntos: 0, total: N.filter(n => n.mia && n.est === 0).length };
    pulso = pulsos.findIndex(p => p.t >= G.t); if (pulso < 0) pulso = pulsos.length;
    if (tec) tec.limpiar();
    $('#rep-fin').hidden = true; hud();
  }
  function correr(si) {
    if (si && G.t >= G.fin) reiniciar();
    clearTimeout(tAyuda); $('#rep-ayuda').hidden = false; if (si) tAyuda = setTimeout(() => $('#rep-ayuda').hidden = true, 3500);
    G.corre = si; if (si) { PM.audio.contexto(); previoT = performance.now(); }
    else PM.audio.callar();
    const b = $('#rep-play'); b.classList.toggle('on', si); b.setAttribute('aria-label', si ? 'Pausar' : 'Tocar'); b.querySelector('span').textContent = si ? 'Pausar' : 'Tocar';
    if (si && navigator.wakeLock) navigator.wakeLock.request('screen').then(w => bloqueo = w).catch(() => {});
    if (!si && bloqueo) { bloqueo.release().catch(() => {}); bloqueo = null; }
  }
  PM.cerrarCancion = () => { if (!S) return; correr(false); $('#rep-fin').hidden = true; if (tec) { tec.destruir(); tec = null; } S = null; };

  // ---------- lo que toca la persona ----------
  function grupo() { // notas que el juego espera ahora
    if (!S || G.modo === 'escuchar') return [];
    const v = N.filter(n => n.mia && n.est === 0 && Math.abs(n.t - G.t) < (G.modo === 'practicar' ? .3 : .3 * G.vel));
    if (!v.length) return [];
    let r = v[0]; v.forEach(n => { if (Math.abs(n.t - G.t) < Math.abs(r.t - G.t)) r = n; });
    return N.filter(n => n.mia && n.est < 2 && Math.abs(n.t - r.t) < .04);
  }
  PM.entrada.esperadas = () => PM.vista === 'tocar' && G.corre ? grupo().map(n => n.m) : [];

  PM.entrada.suscribir(e => {
    if (e.tipo !== 'on' || PM.vista !== 'tocar' || !S || !$('#rep-fin').hidden) return;
    if (G.modo === 'escuchar') return;
    if (!G.corre) { if (G.modo !== 'practicar') return; const p = N.find(n => n.mia && n.est === 0); if (!p || p.m !== e.m) return; G.t = Math.max(G.t, p.t - .01); correr(true); }
    const mic = e.fuente === 'mic', oct = mic && PM.ajustes.octavas;
    const ahora = G.t - (mic && G.modo === 'desafio' ? LAT_MIC * G.vel : 0);
    const sirve = n => n.m === e.m || oct && (n.m - e.m) % 12 === 0;
    const tol = G.modo === 'practicar' ? .32 : BIEN * G.vel;
    let mejor = null;
    for (const n of N) {
      if (n.t > ahora + tol) break;
      if (!n.mia || n.est !== 0 || !sirve(n) || G.modo === 'desafio' && n.t < ahora - tol) continue;
      if (!mejor || Math.abs(n.t - ahora) < Math.abs(mejor.t - ahora) - .001 || n.m === e.m && Math.abs(n.t - mejor.t) < .001) mejor = n;
      if (G.modo === 'practicar') break;
    }
    // En práctica con acordes, la primera que sirve puede no ser la exacta
    if (mejor && G.modo === 'practicar') mejor = N.find(n => n.mia && n.est === 0 && n.m === e.m && Math.abs(n.t - mejor.t) < .04) || mejor;
    if (mejor) return acierto(mejor, Math.abs(mejor.t - ahora) / G.vel);
    // El micrófono confunde armónicos y resonancias: sólo cuenta error si no viene pegado a un acierto
    if (mic && (performance.now() - ultimoAcierto < 260 || N.some(n => n.mia && n.est === 1 && (n.m - e.m) % 12 === 0 && n.t + n.d + .2 > G.t && n.t <= G.t + .3))) return;
    pts.malas++; pts.racha = 0; if (tec) tec.destello(e.m, C.mal, 260); hud();
  });
  function acierto(n, dt) {
    n.est = 1; n.golpe = performance.now(); ultimoAcierto = n.golpe;
    const justo = G.modo === 'practicar' || dt <= JUSTO;
    pts[justo ? 'justo' : 'bien']++; pts.racha++; pts.max = Math.max(pts.max, pts.racha);
    pts.puntos += (justo ? 100 : 60) + Math.min(50, Math.floor(pts.racha / 5) * 10);
    if (tec) tec.destello(n.m, justo ? C.bien : C.oro, 260);
    const k = tec.geo.teclas[n.m];
    if (k) {
      const x = k.x + k.w / 2;
      if (G.modo === 'desafio') efectos.push({ x, txt: justo ? 'Justo' : 'Bien', c: justo ? C.bien : C.oro, t: performance.now() });
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) for (let i = 0; i < 9; i++) chispas.push({ x, y: H - 3, vx: (Math.random() - .5) * 190, vy: -70 - Math.random() * 190, t: performance.now(), c: n.h === 'L' ? C.izq : C.der });
    }
    hud();
  }

  const precision = () => { const ok = pts.justo + pts.bien * .7; const n = G.modo === 'practicar' ? pts.justo + pts.malas : pts.justo + pts.bien + pts.falla + pts.malas * .5; return n ? ok / n : 0; };
  function hud() {
    $('#rep-racha').textContent = pts.racha; $('#rep-puntos').textContent = pts.puntos.toLocaleString('es-CL');
    const n = pts.justo + pts.bien + pts.falla + pts.malas;
    $('#rep-prec').textContent = n ? Math.round(precision() * 100) + ' %' : '–';
    $('#rep-hud').style.visibility = G.modo === 'escuchar' ? 'hidden' : '';
  }

  // ---------- reloj ----------
  function avanzar(dt) {
    let nt = G.t + dt * G.vel; G.espera = false;
    if (G.modo === 'practicar') {
      while (ip < N.length && !(N[ip].mia && N[ip].est === 0)) ip++;
      if (ip < N.length && nt >= N[ip].t) { nt = Math.max(G.t, N[ip].t); G.espera = true; }
    }
    for (const n of N) {
      if (n.t > nt) break;
      if (!n.mia && !n.son) {
        n.son = true; n.golpe = performance.now(); if (n.est === 0) n.est = 1;
        if (suenaAcomp()) PM.audio.tocar(n.m, n.d / G.vel, G.modo === 'escuchar' ? .7 : .4);
      }
      if (n.mia && n.est === 0 && G.modo === 'desafio' && nt - (conMic() ? LAT_MIC * G.vel : 0) > n.t + BIEN * G.vel) { n.est = 2; pts.falla++; pts.racha = 0; hud(); }
    }
    while (pulso < pulsos.length && pulsos[pulso].t <= nt) {
      if (PM.ajustes.metronomo && suenaAcomp()) PM.audio.click(pulsos[pulso].f);
      pulso++;
    }
    G.t = nt;
    if (G.a != null && G.b != null && nt >= G.b && !G.espera) return reiniciar();
    if (nt > G.fin + .5) terminar();
  }
  function terminar() {
    correr(false);
    if (G.modo === 'escuchar') { reiniciar(); return; }
    const p = precision(), completa = pts.total > 0;
    const e = !completa ? 0 : p >= .95 ? 3 : p >= .8 ? 2 : p >= .6 ? 1 : 0;
    const res = { precision: p, estrellas: e, rachaMax: pts.max };
    const pr = PM.store.get('progreso', {}), k = S.id, ant = pr[k] || {};
    const entera = G.a == null;
    if (entera) {
      const cl = G.modo === 'desafio' ? 'estrellas' : 'practica';
      pr[k] = { ...ant, [cl]: Math.max(ant[cl] || 0, e), mejor: G.modo === 'desafio' ? Math.max(ant.mejor || 0, pts.puntos) : ant.mejor };
      PM.store.set('progreso', pr);
    }
    $('#fin-titulo').textContent = e === 3 ? 'Impecable' : e === 2 ? 'Muy bien' : e === 1 ? 'Vas bien' : 'Otra vuelta y sale';
    $('#fin-estrellas').innerHTML = PM.estrellas(e);
    const dato = (v, t) => `<div><b>${v}</b><span>${t}</span></div>`;
    $('#fin-datos').innerHTML = dato(Math.round(p * 100) + ' %', 'precisión') + (G.modo === 'desafio'
      ? dato(pts.justo, 'justas') + dato(pts.bien, 'bien') + dato(pts.falla, 'perdidas') : dato(pts.justo, 'notas') ) + dato(pts.malas, 'equivocadas') + dato(pts.max, 'racha máxima');
    const sig = $('#fin-sig');
    if (G.modo === 'practicar') { sig.textContent = 'Pasar al desafío'; sig.onclick = () => { G.modo = 'desafio'; pintarControles(); reiniciar(); correr(true); }; }
    else if (e < 2 && G.vel > .55) { sig.textContent = 'Repetir más lento'; sig.onclick = () => { velocidad(G.vel - .15); reiniciar(); correr(true); }; }
    else if (G.vel < .99) { sig.textContent = 'Subir la velocidad'; sig.onclick = () => { velocidad(Math.min(1, G.vel + .1)); reiniciar(); correr(true); }; }
    else { sig.textContent = 'Practicar'; sig.onclick = () => { G.modo = 'practicar'; pintarControles(); reiniciar(); correr(true); }; }
    $('#rep-fin').hidden = false; $('#fin-otra').focus();
    if (op.alTerminar) op.alTerminar(res);
  }

  // ---------- dibujo ----------
  function medir() {
    if (!cv) return;
    const d = Math.min(2, devicePixelRatio || 1), r = cv.parentElement.getBoundingClientRect();
    W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0);
    const q = mini.getBoundingClientRect(); mini.width = q.width * d; mini.height = q.height * d; mg.setTransform(d, 0, 0, d, 0, 0);
  }
  function dibujar(ahora) {
    if (!tec || H < 10) return;
    const geo = tec.geo, pps = H / PM.ajustes.ventana, y = t => H - (t - G.t) * pps;
    g.clearRect(0, 0, W, H);
    for (let m = geo.lo; m <= geo.hi; m++) {
      const k = geo.teclas[m];
      if (k.negra) { g.fillStyle = '#00000038'; g.fillRect(k.x, 0, k.w, H); }
      else if (m % 12 === 0 || m % 12 === 5) { g.fillStyle = m % 12 ? '#ffffff0a' : '#ffffff1c'; g.fillRect(k.x, 0, 1, H); }
    }
    for (const p of pulsos) {
      if (p.t < G.t) continue; const yy = y(p.t); if (yy < 0) break;
      g.fillStyle = p.f ? '#ffffff2b' : '#ffffff0d'; g.fillRect(0, yy, W, 1);
    }
    if (G.a != null) for (const [t, s] of [[G.a, 'A'], [G.b, 'B']]) if (t != null) { const yy = y(t); if (yy > 0 && yy < H + 4) { g.fillStyle = C.oro; g.fillRect(0, yy - 1, W, 2); g.font = '700 12px system-ui'; g.textAlign = 'left'; g.fillText(s, 6, yy - 5); } }
    // Notas
    const late = .5 + .5 * Math.sin(ahora / 170), espero = G.espera && ip < N.length ? N[ip].t : null;
    const encendidas = new Map();
    for (const n of N) {
      const yb = y(n.t), yt = y(n.t + n.d); if (yt > H + 30 && n.t + n.d < G.t) continue; if (yb < -4) break;
      const k = geo.teclas[n.m]; if (!k) continue;
      const base = n.h === 'L' ? C.izq : C.der, h = Math.max(7, yb - yt - 1.5), pad = k.negra ? 0 : Math.min(3, k.w * .08);
      let col = base, al = n.mia || G.modo === 'escuchar' ? 1 : .3;
      if (n.est === 2) { col = C.mal; al = .45; }
      if (n.est === 1 && n.mia) col = C.bien;
      if (n.est === 3) al = .15;
      const esta = espero != null && n.mia && n.est === 0 && Math.abs(n.t - espero) < .04;
      g.globalAlpha = al;
      g.beginPath(); g.roundRect(k.x + pad, yt, k.w - pad * 2, h, Math.min(7, k.w * .25));
      if (esta || n.est === 1 && G.t < n.t + n.d) { g.shadowColor = col; g.shadowBlur = esta ? 10 + late * 18 : 16; }
      g.fillStyle = col; g.fill(); g.shadowBlur = 0;
      if (k.negra) { g.fillStyle = '#0004'; g.fill(); }
      g.fillStyle = '#ffffff40'; g.fillRect(k.x + pad + 3, yt + 2, k.w - pad * 2 - 6, 1.5);
      if (k.w > 17 && h > 17 && yb > 8) {
        g.fillStyle = k.negra ? '#fff' : '#06110f'; g.textAlign = 'center';
        const nm = PM.musica.nombre(n.m); g.font = '700 ' + Math.min(15, k.w * (nm.length > 3 ? .33 : .42)) + 'px system-ui';
        g.fillText(nm, k.x + k.w / 2, Math.min(yb, H) - 7);
      }
      g.globalAlpha = 1;
      if (esta) encendidas.set(n.m, base);
      else if (n.t <= G.t && n.t + n.d > G.t && G.corre && (!n.mia || n.est === 1) && n.est !== 3) encendidas.set(n.m, base);
    }
    for (let m = geo.lo; m <= geo.hi; m++) tec.pintar(m, encendidas.get(m) || null);
    // Línea de toque
    const gr = g.createLinearGradient(0, H - 46, 0, H); gr.addColorStop(0, '#fff0'); gr.addColorStop(1, G.espera ? '#ffd25733' : '#ffffff14');
    g.fillStyle = gr; g.fillRect(0, H - 46, W, 46);
    g.fillStyle = G.espera ? C.oro : '#fff9'; g.fillRect(0, H - 2, W, 2);
    chispas = chispas.filter(c => ahora - c.t < 520);
    for (const c of chispas) { const s = (ahora - c.t) / 1000; g.globalAlpha = 1 - s / .52; g.fillStyle = c.c; g.beginPath(); g.arc(c.x + c.vx * s, c.y + c.vy * s + 330 * s * s, 2.6, 0, 7); g.fill(); }
    efectos = efectos.filter(e => ahora - e.t < 600); g.textAlign = 'center'; g.font = '700 15px system-ui';
    for (const e of efectos) { const s = (ahora - e.t) / 600; g.globalAlpha = 1 - s; g.fillStyle = e.c; g.fillText(e.txt, Math.max(24, Math.min(W - 24, e.x)), H - 22 - s * 34); }
    g.globalAlpha = 1;
    // Mapa de la canción
    const mw = mini.clientWidth, mh = mini.clientHeight, X = t => t / G.fin * mw, lo = geo.lo, hi = geo.hi;
    mg.clearRect(0, 0, mw, mh);
    if (G.a != null) { mg.fillStyle = '#ffd25730'; mg.fillRect(X(G.a), 0, X(G.b != null ? G.b : G.t) - X(G.a), mh); }
    for (const n of N) { mg.fillStyle = n.est === 2 ? C.mal : n.est === 1 && n.mia ? C.bien : n.h === 'L' ? C.izq : C.der; mg.globalAlpha = n.mia || G.modo === 'escuchar' ? .9 : .35; mg.fillRect(X(n.t), 4 + (mh - 10) * (1 - (n.m - lo) / (hi - lo)), Math.max(1.5, X(n.d) - .6), 2.2); }
    mg.globalAlpha = 1; mg.fillStyle = '#fff'; mg.fillRect(Math.max(0, X(G.t)) - 1, 0, 2, mh);
  }
  function cuadro(ahora) {
    if (S && PM.vista === 'tocar') {
      const dt = Math.min(.1, (ahora - previoT) / 1000); previoT = ahora;
      if (G.corre && dt > 0) avanzar(dt);
      if (S) dibujar(ahora);
    }
    requestAnimationFrame(cuadro);
  }

  // ---------- controles ----------
  function velocidad(v) {
    G.vel = Math.round(Math.max(.25, Math.min(1.5, v)) * 20) / 20; $('#rep-vel').value = G.vel * 100;
    $('#rep-vel-txt').textContent = Math.round(G.vel * 100) + ' %'; $('#rep-bpm').textContent = Math.round(S.bpm * G.vel) + ' bpm';
    if (S) PM.store.set('vel_' + S.id, G.vel);
  }
  function pintarControles() {
    document.querySelectorAll('#rep-modo button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === G.modo));
    document.querySelectorAll('#rep-mano button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === G.mano));
    $('#rep-mano').hidden = !G.dos || G.modo === 'escuchar';
    $('#rep-metro').setAttribute('aria-pressed', !!PM.ajustes.metronomo);
    const l = $('#rep-bucle'); l.setAttribute('aria-pressed', G.a != null);
    l.textContent = G.a == null ? 'Repetir desde aquí' : G.b == null ? 'Hasta aquí' : 'Quitar repetición';
    $('#rep-ayuda').textContent = { escuchar: 'La app toca y tú miras.', practicar: 'La música avanza sólo cuando tocas la nota iluminada.', desafio: 'La música no para: toca cada nota justo en la línea.' }[G.modo];
    velocidad(G.vel); hud();
  }
  PM.iniciarReproductor = () => {
    cv = $('#rep-roll'); g = cv.getContext('2d'); mini = $('#rep-mini'); mg = mini.getContext('2d');
    new ResizeObserver(medir).observe(cv.parentElement);
    const seg = (id, f) => $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (b) { f(b.dataset.v); acomodar(); const c = G.corre; correr(false); reiniciar(); pintarControles(); if (c) correr(true); b.blur(); } });
    seg('#rep-modo', v => G.modo = v); seg('#rep-mano', v => G.mano = v);
    const clic = (id, f) => $(id).addEventListener('click', e => { f(); e.currentTarget.blur(); });
    clic('#rep-play', () => correr(!G.corre));
    clic('#rep-reinicio', () => { const c = G.corre; reiniciar(); if (c) correr(true); });
    clic('#rep-menos', () => velocidad(G.vel - .05)); clic('#rep-mas', () => velocidad(G.vel + .05));
    $('#rep-vel').addEventListener('input', e => velocidad(e.target.value / 100));
    $('#rep-vel').addEventListener('change', e => e.target.blur());
    clic('#rep-metro', () => { PM.ajustes.metronomo = !PM.ajustes.metronomo; PM.guardarAjustes(); pintarControles(); });
    const alPulso = t => { let r = 0; for (const p of pulsos) { if (p.f && p.t <= t + .05) r = p.t; } return r; };
    clic('#rep-bucle', () => {
      if (G.a == null) G.a = alPulso(Math.max(0, G.t));
      else if (G.b == null) { const s = pulsos.find(p => p.f && p.t > Math.max(G.t, G.a) + .02); G.b = s ? s.t : G.fin; if (G.b <= G.a) G.b = G.fin; reiniciar(); }
      else G.a = G.b = null;
      pintarControles();
    });
    // Mapa: clic salta; arrastrar marca un trozo para repetir
    let m0 = null;
    const tDe = e => { const r = mini.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * G.fin; };
    mini.addEventListener('pointerdown', e => { m0 = { x: e.clientX, t: tDe(e) }; mini.setPointerCapture(e.pointerId); });
    mini.addEventListener('pointermove', e => { if (m0 && Math.abs(e.clientX - m0.x) > 12) { const t = tDe(e); G.a = alPulso(Math.min(t, m0.t)); G.b = Math.max(t, m0.t, G.a + .3); } });
    mini.addEventListener('pointerup', e => {
      if (!m0) return; const movio = Math.abs(e.clientX - m0.x) > 12;
      if (movio) { const s = pulsos.find(p => p.f && p.t >= G.b - .05); G.b = s ? s.t : G.fin; reiniciar(); }
      else { G.a = G.b = null; reiniciar(alPulso(m0.t)); }
      m0 = null; pintarControles();
    });
    clic('#rep-volver', () => PM.ir((op.volverA || '#biblioteca').slice(1)));
    clic('#fin-otra', () => { reiniciar(); correr(true); });
    clic('#fin-volver', () => PM.ir((op.volverA || '#biblioteca').slice(1)));
    addEventListener('keydown', e => {
      if (PM.vista !== 'tocar' || document.querySelector('dialog[open]')) return;
      if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); if ($('#rep-fin').hidden) correr(!G.corre); }
      if (e.code === 'ArrowLeft' && e.target.type !== 'range') { G.a = G.b = null; reiniciar(alPulso(Math.max(0, G.t - 2))); pintarControles(); }
      if (e.code === 'ArrowUp') { e.preventDefault(); velocidad(G.vel + .05); } if (e.code === 'ArrowDown') { e.preventDefault(); velocidad(G.vel - .05); }
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && G.corre) correr(false); });
    requestAnimationFrame(cuadro);
  };
}
