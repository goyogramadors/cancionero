# Levantamiento

Levantamiento arquitectónico con la cámara del celular (Samsung S24 u otro Android con ARCore), sin LiDAR.
Sale una planta esquemática con medidas, que se exporta en JSON para que Archiblocks dibuje el modelo 3D.

App aparte dentro del repo, como `piano/` y `estudio/`: JavaScript puro, sin build, global `window.LV`.

- **En vivo (cuando se publique):** https://goyogramadors.github.io/cancionero/levantamiento/
- Necesita **https** y **Chrome en Android con ARCore**. En el computador se abre igual, pero sólo para
  revisar y corregir el plano (menú ⋯ → «Cargar un ejemplo»).

## Cómo mide

ARCore combina la cámara con el acelerómetro y el giroscopio, así que el teléfono ya conoce la escala en
metros (error típico de pocos centímetros por pieza). La app usa WebXR en Chrome: *hit test* para saber
dónde cae en el mundo real el punto que apuntas.

También funciona **sin cámara** («Dibujar con huincha»): la pieza se arma con el largo de cada lado y
el giro en cada esquina. Sirve en teléfonos sin ARCore, en iPhone y en el computador.

**Se marca por muros, no por esquinas.** Por cada muro se marcan dos puntos donde se vea: al pie del muro
(en el piso) o sobre el muro mismo, por encima de los muebles. Cada esquina sale de cruzar un muro con el
siguiente, así que no importa que esté tapada por un mueble. Un punto sobre una superficie horizontal que no
está a la altura del piso (una mesa) se rechaza.

Además:

- **Altura:** se apunta al muro justo bajo la línea del cielo.
- **Puertas y ventanas:** dos puntos, uno por borde; se pegan al muro más cercano. Antepecho y alto parten
  con valores típicos (puerta 0/2,00 m; ventana 0,90/1,10 m) y se corrigen en el plano.
- **Varias piezas en la misma sesión** quedan bien ubicadas entre sí. Sesiones distintas tienen marcos
  distintos y se dibujan una al lado de la otra.
- **Muebles** (dos esquinas opuestas), **cotas** (dos extremos) y **notas** (un punto; el texto se
  escribe en el plano). También se agregan en el plano: muebles típicos (WC, mesa, cama, clóset…) con
  su medida habitual, que se arrastran y giran.
- Si la sesión termina sola (Atrás, bloqueo de pantalla), la pieza en curso se cierra y guarda si tiene
  3 muros o más. «Deshacer» después de «Cerrar pieza» la reabre.
- **Escuadra** (encendida de partida): si el segundo punto de un muro deja el muro a menos de 8° de quedar
  paralelo o perpendicular al anterior (o al último de la pieza anterior), se endereza solo; la línea se pone
  verde. Se apaga con el botón Escuadra.
- **Guía de esquina:** en la mira se dibujan las tres aristas de la esquina: la vertical (piso a cielo), la del
  muro que vienes marcando (gruesa) y la perpendicular del muro siguiente (fina). Las líneas se dibujan con
  triángulos, con grosor fijo en pantalla (WebGL en Android sólo dibuja líneas de 1 píxel).
- **Miniatura del plano** en la capa de la cámara: piezas cerradas (verde), la pieza en curso (amarillo), vanos,
  muebles, la mira y la cámara con hacia dónde mira, más una escala de 1 m. Se agranda tocándola.
- Los modos (Muros, Altura, Puerta…) se eligen en un menú plegado; **Marcar** es un botón redondo grande,
  separado del resto.
- Si no hay impacto (piso liso, junto al muro), la mira se prolonga hasta el plano del piso (mira amarilla).
- **No se graba video ni fotos.** Sólo se guardan los puntos: el archivo pesa unos pocos KB.

## Corregir con huincha

En el plano, tocar un lado permite escribir su medida real. El plano se ajusta por mínimos cuadrados
(`js/geometria.js`, `ajustar`): cada vértice tiende a quedarse donde lo vio la cámara (σ 5 cm), cada medida
de huincha tiende a cumplirse (σ 5 mm) y, con «enderezar esquinas», las esquinas que la cámara vio entre 75°
y 105° tienden a 90°. Las medidas de huincha se ven en negrita; las de la cámara, en gris con «≈». Una **cota de esquina a
esquina** (por ejemplo una diagonal) con medida de huincha también entra al ajuste. Si las medidas no se
pueden cumplir todas, el lado queda en rojo con «!» y la pieza lo avisa. Un valor sobre 20 m se rechaza
(probablemente centímetros) y uno que difiere más de 25 % de lo medido pide confirmación.

