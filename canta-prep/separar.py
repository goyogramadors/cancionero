# -*- coding: utf-8 -*-
"""
separar.py - Separa un audio en instrumentos para Mini Estudio.

Usa Demucs, el mismo separador de Canta, pero sin juntar los instrumentos:
  --modelo 6 -> htdemucs_6s: voz, bateria, bajo, guitarra, piano y resto
  --modelo 4 -> htdemucs:    voz, bateria, bajo y resto

Deja las pistas en <out>/<id>/ como .m4a con un estudio.json que las lista.
Lo lanza el motor (motor.py, /api/separar); tambien sirve a mano:
  python separar.py --file cancion.mp3 --modelo 6 --out ..\\estudio\\separados

La salida de consola es ASCII y sigue las lineas que motor.py sabe leer:
  [n/m] Etapa ...   Cancion: titulo (id: x)   Paquete listo: ruta   ERROR: ...
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata

MODELOS = {'6': 'htdemucs_6s', '4': 'htdemucs'}
# nombre de Demucs -> (nombre en la app, instrumento de Mini Estudio, orden)
PISTAS = {
    'vocals': ('Voz', 'voz', 1),
    'drums': ('Bateria', 'bateria', 2),
    'bass': ('Bajo', 'bajo', 3),
    'guitar': ('Guitarra', 'guitarra', 4),
    'piano': ('Piano', 'piano', 5),
    'other': ('Resto', 'otro', 6),
}
NOMBRES_ES = {'Bateria': 'Batería'}


def morir(msg):
    print('ERROR: %s' % msg, flush=True)
    sys.exit(1)


def etapa(n, total, texto):
    print('[%d/%d] %s ...' % (n, total, texto), flush=True)


def slug(texto):
    t = unicodedata.normalize('NFKD', texto).encode('ascii', 'ignore').decode('ascii').lower()
    t = re.sub(r'[^a-z0-9]+', '-', t).strip('-')
    return (t or 'audio')[:50]


def ffmpeg(args, que):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-y'] + args, capture_output=True)
    if r.returncode != 0:
        cola = r.stderr.decode('utf-8', errors='replace').strip().splitlines()[-6:]
        morir('fallo ffmpeg al %s:\n%s' % (que, '\n'.join(cola)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', required=True)
    ap.add_argument('--modelo', default='6', choices=sorted(MODELOS))
    ap.add_argument('--title', default=None)
    ap.add_argument('--out', required=True)
    a = ap.parse_args()

    if shutil.which('ffmpeg') is None:
        morir('no se encontro ffmpeg en el PATH (winget install Gyan.FFmpeg).')
    if not os.path.exists(a.file):
        morir('no existe el archivo: %s' % a.file)

    titulo = a.title or os.path.splitext(os.path.basename(a.file))[0] or 'Audio'
    ident = '%s-%s' % (slug(titulo), time.strftime('%Y%m%d-%H%M%S'))
    print('Cancion: %s (id: %s)' % (titulo, ident), flush=True)
    trabajo = tempfile.mkdtemp(prefix='estudio-separar-')
    try:
        etapa(1, 3, 'Leyendo el audio')
        wav = os.path.join(trabajo, 'audio.wav')
        ffmpeg(['-i', a.file, '-vn', '-ac', '2', '-ar', '44100', wav], 'leer el audio')

        modelo = MODELOS[a.modelo]
        etapa(2, 3, 'Separando instrumentos con Demucs (tarda varios minutos)')
        env = dict(os.environ)
        env['PYTHONIOENCODING'] = 'utf-8'
        env.setdefault('TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD', '1')
        r = subprocess.run([sys.executable, '-m', 'demucs', '-n', modelo, '-o', trabajo, wav], env=env)
        if r.returncode != 0:
            morir('fallo la separacion con Demucs (codigo %d). La primera vez descarga el '
                  'modelo (~80 MB): revisa tu conexion.' % r.returncode)
        base = os.path.join(trabajo, modelo, 'audio')
        if not os.path.isdir(base):
            morir('Demucs termino pero no dejo las pistas en %s' % base)

        etapa(3, 3, 'Guardando las pistas')
        destino = os.path.join(a.out, ident)
        os.makedirs(destino, exist_ok=True)
        lista = []
        for archivo in sorted(os.listdir(base)):
            stem = os.path.splitext(archivo)[0]
            if stem not in PISTAS:
                continue
            nombre, inst, orden = PISTAS[stem]
            salida = stem + '.m4a'
            ffmpeg(['-i', os.path.join(base, archivo), '-c:a', 'aac', '-b:a', '192k',
                    os.path.join(destino, salida)], 'guardar %s' % stem)
            lista.append({'nombre': '%s · %s' % (NOMBRES_ES.get(nombre, nombre), titulo),
                          'instrumento': inst, 'archivo': salida, 'orden': orden})
        if not lista:
            morir('Demucs no entrego ninguna pista reconocible.')
        lista.sort(key=lambda x: x['orden'])
        with open(os.path.join(destino, 'estudio.json'), 'w', encoding='utf-8') as f:
            json.dump({'version': 1, 'id': ident, 'titulo': titulo, 'modelo': modelo,
                       'pistas': lista}, f, ensure_ascii=False)
        print('Paquete listo: %s' % destino, flush=True)
    finally:
        shutil.rmtree(trabajo, ignore_errors=True)


if __name__ == '__main__':
    main()
