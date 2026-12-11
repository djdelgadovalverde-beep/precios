
// ---------- Historial por SKU y vistas guardadas ----------
var SH_VISTAS = 'VISTAS', HEAD_VISTAS = ['Nombre', 'Datos', 'Usuario', 'Registrado'];
/** Precio por día y subcadena (moda) de un SKU, últimos `dias` días con datos. */
function getHistorialSku(skuKey, dias) {
  try {
    skuKey = normalizeSku_(skuKey); dias = Math.max(7, Math.min(180, Number(dias) || 60));
    var meses = listMonths_().slice(-4), porDia = {}, fechas = {};
    meses.forEach(function (mes) {
      readMes_(mes).forEach(function (r) {
        if (r[5] !== skuKey || r[3] === SUB_EXC || r[3] === 'no vigente') return;
        var k = r[0] + '|' + r[3];
        (porDia[k] = porDia[k] || []).push(r[7]); fechas[r[0]] = 1;
      });
    });
    var ys = Object.keys(fechas).map(Number).sort(function (a, b) { return a - b; });
    ys = ys.slice(-dias);
    var subs = {}, out = {};
    Object.keys(porDia).forEach(function (k) { subs[k.split('|')[1]] = 1; });
    Object.keys(subs).forEach(function (s) {
      out[s] = ys.map(function (y) { var m = porDia[y + '|' + s] ? modaOf_(porDia[y + '|' + s], null) : null; return m ? m.v : null; });
    });
    var plan = ys.map(function () { return null; }), pr = readPromo_();
    pr.forEach(function (p) { if (p[1] === skuKey) { var i = ys.indexOf(p[0]); if (i >= 0) plan[i] = p[2]; } });
    return { ok: true, k: skuKey, nombre: nombreSku_(skuKey), marca: marcaDe_(skuKey), ymd: ys, subs: out, plan: plan, fechas: ys.map(fmtYmd_) };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}
function getVistas() {
  try {
    var sh = ss_().getSheetByName(SH_VISTAS), out = [];
    if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) { if (String(r[0])) out.push({ n: String(r[0]), d: String(r[1]) }); });
    return { ok: true, vistas: out };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
function saveVista(nombre, datos) {
  try {
    nombre = String(nombre || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!nombre) throw new Error('Escribe un nombre para la vista.');
    var sh = sheet_(SH_VISTAS, HEAD_VISTAS), last = sh.getLastRow(), rows = last > 1 ? sh.getRange(2, 1, last - 1, 4).getValues() : [], hit = -1;
    for (var i = 0; i < rows.length; i++) if (String(rows[i][0]).toLowerCase() === nombre.toLowerCase()) hit = i;
    var fila = [nombre, String(datos || ''), usuario_(), Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')];
    if (hit >= 0) sh.getRange(hit + 2, 1, 1, 4).setValues([fila]); else sh.getRange(last + 1, 1, 1, 4).setValues([fila]);
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
function deleteVista(nombre) {
  try {
    var sh = ss_().getSheetByName(SH_VISTAS); if (!sh || sh.getLastRow() < 2) return { ok: true };
    var rows = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().filter(function (r) { return String(r[0]).toLowerCase() !== String(nombre).toLowerCase(); });
    var n = sh.getLastRow() - 1;
    sh.getRange(2, 1, n, 4).clearContent();
    if (rows.length) sh.getRange(2, 1, rows.length, 4).setValues(rows);
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

// ---------- Check-in guardado en la base (se reemplaza en cada carga) ----------
var SH_CHECKIN = 'CHECKIN', HEAD_CHECKIN = ['Clave', 'Datos', 'Usuario', 'Registrado'];
function saveCheckin(datos) {
  try {
    if (typeof datos !== 'string' || datos.length > 3000000) throw new Error('Check-in no válido.');
    var sh = sheet_(SH_CHECKIN, HEAD_CHECKIN), last = sh.getLastRow();
    var fila = ['ACTUAL', datos, usuario_(), Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')];
    if (last > 1) sh.getRange(2, 1, 1, 4).setValues([fila]); else sh.getRange(2, 1, 1, 4).setValues([fila]);
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
function getCheckin() {
  try {
    var sh = ss_().getSheetByName(SH_CHECKIN);
    if (!sh || sh.getLastRow() < 2) return { ok: true, datos: null };
    var r = sh.getRange(2, 1, 1, 4).getValues()[0];
    return { ok: true, datos: String(r[1] || ''), registrado: String(r[3] || '') };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}


// ---------- Vista compartida (preferencias de la página: réplicas, grupos y columnas visibles, colores, rango). Una sola fila; la leen todos los navegadores y el bot ----------
var SH_VISTA = 'VISTA', HEAD_VISTA = ['Clave', 'Datos', 'Usuario', 'Registrado'];
function saveVistaCompartida(datos) {
  try {
    if (typeof datos !== 'string' || datos.length > 200000) throw new Error('Vista no válida.');
    JSON.parse(datos);
    var sh = sheet_(SH_VISTA, HEAD_VISTA);
    sh.getRange(2, 1, 1, 4).setValues([['ACTUAL', datos, usuario_(), Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')]]);
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
function getVistaCompartida() {
  try {
    var sh = ss_().getSheetByName(SH_VISTA);
    if (!sh || sh.getLastRow() < 2) return { ok: true, datos: null };
    var r = sh.getRange(2, 1, 1, 4).getValues()[0];
    return { ok: true, datos: String(r[1] || ''), registrado: String(r[3] || '') };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}


// ---------- Check-in por día (para «Ingreso y jornada»): una fila por día con todas las visitas de ese día ----------
// Cada visita: [empleado, regional, ciudad, punto de venta, red, entrada (seg. del día), salida (seg. del día), 1 si el sistema cerró el check-out]
var SH_CHKDIAS = 'CHECKIN_DIAS', HEAD_CHKDIAS = ['Fecha', 'Datos', 'Usuario', 'Registrado'];
function saveCheckinDias(datos) {
  try {
    if (typeof datos !== 'string' || datos.length > 8000000) throw new Error('Check-in no válido.');
    var filas = JSON.parse(datos);
    if (!Array.isArray(filas)) throw new Error('Check-in no válido.');
    var porDia = {};
    filas.forEach(function (r) {
      if (!Array.isArray(r) || !/^\d{4}-\d{2}-\d{2}$/.test(String(r[0]))) return;
      (porDia[r[0]] = porDia[r[0]] || []).push(r.slice(1, 9));
    });
    var dias = Object.keys(porDia);
    if (!dias.length) throw new Error('El informe no trae visitas con fecha.');
    return withLock_(function () {
      var sh = sheet_(SH_CHKDIAS, HEAD_CHKDIAS), last = sh.getLastRow(), tabla = {};
      if (last > 1) sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (f) { if (f[0]) tabla[String(f[0])] = f; });
      var ahora = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'), nuevos = 0, actualizados = 0, iguales = 0;
      dias.forEach(function (d) {
        var ant = tabla[d], antN = 0;
        if (ant) { try { antN = JSON.parse(String(ant[1])).length; } catch (e) { antN = 0; } }
        if (ant && porDia[d].length < antN) { iguales++; return; }   // ya hay un informe más completo de ese día
        if (ant) actualizados++; else nuevos++;
        tabla[d] = [d, JSON.stringify(porDia[d]), usuario_(), ahora];
      });
      var orden = Object.keys(tabla).sort();
      sh.getRange(2, 1, orden.length, 4).setValues(orden.map(function (k) { return tabla[k]; }));
      return { ok: true, dias: dias.length, nuevos: nuevos, actualizados: actualizados, conservados: iguales, visitas: filas.length };
    });
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
function getCheckinDias() {
  try {
    var sh = ss_().getSheetByName(SH_CHKDIAS);
    if (!sh || sh.getLastRow() < 2) return { ok: true, filas: [], registrado: '' };
    var filas = [], reg = '';
    sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(function (f) {
      var arr; try { arr = JSON.parse(String(f[1])); } catch (e) { return; }
      arr.forEach(function (r) { filas.push([String(f[0])].concat(r)); });
      if (String(f[3]) > reg) reg = String(f[3]);
    });
    return { ok: true, filas: filas, registrado: reg };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
function borrarCheckinDias() {
  try {
    return withLock_(function () {
      var sh = ss_().getSheetByName(SH_CHKDIAS);
      if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 4).clearContent();
      return { ok: true };
    });
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

/** Locales (PDV normalizados) que ya tienen alguna encuesta ese día (precios cargados o encuesta en blanco real; no cuenta la marca automática del check-in). */
function getPdvsConEncuesta(ymd) {
  try {
    var y = Number(ymd); if (!(y > 0)) return { ok: true, pdvs: [] };
    var tiene = {}, mk = Math.floor(y / 100);
    listMonths_().forEach(function (m) {
      if (m.key !== mk) return;
      readMesRaw_(m).forEach(function (r) { if (r[0] === y && r[2]) tiene[normPdv_(r[2])] = 1; });
    });
    var vsh = sheet_(SH_VAC, HEAD_VAC), last = vsh.getLastRow();
    if (last > 1) vsh.getRange(2, 1, last - 1, HEAD_VAC.length).getValues().forEach(function (r) {
      if (String(r[0]).indexOf('CHK|') === 0) return;
      if (Number(r[2]) * 10000 + Number(r[3]) * 100 + Number(r[4]) === y && r[7]) tiene[normPdv_(r[7])] = 1;
    });
    return { ok: true, pdvs: Object.keys(tiene) };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}


// ---------- WhatsApp enviados a asesores (página y bot comparten esta lista; se ocultan 30 min) ----------
var SH_WAENV = 'WA_ENVIADOS', HEAD_WAENV = ['Clave', 'Marca (ms)', 'Usuario'];
function getWaEnviados() {
  try {
    var sh = ss_().getSheetByName(SH_WAENV), env = {}, lim = Date.now() - 3 * 3600000;
    if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) { var t = Number(r[1]); if (r[0] && t > lim) env[String(r[0])] = t; });
    return { ok: true, env: env };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
function marcarWaEnviados(claves) {
  try {
    var arr = JSON.parse(String(claves || '[]')); if (!Array.isArray(arr) || !arr.length) return { ok: true };
    return withLock_(function () {
      var sh = sheet_(SH_WAENV, HEAD_WAENV), last = sh.getLastRow(), tabla = {}, ahora = Date.now(), lim = ahora - 3 * 3600000;
      if (last > 1) sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r) { var t = Number(r[1]); if (r[0] && t > lim) tabla[String(r[0])] = t; });
      arr.slice(0, 500).forEach(function (k) { if (typeof k === 'string' && k.length < 200) tabla[k] = ahora; });
      var ks = Object.keys(tabla), u = usuario_();
      if (last > 1) sh.getRange(2, 1, last - 1, 3).clearContent();
      sh.getRange(2, 1, ks.length, 3).setValues(ks.map(function (k) { return [k, tabla[k], u]; }));
      return { ok: true };
    });
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
