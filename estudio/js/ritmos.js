/* ============================================================
   Mini Estudio — ritmos de batería y percusión.
   Sonidos: Versilian Community Sample Library (VCSL), CC0 1.0
   (https://github.com/sgossner/VCSL). El bombo de batería se sintetizó
   aquí mismo. Detalle en estudio/sonidos/LICENCIAS.md.
   Los patrones son propios: un patrón por instrumento, un carácter por paso.
     X = golpe fuerte   x = normal   o = suave   . = nada
   ============================================================ */
(function () {
  'use strict';
  var ME = window.ME, P = ME.proyecto;
  var BASE = 'sonidos/';

  var SONIDOS = {
    bombo: 'Bombo', caja: 'Caja', aro: 'Aro de la caja', hihat: 'Hi-hat', 'hihat-abierto': 'Hi-hat abierto', platillo: 'Platillo', ride: 'Ride',
    tom: 'Tom', 'cajon-grave': 'Cajón grave', 'cajon-agudo': 'Cajón agudo', palmas: 'Palmas', shaker: 'Shaker', pandero: 'Pandero',
    conga: 'Conga', cencerro: 'Cencerro', claves: 'Claves', bongo: 'Bongó', guiro: 'Güiro', 'bombo-leguero': 'Bombo legüero'
  };

  var ESTILOS = [
    { id: 'rock', nombre: 'Rock', compas: '4/4', bpm: 110, desc: 'El de siempre: bombo, caja en 2 y 4, hi-hat en corcheas.',
      partes: { bombo: 'X.......X.x.....', caja: '....X.......X...', hihat: 'X.x.x.x.X.x.x.x.' } },
    { id: 'pop', nombre: 'Pop movido', compas: '4/4', bpm: 100, desc: 'Hi-hat en semicorcheas y bombo con síncopa.',
      partes: { bombo: 'X.....x.X.x.....', caja: '....X.......X...', hihat: 'XoxoXoxoXoxoXoxo' } },
    { id: 'balada', nombre: 'Balada', compas: '4/4', bpm: 70, desc: 'Tranquilo, con aro en vez de caja.',
      partes: { bombo: 'X.........X.....', aro: '....X.......X...', hihat: 'x.o.x.o.x.o.x.o.' } },
    { id: 'blues', nombre: 'Blues (shuffle)', compas: '12/8', bpm: 80, desc: 'Ritmo de tresillos, el balanceo típico del blues.',
      partes: { bombo: 'X.....X.....', caja: '...X.....X..', hihat: 'X.xX.xX.xX.x' } },
    { id: 'blues-lento', nombre: 'Blues lento', compas: '12/8', bpm: 55, desc: 'Las doce corcheas marcadas, para blues lentos.',
      partes: { bombo: 'X.....X..o..', caja: '...X.....X..', ride: 'XooxooXooxoo' } },
    { id: 'rockandroll', nombre: 'Rock and roll', compas: '12/8', bpm: 150, desc: 'Shuffle rápido con bombo en cada pulso.',
      partes: { bombo: 'X..x..X..x..', caja: '...X.....X..', ride: 'X.xX.xX.xX.x' } },
    { id: 'funk', nombre: 'Funk', compas: '4/4', bpm: 95, desc: 'Bombo quebrado y golpes suaves de caja.',
      partes: { bombo: 'X..x..x...X..x..', caja: '....X..o.o..X..o', hihat: 'XoxoXoxoXoxoXoxo' } },
    { id: 'disco', nombre: 'Disco', compas: '4/4', bpm: 118, desc: 'Bombo en cada tiempo y hi-hat abierto a contratiempo.',
      partes: { bombo: 'X...X...X...X...', caja: '....X.......X...', hihat: 'x...x...x...x...', 'hihat-abierto': '..x...x...x...x.' } },
    { id: 'reggae', nombre: 'Reggae', compas: '4/4', bpm: 75, desc: '"One drop": el golpe fuerte cae en el 3.',
      partes: { bombo: '........X.......', aro: '........X.......', hihat: 'x.x.x.x.x.x.x.x.' } },
    { id: 'cumbia', nombre: 'Cumbia', compas: '4/4', bpm: 95, desc: 'Güiro, bombo y conga.',
      partes: { guiro: 'X.xxX.xxX.xxX.xx', bombo: 'X.......X.......', conga: '......X.......X.', cencerro: 'x...x...x...x...' } },
    { id: 'bossa', nombre: 'Bossa nova', compas: '4/4', bpm: 130, desc: 'Suave, con el aro marcando la clave.',
      partes: { bombo: 'X..xX..xX..xX..x', aro: 'x..x..x...x..x..', hihat: 'oooooooooooooooo' } },
    { id: 'cajon', nombre: 'Cajón acústico', compas: '4/4', bpm: 90, desc: 'Para guitarra y voz: cajón y shaker.',
      partes: { 'cajon-grave': 'X.....x.X.......', 'cajon-agudo': '....X.......X..o', shaker: 'xoxoxoxoxoxoxoxo' } },
    { id: 'cueca', nombre: 'Cueca', compas: '6/8', bpm: 115, compases: 2, desc: 'Bombo legüero, palmas y pandero: un compás de 6/8 y uno a tres.',
      partes: { 'bombo-leguero': 'X..x.xX.x.x.', palmas: 'x..x..x.x.x.', pandero: 'oxooxoxoxoxo' } },
    { id: 'tonada', nombre: 'Tonada / 6/8', compas: '6/8', bpm: 60, desc: 'Un 6/8 tranquilo.',
      partes: { bombo: 'X.....', aro: '...X..', shaker: 'xoxxox' } },
    { id: 'vals', nombre: 'Vals', compas: '3/4', bpm: 120, desc: 'Bombo en el 1, caja en el 2 y el 3.',
      partes: { bombo: 'X...........', caja: '....o...o...', hihat: 'x.o.x.o.x.o.' } },
    { id: 'palmas', nombre: 'Sólo palmas', compas: '4/4', bpm: 90, desc: 'Palmas en el 2 y el 4.',
      partes: { palmas: '....X.......X...' } }
  ];
  var FUERZA = { X: 1, x: 0.72, o: 0.42 };
  var VOLUMEN = { hihat: 0.55, 'hihat-abierto': 0.5, ride: 0.5, shaker: 0.45, pandero: 0.55, guiro: 0.5, cencerro: 0.4, platillo: 0.6, palmas: 0.8, aro: 0.8 };

  var kit = {}, cargando = {};
  function sonido(n) {
    if (kit[n]) return Promise.resolve(kit[n]);
    if (!cargando[n]) cargando[n] = fetch(BASE + n + '.wav').then(function (r) {
      if (!r.ok) throw new Error('No se encontró el sonido ' + n);
      return r.arrayBuffer();
    }).then(ME.audio.decodificar).then(function (b) { kit[n] = b; return b; });
    return cargando[n];
  }

  var cache = {};
  // Arma un AudioBuffer de exactamente 'compases' compases del proyecto, con las
  // colas de los golpes dobladas al principio para que el loop dé la vuelta limpio.
  function render(ritmo, p, compases) {
    var e = ME.ritmos.estilo(ritmo.estilo);
    if (!e) return Promise.reject(new Error('Ritmo desconocido'));
    var nC = compases || e.compases || 1, largo = nC * P.segPorCompas(p);
    var k = [e.id, p.bpm, p.compas, nC].join('|');
    if (cache[k]) return cache[k];
    var nombres = Object.keys(e.partes);
    cache[k] = Promise.all(nombres.map(sonido)).then(function () {
      var sr = 44100, O = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      var cola = 2.3, oc = new O(2, Math.ceil((largo + cola) * sr), sr);
      var vueltas = nC / (e.compases || 1);
      nombres.forEach(function (n) {
        var pat = e.partes[n], paso = largo / vueltas / pat.length;
        for (var v = 0; v < vueltas; v++) for (var i = 0; i < pat.length; i++) {
          var f = FUERZA[pat[i]];
          if (!f) continue;
          var s = oc.createBufferSource(), g = oc.createGain();
          s.buffer = kit[n];
          g.gain.value = f * (VOLUMEN[n] || 1) * 0.8;
          s.connect(g); g.connect(oc.destination);
          s.start((v * pat.length + i) * paso);
        }
      });
      return oc.startRendering();
    }).then(function (b) {
      var n = Math.round(largo * b.sampleRate), out = ME.audio.ctx().createBuffer(2, n, b.sampleRate);
      for (var c = 0; c < 2; c++) {
        var s = b.getChannelData(c), d = out.getChannelData(c);
        d.set(s.subarray(0, n));
        for (var j = n; j < s.length; j++) d[(j - n) % n] += s[j];
      }
      return out;
    });
    cache[k].catch(function () { delete cache[k]; });
    return cache[k];
  }

  ME.ritmos = {
    SONIDOS: SONIDOS,
    estilos: function () { return ESTILOS; },
    estilo: function (id) { for (var i = 0; i < ESTILOS.length; i++) if (ESTILOS[i].id === id) return ESTILOS[i]; return null; },
    render: render,
    // Escuchar un ritmo antes de elegirlo (una vuelta, o dos si es corto)
    probar: function (id, bpm) {
      var e = ME.ritmos.estilo(id), p = { bpm: bpm || e.bpm, compas: e.compas };
      return render({ estilo: id }, p, (e.compases || 1) * 2).then(function (b) {
        var c = ME.audio.ctx(), s = c.createBufferSource();
        s.buffer = b; s.connect(c.destination); s.start();
        return s;
      });
    }
  };
})();
