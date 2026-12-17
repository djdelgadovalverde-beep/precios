#!/usr/bin/env python3
"""Genera index.html (página para GitHub Pages) a partir de src/Index.html (cliente original) y js/."""
import re, sys
root = __file__.rsplit('/', 1)[0]
html = open(root + '/src/Index.html', encoding='utf-8').read()

# 1) api(): en lugar de google.script.run usa el servidor en el navegador (tras iniciar sesión)
old = re.search(r"function api\(fn\) \{.*?\n\}\n", html, re.S).group(0)
new = """function api(fn) {
  var args = Array.prototype.slice.call(arguments, 1);
  return window.ppReady.then(function () { return window.ppCall(fn, args); }).then(function (x) { if (fn.indexOf('get') !== 0) lcPurge(); return x; });
}
"""
html = html.replace(old, new, 1)


# 1b) Enlaces para las extensiones (el script principal es una función privada)
html = html.replace('function renderAll() { renderCtx(); ctlInsight(); renderMarcaSeg(); renderMxTools(); renderMatrix(); renderLegend(); renderCmpTools(); renderCmpTable(); renderWa(); renderAnalisis(); }',
  'function renderAll() { renderCtx(); ctlInsight(); renderMarcaSeg(); renderMxTools(); renderMatrix(); renderLegend(); renderCmpTools(); renderCmpTable(); renderWa(); renderAnalisis(); if (window.ppAfterRender) { try { window.ppAfterRender(); } catch (e) { console.error(e); } } }', 1)
assert 'ppAfterRender' in html
html = html.replace('function leerArchivo(file) {', 'function leerArchivo(file) { return window.ppLeer ? window.ppLeer(file, leerArchivo0) : leerArchivo0(file); }\nfunction leerArchivo0(file) {', 1)
i = html.rindex('boot();\n})();')

PPAPP_EXTRA = r'''
  /* Para el bot: por subcadena, los SKU sin precio en la selección actual y los asesores con check-in abierto en ella */
  /* El bot avisa a quién escribió (teléfono + locales): la página los oculta 30 min */
  marcarEnviado: function (tel, locales) {
    var ls = (locales || []).map(function (x) { return npdvC(x); }), ks = [];
    ((S.checkin && S.checkin.en) || []).forEach(function (x) { var e = S.ecm[x.emp]; if (e && telDigitos(e.tel) === String(tel) && (!ls.length || ls.indexOf(npdvC(x.pdv)) >= 0)) ks.push(waEnvKey(x.emp, x.pdv)); });
    var now = Date.now(); ks.forEach(function (k) { WA_ENV[k] = now; }); waEnvGuardarLocal();
    return ks.length ? api('marcarWaEnviados', JSON.stringify(ks)).then(function () { return ks.length; }) : Promise.resolve(0);
  },
  pendientesSinPrecio: function () {
    var out = []; if (!S.data || S.data.vacio) return Promise.resolve(out); var mat = S.data.matriz || [];
    function npdv(t) { return String(t || '').toUpperCase().replace(/[ÁÀÄ]/g, 'A').replace(/[ÉÈË]/g, 'E').replace(/[ÍÌÏ]/g, 'I').replace(/[ÓÒÖ]/g, 'O').replace(/[ÚÙÜ]/g, 'U').replace(/Ñ/g, 'N').replace(/[^A-Z0-9]/g, ''); }
    var ymd = S.checkin && S.checkin.dia ? Number(String(S.checkin.dia).replace(/-/g, '')) : 0;
    /* locales que YA tienen encuesta hoy: a sus asesores no se les pide levantar precios */
    return aseRefrescar().then(function () { return ymd ? api('getPdvsConEncuesta', ymd) : { ok: false }; }).then(function (r) { return r && r.ok ? r.pdvs : null; }, function () { return null; }).then(function (hechos) {
      var con = {}; (hechos || []).forEach(function (k) { con[k] = 1; });
      SUBS_ASE.forEach(function (sub) {
        var falt = faltantesDe(sub, 'control');
        var ases = asesoresDe(sub).filter(function (x) { return !hechos || !x.pdv || !con[npdv(x.pdv)]; }).map(function (x) { var e = S.ecm[x.emp] || {}, nm = String(e.nombre || '').split(' ').slice(-1)[0].toLowerCase().replace(/^./, function (m) { return m.toUpperCase(); }); return { emp: x.emp, nombre: nm, tel: telDigitos(e.tel), pdv: x.pdv || '' }; }).filter(function (a) { return a.tel; });
        out.push({ sub: sub, falt: falt.map(function (f) { return f.s; }), ningun: mat.length > 0 && mat.every(function (r) { return !r.c[sub]; }), ases: ases, filtrado: !!hechos });
      });
      return out;
    });
  }'''

html = html[:i] + 'boot();\nwindow.PPApp = { S: S, h: h, $: $, api: api, setTab: setTab, loadData: loadData, renderAll: renderAll, selDash: selDash, savePrefs: savePrefs, loadXlsx: loadXlsx,' + PPAPP_EXTRA + ' };\n})();' + html[i + len('boot();\n})();'):]
assert 'window.PPApp' in html

