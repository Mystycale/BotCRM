import express from 'express';
import { listBlocked, unblockIp, permaBanIp, readRecentEvents } from './ipGuard';

// ============================================================================
// Consola de seguridad — app web independiente del CRM, en su propio puerto.
// Pensada para uso LOCAL (se mapea a 127.0.0.1 en el docker-compose): sirve
// para ver los eventos de login en vivo y gestionar bloqueos de IP.
// ============================================================================

const PANEL_HTML = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Consola de Seguridad — BotCRM</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
         background: #0f172a; color: #e2e8f0; }
  header { padding: 16px 24px; border-bottom: 1px solid #1e293b; display: flex;
           align-items: center; gap: 16px; flex-wrap: wrap; background: #0b1220; }
  header h1 { font-size: 18px; margin: 0; }
  header .sub { font-size: 12px; color: #64748b; }
  .ban-form { margin-left: auto; display: flex; gap: 8px; }
  .ban-form input { background: #1e293b; border: 1px solid #334155; color: #e2e8f0;
                    border-radius: 8px; padding: 8px 10px; font-size: 13px; width: 180px; }
  button { cursor: pointer; border: none; border-radius: 8px; padding: 7px 12px;
           font-size: 12px; font-weight: 600; }
  .btn-ban { background: #ef4444; color: #fff; }
  .btn-unblock { background: #22c55e; color: #05240f; }
  .btn-ban:hover { background: #dc2626; } .btn-unblock:hover { background: #16a34a; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; padding: 16px 24px; }
  @media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }
  section h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .05em;
               color: #94a3b8; margin: 0 0 10px; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px;
          padding: 12px 14px; margin-bottom: 10px; }
  .card.inactive { opacity: .5; }
  .card .row1 { display: flex; align-items: center; gap: 10px; }
  .ip { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 15px; font-weight: 700; }
  .meta { font-size: 12px; color: #94a3b8; margin-top: 4px; }
  .card .actions { margin-top: 10px; display: flex; gap: 8px; }
  .badge { font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
           text-transform: uppercase; letter-spacing: .03em; }
  .b-banned { background: #7f1d1d; color: #fecaca; }
  .b-perm { background: #831843; color: #fbcfe8; }
  .b-cooldown { background: #701a75; color: #f5d0fe; }
  .b-inactive { background: #334155; color: #94a3b8; }
  .empty { color: #64748b; font-size: 13px; padding: 20px; text-align: center; }
  #log { background: #0b1220; border: 1px solid #1e293b; border-radius: 12px; padding: 10px;
         height: 70vh; overflow-y: auto; font-family: ui-monospace, Menlo, Consolas, monospace;
         font-size: 12px; line-height: 1.7; }
  .ev { white-space: pre-wrap; word-break: break-all; }
  .lvl { display: inline-block; width: 74px; font-weight: 700; }
  .VIEW .lvl { color: #94a3b8; } .OK .lvl { color: #22c55e; }
  .FAIL .lvl { color: #f59e0b; } .COOLDOWN .lvl { color: #d946ef; }
  .BAN .lvl { color: #ef4444; }
  .dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px; }
  .live { font-size: 11px; color: #22c55e; }
</style>
</head>
<body>
<header>
  <div>
    <h1>Consola de Seguridad</h1>
    <div class="sub">BotCRM · solo local · <span class="live">en vivo</span></div>
  </div>
  <div class="ban-form">
    <input id="banIp" placeholder="IP a bloquear (ej: 1.2.3.4)" />
    <button class="btn-ban" onclick="manualBan()">Bloquear permanente</button>
  </div>
</header>
<div class="grid">
  <section>
    <h2>IPs bloqueadas / vigiladas (<span id="count">0</span>)</h2>
    <div id="blocks"></div>
  </section>
  <section>
    <h2>Eventos de login en vivo</h2>
    <div id="log"></div>
  </section>
</div>
<script>
  function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g, function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }

  function fmtGeo(g){
    if(!g) return '';
    if(g.note) return g.note;
    return [g.city, g.region, g.country].filter(Boolean).join(', ');
  }
  function fmtUntil(ts, perm){
    if(perm) return 'permanente';
    if(!ts) return '-';
    var d = ts - Date.now();
    if(d <= 0) return 'expirado';
    var min = Math.round(d/60000);
    if(min < 60) return 'en ' + min + ' min';
    return 'en ' + Math.round(min/60) + ' h';
  }

  function renderBlocks(list){
    document.getElementById('count').textContent = list.length;
    var el = document.getElementById('blocks');
    if(!list.length){ el.innerHTML = '<div class="empty">No hay IPs bloqueadas. 🎉</div>'; return; }
    var html = '';
    for(var i=0;i<list.length;i++){
      var r = list[i];
      var badge = r.permanent ? '<span class="badge b-perm">permanente</span>'
        : r.active && r.level==='banned' ? '<span class="badge b-banned">bloqueada 24h</span>'
        : r.active && r.level==='cooldown' ? '<span class="badge b-cooldown">cooldown</span>'
        : '<span class="badge b-inactive">inactiva</span>';
      html += '<div class="card ' + (r.active?'':'inactive') + '">';
      html += '<div class="row1"><span class="ip">' + esc(r.ip) + '</span>' + badge +
              '<span class="meta">' + esc(r.countryCode||'?') + '</span></div>';
      html += '<div class="meta">' + esc(fmtGeo(r.geo)) + '</div>';
      html += '<div class="meta">Intentos: ' + r.failedAttempts + ' · vence ' + fmtUntil(r.blockedUntil, r.permanent) +
              ' · último: ' + esc((r.lastUserAgent||'').slice(0,40)) + '</div>';
      html += '<div class="actions">';
      html += '<button class="btn-unblock" onclick="unblock(\\'' + esc(r.ip) + '\\')">Desbloquear</button>';
      if(!r.permanent) html += '<button class="btn-ban" onclick="ban(\\'' + esc(r.ip) + '\\')">Bloqueo permanente</button>';
      html += '</div></div>';
    }
    el.innerHTML = html;
  }

  function renderEvents(events){
    var log = document.getElementById('log');
    var html = '';
    for(var i=events.length-1;i>=0;i--){
      var line = events[i];
      var parts = line.split('|');
      var lvl = parts.length>1 ? parts[1].trim() : '';
      html += '<div class="ev ' + esc(lvl) + '"><span class="dot"></span>' + esc(line) + '</div>';
    }
    log.innerHTML = html;
  }

  async function refresh(){
    try {
      var b = await fetch('/api/blocked').then(function(r){return r.json();});
      renderBlocks(b);
      var e = await fetch('/api/events?limit=250').then(function(r){return r.json();});
      renderEvents(e.events||[]);
    } catch(err){}
  }

  async function post(path, ip){
    await fetch(path, { method:'POST', headers:{'Content-Type':'application/json'},
                        body: JSON.stringify({ip: ip}) });
    refresh();
  }
  function unblock(ip){ post('/api/unblock', ip); }
  function ban(ip){ post('/api/ban', ip); }
  function manualBan(){
    var v = document.getElementById('banIp').value.trim();
    if(v){ post('/api/ban', v); document.getElementById('banIp').value=''; }
  }

  refresh();
  setInterval(refresh, 2000);
</script>
</body>
</html>`;

export function startSecurityPanel(): void {
  const port = Number(process.env.SECURITY_PANEL_PORT || 5000);
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  app.get('/', (_req, res) => res.type('html').send(PANEL_HTML));

  app.get('/api/blocked', (_req, res) => res.json(listBlocked()));

  app.get('/api/events', (req, res) => {
    const limit = Math.max(1, Math.min(Number(req.query.limit) || 250, 2000));
    res.json({ events: readRecentEvents(limit) });
  });

  app.post('/api/unblock', (req, res) => {
    const ip = String((req.body?.ip ?? '') as string).trim();
    if (!ip) {
      res.status(400).json({ error: 'ip requerida' });
      return;
    }
    res.json({ ok: unblockIp(ip) });
  });

  app.post('/api/ban', (req, res) => {
    const ip = String((req.body?.ip ?? '') as string).trim();
    if (!ip) {
      res.status(400).json({ error: 'ip requerida' });
      return;
    }
    permaBanIp(ip);
    res.json({ ok: true });
  });

  app.listen(port, () => {
    console.log(`Consola de seguridad en http://127.0.0.1:${port} (solo local)`);
  });
}
