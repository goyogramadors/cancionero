# Mini Estudio

Grabadora multipista simple, sin build, en JavaScript puro. Para grabar voz, guitarra y piano
por separado, armar loops, sumar ritmos de batería y mezclar con efectos básicos.

- **En vivo (cuando se fusione a `main`):** https://goyogramadors.github.io/cancionero/estudio/
- **Con el motor de Cancionero** (para separar instrumentos): doble clic en `canta-prep\motor.bat`
  y abrir http://localhost:8765/estudio/

## Qué hace

- **Pistas** con volumen, silencio (M), solo (S), izquierda/derecha y "Sonido": ajustes rápidos
  (Voz de estudio, Voz íntima, Guitarra, Piano, Batería) o a mano: Limpiar, Compresión, Brillo y
  Sala. Los valores de voz son los de Canta (`app/tools/canta/canta-engine.js`, `cadenaVoz`).
- **Grabar** desde el cabezal, con un compás de cuenta: "Un loop" de 1, 2, 4 u 8 compases que
  queda repitiéndose, o "Libre" hasta que pares. Se graba el micrófono crudo con un AudioWorklet,
  y se corrige el retardo del micrófono (Ajustes) para que caiga en su compás.
- **Tramos**: arrastrar, alargar loops con la manilla, "Una vez" o "En loop", velocidad 50-150 %
  sin cambiar el tono (usa `app/tools/canta/canta-dsp.js`), "Cuadrar con el compás", tono ±12,
  y desde dónde empieza el audio.
- **Ritmos** (16): rock, pop, balada, blues shuffle, blues lento, rock and roll, funk, disco,
  reggae, cumbia, bossa nova, cajón, cueca, tonada 6/8, vals y palmas. Sonidos CC0 de VCSL
  (`sonidos/LICENCIAS.md`); patrones propios en `js/ritmos.js`.
- **Canción de Canta**: trae la música (sin voz) y la voz original de las canciones de
  `app/canta-media/`.
- **Separar instrumentos**: con el motor, Demucs separa un audio en 6 pistas (voz, batería, bajo,
  guitarra, piano y resto) o 4. Lo hace `canta-prep/separar.py` vía `POST /api/separar`.
- **Exportar mezcla** a WAV. Todo se guarda solo en el navegador (IndexedDB).

## Archivos

```
index.html       carga los scripts en orden
css/estudio.css
js/nucleo.js     window.ME: utilidades, guardado (IndexedDB) y modelo del proyecto
js/sonido.js     mezcla, efectos, reproducción, metrónomo, grabación, WAV, exportar
js/ritmos.js     kit de batería, estilos y render de un ritmo a audio
js/fuentes.js    canciones de Canta y motor local (separar)
js/app.js        interfaz
sonidos/         golpes de batería y percusión (CC0)
CONTRATO.md      formato de datos y cómo hablarán las apps entre sí
```

## Probar

```bash
python -m http.server 8000      # desde la raíz del repo
# abrir http://localhost:8000/estudio/
```

Derechos: lo que grabes o subas queda sólo en tu navegador. No publiques en el repo audios con
derechos (sólo CC0, dominio público o CC BY).
