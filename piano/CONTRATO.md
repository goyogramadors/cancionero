# Piano Master: contrato entre módulos

App estática sin build ni dependencias, en `piano/`. Scripts clásicos (no módulos) que cuelgan de un único global `window.PM`.
Orden de carga: `js/nucleo.js`, `js/teclado.js`, `js/importar.js`, `js/canciones.js`, `js/lecciones.js`, `js/reproductor.js`, `js/app.js`.
Todo el texto visible en español de Chile, de tú, sin voseo. Notas en Do Re Mi por defecto.

## Núcleo (`nucleo.js`)
- `PM.musica.nombre(m, conOctava=false)` → "Do", "Fa#", "Do4" (respeta el ajuste Do/C). `esNegra(m)`, `freq(m)`, `nota("C#4")` → 61.
- `PM.audio.on(m, vel=0.8)`, `PM.audio.off(m)`, `PM.audio.tocar(m, durSeg, vel=0.7, retardoSeg=0)`, `PM.audio.click(fuerte)`, `PM.audio.callar()`.
- `PM.entrada.suscribir(fn)` → devuelve función para desuscribir. `fn({tipo:'on'|'off', m, vel, fuente:'midi'|'mic'|'teclado'|'pantalla', t})`.
  El sonido de la tecla ya lo hace la entrada: no lo repitas. Con `fuente==='mic'` llega una nota a la vez y puede venir corrida de octava.
- `PM.store.get(clave, defecto)`, `PM.store.set(clave, valor)`: localStorage con prefijo `pm_`, nunca lanza.
- `PM.ajustes`: `{latinas, volumen, letras, ...}`.

## Teclado (`teclado.js`)
- `const t = PM.teclado(contenedor, {lo:60, hi:84})`: dibuja un canvas que llena el contenedor (dale alto por CSS, ~150-200px). El toque y el mouse ya emiten a `PM.entrada`; las teclas apretadas se marcan solas.
- `t.rango(lo,hi)`, `t.pintar(m, color)` (color null la limpia), `t.limpiar()`, `t.destello(m, color, ms=300)`, `t.destruir()`.

## Reproductor (`reproductor.js`)
- `PM.abrirCancion(cancion, {modo:'practicar'|'desafio'|'escuchar', mano:'R'|'L'|'B', alTerminar(resultado), volverA:'#lecciones'})`.
  Canción: `{id, titulo, autor, bpm, compas:4, notas:[{m, t, d, h}]}`, con `t` y `d` en SEGUNDOS y `h` 'R' o 'L'. Resultado: `{precision:0..1, estrellas:0..3, rachaMax}`.
- `PM.cancionDeTexto({id,titulo,autor,bpm,compas,R:"C4:1 D4:0.5 R:1 C4+E4+G4:2 |", L:"..."})` → canción. Duraciones en negras (por defecto 1), `R` es silencio, `|` se ignora. Está en `canciones.js`, disponible antes de `lecciones.js`.

## Lecciones (`lecciones.js` + `css/lecciones.css`)
- Registra `PM.lecciones = { montar(contenedor), desmontar() }`. `desmontar` cancela timers, animaciones, suscripciones y teclados.

## Aspecto (variables CSS en `:root` de `css/base.css`)
`--fondo #101418`, `--panel #1a2027`, `--linea #2c353f`, `--tinta #f2f5f7`, `--suave #9fb0bd`, `--der #37d0c0` (mano derecha), `--izq #ff8a5c` (mano izquierda), `--bien #7be07b`, `--mal #ff5d6c`, `--oro #ffd257`, `--radio 14px`.
Botones: `class="btn"`, `class="btn primario"`. Fuente heredada. Objetivos táctiles de 44px o más, sirve desde 360px de ancho. Prefijo de clases de lecciones: `lx-`.
