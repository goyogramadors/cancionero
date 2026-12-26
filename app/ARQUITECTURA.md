# Arquitectura de la app Cancionero

App **sin build**, JavaScript puro. Se abre directo (doble clic al `index.html` para
las vistas básicas) y, servida por http(s), se vuelve **PWA instalable y offline**.
Pensada para **crecer con sub-herramientas**: el cancionero es una, la práctica de
acordes es otra, y las que traigas después se enchufan igual.

## Piezas

```mermaid
flowchart TD
    IDX[index.html<br/>carga los scripts en orden] --> CORE
    subgraph CORE[Núcleo compartido · window.SB]
      MU[music.js<br/>teoría: acordes, transposición, notación]
      RG[registry.js<br/>registro de herramientas]
      UI[ui.js<br/>utilidades]
      ST[store.js<br/>canciones: semilla + localStorage]
      AP[app.js<br/>arranque + router por hash + navegación]
    end
    CORE --> T1[tools/songbook<br/>Cancionero · primary]
    CORE --> T2[tools/practice<br/>Práctica · secondary]
    CORE --> T3[tools/piano<br/>Piano (unidades y lecciones) · primary]
    CORE --> T6[tools/estudio<br/>Estudio · primary · iframe de ../estudio/]
    CORE --> T7[tools/pianomaster<br/>Piano Master · primary · iframe de ../piano/]
    CORE --> Tn[tools/…<br/>tus próximas herramientas]
    DATA[data/songs.js<br/>biblioteca semilla] --> ST
```

- **`window.SB`** es el único global; todo cuelga de ahí (`SB.music`, `SB.registry`, `SB.store`, `SB.ui`).
- **Router por hash:** `#/<herramienta>/<resto>`. Ej.: `#/songbook`, `#/songbook/song/unchained-melody`, `#/practice`.
  El `resto` se lo pasa `app.js` a la herramienta; ella decide qué mostrar (deep-linking gratis).
- **Navegación automática:** `app.js` construye las pestañas (herramientas `primary`) y los botones
  pequeños (herramientas `secondary`) leyendo el registro. No hay que tocar el HTML de la barra.

## Cómo agregar una sub-herramienta nueva

1. Crea `tools/<mi-tool>/<mi-tool>.js` con esta forma mínima:

   ```js
   (function () {
     function mount(view, rest, ctx) {
       // 'view' es el <main> donde pintas; 'rest' es lo que sigue en la URL;
       // 'ctx.navigate("<tool>/<resto>")' cambia de vista.
       view.innerHTML = '<h1>Mi herramienta</h1>';
     }
     SB.registry.register({
       id: 'mi-tool',            // único, va en la URL
       name: 'Mi tool',          // etiqueta
       kind: 'secondary',        // 'primary' = pestaña · 'secondary' = botón pequeño
       icon: '<svg…>',           // opcional (solo para secondary)
       mount,                    // obligatorio
       onLeave() { /* limpieza opcional: detener audio/timers */ }
     });
   })();
   ```

2. Añade su `<script src="tools/mi-tool/mi-tool.js">` en `index.html` (antes de `core/app.js`).
3. Si quieres que funcione offline, agrégala al array `SHELL` de `sw.js` y sube el número de `CACHE`.

Eso es todo: aparece sola en la barra y es ruteable por `#/mi-tool`.

**Otra app del mismo sitio como pestaña** (Mini Estudio, Piano Master…): no hace falta escribir
`mount`. Basta `SB.paginaExterna({ id, name, href: '../<carpeta>/', fondo })` (en `core/pagina.js`)
en su `tools/<id>/<id>.js`: abre la app en un iframe a todo lo ancho, con micrófono y MIDI.

## Contrato de una herramienta

