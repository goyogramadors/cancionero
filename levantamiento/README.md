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
- **No se graba video ni fotos.** Sólo se guardan los puntos: el archivo pesa unos pocos KB.

## Corregir con huincha

En el plano, tocar un lado permite escribir su medida real. El plano se ajusta por mínimos cuadrados
(`js/geometria.js`, `ajustar`): cada vértice tiende a quedarse donde lo vio la cámara (σ 5 cm), cada medida
de huincha tiende a cumplirse (σ 5 mm) y, con «enderezar esquinas», las esquinas que la cámara vio entre 75°
y 105° tienden a 90°. Las medidas de huincha se ven en negrita; las de la cámara, en gris con «≈».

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
  }],
  "supuestos": ["Baño: altura de 2.4 m, no medida"],
  "nota": "Levantamiento para dibujar, no certificado."
}
```

El traductor a Archiblocks queda para la etapa 2. La idea es traducir a su esquema de diseño
(`EsquemaDiseno`: recintos a ejes de muro, puertas y ventanas), que el generador de Archiblocks convierte en
escena, en vez de escribir la escena a mano.

## Archivos

| Archivo | Qué hace |
|---|---|
| `js/geometria.js` | áreas, ángulos, proyección al borde, ajuste por mínimos cuadrados |
| `js/datos.js` | estado en `localStorage` (`levantamiento.v1`), colocación en planta, exportar e importar |
| `js/plano.js` | el plano en SVG y los paneles de corrección |
| `js/ar.js` | la sesión WebXR: mira, marcas, muros → polígono, dibujo con WebGL mínimo |
| `js/app.js` | arranque, menú, exportación (compartir en el celular o descargar) |

## Pendiente

- Probar en el S24 y medir el error contra la huincha.
- Pegar muros compartidos entre piezas vecinas.
- Unir piezas de sesiones distintas por una puerta común.
- Traductor a Archiblocks (etapa 2) y herramienta de fachadas (ortofoto).
