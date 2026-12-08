/* Arranque: pide usuario/contraseña la primera vez y recuerda la sesión en este equipo. */
(function () {
  var ok, ready = new Promise(function (r) { ok = r; });
  window.ppReady = ready;
  var $ = function (id) { return document.getElementById(id); };
  var load = function (t) { var e = $('ppLoad'); if (!e) return; e.textContent = t || ''; e.style.display = t ? 'block' : 'none'; };
  var llamar = window.ppCall;
  window.ppCall = function (fn, args) {
    return llamar(fn, args, function (a, b) { load('Sincronizando datos ' + a + '/' + b + '…'); }).then(function (r) { load(''); return r; }, function (e) { load(''); throw e; });
  };
  /* Importar respaldo: Excel con una pestaña por hoja (PRECIOS_2026-11, PROMO, CARGAS, ...) */
  function importar(file) {
    load('Leyendo ' + file.name + '…');
    return window.loadXlsx().then(function () { return file.arrayBuffer(); }).then(function (buf) {
      var wb = window.XLSX.read(buf, { type: 'array' }), mapa = {}, n = 0;
      wb.SheetNames.forEach(function (nm) {
        if (nm === '_STAGING') return;
        var rows = window.XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, raw: true, defval: '', blankrows: false });
        rows = rows.map(function (r) { var o = r.map(function (v) { return v == null ? '' : v; }); return o; });
        if (!rows.length) return;
        mapa[nm] = rows; n += rows.length;
      });
      if (!Object.keys(mapa).length) throw new Error('El archivo no tiene hojas con datos.');
      if (!confirm('Se importarán ' + Object.keys(mapa).length + ' hojas (' + n.toLocaleString('es-EC') + ' filas) y reemplazarán las que tengan el mismo nombre. ¿Continuar?')) return null;
      load('Guardando en Supabase…');
      return window.ppImport(mapa, function (a, b) { load('Sincronizando ' + a + '/' + b + '…'); });
    }).then(function (r) { load(''); if (r != null) { alert('Respaldo importado (' + r + ' hojas). Se recargará la página.'); try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('precios.c.') === 0) localStorage.removeItem(k); }); } catch (e) { } location.reload(); } },
      function (e) { load(''); alert('No se pudo importar: ' + (e.message || e)); });
  }
  function entrar(u) {
    var bi = $('btnImportar');
    if (bi && !bi._pp) {
      bi._pp = 1; var fi = document.createElement('input'); fi.type = 'file'; fi.accept = '.xlsx'; fi.hidden = true; document.body.appendChild(fi);
      bi.addEventListener('click', function () { fi.value = ''; fi.click(); });
      fi.addEventListener('change', function () { if (fi.files[0]) importar(fi.files[0]); });
    }
    var l = $('ppLogin'); if (l) l.hidden = true;
    var s = $('btnSalir'); if (s && !s._pp) { s._pp = 1; s.addEventListener('click', function () { if (confirm('¿Cerrar la sesión en este equipo?')) { window.PPStore.logout(); location.reload(); } }); }
    ok(u);
  }
  function pedir() {
    var l = $('ppLogin'); l.hidden = false; setTimeout(function () { $('ppUser').focus(); }, 50);
    $('ppForm').addEventListener('submit', function (ev) {
      ev.preventDefault(); var b = $('ppGo'), er = $('ppErr'); er.textContent = ''; b.disabled = true; b.textContent = 'Verificando…';
      window.PPStore.login($('ppUser').value, $('ppPass').value, $('ppRec').checked).then(function (s) { entrar(s.usuario); }, function (e) {
        er.textContent = e.message || 'No se pudo ingresar.'; b.disabled = false; b.textContent = 'Ingresar'; $('ppPass').select();
      });
    });
  }
  /* Si se sube un respaldo del Sheet (pestañas PRECIOS_AAAA-MM, PROMO, ...) por "Cargar archivo", se importa en lugar de leerlo como Excel de Involves. */
  function interceptar() {
    var orig = window.leerArchivo; if (typeof orig !== 'function') return;
    window.leerArchivo = function (file) {
      return window.loadXlsx().then(function () { return file.arrayBuffer(); }).then(function (buf) {
        var nombres = window.XLSX.read(buf, { type: 'array', bookSheets: true }).SheetNames;
        if (nombres.some(function (n) { return /^PRECIOS_\d{4}-\d{2}$/.test(n); })) {
          importar(file);
          throw new Error('Es un respaldo del Google Sheet: se está importando con «Importar respaldo» (confirma el aviso).');
        }
        return orig(file);
      });
    };
  }
  document.addEventListener('DOMContentLoaded', function () {
    interceptar();
    var de = document.documentElement, bt = $('sbToggle');
    try { if (localStorage.getItem('pp.sbmin') === '1') de.classList.add('sb-min'); } catch (e) { }
    function estado() { var m = de.classList.contains('sb-min'); if (bt) { bt.setAttribute('aria-expanded', m ? 'false' : 'true'); var t = m ? 'Expandir menú' : 'Minimizar menú'; bt.title = t; bt.setAttribute('aria-label', t); } }
    estado();
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) { t.title = t.textContent.trim(); });
    if (bt) bt.addEventListener('click', function () { de.classList.toggle('sb-min'); try { localStorage.setItem('pp.sbmin', de.classList.contains('sb-min') ? '1' : '0'); } catch (e) { } estado(); });
    window.PPStore.restore().then(function (u) { if (u) entrar(u); else pedir(); }, pedir);
  });
})();
