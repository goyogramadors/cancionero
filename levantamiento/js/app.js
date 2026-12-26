/* Levantamiento · arranque, menú y exportación. */
(function (LV) {
  'use strict';
  const D = LV.datos, P = LV.plano;
  const $ = id => document.getElementById(id);

  function descargar(nombre, texto) {
    const blob = new Blob([texto], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function entregar(nombre, obj) {
    const json = JSON.stringify(obj, null, 1);
    // En el celular, ofrecer compartir (WhatsApp, Drive, correo); si no se puede, descargar.
    try {
      const archivo = new File([json], nombre, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
        await navigator.share({ files: [archivo], title: nombre });
        return;
      }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    descargar(nombre, json);
  }
  const fecha = () => new Date().toISOString().slice(0, 10);
  const menuX = $('menu-exportar');
  $('b-exportar').onclick = e => {
    e.stopPropagation();
    if (!D.estado.recintos.length) { alertaSuave('Todavía no hay piezas que exportar'); return; }
    menu.hidden = true; menuX.hidden = !menuX.hidden;
  };
  $('x-levantamiento').onclick = () => entregar(`levantamiento-${fecha()}.json`, D.exportar());
  $('x-archiblocks').onclick = () => entregar(`archiblocks-${fecha()}.json`, LV.archiblocks.convertir(D.exportar()));
  $('b-huincha').onclick = () => P.panelHuincha();

  const menu = $('menu');
  $('b-menu').onclick = e => { e.stopPropagation(); menuX.hidden = true; menu.hidden = !menu.hidden; };
  document.addEventListener('click', () => { menu.hidden = true; menuX.hidden = true; });
  $('m-ejemplo').onclick = () => { D.ejemplo(); P.cerrarPanel(); P.dibujar(); };
  $('m-importar').onclick = () => $('archivo').click();
  $('archivo').onchange = async () => {
    const f = $('archivo').files[0];
    if (!f) return;
    try { D.importar(JSON.parse(await f.text())); P.cerrarPanel(); P.dibujar(); }
    catch (e) { alertaSuave('No pude abrir ese archivo: ' + e.message); }
    $('archivo').value = '';
  };
  $('m-borrar').onclick = () => {
    if (!$('m-borrar').dataset.ok) {
      $('m-borrar').dataset.ok = 1; $('m-borrar').textContent = '¿Seguro? Toca otra vez para borrar';
      setTimeout(() => { delete $('m-borrar').dataset.ok; $('m-borrar').textContent = 'Borrar todo el levantamiento'; }, 4000);
      menu.hidden = false;
      return;
    }
    D.borrarTodo(); P.cerrarPanel(); P.dibujar();
    menu.hidden = true; delete $('m-borrar').dataset.ok; $('m-borrar').textContent = 'Borrar todo el levantamiento';
  };
  $('m-ayuda').onclick = () => $('ayuda').showModal();
  // que el clic en "borrar" no cierre el menú antes de confirmar
  menu.addEventListener('click', e => { if (e.target.id === 'm-borrar') e.stopPropagation(); });

  function alertaSuave(t) {
    const a = $('aviso-ar');
    a.textContent = t; a.hidden = false;
    clearTimeout(alertaSuave.t);
    alertaSuave.t = setTimeout(() => comprobarAR(), 4000);
  }

  // Qué decir cuando no hay realidad aumentada, según el teléfono y el navegador.
  const ua = navigator.userAgent;
  const esAndroid = /Android/i.test(ua);
  const esChrome = /Chrome\//.test(ua) && !/SamsungBrowser|EdgA|OPR|Firefox|FxiOS|DuckDuckGo|YaBrowser|MiuiBrowser|HuaweiBrowser/i.test(ua);
  const ENLACE_ARCORE = 'https://play.google.com/store/apps/details?id=com.google.ar.core';
  function motivoSinAR() {
    if (!window.isSecureContext) return 'La cámara necesita abrir esta página por https.';
    if (/iPhone|iPad/i.test(ua)) return 'En iPhone el navegador no ofrece esta realidad aumentada. Usa «Dibujar con huincha».';
    if (esAndroid && !esChrome) return 'Abre esta página en <b>Chrome</b>: este navegador no ofrece realidad aumentada. Mientras, puedes usar «Dibujar con huincha».';
    if (esAndroid) return `Esta ventana no ofrece realidad aumentada. Si la página se abrió dentro de otra app, <a href="${'intent://' + location.host + location.pathname + '#Intent;scheme=https;package=com.android.chrome;end'}" target="_top">ábrela en la app Chrome</a>. Si ya estás en Chrome:`
      + ` tu teléfono no reconoce la realidad aumentada. Instala o actualiza <a href="${ENLACE_ARCORE}" target="_blank" rel="noopener">Servicios de Google Play para RA</a> y vuelve a abrir la página. Si tu modelo no es compatible con ARCore, usa «Dibujar con huincha».`;
    return 'En el computador puedes revisar y corregir el plano. Para levantar, abre esta página en Chrome en un Android con ARCore.';
  }

  async function comprobarAR() {
    const ok = await LV.ar.soportado();
    const a = $('aviso-ar');
    $('b-ar').disabled = !ok;
    if (ok) { a.hidden = true; return; }
    a.hidden = false;
    a.innerHTML = motivoSinAR();
  }

  // Abre esta misma página en la app Chrome (no en la ventana que otra app abre por encima).
  const ABRIR_EN_CHROME = 'intent://' + location.host + location.pathname + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(location.href) + ';end';
  function ayudaCamara(motivo) {
    const pasos = esAndroid
      ? `<br>Prueba: <a href="${ABRIR_EN_CHROME}" target="_top">abrir en la app Chrome</a> (si esta página se abrió dentro de otra app) · <a href="${ENLACE_ARCORE}" target="_blank" rel="noopener">instalar o actualizar Servicios de Google Play para RA</a> · dar permiso de cámara a Chrome. Mientras, puedes usar «Dibujar con huincha».`
      : '';
    const a = $('aviso-ar');
    clearTimeout(alertaSuave.t);
    a.innerHTML = motivo + pasos; a.hidden = false;
  }

  $('b-ar').onclick = async () => {
    const b = $('b-ar'), texto = b.textContent;
    b.disabled = true; b.textContent = 'Abriendo la cámara…';
    try {
      await LV.ar.iniciar(perdida => { document.body.classList.remove('en-ar'); P.dibujar(); if (perdida) alertaSuave(perdida); });
      document.body.classList.add('en-ar');
    } catch (e) {
      const n = e && e.name;
      ayudaCamara(n === 'TimeoutError' ? 'La cámara no abrió.'
        : n === 'NotSupportedError' ? 'El teléfono no permitió abrir la realidad aumentada.'
        : n === 'NotAllowedError' || n === 'SecurityError' ? 'Chrome no tiene permiso para la cámara o la realidad aumentada en esta ventana.'
        : 'No se pudo abrir la cámara: ' + esc(e && e.message || String(e)) + '.');
    } finally {
      b.disabled = false; b.textContent = texto;
    }
  };

  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  P.dibujar();
  comprobarAR();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!localStorage.getItem('levantamiento.vioAyuda')) {
    localStorage.setItem('levantamiento.vioAyuda', '1');
    $('ayuda').showModal();
  }
})(window.LV);