# 2) Estilos y pantalla de acceso
css = """<style>
#ppLogin{position:fixed;inset:0;z-index:1000;background:#0F2A5A;display:flex;align-items:center;justify-content:center;padding:16px}
#ppLogin[hidden]{display:none}
#ppLogin form{background:#fff;color:#0F1B2D;border-radius:14px;padding:28px 24px;width:100%;max-width:360px;box-shadow:0 10px 40px rgba(0,0,0,.35);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
#ppLogin h2{margin:0 0 4px;font-size:20px;color:#0F2A5A}#ppLogin p{margin:0 0 18px;font-size:13px;color:#667589}
#ppLogin label{display:block;font-size:13px;font-weight:600;margin:12px 0 4px}
#ppLogin input[type=text],#ppLogin input[type=password]{width:100%;box-sizing:border-box;padding:11px 12px;font-size:16px;border:1px solid #DCE3EC;border-radius:8px}
#ppLogin input:focus{outline:2px solid #1D6FDB;border-color:#1D6FDB}
#ppLogin .rec{display:flex;align-items:center;gap:8px;margin:14px 0 4px;font-size:14px;font-weight:400}
#ppLogin button{width:100%;margin-top:14px;padding:12px;font-size:16px;font-weight:600;color:#fff;background:#12A39A;border:0;border-radius:8px;cursor:pointer;min-height:44px}
#ppLogin button:disabled{opacity:.6;cursor:wait}
#ppLogin .err{color:#B3261E;font-size:13px;min-height:18px;margin-top:10px}
#ppLoad{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:999;background:#0F2A5A;color:#fff;padding:8px 14px;border-radius:20px;font:13px system-ui,sans-serif;display:none}
</style>
"""
login = """<div id="ppLogin" hidden>
  <div class="lado"><div><div class="lg">SG</div><h1>Precios y promociones</h1><p>Seguimiento diario de precios por cadena, plan promocional y auditoría de encuestas, en un solo lugar.</p></div><small>SGF Global · Acceso restringido</small></div>
  <div class="der"><form id="ppForm" autocomplete="on">
    <h2>Precios y promociones</h2><p>Ingresa para ver el seguimiento de precios.</p>
    <label for="ppUser">Usuario</label><input id="ppUser" name="username" type="text" autocomplete="username" autocapitalize="none" required>
    <label for="ppPass">Contraseña</label><input id="ppPass" name="password" type="password" autocomplete="current-password" required>
    <label class="rec"><input id="ppRec" type="checkbox" checked> Mantener sesión iniciada en este equipo</label>
    <button id="ppGo" type="submit">Ingresar</button>
    <div class="err" id="ppErr" role="alert"></div>
  </form></div>
</div>
<div id="ppLoad" role="status"></div>
"""
tema = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">\n<style>' + open(root + '/css/tema.css', encoding='utf-8').read() + '</style>\n'
html = html.replace('</head>', tema + css + '</head>', 1)
html = html.replace('<body>\n', '<body>\n' + login, 1)
html = html.replace('<header class="appbar">', '<header class="appbar">\n  <div class="side-brand"><div class="lg">SG</div><div class="sb-t"><b>Precios</b><span>SGF Global</span></div></div>\n  <button class="sb-toggle" id="sbToggle" type="button" aria-label="Minimizar menú" aria-expanded="true" title="Minimizar menú"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg></button>', 1)
html = html.replace('<button class="btn on-dark" id="btnCargar" type="button">Cargar archivo</button>',
  '<button class="btn on-dark" id="btnCargar" type="button">Cargar archivo</button>\n    <button class="btn on-dark" id="btnSalir" type="button" aria-label="Cerrar sesión">Salir</button>', 1)

# 3) Scripts: config, store, shim, servidor (envuelto para no chocar con el cliente) y arranque
def read(p): return open(root + '/' + p, encoding='utf-8').read()
server = read('js/server.js') + read('js/server_extra.js')
names = sorted(set(re.findall(r'^function ([A-Za-z0-9]+)\(', server, re.M)))   # públicas: sin "_" final
exp = ', '.join('%s: %s' % (n, n) for n in names)
server_wrapped = '(function () {\n' + server + '\nwindow.PPServer = { ' + exp + ' };\n})();\n'
boot = read('js/boot.js')
extras = read('js/extras.js')
scripts = '\n'.join('<script>\n%s\n</script>' % s for s in [read('js/config.js'), read('js/tablas.js'), read('js/store.js'), read('js/gas-shim.js'), server_wrapped, boot])
# los scripts van antes del script principal del cliente
idx = html.index('<script>\n', html.index('</header>'))
html = html[:idx] + scripts + '\n' + html[idx:]
# extras del cliente: después del script principal
end = html.rindex('</script>') + len('</script>')
html = html[:end] + '\n<script>\n' + extras + '\n</script>' + html[end:]
open(root + '/index.html', 'w', encoding='utf-8').write(html)
print('index.html', len(html), 'bytes; funciones públicas:', len(names))
