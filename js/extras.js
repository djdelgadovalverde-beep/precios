/* Extras de análisis: alertas del día, historial por SKU, vistas guardadas, informe del día, comparación rápida y búsqueda (Ctrl+K). */
(function () {
  'use strict';
  var A = window.PPApp, h = A.h, api = A.api, setTab = A.setTab, selDash = A.selDash, loadData = A.loadData, savePrefs = A.savePrefs, renderAll = A.renderAll, S = A.S;
  var COL = ['#1B4A9C', '#0FA89E', '#E07A1F', '#8B5CF6', '#D63B5B', '#3E9B3E', '#B58900', '#0E86C9', '#7A4B2A', '#5B6B80', '#C026D3'];
  function money2(v) { return v == null ? '—' : '$' + Number(v).toFixed(2); }
  function ymdTxt(y) { var s = String(y); return s.slice(6, 8) + '/' + s.slice(4, 6); }
  function cerrar(el) { if (el && el.parentNode) el.parentNode.removeChild(el); }
  function overlay(titulo, sub, cuerpo, ancho) {
    var ov = h('div', { class: 'pp-ov' });
    var box = h('div', { class: 'pp-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo, style: ancho ? 'width:min(' + ancho + 'px,100%)' : '' },
      h('div', { class: 'pp-h' }, h('div', null, h('strong', null, titulo), sub ? h('span', { class: 'muted small' }, sub) : null),
        h('button', { class: 'btn ghost', type: 'button', 'aria-label': 'Cerrar', onclick: function () { cerrar(ov); } }, '✕')),
      cuerpo);
    ov.append(box);
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) cerrar(ov); });
    ov._esc = function (e) { if (e.key === 'Escape') { cerrar(ov); document.removeEventListener('keydown', ov._esc, true); e.stopPropagation(); } };
    document.addEventListener('keydown', ov._esc, true);
    document.body.append(ov);
    return ov;
  }
  function copiar(texto, btn) {
    function ok() { if (btn) { var t = btn.textContent; btn.textContent = '¡Copiado!'; setTimeout(function () { btn.textContent = t; }, 1500); } }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(ok, function () { });
    else { var ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = texto; document.body.append(ta); ta.select(); try { document.execCommand('copy'); ok(); } catch (e) { } ta.remove(); }
  }

  /* ---------- 1) Alertas del día ---------- */
  var alertaVac = { key: '', n: null };
  function alertas() {
    var d = S.data; if (!d || d.vacio) return [];
    var a = d.analisis || {}, k = d.kpis || {}, L = [];
    L.push({ n: d.vol ? d.vol.total : 0, t: 'saltos de más de 20 ctvs vs ' + (d.prevTxt || 'el relevo anterior'), tab: 'analisis' });
    L.push({ n: a.outliersTotal || 0, t: 'precios a más de $2 del promedio del SKU', tab: 'analisis' });
    if ((k.debajo || 0) + (k.encima || 0) > 0 || (a.promoDeb || []).length || (a.promoEnc || []).length) L.push({ n: (k.debajo || 0) + (k.encima || 0), t: 'precios fuera del plan promocional (' + (k.debajo || 0) + ' debajo · ' + (k.encima || 0) + ' encima)', tab: 'analisis' });
    L.push({ n: a.rangoMaloTotal || 0, t: 'precios fuera del rango válido', tab: 'analisis' });
    L.push({ n: a.novedadesTotal || 0, t: 'precios con novedad registrada', tab: 'analisis' });
    L.push({ n: alertaVac.n == null ? null : alertaVac.n, t: 'encuestas en blanco (visita sin precios)', tab: 'aud' });
    return L;
  }
  function pintarAlertas() {
    var host = document.getElementById('alertas'); if (!host) return;
    var d = S.data;
    if (!d || d.vacio) { host.hidden = true; return; }
    host.hidden = false;
    var L = alertas(), tot = L.reduce(function (s, x) { return s + (x.n || 0); }, 0), disp = d.analisis && d.analisis.dispersion && d.analisis.dispersion[0];
    var grid = h('div', { class: 'al-g' });
    L.forEach(function (x) {
      var nivel = x.n == null ? 'cargando' : x.n > 0 ? 'warn' : 'ok';
      grid.append(h('button', { class: 'al-t ' + nivel, type: 'button', onclick: function () { setTab(x.tab); window.scrollTo({ top: 0, behavior: 'smooth' }); }, title: 'Ver detalle' },
        h('span', { class: 'al-n' }, x.n == null ? '…' : Number(x.n).toLocaleString('es-EC')), h('span', { class: 'al-l' }, x.t)));
    });
    host.replaceChildren(h('div', { class: 'card-h' }, h('h2', null, 'Alertas del día'),
      h('span', { class: 'sub' }, d.fechaTxt + (d.prevTxt ? ' · comparado con ' + d.prevTxt : '') + (tot ? '' : ' · sin alertas'))), h('div', { class: 'card-b' }, grid,
      disp ? h('p', { class: 'al-d' }, 'Mayor dispersión entre subcadenas: ', h('b', null, disp.s), ' — ' + money2(disp.loV) + ' en ' + disp.lo + ' vs ' + money2(disp.hiV) + ' en ' + disp.hi + '.') : null));
    var key = JSON.stringify(selDash());
    if (alertaVac.key !== key) {
      alertaVac.key = key; alertaVac.n = null;
      api('getVacias', selDash()).then(function (r) { if (alertaVac.key === key) { alertaVac.n = r && r.ok ? r.total : 0; pintarAlertas(); } }, function () { if (alertaVac.key === key) { alertaVac.n = 0; pintarAlertas(); } });
    }
  }

  /* ---------- 2) Historial por SKU ---------- */
  function abrirHistorial(k, nombre) {
    var cuerpo = h('div', { class: 'pp-b' }, h('p', { class: 'muted' }, 'Cargando historial…'));
    var ov = overlay(nombre || k, 'Precio por día y subcadena (el más frecuente de cada día)', cuerpo, 980), dias = 60;
    function cargar() {
      cuerpo.replaceChildren(h('p', { class: 'muted' }, 'Cargando historial…'));
      api('getHistorialSku', k, dias).then(function (r) { if (!r || !r.ok) throw new Error((r && r.error) || 'Sin datos'); dibujar(r); }).catch(function (e) { cuerpo.replaceChildren(h('p', { class: 'muted' }, 'No se pudo cargar: ' + e.message)); });
    }
    function dibujar(r) {
      var subs = Object.keys(r.subs).sort(), on = {}; subs.forEach(function (s) { on[s] = true; });
      var rango = h('div', { class: 'seg', role: 'group', 'aria-label': 'Rango' });
      [30, 60, 90].forEach(function (n) { rango.append(h('button', { type: 'button', 'aria-pressed': String(n === dias), onclick: function () { dias = n; cargar(); } }, n + ' días')); });
      var leyenda = h('div', { class: 'hs-leg' }), chart = h('div', { class: 'hs-chart' }), tip = h('div', { class: 'hs-tip', hidden: true });
      function pintar() {
        leyenda.replaceChildren();
        subs.forEach(function (s, i) {
          leyenda.append(h('button', { type: 'button', class: 'hs-chip', 'aria-pressed': String(!!on[s]), onclick: function () { on[s] = !on[s]; pintar(); } }, h('i', { style: 'background:' + COL[i % COL.length] }), s));
        });
        leyenda.append(h('span', { class: 'hs-chip static' }, h('i', { class: 'dash' }), 'Plan promocional'));
        var W = 900, H = 300, m = { l: 48, r: 14, t: 12, b: 28 }, n = r.ymd.length;
        if (n < 2) { chart.replaceChildren(h('p', { class: 'muted' }, 'Hay muy pocos días con datos para dibujar el historial.')); return; }
        var vals = []; subs.forEach(function (s) { if (on[s]) r.subs[s].forEach(function (v) { if (v != null) vals.push(v); }); });
        r.plan.forEach(function (v) { if (v != null) vals.push(v); });
        if (!vals.length) { chart.replaceChildren(h('p', { class: 'muted' }, 'Activa al menos una subcadena.')); return; }
        var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals), pad = Math.max(0.05, (mx - mn) * 0.12); mn = Math.max(0, mn - pad); mx += pad;
        function X(i) { return m.l + (W - m.l - m.r) * i / (n - 1); }
        function Y(v) { return m.t + (H - m.t - m.b) * (1 - (v - mn) / (mx - mn)); }
        var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('class', 'hs-svg'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Historial de precios');
        function el(t, a) { var e = document.createElementNS(NS, t); for (var q in a) e.setAttribute(q, a[q]); svg.appendChild(e); return e; }
        for (var g = 0; g <= 4; g++) { var v = mn + (mx - mn) * g / 4, y = Y(v); el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: 'hs-grid' }); var t = el('text', { x: m.l - 8, y: y + 4, class: 'hs-ax', 'text-anchor': 'end' }); t.textContent = '$' + v.toFixed(2); }
        var paso = Math.max(1, Math.ceil(n / 8));
        for (var i = 0; i < n; i += paso) { var tx = el('text', { x: X(i), y: H - 8, class: 'hs-ax', 'text-anchor': 'middle' }); tx.textContent = ymdTxt(r.ymd[i]); }
        function ruta(arr) { var d = '', pen = false; arr.forEach(function (v, i) { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; }); return d; }
        if (r.plan.some(function (v) { return v != null; })) el('path', { d: ruta(r.plan), class: 'hs-plan' });
        subs.forEach(function (s, si) { if (!on[s]) return; var c = COL[si % COL.length]; el('path', { d: ruta(r.subs[s]), fill: 'none', stroke: c, 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
          r.subs[s].forEach(function (v, i) { if (v != null && (n <= 45 || i === n - 1)) el('circle', { cx: X(i), cy: Y(v), r: i === n - 1 ? 4 : 2.6, fill: c }); }); });
        var guia = el('line', { x1: 0, x2: 0, y1: m.t, y2: H - m.b, class: 'hs-guia', style: 'display:none' });
        var cap = el('rect', { x: 0, y: 0, width: W, height: H, fill: 'transparent' });
        cap.addEventListener('mousemove', function (e) {
          var bb = svg.getBoundingClientRect(), px = (e.clientX - bb.left) / bb.width * W, i = Math.max(0, Math.min(n - 1, Math.round((px - m.l) / (W - m.l - m.r) * (n - 1))));
          guia.setAttribute('x1', X(i)); guia.setAttribute('x2', X(i)); guia.style.display = '';
          var f = [h('b', null, r.fechas[i])];
          subs.forEach(function (s, si) { if (on[s] && r.subs[s][i] != null) f.push(h('div', null, h('i', { style: 'background:' + COL[si % COL.length] }), s + ': ' + money2(r.subs[s][i]))); });
          if (r.plan[i] != null) f.push(h('div', null, 'Plan: ' + money2(r.plan[i])));
          tip.replaceChildren.apply(tip, f); tip.hidden = false;
          var left = (X(i) / W) * bb.width, wrap = chart.getBoundingClientRect();
          tip.style.left = Math.min(left + 12, wrap.width - 170) + 'px'; tip.style.top = '8px';
        });
        cap.addEventListener('mouseleave', function () { guia.style.display = 'none'; tip.hidden = true; });
        chart.replaceChildren(svg, tip);
      }
      cuerpo.replaceChildren(h('div', { class: 'hs-top' }, h('span', { class: 'muted small' }, (r.marca ? r.marca + ' · ' : '') + r.ymd.length + ' días con datos'), rango), leyenda, chart);
      pintar();
    }
    cargar();
    return ov;
  }
  window.abrirHistorial = abrirHistorial;
  document.addEventListener('click', function (e) {
    var td = e.target.closest && e.target.closest('#mx td.sku'); if (!td || e.target.closest('button')) return;
    var row = (S.data && S.data.matriz || []).filter(function (x) { return x.s === td.getAttribute('title'); })[0];
    if (row) abrirHistorial(row.k, row.s);
  });

  /* ---------- 3) Vistas guardadas ---------- */
  var VISTAS = [];
  function datosVista() { return JSON.stringify({ marca: S.marca, rf: S.rf, hide: S.hide, verSin: S.verSin, soloDif: S.soloDif, rep: S.rep, q: S.q }); }
  function aplicarVista(d) {
    try { d = JSON.parse(d); } catch (e) { return; }
    var repCambia = JSON.stringify(d.rep || S.rep) !== JSON.stringify(S.rep);
    S.marca = d.marca || ''; if (d.rf) Object.keys(S.rf).forEach(function (q) { S.rf[q] = !!d.rf[q]; });
    S.hide = d.hide || {}; S.verSin = !!d.verSin; S.soloDif = !!d.soloDif; S.rep = d.rep || S.rep; S.q = d.q || '';
    var q = document.getElementById('skuQ'); if (q) q.value = S.q;
    savePrefs(); if (repCambia) loadData(true); else renderAll();
  }
  function barraVistas() {
    var tools = document.querySelector('#p-control .mx-tools'); if (!tools || document.getElementById('vistasBox')) return;
    var sel = h('select', { id: 'vistasSel', 'aria-label': 'Vistas guardadas', title: 'Aplica una combinación de filtros guardada' }, h('option', { value: '' }, 'Vistas guardadas'));
    var guardar = h('button', { class: 'btn', type: 'button', title: 'Guarda los filtros actuales (marca, columnas, filtros rápidos) con un nombre' }, 'Guardar vista');
    var borrar = h('button', { class: 'btn ghost', type: 'button', hidden: true, title: 'Eliminar la vista seleccionada' }, 'Eliminar');
    var informe = h('button', { class: 'btn', type: 'button', onclick: abrirInforme, title: 'Genera el resumen del día para WhatsApp o correo' }, 'Informe del día');
    var box = h('div', { id: 'vistasBox', class: 'vistas' }, sel, guardar, borrar, informe);
    tools.append(box);
    function cargarLista(sel0) {
      api('getVistas').then(function (r) {
        VISTAS = r && r.ok ? r.vistas : [];
        sel.replaceChildren(h('option', { value: '' }, 'Vistas guardadas' + (VISTAS.length ? ' (' + VISTAS.length + ')' : '')));
        VISTAS.forEach(function (v) { sel.append(h('option', { value: v.n }, v.n)); });
        if (sel0) sel.value = sel0; borrar.hidden = !sel.value;
      }, function () { });
    }
    sel.addEventListener('change', function () { var v = VISTAS.filter(function (x) { return x.n === sel.value; })[0]; borrar.hidden = !v; if (v) aplicarVista(v.d); });
    guardar.addEventListener('click', function () {
      var n = window.prompt('Nombre de la vista (por ejemplo: «CN vs HNK en MAXI y AKI»):', sel.value || ''); if (!n || !n.trim()) return;
      api('saveVista', n, datosVista()).then(function (r) { if (!r || !r.ok) throw new Error((r && r.error) || 'No se pudo guardar'); cargarLista(n.trim()); }).catch(function (e) { window.alert(e.message); });
    });
    borrar.addEventListener('click', function () {
      if (!sel.value || !window.confirm('¿Eliminar la vista «' + sel.value + '»?')) return;
      api('deleteVista', sel.value).then(function () { cargarLista(''); });
    });
    cargarLista('');
  }

  /* ---------- 4) Informe del día ---------- */
  function textoInforme() {
    var d = S.data; if (!d || d.vacio) return 'No hay datos para la selección actual.';
    var a = d.analisis || {}, k = d.kpis || {}, L = ['*Informe de precios · ' + d.fechaTxt + '*' + (d.prevTxt ? ' (comparado con ' + d.prevTxt + ')' : ''), ''];
    L.push('Cobertura: ' + (k.pdv || 0) + ' locales · ' + (k.precios || 0) + ' precios · ' + (k.skus || 0) + ' SKU.');
    if (k.pdvModa != null && k.pdv) L.push('Locales en el precio más frecuente: ' + k.pdvModa + ' de ' + k.pdv + '.');
    L.push('');
    (a.resumen || []).forEach(function (x) { L.push('• ' + x); });
    var vr = (d.vol && d.vol.rows || []).slice(0, 5);
    if (vr.length) { L.push('', '*Mayores saltos de precio:*'); vr.forEach(function (x) { L.push('• ' + (x.m ? x.m + ' ' : '') + x.s + ' — ' + x.sub + ', ' + x.pdv + ': ' + money2(x.ant) + ' → ' + money2(x.hoy)); }); }
    if (alertaVac.n) L.push('', 'Encuestas en blanco: ' + alertaVac.n + '.');
    return L.join('\n');
  }
  function abrirInforme() {
    var ta = h('textarea', { class: 'inf-t', rows: 16, 'aria-label': 'Texto del informe' }); ta.value = textoInforme();
    var bc = h('button', { class: 'btn primary', type: 'button' }, 'Copiar para WhatsApp');
    var be = h('a', { class: 'btn', target: '_blank', rel: 'noopener' }, 'Abrir en correo');
    function act() { be.href = 'mailto:?subject=' + encodeURIComponent('Informe de precios · ' + (S.data ? S.data.fechaTxt : '')) + '&body=' + encodeURIComponent(ta.value.replace(/\*/g, '')); }
    ta.addEventListener('input', act); act();
    bc.addEventListener('click', function () { copiar(ta.value, bc); });
    overlay('Informe del día', 'Edita el texto si quieres antes de enviarlo', h('div', { class: 'pp-b' }, ta, h('div', { class: 'inf-a' }, bc, be)), 720);
  }

  /* ---------- 5) Comparar con… (atajos) ---------- */
  function diasAtras(ymd, n) { var s = String(ymd), t = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8) - n)); return t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate(); }
  function chipsComparar() {
    var c = document.getElementById('ctx'); if (!c || !S.data || S.data.vacio || !S.init) return;
    var old = document.getElementById('cmpChips'); if (old) old.remove();
    var cur = Number(S.data.curDay), fe = (S.init.fechas || []).filter(function (y) { return y < cur; });
    if (!fe.length) return;
    function cerca(n) { var lim = diasAtras(cur, n), r = null; fe.forEach(function (y) { if (y <= lim && (r === null || y > r)) r = y; }); return r; }
    var opts = [['vs ayer', 0], ['vs 7 días', cerca(7)], ['vs 30 días', cerca(30)]].filter(function (o) { return o[1] !== null; });
    var box = h('span', { id: 'cmpChips', class: 'chips', style: 'margin-left:8px;display:inline-flex', role: 'group', 'aria-label': 'Comparar con' });
    opts.forEach(function (o) { box.append(h('button', { class: 'chip', type: 'button', 'aria-pressed': String((S.base || 0) === o[1]), title: o[1] ? 'Compara con el relevo del ' + ymdTxt(o[1]) : 'Compara con el relevo anterior', onclick: function () { S.base = o[1]; loadData(true); } }, o[0])); });
    c.append(box);
  }

  /* ---------- 6) Búsqueda rápida (Ctrl+K) ---------- */
  var TABS = [['control', 'Control de precios'], ['comp', 'Competencia'], ['analisis', 'Análisis del día'], ['aud', 'Auditoría'], ['skus', 'SKU y marcas'], ['ase', 'Asesores'], ['locales', 'Locales'], ['cargas', 'Cargas de datos']];
  function abrirBuscador() {
    if (document.getElementById('ppK')) return;
    var inp = h('input', { type: 'search', class: 'k-in', placeholder: 'Busca un SKU, una sección o una acción…', 'aria-label': 'Búsqueda rápida', autocomplete: 'off' }), lista = h('div', { class: 'k-l', role: 'listbox' }), sel = 0, items = [];
    var ov = overlay('Búsqueda rápida', 'Ctrl+K · ↑↓ para moverte · Enter para abrir', h('div', { class: 'pp-b' }, inp, lista), 640); ov.id = 'ppK';
    function base() {
      var a = TABS.map(function (t) { return { g: 'Ir a', t: t[1], f: function () { setTab(t[0]); } }; });
      a.push({ g: 'Acción', t: 'Informe del día', f: abrirInforme });
      a.push({ g: 'Acción', t: 'Cargar archivo', f: function () { setTab('cargas'); } });
      (S.data && S.data.matriz || []).forEach(function (x) { a.push({ g: 'Historial de SKU', t: x.s, s: x.m, f: function () { abrirHistorial(x.k, x.s); } }); });
      return a;
    }
    var todo = base();
    function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
    function pintar() {
      var q = norm(inp.value).trim(), ws = q ? q.split(/\s+/) : [];
      items = todo.filter(function (x) { var n = norm(x.t + ' ' + (x.s || '')); return ws.every(function (w) { return n.indexOf(w) >= 0; }); }).slice(0, 40);
      if (sel >= items.length) sel = 0;
      lista.replaceChildren();
      if (!items.length) lista.append(h('p', { class: 'muted', style: 'padding:12px' }, 'Sin resultados.'));
      items.forEach(function (x, i) {
        lista.append(h('button', { type: 'button', class: 'k-i', role: 'option', 'aria-selected': String(i === sel), onclick: function () { cerrar(ov); x.f(); } }, h('span', { class: 'k-g' }, x.g), h('span', { class: 'k-t' }, x.t), x.s ? h('span', { class: 'k-s' }, x.s) : null));
      });
      var a = lista.querySelector('[aria-selected="true"]'); if (a && a.scrollIntoView) a.scrollIntoView({ block: 'nearest' });
    }
    inp.addEventListener('input', function () { sel = 0; pintar(); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); pintar(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); pintar(); }
      else if (e.key === 'Enter' && items[sel]) { e.preventDefault(); var f = items[sel].f; cerrar(ov); f(); }
    });
    pintar(); setTimeout(function () { inp.focus(); }, 30);
  }
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); if (!document.getElementById('ppLogin').hidden) return; abrirBuscador(); }
  });

  /* ---------- Montaje ---------- */
  function montar() {
    var mx = document.getElementById('mx'), card = mx && mx.closest('.card');
    if (card && !document.getElementById('alertas')) { var a = h('div', { class: 'card', id: 'alertas', hidden: true }); card.parentNode.insertBefore(a, card); }
    barraVistas();
    var bar = document.querySelector('.appbar-row');
    if (bar && !document.getElementById('btnBuscar')) {
      var b = h('button', { class: 'btn on-dark', id: 'btnBuscar', type: 'button', title: 'Búsqueda rápida (Ctrl+K)', onclick: abrirBuscador }, '🔍 Buscar ', h('kbd', null, 'Ctrl K'));
      bar.insertBefore(b, document.getElementById('btnModo'));
    }
  }
  window.ppAfterRender = function () { montar(); pintarAlertas(); chipsComparar(); };
  montar();
})();
