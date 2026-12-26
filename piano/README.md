# Piano Master

App web para aprender piano con un piano roll. Sin build ni dependencias: `python -m http.server 8000` en la raíz del repo y abrir `http://localhost:8000/piano/`.

- **Escuchar / A mi ritmo / Desafío.** «A mi ritmo» detiene la música hasta que tocas la nota iluminada; «Desafío» no para y puntúa.
- **Velocidad** 25–150 %, manos separadas, repetición de un trozo (botón o arrastrando en el mapa) y metrónomo.
- **Entradas:** micrófono, piano por cable (Web MIDI, en Chrome o Edge), teclado del computador, mouse y dedos.
- **Archivos:** `.mid`, `.musicxml`, `.xml`, `.mxl`. Las fotos y PDF de partituras sólo se leen en la versión alojada en claude.ai.
- **Datos:** canciones cargadas, progreso y ajustes viven en `localStorage` (prefijo `pm_`). No se suben a ninguna parte.

El micrófono compara altura (YIN) para notas sueltas y energía por nota para acordes, y sólo busca las notas que la canción espera. Con cable el reconocimiento es exacto.

Cómo se hablan los módulos: `CONTRATO.md`. Las canciones incluidas son melodías de dominio público.
