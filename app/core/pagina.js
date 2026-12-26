/* ============================================================
   Páginas de otras apps del mismo sitio como pestañas de Cancionero.
   SB.paginaExterna({ id, name, href, fondo }) registra una pestaña
   primaria que abre 'href' (relativo a app/, p. ej. '../estudio/')
   en un iframe a todo lo ancho y lo alto, con micrófono y MIDI.
   Para sumar otra app basta una línea en tools/<id>/<id>.js.
   ============================================================ */
(function () {
  window.SB = window.SB || {};
  SB.paginaExterna = function (o) {
    var marco = null;
    function ajustar() {
      if (!marco) return;
      marco.style.height = Math.max(420, window.innerHeight - marco.getBoundingClientRect().top) + 'px';
    }
    function mount(view) {
      document.body.classList.add('con-pagina');
      view.innerHTML = '';
      marco = document.createElement('iframe');
      marco.src = o.href;
      marco.title = o.name;
      marco.setAttribute('allow', 'microphone; midi; autoplay; fullscreen');
      marco.style.cssText = 'display:block;width:100%;border:0;background:' + (o.fondo || 'transparent');
      view.appendChild(marco);
      requestAnimationFrame(ajustar);
      window.addEventListener('resize', ajustar);
    }
    function onLeave() {
      document.body.classList.remove('con-pagina');
      window.removeEventListener('resize', ajustar);
      marco = null;   // el iframe se borra al cambiar de pestaña: cada app guarda lo suyo
    }
    SB.registry.register({ id: o.id, name: o.name, kind: 'primary', mount: mount, onLeave: onLeave });
  };
})();
