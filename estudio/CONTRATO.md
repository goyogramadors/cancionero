# Mini Estudio: contrato y formato

App estática sin build en `estudio/`. Scripts clásicos (no módulos) que cuelgan de un único
global `window.ME`, igual que Cancionero (`window.SB`) y Piano Master (`window.PM`).
Orden de carga: `nucleo.js`, `sonido.js`, `ritmos.js`, `fuentes.js`, `app.js`.
Texto visible en español de Chile, de tú, sin voseo.

## Pensado para conectarse después con Cancionero y Piano Master

Las tres apps viven en el mismo repo y se publican en el mismo origen
(`goyogramadors.github.io/cancionero/`): comparten `localStorage`, IndexedDB y pueden
abrirse unas a otras por enlace. Reglas para que conectarlas sea fácil:

1. **Mismo repo, carpetas hermanas**: `app/` (Cancionero), `piano/`, `estudio/`. Rutas relativas
   entre ellas (`../app/...`), nunca absolutas a otro dominio.
2. **Un global por app** (`SB`, `PM`, `ME`) y ningún otro. Lo que una app quiera ofrecer a otra va
   bajo ese global.
3. **Datos en formatos simples y versionados** (campo `formato`), descritos abajo. Tiempos de
   música en compases o segundos, tempo en BPM, compás como texto `"4/4"`.
4. **Reutilizar, no copiar**: Mini Estudio carga el procesador de velocidad de Canta
   (`../app/tools/canta/canta-dsp.js`) y lee los paquetes de `../app/canta-media/`.

Ideas de conexión que este formato ya permite: mandar una canción del Cancionero (tono y tempo) a
Mini Estudio como proyecto nuevo; mandar una mezcla de Mini Estudio a Canta como pista de música;
usar en Piano Master un ritmo de Mini Estudio como acompañamiento (`ME.ritmos.render`).

## Formato de un proyecto (`formato: "mini-estudio/1"`)

Se guarda en IndexedDB, base `mini-estudio`, tienda `proyectos`. Los audios originales van en
la tienda `audios` como `{ id, blob, nombre, creado }`.

```js
{
  formato: 'mini-estudio/1', id, nombre, bpm: 90, compas: '4/4', largo: 16,  // largo mínimo en compases
  pistas: [{
    id, nombre, tipo: 'audio' | 'ritmo', instrumento: 'voz'|'guitarra'|'piano'|'bajo'|'bateria'|'otro',
    color, vol: 0..1, pan: -1..1, mute, solo,
    fx: { limpiar, comp, brillo, reverb },       // 0..1
    clips: [{
      id, nombre,
      audioId,                // tienda 'audios' (null en un ritmo)
      ritmo: { estilo },      // sólo en pistas de ritmo (ver ME.ritmos.estilos())
      inicio,                 // compás donde parte (0 = el primero)
      modo: 'completa' | 'loop', compasesLoop, hasta,   // un loop repite compasesLoop compases hasta el compás 'hasta'
      recorte, duracion,      // segundos del audio original
      velocidad, sigue, bpmRef,   // velocidad real = velocidad × (sigue ? bpm/bpmRef : 1)
      semitonos
    }]
  }]
}
```

El pulso que cuenta el BPM es el que se marca con el pie: negra en 4/4 y 3/4, negra con punto en
6/8 y 12/8. Un compás dura `60 / bpm × pulsos` segundos (`ME.proyecto.segPorCompas`).

## API de `window.ME` (lo estable)

- `ME.proyecto.nuevo(nombre)`, `.nuevaPista(p, datos)`, `.nuevoClip(datos)`, `.segPorCompas(p)`,
  `.factor(p, clip)`, `.extension(p, clip)` → `{t0, t1, vuelta}` en segundos, `.compasesTotales(p)`.
- `ME.db.poner/sacar/borrar/todos(tienda, …)`.
- `ME.audio.guardarAudio(blob, nombre)` → `{id, buffer}`, `ME.audio.wav(buffer)` → Blob,
  `ME.audio.exportar(p)` → Blob WAV de la mezcla.
- `ME.motor.tocar(p, desdeSeg)`, `.parar()`, `.pos()`.
- `ME.ritmos.estilos()`, `.render({estilo}, p, compases)` → AudioBuffer del largo exacto.
- `ME.app.abrir(p)`, `ME.app.agregarArchivos([{nombre, blob, instrumento}])`, `ME.app.agregarRitmo(id)`.

## Motor local

`canta-prep/motor.py` sirve `estudio/` en `/estudio/` y `app/` en `/app/` (además de la raíz de
siempre), así las rutas relativas son las mismas que en GitHub Pages. `POST /api/separar?nombre=…&modelo=4|6`
con los bytes del archivo → `{job}`; el avance por `/api/progreso?job=…`; las pistas quedan en
`estudio/separados/<id>/` (fuera de git) con un `estudio.json`.
