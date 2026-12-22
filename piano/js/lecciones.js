/* Piano Master · lecciones-juegos.
   Registra PM.lecciones = { montar(contenedor), desmontar() }. Ver CONTRATO.md.
   Orden del archivo: utilidades, dibujos, contenido, juegos, pantallas. */
(function () {
  'use strict';
  const PM = window.PM = window.PM || {};

  const COLOR = { der: '#37d0c0', izq: '#ff8a5c', bien: '#7be07b', mal: '#ff5d6c', oro: '#ffd257' };
  const CLAVE_PROGRESO = 'lecciones_progreso';
  const CLAVE_LIBRE = 'lecciones_libre';

  let raiz = null;     // contenedor del montaje actual
  let ambito = null;   // recursos vivos de la pantalla actual
  let aviso = null;    // resultado de una pieza, para mostrarlo al volver al camino

  /* ---------- utilidades ---------- */

  const nombre = (m, oct) => PM.musica.nombre(m, oct);
  const clase = m => ((m % 12) + 12) % 12;
  const azar = lista => lista[Math.floor(Math.random() * lista.length)];
  const limitar = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function boton(texto, fn, cls) {
    const b = el('button', 'btn lx-btn' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    b.textContent = texto;
    b.addEventListener('click', () => { b.blur(); fn(b); });
    return b;
  }

  /* Todo lo que hay que cancelar al cambiar de pantalla pasa por aquí. */
  function crearAmbito() {
    const fines = [];
    const tiempos = new Set();
    let vivo = true;
    return {
      get vivo() { return vivo; },
      espera(fn, ms) {
        const id = setTimeout(() => { tiempos.delete(id); if (vivo) fn(); }, ms);
        tiempos.add(id);
        return id;
      },
      cancela(id) { clearTimeout(id); tiempos.delete(id); },
      cuadro(fn) {
        let id = 0, activo = true;
        const paso = () => { if (!vivo || !activo) return; fn(performance.now()); id = requestAnimationFrame(paso); };
        id = requestAnimationFrame(paso);
        const parar = () => { activo = false; cancelAnimationFrame(id); };
        fines.push(parar);
        return parar;
      },
      escucha(fn) { fines.push(PM.entrada.suscribir(ev => { if (vivo) fn(ev); })); },
      evento(obj, tipo, fn) { obj.addEventListener(tipo, fn); fines.push(() => obj.removeEventListener(tipo, fn)); },
      teclado(caja, lo, hi) {
        const t = PM.teclado(caja, { lo, hi });
        fines.push(() => t.destruir());
        return t;
      },
      fin() {
        if (!vivo) return;
        vivo = false;
        tiempos.forEach(clearTimeout);
        tiempos.clear();
        fines.splice(0).forEach(f => { try { f(); } catch (e) { /* seguir limpiando */ } });
        try { PM.audio.callar(); } catch (e) { /* sin audio */ }
      }
    };
  }

  function pantalla(cls) {
    if (ambito) ambito.fin();
    ambito = crearAmbito();
    raiz.innerHTML = '';
    const caja = el('div', 'lx ' + cls);
    raiz.appendChild(caja);
    window.scrollTo(0, 0);
    return { caja, s: ambito };
  }

  /* En pantallas angostas se muestran menos teclas para que cada una se pueda tocar. */
  function rangoVisible(r) {
    return (raiz.clientWidth < 520 && r.length === 4) ? [r[2], r[3]] : [r[0], r[1]];
  }

  const leer = clave => PM.store.get(clave, {}) || {};
  function guardarMejor(clave, id, res) {
    const p = leer(clave), antes = p[id] || { est: 0, pts: 0, veces: 0 };
    p[id] = {
      est: Math.max(antes.est || 0, res.estrellas),
      pts: Math.max(antes.pts || 0, res.puntos || 0),
      veces: (antes.veces || 0) + 1
    };
    PM.store.set(clave, p);
    return { mejora: res.estrellas > (antes.est || 0) };
  }
  const estrellasDe = razon => razon >= 0.9 ? 3 : razon >= 0.7 ? 2 : razon >= 0.45 ? 1 : 0;

  /* ---------- dibujos ---------- */

  const TRAZO_ESTRELLA = 'M12 2.6l2.8 6 6.5.8-4.8 4.5 1.3 6.5L12 17.2l-5.8 3.2 1.3-6.5L2.7 9.4l6.5-.8z';
  function estrellas(n, cls) {
    let h = `<span class="lx-estrellas ${cls || ''}" role="img" aria-label="${n} de 3 estrellas">`;
    for (let i = 0; i < 3; i++) h += `<svg viewBox="0 0 24 24" class="${i < n ? 'on' : ''}" aria-hidden="true"><path d="${TRAZO_ESTRELLA}"/></svg>`;
    return h + '</span>';
  }

  const IDX = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
  const grado = m => (Math.floor(m / 12) - 1) * 7 + IDX[clase(m)];
  const CLAVES = {
    sol: { base: 30, svg: '<path class="lx-clave" d="M27 72c-6 1-9-8-2-11 9-3 16 5 13 13-4 10-24 9-26-5-2-15 22-23 23-41 1-13-8-14-11-3-4 14 5 42 8 65 1 11-12 13-14 5"/><circle class="lx-lleno" cx="21" cy="94" r="3.4"/>' },
    fa: { base: 18, svg: '<path class="lx-clave" d="M14 51c-1-12 20-17 23-1 2 14-8 26-24 32"/><circle class="lx-lleno" cx="17" cy="51" r="4.2"/><circle class="lx-lleno" cx="44" cy="45" r="2.3"/><circle class="lx-lleno" cx="44" cy="55" r="2.3"/>' }
  };

  /* Pentagrama. Líneas en y = 40..80, cada grado son 5 unidades. */
  function pentagrama(clave, notas, op) {
    op = op || {};
    const paso = op.paso || 40, x0 = op.x0 || 84;
    const ancho = op.ancho || Math.max(150, x0 + notas.length * paso);
    let h = `<svg class="lx-penta" viewBox="0 0 ${ancho} 120" role="img" aria-label="Pentagrama en clave de ${clave}">`;
    for (let y = 40; y <= 80; y += 10) h += `<line class="lx-linea" x1="4" x2="${ancho - 4}" y1="${y}" y2="${y}"/>`;
    h += CLAVES[clave].svg;
    notas.forEach((m, i) => {
      const x = x0 + i * paso, y = 80 - (grado(m) - CLAVES[clave].base) * 5;
      for (let a = 90; a <= y; a += 10) h += `<line class="lx-linea fuerte" x1="${x - 11}" x2="${x + 11}" y1="${a}" y2="${a}"/>`;
      for (let a = 30; a >= y; a -= 10) h += `<line class="lx-linea fuerte" x1="${x - 11}" x2="${x + 11}" y1="${a}" y2="${a}"/>`;
      h += '<g class="lx-nota">';
      if (PM.musica.esNegra(m)) h += `<path class="lx-sost" d="M${x - 18} ${y - 8}v17M${x - 13} ${y - 10}v17M${x - 21} ${y - 2}l11-3M${x - 21} ${y + 5}l11-3"/>`;
      h += `<ellipse cx="${x}" cy="${y}" rx="6.4" ry="4.6" transform="rotate(-18 ${x} ${y})"/>`;
      h += y > 60 ? `<path class="lx-palo" d="M${x + 6} ${y - 1}V${y - 31}"/>` : `<path class="lx-palo" d="M${x - 6} ${y + 1}V${y + 31}"/>`;
      h += '</g>';
      if (op.nombres) h += `<text x="${x}" y="116" text-anchor="middle">${esc(nombre(m))}</text>`;
    });
    return h + '</svg>';
  }

  /* Ritmo: lista de duraciones en negras; negativas son silencios. */
  const PX = 42, X0 = 22;
  function figurasSVG(patron) {
    const total = patron.reduce((a, d) => a + Math.abs(d), 0);
    const ancho = X0 + total * PX + 6;
    let h = `<svg class="lx-figuras" viewBox="0 0 ${ancho} 96" role="img" aria-label="Ritmo de ${total} pulsos">`;
    for (let b = 0; b < total; b++) h += `<path class="lx-pulso" d="M${X0 + b * PX} 74v${b % 4 ? 5 : 10}"/>`;
    h += `<line class="lx-linea" x1="4" x2="${ancho - 4}" y1="56" y2="56"/>`;
    let b = 0, k = 0;
    patron.forEach((d, i) => {
      const x = X0 + b * PX;
      if (b > 0 && b % 4 === 0) h += `<path class="lx-linea fuerte" d="M${x - 15} 36v40"/>`;
      if (d < 0) h += `<path class="lx-silencio" d="M${x - 4} 38l8 9-6 7 7 9c-8-3-10 3-4 8"/>`;
      else {
        h += `<g class="lx-fig" data-k="${k++}"><ellipse class="${d >= 2 ? 'hueca' : ''}" cx="${x}" cy="56" rx="7" ry="5" transform="rotate(-18 ${x} 56)"/>`;
        if (d < 4) h += `<path class="lx-palo" d="M${x + 6.4} 55V22"/>`;
        if (d === 0.5) {
          const parte = Number.isInteger(b) && patron[i + 1] === 0.5;
          const cierra = !Number.isInteger(b) && patron[i - 1] === 0.5;
          if (parte) h += `<path class="lx-barra" d="M${x + 5.6} 23.5h${PX / 2 + 1.6}"/>`;
          else if (!cierra) h += `<path class="lx-palo" d="M${x + 6.4} 22c1 8 9 8 7 18"/>`;
        }
        h += '</g>';
      }
      b += Math.abs(d);
    });
    return h + `<line class="lx-cursor" x1="${X0}" x2="${X0}" y1="12" y2="86"/></svg>`;
  }

  /* ---------- contenido ---------- */

  const BLANCAS = [60, 62, 64, 65, 67, 69, 71];
  const NEGRAS = [61, 63, 66, 68, 70];
  const DOS_OCTAVAS = [48, 72, 60, 72];
  const UNA_OCTAVA = [60, 72];

  /* Melodías de dominio público y ejercicios propios. */
  const PIEZAS = {
    alegria: {
      titulo: 'Himno a la alegría', autor: 'Ludwig van Beethoven', bpm: 76, mano: 'R',
      R: 'E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4:1.5 D4:0.5 D4:2 | E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4:1.5 C4:0.5 C4:2 |'
    },
    izquierda: {
      titulo: 'Pasos de la izquierda', autor: 'Ejercicio', bpm: 72, mano: 'L',
      L: 'C3 D3 E3 F3 | G3:2 E3:2 | F3 E3 D3 E3 | C3:4 | C3 E3 G3 E3 | F3:2 D3:2 | E3 F3 G3 D3 | C3:4 |'
    },
    luna: {
      titulo: 'Au clair de la lune', autor: 'Popular francesa', bpm: 72, mano: 'B',
      R: 'C4 C4 C4 D4 | E4:2 D4:2 | C4 E4 D4 D4 | C4:4 | C4 C4 C4 D4 | E4:2 D4:2 | C4 E4 D4 D4 | C4:4 |',
      L: 'C3:4 | C3:2 G3:2 | C3:2 G3:2 | C3:4 | C3:4 | C3:2 G3:2 | C3:2 G3:2 | C3:4 |'
    },
    escala: {
      titulo: 'La escala de Do', autor: 'Ejercicio', bpm: 72, mano: 'R',
      R: 'C4 D4 E4 F4 | G4 A4 B4 C5 | C5 B4 A4 G4 | F4 E4 D4 C4 | C4 E4 D4 F4 | E4 G4 F4 A4 | G4 B4 A4 B4 | C5:4 |'
    },
    espejo: {
      titulo: 'Escala en espejo', autor: 'Ejercicio', bpm: 80, mano: 'B',
      R: 'C4 D4 E4 F4 | G4 F4 E4 D4 | C4 D4 E4 F4 | G4 A4 B4 C5 | C5 B4 A4 G4 | F4 E4 D4 E4 | C4:4 |',
      L: 'C3 B2 A2 G2 | F2 G2 A2 B2 | C3 B2 A2 G2 | F2 E2 D2 C2 | C2 D2 E2 F2 | G2 A2 B2 G2 | C3:4 |'
    }
  };

  const UNIDADES = [
    { titulo: 'Conoce el teclado', lecciones: [
      { id: 'grupos', titulo: 'Dos negras, tres negras', resumen: 'Ubica Do y Fa sin contar teclas',
        pantallas: [
          { t: 'El mapa está en las negras', p: 'Las teclas negras vienen en grupos de dos y de tres, y ese dibujo se repite en todo el piano. Con eso te orientas sin mirar números.', rango: DOS_OCTAVAS, pinta: { 49: 'izq', 51: 'izq', 54: 'der', 56: 'der', 58: 'der', 61: 'izq', 63: 'izq', 66: 'der', 68: 'der', 70: 'der' } },
          { t: 'Do y Fa', p: 'Do es la blanca pegada a la izquierda del grupo de dos. Fa es la blanca pegada a la izquierda del grupo de tres. Búscalas y tócalas.', rango: DOS_OCTAVAS, pinta: { 48: 'izq', 53: 'der', 60: 'izq', 65: 'der', 72: 'izq' }, suena: [60, 65] }
        ],
        juego: { tipo: 'encuentra', cfg: { notas: [60, 65], rondas: 10, rango: DOS_OCTAVAS, libre: true } } },
      { id: 'blancas', titulo: 'Las siete blancas', resumen: 'De Do a Si, en cualquier orden',
        pantallas: [
          { t: 'Siete nombres que se repiten', p: 'Do, Re, Mi, Fa, Sol, La, Si. Después de Si viene otra vez Do, más agudo.', rango: UNA_OCTAVA, pinta: { 60: 'der', 62: 'der', 64: 'der', 65: 'der', 67: 'der', 69: 'der', 71: 'der' }, suena: BLANCAS.concat(72) },
          { t: 'Usa vecinos', p: 'Re queda entre las dos negras. Mi, justo a su derecha. Si cierra el grupo de tres. No partas siempre desde Do: busca el vecino más cercano.', rango: UNA_OCTAVA, pinta: { 62: 'oro', 64: 'der', 71: 'der' }, suena: [62, 64, 71] }
        ],
        juego: { tipo: 'encuentra', cfg: { notas: BLANCAS, rondas: 14, rango: UNA_OCTAVA, libre: true } } },
      { id: 'sostenidos', titulo: 'Las teclas negras', resumen: 'Sostenidos: medio paso a la derecha',
        pantallas: [
          { t: 'Sostenido es subir un poco', p: 'El signo # se lee sostenido. Do# es la tecla que sigue a Do hacia la derecha, sea negra o blanca. Esa distancia mínima se llama semitono.', rango: UNA_OCTAVA, pinta: { 60: 'izq', 61: 'der' }, suena: [60, 61] },
          { t: 'Las cinco negras', p: 'Do#, Re#, Fa#, Sol# y La#. La misma tecla también puede llamarse por su vecina de la derecha: Do# es igual a Re bemol.', rango: UNA_OCTAVA, pinta: { 61: 'der', 63: 'der', 66: 'der', 68: 'der', 70: 'der' }, suena: NEGRAS }
        ],
        juego: { tipo: 'encuentra', cfg: { notas: NEGRAS.concat([60, 65, 67]), rondas: 14, rango: UNA_OCTAVA, libre: true } } }
    ] },
    { titulo: 'Mano derecha', lecciones: [
      { id: 'cinco', titulo: 'Cinco dedos, cinco teclas', resumen: 'Repite de oído sin mover la mano',
        pantallas: [
          { t: 'Pon la mano', p: 'Pulgar en Do y un dedo por tecla hasta el meñique en Sol. Los dedos se numeran del 1 (pulgar) al 5 (meñique). Dedos curvos, muñeca suelta.', rango: UNA_OCTAVA, pinta: { 60: 'der', 62: 'der', 64: 'der', 65: 'der', 67: 'der' }, suena: [60, 62, 64, 65, 67] },
          { t: 'Escucha y repite', p: 'Vas a oír una nota, luego dos, luego tres. Repítelas en el mismo orden. Fíjate si la melodía sube, baja o se queda.', rango: UNA_OCTAVA, pinta: { 60: 'der', 64: 'der', 67: 'der' }, suena: [60, 64, 67, 64] }
        ],
        juego: { tipo: 'eco', cfg: { notas: [60, 62, 64, 65, 67], largo: 5, rango: UNA_OCTAVA, luz: true } } },
      { id: 'alegria', titulo: 'Tu primera melodía', resumen: 'Himno a la alegría, con cinco dedos',
        pantallas: [
          { t: 'Casi todo son pasos', p: 'La melodía avanza a la tecla de al lado o repite la misma. Parte con el dedo 3 en Mi y no muevas la mano.', rango: UNA_OCTAVA, pinta: { 64: 'oro', 60: 'der', 62: 'der', 65: 'der', 67: 'der' }, suena: [64, 64, 65, 67, 67, 65, 64, 62] }
        ],
        juego: { tipo: 'pieza', cfg: { pieza: 'alegria' } } }
    ] },
    { titulo: 'Leer el pentagrama', lecciones: [
      { id: 'sol', titulo: 'Clave de sol', resumen: 'Las notas de la mano derecha',
        pantallas: [
          { t: 'La clave te da una nota', p: 'La espiral de la clave de sol rodea la segunda línea: ahí vive Sol. Desde ahí cuentas hacia arriba o hacia abajo, línea, espacio, línea.', rango: UNA_OCTAVA, pinta: { 67: 'der' }, penta: { clave: 'sol', notas: [67] }, suena: [67] },
          { t: 'Do central', p: 'Do central va debajo del pentagrama, con su propia rayita. Desde ahí, cada escalón es la siguiente tecla blanca.', rango: UNA_OCTAVA, pinta: { 60: 'oro', 62: 'der', 64: 'der', 65: 'der', 67: 'der' }, penta: { clave: 'sol', notas: [60, 62, 64, 65, 67] }, suena: [60, 62, 64, 65, 67] }
        ],
        juego: { tipo: 'lee', cfg: { clave: 'sol', notas: BLANCAS.concat(72), rondas: 14, rango: UNA_OCTAVA } } },
      { id: 'fa', titulo: 'Clave de fa', resumen: 'Las notas de la mano izquierda',
        pantallas: [
          { t: 'Fa, entre los dos puntos', p: 'Los dos puntos de la clave de fa abrazan la cuarta línea: esa es Fa. Aquí se escribe lo grave, casi siempre para la izquierda.', rango: [48, 60], pinta: { 53: 'izq' }, penta: { clave: 'fa', notas: [53] }, suena: [53] },
          { t: 'De Do a Do', p: 'Este Do está una octava bajo el Do central. Sube paso a paso y llegas al Do central, ahora con su rayita por arriba.', rango: [48, 60], pinta: { 48: 'oro', 50: 'izq', 52: 'izq', 53: 'izq', 55: 'izq', 57: 'izq', 59: 'izq', 60: 'oro' }, penta: { clave: 'fa', notas: [48, 50, 52, 53, 55, 57, 59, 60] }, suena: [48, 50, 52, 53, 55, 57, 59, 60] }
        ],
        juego: { tipo: 'lee', cfg: { clave: 'fa', notas: [48, 50, 52, 53, 55, 57, 59, 60], rondas: 14, rango: [48, 60] } } }
    ] },
    { titulo: 'Ritmo', lecciones: [
      { id: 'pulso', titulo: 'Negras y blancas', resumen: 'Toca justo sobre el pulso',
        pantallas: [
          { t: 'Cuánto dura cada figura', p: 'La negra dura un pulso. La blanca, con la cabeza vacía, dura dos: tocas una vez y esperas. Cuatro pulsos forman un compás.', figuras: [1, 1, 2, 1, 1, 2] },
          { t: 'Primero, la cuenta', p: 'Oirás cuatro golpes de entrada y después te toca a ti. Sirve cualquier tecla: aquí importa cuándo, no cuál. Cuenta en voz alta, de verdad ayuda.', figuras: [2, 2, 1, 1, 2] }
        ],
        juego: { tipo: 'ritmo', cfg: { bpm: 76, patrones: [[1, 1, 1, 1, 1, 1, 1, 1], [1, 1, 2, 1, 1, 2], [2, 1, 1, 2, 2], [1, 2, 1, 2, 2]] } } },
      { id: 'corcheas', titulo: 'Corcheas y silencios', resumen: 'Dos por pulso, y saber callar',
        pantallas: [
          { t: 'Dos en un pulso', p: 'Las corcheas unidas por una barra caben de a dos en un pulso. Cuenta "uno y dos y": la segunda cae en la "y".', figuras: [1, 0.5, 0.5, 1, 1] },
          { t: 'El silencio también se cuenta', p: 'Ese signo quebrado dura un pulso sin tocar. No te apures: el pulso sigue aunque tú no suenes.', figuras: [1, -1, 1, 1, 0.5, 0.5, 1, -1, 1] }
        ],
        juego: { tipo: 'ritmo', cfg: { bpm: 72, patrones: [[1, 1, 0.5, 0.5, 1, 1, 1, 0.5, 0.5, 1], [1, -1, 1, 1, 1, -1, 2], [0.5, 0.5, 1, 1, -1, 0.5, 0.5, 1, 2], [1, 0.5, 0.5, -1, 1, 0.5, 0.5, 0.5, 0.5, 2]] } } }
    ] },
    { titulo: 'Izquierda y dos manos', lecciones: [
      { id: 'izquierda', titulo: 'Despierta la izquierda', resumen: 'Un paseo de cinco teclas graves',
        pantallas: [
          { t: 'Los dedos van al revés', p: 'En la izquierda el meñique (5) cae en Do y el pulgar (1) en Sol. Es normal que se sienta torpe: parte lento.', rango: [48, 60], pinta: { 48: 'izq', 50: 'izq', 52: 'izq', 53: 'izq', 55: 'izq' }, suena: [48, 50, 52, 53, 55] }
        ],
        juego: { tipo: 'pieza', cfg: { pieza: 'izquierda' } } },
      { id: 'dosmanos', titulo: 'Las dos manos juntas', resumen: 'Au clair de la lune, con bajo',
        pantallas: [
          { t: 'Una canta, la otra sostiene', p: 'La derecha lleva la melodía desde Do central. La izquierda sólo alterna Do y Sol, en notas largas.', rango: [48, 67], pinta: { 48: 'izq', 55: 'izq', 60: 'der', 62: 'der', 64: 'der' } },
          { t: 'Cómo practicarla', p: 'Toca cada mano sola hasta que salga sin pensar. Después júntalas a la mitad de la velocidad. Coinciden en el primer pulso de cada compás.', rango: [48, 67], pinta: { 48: 'izq', 60: 'der' }, acorde: [48, 60] }
        ],
        juego: { tipo: 'pieza', cfg: { pieza: 'luna' } } }
    ] },
    { titulo: 'Acordes', lecciones: [
      { id: 'mayores', titulo: 'Acordes mayores', resumen: 'Tres notas que suenan abiertas',
        pantallas: [
          { t: 'Toca una, salta una', p: 'Do, Mi y Sol a la vez forman Do mayor. En las blancas basta con saltarse una tecla entre cada nota. Usa los dedos 1, 3 y 5.', rango: UNA_OCTAVA, pinta: { 60: 'der', 64: 'der', 67: 'der' }, acorde: [60, 64, 67] },
          { t: 'La fórmula', p: 'Contando todas las teclas, negras incluidas: 4 semitonos y luego 3. Sirve desde cualquier nota. Desde Re, la del medio es Fa#.', rango: UNA_OCTAVA, pinta: { 62: 'der', 66: 'oro', 69: 'der' }, acorde: [62, 66, 69] }
        ],
        juego: { tipo: 'acorde', cfg: { acordes: [[60, 'M'], [65, 'M'], [67, 'M'], [62, 'M']], rondas: 8, rango: [60, 76, 60, 74] } } },
      { id: 'menores', titulo: 'Acordes menores', resumen: 'Baja la del medio y cambia todo',
        pantallas: [
          { t: 'Una sola nota de diferencia', p: 'Toma Do mayor y baja la nota del medio un semitono: tienes Do menor. Escucha los dos y compara.', rango: UNA_OCTAVA, pinta: { 60: 'der', 63: 'oro', 67: 'der' }, acorde: [60, 64, 67], acorde2: [60, 63, 67] },
          { t: 'La fórmula al revés', p: 'Ahora son 3 semitonos y luego 4. La menor, Re menor y Mi menor salen sólo con blancas.', rango: [60, 76, 60, 74], pinta: { 69: 'der', 72: 'der', 64: 'der' }, acorde: [64, 69, 72] }
        ],
        juego: { tipo: 'acorde', cfg: { acordes: [[69, 'm'], [62, 'm'], [64, 'm'], [60, 'm'], [60, 'M'], [67, 'M']], rondas: 9, rango: [60, 76, 60, 74] } } }
    ] },
    { titulo: 'Escalas', lecciones: [
      { id: 'escala', titulo: 'La escala de Do mayor', resumen: 'Ocho notas y un cambio de pulgar',
        pantallas: [
          { t: 'Ocho notas con cinco dedos', p: 'Toca 1, 2, 3 en Do, Re, Mi. Pasa el pulgar por debajo hasta Fa y sigue 1, 2, 3, 4, 5 hasta Do.', rango: UNA_OCTAVA, pinta: { 60: 'oro', 62: 'der', 64: 'der', 65: 'oro', 67: 'der', 69: 'der', 71: 'der', 72: 'der' }, suena: BLANCAS.concat(72) },
          { t: 'De vuelta', p: 'Al bajar partes con el 5 en Do. Cuando el pulgar llega a Fa, cruza el dedo 3 por encima hasta Mi. Que no se note el cruce.', rango: UNA_OCTAVA, pinta: { 65: 'oro', 64: 'der' }, suena: [72, 71, 69, 67, 65, 64, 62, 60] }
        ],
        juego: { tipo: 'pieza', cfg: { pieza: 'escala' } } }
    ] }
  ];
  const LECCIONES = UNIDADES.reduce((a, u) => a.concat(u.lecciones), []);

  const NIVELES = ['Suave', 'Media', 'Exigente'];
  const LIBRES = [
    { tipo: 'encuentra', titulo: 'Encuentra la nota', resumen: 'Te piden una nota, la tocas.', cfgs: [
      { notas: BLANCAS, rondas: 12, rango: UNA_OCTAVA, libre: true },
      { notas: BLANCAS.concat(NEGRAS), rondas: 16, rango: UNA_OCTAVA, libre: true, limite: 6000 },
      { notas: BLANCAS.concat(NEGRAS), rondas: 24, rango: DOS_OCTAVAS, libre: true, limite: 2800 }] },
    { tipo: 'lee', titulo: 'Lee la nota', resumen: 'Del pentagrama a la tecla.', cfgs: [
      { clave: 'sol', notas: [60, 62, 64, 65, 67], rondas: 12, rango: UNA_OCTAVA },
      { clave: 'ambas', notas: BLANCAS.concat(72), notasFa: [48, 50, 52, 53, 55, 57, 59], rondas: 16, rango: [48, 72], limite: 9000 },
      { clave: 'ambas', notas: BLANCAS.concat([72, 74, 76, 66, 70]), notasFa: [48, 50, 52, 53, 55, 57, 59, 54, 58], rondas: 22, rango: [48, 76], limite: 5000 }] },
    { tipo: 'eco', titulo: 'Eco de oído', resumen: 'Una secuencia que crece.', cfgs: [
      { notas: [60, 64, 67], largo: 5, rango: UNA_OCTAVA, luz: true },
      { notas: [60, 62, 64, 65, 67], largo: 7, rango: UNA_OCTAVA, luz: true },
      { notas: BLANCAS.concat(72), largo: 6, rango: UNA_OCTAVA, luz: false }] },
    { tipo: 'ritmo', titulo: 'Ritmo', resumen: 'Cada golpe se mide en milésimas.', cfgs: [
      { bpm: 70, azar: 'simple', rondas: 4 }, { bpm: 84, azar: 'medio', rondas: 5 }, { bpm: 104, azar: 'pleno', rondas: 6 }] },
    { tipo: 'acorde', titulo: 'Arma el acorde', resumen: 'Tres notas, juntas o de a una.', cfgs: [
      { acordes: [[60, 'M'], [65, 'M'], [67, 'M']], rondas: 6, rango: [60, 76, 60, 74] },
      { acordes: [[60, 'M'], [65, 'M'], [67, 'M'], [62, 'M'], [69, 'm'], [62, 'm'], [64, 'm'], [60, 'm']], rondas: 10, rango: [60, 76, 60, 74] },
      { acordes: [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71].reduce((a, r) => a.concat([[r, 'M'], [r, 'm']]), []), rondas: 14, rango: [60, 79, 60, 72] }] },
    { tipo: 'pieza', titulo: 'Piezas cortas', resumen: 'Ejercicios para tocar de corrido.', cfgs: [
      { pieza: 'alegria' }, { pieza: 'luna' }, { pieza: 'espejo' }] }
  ];
  const NOMBRE_TIPO = LIBRES.reduce((a, l) => { a[l.tipo] = l.titulo; return a; }, {});

  /* ---------- juegos ---------- */

  /* Marco común: puntaje, racha, avance, mensajes y teclado. */
  function marco(ctx, total, rango) {
    const { caja, s } = pantalla('lx-juego');
    const cab = el('header', 'lx-cab');
    cab.appendChild(boton('Salir', () => verCamino(ctx.leccion && ctx.leccion.id), 'lx-salir'));
    cab.appendChild(el('div', 'lx-cab-t', `<strong>${esc(ctx.titulo)}</strong>`));
    const marcador = el('div', 'lx-marcador', '<span><b class="lx-pts">0</b> puntos</span><span class="lx-racha"><b>0</b> racha</span>');
    cab.appendChild(marcador);
    const barra = el('div', 'lx-avance');
    for (let i = 0; i < total; i++) barra.appendChild(el('i'));
    const escena = el('div', 'lx-escena');
    const dice = el('p', 'lx-dice');
    dice.setAttribute('aria-live', 'polite');
    const cajaT = el('div', 'lx-teclado');
    caja.append(cab, barra, escena, dice, cajaT);
    const v = rangoVisible(rango);
    const tk = s.teclado(cajaT, v[0], v[1]);
    /* El teclado trae los nombres escritos: donde eso regala la respuesta, un listón los tapa. */
    if (ctx.tipo === 'encuentra' || ctx.tipo === 'lee') {
      const clave = 'lecciones_nombres_' + ctx.tipo;
      let ver = PM.store.get(clave, ctx.tipo === 'lee');
      const b = boton('', () => { ver = !ver; PM.store.set(clave, ver); poner(); }, 'lx-nombres');
      const poner = () => { cajaT.classList.toggle('tapado', !ver); b.textContent = ver ? 'Tapar los nombres' : 'Ver los nombres'; };
      poner();
      caja.insertBefore(b, cajaT);
    }

    const g = {
      s, ctx, escena, tk, lo: v[0], hi: v[1], pts: 0, racha: 0, rachaMax: 0,
      decir(txt, tono) { dice.textContent = txt; dice.className = 'lx-dice' + (tono ? ' ' + tono : ''); },
      marcar(i, estado) { if (barra.children[i]) barra.children[i].className = estado; },
      acierto(puntos) {
        g.racha++;
        g.rachaMax = Math.max(g.rachaMax, g.racha);
        g.pts += Math.round(puntos + Math.min(g.racha - 1, 10) * 10);
        pintar(true);
      },
      fallo() { g.racha = 0; pintar(false); },
      terminar(razon, detalle) {
        const r = { estrellas: estrellasDe(razon), puntos: g.pts, rachaMax: g.rachaMax, razon, detalle };
        verResultado(ctx, r);
      }
    };
    function pintar(salto) {
      marcador.querySelector('.lx-pts').textContent = g.pts;
      const r = marcador.querySelector('.lx-racha');
      r.querySelector('b').textContent = g.racha;
      r.classList.toggle('viva', g.racha >= 3);
      if (salto && g.racha >= 3) { r.classList.remove('salto'); void r.offsetWidth; r.classList.add('salto'); }
    }
    return g;
  }

  /* Elige sin repetir la última. */
  function sorteo(lista) {
    let ultima = null;
    return () => {
      let x = azar(lista);
      for (let i = 0; i < 8 && x === ultima && lista.length > 1; i++) x = azar(lista);
      return (ultima = x);
    };
  }

  /* Motor de pregunta y respuesta de una nota; lo usan "encuentra" y "lee". */
  function preguntas(ctx, op) {
    const cfg = ctx.cfg, g = marco(ctx, cfg.rondas, cfg.rango), s = g.s;
    let i = -1, m = null, errores = 0, limpias = 0, bloqueo = true, inicio = 0, reloj = 0, previa = null, previaT = 0;
    const tiempo = el('div', 'lx-tiempo', '<i></i>');
    const area = el('div', 'lx-area');
    g.escena.append(area, tiempo);
    tiempo.hidden = !cfg.limite;

    const vale = (ev, meta) => (cfg.libre || ev.fuente === 'mic') ? clase(ev.m) === clase(meta) : ev.m === meta;
    const visibles = meta => {
      if (!cfg.libre) return [meta];
      const r = [];
      for (let k = g.lo; k <= g.hi; k++) if (clase(k) === clase(meta)) r.push(k);
      return r;
    };
    function siguiente() {
      g.tk.limpiar();
      if (++i >= cfg.rondas) {
        return g.terminar(limpias / cfg.rondas, `${limpias} de ${cfg.rondas} a la primera`);
      }
      errores = 0;
      g.marcar(i, 'actual');
      m = op.plantea(area);
      g.decir(op.consigna);
      inicio = performance.now();
      bloqueo = false;
      if (cfg.limite) {
        const b = tiempo.firstChild;
        b.style.animation = 'none'; void b.offsetWidth;
        b.style.animation = `lx-corre ${cfg.limite}ms linear forwards`;
        s.cancela(reloj);
        reloj = s.espera(() => {
          if (bloqueo) return;
          errores = Math.max(errores, 2);
          g.fallo();
          g.decir(`Se acabó el tiempo. Era ${nombre(m)}: tócala para seguir.`, 'mal');
          visibles(m).forEach(k => g.tk.pintar(k, COLOR.oro));
        }, cfg.limite);
      }
    }
    s.escucha(ev => {
      if (ev.tipo !== 'on' || bloqueo) return;
      if (vale(ev, m)) {
        bloqueo = true;
        s.cancela(reloj);
        tiempo.firstChild.style.animationPlayState = 'paused';
        previa = clase(m); previaT = performance.now();
        g.tk.limpiar();
        g.tk.destello(ev.fuente === 'mic' ? m : ev.m, COLOR.bien, 450);
        area.classList.add('bien');
        if (!errores) {
          limpias++;
          const seg = (performance.now() - inicio) / 1000;
          g.acierto(100 + Math.max(0, Math.round(50 - seg * 10)));
          g.decir(`${nombre(m)}, bien.`, 'bien');
        } else {
          g.decir(`Eso es ${nombre(m)}.`, 'bien');
        }
        g.marcar(i, errores ? 'regular' : 'bien');
        s.espera(() => { area.classList.remove('bien'); siguiente(); }, errores ? 850 : 520);
        return;
      }
      /* El micrófono puede seguir oyendo la cola de la nota anterior. */
      if (ev.fuente === 'mic' && clase(ev.m) === previa && performance.now() - previaT < 1400) return;
      errores++;
      if (errores === 1) g.fallo();
      g.tk.destello(ev.m, COLOR.mal, 380);
      if (errores >= 2) {
        visibles(m).forEach(k => g.tk.pintar(k, COLOR.oro));
        g.decir(`Tocaste ${nombre(ev.m)}. ${nombre(m)} está iluminada.`, 'mal');
      } else if (clase(ev.m) === clase(m)) {
        g.decir(`Es ${nombre(m)}, pero en otra octava.`, 'mal');
      } else {
        let hacia;
        if (cfg.libre) hacia = clase(m) > clase(ev.m) ? 'más a la derecha' : 'más a la izquierda';
        else hacia = m > ev.m ? 'más a la derecha' : 'más a la izquierda';
        g.decir(`Eso es ${nombre(ev.m)}. Busca ${hacia}.`, 'mal');
      }
    });
    s.espera(siguiente, 250);
  }

  function jugarEncuentra(ctx) {
    const saca = sorteo(ctx.cfg.notas);
    preguntas(ctx, {
      consigna: 'Tócala en cualquier octava.',
      plantea(area) {
        const m = saca();
        area.innerHTML = `<div class="lx-pide" data-m="${m}">${esc(nombre(m))}</div>`;
        return m;
      }
    });
  }

  function jugarLee(ctx) {
    const cfg = ctx.cfg, saca = sorteo(cfg.notas), sacaFa = sorteo(cfg.notasFa || cfg.notas);
    preguntas(ctx, {
      consigna: '¿Qué tecla es?',
      plantea(area) {
        const clave = cfg.clave === 'ambas' ? azar(['sol', 'fa']) : cfg.clave;
        const m = cfg.clave === 'ambas' && clave === 'fa' ? sacaFa() : saca();
        area.innerHTML = `<div class="lx-hoja" data-m="${m}">${pentagrama(clave, [m], { ancho: 170, x0: 108 })}</div>`;
        return m;
      }
    });
  }

  function jugarEco(ctx) {
    const cfg = ctx.cfg, g = marco(ctx, cfg.largo, cfg.rango), s = g.s;
    const saca = sorteo(cfg.notas), sec = [saca()];
    let pos = 0, turno = false, vidas = 3, repeticiones = 0, silencioHasta = 0, tocada = null, tocadaT = 0;
    const fila = el('div', 'lx-eco'), vidasEl = el('div', 'lx-vidas');
    const otra = boton('Escuchar otra vez', () => { if (turno) { repeticiones++; suena(); } });
    g.escena.append(fila, vidasEl, otra);

    function pintar() {
      fila.innerHTML = sec.map((_, k) => `<i class="${k < pos ? 'on' : ''}"></i>`).join('');
      fila.dataset.sec = sec.join(',');
      fila.dataset.turno = turno ? '1' : '';
      vidasEl.textContent = vidas === 1 ? 'Te queda 1 intento' : `Te quedan ${vidas} intentos`;
      otra.disabled = !turno;
    }
    function suena() {
      turno = false; pos = 0; pintar();
      g.tk.limpiar();
      g.decir('Escucha.');
      const paso = Math.max(420, 640 - sec.length * 25);
      sec.forEach((m, k) => s.espera(() => {
        PM.audio.tocar(m, paso / 1000 * 0.85);
        /* Sin luces, la primera nota se muestra igual para tener de dónde partir. */
        if (cfg.luz || k === 0) g.tk.destello(m, COLOR.der, paso * 0.75);
        fila.children[k].className = 'suena';
        s.espera(() => { if (fila.children[k] && !turno) fila.children[k].className = ''; }, paso * 0.7);
      }, 350 + k * paso));
      s.espera(() => {
        turno = true; silencioHasta = performance.now() + 300; pintar();
        g.decir(sec.length === 1 ? 'Te toca: repítela.' : 'Te toca: repítelas en orden.');
      }, 350 + sec.length * paso);
    }
    s.escucha(ev => {
      if (ev.tipo !== 'on' || !turno) return;
      const mic = ev.fuente === 'mic';
      if (mic && performance.now() < silencioHasta) return;
      const meta = sec[pos];
      if (mic ? clase(ev.m) === clase(meta) : ev.m === meta) {
        g.tk.destello(meta, COLOR.bien, 260);
        tocada = clase(meta); tocadaT = performance.now();
        pos++;
        pintar();
        if (pos < sec.length) return;
        turno = false; pintar(); pos = sec.length;
        g.acierto(60 * sec.length);
        g.marcar(sec.length - 1, 'bien');
        if (sec.length >= cfg.largo) {
          g.decir('Secuencia completa.', 'bien');
          return s.espera(fin, 800);
        }
        g.decir('Bien. Una más.', 'bien');
        s.espera(() => { sec.push(saca()); suena(); }, 850);
        return;
      }
      if (mic && clase(ev.m) === tocada && performance.now() - tocadaT < 700) return;
      turno = false; vidas--;
      g.fallo();
      g.tk.destello(ev.m, COLOR.mal, 500);
      pintar();
      if (vidas <= 0) {
        g.marcar(sec.length - 1, 'mal');
        g.decir('Hasta aquí llegó esta secuencia.', 'mal');
        return s.espera(fin, 1000);
      }
      const difer = ev.m === meta ? '' : (ev.m > meta ? ' La que buscas es más grave.' : ' La que buscas es más aguda.');
      g.decir('Esa no era.' + difer, 'mal');
      s.espera(suena, 1300);
    });
    function fin() {
      const hechas = vidas > 0 ? cfg.largo : sec.length - 1;
      const razon = hechas / cfg.largo - (vidas > 0 ? (3 - vidas) * 0.12 : 0) - Math.min(0.15, repeticiones * 0.04);
      g.terminar(limitar(razon, 0, 1), hechas === 1 ? 'Llegaste a 1 nota de memoria' : `Llegaste a ${hechas} notas de memoria`);
    }
    pintar();
    s.espera(suena, 400);
  }

  const CELDAS = {
    simple: [[1], [1], [2], [1, 1]],
    medio: [[1], [1], [2], [0.5, 0.5], [-1]],
    pleno: [[1], [0.5, 0.5], [0.5, 0.5], [2], [-1], [0.5, 1, 0.5]]
  };
  function patronAzar(tipo) {
    const compas = primero => {
      const r = [];
      let falta = 4;
      while (falta > 0) {
        const c = azar(CELDAS[tipo]), d = c.reduce((a, x) => a + Math.abs(x), 0);
        if (d > falta || (primero && !r.length && c[0] < 0)) continue;
        r.push(...c); falta -= d;
      }
      return r;
    };
    return compas(true).concat(compas(false));
  }

  function jugarRitmo(ctx) {
    const cfg = ctx.cfg;
    const patrones = cfg.patrones || Array.from({ length: cfg.rondas }, () => patronAzar(cfg.azar));
    const g = marco(ctx, patrones.length, [60, 72]), s = g.s;
    const ms = 60000 / cfg.bpm;
    let ronda = 0, golpes = null, t0 = 0, parar = null, total = 0, ventana = 0, suma = 0, posibles = 0;
    let clics = [];
    const desvios = [];
    const hoja = el('div', 'lx-hoja lx-ritmo'), cuenta = el('div', 'lx-cuenta'), medidor = el('div', 'lx-medidor', '<span>antes</span><div><b></b></div><span>después</span>');
    const botones = el('div', 'lx-fila');
    g.escena.append(cuenta, hoja, medidor, botones);

    function preparar() {
      const p = patrones[ronda];
      golpes = null;
      clics.forEach(id => s.cancela(id)); clics = [];
      if (parar) { parar(); parar = null; }
      hoja.innerHTML = figurasSVG(p);
      cuenta.textContent = `${cfg.bpm} pulsos por minuto`;
      medidor.querySelector('div').innerHTML = '<b></b>';
      g.marcar(ronda, 'actual');
    }
    function ataques(p) {
      const r = []; let b = 0;
      p.forEach(d => { if (d > 0) r.push(b); b += Math.abs(d); });
      total = b;
      return r;
    }
    function escuchar() {
      preparar();
      botones.hidden = true;
      g.decir('Así suena. Después te toca a ti.');
      const p = patrones[ronda], inicio = performance.now() + 250;
      ataques(p);
      let b = 0;
      p.forEach(d => { const en = b; if (d > 0) clics.push(s.espera(() => PM.audio.tocar(72, d * ms / 1000 * 0.8), 250 + en * ms)); b += Math.abs(d); });
      for (let k = 0; k < total; k++) clics.push(s.espera(() => PM.audio.click(k % 4 === 0), 250 + k * ms));
      parar = s.cuadro(t => mover((t - inicio) / ms));
      clics.push(s.espera(() => { preparar(); invitar(); }, 250 + total * ms + 200));
    }
    function invitar() {
      botones.hidden = false;
      botones.innerHTML = '';
      botones.append(boton('Escuchar primero', escuchar), boton('Empezar', empezar, 'primario'));
      g.decir('Cuatro golpes de entrada y partes. Sirve cualquier tecla.');
    }
    function mover(b) {
      const c = hoja.querySelector('.lx-cursor');
      if (!c) return;
      const x = X0 + limitar(b, 0, total) * PX;
      c.setAttribute('x1', x); c.setAttribute('x2', x);
      c.classList.toggle('on', b >= 0);
    }
    function empezar() {
      preparar();
      botones.hidden = true;
      const at = ataques(patrones[ronda]);
      const menor = at.slice(1).reduce((a, b, k) => Math.min(a, b - at[k]), 4);
      ventana = Math.min(180, ms * menor * 0.48);
      golpes = at.map(b => ({ b, dt: null, listo: false }));
      posibles += golpes.length;
      const partida = performance.now() + 350;
      t0 = partida + 4 * ms;
      hoja.dataset.t0 = t0; hoja.dataset.ms = ms; hoja.dataset.golpes = at.join(',');
      for (let k = 0; k < 4 + total; k++) clics.push(s.espera(() => {
        PM.audio.click(k % 4 === 0);
        cuenta.textContent = k < 4 ? k + 1 : (k % 4) + 1;
        cuenta.classList.toggle('entrada', k < 4);
      }, partida + k * ms - performance.now()));
      g.decir('Cuenta con el pulso.');
      parar = s.cuadro(t => {
        mover((t - t0) / ms);
        golpes.forEach((o, k) => {
          if (!o.listo && t > t0 + o.b * ms + ventana) { o.listo = true; g.fallo(); figura(k, 'mal'); }
        });
        if (t > t0 + total * ms + 60 && golpes.every(o => o.listo)) cerrar();
      });
    }
    function figura(k, cls) {
      const f = hoja.querySelector(`[data-k="${k}"]`);
      if (f) f.classList.add(cls);
    }
    s.escucha(ev => {
      if (ev.tipo !== 'on' || !golpes) return;
      /* El micrófono tarda algo más en reconocer la nota: se le da holgura. */
      const mic = ev.fuente === 'mic', t = performance.now() - (mic ? 45 : 0);
      let mejor = -1, dist = Infinity;
      golpes.forEach((o, k) => {
        const d = Math.abs(t - (t0 + o.b * ms));
        if (!o.listo && d < dist) { dist = d; mejor = k; }
      });
      if (mejor < 0 || dist > ventana) {
        if (t > t0 - ventana && !mic) { g.fallo(); suma -= 0.25; g.decir('Ese golpe sobró.', 'mal'); }
        return;
      }
      const o = golpes[mejor], dt = t - (t0 + o.b * ms), justo = mic ? 70 : 45, bien = mic ? 130 : 100;
      o.listo = true; o.dt = dt;
      desvios.push(dt);
      const v = dist <= justo ? 1 : dist <= bien ? 0.8 : 0.4;
      suma += v;
      g.acierto(100 * v);
      figura(mejor, v >= 0.8 ? 'bien' : 'regular');
      const punto = el('b', v >= 0.8 ? 'bien' : 'regular');
      punto.style.left = 50 + limitar(dt / 180, -1, 1) * 48 + '%';
      medidor.querySelector('div').appendChild(punto);
      const n = Math.round(dist);
      g.decir(dist <= justo ? `Justo (${n} ms)` : `${n} ms ${dt < 0 ? 'antes' : 'después'}`, v >= 0.8 ? 'bien' : '');
    });
    function cerrar() {
      parar(); parar = null;
      const mios = golpes.filter(o => o.dt != null);
      const falta = golpes.length - mios.length;
      golpes = null;
      const medio = mios.length ? mios.reduce((a, o) => a + o.dt, 0) / mios.length : 0;
      g.marcar(ronda, falta === 0 ? 'bien' : mios.length ? 'regular' : 'mal');
      const tendencia = !mios.length ? 'No alcancé a oírte.' : Math.abs(medio) < 25 ? 'Vas parejo con el pulso.' : medio < 0 ? 'Tiendes a adelantarte: espera el golpe.' : 'Tiendes a atrasarte: prepara el dedo antes.';
      g.decir((falta === 1 ? 'Faltó 1 nota. ' : falta ? `Faltaron ${falta} notas. ` : '') + tendencia);
      if (++ronda >= patrones.length) {
        const prom = desvios.length ? Math.round(desvios.reduce((a, d) => a + Math.abs(d), 0) / desvios.length) : null;
        return s.espera(() => g.terminar(limitar(suma / posibles, 0, 1), prom == null ? 'Sin golpes medidos' : `Desvío promedio: ${prom} ms`), 1500);
      }
      s.espera(empezar, 2200);
    }
    /* Con la pestaña oculta los tiempos se corren: se repite la ronda. */
    s.evento(document, 'visibilitychange', () => {
      if (!document.hidden || !golpes) return;
      posibles -= golpes.length;
      golpes.forEach(o => { if (o.dt != null) { const d = Math.abs(o.dt); suma -= d <= 45 ? 1 : d <= 100 ? 0.8 : 0.4; } });
      preparar(); invitar();
      g.decir('Quedó en pausa. Sigue cuando quieras.');
    });
    preparar();
    invitar();
  }

  const notasAcorde = ([r, t]) => [r, r + (t === 'M' ? 4 : 3), r + 7];

  function jugarAcorde(ctx) {
    const cfg = ctx.cfg, g = marco(ctx, cfg.rondas, cfg.rango), s = g.s, saca = sorteo(cfg.acordes);
    let i = -1, notas = [], tiene = [], errores = 0, limpias = 0, bloqueo = true, inicio = 0, previas = [], previasT = 0;
    const pide = el('div', 'lx-pide lx-pide-acorde'), huecos = el('div', 'lx-huecos');
    const pista = boton('Ver pista', () => {
      if (bloqueo) return;
      errores++;
      notas.forEach((m, k) => { if (!tiene[k]) enVista(m).forEach(x => g.tk.pintar(x, COLOR.oro)); });
      g.decir('Las notas que faltan están iluminadas.');
    });
    g.escena.append(pide, huecos, pista);
    function enVista(m) {
      if (m >= g.lo && m <= g.hi) return [m];
      const r = [];
      for (let k = g.lo; k <= g.hi; k++) if (clase(k) === clase(m)) r.push(k);
      return r;
    }
    function pintar() {
      huecos.innerHTML = ['Fundamental', 'Tercera', 'Quinta'].map((n, k) =>
        `<div class="${tiene[k] ? 'on' : ''}"><b>${tiene[k] ? esc(nombre(notas[k])) : ''}</b><span>${n}</span></div>`).join('');
    }
    function siguiente() {
      g.tk.limpiar();
      if (++i >= cfg.rondas) return g.terminar(limpias / cfg.rondas, `${limpias} de ${cfg.rondas} sin errores ni pista`);
      const a = saca();
      previas = notas.map(clase); previasT = performance.now();
      notas = notasAcorde(a); tiene = [false, false, false]; errores = 0;
      pide.innerHTML = `${esc(nombre(a[0]))} <small>${a[1] === 'M' ? 'mayor' : 'menor'}</small>`;
      pide.dataset.notas = notas.join(',');
      g.marcar(i, 'actual');
      g.decir(a[1] === 'M' ? 'Mayor: 4 semitonos y luego 3.' : 'Menor: 3 semitonos y luego 4.');
      pintar();
      inicio = performance.now();
      bloqueo = false;
    }
    s.escucha(ev => {
      if (ev.tipo !== 'on' || bloqueo) return;
      const k = notas.findIndex(m => clase(m) === clase(ev.m));
      if (k < 0) {
        if (ev.fuente === 'mic' && previas.includes(clase(ev.m)) && performance.now() - previasT < 1200) return;
        errores++;
        g.fallo();
        g.tk.destello(ev.m, COLOR.mal, 400);
        g.decir(`${nombre(ev.m)} no va en este acorde.`, 'mal');
        return;
      }
      if (tiene[k]) return;
      tiene[k] = true;
      g.tk.pintar(ev.fuente === 'mic' ? enVista(notas[k])[0] : ev.m, COLOR.bien);
      pintar();
      if (!tiene.every(Boolean)) return;
      bloqueo = true;
      if (!errores) {
        limpias++;
        g.acierto(150 + Math.max(0, Math.round(80 - (performance.now() - inicio) / 100)));
      }
      g.marcar(i, errores ? 'regular' : 'bien');
      g.decir(notas.map(m => nombre(m)).join(', ') + '. Así suena completo.', 'bien');
      s.espera(() => notas.forEach(m => PM.audio.tocar(m, 0.9, 0.5)), 350);
      s.espera(siguiente, 1500);
    });
    s.espera(siguiente, 250);
  }

  function jugarPieza(ctx) {
    const p = PIEZAS[ctx.cfg.pieza];
    const id = 'leccion-' + ctx.cfg.pieza;
    const alTerminar = res => {
      res = res || {};
      const est = limitar(Math.round(res.estrellas || 0), 0, 3);
      guardar(ctx, { estrellas: est, puntos: Math.round((res.precision || 0) * 1000) });
      aviso = { titulo: p.titulo, est, leccion: ctx.leccion && ctx.leccion.id };
    };
    if (ambito) ambito.fin();
    const c = PM.cancionDeTexto({ id, titulo: p.titulo, autor: p.autor, bpm: p.bpm, compas: 4, R: p.R || '', L: p.L || '' });
    PM.abrirCancion(c, { modo: 'practicar', mano: p.mano, alTerminar, volverA: '#lecciones' });
  }

  const JUEGOS = { encuentra: jugarEncuentra, lee: jugarLee, eco: jugarEco, ritmo: jugarRitmo, acorde: jugarAcorde, pieza: jugarPieza };
  const jugar = ctx => JUEGOS[ctx.tipo](ctx);

  function guardar(ctx, r) {
    return ctx.leccion ? guardarMejor(CLAVE_PROGRESO, ctx.leccion.id, r) : guardarMejor(CLAVE_LIBRE, ctx.tipo + ctx.nivel, r);
  }

  /* ---------- pantallas ---------- */

  const ctxLeccion = l => ({ tipo: l.juego.tipo, cfg: l.juego.cfg, titulo: l.titulo, leccion: l });

  function recomendada() {
    const p = leer(CLAVE_PROGRESO);
    return LECCIONES.find(l => !(p[l.id] && p[l.id].est > 0)) || LECCIONES.find(l => p[l.id].est < 3) || null;
  }

  function verCamino(enfocar) {
    const { caja } = pantalla('lx-camino');
    const prog = leer(CLAVE_PROGRESO), rec = recomendada();
    const suma = LECCIONES.reduce((a, l) => a + ((prog[l.id] || {}).est || 0), 0);
    const hechas = LECCIONES.filter(l => prog[l.id] && prog[l.id].est > 0).length;

    const cab = el('header', 'lx-intro');
    cab.appendChild(el('div', '', `<h1>Lecciones</h1><p>${hechas ? `Llevas ${hechas} de ${LECCIONES.length}. Tienes ${suma} de ${LECCIONES.length * 3} estrellas.` : 'De la primera tecla a tocar con las dos manos. Cada una toma unos cinco minutos.'}</p>`));
    if (rec) cab.appendChild(boton(hechas ? 'Continuar' : 'Empezar', () => verLeccion(rec), 'primario'));
    caja.appendChild(cab);

    if (aviso) {
      caja.appendChild(el('div', 'lx-aviso', `<span>${esc(aviso.titulo)}: ${aviso.est ? 'resultado guardado' : 'aún sin estrellas, inténtalo más lento'}</span>${estrellas(aviso.est)}`));
      enfocar = enfocar || aviso.leccion;
      aviso = null;
    }

    let n = 0;
    UNIDADES.forEach(u => {
      const sec = el('section', 'lx-unidad');
      sec.appendChild(el('h2', '', esc(u.titulo)));
      const ol = el('ol');
      u.lecciones.forEach(l => {
        n++;
        const est = (prog[l.id] || {}).est || 0, li = el('li', (est ? 'hecha' : '') + (rec === l ? ' sigue' : ''));
        const b = el('button', 'lx-leccion', `
          <svg class="lx-cabeza" viewBox="0 0 34 44" aria-hidden="true"><path d="M25 27V4"/><ellipse cx="16" cy="30" rx="10" ry="7.2" transform="rotate(-20 16 30)"/></svg>
          <span class="lx-l-txt"><strong>${n}. ${esc(l.titulo)}</strong><span>${esc(l.resumen)}</span>${rec === l ? '<em>Te toca esta</em>' : ''}</span>
          ${estrellas(est)}`);
        b.type = 'button';
        b.dataset.id = l.id;
        b.addEventListener('click', () => verLeccion(l));
        li.appendChild(b);
        ol.appendChild(li);
        if (enfocar === l.id) requestAnimationFrame(() => { if (b.isConnected) b.scrollIntoView({ block: 'center' }); });
      });
      sec.appendChild(ol);
      caja.appendChild(sec);
    });
    caja.appendChild(verLibre());
  }

  function verLibre() {
    const sec = el('section', 'lx-libre');
    sec.appendChild(el('h2', '', 'Práctica libre'));
    const nivel = limitar(PM.store.get('lecciones_nivel', 0) | 0, 0, 2);
    const grupo = el('div', 'lx-niveles');
    grupo.setAttribute('role', 'group');
    grupo.setAttribute('aria-label', 'Dificultad');
    const lista = el('div', 'lx-tarjetas');
    let actual = nivel;
    const bs = NIVELES.map((nom, k) => {
      const b = el('button', '', nom);
      b.type = 'button';
      b.addEventListener('click', () => { actual = k; PM.store.set('lecciones_nivel', k); pintar(); });
      grupo.appendChild(b);
      return b;
    });
    function pintar() {
      const marcas = leer(CLAVE_LIBRE);
      bs.forEach((b, k) => b.setAttribute('aria-pressed', k === actual));
      lista.innerHTML = '';
      LIBRES.forEach(l => {
        const m = marcas[l.tipo + actual] || {}, cfg = l.cfgs[actual];
        const b = el('button', 'lx-tarjeta', `<strong>${esc(l.titulo)}</strong><span>${esc(l.tipo === 'pieza' ? PIEZAS[cfg.pieza].titulo : l.resumen)}</span>
          <span class="lx-pie">${estrellas(m.est || 0)}<small>${m.pts ? 'Récord ' + m.pts : 'Sin récord'}</small></span>`);
        b.type = 'button';
        b.dataset.tipo = l.tipo;
        b.addEventListener('click', () => jugar({ tipo: l.tipo, cfg, titulo: `${l.titulo}, ${NIVELES[actual].toLowerCase()}`, nivel: actual }));
        lista.appendChild(b);
      });
    }
    pintar();
    sec.append(grupo, lista);
    return sec;
  }

  function verLeccion(l, k) {
    k = k || 0;
    const { caja, s } = pantalla('lx-explica');
    const p = l.pantallas[k], ultima = k === l.pantallas.length - 1;
    const cab = el('header', 'lx-cab');
    cab.appendChild(boton('Salir', () => verCamino(l.id), 'lx-salir'));
    cab.appendChild(el('div', 'lx-cab-t', `<strong>${esc(l.titulo)}</strong>`));
    const saltar = boton('Ir al juego', () => jugar(ctxLeccion(l)));
    if (!ultima) cab.appendChild(saltar);
    const txt = el('div', 'lx-texto', `<h1>${esc(p.t)}</h1><p>${esc(textoNotas(p.p))}</p>`);
    caja.append(cab, txt);
    if (p.penta) caja.appendChild(el('div', 'lx-hoja', pentagrama(p.penta.clave, p.penta.notas, { nombres: true, paso: 34, x0: 82 })));
    if (p.figuras) caja.appendChild(el('div', 'lx-hoja lx-ritmo', figurasSVG(p.figuras)));

    let tk = null;
    const pintar = () => { tk.limpiar(); Object.keys(p.pinta || {}).forEach(m => tk.pintar(+m, COLOR[p.pinta[m]])); };
    if (p.rango || p.figuras) {
      const c = el('div', 'lx-teclado');
      caja.appendChild(c);
      const v = rangoVisible(p.rango || UNA_OCTAVA);
      tk = s.teclado(c, v[0], v[1]);
      pintar();
    }
    const pie = el('footer', 'lx-fila lx-pasos');
    pie.appendChild(boton('Atrás', () => k ? verLeccion(l, k - 1) : verCamino(l.id)));
    if (p.suena || p.acorde || p.figuras) {
      pie.appendChild(boton('Escuchar', b => {
        b.disabled = true;
        s.espera(() => { b.disabled = false; }, demostrar(s, tk, p, pintar));
      }));
    }
    pie.appendChild(boton(ultima ? (l.juego.tipo === 'pieza' ? 'Tocar la pieza' : 'Jugar') : 'Siguiente',
      () => ultima ? jugar(ctxLeccion(l)) : verLeccion(l, k + 1), 'primario'));
    caja.appendChild(pie);
  }

  /* Los textos se escriben en Do Re Mi; si el ajuste está en letras, se traducen. */
  function textoNotas(t) {
    if (!PM.ajustes || PM.ajustes.latinas !== false) return t;
    const L = { Do: 'C', Re: 'D', Mi: 'E', Fa: 'F', Sol: 'G', La: 'A', Si: 'B' };
    /* "La", "Si" y "Mi" también son palabras: sólo se cambian fuera de un inicio de frase. */
    return t.replace(/(^|[^\p{L}])(Do|Re|Mi|Fa|Sol|La|Si)(?![\p{L}])/gu, (todo, a, n, i) => {
      const inicio = i === 0 && !a || /[.:]\s*$/.test(t.slice(0, i) + a);
      const sigue = t.slice(i + todo.length, i + todo.length + 6);
      if (inicio && (n === 'La' || n === 'Si' || n === 'Mi') && !/^( menor| mayor|#|,)/.test(sigue)) return todo;
      return a + L[n];
    });
  }

  function demostrar(s, tk, p, repintar) {
    if (p.figuras) {
      const ms = 780; let b = 0;
      p.figuras.forEach(d => { const en = b; if (d > 0) s.espera(() => PM.audio.tocar(72, d * ms / 1000 * 0.8), en * ms); b += Math.abs(d); });
      for (let k = 0; k < b; k++) s.espera(() => PM.audio.click(k % 4 === 0), k * ms);
      return b * ms;
    }
    const acordes = [p.acorde, p.acorde2].filter(Boolean);
    if (acordes.length) {
      acordes.forEach((a, k) => s.espera(() => {
        tk.limpiar();
        a.forEach(m => { tk.pintar(m, COLOR.der); PM.audio.tocar(m, 1.1, 0.6); });
      }, k * 1400));
      s.espera(repintar, acordes.length * 1400);
      return acordes.length * 1400 + 50;
    }
    const paso = 430;
    tk.limpiar();
    p.suena.forEach((m, k) => s.espera(() => { PM.audio.tocar(m, 0.42); tk.destello(m, COLOR.der, 360); }, k * paso));
    s.espera(repintar, p.suena.length * paso + 100);
    return p.suena.length * paso + 150;
  }

  function verResultado(ctx, r) {
    const g = guardar(ctx, r);
    const { caja } = pantalla('lx-final');
    const frase = ['Todavía no, pero ya sabes qué repasar.', 'Vas encaminado. Otra vuelta lo afirma.', 'Muy bien. Queda poco por pulir.', 'Impecable.'][r.estrellas];
    caja.append(
      el('p', 'lx-sobre', esc(ctx.leccion ? `${ctx.titulo} · ${NOMBRE_TIPO[ctx.tipo]}` : ctx.titulo)),
      el('div', 'lx-premio', estrellas(r.estrellas, 'grande')),
      el('h1', '', esc(frase)),
      el('dl', 'lx-datos', `<div><dt>Puntos</dt><dd>${r.puntos}</dd></div><div><dt>Mejor racha</dt><dd>${r.rachaMax}</dd></div>`),
      el('p', 'lx-detalle', esc(r.detalle + (g.mejora && r.estrellas ? '. Es tu mejor marca.' : '.')))
    );
    const pie = el('div', 'lx-fila');
    pie.appendChild(boton('Volver', () => verCamino(ctx.leccion && ctx.leccion.id)));
    const sig = ctx.leccion && LECCIONES[LECCIONES.indexOf(ctx.leccion) + 1];
    const avanza = sig && r.estrellas > 0;
    pie.appendChild(boton('Repetir', () => jugar(ctx), avanza ? '' : 'primario'));
    if (avanza) pie.appendChild(boton('Siguiente lección', () => verLeccion(sig), 'primario'));
    caja.appendChild(pie);
  }

  PM.lecciones = {
    montar(contenedor) {
      PM.lecciones.desmontar();
      raiz = contenedor;
      verCamino();
    },
    desmontar() {
      if (ambito) ambito.fin();
      ambito = null;
      if (raiz) raiz.innerHTML = '';
      raiz = null;
    }
  };
})();
