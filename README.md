# Songbook — Cancionero propio

App web para un cancionero personal, usado para **cantar**, **acompañar con piano** o **tocar guitarra**.
Referentes: CifraClub, LaCuerda, Guitar Tuna. Diseño **minimalista, blanco y negro**.

## En vivo

**App:** https://goyogramadors.github.io/cancionero/ · **Repo:** https://github.com/goyogramadors/cancionero

Ábrela en el celular y **instálala** (menú del navegador → «Agregar a pantalla de inicio»):
queda como app y funciona **offline**. Las canciones que agregues se guardan en ese dispositivo;
para compartirlas entre dispositivos, usa **Ajustes → Sincronizar con GitHub** (ver abajo).

### Sincronizar entre dispositivos (repo como base de datos)
1. Crea un **token fino** en GitHub: Settings → Developer settings → Fine-grained tokens →
   solo el repo `cancionero`, permiso **Contents: Read and write**.
2. En la app: **Ajustes → Sincronizar con GitHub**, completa owner (`goyogramadors`),
   repo (`cancionero`), pega el token, **Guardar**.
3. **Subir al repo** guarda tus canciones en `data/user-songs.json` (un commit). En otro
   dispositivo, **Traer del repo** las baja. El token vive solo en cada dispositivo.
4. **Para no pegar el token en cada dispositivo:** en Ajustes → *Usar el token en otros
   dispositivos*, escribe una frase larga (16+ caracteres) y **Cifrar y guardar en el repo**. En un
   dispositivo nuevo: Ajustes → misma frase → **Desbloquear en este dispositivo**. El token queda
   cifrado en `data/token.enc.json` (público, por eso la frase debe ser larga).

## Canta — karaoke con afinación en vivo

Nueva herramienta (pestaña **Canta**): eliges una canción preparada, se reproduce con la **voz y la
música separadas** (volúmenes independientes), puedes **transponer** (±12 semitonos) y cambiar la
**velocidad** (50–150 %), la **letra** avanza palabra a palabra tipo karaoke, y el carril estilo
Yousician muestra las **barras de la melodía de la voz**; con el **micrófono** activo ves tu propia
afinación en vivo y las barras se pintan **verde/rojo** según si le achuntas (con puntaje, racha y
mejor marca). Botón para **guardar la letra en el Cancionero**.

### Preparar una canción (desde la misma app)

En tu computador, doble clic al acceso directo **Cancionero** del escritorio (o a
`canta-prep/motor.bat`): se abre el cancionero en
`http://localhost:8765` y en la pestaña **Canta** aparece el cuadro «Preparar una canción». Pegas el
**link de YouTube** o eliges un **archivo** (mp4/mp3/m4a/wav) que hayas bajado, aprietas *Preparar
canción* y esperas (5–15 min: separar la voz y transcribir es pesado). Al terminar:

- la **letra** queda guardada como canción del Cancionero (y se sincroniza si tienes el token puesto),
- la **canción** (voz + música + melodía) se **sube al repositorio** con un commit,
- así aparece sola en el sitio publicado y en el celular, sin volver a tocar el computador.

**Desde el celular o el sitio publicado («Pedir canción»):** si no hay motor pero tienes el token
puesto en Ajustes, el cuadro muestra un campo para el link de YouTube y el botón **Pedir canción**.
Eso encola el workflow `preparar-cancion.yml` en el runner de tu PC, que la prepara y la publica
(unos 10 min, una canción a la vez). Abajo ves los últimos pedidos (en cola / procesando / lista /
falló) y, cuando una queda lista, la biblioteca se refresca sola. Requisitos: el PC encendido con tu
sesión iniciada, y el token con **Actions: Read and write** además de Contents (si no, GitHub
responde 403 y el cuadro lo explica).

> En un computador nuevo, después de clonar el repo: `canta-prep/setup.bat` (una vez) y
> `canta-prep/crear-acceso-directo.bat` para dejar el ícono en el escritorio.

El navegador no puede hacer esto solo (no puede bajar audio de YouTube ni correr los modelos de
separación/transcripción), por eso el motor corre en tu PC. En el sitio publicado el cuadro explica
esto en vez de romperse; ahí **cantas** lo que ya subiste. También puedes preparar por línea de
comandos e importar carpetas a mano — todo en `canta-prep/README.md`. Sin canciones preparadas, hay
una **demo sintética** para probar el juego.

Captación de la voz: con parlantes, **Filtrar parlante** descuenta del micrófono lo que la app está
tocando, para que siga tu voz y no la canción (con audífonos, marca **Audífonos**). El trazo se queda
quieto en la nota y salta rápido cuando cambias, y si el micrófono falla, una línea te avisa. El modo **Prueba** canta solo (sin micrófono) para revisar que todo funcione, y
**Octava libre** te deja cantar en tu octava cómoda.