## Formato `levantamiento.json` (versión 1)

```jsonc
{
  "formato": "levantamiento", "version": 1, "unidad": "m",
  "ejes": "planta: x a la derecha, y hacia arriba; vértices antihorarios; la arista i va del vértice i al i+1",
  "recintos": [{
    "id": "r…", "nombre": "Living", "sesion": 1,
    "altura": 2.43, "altura_origen": "camara | huincha | supuesto",
    "angulos_rectos": true, "area": 15.12,
    "vertices": [[0, 0], [4.2, 0], [4.2, 3.6], [0, 3.6]],
    "aristas": [{ "desde": 0, "hasta": 1, "largo": 4.2, "largo_camara": 4.15, "largo_huincha": 4.2 }],
    "rectangulo": { "x": 0, "y": 0, "ancho": 4.2, "fondo": 3.6 },   // sólo si es casi rectangular y alineado
    "vanos": [{ "tipo": "puerta", "arista": 0, "desde": 0.35, "ancho": 0.9, "antepecho": 0, "alto": 2.0,
                "inicio": [0.35, 0], "fin": [1.25, 0] }]
    "notas": [{ "texto": "Enchufe doble", "punto": [4.1, 1.8] }],
    "cotas": [{ "desde": [0, 0], "hasta": [4.2, 3.6], "largo": 5.53, "largo_huincha": 5.53, "vertices": [0, 2], "texto": "diagonal" }],
    "elementos": [{ "tipo": "sofa", "nombre": "Sofá", "centro": [2.1, 3.1], "ancho": 2.0, "fondo": 0.9, "giro": 0, "esquinas": [[1.1, 2.65], …] }]
  }],
  "supuestos": ["Baño: altura de 2.4 m, no medida"],
  "nota": "Levantamiento para dibujar, no certificado."
}
```

## Exportar a Archiblocks

«Exportar → Para Archiblocks» escribe una **escena directa** de Archiblocks (formato versión 28), que se
abre con «Abrir modelo (.json)». Sigue la guía de la sesión Archiblocks Automodelador (26-12-2026, leída
del código de `crearcodex/projectbook`), que recomendó la escena directa y no `EsquemaDiseno` (ese esquema
rechaza recintos existentes chicos y sólo admite rectángulos). En `js/archiblocks.js`:

- `rooms` y `slabs` con el polígono de cada pieza (cara interior);
- `walls` por su eje: dos lados enfrentados de piezas distintas, separados hasta 75 cm, son un tabique
  en la línea media con el espesor medido (mínimo 8 cm); lo demás es muro exterior de 15 cm (supuesto),
  corrido medio espesor hacia afuera, con las esquinas unidas;
- `openings` con `t` = centro del vano a lo largo del muro; una puerta vista desde dos piezas va una vez;
- `phase: 'existente'` en todo.

Muebles, notas y cotas no tienen pieza en Archiblocks todavía: quedan en el levantamiento completo.

## Archivos

| Archivo | Qué hace |
|---|---|
| `js/geometria.js` | áreas, ángulos, proyección al borde, ajuste por mínimos cuadrados |
| `js/datos.js` | estado en `localStorage` (`levantamiento.v1`), colocación en planta, exportar e importar |
| `js/plano.js` | el plano en SVG y los paneles de corrección |
| `js/ar.js` | la sesión WebXR: mira, marcas, muros → polígono, dibujo con WebGL mínimo |
| `js/archiblocks.js` | traductor a escena de Archiblocks v28 |
| `js/app.js` | arranque, menú, avisos según el teléfono, exportación (compartir o descargar) |
| `sw.js` | abre sin señal (sube `CACHE` al cambiar archivos) |

## Pendiente

- Probar en el S24 y medir el error contra la huincha.
- Unir piezas de sesiones distintas (y las hechas con huincha) moviéndolas o pegándolas a un muro.
- Zoom y desplazamiento en el plano para casas grandes.
- Muros cortos (menos de 25 cm) y retranqueos paralelos.
- Validar la exportación con el lector real de Archiblocks (enviada a la sesión Archiblocks Automodelador).
- Herramienta de fachadas (ortofoto).
