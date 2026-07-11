// Widget de chat embebible. Se sirve como texto plano en GET /v1/widget.js.
// Vanilla JS sin dependencias. Atributos del <script>:
//   data-token     (requerido) token de la API publica
//   data-mode      "floating" (burbuja, default) | "inline" (incrustado)
//   data-container selector CSS del contenedor para modo inline; si falta,
//                  el chat se inserta justo donde esta el <script>
//   data-title     titulo del encabezado
//   data-color     color principal (hex)
//   data-height    alto del chat en modo inline (default 500px)
//   data-api       origen de la API (default: el origen del propio script)
//
// Aislamiento de estilos: el widget se monta dentro de un Shadow DOM con
// ':host{all:initial}' y colores/tipografia explicitos en cada elemento, de
// modo que el CSS de la pagina anfitriona (temas oscuros, resets globales,
// selectores agresivos) no puede volverlo ilegible, ni los estilos del widget
// afectan a la pagina. Fallback sin shadow para navegadores muy viejos.
// El montaje espera a que exista <body> (funciona con async en <head>, en
// localhost, o cargado dinamicamente). No valida dominios.
// Nota: escrito sin backticks ni ${} para poder vivir comodo en este template.

export const WIDGET_JS = `(function () {
  'use strict';
  var script = document.currentScript;
  if (!script) return;
  var TOKEN = script.getAttribute('data-token') || '';
  var TITLE = script.getAttribute('data-title') || 'Chatea con nosotros';
  var COLOR = script.getAttribute('data-color') || '#128C7E';
  var MODE = (script.getAttribute('data-mode') || 'floating').toLowerCase();
  var CONTAINER_SEL = script.getAttribute('data-container') || '';
  var HEIGHT = script.getAttribute('data-height') || '500px';
  var API = script.getAttribute('data-api') || new URL(script.src).origin;
  if (!TOKEN) { console.warn('[BotCRM widget] falta data-token'); return; }

  // Identidad persistente del visitante en este navegador.
  var visitorId = null;
  try { visitorId = localStorage.getItem('botcrm_visitor_id'); } catch (e) {}
  if (!visitorId) {
    visitorId = 'v';
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    if (window.crypto && crypto.getRandomValues) {
      var buf = new Uint8Array(24);
      crypto.getRandomValues(buf);
      for (var i = 0; i < 24; i++) visitorId += chars[buf[i] % chars.length];
    } else {
      for (var j = 0; j < 24; j++) visitorId += chars[Math.floor(Math.random() * chars.length)];
    }
    try { localStorage.setItem('botcrm_visitor_id', visitorId); } catch (e) {}
  }

  var lastId = 0;
  var open = false;
  var sending = false;
  var pollTimer = null;
  var msgs, form, input, sendBtn, panel, btn;

  var STYLES =
    ':host{all:initial;display:block}' +
    '.bcw-panel,.bcw-panel *{box-sizing:border-box;margin:0;padding:0;border:0;font:inherit;letter-spacing:normal;word-spacing:normal;text-transform:none;text-shadow:none;text-indent:0}' +
    '.bcw-btn{position:fixed;right:20px;bottom:20px;z-index:2147483000;width:56px;height:56px;border-radius:50%;border:none;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;transition:transform .15s;padding:0}' +
    '.bcw-btn:hover{transform:scale(1.06)}' +
    '.bcw-panel{position:fixed;right:20px;bottom:88px;z-index:2147483000;width:min(92vw,350px);height:min(70vh,500px);background:#ffffff;border-radius:16px;box-shadow:0 8px 40px rgba(0,0,0,.28);display:flex;flex-direction:column;overflow:hidden;' +
      'font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#1f2937;text-align:left}' +
    '.bcw-panel.bcw-inline{position:static;width:100%;max-width:none;box-shadow:0 2px 12px rgba(0,0,0,.12);border:1px solid #e5e7eb;border-radius:12px}' +
    '.bcw-head{padding:14px 16px;font-weight:600;font-size:15px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0}' +
    '.bcw-head span{color:#ffffff}' +
    '.bcw-close{background:none;border:none;color:#ffffff;font-size:18px;cursor:pointer;padding:2px 6px;line-height:1}' +
    '.bcw-msgs{flex:1;overflow-y:auto;padding:12px;background:#f1f3f5;display:flex;flex-direction:column;gap:8px}' +
    '.bcw-m{max-width:85%;padding:8px 12px;border-radius:12px;font-size:14px;line-height:1.5;white-space:pre-wrap;word-break:break-word;color:#1f2937}' +
    '.bcw-m.me{align-self:flex-end;background:#d9fdd3}' +
    '.bcw-m.them{align-self:flex-start;background:#ffffff;box-shadow:0 1px 2px rgba(0,0,0,.08)}' +
    '.bcw-typing{align-self:flex-start;font-size:12px;color:#8a949e;padding:2px 6px}' +
    '.bcw-form{display:flex;gap:8px;padding:10px;background:#ffffff;border-top:1px solid #e9ecef;flex-shrink:0}' +
    '.bcw-in{flex:1;min-width:0;border:1px solid #dee2e6;border-radius:999px;padding:9px 14px;font-size:14px;outline:none;background:#ffffff;color:#1f2937;' +
      'font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}' +
    '.bcw-in::placeholder{color:#9ca3af;opacity:1}' +
    '.bcw-in:focus{border-color:#94a3b8}' +
    '.bcw-send{border:none;border-radius:999px;color:#ffffff;padding:9px 16px;font-size:14px;font-weight:600;cursor:pointer;' +
      'font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}' +
    '.bcw-send:disabled{opacity:.5;cursor:default}' +
    '@media (pointer:coarse){.bcw-in{font-size:16px}}';

  function addMsg(text, mine) {
    var d = document.createElement('div');
    d.className = 'bcw-m ' + (mine ? 'me' : 'them');
    d.textContent = text;
    msgs.appendChild(d);
    msgs.scrollTop = msgs.scrollHeight;
  }

  var typingEl = null;
  function setTyping(on) {
    if (on && !typingEl) {
      typingEl = document.createElement('div');
      typingEl.className = 'bcw-typing';
      typingEl.textContent = 'Escribiendo...';
      msgs.appendChild(typingEl);
      msgs.scrollTop = msgs.scrollHeight;
    } else if (!on && typingEl) {
      typingEl.remove();
      typingEl = null;
    }
  }

  // El render de TODOS los mensajes (mios, del bot y del asesor humano) sale
  // del polling: garantiza orden e ids consistentes y trae las respuestas
  // manuales del asesor aunque el bot este pausado.
  function poll() {
    fetch(API + '/v1/chat/messages?visitor_id=' + visitorId + '&after_id=' + lastId, {
      headers: { Authorization: 'Bearer ' + TOKEN }
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.messages) return;
        for (var i = 0; i < data.messages.length; i++) {
          var m = data.messages[i];
          addMsg(m.text, m.from === 'visitor');
          if (m.id > lastId) lastId = m.id;
        }
      })
      .catch(function () {});
  }

  // wantPolling = intencion logica (chat abierto / inline montado). El timer
  // real ademas se pausa cuando la pestana esta oculta (visibilitychange) y
  // se reanuda con un poll inmediato al volver, para no sondear de fondo.
  var wantPolling = false;
  function resumeTimer() {
    if (wantPolling && !document.hidden && !pollTimer) {
      poll();
      pollTimer = setInterval(poll, 4000);
    }
  }
  function pauseTimer() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }
  function startPolling() { wantPolling = true; resumeTimer(); }
  function stopPolling() { wantPolling = false; pauseTimer(); }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pauseTimer();
    else resumeTimer();
  });

  function onSubmit(ev) {
    ev.preventDefault();
    var text = input.value.trim();
    if (!text || sending) return;
    sending = true;
    sendBtn.disabled = true;
    input.value = '';
    setTyping(true);
    fetch(API + '/v1/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN },
      body: JSON.stringify({ visitor_id: visitorId, message: text })
    })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function () { setTyping(false); poll(); })
      .catch(function () { setTyping(false); addMsg('No se pudo enviar el mensaje. Intenta de nuevo.', false); })
      .finally(function () { sending = false; sendBtn.disabled = false; input.focus(); });
  }

  // Crea la raiz aislada: un div anfitrion con Shadow DOM (o el propio div
  // como fallback). El CSS de la pagina no puede tocar lo que vive adentro.
  function makeRoot(parentNode, beforeNode) {
    var host = document.createElement('div');
    host.setAttribute('data-botcrm-widget', MODE);
    if (beforeNode && beforeNode.parentNode) beforeNode.parentNode.insertBefore(host, beforeNode);
    else parentNode.appendChild(host);
    var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    var style = document.createElement('style');
    style.textContent = STYLES;
    root.appendChild(style);
    return root;
  }

  function buildPanel(inline) {
    var p = document.createElement('div');
    p.className = 'bcw-panel' + (inline ? ' bcw-inline' : '');
    if (inline) p.style.height = HEIGHT;
    p.innerHTML =
      '<div class="bcw-head" style="background:' + COLOR + '"><span></span>' +
      (inline ? '' : '<button type="button" class="bcw-close" aria-label="Cerrar chat">&#10005;</button>') +
      '</div>' +
      '<div class="bcw-msgs"></div>' +
      '<form class="bcw-form"><input class="bcw-in" placeholder="Escribe tu mensaje..." maxlength="4000" />' +
      '<button type="submit" class="bcw-send" style="background:' + COLOR + '">Enviar</button></form>';
    p.querySelector('.bcw-head span').textContent = TITLE;
    return p;
  }

  function wirePanel() {
    msgs = panel.querySelector('.bcw-msgs');
    form = panel.querySelector('.bcw-form');
    input = panel.querySelector('.bcw-in');
    sendBtn = panel.querySelector('.bcw-send');
    form.addEventListener('submit', onSubmit);
  }

  function init() {
    if (MODE === 'inline') {
      // Modo incrustado: el chat vive dentro de un contenedor de la pagina.
      var container = CONTAINER_SEL ? document.querySelector(CONTAINER_SEL) : null;
      if (!container && CONTAINER_SEL) {
        console.warn('[BotCRM widget] no se encontro el contenedor "' + CONTAINER_SEL + '"; se inserta junto al <script>');
      }
      var root = container ? makeRoot(container, null) : makeRoot(document.body, script);
      panel = buildPanel(true);
      root.appendChild(panel);
      wirePanel();
      startPolling();
      return;
    }

    // Modo burbuja flotante (default).
    var rootF = makeRoot(document.body, null);

    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bcw-btn';
    btn.style.background = COLOR;
    btn.setAttribute('aria-label', 'Abrir chat');
    btn.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

    panel = buildPanel(false);
    panel.style.display = 'none';

    rootF.appendChild(btn);
    rootF.appendChild(panel);
    wirePanel();

    function toggle(show) {
      open = show;
      panel.style.display = show ? 'flex' : 'none';
      if (show) { startPolling(); setTimeout(function () { input.focus(); }, 50); }
      else stopPolling();
    }

    btn.addEventListener('click', function () { toggle(!open); });
    panel.querySelector('.bcw-close').addEventListener('click', function () { toggle(false); });
  }

  // Montaje robusto: si el script corre antes de que exista <body> (p. ej.
  // async en <head>), se espera al DOM; si el DOM ya esta listo, monta ya.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
`;