### Canta para alumnos

**https://goyogramadors.github.io/canta/** es un sitio en **otro repo** (`goyogramadors/canta`) con
**solo** la herramienta Canta y **solo** los ejercicios de vocalización (sin el cancionero personal
ni los botones de preparar/importar canciones) — para compartir con quien solo necesita cantar los
ejercicios, por ejemplo los alumnos de un profesor de canto. Al ser un repo aparte, su URL no cuelga
de `/cancionero/`, así que no hay riesgo de que alguien le corte el último tramo a la dirección y
caiga en el cancionero personal. Se instala igual (PWA, offline). Detalle de por qué es un repo
aparte y cómo agregar o sacar ejercicios en `app/ARQUITECTURA.md` → "Canta para alumnos".

### Corregir la melodía (plataformas)

En la pantalla de cantar, **Editar plataformas** abre el editor (rango de ~3 octavas, suena la nota
al tomar o mover una plataforma). Lo que corriges queda guardado **en ese dispositivo**. Para que
quede **para todos** (también en el sitio de alumnos), en tu sitio personal aprieta **Publicar para
todos**: escribe la corrección directo en el paquete del repo y se ve en 1–2 minutos. Requiere el
token de **Ajustes → Sincronizar con GitHub** (el mismo de arriba).

Varias a la vez: **Ctrl+clic** suma o quita plataformas de la selección (en el celular, activa el
botón **Varias** y toca). Arrastrar una de las elegidas mueve **todas juntas** (en tiempo y en
semitonos enteros, sin sonido); tocar una sin arrastrar deja elegida solo esa. **Ctrl+C** copia las
elegidas y **Ctrl+V** las pega a partir del cabezal (ubícalo antes con la barra de posición); lo
pegado queda elegido para arrastrarlo en bloque. También hay botones **Copiar/Pegar**, **Supr**
borra las elegidas y **Ctrl+Z** deshace.

Una plataforma nueva se crea **arrastrando** en el vacío; un toque suelto en el vacío no crea nada,
solo suelta la selección.

## Piano — aprender piano popular

