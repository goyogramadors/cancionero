/* ============================================================
   Mini Estudio — de dónde sale el audio además del micrófono:
   - Las canciones ya preparadas para Canta (voz y música separadas),
     en ../app/canta-media/ del mismo repo.
   - El motor local de Cancionero (canta-prep/motor.py), que separa con
     Demucs en 4 o 6 instrumentos (voz, batería, bajo, guitarra, piano, otros).
   ============================================================ */
(function () {
  'use strict';
  var ME = window.ME;
  var CANTA = '../app/canta-media/';
  var PUERTO = 8765;

  var F = ME.fuentes = {};

  F.cantaLista = function () {
    return fetch(CANTA + 'index.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('No encontré las canciones de Canta.');
      return r.json();
    });
  };
  // Trae la voz y la música de una canción de Canta → [{nombre, blob, instrumento}]
  F.cantaPaquete = function (id) {
    var base = CANTA + encodeURIComponent(id) + '/';
    return fetch(base + 'canta.json').then(function (r) { if (!r.ok) throw new Error('No encontré esa canción.'); return r.json(); }).then(function (pk) {
      var f = pk.files || { vocals: 'vocals.m4a', music: 'music.m4a' };
      return Promise.all([
        fetch(base + f.music).then(function (r) { return r.blob(); }),
        fetch(base + f.vocals).then(function (r) { return r.blob(); })
      ]).then(function (b) {
        return { titulo: pk.title, partes: [
          { nombre: 'Música · ' + pk.title, blob: b[0], instrumento: 'otro' },
          { nombre: 'Voz original · ' + pk.title, blob: b[1], instrumento: 'voz', mute: true }
        ] };
      });
    });
  };

  /* ---------- motor local ---------- */
  var base = null;
  function probar(pref) {
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 2000);
    return fetch(pref + 'api/estado', { cache: 'no-store', signal: ctl.signal }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return j && j.motor === 'canta-motor' ? j : null; }, function () { return null; })
      .finally(function () { clearTimeout(t); });
  }
  // El motor sirve Mini Estudio en http://127.0.0.1:8765/estudio/ ; ahí la API queda en ../api/
  F.motor = function () {
    var local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!local) return Promise.resolve(null);
    return probar('../').then(function (e) {
      if (e) { base = '../'; return e; }
      var pref = 'http://127.0.0.1:' + PUERTO + '/';
      return probar(pref).then(function (e2) { base = e2 ? pref : null; return e2; });
    });
  };
  F.urlMotor = 'http://localhost:' + PUERTO + '/estudio/';

  // Sube un archivo y separa. alAvance({pct, etapa}). Devuelve [{nombre, blob, instrumento}]
  F.separar = function (file, modelo, alAvance) {
    if (base == null) return Promise.reject(new Error('El motor no está corriendo.'));
    var url = base + 'api/separar?nombre=' + encodeURIComponent(file.name) + '&modelo=' + encodeURIComponent(modelo);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || ('Motor ' + r.status)); return j.job; }); })
      .then(function (job) {
        return new Promise(function (res, rej) {
          (function mirar() {
            fetch(base + 'api/progreso?job=' + job, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (t) {
              if (alAvance) alAvance(t);
              if (t.estado === 'listo') res(t.id);
              else if (t.estado === 'error') rej(new Error(t.error || 'Falló la separación.'));
              else setTimeout(mirar, 1500);
            }, function () { setTimeout(mirar, 3000); });
          })();
        });
      })
      .then(function (id) {
        var dir = base + 'estudio/separados/' + encodeURIComponent(id) + '/';
        return fetch(dir + 'estudio.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (info) {
          return Promise.all(info.pistas.map(function (s) {
            return fetch(dir + encodeURIComponent(s.archivo)).then(function (r) { return r.blob(); })
              .then(function (b) { return { nombre: s.nombre, blob: b, instrumento: s.instrumento }; });
          }));
        });
      });
  };
})();