| Campo | Obligatorio | Qué es |
|---|---|---|
| `id` | sí | Identificador único (URL). |
| `name` | sí | Etiqueta visible. |
| `kind` | sí | `'primary'` (pestaña) o `'secondary'` (botón pequeño). |
| `icon` | no | SVG en línea, para las secundarias. |
| `mount(view, rest, ctx)` | sí | Pinta la herramienta en `view`. `ctx.navigate(path)` para moverse. |
| `onLeave()` | no | Se llama al salir de la herramienta (detener metrónomos, timers, audio). |

## Acordes (piano y guitarra)

Nada de diagramas escritos a mano: se **calculan**.
- **Piano:** `SB.music.pitchClasses(nombre)` → las teclas, desde la fórmula del acorde.
- **Guitarra:** `SB.music.guitarVoicings(nombre)` busca formas tocables sobre el diapasón (afinación
  EADGBE, ventana de 4 trastes, fundamental o bajo en la cuerda grave) y las ordena por comodidad.
  Cubre *cualquier* acorde. `SB.chords.getVoicings(nombre)` combina, en este orden: digitaciones
  **propias del usuario** → **curadas** (formas abiertas conocidas) → **generadas**. Memoizado.
- **Personalización** (`core/chords.js` + `tools/chords/`): el usuario agrega su propia digitación
  (patrón `x32010`) o define una **alteración desconocida** dando sus intervalos; ambas quedan en
  `localStorage` y se usan en todo el cancionero. `SB.music.registerFormulas` inyecta las fórmulas.
- **Render** (`core/diagrams.js`): `SB.diagrams.guitar(patrón, etiqueta)` y `SB.diagrams.piano(pcs)`.

## Canta (karaoke con afinación en vivo)

La herramienta más grande; sirve de ejemplo de una sub-herramienta con audio pesado. Piezas
(`tools/canta/`):

- **`canta.js`** — la herramienta (se registra como primaria): biblioteca de paquetes y pantalla de
  canto (canvas con carril de notas, letra palabra a palabra, puntaje). Todo el estado de partida
  (segmentos verde/rojo, racha, traza de la voz) vive aquí.
  **Cómo se puntúa:** una barra queda verde si acertaste (±`TOL` = 0.7 semitonos) durante al menos
  el `HITRATIO` (72 %) del tiempo *evaluado* de la nota. El tiempo evaluado excluye los primeros
  `TRANS` (150 ms, o el 35 % de la nota si es corta): cantar no es saltar entre plataformas, para
  llegar a una nota se pasa por las del medio, así que el ataque no suma ni castiga y se dibuja en
  gris en vez de rojo.
- **`canta-engine.js`** (`SB.cantaEngine`) — paquetes y transporte. Dos pistas (voz/música) con
  ganancia independiente. **Tono y velocidad se pre-renderizan** (no en tiempo real): al cambiarlos
  se procesa el audio completo y se retoma donde iba. Convención clave: **todas las posiciones son
  segundos de la canción original**; el audio renderizado dura `D/tempo` y se convierte al dibujar.
