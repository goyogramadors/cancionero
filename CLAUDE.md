# Instrucciones para Claude — Proyecto Cancionero (Songbook)

Este archivo lo lees al abrir el repo. Define qué es el proyecto y cómo trabajar en él.

## Qué es
App web personal: un **cancionero propio** (letras + acordes, transposición, diagramas de piano y
guitarra) con sub-herramientas. Se usa para cantar, acompañar con piano o tocar guitarra.
Diseño **minimalista, blanco y negro**. **Sin build, JavaScript puro** (se abre directo; servida por
http(s) es PWA instalable y offline).

- **En vivo:** https://goyogramadors.github.io/cancionero/
- **Repo:** https://github.com/goyogramadors/cancionero (público)
- **Documentación viva:** lee `README.md` (estado + guía de uso) y `app/ARQUITECTURA.md`
  (cómo funciona por dentro y **cómo sumar sub-herramientas**). Manda la fuente ante cualquier duda.

## Trato con el usuario
Es **chileno**: háblale en **español de Chile, tuteo** (recuerda, puedes, dime). **Nada de voseo**
("tenés", "podés") ni argentinismos.

## Estructura
```
app/            ← la PWA (lo que se publica)
  index.html    ← carga los <script> en orden y monta la barra
  core/         ← núcleo compartido: music, registry, store, github, diagrams, chords, app(router), ui
  data/songs.js ← biblioteca semilla de canciones
  tools/        ← una carpeta por sub-herramienta (songbook, chords, practice, settings)
  manifest.webmanifest · sw.js · pwa/icon.svg
mockup/         ← mockup de referencia (histórico)
fuentes/        ← corpus original del usuario (texto de sus .docx)
index.html      ← raíz del repo: redirige a app/ (para GitHub Pages)
```

## Cómo correr y verificar
```bash
cd app
python -m http.server 8000   # abrir http://localhost:8000
```
- Abrir `app/index.html` con doble clic funciona para las vistas básicas; para **PWA/offline** y para
  probar como en producción, sírvelo (arriba).
- Tras un cambio, **verifica de verdad en el navegador** (que arranque, sin errores de consola), no
  solo que compile.

## Reglas de trabajo (no negociables)
- **Extensibilidad:** cada herramienta se auto-registra con `SB.registry.register({...})`. Para sumar
  una: crea `tools/<id>/<id>.js`, agrégala a los `<script>` de `index.html` y (si debe ir offline) al
  `SHELL` de `sw.js`. Detalle y contrato en `app/ARQUITECTURA.md`. No rompas el patрón: un único global
  `window.SB`, router por hash `#/<tool>/<resto>`.
- **Acordes se calculan, no se escriben a mano.** Piano por fórmula; guitarra por
  `SB.music.guitarVoicings`. Formas curadas y personalizadas en `core/chords.js`.
- **Service worker:** es *stale-while-revalidate*. Si cambias archivos del shell, **sube el número de
  `CACHE`** en `sw.js` (va por `cancionero-vN`). Al depurar, si ves código viejo, es la caché del SW:
  desregístralo y limpia caches.
- **Despliegue:** GitHub Pages sirve desde la rama `main`, carpeta raíz. **Cada `git push` a `main`
  republica** el sitio (tarda ~1-2 min). El `index.html` raíz redirige a `app/`.
- **Workflows:** el token de `gh` ya tiene el scope `workflow` (desde 2026-10). Pages sigue siendo por
  rama. Hay un único workflow, `.github/workflows/preparar-cancion.yml`, que corre en el runner propio
  `dell-win-cancionero` (este PC, `C:\actions-runner-cancionero`, arranca con la sesión vía la carpeta
  Inicio). El repo es público y el runner es un PC personal: **ningún workflow puede dispararse con
  pull_request**; solo `workflow_dispatch`, y los datos de entrada van por variables de entorno.
- **Persistencia:** ediciones del usuario en `localStorage`; sync opcional al repo
  (`data/user-songs.json`) vía `core/github.js` + herramienta Ajustes (necesita un token fino con
  Contents: Read and write). La forma del dato no cambia entre local y repo.
- **El token NUNCA va en claro al repo (es público).** Para llevarlo a otros dispositivos existe
  `data/token.enc.json` (AES-GCM + PBKDF2 con contraseña del usuario, ver `app/ARQUITECTURA.md`).
  No me pidas ni pegues el token en el chat.