Pestaña **Piano** (`app/tools/piano/piano.js`): piano para acompañar canciones, no clásico. Nueve
**unidades** en orden (el teclado, intervalos, acordes, escalas, campo armónico, progresiones,
transponer, rítmica y acompañar canciones), cada una con **lecciones cortas**. Cada lección es una
**tarea**: una explicación, un ejercicio interactivo que se resuelve **con el mouse sobre el teclado
en pantalla** (tocar la nota o el intervalo pedido, armar el acorde o el grado, tocar la escala,
tocar la progresión acorde por acorde, transponer, llevar el ritmo) o con alternativas (de oído,
campo armónico), y una **meta de aciertos**; al cumplirla queda marcada como completada (también se
puede marcar o desmarcar a mano). El avance se guarda en el dispositivo. Varias unidades traen un
**Explorar** para mirar y escuchar antes de practicar. Las notas se deletrean bien (Re + 3ª mayor =
Fa#) y se ven en Do-Re-Mi o en cifrado americano. Si hay un piano digital conectado por USB, el
botón **Teclado MIDI** hace que sus teclas cuenten en los ejercicios (Chrome en computador o
Android). El sonido es el del piano de Go.io (muestras del Salamander Grand Piano, guardadas para usar sin internet) y en el computador se toca también con el teclado, igual que en Go.io: TAB Q W E R T Y U I O P ` + Enter son las blancas y 1 2 4 5 6 8 9 ' ¡ Borrar las negras, desde Do4; ↑ ↓ cambian la octava. Un botón «⌨ Teclas» bajo cada ejercicio prende o apaga el teclado del computador, para usar sólo el mouse. La pestaña **Práctica** (`#/piano/practica`) tiene 18 ejercicios largos para automatizar (notas, oído, acordes, escalas, armonía y ritmo, la mayoría recorriendo los 12 tonos por el círculo de quintas) y 3 rutinas mezcladas de 5 a 15 minutos; cada sesión mide rondas limpias y segundos por ronda, guarda el récord y la racha de días. En pantallas anchas la lección muestra a la izquierda la lista de lecciones de la unidad.
La unidad «Acompañar canciones» toma los acordes de las canciones del propio Cancionero.

**Progreso en todos los navegadores:** el avance de lecciones y Práctica (y los récords de Canta) se
guarda solo en un pequeño servidor abierto (Cloudflare, `nube/worker.js`) y aparece en cualquier
navegador, sin token ni sesión.

## Estado actual (2026-08-08)

- **Construcción iniciada (Fase 1 lista).** La app real vive en `app/` — arquitectura extensible,
  sin build, JavaScript puro. Ver `app/ARQUITECTURA.md` para el detalle y cómo sumar sub-herramientas.
  - **Núcleo compartido** (`app/core/`): teoría musical, registro de herramientas, router por hash,
    almacenamiento (semilla + localStorage), utilidades.
  - **Herramienta Cancionero** (`app/tools/songbook/`): repertorio + visor de canción con perfiles
    (Cantar/Piano/Guitarra/Solo acordes), transposición ±½ tono, notación A-B-C ↔ DO-RE-MI, diagramas.
  - **Sub-herramienta Práctica** (`app/tools/practice/`): generador con metrónomo, integrada por el
    registro (botón pequeño). Demuestra la extensibilidad pedida.
  - **Editor (Fase 2):** modo *Editar acordes* (ladrillos arrastrables, imán a la sílaba, agregar/
    cambiar/eliminar) y *Editar letra* (filas con regla del guion, Enter/Retroceso). Crear canción,
    agregar/eliminar partes, editar metadatos. Todo persiste solo.
  - **Acordes** (`app/tools/chords/`): biblioteca de acordes. El piano se genera por fórmula y la
    guitarra por un **generador de digitaciones** (`app/core/music.js` → `guitarVoicings`) que cubre
    *cualquier* acorde en afinación estándar (fundamental/bajo en la cuerda grave), con varias formas
    entre las que elegir por canción. Formas abiertas conocidas están curadas (`app/core/chords.js`).
    El usuario puede **agregar una digitación propia** o **definir una alteración desconocida**.
  - **Ajustes** (`app/tools/settings/`): tema claro/oscuro, respaldo local (descargar/importar),
    y **sync con GitHub** (`app/core/github.js`) — repo como base de datos (Fase 4).
  - **PWA + hosting (Fase 4):** service worker *stale-while-revalidate* (offline + se actualiza solo),
    desplegada en GitHub Pages desde la rama `main` (`index.html` raíz redirige a `app/`).
  - Verificado: arranque, ruteo/deep-linking, transposición, notación, perfiles, diagramas,
    metrónomo, editor completo (incl. arrastre), persistencia, caché offline, sitio en vivo, y el
    round-trip de sync contra el repo real.
  - **Canta** (`app/tools/canta/` + `canta-prep/`): karaoke con voz/música separadas, tono, velocidad,
    letra sincronizada y afinación en vivo (ver sección arriba). Verificado: DSP numéricamente
    (duración y frecuencia exactas), transporte a velocidad alterada, demo jugable con puntaje,
    y guardado de letra hacia el editor del Cancionero.
- El **mockup** previo se conserva en `mockup/cancionero-mockup.html` como referencia de UX.

### Pendiente / ideas futuras
- **Parser de pegado inteligente** (la vieja Fase 3): pegar letra+acordes y que los reconozca
  automáticamente. Se pospuso: el cancionero se poblará a mano con el editor cuando haga falta.
- **Sync automático** (hoy es manual con botones Traer/Subir).
- **Más sub-herramientas**: enchúfalas por el registro (ver `app/ARQUITECTURA.md`).

## Arquitectura acordada

**PWA estática (sin backend) + repo Git como base de datos + hosting gratuito** (GitHub Pages / Netlify).
Todo es determinista y corre en el navegador, **sin IA en tiempo de ejecución**. La IA (Claude) se usa solo
como herramienta de carga/migración masiva de canciones, fuera de la app.

### Formato canónico de canción (la pieza clave)
Cada canción es un JSON. El acorde **no** se guarda "encima" de la letra, sino **anclado a la posición
de un carácter** de la letra (`[posición, "acorde"]`). Eso permite: arrastrar el acorde por la línea,
transponer sin desalinear, partir/unir filas sin desincronizar, y renderizar en cualquier vista.

```json
{
  "titulo": "A primeira vista",
  "tono": "C",
  "partes": [
    { "nombre": "Parte A", "lineas": [
      { "l": " Cuando no tenía nada deseé...",
        "a": [[0,"C"],[17,"G#dim"],[27,"Am"]] }
    ]},
    { "nombre": "Parte A", "ref": "Parte A", "lineas": [ ... ] }
  ],
  "voicings": { "G#dim": ["4x343x"] }
}
```
- Acordes guardados **siempre en notación americana** internamente; latino (DO/RE/MI) es solo presentación.
- **Partes repetidas** se referencian (`"ref"`); la letra nueva hereda la estructura de acordes.
- Partes de **solo acordes** usan `grid` (filas de acordes) en vez de `lineas`.

## Requerimientos del usuario (checklist)

- [x] Reconocer **partes** (Intro, A, B, C, Coro, Coda, Inter…), marcando las repetidas → *mockup*
- [x] Letra: el **guion `-` parte la línea** y baja a la fila siguiente → *mockup (Editar letra)*
- [x] Acordes **movibles** a lo largo de la línea (ladrillo/bloque arrastrable) → *mockup (Editar acordes)*
- [x] Entrada **inteligente**: pegar letra sola, o letra+acordes, y reconocer cada línea → *mockup (maqueta)*
- [x] Acordes **al costado**, ocultables (no mostrar los fáciles) → *mockup*
- [x] Notación **americana (A,B,C) ↔ latina (DO,RE,MI)** → *mockup (funcional)*
- [x] Biblioteca de **alteraciones** (m, 7, dim, 4, 6, 9, aug, m7b5…) y **bajo alterado** (/G, /D) → *motor en mockup*
- [x] **Voicings** seleccionables por canción cuando hay varias digitaciones → *mockup (UI)*
- [x] **Transponer ± ½ tono** → *mockup (funcional)*
- [x] Elegir **qué se muestra**: solo letra / solo acordes / con diagramas piano o guitarra → *mockup (perfiles)*
- [x] **Almacenar** canciones y consultarlas en **celular y navegador** → arquitectura: repo Git + PWA
- [x] **Editar**: dos modos separados — *Editar acordes* (ladrillos arrastrables, imán a la sílaba) y *Editar letra* (filas con regla del guion `-`, Enter divide, Retroceso une) → *mockup*
- [x] **Mini-app «Práctica de acordes»** (botón pequeño en la barra): generador aleatorio con metrónomo, campo tonal/modo libre, alteraciones (sost., menor, 7ª, /bajo), inversiones, notación Do-Re/C-D, teclado que ilumina las notas. Adaptada al B&N desde el `practica_de_acordes.html` original (que usaba React+CDN); ahora es vanilla JS, autónoma y offline → *mockup*
- [ ] **App real** (Fase 1 en adelante) — pendiente

## Plan de construcción

1. **Fase 1 — núcleo:** formato canónico JSON + parser de pegado + render con transposición y notación.
   Migrar las canciones reales de `fuentes/Cancionero.txt` como corpus de prueba.
2. **Fase 2 — biblioteca de acordes:** diagramas de guitarra (voicing seleccionable) + piano por fórmula.
3. **Fase 3 — editor fino:** arrastre de acordes, regla del guion, perfiles de vista (ya prototipado).
4. **Fase 4 — publicación:** repo `Songbook` + PWA (service worker, offline) + hosting; edición desde el celular.

## Estructura de carpetas

```
Songbook/
├─ README.md              ← este archivo (estado + plan)
├─ app/                   ← LA APP REAL (Fase 1)
│  ├─ index.html          ← caparazón: carga scripts + monta la barra
│  ├─ ARQUITECTURA.md     ← cómo funciona y cómo sumar sub-herramientas
│  ├─ manifest.webmanifest· sw.js   ← PWA (instalable + offline)
│  ├─ css/base.css        ← tokens B&N, tema claro/oscuro
│  ├─ core/               ← núcleo: music · registry · router(app) · store · ui
│  ├─ data/songs.js       ← biblioteca semilla (2 canciones + pendientes)
│  ├─ tools/songbook/     ← herramienta principal (cancionero)
│  ├─ tools/canta/        ← karaoke con afinación en vivo (pestaña Canta)
│  ├─ tools/practice/     ← sub-herramienta (práctica de acordes)
│  ├─ canta-media/        ← paquetes de canciones preparadas (gitignoreada)
│  └─ pwa/icon.svg
├─ canta-prep/            ← preparador Python: YouTube/archivo → paquete Canta
├─ mockup/
│  └─ cancionero-mockup.html   ← mockup de referencia (incluye editor por portar)
└─ fuentes/               ← corpus original del usuario (texto extraído de los .docx)
   ├─ Cancionero.txt          ← ~20 canciones con acordes (notación mezclada)
   ├─ Cancionero - Repertorio.txt
   └─ Unchained Melody.txt
```

## Notas de diseño

- Blanco y negro estricto, tipografía monoespaciada para letra/acordes (alineación por columnas).
- Tema claro y oscuro según el sistema.
- El corpus del usuario mezcla notación latina y americana en una misma canción (incluso trae tablas de
  equivalencia escritas a mano) — el parser debe leer ambas.
- Hay canciones solo-esquema (Unchained Melody: solo grillas de acordes, sin letra) y canciones con letra
  que deben poder verse en modo **solo acordes**.
