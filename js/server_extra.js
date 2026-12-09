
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
function saveVista(datos) {
  try {
    if (typeof datos !== 'string' || datos.length > 200000) throw new Error('Vista no válida.');
    JSON.parse(datos);
    var sh = sheet_(SH_VISTA, HEAD_VISTA);
    sh.getRange(2, 1, 1, 4).setValues([['ACTUAL', datos, usuario_(), Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')]]);
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
function getVista() {
  try {
    var sh = ss_().getSheetByName(SH_VISTA);
    if (!sh || sh.getLastRow() < 2) return { ok: true, datos: null };
    var r = sh.getRange(2, 1, 1, 4).getValues()[0];
    return { ok: true, datos: String(r[1] || ''), registrado: String(r[3] || '') };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
