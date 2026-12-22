/* Teclado de piano en canvas: se toca con mouse o dedos (varios a la vez) y muestra lo que suena. */
{
  const PM = window.PM, neg = PM.musica.esNegra;
  // Geometría compartida con el piano roll: x y ancho de cada tecla
  PM.geometria = (lo, hi, ancho) => {
    while (neg(lo)) lo--; while (neg(hi)) hi++;
    let n = 0; for (let m = lo; m <= hi; m++) if (!neg(m)) n++;
    const w = ancho / n, teclas = {}; let i = 0;
    for (let m = lo; m <= hi; m++) {
      if (neg(m)) { const corr = { 1: -.08, 3: .08, 6: -.1, 8: 0, 10: .1 }[m % 12]; teclas[m] = { x: i * w - w * .3 + corr * w, w: w * .6, negra: true }; }
      else { teclas[m] = { x: i * w, w, negra: false }; i++; }
    }
    return { lo, hi, w, teclas };
  };
  PM.colores = {};
  PM.leerColores = () => {
    const cs = getComputedStyle(document.documentElement);
    for (const k of ['fondo', 'panel', 'linea', 'tinta', 'suave', 'der', 'izq', 'bien', 'mal', 'oro']) PM.colores[k] = cs.getPropertyValue('--' + k).trim() || '#888';
  };

  const vivos = new Set();
  PM.redibujarTeclados = () => vivos.forEach(f => f());
  PM.teclado = (cont, { lo = 60, hi = 84 } = {}) => {
    const cv = document.createElement('canvas'), g = cv.getContext('2d');
    cv.className = 'teclado'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Teclado de piano');
    cont.appendChild(cv);
    const pint = new Map(), dest = new Map(), dedos = new Map();
    let geo, W = 0, H = 0, vivo = true, sucio = true;
    if (!PM.colores.der) PM.leerColores();

    function medir() {
      const r = cont.getBoundingClientRect(), d = Math.min(3, devicePixelRatio || 1);
      W = Math.max(50, r.width); H = Math.max(40, r.height);
      cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0);
      geo = PM.geometria(lo, hi, W); sucio = true;
    }
    function tecla(m) {
      const k = geo.teclas[m], ap = PM.entrada.apretadas.has(m), dd = dest.get(m);
      const color = dd ? dd.color : pint.get(m) || (ap ? '#8fd3ff' : null);
      const h = k.negra ? H * .62 : H, y = ap ? 2 : 0, r = Math.min(6, k.w * .16);
      g.beginPath();
      g.roundRect(k.x + (k.negra ? 0 : .8), -8, k.w - (k.negra ? 0 : 1.6), h + 8 - (k.negra ? 0 : 3) + y, r);
      if (k.negra) {
        const q = g.createLinearGradient(0, 0, 0, h);
        q.addColorStop(0, '#0b0e11'); q.addColorStop(.86, '#2a3138'); q.addColorStop(1, '#12161a');
        g.fillStyle = q; g.fill();
        if (color) { g.fillStyle = color; g.globalAlpha = .92; g.fill(); g.globalAlpha = 1; }
      } else {
        const q = g.createLinearGradient(0, 0, 0, h);
        q.addColorStop(0, '#d9dfe3'); q.addColorStop(.2, '#fbfcfc'); q.addColorStop(1, ap ? '#dfe6ea' : '#f4f6f7');
        g.fillStyle = q; g.fill();
        if (color) { g.fillStyle = color; g.globalAlpha = .82; g.fill(); g.globalAlpha = 1; }
      }
      g.textAlign = 'center';
      const letra = PM.ajustes.letras ? PM.entrada.letraDe(m) : '';
      if (!k.negra) {
        const fs = Math.min(14, k.w * .42);
        if (k.w > 17 || m % 12 === 0) {
          g.fillStyle = color ? '#0c1114' : m % 12 === 0 ? '#2b353d' : '#7b8891';
          g.font = (m % 12 === 0 ? '700 ' : '500 ') + Math.max(9, fs) + 'px system-ui';
          g.fillText(PM.musica.nombre(m, m % 12 === 0 && k.w > 24), k.x + k.w / 2, H - 11);
        }
        if (letra && k.w > 20) { g.fillStyle = color ? '#0c1114aa' : '#a5afb6'; g.font = '600 ' + Math.min(12, fs) + 'px system-ui'; g.fillText(letra, k.x + k.w / 2, H - 28); }
      } else if (letra && k.w > 13) { g.fillStyle = color ? '#0c1114' : '#8896a0'; g.font = '600 ' + Math.min(11, k.w * .5) + 'px system-ui'; g.fillText(letra, k.x + k.w / 2, h - 10); }
    }
    function dibujar() {
      g.clearRect(0, 0, W, H);
      g.fillStyle = '#0a0d10'; g.fillRect(0, 0, W, H);
      for (let m = geo.lo; m <= geo.hi; m++) if (!neg(m)) tecla(m);
      for (let m = geo.lo; m <= geo.hi; m++) if (neg(m)) tecla(m);
      const s = g.createLinearGradient(0, 0, 0, 10);
      s.addColorStop(0, '#000a'); s.addColorStop(1, '#0000'); g.fillStyle = s; g.fillRect(0, 0, W, 10);
    }
    function cuadro() {
      if (!vivo) return;
      const t = performance.now();
      dest.forEach((d, m) => { if (d.hasta < t) { dest.delete(m); sucio = true; } });
      if (sucio) { sucio = false; dibujar(); }
      requestAnimationFrame(cuadro);
    }
    const cual = e => {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (y < H * .62) for (let m = geo.lo; m <= geo.hi; m++) { const k = geo.teclas[m]; if (k.negra && x >= k.x && x < k.x + k.w) return m; }
      for (let m = geo.lo; m <= geo.hi; m++) { const k = geo.teclas[m]; if (!k.negra && x >= k.x && x < k.x + k.w) return m; }
      return null;
    };
    const soltar = e => { const m = dedos.get(e.pointerId); if (m != null) PM.entrada.off(m, 'pantalla'); dedos.delete(e.pointerId); };
    cv.addEventListener('pointerdown', e => {
      e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) {}
      const m = cual(e); if (m == null) return;
      dedos.set(e.pointerId, m); PM.entrada.on(m, .8, 'pantalla');
    });
    cv.addEventListener('pointermove', e => {
      if (!dedos.has(e.pointerId)) return;
      const m = cual(e); if (m === dedos.get(e.pointerId) || m == null) return;
      PM.entrada.off(dedos.get(e.pointerId), 'pantalla'); dedos.set(e.pointerId, m); PM.entrada.on(m, .7, 'pantalla');
    });
    cv.addEventListener('pointerup', soltar); cv.addEventListener('pointercancel', soltar);
    cv.addEventListener('contextmenu', e => e.preventDefault());
    const baja = PM.entrada.suscribir(() => { sucio = true; });
    const ro = new ResizeObserver(medir); ro.observe(cont);
    const redibujar = () => { sucio = true; }; vivos.add(redibujar);
    medir(); cuadro();
    return {
      get geo() { return geo; },
      rango(a, b) { lo = a; hi = b; medir(); },
      pintar(m, c) { if ((pint.get(m) || null) === (c || null)) return; c ? pint.set(m, c) : pint.delete(m); sucio = true; },
      limpiar() { pint.clear(); dest.clear(); sucio = true; },
      destello(m, color, ms = 300) { dest.set(m, { color, hasta: performance.now() + ms }); sucio = true; },
      redibujar() { sucio = true; },
      destruir() { vivo = false; vivos.delete(redibujar); baja(); ro.disconnect(); dedos.forEach(m => PM.entrada.off(m, 'pantalla')); cv.remove(); },
    };
  };
}