## Git
- Sincroniza siempre: `git pull` al empezar; `git add <archivos>`, `commit`, `push` al terminar.
- Mensajes en español, formato `tipo: descripción` (ej. `acordes: …`, `songbook: …`).
- Termina los mensajes de commit con:
  `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`
- Pushear requiere estar autenticado en GitHub como **goyogramadors** (gh auth o un PAT).

## Estado actual (2026-08-08)
Listo y en vivo: arquitectura extensible, cancionero (visor + **editor** de acordes-ladrillo y
letra-por-filas, crear/editar/borrar canciones), **biblioteca de acordes** (generador de guitarra
para cualquier acorde + herramienta "Acordes" para agregar formas/alteraciones propias), práctica de
acordes con metrónomo, ajustes (tema, respaldo, sync GitHub), y PWA desplegada.

Nuevo: **Canta** (`app/tools/canta/`, pestaña primaria) — karaoke con voz/música separadas y volúmenes
independientes, transposición ±12, velocidad 50–150 %, letra karaoke palabra a palabra, carril de
afinación estilo Yousician (barras verde/rojo, puntaje/racha), micrófono con estabilización de pitch,
modo Prueba sin mic, y guardado de la letra en el Cancionero. Las canciones se preparan con
**`canta-prep/`** (Python: yt-dlp + Demucs + faster-whisper + pyin) desde URL de YouTube o archivo
local → paquete en `app/canta-media/<id>/` (gitignoreada; se publica con `git add -f` desde el motor).

**Motor local** (`canta-prep/motor.py` + `motor.bat`): sirve la app y una API en el puerto 8765, para
poder preparar canciones **desde la interfaz** (cuadro "Preparar una canción" en Canta: link de
YouTube o archivo) y publicarlas al repo con git. Sin motor —el sitio publicado— el cuadro explica
qué hacer y la app sigue funcionando para cantar. Detalles en `app/ARQUITECTURA.md` y
`canta-prep/README.md`.

**Canta para alumnos** (repo aparte, `goyogramadors/canta`): https://goyogramadors.github.io/canta/
— solo la herramienta Canta, solo los ejercicios de vocalización (sin el cancionero personal ni
"preparar canción"/"elegir carpeta"), para compartir con quien solo canta. Es OTRO repo (no una
carpeta de este) para que su URL no cuelgue de `/cancionero/` y truncarla no lleve al cancionero
personal; su `index.html` reusa `app/core/` y `app/tools/canta/*` **de este repo** por ruta absoluta
(`/cancionero/app/...`, mismo origen, nada duplicado). El filtro de canciones es la lista
`SB_CANTA_ALLOW` en el `index.html` de `goyogramadors/canta`. Detalle en `app/ARQUITECTURA.md` →
"Canta para alumnos".

**Editor de plataformas:** rango de ~3 octavas al editar, tono de órgano sostenido mientras se toma/mueve una
plataforma, y botón **"Publicar para todos"** (solo sitio personal, usa el token de Ajustes) que
escribe las plataformas directo en el `canta.json` del paquete — así las ven también los alumnos.
Selección múltiple (Ctrl+clic o botón "Varias") para mover varias juntas sin sonido, y Ctrl+C/Ctrl+V
(o botones Copiar/Pegar) que pegan en el cabezal.

**Piano Master** (`piano/`, app aparte, global `window.PM`): aprender piano con notas que caen (espera la nota,
desafío con puntaje, MIDI y MusicXML, oye el piano por micrófono o cable) y lecciones-juego. Contrato entre
módulos en `piano/CONTRATO.md`. Se abre como pestaña de Cancionero con `SB.paginaExterna`
(`app/tools/pianomaster/`), distinta de la pestaña Piano (`app/tools/piano/`).

**Mini Estudio** (`estudio/`, app aparte, global `window.ME`): grabadora multipista simple
(pistas, loops, ritmos de batería CC0, efectos de voz de Canta, velocidad sin cambiar el tono con
`canta-dsp.js`, exportar WAV). Lee las canciones de `app/canta-media/` y, con el motor, separa en
6 instrumentos (`canta-prep/separar.py`, `/api/separar`). Formato y visión de conectar Cancionero,
Piano Master y Mini Estudio en `estudio/CONTRATO.md`.

### Pendiente / ideas
- **Parser de pegado inteligente**: pegar letra+acordes y reconocerlos solos (se pospuso; el usuario
  poblará el cancionero a mano con el editor).
- **Sync automático** (hoy es manual con botones Traer/Subir).
- Precargar formas de guitarra propias del usuario si las pide.
