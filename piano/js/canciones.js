/* Canciones incluidas (melodías de dominio público, arregladas para principiantes) y las importadas. */
{
  const PM = window.PM;
  PM.cancionDeTexto = def => {
    const q = 60 / def.bpm, notas = [];
    for (const h of ['R', 'L']) {
      let b = 0;
      for (const tk of (def[h] || '').split(/\s+/)) {
        if (!tk || tk === '|') continue;
        const [n, d] = tk.split(':'), dur = d ? parseFloat(d) : 1;
        if (n !== 'R') n.split('+').forEach(x => notas.push({ m: PM.musica.nota(x), t: b * q, d: dur * q * .94, h }));
        b += dur;
      }
    }
    notas.sort((a, b) => a.t - b.t || a.m - b.m);
    return { id: def.id, titulo: def.titulo, autor: def.autor || '', nivel: def.nivel, bpm: def.bpm, compas: def.compas || 4, anacrusa: def.anacrusa || 0, notas };
  };
  const D = [
    { id: 'cinco-dedos', titulo: 'Cinco dedos', autor: 'Ejercicio', nivel: 1, bpm: 80,
      R: 'C4 D4 E4 F4 | G4 F4 E4 D4 | C4 E4 D4 F4 | E4 G4 F4 D4 | C4:2 E4:2 | C4:4' },
    { id: 'martinillo', titulo: 'Martinillo', autor: 'Tradicional francesa', nivel: 1, bpm: 100,
      R: 'C4 D4 E4 C4 | C4 D4 E4 C4 | E4 F4 G4:2 | E4 F4 G4:2 | G4:.5 A4:.5 G4:.5 F4:.5 E4 C4 | G4:.5 A4:.5 G4:.5 F4:.5 E4 C4 | C4 G3 C4:2 | C4 G3 C4:2',
      L: 'C3:4 | C3:4 | C3:4 | C3:4 | C3:4 | C3:4 | C3 G2 C3:2 | C3 G2 C3:2' },
    { id: 'corderito', titulo: 'María tenía un corderito', autor: 'Tradicional', nivel: 1, bpm: 104,
      R: 'E4 D4 C4 D4 | E4 E4 E4:2 | D4 D4 D4:2 | E4 G4 G4:2 | E4 D4 C4 D4 | E4 E4 E4 E4 | D4 D4 E4 D4 | C4:4',
      L: 'C3:4 | C3:4 | G2:4 | C3:4 | C3:4 | C3:4 | G2:4 | C3:4' },
    { id: 'estrellita', titulo: 'Estrellita', autor: 'Tradicional francesa', nivel: 1, bpm: 96,
      R: 'C4 C4 G4 G4 | A4 A4 G4:2 | F4 F4 E4 E4 | D4 D4 C4:2 | G4 G4 F4 F4 | E4 E4 D4:2 | G4 G4 F4 F4 | E4 E4 D4:2 | C4 C4 G4 G4 | A4 A4 G4:2 | F4 F4 E4 E4 | D4 D4 C4:2',
      L: 'C3:4 | F3:2 C3:2 | F3:2 C3:2 | G2:2 C3:2 | C3:2 F3:2 | C3:2 G2:2 | C3:2 F3:2 | C3:2 G2:2 | C3:4 | F3:2 C3:2 | F3:2 C3:2 | G2:2 C3:2' },
    { id: 'alegria', titulo: 'Oda a la Alegría', autor: 'Ludwig van Beethoven', nivel: 2, bpm: 108,
      R: 'E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4:1.5 D4:.5 D4:2 | E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4:1.5 C4:.5 C4:2 | D4 D4 E4 C4 | D4 E4:.5 F4:.5 E4 C4 | D4 E4:.5 F4:.5 E4 D4 | C4 D4 G3:2 | E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4:1.5 C4:.5 C4:2',
      L: 'C3+G3:4 | G2+D3:4 | C3+G3:4 | G2+D3:4 | C3+G3:4 | G2+D3:4 | C3+G3:4 | G2:2 C3:2 | G2:2 C3:2 | G2:2 C3:2 | G2:2 C3:2 | D3:2 G2:2 | C3+G3:4 | G2+D3:4 | C3+G3:4 | G2:2 C3:2' },
    { id: 'cascabeles', titulo: 'Cascabeles', autor: 'James Lord Pierpont', nivel: 2, bpm: 126,
      R: 'E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:.5 | E4:4 | F4 F4 F4:1.5 F4:.5 | F4 E4 E4 E4:.5 E4:.5 | E4 D4 D4 E4 | D4:2 G4:2 | E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:.5 | E4:4 | F4 F4 F4:1.5 F4:.5 | F4 E4 E4 E4:.5 E4:.5 | G4 G4 F4 D4 | C4:4',
      L: 'C3:2 G3:2 | C3:2 G3:2 | C3:2 G3:2 | C3:2 G3:2 | F3:2 A3:2 | C3:2 G3:2 | D3:2 F#3:2 | G2:4 | C3:2 G3:2 | C3:2 G3:2 | C3:2 G3:2 | C3:2 G3:2 | F3:2 A3:2 | C3:2 G3:2 | G2:2 G3:2 | C3:4' },
    { id: 'cumple', titulo: 'Cumpleaños feliz', autor: 'Tradicional', nivel: 2, bpm: 100, compas: 3, anacrusa: 1,
      R: 'G4:.75 G4:.25 | A4 G4 C5 | B4:2 G4:.75 G4:.25 | A4 G4 D5 | C5:2 G4:.75 G4:.25 | G5 E5 C5 | B4 A4 F5:.75 F5:.25 | E5 C5 D5 | C5:3',
      L: 'R:1 | C3:3 | G2:3 | G2:3 | C3:3 | C3:3 | F3:3 | C3:2 G2:1 | C3:3' },
    { id: 'minueto', titulo: 'Minueto en Sol (inicio)', autor: 'Christian Petzold', nivel: 3, bpm: 112, compas: 3,
      R: 'D5 G4:.5 A4:.5 B4:.5 C5:.5 | D5 G4 G4 | E5 C5:.5 D5:.5 E5:.5 F#5:.5 | G5 G4 G4 | C5 D5:.5 C5:.5 B4:.5 A4:.5 | B4 C5:.5 B4:.5 A4:.5 G4:.5 | F#4 G4:.5 A4:.5 B4:.5 G4:.5 | A4:3 | D5 G4:.5 A4:.5 B4:.5 C5:.5 | D5 G4 G4 | E5 C5:.5 D5:.5 E5:.5 F#5:.5 | G5 G4 G4 | C5 D5:.5 C5:.5 B4:.5 A4:.5 | B4 C5:.5 B4:.5 A4:.5 G4:.5 | A4 B4:.5 A4:.5 G4:.5 F#4:.5 | G4:3',
      L: 'G3:2 A3 | B3:3 | C4:3 | B3:3 | A3:3 | G3:3 | D4 B3 G3 | D4 D3:.5 C4:.5 B3:.5 A3:.5 | B3:2 A3 | G3 B3 G3 | C4:3 | B3 C4:.5 B3:.5 A3:.5 G3:.5 | A3:2 F#3 | G3:2 B3 | C4 D4 D3 | G3:2 G2' },
    { id: 'elisa', titulo: 'Para Elisa (inicio)', autor: 'Ludwig van Beethoven', nivel: 3, bpm: 66, compas: 1.5, anacrusa: 1,
      R: 'E5:.5 D#5:.5 | E5:.5 D#5:.5 E5:.5 | B4:.5 D5:.5 C5:.5 | A4:1.5 | C4:.5 E4:.5 A4:.5 | B4:1.5 | E4:.5 G#4:.5 B4:.5 | C5:1.5 | E4:.5 E5:.5 D#5:.5 | E5:.5 D#5:.5 E5:.5 | B4:.5 D5:.5 C5:.5 | A4:1.5 | C4:.5 E4:.5 A4:.5 | B4:1.5 | E4:.5 C5:.5 B4:.5 | A4:3',
      L: 'R:4 | A2:.5 E3:.5 A3:.5 | R:1.5 | E2:.5 E3:.5 G#3:.5 | R:1.5 | A2:.5 E3:.5 A3:.5 | R:4.5 | A2:.5 E3:.5 A3:.5 | R:1.5 | E2:.5 E3:.5 G#3:.5 | R:1.5 | A2:.5 E3:.5 A3:2' },
  ];
  PM.incluidas = D.map(PM.cancionDeTexto);
  // Importadas: notas compactas [m,t,d,mano]
  PM.importadas = PM.store.get('importadas', []).map(c => ({ ...c, notas: c.notas.map(([m, t, d, h]) => ({ m, t, d, h: h ? 'L' : 'R' })) }));
  const guardar = () => PM.store.set('importadas', PM.importadas.map(c => ({ ...c, notas: c.notas.map(n => [n.m, n.t, n.d, n.h === 'L' ? 1 : 0]) })));
  PM.agregarImportada = c => { PM.importadas.unshift(c); return guardar(); };
  PM.borrarImportada = id => { const i = PM.importadas.findIndex(c => c.id === id), c = PM.importadas[i]; if (i >= 0) PM.importadas.splice(i, 1); guardar(); return () => { PM.importadas.splice(i, 0, c); guardar(); }; };
  PM.buscarCancion = id => PM.incluidas.concat(PM.importadas).find(c => c.id === id);
}
