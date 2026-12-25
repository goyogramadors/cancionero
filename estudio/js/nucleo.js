/* ============================================================
   Mini Estudio — núcleo: un único global window.ME.
   Utilidades, guardado (IndexedDB) y el modelo del proyecto.
   Sin build ni dependencias. Ver estudio/CONTRATO.md.
   ============================================================ */
(function () {
  'use strict';
  var ME = window.ME = window.ME || {};

  /* ---------- utilidades ---------- */
  ME.util = {
    id: function (p) { return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); },
    lim: function (v, a, b) { return Math.max(a, Math.min(b, v)); },
    $: function (s, r) { return (r || document).querySelector(s); },
    $$: function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); },
    esc: function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); },
    seg: function (s) {   // 75.3 -> "1:15"
      s = Math.max(0, s || 0); var m = Math.floor(s / 60), r = Math.floor(s % 60);
      return m + ':' + (r < 10 ? '0' : '') + r;
    },
    copia: function (o) { return JSON.parse(JSON.stringify(o)); }
  };

  /* ---------- ajustes chicos en localStorage (prefijo me_) ---------- */
  ME.store = {
    get: function (k, d) { try { var v = localStorage.getItem('me_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('me_' + k, JSON.stringify(v)); } catch (e) {} }
  };

  /* ---------- IndexedDB: proyectos y audios ----------
     Base "mini-estudio" del mismo origen que Cancionero y Piano Master
     (goyogramadors.github.io), así otra app podrá leerla después.
     - proyectos: { id, nombre, ..., actualizado }  (ver ME.proyecto.nuevo)
     - audios:    { id, blob, nombre, creado }        (el audio original, sin procesar) */
  var dbP = null;
  function db() {
    if (dbP) return dbP;
    dbP = new Promise(function (res, rej) {
      var r = indexedDB.open('mini-estudio', 1);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains('proyectos')) d.createObjectStore('proyectos', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('audios')) d.createObjectStore('audios', { keyPath: 'id' });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbP;
  }
  function op(tienda, modo, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction(tienda, modo), st = tx.objectStore(tienda), q = fn(st), out;
        if (q) q.onsuccess = function () { out = q.result; };
        tx.oncomplete = function () { res(out); };
        tx.onerror = tx.onabort = function () { rej(tx.error); };
      });
    });
  }
  ME.db = {
    poner: function (t, v) { return op(t, 'readwrite', function (s) { return s.put(v); }); },
    sacar: function (t, id) { return op(t, 'readonly', function (s) { return s.get(id); }); },
    borrar: function (t, id) { return op(t, 'readwrite', function (s) { return s.delete(id); }); },
    todos: function (t) { return op(t, 'readonly', function (s) { return s.getAll(); }); }
  };

  /* ---------- modelo del proyecto ----------
     Tiempos de la línea de tiempo en COMPASES (número con decimales) para que
     todo siga cuadrado al cambiar el tempo. Las duraciones de audio en segundos. */
  var COLORES = ['#e4572e', '#2e86ab', '#3bb273', '#e1a100', '#8e5bd6', '#d6457a', '#4aa3a2', '#7a6c5d'];
  // pulsos: golpes que se cuentan por compás (el tempo cuenta esos golpes; en 6/8 y 12/8 el pulso es la negra con punto)
  ME.COMPASES = { '4/4': { pulsos: 4, sub: 4 }, '3/4': { pulsos: 3, sub: 4 }, '6/8': { pulsos: 2, sub: 3 }, '12/8': { pulsos: 4, sub: 3 } };

  ME.proyecto = {
    nuevo: function (nombre) {
      return { formato: 'mini-estudio/1', id: ME.util.id('p'), nombre: nombre || 'Mi canción', bpm: 90, compas: '4/4', largo: 16, pistas: [], creado: Date.now(), actualizado: Date.now() };
    },
    nuevaPista: function (p, datos) {
      var t = Object.assign({ id: ME.util.id('t'), nombre: 'Pista', tipo: 'audio', instrumento: 'voz', color: COLORES[p.pistas.length % COLORES.length], vol: 0.8, pan: 0, mute: false, solo: false,
        fx: { limpiar: 0, comp: 0, brillo: 0, reverb: 0 }, clips: [] }, datos || {});
      p.pistas.push(t); return t;
    },
    // Un tramo de audio en la línea de tiempo.
    //   inicio: compás donde empieza (0 = el primero)
    //   modo 'completa': suena una vez entera.  modo 'loop': se repite 'compasesLoop' compases hasta 'hasta'.
    //   recorte: segundos que se saltan del audio original al comienzo.
    //   velocidad: 1 = normal. sigue: si es true, además se ajusta al tempo del proyecto (bpm / bpmRef).
    nuevoClip: function (datos) {
      return Object.assign({ id: ME.util.id('c'), audioId: null, inicio: 0, modo: 'completa', compasesLoop: 2, hasta: 8, recorte: 0, duracion: 0, velocidad: 1, sigue: false, bpmRef: 90, semitonos: 0, nombre: '' }, datos || {});
    },
    segPorCompas: function (p) { var c = ME.COMPASES[p.compas] || ME.COMPASES['4/4']; return 60 / p.bpm * c.pulsos; },
    // velocidad real con que suena un tramo (2 = el doble de rápido)
    factor: function (p, clip) {
      var f = clip.velocidad * (clip.sigue && clip.bpmRef ? p.bpm / clip.bpmRef : 1);
      return Math.round(f * 1000) / 1000;
    },
    // Dónde y cuánto suena un tramo, en segundos de la canción.
    extension: function (p, clip) {
      var spb = ME.proyecto.segPorCompas(p), t0 = clip.inicio * spb, f = ME.proyecto.factor(p, clip);
      if (clip.modo === 'loop') {
        var lar = clip.compasesLoop * spb;
        return { t0: t0, t1: Math.max(t0 + lar, clip.hasta * spb), vuelta: lar };
      }
      return { t0: t0, t1: t0 + Math.max(0, clip.duracion - clip.recorte) / f, vuelta: 0 };
    },
    // Largo de la canción en compases: lo que dure el tramo más largo, mínimo 'largo'.
    compasesTotales: function (p) {
      var spb = ME.proyecto.segPorCompas(p), m = p.largo || 8;
      p.pistas.forEach(function (t) { t.clips.forEach(function (c) { m = Math.max(m, Math.ceil(ME.proyecto.extension(p, c).t1 / spb - 1e-6)); }); });
      return m;
    }
  };

  /* ---------- avisos ---------- */
  ME.aviso = function (txt, ms) {
    var el = document.getElementById('aviso');
    if (!el) return;
    el.textContent = txt; el.hidden = false;
    clearTimeout(ME.aviso._t);
    if (ms !== 0) ME.aviso._t = setTimeout(function () { el.hidden = true; }, ms || 3500);
  };
})();