- **`canta-dsp.js`** — tono y velocidad: remuestreo sinc filtrado + vocoder de fase con bloqueo por
  picos. Los ataques se detectan y se copian sin estirar, clavados en su instante; la pista de voz
  conserva su timbre (formantes) al transponer. Doble uso: Worker (camino normal, uno por pista) o
  `<script>` clásico (respaldo file://). La ruta del Worker sale de la de `canta-engine.js`, porque el
  sitio de alumnos vive en otra carpeta.
- **`canta-pitch.js`** (`SB.cantaPitch`) + **`canta-pitch-worklet.js`** — captura y tono de la voz.
  - *Detector* (AudioWorklet): decimación con filtro a ~16 kHz desde cualquier tasa, pasaaltos de
    100 Hz, YIN por FFT que compara todos los valles (62 a 1500 Hz), un cuadro cada ~16 ms. El núcleo
    está **copiado** en `canta-pitch.js` para el respaldo ScriptProcessor (iPhone antiguo): si tocas
    uno, toca el otro (`medir.js --respaldo` avisa si difieren).
  - *Filtro de parlante* (`CanceladorEco`, solo en el worklet): resta lo que la app está tocando.
    Entrada 1 = `SB.cantaEngine.salidaReferencia()` (`opts.referencia`); entrada 2 = el mismo micrófono
    sin la cancelación del navegador, que muerde la voz al cantar sobre la música (solo Chrome y
    parientes). Es solo para detectar: la grabación usa la captura normal. Si no comprueba que hay eco,
    no toca nada. Se apaga con «Filtrar parlante» o «Audífonos».
  - *Estabilizador*: compuerta de ruido, corrección de octava que se arrepiente si la evidencia insiste,
    y suavizado según la distancia (quieto en la nota, inmediato en el salto).
  - *Recuperación*: si el micrófono se corta, reabre solo (máximo 3 veces por minuto) y avisa por
    `opts.onEstado`; `info()` trae `estado` y `saturado`.
- **Medir antes de tocar** (`pruebas/canta/`, no se publica en la app): `medir.js` (captación, con
  `--otras` de control y `--eco`), `medir-dsp.js` (tono y velocidad) y `puntaje.js` (cantantes de
  mentira contra el puntaje).
- **Tiempo:** cada muestra se ubica por su propia hora (`sample.t`), no por cuándo llega. La latencia
  calibrada son segundos **reales**: se multiplica por la velocidad al pasar a segundos de canción
  (las tomas lo marcan con `latCancion`; las antiguas se leen con su convención).

- **`canta-libre.js`** (`SB.cantaLibre`) — dos pantallas sin canción fija, que `canta.js` monta en
  `#/canta/libre` y `#/canta/rango` y que aparecen primeras en la biblioteca. **Canta Libre**: carril
  alto (4 octavas a la vista, sigue a la voz), micrófono encendido al entrar, líneas de los Do
  marcadas, trazo suavizado (constante de 0,3 s, para aplanar el temblor natural de la voz; un salto
  de nota corta el suavizado) y un punto con cartel que dice solo el nombre de la nota más cercana,
  promediando 0,5 s; de fondo, opcional, la `music.m4a` de un
  paquete o un video de YouTube incrustado. **Rango vocal**: marca la nota sostenida más grave y la
  más aguda (0,8 s dentro de un semitono) y guarda `{lo, hi, fecha}` en `localStorage`
  (`sb.canta.rango`); Canta Libre lo dibuja como franja. Si el archivo no está cargado (sitio de
  alumnos), Canta funciona igual sin esas filas.
- **Octava del punto en el karaoke:** con «octava libre», la octava en que se muestra la voz es
  estable (`S.wrapOff`): se fija con la primera muestra y solo cambia si la voz lleva un rato (0,16 s) a más de
  7,5 semitonos de la plataforma. Antes se recalculaba en cada muestra y el punto saltaba hacia la
  nota.
- **`canta-motor.js`** (`SB.cantaMotor`) — puente con el **motor local** (`canta-prep/motor.py`), que
  hace lo que el navegador no puede: bajar de YouTube, separar la voz, transcribir. El motor **sirve
  la app en su mismo puerto** (8765), así que la API se pide en relativo (`api/estado`) y no hay CORS
  ni contenido mixto; si la app se abrió con otro servidor local se prueba `127.0.0.1:8765`. Sin
  motor (sitio publicado) la herramienta lo detecta y explica qué hacer, sin romperse. El motor
  también **publica el paquete al repo con git** (`POST api/publicar`), que es más simple y sin
  límites de tamaño que subirlo por la API de GitHub desde el navegador.

**Paquetes:** carpeta `canta-media/<id>/` con `vocals.m4a`, `music.m4a` y `canta.json`
(`{version,id,title,artist,youtube,duration,key,lang,files,lines:[{s,e,text,words:[{s,e,w}]}],`
`notes:[{s,e,m}],f0:{dt,v}}` — tiempos en segundos, `m` = nota MIDI). Los produce `canta-prep/`
(Python: yt-dlp + Demucs + faster-whisper + pyin). La carpeta está **gitignoreada** para que un
`git add -A` no suba cientos de MB por accidente; los paquetes que el usuario decide publicar se
agregan con `git add -f` desde el motor, y una vez trackeados se versionan normal. La app los carga
del servidor/sitio (`canta-media/index.json`), de una carpeta elegida por el usuario (quedan en
IndexedDB) o genera una **demo sintética**.

## Piano (aprender piano popular)

`tools/piano/piano.js`, pestaña primaria, rutas `#/piano`, `#/piano/<unidad>` y
`#/piano/<unidad>/<lección>`. Todo vive en un arreglo `UNIDADES`: cada unidad tiene `lecciones`, y
cada lección es `{id, nom, txt, meta, ej, ex?}`. `ej` es una **fábrica de ejercicio**
(`ejNota`, `ejIntervalo`, `ejAcorde`, `ejEscala`, `ejCampoQuiz`, `ejProgTocar`, `ejProgOido`,
`ejSemitonos`, `ejTransponer`, `ejRitmo`) parametrizada; devuelve `function(cuerpo, ctl, lec)` que
pinta el ejercicio y avisa con `ctl.ok()` / `ctl.mal()`. El marco (`abrirLeccion`) cuenta un acierto
por consigna sin fallos, guarda `{ok, n, hecha}` por lección en `localStorage` (`sb.piano.progreso`)
y marca la lección completada al llegar a `meta`; la casilla «Completada» la marca o desmarca a mano.
Las unidades con `explorar` muestran un panel plegable (`exIntervalos`, `exAcordes`, …) cuyo estado
inicial sale de `lec.ex`. Para sumar una lección basta agregarla al arreglo; para un ejercicio nuevo,
una fábrica más. El teclado en pantalla (`teclado(el, desde, hasta, marcas, onPress)`) y el teclado
MIDI (`S.onKey`) alimentan los mismos ejercicios, igual que el teclado del computador (mapa QWERTY de Go.io, `teclaAbajo`, que manda la nota al teclado en pantalla que la contiene). El sonido viene de `core/piano-sonido.js` (`SB.pianoSonido`): el motor del piano de Go.io, con muestras Salamander del CDN de Tone.js que el service worker guarda en un caché aparte (`cancionero-muestras-v1`) y cuerda simulada de respaldo.

**Práctica** (`#/piano/practica`, `#/piano/practica/<id>`, `#/piano/practica/rutina/<id>/<paso>`): el arreglo
`PRACTICAS` reusa las mismas fábricas de ejercicio con otro marco (`abrirPractica`): N rondas, reloj, rondas
limpias y segundos por ronda; `ctl.cerrar()` cierra una ronda fallida (rítmica). Con `ciclo: true` las raíces
salen de `raizAzar`, que sigue el círculo de quintas desde el tono guardado. Resultados, récords, posición del
ciclo y días practicados en `localStorage` (`sb.piano.practica`). `RUTINAS` encadena pasos `[id, rondas]`.

## Canta para alumnos (sitio satélite, repo aparte)

**https://goyogramadors.github.io/canta/** es un sitio en **otro repo**
(`goyogramadors/canta`) que muestra **solo** la herramienta Canta con
**solo** un subconjunto de ejercicios — pensado para compartir con alumnos
sin exponerles el cancionero personal (canciones propias) ni los controles
de mantenimiento (preparar canción, elegir carpeta, demo), que son para el
dueño de este repo.

Es un repo aparte, y no uno más liviano dentro de `cancionero`, a propósito:
GitHub Pages ata la ruta al nombre del repo (`goyogramadors.github.io/<repo>/`),
así que la única forma de que la URL pública sea `.../canta/` en vez de
`.../cancionero/canta/` es que "canta" sea su propio repo. Beneficio extra:
son árboles de URL completamente separados, así que truncar cualquiera de
las dos direcciones nunca lleva a la otra (con el sitio satélite colgando de
`/cancionero/canta/`, cortar el último tramo llevaba al cancionero personal).

No es un fork ni una copia: `goyogramadors/canta` es solo un caparazón
(`index.html` + `manifest.webmanifest` + `sw.js`) que reusa el mismo `core/`
y los mismos `tools/canta/*.js` y `canta-media/` de este repo por **ruta
absoluta** (`/cancionero/app/...`) — mismo origen `goyogramadors.github.io`,
sin CORS, sin duplicar código ni audios. Antes de cargar
`canta-engine.js`/`canta-pitch.js`, su `index.html` fija tres globales que
esos archivos leen (con el comportamiento de siempre si no están definidos):

- `SB_CANTA_MEDIA_BASE` — de dónde salen `index.json` y los paquetes
  (`'/cancionero/app/canta-media/'` en vez del default `'canta-media/'`).
- `SB_CANTA_WORKLET_URL` — ruta al AudioWorklet del pitch-detector, misma idea.
- `SB_CANTA_ALLOW` — lista blanca de ids: `fetchServerList()` filtra el
  índice a solo esos paquetes.
- `SB_CANTA_STUDENT` — que `canta.js` lee para **no pintar** la sección
  "Preparar una canción" ni los botones "Elegir carpeta…"/"Probar la demo".

Tiene su propio `manifest.webmanifest` (nombre "Canta", instalable aparte de
la PWA principal) y su propio `sw.js` (mismo patrón *stale-while-revalidate*
+ red-primero para `canta-media/` que `app/sw.js`, cache `canta-vN`).

**Para agregar o sacar un ejercicio de este sitio:** edita el array
`SB_CANTA_ALLOW` en `index.html` del repo `goyogramadors/canta` con los ids
de `app/canta-media/index.json`. No hace falta tocar nada más (el paquete
real vive en `app/canta-media/` de este repo, preparado con `canta-prep/`
como cualquier otro; un ejercicio nuevo aparece ahí solo al republicar
*este* repo — el sitio de Canta puede necesitar un rato más, o un push
propio, para verlo).

## Datos (canciones)

Modelo canónico en `data/songs.js`. La clave: **cada acorde se ancla a la posición de un
carácter** de la letra (`[pos, "acorde"]`), no "encima". Acordes en notación americana interna;
latino es solo presentación. Partes repetidas → `ref`. Partes de solo acordes → `grid`.

**Marcas de tiempo del karaoke.** Una línea preparada con Canta lleva además `t: [inicio, fin]`
(segundos) y `w: [[inicio, fin, posCarácter], …]` con el tiempo de cada palabra. Se anclan **a la
posición del carácter, igual que los acordes**, y por eso el editor las mueve con el mismo
mecanismo: partir con Enter reparte las marcas entre las dos líneas, unir con Retroceso las
concatena corridas, y al escribir se recalculan comparando prefijo y sufijo comunes
(`remapAnchors` en `tools/songbook/songbook.js`). Resultado: **editar la letra no desincroniza el
karaoke**. La canción guarda `cantaId` para saber a qué paquete corresponde; Canta prefiere
siempre la letra del Cancionero (la corregida) sobre la del paquete, y le pone tiempo a las
palabras nuevas interpolando entre las marcas vecinas.

**Acordes en Canta.** Arriba del carril corre el acorde de cada momento, transpuesto con el tono
del reproductor. Mandan los acordes `a` de la canción vinculada del Cancionero: su tiempo sale del
mismo mapa carácter→tiempo de la línea. Donde no hay letra (intro, interludios), o si la canción
aún no tiene acordes, se usan los del paquete: `acordes: [{s, e, c}]` en `canta.json`, detectados
en la pista de música por `canta-prep/acordes.py`. Al guardar la letra en el Cancionero los
acordes detectados se anclan solos a la palabra en que cambian; si la canción ya existía sin
acordes, el botón «Pasar acordes al Cancionero» hace lo mismo. Se guardan en el tono original;
Canta los muestra con bemoles cuando la tonalidad transpuesta los usa.

`store.js` sirve la semilla del repo y guarda las ediciones del usuario en `localStorage`.
En la Fase 4 (repo Git como base de datos) se cambia por `fetch` de JSON + commit vía API de
GitHub **sin tocar las herramientas**: la forma del dato no cambia.

## Correr en local

Las vistas básicas abren con doble clic (`index.html`). Para PWA/offline y para probar como
en producción, sírvelo:

```
cd app
python -m http.server 8000
# abrir http://localhost:8000
```

## Despliegue (GitHub Pages)

Publicada desde la rama `main` del repo `goyogramadors/cancionero`, **Pages source = rama `main`,
carpeta `/` (raíz)**. El `index.html` de la raíz del repo redirige a `app/`, así que el sitio queda
en `…/cancionero/` y la app en `…/cancionero/app/`. Todo usa rutas relativas, por eso funciona bajo
ese subpath. Cada `git push` a `main` republica el sitio.

El sitio "Canta para alumnos" (más abajo) vive en **otro repo** (`goyogramadors/canta`), publicado
igual por GitHub Pages desde su propia rama `main`; consume los archivos de este repo por URL
absoluta, así que un cambio aquí puede necesitar que ese otro repo también republique (o simplemente
esperar a que su caché/SW se refresque) para verse reflejado ahí.

> Nota: no se usó GitHub Actions porque el token de `gh` no tenía el scope `workflow`. Si más adelante
> se agrega ese permiso, el despliegue por Actions (servir `app/` en la raíz del sitio) es una mejora
> opcional; hay un workflow de ejemplo en el historial del chat.

Al cambiar archivos del shell, sube `CACHE` en `sw.js` (o confía en el *stale-while-revalidate*, que
refresca en la carga siguiente).

## Persistencia y sincronización

- **Local:** `core/store.js` guarda las ediciones del usuario en `localStorage` (funciona offline,
  sin cuenta). La semilla de ejemplo vive en `data/songs.js`.
- **Repo como base de datos:** `core/github.js` sube/baja todas las canciones del usuario a un único
  JSON del repo (`data/user-songs.json`) vía la API de contenidos de GitHub. La UI está en
  `tools/settings/`. Requiere un token fino con **Contents: Read and write**. Manual por ahora
  (botones Traer/Subir); el `store` no cambia su forma, así que evolucionar a per-archivo o
  auto-sync no toca las herramientas.
- **Progreso en la nube (automático, sin token):** `core/nube.js` (`SB.nube`) sincroniza el avance
  del Piano (`sb.piano.progreso`, `sb.piano.practica`) y los récords de Canta (`sb.canta.best`) con
  un servidor abierto: el Worker `cancionero-progreso` de Cloudflare (cuenta Crearco, código en
  `nube/worker.js`, KV `cancionero-progreso`), en https://cancionero-progreso.crearco.workers.dev
  (`GET/PUT /progreso/gregorio`, JSON de hasta 256 KB, CORS abierto, sin cuentas). Al abrir la app y
  al volver a la pestaña se trae y se une con lo local; las herramientas llaman `SB.nube.cambio()`
  al guardar y se sube a los 4 s (y al ocultar la pestaña), trayendo siempre antes. La unión es
  conmutativa (máximos de contadores y récords, unión de días; «Completada» la decide el cambio más
  reciente, campo `th`), así que dos navegadores no se pisan. Llega progreso de otro lado → evento
  `sb:nube` y el Piano redibuja sus portadas. Para sincronizar otra clave, agrégala a `CLAVES` con su
  función de unión. Si `SERVIDOR` queda vacío, se usa `progreso.json` de la rama `datos` del repo
  (escribir pide el token de Ajustes); lo que haya ahí se une una vez al pasar al servidor.
  Redesplegar el Worker: `npx wrangler deploy` en `nube/`, o la API con un token que tenga
  Workers Scripts: Edit.
- **Publicar plataformas de Canta:** las plataformas corregidas a mano viven en `localStorage`
  (por dispositivo). "Traer/Subir" las lleva a `data/user-songs.json`, pero eso solo lo ven los
  aparatos con el mismo token. Para que las vea **cualquiera** (incluido el sitio de alumnos), el
  editor tiene **"Publicar para todos"**: con el mismo token de Ajustes, `SB.github.getFile`/`putFile`
  reescriben `app/canta-media/<id>/canta.json` (notes/f0/detector y `melodias[detector].notes`,
  igual que `setMelodia()`) y se borra la copia local. Solo aparece en el sitio del dueño
  (`!SB_CANTA_STUDENT` y con `core/github.js` cargado).
- **Editor de plataformas — selección múltiple:** `S.sel` es la lista de elegidas (`S.selNota` = la
  última, la que muestra agarraderas cuando hay una sola). Ctrl/⌘+clic o el modo `S.multiSel`
  (botón "Varias", para pantallas táctiles) suma/quita; con más de una, `edPointerDown` arma un
  arrastre `tipo:'grupo'` que aplica el mismo Δt (frenado para que la primera no pase de 0) y el
  mismo Δ de semitonos enteros a todas, **sin tono de órgano**. Copiar guarda en `PORTAPAPELES`
  (memoria de la página) las elegidas relativas a la primera; Pegar las crea desde
  `E().position()` y las deja elegidas. Todo pasa por `empujarDeshacer()`.
- **Token en varios dispositivos:** el token vive en `localStorage` (por dispositivo) y el repo es
  público, así que no puede ir en claro. Ajustes → "Usar el token en otros dispositivos" guarda la
  configuración completa en `data/token.enc.json`, cifrada con AES-GCM-256 y clave derivada de una
  contraseña (PBKDF2-SHA256, 600.000 iteraciones, mínimo 16 caracteres). En un dispositivo nuevo,
  "Desbloquear" lee ese archivo **sin token** (API pública) y lo descifra localmente. La contraseña
  nunca sale del navegador; la seguridad depende de su largo, porque el archivo es público.

## Piano para alumnos (sitio satélite, carpeta `profedomingo/`)

La carpeta `profedomingo/` de este repo (https://goyogramadors.github.io/cancionero/profedomingo/;
Gregorio prefirió no abrir otro repositorio, 16-11-2026) muestra **solo** la
herramienta Piano (lecciones y práctica), con el mismo esquema que «Canta para alumnos»: su
`index.html` carga `core/music.js`, `registry.js`, `ui.js`, `store.js`, `piano-sonido.js`,
`tools/piano/piano.js` y `core/app.js` de este repo por ruta absoluta (`/cancionero/app/...`).
No carga `core/nube.js`: el avance queda solo en el navegador de cada persona.

`piano.js` lee tres globales que ese `index.html` fija antes de cargarlo:

- `SB_PIANO_PREFIJO` (`'pd.piano'`): prefijo de las claves de `localStorage` (`.cfg`, `.progreso`,
  `.practica`). Los dos sitios comparten origen y por lo tanto `localStorage`; con el prefijo, el
  avance del sitio satélite no se mezcla con el del cancionero personal (`sb.piano.*`).
- `SB_PIANO_SATELITE` (`true`): no hay Cancionero al lado; los ejercicios no leen canciones de
  `SB.store` y los textos no lo nombran.
- `SB_PIANO_QW` (`false`): las teclas del computador parten apagadas (el botón «⌨ Teclas» las prende
  y la elección queda guardada).
- `SB_PIANO_TITULO`: título de la portada (por defecto «Piano popular»).
- `SB_PIANO_LATERAL` (HTML): parte la portada en dos columnas; a la izquierda van pestañas, título,
  botones y texto, y a la derecha ese HTML (el logo). Los estilos de esas columnas (`.pk-portada`)
  viven en `profedomingo/theme.css`.

Si cambia `piano.js` u otro archivo de ese shell, además de subir `CACHE` acá hay que subirlo en
`profedomingo/sw.js` (`profedomingo-vN`).
