/**
 * ARCHIVO ÚNICO: Code.gs (lógica de negocio + acceso a datos). Pega junto con Index.html.
 * Seguimiento diario de precios y promociones por cadena — Google Apps Script
 *
 * Almacenamiento (hoja SS_ID):
 *   PRECIOS_AAAA-MM  una hoja por mes (evita leer cientos de miles de filas en cada consulta)
 *   PROMO            plan promocional (fecha + SKU + precio)
 *   CARGAS           historial de cargas
 *   COMPETENCIA      grupos de SKU que se comparan (se crea sola; puedes editarla)
 * Lecturas: caché comprimida por mes (CacheService) que se invalida al guardar datos.
 */
var SS_ID = '180EhspfTu513yo7ZxZpKNDrxg1K6t8INQrSd7bn_Nuc';
var SH_PROMO = 'PROMO', SH_CARGAS = 'CARGAS', SH_STAGE = '_STAGING', SH_COMP = 'COMPETENCIA', PREFIX_MES = 'PRECIOS_';
var HEAD_PRECIOS = ['Key', 'Fecha', 'Año', 'MesNum', 'Mes', 'Dia', 'Cadena', 'PDV', 'Sub', 'Marca', 'Sku', 'SkuKey', 'Precio', 'Fotos', 'IdEncuesta', 'Novedad'];
var HEAD_PROMO = ['Key', 'Fecha', 'Año', 'MesNum', 'Mes', 'Dia', 'SkuKey', 'Precio'];
var HEAD_CARGAS = ['Fecha de carga', 'Tipo', 'Archivo', 'Filas leídas', 'Nuevas', 'Actualizadas', 'Desde', 'Hasta', 'Usuario'];
var SH_MARCAS = 'MARCAS_SKU', HEAD_MARCAS = ['SKU', 'Marca'];
var SH_NOM = 'NOMBRES_SKU', HEAD_NOM = ['SKU', 'Nombre'];
var SH_MAN = 'PRECIOS_MANUALES', HEAD_MAN = ['Fecha', 'Sub', 'SKU', 'Precio', 'Usuario', 'Registrado', 'Tipo', 'Foto'], SUB_ESC = 'TITAN';
var SH_ECM = 'ECM', HEAD_ECM = ['ECM', 'NOMBRE', 'TELEFONO', 'SUPERVISOR'];
var SH_ND = 'NO_DISPONIBLE', HEAD_ND = ['Sub', 'SKU', 'Usuario', 'Registrado'];
var SH_EMP = 'ENCUESTAS_EMP', HEAD_EMP = ['IdEncuesta', 'Fecha', 'Empleado'];
var SH_COR = 'PRECIOS_CORREGIDOS', HEAD_COR = ['IdEncuesta', 'SkuKey', 'PrecioNuevo', 'PrecioOriginal', 'Usuario', 'Registrado'];
var SUB_EXC = 'EXCLUIDO';
var SH_LOC = 'LOCALES', HEAD_LOC = ['Cadena', 'PDV', 'Sub', 'Usuario', 'Registrado'];
var SH_VAC = 'ENCUESTAS_VACIAS';
var HEAD_VAC = ['Key', 'Fecha', 'Año', 'MesNum', 'Dia', 'IdEncuesta', 'Cadena', 'PDV', 'Sub', 'Empleado', 'Hora'];
var TEXT_COLS_VAC = [1, 2, 6, 7, 8, 9, 10, 11];
var HEAD_STAGE = ['Tipo', 'Ymd', 'Id', 'Cadena', 'PDV', 'SkuKey', 'Precio', 'Fotos', 'Novedad'];
var TEXT_COLS_PRECIOS = [1, 2, 5, 7, 8, 9, 10, 11, 12, 14, 15, 16];   // columnas guardadas como texto
var TEXT_COLS_PROMO = [1, 2, 5, 7];
var TEXT_COLS_CARGAS = [1, 2, 3, 7, 8, 9];
var MAX_LOTE = 4000;
var MAX_MESES = 6;            // máximo de meses leídos por consulta
var CACHE_TTL = 21600;        // 6 h
var CACHE_CHUNK = 90000;      // < 100 KB por clave

// ---------- Utilidades ----------
function ss_() { return SpreadsheetApp.openById(SS_ID); }
function sheet_(name, header) {
  var ss = ss_(), sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold').setBackground('#0F2A5A').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
  }
  return sh;
}
function setTextFormat_(sh, row, n, cols) {
  if (n <= 0) return;
  cols.forEach(function (c) { sh.getRange(row, c, n, 1).setNumberFormat('@'); });
}
function ensureRows_(sh, needLastRow) {
  if (sh.getMaxRows() < needLastRow) sh.insertRowsAfter(sh.getMaxRows(), needLastRow - sh.getMaxRows() + 200);
}
function ymdToIso_(ymd) { var p = ymdParts_(ymd); return p.y + '-' + ('0' + p.m).slice(-2) + '-' + ('0' + p.d).slice(-2); }
function usuario_() { try { return Session.getActiveUser().getEmail() || ''; } catch (e) { return ''; } }
function txt_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  return v == null ? '' : String(v);
}
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}
function monthName_(y, m) { return PREFIX_MES + y + '-' + ('0' + m).slice(-2); }
function listMonths_() {
  return ss_().getSheets().map(function (s) { return s.getName().match(/^PRECIOS_(\d{4})-(\d{2})$/); })
    .filter(function (m) { return !!m; })
    .map(function (m) { return { y: Number(m[1]), m: Number(m[2]), name: m[0], key: Number(m[1]) * 100 + Number(m[2]) }; })
    .sort(function (a, b) { return a.key - b.key; });
}

// ---------- Caché comprimida ----------
function dataVer_() { return PropertiesService.getScriptProperties().getProperty('DATA_VER') || '0'; }
function bumpVer_() { PropertiesService.getScriptProperties().setProperty('DATA_VER', String(new Date().getTime())); }
function cacheGet_(name) {
  try {
    var cache = CacheService.getScriptCache(), base = 'p:' + dataVer_() + ':' + name;
    var n = Number(cache.get(base + ':n') || 0);
    if (!n) return null;
    var keys = []; for (var i = 0; i < n; i++) keys.push(base + ':' + i);
    var got = cache.getAll(keys), parts = [];
    for (var j = 0; j < n; j++) { if (got[keys[j]] == null) return null; parts.push(got[keys[j]]); }
    var bytes = Utilities.base64Decode(parts.join(''));
    var json = Utilities.ungzip(Utilities.newBlob(bytes, 'application/x-gzip', 'd.gz')).getDataAsString();
    return JSON.parse(json);
  } catch (e) { return null; }
}
function cachePut_(name, obj) {
  try {
    var cache = CacheService.getScriptCache(), base = 'p:' + dataVer_() + ':' + name;
    var gz = Utilities.gzip(Utilities.newBlob(JSON.stringify(obj), 'application/octet-stream', 'd.json'));
    var b64 = Utilities.base64Encode(gz.getBytes()), map = {}, n = 0;
    for (var i = 0; i < b64.length; i += CACHE_CHUNK) { map[base + ':' + n] = b64.substr(i, CACHE_CHUNK); n++; }
    map[base + ':n'] = String(n);
    cache.putAll(map, CACHE_TTL);
  } catch (e) { /* si no cabe en caché se lee de la hoja en la próxima consulta */ }
}

// ---------- Lectura ----------
/** Filas de un mes: [ymd, cadena, pdv, sub, marca, skuKey, sku, precio, fotos, id, novedad] */
function readMes_(mes) {
  return aplicarNombres_(aplicarLoc_(aplicarCorr_(readMesRaw_(mes))));
}
/** Nombres de SKU cambiados a mano: { skuKey: nombre }. */
function readNombres_() {
  var sh = ss_().getSheetByName(SH_NOM), out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    var k = normalizeSku_(r[0]), n = String(r[1] == null ? '' : r[1]).replace(/\s+/g, ' ').trim();
    if (k && n) out[k] = n;
  });
  return out;
}
function aplicarNombres_(rows) {
  var m = readNombres_(), any = false, k;
  for (k in m) { any = true; break; }
  if (!any) return rows;
  for (var i = 0; i < rows.length; i++) { var n = m[rows[i][5]]; if (n) rows[i][6] = n; }
  return rows;
}
/** Reclasificación de locales: "cadena|pdv" (como vienen en la encuesta) -> subcadena corregida. */
function readLoc_() {
  var sh = ss_().getSheetByName(SH_LOC), m = {};
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(function (r) {
    if (String(r[1]) !== '' && String(r[2]) !== '') m[String(r[0]) + '|' + String(r[1])] = String(r[2]);
  });
  return m;
}
function aplicarLoc_(rows) {
  var m = readLoc_(), any = false, k;
  for (k in m) { any = true; break; }
  if (!any) return rows;
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var n = m[rows[i][1] + '|' + rows[i][2]];
    if (n === SUB_EXC) continue;
    if (n) rows[i][3] = n;
    out.push(rows[i]);
  }
  return out;
}
/** Locales conocidos (de todos los meses) con su subcadena automática y la corregida, si la hay. */
function getLocales() {
  try {
    var ov = readLoc_(), mapa = {};
    listMonths_().forEach(function (mes) {
      readMesRaw_(mes).forEach(function (r) {
        var k = r[1] + '|' + r[2], x = mapa[k];
        if (!x) x = mapa[k] = { cad: String(r[1]), pdv: String(r[2]), auto: classifySub_(r[1], r[2]), n: 0, ult: 0, ids: {} };
        if (!x.ids[r[9]]) { x.ids[r[9]] = 1; x.n++; }
        if (r[0] > x.ult) x.ult = r[0];
      });
    });
    readVaciasRows_().rows.forEach(function (r) {   // fila de vacías: [ymd, id, cadena, pdv, sub, emp, hora]
      var k = r[2] + '|' + r[3];
      if (!mapa[k]) mapa[k] = { cad: String(r[2]), pdv: String(r[3]), auto: classifySub_(r[2], r[3]), n: 0, ult: r[0], ids: {} };
      else if (r[0] > mapa[k].ult && !mapa[k].n) mapa[k].ult = r[0];
    });
    Object.keys(ov).forEach(function (k) {
      if (!mapa[k]) { var p = k.split('|'); mapa[k] = { cad: p[0], pdv: p.slice(1).join('|'), auto: classifySub_(p[0], p.slice(1).join('|')), n: 0, ult: 0, ids: {} }; }
    });
    var lista = Object.keys(mapa).map(function (k) {
      var x = mapa[k], sub = ov[k] || x.auto;
      return { cad: x.cad, pdv: x.pdv, auto: x.auto, sub: sub, exc: sub === SUB_EXC ? 1 : 0, cor: ov[k] ? 1 : 0, n: x.n, ult: x.ult ? fmtYmd_(x.ult) : '' };
    }).sort(function (a, b) { return (a.sub < b.sub ? -1 : a.sub > b.sub ? 1 : a.pdv < b.pdv ? -1 : 1); });
    return { ok: true, locales: lista, subs: SUBS_REALES, grupos: GRUPO_DE_SUB };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}
/** Cambia la subcadena (y con ella la cadena) de uno o varios locales. sub vacío = volver a la automática; 'EXCLUIDO' = no contar. */
function saveLocalesLote(items, sub) {
  try {
    sub = String(sub || '').trim();
    if (sub && sub !== SUB_EXC && SUBS_REALES.indexOf(sub) < 0) throw new Error('Subcadena no válida: ' + sub);
    if (!items || !items.length) throw new Error('No hay locales para cambiar.');
    withLock_(function () {
      var sh = sheet_(SH_LOC, HEAD_LOC), last = sh.getLastRow(), rows = last > 1 ? sh.getRange(2, 1, last - 1, 5).getValues() : [], idx = {};
      rows.forEach(function (r, i) { idx[String(r[0]) + '|' + String(r[1])] = i; });
      var borrar = {}, cuando = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'), user = usuario_();
      items.forEach(function (it) {
        var cad = String(it[0] == null ? '' : it[0]), pdv = String(it[1] == null ? '' : it[1]); if (!pdv) return;
        var k = cad + '|' + pdv, v = sub === classifySub_(cad, pdv) ? '' : sub;
        if (!v) { if (k in idx) borrar[idx[k]] = 1; return; }
        var fila = [cad, pdv, v, user, cuando];
        if (k in idx) { rows[idx[k]] = fila; delete borrar[idx[k]]; } else { idx[k] = rows.length; rows.push(fila); }
      });
      rows = rows.filter(function (r, i) { return !borrar[i]; });
      if (last > 1) sh.getRange(2, 1, last - 1, 5).clearContent();
      if (rows.length) { ensureRows_(sh, rows.length + 1); setTextFormat_(sh, 2, rows.length, [1, 2, 3, 5]); sh.getRange(2, 1, rows.length, 5).setValues(rows); }
      bumpVer_();
    });
    return { ok: true, n: items.length };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}
function saveLocal(cad, pdv, sub) { return saveLocalesLote([[cad, pdv]], sub); }
/** Correcciones de precio por encuesta + SKU: id|skuKey -> precio nuevo. */
function readCorr_() {
  var sh = ss_().getSheetByName(SH_COR), m = {};
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(function (r) {
    var p = Number(r[2]); if (r[0] !== '' && r[2] !== '' && p >= 0) m[String(r[0]) + '|' + String(r[1])] = p;
  });
  return m;
}
function aplicarCorr_(rows) {
  var m = readCorr_(), any = false, k;
  for (k in m) { any = true; break; }
  if (!any) return rows;
  for (var i = 0; i < rows.length; i++) {
    var p = m[rows[i][9] + '|' + rows[i][5]];
    if (p !== undefined) { rows[i][7] = p; rows[i][11] = 1; }
  }
  return rows;
}
/** Corrige (o quita, con precio vacío) el precio de un SKU en una encuesta. Sobrevive a nuevas cargas del Excel. */
function saveCorreccion(id, skuKey, precio, original) {
  try {
    id = String(id || '').trim(); skuKey = String(skuKey || '').trim();
    if (!id || !skuKey) throw new Error('Falta la encuesta o el SKU.');
    var v = precio === '' || precio == null ? null : Number(String(precio).replace(',', '.'));
    if (v !== null && !(v === 0 || (v >= 1 && v <= 59))) throw new Error('El precio debe ser 0 (sin precio) o estar entre $1.00 y $59.00.');
    withLock_(function () {
      var sh = sheet_(SH_COR, HEAD_COR), last = sh.getLastRow(), rows = last > 1 ? sh.getRange(2, 1, last - 1, 6).getValues() : [], hit = -1;
      for (var i = 0; i < rows.length; i++) if (String(rows[i][0]) === id && String(rows[i][1]) === skuKey) { hit = i; break; }
      if (v === null) { if (hit >= 0) rows.splice(hit, 1); }
      else {
        var fila = [id, skuKey, v === 0 ? 0 : Math.round(v * 100) / 100, hit >= 0 ? rows[hit][3] : Number(original) || '', usuario_(), Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')];
        if (hit >= 0) rows[hit] = fila; else rows.push(fila);
      }
      if (last > 1) sh.getRange(2, 1, last - 1, 6).clearContent();
      if (rows.length) { ensureRows_(sh, rows.length + 1); setTextFormat_(sh, 2, rows.length, [1, 2, 6]); sh.getRange(2, 1, rows.length, 6).setValues(rows); }
      bumpVer_();
    });
    return { ok: true };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}
function readMesRaw_(mes) {
  var c = cacheGet_(mes.name);
  if (c) return c;
  var sh = ss_().getSheetByName(mes.name), out = [];
  if (sh && sh.getLastRow() > 1) {
    var v = sh.getRange(2, 1, sh.getLastRow() - 1, HEAD_PRECIOS.length).getValues();
    for (var i = 0; i < v.length; i++) {
      var r = v[i], y = Number(r[2]), m = Number(r[3]), d = Number(r[5]);
      if (!y || !m || !d) continue;
      out.push([y * 10000 + m * 100 + d, r[6], r[7], r[8], r[9], String(r[11]), r[10], Number(r[12]), r[13], String(r[14]), r[15]]);
    }
  }
  cachePut_(mes.name, out);
  return out;
}
/** Meses seleccionados + el mes anterior (para "relevo anterior"). */
function mesesNecesarios_(f) {
  var all = listMonths_(), sel = all.filter(function (x) {
    return (!f.anios.length || f.anios.indexOf(x.y) >= 0) && (!f.meses.length || f.meses.indexOf(x.m) >= 0);
  });
  if (!sel.length) return { sel: [], need: [] };
  if (sel.length > MAX_MESES) throw new Error('Selecciona como máximo ' + MAX_MESES + ' meses a la vez (hay ' + sel.length + ').');
  var need = sel.slice(), first = all.indexOf(sel[0]);
  if (first > 0) need.unshift(all[first - 1]);
  if (f.base) {   // día de comparación elegido: puede estar en otro mes
    var bk = Math.floor(f.base / 100);
    if (!need.some(function (x) { return x.key === bk; })) {
      var bm = all.filter(function (x) { return x.key === bk; })[0];
      if (bm) { need.push(bm); need.sort(function (a2, b2) { return a2.key - b2.key; }); }
    }
  }
  return { sel: sel, need: need };
}
function readPromo_() {
  var sh = ss_().getSheetByName(SH_PROMO);
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, HEAD_PROMO.length).getValues(), out = [];
  for (var i = 0; i < v.length; i++) {
    var r = v[i], y = Number(r[2]), m = Number(r[3]), d = Number(r[5]);
    if (!y || !m || !d) continue;
    out.push([y * 10000 + m * 100 + d, String(r[6]), Number(r[7])]);
  }
  return out;
}
/** Segmentos de comparación CN vs. competencia. La hoja se crea sola; si tiene el formato anterior, se reemplaza por el nuevo. */
function readCompetencia_() {
  var sh = ss_().getSheetByName(SH_COMP);
  var ok = sh && sh.getLastRow() >= 1 && String(sh.getRange(1, 3, 1, 1).getValues()[0][0]) === HEAD_COMP[2];
  if (!ok) {
    withLock_(function () {
      sh = ss_().getSheetByName(SH_COMP);
      if (sh && String(sh.getRange(1, 3, 1, 1).getValues()[0][0]) === HEAD_COMP[2]) return;
      if (!sh) sh = sheet_(SH_COMP, HEAD_COMP);
      else sh.getRange(1, 1, Math.max(sh.getLastRow(), 2), 8).clearContent();
      sh.getRange(1, 1, 1, HEAD_COMP.length).setValues([HEAD_COMP]).setFontWeight('bold').setBackground('#0F2A5A').setFontColor('#FFFFFF');
      sh.getRange(2, 1, COMP_DEFAULT.length, HEAD_COMP.length).setValues(COMP_DEFAULT);
      sh.getRange(1, 5, 1, 1).setValues([['Cómo editar']]).setFontWeight('bold');
      sh.getRange(2, 5, 1, 1).setValues([['Los SKU con el mismo nombre de Grupo se comparan entre sí (mismo ml, envase y pack). Escribe el SKU igual que en el Excel. Las marcas de CN son las nuestras; Heineken, Amstel, Sol, Biela y Prima son competencia. Además, la app crea sola un grupo «Formato» por cada ml + envase + pack que tenga CN y competencia. Puedes agregar filas o cambiar el Orden.']]);
    });
  }
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, HEAD_COMP.length).getValues();
}
/** Guarda los segmentos de comparación editados en la página. grupos: [{nombre, skus:[{k, o}]}] */
function saveCompetencia(grupos) {
  try {
    if (!Array.isArray(grupos)) throw new Error('Formato inválido.');
    if (grupos.length > 80) throw new Error('Máximo 80 grupos.');
    var rows = [], nombres = {}, usados = {};
    grupos.forEach(function (g) {
      var nombre = String((g && g.nombre) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!nombre) return;
      var lk = nombre.toLowerCase();
      if (nombres[lk]) throw new Error('Hay dos grupos con el nombre «' + nombre + '». Cada grupo debe tener un nombre distinto.');
      nombres[lk] = 1;
      ((g && g.skus) || []).forEach(function (x) {
        var k = normalizeSku_(x && x.k).slice(0, 120);
        if (!k || usados[lk + '|' + k]) return;
        usados[lk + '|' + k] = 1;
        var o = Number(x.o);
        rows.push([isFinite(o) && x.o !== '' && x.o != null ? o : '', nombre, k]);
      });
    });
    if (rows.length > 600) throw new Error('Máximo 600 SKU en total.');
    readCompetencia_();                       // crea la hoja y su encabezado si hace falta
    withLock_(function () {
      var sh = ss_().getSheetByName(SH_COMP), last = sh.getLastRow();
      if (last >= 2) sh.getRange(2, 1, last - 1, HEAD_COMP.length).clearContent();
      if (rows.length) sh.getRange(2, 1, rows.length, HEAD_COMP.length).setValues(rows);
    });
    return { ok: true, grupos: Object.keys(nombres).length, filas: rows.length };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}
/** Vuelve a los segmentos de ejemplo (COMP_DEFAULT). */
function resetCompetencia() {
  try {
    readCompetencia_();
    withLock_(function () {
      var sh = ss_().getSheetByName(SH_COMP), last = sh.getLastRow();
      if (last >= 2) sh.getRange(2, 1, last - 1, HEAD_COMP.length).clearContent();
      sh.getRange(2, 1, COMP_DEFAULT.length, HEAD_COMP.length).setValues(COMP_DEFAULT);
    });
    return { ok: true };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

// ---------- Marcas por SKU (asignadas a mano) ----------
/** { skuKey: 'CN'|'HNK'|'MERC' } solo con los SKU cuya marca difiere de la automática. */
function readMarcas_() {
  var sh = ss_().getSheetByName(SH_MARCAS), out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    var k = normalizeSku_(r[0]), m = marcaValida_(r[1]);
    if (k && m) out[k] = m;
  });
  return out;
}
/** Catálogo de SKU vistos en todos los meses, con su marca automática y la efectiva. */
function getSkus() {
  try {
    var cat = cacheGet_('catalogo');
    if (!cat) {
      cat = {};
      listMonths_().forEach(function (mes) {
        var sh = ss_().getSheetByName(mes.name);
        if (!sh || sh.getLastRow() < 2) return;
        sh.getRange(2, 12, sh.getLastRow() - 1, 1).getValues().forEach(function (r) {
          var k = String(r[0]); if (!k) return; cat[k] = (cat[k] || 0) + 1;
        });
      });
      cachePut_('catalogo', cat);
    }
    MARCA_OVR_ = null; NOM_OVR_ = null;
    var ovr = readMarcas_(), nom = readNombres_(), keys = Object.keys(cat);
    Object.keys(ovr).forEach(function (k) { if (!(k in cat)) { cat[k] = 0; keys.push(k); } });
    var skus = keys.map(function (k) {
      var auto = marcaAuto_(k);
      return { k: k, s: nombreSku_(k), s0: properSku_(k), nm: nom[k] ? 1 : 0, n: cat[k], auto: auto, m: ovr[k] || auto, man: ovr[k] && ovr[k] !== auto ? 1 : 0 };
    }).sort(function (a, b) { return a.s < b.s ? -1 : a.s > b.s ? 1 : 0; });
    var marcas = MARCAS_BASE.slice();
    Object.keys(ovr).forEach(function (k) { if (marcas.indexOf(ovr[k]) < 0) marcas.push(ovr[k]); });
    return { ok: true, skus: skus, marcas: marcas };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}
/** cambios: [{k, n}]  n = nombre nuevo del SKU, o '' para volver al nombre automático. */
function saveNombres(cambios) {
  try {
    if (!Array.isArray(cambios) || !cambios.length) throw new Error('No hay cambios para guardar.');
    if (cambios.length > 3000) throw new Error('Demasiados cambios a la vez.');
    withLock_(function () {
      var ovr = readNombres_();
      cambios.forEach(function (c) {
        var k = normalizeSku_(c && c.k), n = String(c && c.n != null ? c.n : '').replace(/\s+/g, ' ').trim();
        if (!k) return;
        if (n.length > 80) throw new Error('El nombre de «' + k + '» supera los 80 caracteres.');
        if (!n || n === properSku_(k)) delete ovr[k]; else ovr[k] = n;
      });
      var sh = sheet_(SH_NOM, HEAD_NOM), last = sh.getLastRow(), keys = Object.keys(ovr).sort();
      ensureRows_(sh, keys.length + 2);
      setTextFormat_(sh, 2, Math.max(keys.length, 1), [1, 2]);
      if (last >= 2) sh.getRange(2, 1, last - 1, 2).clearContent();
      if (keys.length) sh.getRange(2, 1, keys.length, 2).setValues(keys.map(function (k) { return [k, ovr[k]]; }));
      NOM_OVR_ = null;
    });
    return { ok: true };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}
/** cambios: [{k, m}]  m = 'CN' | 'HNK' | 'MERC' | '' (volver a la automática) */
function saveMarcas(cambios) {
  try {
    if (!Array.isArray(cambios) || !cambios.length) throw new Error('No hay cambios para guardar.');
    if (cambios.length > 3000) throw new Error('Demasiados cambios a la vez.');
    withLock_(function () {
      var ovr = readMarcas_();
      cambios.forEach(function (c) {
        var k = normalizeSku_(c && c.k), m = marcaValida_(c && c.m);
        if (!k) return;
        if (c && c.m && !m) throw new Error('Marca inválida: «' + c.m + '». Usa letras y números (máx. 20 caracteres).');
        if (!m || m === marcaAuto_(k)) delete ovr[k];
        else ovr[k] = m;
      });
      var sh = sheet_(SH_MARCAS, HEAD_MARCAS), last = sh.getLastRow(), keys = Object.keys(ovr).sort();
      ensureRows_(sh, keys.length + 2);
      setTextFormat_(sh, 2, Math.max(keys.length, 1), [1, 2]);
      if (last >= 2) sh.getRange(2, 1, last - 1, 2).clearContent();
      if (keys.length) { sh.getRange(2, 1, keys.length, 2).setValues(keys.map(function (k) { return [k, ovr[k]]; })); }
      MARCA_OVR_ = null;
    });
    return { ok: true };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

// ---------- Precios manuales (celdas sin relevo) ----------
/** [ymd, sub, skuKey, precio, esc] (esc = 1: precio escalera, reemplaza al de las encuestas; solo TITAN) */
function readManual_() {
  var sh = ss_().getSheetByName(SH_MAN), out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(8, Math.max(7, sh.getLastColumn()))).getValues().forEach(function (r) {
    var ymd = Number(String(r[0]).replace(/\D/g, '')), p = Number(r[3]);
    if (ymd > 20000101 && p > 0) out.push([ymd, String(r[1]), normalizeSku_(r[2]), p, String(r[6]) === 'ESC' ? 1 : 0, String(r[7] || '')]);
  });
  return out;
}
/** Guarda o quita (precio vacío) el precio manual de un SKU en una subcadena para una fecha. */
function saveManual(ymd, sub, sku, precio, tipo, foto) {
  try {
    ymd = Number(ymd); sub = String(sub || ''); var k = normalizeSku_(sku);
    if (!(ymd > 20000101 && ymd < 21000101)) throw new Error('Fecha inválida.');
    if (SUBS_REALES.indexOf(sub) < 0) throw new Error('Subcadena inválida.');
    if (!k) throw new Error('Falta el SKU.');
    var esc = tipo === 'ESC' ? 'ESC' : '';
    foto = esc && /^https?:\/\//i.test(String(foto || '')) ? String(foto).slice(0, 500) : '';
    if (esc && sub !== SUB_ESC) throw new Error('El precio escalera solo aplica en ' + SUB_ESC + '.');
    var borrar = precio === '' || precio == null, p = round2_(Number(String(precio).replace(',', '.')));
    if (!borrar && !(p >= MODA_MIN && p <= MODA_MAX)) throw new Error('El precio debe estar entre $' + MODA_MIN + ' y $' + MODA_MAX + '.');
    withLock_(function () {
      var sh = sheet_(SH_MAN, HEAD_MAN), last = sh.getLastRow(), rows = [], hit = false;
      if (sh.getLastColumn() < HEAD_MAN.length) sh.getRange(1, HEAD_MAN.length).setValue(HEAD_MAN[HEAD_MAN.length - 1]).setFontWeight('bold').setBackground('#0F2A5A').setFontColor('#FFFFFF');
      if (last >= 2) rows = sh.getRange(2, 1, last - 1, HEAD_MAN.length).getValues();
      var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
      var out = [];
      rows.forEach(function (r) {
        var same = Number(String(r[0]).replace(/\D/g, '')) === ymd && String(r[1]) === sub && normalizeSku_(r[2]) === k;
        if (!same) { out.push(r); return; }
        if (!hit && !borrar) { out.push([String(ymd), sub, k, p, usuario_(), stamp, esc, foto]); }
        hit = true;
      });
      if (!hit && !borrar) out.push([String(ymd), sub, k, p, usuario_(), stamp, esc, foto]);
      ensureRows_(sh, out.length + 2);
      setTextFormat_(sh, 2, Math.max(out.length, 1), [1, 2, 3, 5, 6, 7, 8]);
      if (last >= 2) sh.getRange(2, 1, last - 1, HEAD_MAN.length).clearContent();
      if (out.length) { sh.getRange(2, 1, out.length, HEAD_MAN.length).setValues(out); }
    });
    return { ok: true };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

// ---------- No disponible (SKU que la subcadena no vende) ----------
/** [[sub, skuKey]] */
function readND_() {
  var sh = ss_().getSheetByName(SH_ND), out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    var s = String(r[0]), k = normalizeSku_(r[1]);
    if (SUBS_REALES.indexOf(s) >= 0 && k) out.push([s, k]);
  });
  return out;
}
/** Agrega a cada marca el primer día con precio (en todos los meses). Se guarda en caché según las marcas y la versión de datos. */
function ndPrimeros_(marks) {
  if (!marks.length) return [];
  var sig = marks.map(function (m) { return m[0] + '|' + m[1]; }).sort().join(';'), h = 7;
  for (var i = 0; i < sig.length; i++) h = (h * 31 + sig.charCodeAt(i)) % 2147483647;
  var key = 'ndf' + h, c = cacheGet_(key);
  if (c) return c;
  var want = {}; marks.forEach(function (m) { want[m[0] + '|' + m[1]] = null; });
  listMonths_().forEach(function (mes) {
    readMes_(mes).forEach(function (r) {
      var key2 = r[3] + '|' + r[5];
      if (key2 in want && r[7] > 0 && (want[key2] === null || r[0] < want[key2])) want[key2] = r[0];
    });
  });
  var out = marks.map(function (m) { return { sub: m[0], k: m[1], first: want[m[0] + '|' + m[1]] }; });
  cachePut_(key, out);
  return out;
}
/** Marca (activo = true) o desmarca un SKU como «No disponible» en una subcadena. */
function saveND(sub, sku, activo) {
  try {
    sub = String(sub || ''); var k = normalizeSku_(sku);
    if (SUBS_REALES.indexOf(sub) < 0) throw new Error('Subcadena inválida.');
    if (!k) throw new Error('Falta el SKU.');
    withLock_(function () {
      var sh = sheet_(SH_ND, HEAD_ND), last = sh.getLastRow(), rows = last >= 2 ? sh.getRange(2, 1, last - 1, HEAD_ND.length).getValues() : [];
      var out = rows.filter(function (r) { return !(String(r[0]) === sub && normalizeSku_(r[1]) === k); });
      if (activo) out.push([sub, k, usuario_(), Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')]);
      ensureRows_(sh, out.length + 2);
      setTextFormat_(sh, 2, Math.max(out.length, 1), [1, 2, 3, 4]);
      if (last >= 2) sh.getRange(2, 1, last - 1, HEAD_ND.length).clearContent();
      if (out.length) sh.getRange(2, 1, out.length, HEAD_ND.length).setValues(out);
    });
    return { ok: true };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}
/** Plantilla ECM: [{ecm, nombre, tel, sup}] */
function readEcm_() {
  var sh = ss_().getSheetByName(SH_ECM), out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(function (r) {
    var cod = String(r[0] || '').trim().toUpperCase();
    if (cod) out.push([cod, String(r[1] || ''), String(r[2] || ''), String(r[3] || '')]);
  });
  return out;
}
function getEcm() {
  try { return { ok: true, filas: readEcm_() }; }
  catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}
/** Combina la plantilla por código: crea los nuevos, reemplaza los existentes; una celda vacía no borra lo guardado. filas = [[ecm, nombre, tel, sup]] */
function saveEcm(filas) {
  try {
    if (!filas || !filas.length) throw new Error('La plantilla no trae filas.');
    if (filas.length > 5000) throw new Error('Demasiadas filas.');
    var res = { nuevos: 0, actualizados: 0 };
    withLock_(function () {
      var sh = sheet_(SH_ECM, HEAD_ECM), last = sh.getLastRow();
      var rows = last >= 2 ? sh.getRange(2, 1, last - 1, 4).getValues() : [], idx = {}, out = [];
      rows.forEach(function (r) {
        var cod = String(r[0] || '').trim().toUpperCase(); if (!cod || idx[cod] != null) return;
        idx[cod] = out.length; out.push([cod, String(r[1] || ''), String(r[2] || ''), String(r[3] || '')]);
      });
      filas.forEach(function (f) {
        var cod = String(f[0] || '').trim().toUpperCase(); if (!cod) return;
        var nom = String(f[1] || '').trim(), tel = String(f[2] || '').trim(), sup = String(f[3] || '').trim();
        if (idx[cod] == null) { idx[cod] = out.length; out.push([cod, nom, tel, sup]); res.nuevos++; return; }
        var o = out[idx[cod]]; res.actualizados++;
        if (nom) o[1] = nom; if (tel) o[2] = tel; if (sup) o[3] = sup;
      });
      ensureRows_(sh, out.length + 2);
      setTextFormat_(sh, 2, Math.max(out.length, 1), [1, 2, 3, 4]);
      if (last >= 2) sh.getRange(2, 1, last - 1, 4).clearContent();
      if (out.length) sh.getRange(2, 1, out.length, 4).setValues(out);
      res.total = out.length;
    });
    res.ok = true; return res;
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}
/** Marca o desmarca varios [sub, sku] como «No disponible» de una vez. */
function saveNDMulti(items, activo) {
  try {
    if (!items || !items.length) throw new Error('Nada que guardar.');
    if (items.length > 2000) throw new Error('Demasiados registros.');
    var objetivo = {};
    items.forEach(function (it) {
      var sub = String(it[0] || ''), k = normalizeSku_(it[1]);
      if (SUBS_REALES.indexOf(sub) < 0 || !k) return;
      objetivo[sub + '\u0001' + k] = [sub, k];
    });
    withLock_(function () {
      var sh = sheet_(SH_ND, HEAD_ND), last = sh.getLastRow(), rows = last >= 2 ? sh.getRange(2, 1, last - 1, HEAD_ND.length).getValues() : [];
      var out = rows.filter(function (r) { return !objetivo[String(r[0]) + '\u0001' + normalizeSku_(r[1])]; });
      if (activo) {
        var u = usuario_(), ts = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
        Object.keys(objetivo).forEach(function (id) { out.push([objetivo[id][0], objetivo[id][1], u, ts]); });
      }
      ensureRows_(sh, out.length + 2);
      setTextFormat_(sh, 2, Math.max(out.length, 1), [1, 2, 3, 4]);
      if (last >= 2) sh.getRange(2, 1, last - 1, HEAD_ND.length).clearContent();
      if (out.length) sh.getRange(2, 1, out.length, HEAD_ND.length).setValues(out);
    });
    return { ok: true };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}
function getFechas_() {
  var c = cacheGet_('fechas');
  if (c) return c;
  var fechas = [], total = 0;
  listMonths_().forEach(function (mes) {
    var sh = ss_().getSheetByName(mes.name);
    if (!sh || sh.getLastRow() < 2) return;
    var dias = sh.getRange(2, 6, sh.getLastRow() - 1, 1).getValues(), seen = {};
    for (var i = 0; i < dias.length; i++) { var d = Number(dias[i][0]); if (d) { seen[d] = 1; total++; } }
    Object.keys(seen).forEach(function (d) { fechas.push(mes.y * 10000 + mes.m * 100 + Number(d)); });
  });
  fechas.sort(function (a, b) { return a - b; });
  var res = { fechas: fechas, total: total };
  cachePut_('fechas', res);
  return res;
}

// ---------- API para la página ----------
function getInit() {
  try {
    var fe = getFechas_(), pr = readPromo_(), pmin = null, pmax = null;
    pr.forEach(function (p) { if (pmin === null || p[0] < pmin) pmin = p[0]; if (pmax === null || p[0] > pmax) pmax = p[0]; });
    var cargas = [], shc = ss_().getSheetByName(SH_CARGAS);
    if (shc && shc.getLastRow() > 1) {
      var n = Math.min(15, shc.getLastRow() - 1);
      cargas = shc.getRange(shc.getLastRow() - n + 1, 1, n, HEAD_CARGAS.length).getValues().reverse().map(function (r) {
        return { cuando: txt_(r[0]), tipo: txt_(r[1]), archivo: txt_(r[2]), leidas: r[3], nuevas: r[4], actualizadas: r[5], desde: txt_(r[6]).slice(0, 10), hasta: txt_(r[7]).slice(0, 10), usuario: txt_(r[8]) };
      });
    }
    return { ok: true, fechas: fe.fechas, filas: fe.total, promoDesde: pmin, promoHasta: pmax, promoFilas: pr.length, cargas: cargas, meses: MESES_ES, usuario: usuario_() };
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

function normFiltros_(f) {
  return {
    anios: ((f && f.anios) || []).map(Number).filter(isFinite),
    meses: ((f && f.meses) || []).map(Number).filter(isFinite),
    dias: ((f && f.dias) || []).map(Number).filter(isFinite),
    base: Number(f && f.base) > 0 ? Number(f.base) : 0
  };
}

/** Locales y fotos detrás de un precio (SKU x subcadena) para los filtros activos. */
function getDetalleCelda(f, skuKey, sub) {
  try {
    if (SUBS_REALES.indexOf(String(sub)) < 0) throw new Error('Subcadena no válida.');
    var filtros = normFiltros_(f), rows = [];
    mesesNecesarios_(filtros).sel.forEach(function (mes) { rows = rows.concat(readMes_(mes)); });
    var res = detalleCelda_(rows, filtros, String(skuKey), String(sub));
    try { var empM = readEmp_(); (res.items || []).forEach(function (it) { it.emp = empM[String(it.id)] || ''; }); } catch (e2) { /* sin códigos de asesor */ }
    res.ok = true;
    return res;
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

/** Mapa IdEncuesta -> código de empleado (ECECM123 -> ECM123), guardado al cargar los precios del mes. */
function readEmp_() {
  var sh = ss_().getSheetByName(SH_EMP), m = {};
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(function (r) { if (r[0] !== '') m[String(r[0])] = String(r[2] || ''); });
  return m;
}
function mergeEmp_(staged) {
  var nuevos = [];
  staged.forEach(function (s) { if (s[0] === 'E' && String(s[5]).trim()) nuevos.push([String(s[2]), ymdToIso_(Number(s[1])), String(s[5]).trim()]); });
  if (!nuevos.length) return 0;
  var sh = sheet_(SH_EMP, HEAD_EMP), last = sh.getLastRow(), mapa = {}, orden = [];
  if (last > 1) sh.getRange(2, 1, last - 1, 3).getValues().forEach(function (r) { var k = String(r[0]); if (k !== '' && !(k in mapa)) { mapa[k] = r; orden.push(k); } });
  nuevos.forEach(function (r) { if (!(r[0] in mapa)) orden.push(r[0]); mapa[r[0]] = r; });
  var fin = orden.map(function (k) { return [String(mapa[k][0]), String(mapa[k][1]), String(mapa[k][2])]; });
  if (last > 1) sh.getRange(2, 1, last - 1, 3).clearContent();
  ensureRows_(sh, fin.length + 1);
  setTextFormat_(sh, 2, fin.length, [1, 2, 3]);
  sh.getRange(2, 1, fin.length, 3).setValues(fin);
  return nuevos.length;
}

/** Encuestas por subcadena y precios sin foto para los filtros activos. */
function getAuditoria(f) {
  try {
    var filtros = normFiltros_(f), rows = [];
    mesesNecesarios_(filtros).sel.forEach(function (mes) { rows = rows.concat(readMes_(mes)); });
    var res = auditoria_(rows, filtros, readEmp_());
    res.ok = true;
    return res;
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

/** Encuestas subidas en blanco (sin ningún precio) para los filtros activos. */
function readVaciasRows_() {
  var sh = ss_().getSheetByName(SH_VAC), rows = [];
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, HEAD_VAC.length).getValues().forEach(function (r) {
      var ymd = Number(r[2]) * 10000 + Number(r[3]) * 100 + Number(r[4]);
      if (ymd > 0) rows.push([ymd, String(r[5]), String(r[6]), String(r[7]), String(r[8]), String(r[9]), String(r[10])]);
    });
  }
  return { rows: aplicarLocVac_(rows), hayHoja: !!(sh && sh.getLastRow() > 1) };
}
/** Reclasificación de locales para las encuestas en blanco: fila [ymd, id, cadena, pdv, sub, emp, hora]. */
function aplicarLocVac_(rows) {
  var m = readLoc_(), any = false, k;
  for (k in m) { any = true; break; }
  if (!any) return rows;
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var n = m[rows[i][2] + '|' + rows[i][3]];
    if (n === SUB_EXC) continue;
    if (n) rows[i][4] = n;
    out.push(rows[i]);
  }
  return out;
}
function getVacias(f) {
  try {
    var filtros = normFiltros_(f), v = readVaciasRows_();
    var res = vacias_(v.rows, filtros);
    res.ok = true; res.hayHoja = v.hayHoja;
    return res;
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

/** Nombre de local comparable: mayúsculas, sin tildes ni signos. */
function normPdv_(t) { return String(t || '').toUpperCase().replace(/[ÁÀÄ]/g, 'A').replace(/[ÉÈË]/g, 'E').replace(/[ÍÌÏ]/g, 'I').replace(/[ÓÒÖ]/g, 'O').replace(/[ÚÙÜ]/g, 'U').replace(/Ñ/g, 'N').replace(/[^A-Z0-9]/g, ''); }

/**
 * Check-in: visitas con check-out que no tienen ninguna encuesta (ni con precio ni en blanco) ese día en ese local
 * se registran como encuesta en blanco (hoja ENCUESTAS_VACIAS, id «CHK|...») para verlas en Auditoría.
 * visitas: [{ymd, emp, cad, pdv, hora}]. Devuelve las visitas marcadas y cuántas son nuevas.
 */
function saveVisitasBlanco(visitas) {
  try {
    return withLock_(function () {
      var vis = (visitas || []).filter(function (v) { return v && Number(v.ymd) > 0 && v.pdv; }).slice(0, 3000);
      if (!vis.length) return { ok: true, marcadas: [], nuevas: 0, revisadas: 0 };
      var dias = {}, meses = {};
      vis.forEach(function (v) { var y = Number(v.ymd); dias[y] = 1; meses[Math.floor(y / 100)] = 1; });
      var tiene = {};   // ymd|pdvNorm -> hay encuesta
      listMonths_().forEach(function (m) {
        if (!meses[m.key]) return;
        readMesRaw_(m).forEach(function (r) { if (dias[r[0]]) tiene[r[0] + '|' + normPdv_(r[2])] = 1; });
      });
      var vsh = sheet_(SH_VAC, HEAD_VAC), last = vsh.getLastRow(), existentes = {}, hayIds = {};
      if (last > 1) vsh.getRange(2, 1, last - 1, HEAD_VAC.length).getValues().forEach(function (r) {
        var key = String(r[0]); existentes[key] = 1;
        var y = Number(r[2]) * 10000 + Number(r[3]) * 100 + Number(r[4]);
        if (key.indexOf('CHK|') !== 0 && dias[y]) tiene[y + '|' + normPdv_(r[7])] = 1;
      });
      var marcadas = [], nuevasFilas = [], vistos = {};
      vis.forEach(function (v) {
        var y = Number(v.ymd), pn = normPdv_(v.pdv);
        if (tiene[y + '|' + pn]) return;
        var id = 'CHK|' + y + '|' + String(v.emp || '') + '|' + pn + '|' + String(v.hora || '');
        if (vistos[id]) return; vistos[id] = 1;
        var cad = String(v.cad || ''), pdv = String(v.pdv), sub = classifySub_(cad, pdv), p = ymdParts_(y);
        marcadas.push({ ymd: y, d: fmtYmd_(y), emp: String(v.emp || ''), cad: cad, pdv: pdv, sub: sub, hora: String(v.hora || '') });
        if (!(id in existentes)) nuevasFilas.push([id, ymdToIso_(y), p.y, p.m, p.d, id, cad, pdv, sub, String(v.emp || ''), String(v.hora || '')]);
      });
      if (nuevasFilas.length) {
        var ini = Math.max(last, 1) + 1;
        ensureRows_(vsh, ini + nuevasFilas.length);
        setTextFormat_(vsh, ini, nuevasFilas.length, TEXT_COLS_VAC);
        vsh.getRange(ini, 1, nuevasFilas.length, HEAD_VAC.length).setValues(nuevasFilas);
        bumpVer_();
      }
      return { ok: true, marcadas: marcadas, nuevas: nuevasFilas.length, revisadas: vis.length };
    });
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

/** Locales visitados en una subcadena para los filtros activos y cuáles no levantaron precio del SKU. */
function getVisitas(f, sub, skuKey) {
  try {
    if (SUBS_REALES.indexOf(String(sub)) < 0) throw new Error('Subcadena no válida.');
    var filtros = normFiltros_(f), rows = [];
    mesesNecesarios_(filtros).sel.forEach(function (mes) { rows = rows.concat(readMes_(mes)); });
    var res = visitas_(rows, readVaciasRows_().rows, filtros, String(sub), String(skuKey));
    res.ok = true;
    return res;
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

/** f = {anios:[], meses:[], dias:[]} */
function getDashboard(f, copiar) {
  try {
    var filtros = normFiltros_(f);
    var need = mesesNecesarios_(filtros).need, rows = [];
    need.forEach(function (mes) { rows = rows.concat(readMes_(mes)); });
    var res = computeDashboard_(rows, readPromo_(), filtros, copiar, readManual_(), ndPrimeros_(readND_()));
    res.copiar = copiaIds_(copiar);
    res.familias = COPIA_FAMILIAS.map(function (fm) { return { id: fm.id, label: fm.label }; });
    if (!res.vacio) {
      try { res.comp = competencia_(res.matriz, readCompetencia_()); }
      catch (e2) { console.error(e2); res.comp = { error: String(e2.message || e2) }; }
    }
    res.ok = true;
    return res;
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

// ---------- Carga de archivos (por lotes) ----------
function iniciarCarga() {
  try {
    return withLock_(function () {
      var st = sheet_(SH_STAGE, HEAD_STAGE);
      if (st.getLastRow() > 1) st.getRange(2, 1, st.getLastRow() - 1, HEAD_STAGE.length).clearContent();
      sheet_(SH_PROMO, HEAD_PROMO); sheet_(SH_CARGAS, HEAD_CARGAS); sheet_(SH_VAC, HEAD_VAC);
      var ss = ss_(), hoja1 = ss.getSheetByName('Hoja 1');
      if (hoja1 && hoja1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(hoja1);
      return { ok: true };
    });
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

/** tipo 'MENSUAL': [ymd, id, cadena, pdv, skuKey, precio, fotos, novedad]; tipo 'PROMO': [ymd, skuKey, precio] */
function subirLote(tipo, filas) {
  try {
    if (!filas || !filas.length) return { ok: true, n: 0 };
    if (filas.length > MAX_LOTE) throw new Error('Lote demasiado grande.');
    return withLock_(function () {
      var st = sheet_(SH_STAGE, HEAD_STAGE);
      var data = filas.map(function (r) {
        if (tipo === 'PROMO') return ['P', Number(r[0]), '', '', '', String(r[1]), Number(r[2]), '', ''];
        if (tipo === 'FUERA') return ['X', Number(r[0]), String(r[1]), '', '', String(r[2]), 0, '', ''];
        if (tipo === 'EMP') return ['E', Number(r[0]), String(r[1]), '', '', String(r[2] || ''), 0, '', ''];
        if (tipo === 'BLANCOS') return ['B', Number(r[0]), String(r[1]), String(r[2]), String(r[3]), String(r[4] || ''), 0, String(r[5] || ''), ''];
        return ['M', Number(r[0]), String(r[1]), String(r[2]), String(r[3]), String(r[4]), Number(r[5]), String(r[6] || ''), String(r[7] || '')];
      });
      var start = st.getLastRow() + 1;
      ensureRows_(st, start + data.length);
      setTextFormat_(st, start, data.length, [3, 4, 5, 6, 8, 9]);
      st.getRange(start, 1, data.length, HEAD_STAGE.length).setValues(data);
      return { ok: true, n: data.length };
    });
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

function finalizarCarga(info) {
  try {
    return withLock_(function () {
      var st = sheet_(SH_STAGE, HEAD_STAGE), n = st.getLastRow() - 1;
      if (n < 1) throw new Error('No llegaron filas para guardar.');
      var staged = st.getRange(2, 1, n, HEAD_STAGE.length).getValues();
      var esPromo = info && info.tipo === 'PROMO';
      var res = esPromo ? mergePromo_(staged) : mergePrecios_(staged);
      if (!esPromo) { res.vacias = mergeVacias_(staged); res.emp = mergeEmp_(staged); }
      bumpVer_();
      st.getRange(2, 1, n, HEAD_STAGE.length).clearContent();
      var shc = sheet_(SH_CARGAS, HEAD_CARGAS), row = shc.getLastRow() + 1;
      ensureRows_(shc, row);
      setTextFormat_(shc, row, 1, TEXT_COLS_CARGAS);
      shc.getRange(row, 1, 1, HEAD_CARGAS.length).setValues([[
        Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'),
        esPromo ? 'Plan promocional' : 'Precios mensuales', String((info && info.archivo) || '').slice(0, 120),
        n, res.nuevas, res.actualizadas, res.desde, res.hasta, usuario_()]]);
      res.ok = true; res.leidas = n;
      return res;
    });
  } catch (e) { console.error(e); return { ok: false, error: String(e.message || e) }; }
}

function buildRowPrecios_(s) {
  var ymd = Number(s[1]), p = ymdParts_(ymd), skuKey = normalizeSku_(s[5]), cadena = s[3], pdv = s[4];
  return [String(s[2]) + '|' + skuKey, ymdToIso_(ymd), p.y, p.m, MESES_ES[p.m - 1], p.d, cadena, pdv, classifySub_(cadena, pdv),
    marcaDe_(skuKey), properSku_(skuKey), skuKey, Number(s[6]), s[7], String(s[2]), s[8]];
}

/** Reparte las filas por mes y mezcla cada mes en su hoja (reemplaza lo existente, agrega lo nuevo). */
function mergePrecios_(staged) {
  var porMes = {}, desde = 99999999, hasta = 0, subs = {}, nuevas = 0, actualizadas = 0, eliminadas = 0;
  staged.forEach(function (s) {
    if (s[0] === 'X') {   // precio fuera de rango: se quita el que hubiera quedado guardado de una carga anterior
      var xm = Math.floor(Number(s[1]) / 100), gx = porMes[xm] = porMes[xm] || { map: {}, orden: [] };
      (gx.borrar = gx.borrar || {})[String(s[2]) + '|' + normalizeSku_(s[5])] = 1;
      return;
    }
    if (s[0] !== 'M') return;
    var ymd = Number(s[1]), mk = Math.floor(ymd / 100);
    var row = buildRowPrecios_(s);
    var g = porMes[mk] = porMes[mk] || { map: {}, orden: [] };
    if (!(row[0] in g.map)) g.orden.push(row[0]);
    g.map[row[0]] = row;
    if (ymd < desde) desde = ymd; if (ymd > hasta) hasta = ymd;
  });
  Object.keys(porMes).forEach(function (mk) {
    var y = Math.floor(Number(mk) / 100), m = Number(mk) % 100, g = porMes[mk];
    if (!g.orden.length) {   // solo hay precios fuera de rango: únicamente se limpia una hoja que ya exista
      var shx = ss_().getSheetByName(monthName_(y, m));
      if (shx && g.borrar) eliminadas += quitarClaves_(shx, g.borrar);
      return;
    }
    var sh = sheet_(monthName_(y, m), HEAD_PRECIOS);
    g.orden.forEach(function (k) { var sb = g.map[k][8]; subs[sb] = (subs[sb] || 0) + 1; });
    var last = sh.getLastRow(), existentes = {};
    if (last > 1) {
      var keys = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = 0; i < keys.length; i++) existentes[keys[i][0]] = i;
    }
    var reemplazos = g.orden.filter(function (k) { return k in existentes; });
    var anexar = g.orden.filter(function (k) { return !(k in existentes); }).map(function (k) { return g.map[k]; });
    if (reemplazos.length) {
      var all = sh.getRange(2, 1, last - 1, HEAD_PRECIOS.length).getValues();
      reemplazos.forEach(function (k) { all[existentes[k]] = g.map[k]; });
      setTextFormat_(sh, 2, all.length, TEXT_COLS_PRECIOS);
      sh.getRange(2, 1, all.length, HEAD_PRECIOS.length).setValues(all);
      actualizadas += reemplazos.length;
    }
    if (anexar.length) {
      var start = sh.getLastRow() + 1;
      ensureRows_(sh, start + anexar.length);
      setTextFormat_(sh, start, anexar.length, TEXT_COLS_PRECIOS);
      sh.getRange(start, 1, anexar.length, HEAD_PRECIOS.length).setValues(anexar);
      nuevas += anexar.length;
    }
    if (g.borrar) eliminadas += quitarClaves_(sh, g.borrar);
  });
  return { eliminadas: eliminadas, nuevas: nuevas, actualizadas: actualizadas, desde: ymdToIso_(desde), hasta: ymdToIso_(hasta), subs: subs };
}

/** Borra de la hoja de un mes las filas cuya clave (ID|SKU) esté en `claves`. Devuelve cuántas quitó. */
function quitarClaves_(sh, claves) {
  var last = sh.getLastRow(); if (last < 2) return 0;
  var all = sh.getRange(2, 1, last - 1, HEAD_PRECIOS.length).getValues();
  var keep = all.filter(function (r) { return !(r[0] in claves); });
  if (keep.length === all.length) return 0;
  sh.getRange(2, 1, all.length, HEAD_PRECIOS.length).clearContent();
  if (keep.length) { setTextFormat_(sh, 2, keep.length, TEXT_COLS_PRECIOS); sh.getRange(2, 1, keep.length, HEAD_PRECIOS.length).setValues(keep); }
  return all.length - keep.length;
}

/** Encuestas subidas sin ningún precio ('B'). Se reemplazan por ID; si una encuesta ya trae precios, sale de esta hoja. */
function mergeVacias_(staged) {
  var nuevas = [], conPrecio = {};
  staged.forEach(function (s) {
    if (s[0] === 'M') conPrecio[String(s[2])] = 1;
    else if (s[0] === 'B') {
      var ymd = Number(s[1]), p = ymdParts_(ymd), cad = String(s[3]), pdv = String(s[4]);
      nuevas.push([String(s[2]), ymdToIso_(ymd), p.y, p.m, p.d, String(s[2]), cad, pdv, classifySub_(cad, pdv), String(s[5] || ''), String(s[7] || '')]);
    }
  });
  var sh = sheet_(SH_VAC, HEAD_VAC), last = sh.getLastRow(), mapa = {}, orden = [], quitadas = 0;
  if (last > 1) sh.getRange(2, 1, last - 1, HEAD_VAC.length).getValues().forEach(function (r) { if (r[0] !== '') { mapa[String(r[0])] = r; orden.push(String(r[0])); } });
  nuevas.forEach(function (r) { if (!(r[0] in mapa)) orden.push(r[0]); mapa[r[0]] = r; });
  var fin = orden.filter(function (k) { if (conPrecio[k]) { quitadas++; return false; } return true; }).map(function (k) { return mapa[k]; });
  if (!nuevas.length && !quitadas) return { nuevas: 0, quitadas: 0, total: fin.length };
  if (last > 1) sh.getRange(2, 1, last - 1, HEAD_VAC.length).clearContent();
  if (fin.length) {
    ensureRows_(sh, fin.length + 1);
    setTextFormat_(sh, 2, fin.length, TEXT_COLS_VAC);
    sh.getRange(2, 1, fin.length, HEAD_VAC.length).setValues(fin);
  }
  return { nuevas: nuevas.length, quitadas: quitadas, total: fin.length };
}

function mergePromo_(staged) {
  var sh = sheet_(SH_PROMO, HEAD_PROMO), mapa = {}, orden = [], desde = 99999999, hasta = 0, nAct = 0, nNue = 0, last = sh.getLastRow();
  if (last > 1) {
    sh.getRange(2, 1, last - 1, HEAD_PROMO.length).getValues().forEach(function (r) { if (r[0]) { mapa[r[0]] = r; orden.push(r[0]); } });
  }
  staged.forEach(function (s) {
    if (s[0] !== 'P') return;
    var ymd = Number(s[1]), p = ymdParts_(ymd), skuKey = normalizeSku_(s[5]), key = ymd + '|' + skuKey;
    if (key in mapa) nAct++; else { nNue++; orden.push(key); }
    mapa[key] = [key, ymdToIso_(ymd), p.y, p.m, MESES_ES[p.m - 1], p.d, skuKey, Number(s[6])];
    if (ymd < desde) desde = ymd; if (ymd > hasta) hasta = ymd;
  });
  var out = orden.map(function (k) { return mapa[k]; });
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, HEAD_PROMO.length).clearContent();
  ensureRows_(sh, out.length + 1);
  setTextFormat_(sh, 2, out.length, TEXT_COLS_PROMO);
  sh.getRange(2, 1, out.length, HEAD_PROMO.length).setValues(out);
  return { nuevas: nNue, actualizadas: nAct, desde: ymdToIso_(desde), hasta: ymdToIso_(hasta) };
}


// =====================================================================
// LÓGICA DE NEGOCIO (funciones puras)
// =====================================================================
/**
 * Logic.gs — Lógica pura (sin Apps Script APIs) para poder probarla fuera de Google.
 * Replica las reglas del BI: Sub (subcadena), Marca, Moda, Plan Promocional,
 * Promedio, colores, íconos, variación y desviaciones.
 */

// ---------- Constantes de negocio ----------
var UMBRAL_ICONO = 0.10;      // Icono_Promo / Total_Desviaciones
var UMBRAL_CAMBIO = 0.20;     // ColorFuente (rojo): cambio vs relevo anterior
var UMBRAL_GRIS_1 = 0.30;     // ColorCondicional: celeste claro
var UMBRAL_GRIS_2 = 2.00;     // ColorCondicional: celeste oscuro
var MODA_MIN = 1, MODA_MAX = 59;
var COPIA_ACTIVA = true;       // si una subcadena no tiene precio, copia el de otra de su familia (según las familias elegidas)
// Familias que pueden replicar precios. Orden de prioridad: el que no tiene precio copia al siguiente de la lista que sí tenga;
// si ninguno de los siguientes tiene, copia el primero disponible de los anteriores. El usuario elige cuáles aplicar.
var COPIA_FAMILIAS = [
  { id: 'ROSADO', label: 'Rosado (HIPER → MICO → MINI)', subs: ['HIPER', 'MICO', 'MINI'] },
  { id: 'FAVORITA', label: 'Favorita (MAXI → AKI → TITAN)', subs: ['MAXI', 'AKI', 'TITAN'] },
  { id: 'CORAL', label: 'Coral (CORAL ↔ CORALITO)', subs: ['CORAL', 'CORALITO'] }
];
var COPIA_DEFECTO = ['ROSADO'];
function copiaFuentes_(ids) {
  var out = {};
  COPIA_FAMILIAS.forEach(function (fm) {
    if (ids.indexOf(fm.id) < 0) return;
    fm.subs.forEach(function (sub, i) { out[sub] = fm.subs.slice(i + 1).concat(fm.subs.slice(0, i)); });
  });
  return out;
}
function copiaIds_(x) {
  if (!Array.isArray(x)) return COPIA_DEFECTO.slice();
  return COPIA_FAMILIAS.map(function (fm) { return fm.id; }).filter(function (id) { return x.indexOf(id) >= 0; });
}

// Familias solo para desempatar la moda (el precio empatado más cercano al de sus hermanas); no copian precios
var MODA_FAMILIAS = [['CORAL', 'CORALITO'], ['MAXI', 'AKI', 'TITAN'], ['HIPER', 'MICO', 'MINI']];
var MODA_HERMANAS = {};
MODA_FAMILIAS.forEach(function (lista) {
  lista.forEach(function (sub) { MODA_HERMANAS[sub] = lista.filter(function (x) { return x !== sub; }); });
});

var SUB_PLAN = 'PLAN PROMOCIONAL';
var SUB_PROM = 'PROMEDIO';
var SUBS_REALES = ['PRIMAX', 'CORAL', 'CORALITO', 'AKI', 'MAXI', 'TITAN', 'SANTA MARIA', 'HIPER', 'MICO', 'MINI', 'TIA'];

// Estructura de columnas de la matriz (igual a la imagen del BI)
var LAYOUT = [
  { grupo: 'PLAN PROMOCIONAL', subs: [{ id: SUB_PLAN, label: 'PLAN PROMOCIONAL' }] },
  { grupo: 'PROM', subs: [{ id: SUB_PROM, label: 'PROMEDIO' }] },
  { grupo: 'ATIMASA', subs: [{ id: 'PRIMAX', label: 'PRIMAX' }] },
  { grupo: 'CORAL', subs: [{ id: 'CORAL', label: 'CORAL' }, { id: 'CORALITO', label: 'CORALITO' }] },
  { grupo: 'FAVORITA', subs: [{ id: 'AKI', label: 'AKI' }, { id: 'MAXI', label: 'MAXI' }, { id: 'TITAN', label: 'TITAN' }] },
  { grupo: 'MSM', subs: [{ id: 'SANTA MARIA', label: 'SANTA MARIA' }] },
  { grupo: 'ROSADO', subs: [{ id: 'HIPER', label: 'HIPER' }, { id: 'MICO', label: 'MICO' }, { id: 'MINI', label: 'MINI' }] },
  { grupo: 'TIA', subs: [{ id: 'TIA', label: 'TIA' }] }
];
var GRUPO_DE_SUB = {};
LAYOUT.forEach(function (g) { g.subs.forEach(function (s) { GRUPO_DE_SUB[s.id] = g.grupo; }); });

var MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// ---------- Clasificación (misma regla que el Power Query) ----------
function classifySub_(cadenaRaw, pdvRaw) {
  var cadena = String(cadenaRaw == null ? '' : cadenaRaw).toLowerCase();
  var pdv = String(pdvRaw == null ? '' : pdvRaw).toLowerCase();
  var has = function (t, s) { return t.indexOf(s) >= 0; };
  if (has(cadena, 'aki') || (has(cadena, 'favorita') && has(pdv, 'aki'))) return 'AKI';
  if (has(cadena, 'maxi') || has(cadena, 'favorita')) return 'MAXI';
  if (has(cadena, 'titan')) return 'TITAN';
  if (has(cadena, 'atimasa')) return 'PRIMAX';
  if (has(cadena, 'santa maria') || has(cadena, 'santamaria')) return 'SANTA MARIA';
  if (has(cadena, 'coralito')) return 'CORALITO';
  if (has(cadena, 'coral')) return 'CORAL';
  if (has(cadena, 'tia')) return 'TIA';
  if (has(cadena, 'mini') || (has(cadena, 'rosado') && has(pdv, 'mini'))) return 'MINI';
  if (has(cadena, 'mico') || has(pdv, 'mico') || has(cadena, 'comisariato') || has(pdv, 'comisariato')) return 'MICO';
  if (has(cadena, 'hiper') || has(cadena, 'rosado')) return 'HIPER';
  return 'no vigente';
}

// "¿Que precio tiene CLUB PREMIUM 330 NR x24? ?" -> "CLUB PREMIUM 330 NR X24"
function normalizeSku_(s) {
  return String(s == null ? '' : s).replace(/[?¿]/g, ' ').replace(/\.+\s*$/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
}
// Text.Proper de Power Query: "CLUB PREMIUM 330 NR X6" -> "Club Premium 330 Nr X6"
function properSku_(key) {
  return String(key).toLowerCase().replace(/\b([a-záéíóúñ])/g, function (m) { return m.toUpperCase(); });
}
// Nombres de SKU cambiados a mano (hoja NOMBRES_SKU): { skuKey: 'Nombre' }. Se leen una vez por ejecución.
var NOM_OVR_ = null;
function nombreSku_(skuKey) {
  if (NOM_OVR_ === null) { try { NOM_OVR_ = typeof readNombres_ === 'function' ? readNombres_() : {}; } catch (e) { NOM_OVR_ = {}; } }
  return NOM_OVR_[String(skuKey)] || properSku_(skuKey);
}
function marcaAuto_(skuKey) {
  var t = String(skuKey).toLowerCase();
  if (/heineken|amstel|biela/.test(t) || /\bsol\b/.test(t)) return 'HNK';
  if (t.indexOf('prima') >= 0) return 'MERC';
  if (t.indexOf('royal') >= 0) return 'RD';
  return 'CN';
}
// Marcas asignadas a mano (hoja MARCAS_SKU): { skuKey: 'CN'|'HNK'|'MERC' }. Se leen una vez por ejecución.
var MARCAS_BASE = ['CN', 'HNK', 'MERC'];
/** Nombre de marca normalizado (mayúsculas, hasta 20 caracteres) o '' si no es válido. «CN» es la nuestra; cualquier otra cuenta como competencia. */
function marcaValida_(m) {
  var t = String(m == null ? '' : m).replace(/\s+/g, ' ').trim().toUpperCase();
  return /^[A-ZÁÉÍÓÚÑ0-9][A-ZÁÉÍÓÚÑ0-9 .&\-]{0,19}$/.test(t) && t !== 'AUTO' ? t : '';
}
var MARCA_OVR_ = null;
function marcaDe_(skuKey) {
  if (MARCA_OVR_ === null) { try { MARCA_OVR_ = typeof readMarcas_ === 'function' ? readMarcas_() : {}; } catch (e) { MARCA_OVR_ = {}; } }
  var o = MARCA_OVR_[String(skuKey)];
  return o || marcaAuto_(skuKey);
}
function splitFotos_(txt) {
  if (!txt) return [];
  return String(txt).split(/\s*,\s*(?=https?:)/).map(function (u) { return u.trim(); })
    .filter(function (u) { return /^https?:\/\//i.test(u); });
}
function ymdParts_(ymd) { return { y: Math.floor(ymd / 10000), m: Math.floor(ymd / 100) % 100, d: ymd % 100 }; }
function fmtYmd_(ymd) {
  var p = ymdParts_(ymd);
  return ('0' + p.d).slice(-2) + '/' + ('0' + p.m).slice(-2) + '/' + p.y;
}
function cents_(x) { return Math.round(x * 100); }
function round2_(x) { return Math.round(x * 100) / 100; }

// Moda (DAX): precios entre 1 y 59, mayor frecuencia. Empate -> el más cercano a `ref` (centavos) si se da; si no, el menor.
// Devuelve además `tie` = cuántos precios empataron en la mayor frecuencia.
function modaOf_(prices, ref) {
  var freq = {}, best = null, bestN = 0, lo = Infinity, hi = -Infinity, n = 0;
  for (var i = 0; i < (prices ? prices.length : 0); i++) {
    var p = prices[i];
    if (!(p >= MODA_MIN && p <= MODA_MAX)) continue;
    var c = cents_(p);
    freq[c] = (freq[c] || 0) + 1; n++;
    if (p < lo) lo = p; if (p > hi) hi = p;
  }
  if (!n) return null;
  var tie = 0;
  for (var k in freq) {
    var kc = Number(k);
    if (freq[k] > bestN) { best = kc; bestN = freq[k]; tie = 1; }
    else if (freq[k] === bestN) {
      tie++;
      var mejor = ref != null ? (Math.abs(kc - ref) < Math.abs(best - ref) || (Math.abs(kc - ref) === Math.abs(best - ref) && kc < best)) : kc < best;
      if (mejor) best = kc;
    }
  }
  return { v: best / 100, freq: bestN, n: n, lo: lo, hi: hi, tie: tie };
}

/**
 * Moda de una subcadena. Si hay empate entre varios precios, se elige el más cercano a la moda de sus
 * subcadenas hermanas (COPIA_GRUPOS), igual que la lógica de reparto de precios.
 * getP(sub) devuelve los precios de esa subcadena (para el mismo SKU) o null.
 */
function modaHermanas_(sub, getP) {
  var md = modaOf_(getP(sub));
  if (!md || md.tie < 2) return md;
  var herm = MODA_HERMANAS[sub] || [], firmes = [], todas = [];
  herm.forEach(function (h) {
    var m = modaOf_(getP(h));
    if (!m) return;
    todas.push(cents_(m.v));
    if (m.tie < 2) firmes.push(cents_(m.v));
  });
  var base = firmes.length ? firmes : todas;
  if (!base.length) return md;
  var ref = base.reduce(function (a, b) { return a + b; }, 0) / base.length;
  return modaOf_(getP(sub), ref);
}

function bucketVariacion_(diffC) {
  if (diffC === 0) return '0 ctvs (Sin variación)';
  if (diffC <= 20) return '1 - 20 ctvs';
  if (diffC <= 40) return '21 - 40 ctvs';
  if (diffC <= 60) return '41 - 60 ctvs';
  if (diffC <= 80) return '61 - 80 ctvs';
  return 'Más de 80 ctvs (a $1+)';
}

function mean_(arr) { if (!arr.length) return null; var s = 0; for (var i = 0; i < arr.length; i++) s += arr[i]; return s / arr.length; }
function uniqueCount_(arr) { var o = {}, c = 0; arr.forEach(function (x) { if (!o[x]) { o[x] = 1; c++; } }); return c; }

/** Rellena las subcadenas sin precio con el de otra de su familia (ver COPIA_GRUPOS). Solo copia desde precios propios. */
function aplicaCopia_(cur, prev, fuentes) {
  var c0 = {}, p0 = {};
  SUBS_REALES.forEach(function (s) { if (cur[s]) c0[s] = cur[s]; if (prev[s] != null) p0[s] = prev[s]; });
  SUBS_REALES.forEach(function (dst) {
    var cand = fuentes[dst] || [], i;
    if (!c0[dst]) {
      for (i = 0; i < cand.length; i++) {
        var src = c0[cand[i]];
        if (src) { cur[dst] = { v: src.v, n: src.n, pdvs: src.pdvs, lo: src.lo, hi: src.hi, f: src.f, inh: 1, from: cand[i] }; break; }
      }
    }
    if (p0[dst] == null) {
      for (i = 0; i < cand.length; i++) { if (p0[cand[i]] != null) { prev[dst] = p0[cand[i]]; break; } }
    }
  });
}

/**
 * rows : [ymd, cadena, pdv, sub, marca, skuKey, sku, precio, fotos, id, novedad]
 * promo: [ymd, skuKey, precio]
 * f    : {anios:[], meses:[], dias:[]}  (vacío = todos)
 */
function computeDashboard_(rows, promo, f, copiar, manual, nd) {
  var copiaIds = copiaIds_(copiar), fuentesCopia = copiaFuentes_(copiaIds);
  var setA = {}, setM = {}, setD = {};
  (f.anios || []).forEach(function (x) { setA[x] = 1; });
  (f.meses || []).forEach(function (x) { setM[x] = 1; });
  (f.dias || []).forEach(function (x) { setD[x] = 1; });
  var nA = (f.anios || []).length, nM = (f.meses || []).length, nD = (f.dias || []).length;
  function inSel(ymd) {
    var p = ymdParts_(ymd);
    return (!nA || setA[p.y]) && (!nM || setM[p.m]) && (!nD || setD[p.d]);
  }

  // 1) Filas válidas, fechas de relevo y selección
  var valid = [], surveySet = {}, sel = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r[3] === 'no vigente' || !(r[7] > 0)) continue;
    valid.push(r);
    surveySet[r[0]] = 1;
    if (inSel(r[0])) sel.push(r);
  }
  var surveyDates = Object.keys(surveySet).map(Number).sort(function (a, b) { return a - b; });
  var selDates = surveyDates.filter(inSel);
  var promoSel = promo.filter(function (p) { return inSel(p[0]) && p[2] > 0; });
  if (!selDates.length) {
    return { vacio: true, layout: LAYOUT, mensaje: 'No hay relevos de precios para la selección de fechas.' };
  }
  var curDay = selDates[selDates.length - 1];
  var prevDay = null;
  for (var j = surveyDates.length - 1; j >= 0; j--) { if (surveyDates[j] < curDay) { prevDay = surveyDates[j]; break; } }
  if (f.base && f.base < curDay && surveySet[f.base]) prevDay = f.base;   // día de comparación elegido por la persona

  // 2) Agrupar observaciones por sub|sku
  var weekDay = (function () {
    var p = ymdParts_(curDay), t = new Date(Date.UTC(p.y, p.m - 1, p.d - 7));
    var w = t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate();
    return surveySet[w] ? w : null;
  })();
  var cellObs = {}, prevPrices = {}, weekPrices = {}, skuInfo = {};
  sel.forEach(function (r) {
    var k = r[3] + '|' + r[5];
    (cellObs[k] = cellObs[k] || []).push(r);
    if (!skuInfo[r[5]]) skuInfo[r[5]] = { k: r[5], s: r[6], m: marcaDe_(r[5]) };
  });
  valid.forEach(function (r) {
    if (weekDay !== null && r[0] === weekDay) {
      var kw = r[3] + '|' + r[5];
      (weekPrices[kw] = weekPrices[kw] || []).push(r[7]);
    }
    if (prevDay !== null && r[0] === prevDay) {
      var k = r[3] + '|' + r[5];
      (prevPrices[k] = prevPrices[k] || []).push(r[7]);
    }
  });
  var promoCur = {}, promoPrev = {};
  promoSel.forEach(function (p) {
    if (!(promoCur[p[1]] > p[2])) promoCur[p[1]] = p[2];
    if (!skuInfo[p[1]]) skuInfo[p[1]] = { k: p[1], s: nombreSku_(p[1]), m: marcaDe_(p[1]) };
  });
  if (prevDay !== null) {
    promo.forEach(function (p) {
      if (p[0] === prevDay && p[2] > 0 && !(promoPrev[p[1]] > p[2])) promoPrev[p[1]] = p[2];
    });
  }

  // Precios manuales (hoja PRECIOS_MANUALES): llenan celdas sin relevo para las fechas de la selección
  // «No disponible»: [{sub, k, first}] (first = primer día con precio en cualquier mes, o null). Aplica a celdas vacías hasta ese día.
  var ndMark = {}, ndRes = {};
  (nd || []).forEach(function (x) { ndMark[x.sub + '|' + x.k] = x.first; });
  var manualCur = {};
  (manual || []).forEach(function (mn) {
    if (!inSel(mn[0]) || !(mn[3] > 0)) return;
    var mk = mn[1] + '|' + mn[2];
    if (!manualCur[mk] || mn[0] >= manualCur[mk].ymd) manualCur[mk] = { v: mn[3], ymd: mn[0], esc: mn[4] ? 1 : 0, foto: mn[5] || '' };
    if (!skuInfo[mn[2]]) skuInfo[mn[2]] = { k: mn[2], s: nombreSku_(mn[2]), m: marcaDe_(mn[2]) };
  });
  // SKU conocidos (meses leídos y plan) sin ningún precio en la selección
  var catalogo = {};
  valid.forEach(function (r) { var c = catalogo[r[5]]; if (!c) c = catalogo[r[5]] = { k: r[5], s: r[6], ult: 0 }; if (r[0] > c.ult && !inSel(r[0])) c.ult = r[0]; });
  promo.forEach(function (p) { if (p[2] > 0 && !catalogo[p[1]]) catalogo[p[1]] = { k: p[1], s: nombreSku_(p[1]), ult: 0 }; });
  var sinPrecio = Object.keys(catalogo).filter(function (k) { return !skuInfo[k]; }).map(function (k) {
    var c = catalogo[k];
    return { k: k, s: c.s, m: marcaDe_(k), ult: c.ult ? fmtYmd_(c.ult) : '', plan: promoCur[k] != null ? promoCur[k] : null };
  });
  var ordM0 = { CN: 0, HNK: 1, MERC: 2 };
  sinPrecio.sort(function (a, b) { return ((ordM0[a.m] == null ? 9 : ordM0[a.m]) - (ordM0[b.m] == null ? 9 : ordM0[b.m])) || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0); });

  // 3) Matriz
  var matriz = [], kpiDeb = 0, kpiEnc = 0;
  var porSub = {}; SUBS_REALES.forEach(function (s) { porSub[s] = { idx: [], deb: 0, enc: 0, celdas: 0, alertas: 0, saltos: 0, copias: 0, desde: {} }; });
  var dispersion = [], outliers = [], promoDeb = [], promoEnc = [];

  var modaRes = {};
  var skuKeys = Object.keys(skuInfo);
  skuKeys.forEach(function (sk) {
    var info = skuInfo[sk];
    var cur = {}, prev = {}, week = {};
    var getWP = function (x) { return weekPrices[x + '|' + sk] || null; };
    var getP = function (x) { var o = cellObs[x + '|' + sk]; return o ? o.map(function (q) { return q[7]; }) : null; };
    var getPP = function (x) { return prevPrices[x + '|' + sk] || null; };
    SUBS_REALES.forEach(function (sub) {
      var obs = cellObs[sub + '|' + sk];
      if (obs) {
        var md = modaHermanas_(sub, getP);
        modaRes[sub + '|' + sk] = md;
        if (md) {
          var cv = cents_(md.v), fotos = [], seen = {};
          obs.forEach(function (o) {
            if (cents_(o[7]) !== cv) return;
            splitFotos_(o[8]).forEach(function (u) { if (!seen[u] && fotos.length < 12) { seen[u] = 1; fotos.push({ p: o[2], u: u }); } });
          });
          var pdvs = uniqueCount_(obs.map(function (o) { return o[2]; }));
          cur[sub] = { v: md.v, n: md.n, pdvs: pdvs, lo: md.lo, hi: md.hi, f: fotos, inh: 0 };
        }
      }
      var pp = prevPrices[sub + '|' + sk];
      if (pp) { var pm = modaHermanas_(sub, getPP); if (pm) prev[sub] = pm.v; }
      if (weekPrices[sub + '|' + sk]) { var wm = modaHermanas_(sub, getWP); if (wm) week[sub] = wm.v; }
    });
    SUBS_REALES.forEach(function (sub) {
      var mn = manualCur[sub + '|' + sk];
      if (mn && (!cur[sub] || mn.esc)) {
        var orig = mn.esc && cur[sub] && !cur[sub].inh ? cur[sub].v : null;
        cur[sub] = { v: mn.v, n: 1, pdvs: 0, lo: mn.v, hi: mn.v, f: [], inh: 0, man: 1, md: fmtYmd_(mn.ymd) };
        if (mn.esc) { cur[sub].esc = 1; if (orig != null) cur[sub].orig = orig; if (mn.foto) cur[sub].foto = mn.foto; }
      }
    });
    var ndHere = [];
    SUBS_REALES.forEach(function (sub) {
      var key = sub + '|' + sk;
      if (!cur[sub] && key in ndMark && (ndMark[key] == null || ndMark[key] > curDay)) ndHere.push(sub);
    });
    if (COPIA_ACTIVA && copiaIds.length) aplicaCopia_(cur, prev, fuentesCopia);
    ndHere.forEach(function (sub) { if (cur[sub] && cur[sub].inh) delete cur[sub]; ndRes[sk + '|' + sub] = 1; });
    var vals = [], pvals = [];
    SUBS_REALES.forEach(function (s) { if (cur[s]) vals.push(cur[s].v); if (prev[s] != null) pvals.push(prev[s]); });
    var prom = vals.length ? round2_(mean_(vals)) : null;
    var promPrev = pvals.length ? round2_(mean_(pvals)) : null;
    var plan = promoCur[sk] != null ? promoCur[sk] : null;
    var planPrev = promoPrev[sk] != null ? promoPrev[sk] : null;

    function decora(c, v, pv, sub) {
      if (pv != null && Math.abs(cents_(v) - cents_(pv)) >= UMBRAL_CAMBIO * 100) { c.r = 1; c.pv = pv; }
      if (sub !== SUB_PLAN && plan != null) {
        var d = cents_(v) - cents_(plan);
        if (d >= UMBRAL_ICONO * 100) c.a = 1; else if (d <= -UMBRAL_ICONO * 100) c.a = -1;
      }
      if (info.m === 'CN' && sub !== SUB_PLAN && sub !== SUB_PROM && prom != null) {
        var dd = Math.abs(v - prom);
        if (dd >= UMBRAL_GRIS_2 + 1e-9 && dd > UMBRAL_GRIS_2) c.b = 2;
        else if (dd >= UMBRAL_GRIS_1 - 1e-9) c.b = 1;
      }
    }
    var celdas = {};
    celdas[SUB_PLAN] = plan != null ? { v: plan } : null;
    if (celdas[SUB_PLAN]) decora(celdas[SUB_PLAN], plan, planPrev, SUB_PLAN);
    celdas[SUB_PROM] = prom != null ? { v: prom, n: vals.length } : null;
    if (celdas[SUB_PROM]) decora(celdas[SUB_PROM], prom, promPrev, SUB_PROM);
    SUBS_REALES.forEach(function (s) {
      var c = cur[s];
      if (!c) { celdas[s] = null; return; }
      decora(c, c.v, prev[s], s);
      if (prev[s] != null) c.hp = 1;
      if (week[s] != null && !c.inh && Math.abs(cents_(c.v) - cents_(week[s])) >= UMBRAL_CAMBIO * 100) c.pw = week[s];
      celdas[s] = c;
      var ps = porSub[s];
      ps.celdas++;
      if (c.a === -1) { ps.deb++; kpiDeb++; if (plan != null) promoDeb.push({ s: info.s, sub: s, v: c.v, plan: plan, d: round2_(c.v - plan) }); }
      if (c.a === 1) { ps.enc++; kpiEnc++; if (plan != null) promoEnc.push({ s: info.s, sub: s, v: c.v, plan: plan, d: round2_(c.v - plan) }); }
      if (c.r) ps.saltos++;
      if (c.inh) { ps.copias++; ps.desde[c.from] = (ps.desde[c.from] || 0) + 1; }
      if (!c.inh && prom != null) ps.idx.push((c.v / prom - 1) * 100);
      if (!c.inh && prom != null && Math.abs(c.v - prom) > UMBRAL_GRIS_2) {
        ps.alertas++;
        outliers.push({ s: info.s, sub: s, v: c.v, prom: prom, d: round2_(c.v - prom), f: c.f && c.f[0] ? c.f[0].u : '' });
      }
    });
    // dispersión entre subcadenas con dato propio
    var propios = SUBS_REALES.filter(function (s) { return cur[s] && !cur[s].inh; });
    if (propios.length >= 3) {
      var lo = propios[0], hi = propios[0];
      propios.forEach(function (s) { if (cur[s].v < cur[lo].v) lo = s; if (cur[s].v > cur[hi].v) hi = s; });
      dispersion.push({ s: info.s, m: info.m, lo: lo, loV: cur[lo].v, hi: hi, hiV: cur[hi].v, spread: round2_(cur[hi].v - cur[lo].v), n: propios.length });
    }
    matriz.push({ k: sk, s: info.s, m: info.m, c: celdas });
  });
  var ordMarca = { CN: 0, HNK: 1, MERC: 2 };
  matriz.sort(function (a, b) {
    var oa = ordMarca[a.m] == null ? 9 : ordMarca[a.m], ob = ordMarca[b.m] == null ? 9 : ordMarca[b.m];
    if (oa !== ob) return oa - ob;
    return a.s < b.s ? -1 : a.s > b.s ? 1 : 0;
  });

  // 4) KPIs de PDV
  var pdvStat = {}, pdvsSet = {}, rangoMalo = [], novedades = [], novSeen = {}, modaMemo = {};
  sel.forEach(function (r) {
    pdvsSet[r[2]] = 1;
    var ck = r[3] + '|' + r[5];
    if (!(ck in modaMemo)) {
      modaMemo[ck] = modaRes[ck] || null;
    }
    var md = modaMemo[ck];
    if (md) {
      var st = pdvStat[r[2]] = pdvStat[r[2]] || { t: 0, m: 0 };
      st.t++; if (cents_(r[7]) === cents_(md.v)) st.m++;
    }
    if (r[7] < MODA_MIN || r[7] > MODA_MAX) rangoMalo.push({ s: r[6], pdv: r[2], v: r[7], sub: r[3], f: splitFotos_(r[8])[0] || '' });
    if (r[10] && !novSeen[r[9]]) { novSeen[r[9]] = 1; novedades.push({ pdv: r[2], t: r[10], f: fmtYmd_(r[0]), sub: r[3] }); }
  });
  var pdvsTotal = Object.keys(pdvsSet).length;
  var pdvEnModa = 0;
  Object.keys(pdvStat).forEach(function (p) { if (pdvStat[p].t > 0 && pdvStat[p].t === pdvStat[p].m) pdvEnModa++; });

  // 5) Volatilidad: SKU x PDV, relevo actual vs relevo anterior del mismo PDV
  var hist = {};
  valid.forEach(function (r) {
    var k = r[2] + '\u0001' + r[5];
    (hist[k] = hist[k] || []).push(r);
  });
  var volRows = [], volBuckets = {};
  Object.keys(hist).forEach(function (k) {
    var arr = hist[k];
    var enSel = arr.filter(function (r) { return inSel(r[0]); });
    if (!enSel.length) return;
    var lastYmd = 0; enSel.forEach(function (r) { if (r[0] > lastYmd) lastYmd = r[0]; });
    var hoyRow = null; enSel.forEach(function (r) { if (r[0] === lastYmd) hoyRow = r; });
    var antRow = null, antYmd = 0;
    arr.forEach(function (r) { if (r[0] < lastYmd && r[0] >= antYmd) { antYmd = r[0]; antRow = r; } });
    if (!antRow) return;
    var dC = Math.abs(cents_(hoyRow[7]) - cents_(antRow[7]));
    var b = bucketVariacion_(dC);
    if (dC > 0) volBuckets[b] = (volBuckets[b] || 0) + 1;
    if (dC > 20) {
      volRows.push({ m: marcaDe_(hoyRow[5]), s: hoyRow[6], b: b, hoy: hoyRow[7], ant: antRow[7], pdv: hoyRow[2], sub: hoyRow[3], f: fmtYmd_(lastYmd), fa: fmtYmd_(antYmd), d: dC / 100, u: splitFotos_(hoyRow[8])[0] || '' });
      if (porSub[hoyRow[3]]) porSub[hoyRow[3]].alertas++;
    }
  });
  volRows.sort(function (a, b) { return b.d - a.d; });

  // 6) Análisis
  var tablaSub = SUBS_REALES.map(function (s) {
    var ps = porSub[s];
    var pdvs = uniqueCount_(sel.filter(function (r) { return r[3] === s; }).map(function (r) { return r[2]; }));
    var idx = ps.idx.length ? round2_(mean_(ps.idx)) : null;
    return { sub: s, grupo: GRUPO_DE_SUB[s], idx: idx, skus: ps.idx.length, pdvs: pdvs, deb: ps.deb, enc: ps.enc, saltos: ps.saltos, alertas: ps.alertas, copias: ps.copias, desde: ps.desde };
  });
  var conIdx = tablaSub.filter(function (t) { return t.idx != null; });
  var masCara = conIdx.slice().sort(function (a, b) { return b.idx - a.idx; })[0];
  var masBarata = conIdx.slice().sort(function (a, b) { return a.idx - b.idx; })[0];
  dispersion.sort(function (a, b) { return b.spread - a.spread; });
  outliers.sort(function (a, b) { return Math.abs(b.d) - Math.abs(a.d); });
  promoDeb.sort(function (a, b) { return a.d - b.d; });
  promoEnc.sort(function (a, b) { return b.d - a.d; });
  rangoMalo.sort(function (a, b) { return a.v - b.v; });

  var fechaTxt = selDates.length === 1 ? fmtYmd_(selDates[0]) : fmtYmd_(selDates[0]) + ' al ' + fmtYmd_(selDates[selDates.length - 1]) + ' (' + selDates.length + ' días)';
  var nPlan = matriz.filter(function (m) { return m.c[SUB_PLAN]; }).length;
  var resumen = [];
  resumen.push('Se registraron ' + sel.length + ' precios en ' + pdvsTotal + ' puntos de venta (' + fechaTxt + ').');
  if (masCara && masBarata && masCara.sub !== masBarata.sub) {
    resumen.push('Frente al promedio de cada SKU, la subcadena más cara es ' + masCara.sub + ' (' + signed_(masCara.idx) + '%) y la más barata es ' + masBarata.sub + ' (' + signed_(masBarata.idx) + '%).');
  }
  if (nPlan) {
    resumen.push('Contra el plan promocional (' + nPlan + ' SKU con plan): ' + kpiDeb + ' precios por debajo y ' + kpiEnc + ' por encima, con tolerancia de ' + Math.round(UMBRAL_ICONO * 100) + ' ctvs.');
  } else {
    resumen.push('No hay plan promocional cargado para estas fechas, por eso no se calculan desviaciones.');
  }
  var nCop = tablaSub.reduce(function (t, x) { return t + x.copias; }, 0);
  if (nCop) resumen.push(nCop + ' precios se copiaron de otra subcadena de su familia (MAXI→AKI→TITAN, HIPER→MICO→MINI, CORAL↔CORALITO) por no tener relevo en la selección.');
  var nSaltos = volRows.length;
  resumen.push('Alertas: ' + nSaltos + ' saltos de más de 20 ctvs frente al relevo anterior, ' + outliers.length + ' precios a más de $2 del promedio y ' + rangoMalo.length + ' precios fuera del rango válido ($1 a $59).');
  if (dispersion.length) {
    var d0 = dispersion[0];
    resumen.push('Mayor dispersión entre subcadenas: ' + d0.s + ' ($' + d0.loV.toFixed(2) + ' en ' + d0.lo + ' vs $' + d0.hiV.toFixed(2) + ' en ' + d0.hi + ').');
  }

  // «No disponible» de SKU sin ningún precio en la selección (no tienen fila en la matriz, pero sí se muestran en Competencia)
  Object.keys(ndMark).forEach(function (key) {
    var p = key.indexOf('|'), sb = key.slice(0, p), kk = key.slice(p + 1);
    if (skuInfo[kk] || ndRes[kk + '|' + sb]) return;
    if (ndMark[key] == null || ndMark[key] > curDay) ndRes[kk + '|' + sb] = 1;
  });
  return {
    vacio: false,
    layout: LAYOUT,
    curDay: curDay, prevDay: prevDay, weekTxt: weekDay !== null ? fmtYmd_(weekDay) : null,
    curTxt: fmtYmd_(curDay), prevTxt: prevDay !== null ? fmtYmd_(prevDay) : null,
    fechaTxt: fechaTxt, diasSel: selDates.length,
    kpis: { pdv: pdvsTotal, pdvModa: pdvEnModa, debajo: kpiDeb, encima: kpiEnc, precios: sel.length, skus: matriz.length },
    matriz: matriz,
    sinPrecio: sinPrecio,
    nd: ndRes,
    vol: { rows: volRows.slice(0, 600), total: volRows.length, buckets: volBuckets },
    analisis: {
      resumen: resumen,
      porSub: tablaSub,
      dispersion: dispersion.slice(0, 100),
      outliers: outliers.slice(0, 300), outliersTotal: outliers.length,
      promoDeb: promoDeb.slice(0, 300), promoEnc: promoEnc.slice(0, 300),
      rangoMalo: rangoMalo.slice(0, 300), rangoMaloTotal: rangoMalo.length,
      novedades: novedades.slice(0, 300), novedadesTotal: novedades.length
    }
  };
}
function signed_(x) { return (x > 0 ? '+' : '') + x.toFixed(1); }


/** Filtro de fechas reutilizable (año / mes / día; vacío = todos). */
function makeInSel_(f) {
  var A = {}, M = {}, D = {};
  (f.anios || []).forEach(function (x) { A[x] = 1; });
  (f.meses || []).forEach(function (x) { M[x] = 1; });
  (f.dias || []).forEach(function (x) { D[x] = 1; });
  var nA = (f.anios || []).length, nM = (f.meses || []).length, nD = (f.dias || []).length;
  return function (ymd) {
    var p = ymdParts_(ymd);
    return (!nA || A[p.y]) && (!nM || M[p.m]) && (!nD || D[p.d]);
  };
}

/**
 * Detalle de una celda (SKU x subcadena): qué precios hay, cuántos locales están en la moda y cuáles.
 * rows: mismo formato que computeDashboard_.
 */
function detalleCelda_(rows, f, skuKey, sub) {
  var inSel = makeInSel_(f), obs = [], ceros = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r[5] !== skuKey || r[3] !== sub || !inSel(r[0])) continue;
    if (r[7] > 0) obs.push(r); else if (r[11]) ceros.push(r);
  }
  var fam = {}; fam[sub] = obs.map(function (r) { return r[7]; });
  var hermanas = MODA_HERMANAS[sub] || [];
  if (hermanas.length) for (i = 0; i < rows.length; i++) {
    var q = rows[i];
    if (q[5] !== skuKey || hermanas.indexOf(q[3]) < 0 || !(q[7] > 0) || !inSel(q[0])) continue;
    (fam[q[3]] = fam[q[3]] || []).push(q[7]);
  }
  var md = modaHermanas_(sub, function (x) { return fam[x] || null; });
  var items = obs.map(function (r) {
    return { id: r[9], k: r[5], cor: r[11] ? 1 : 0, pdv: r[2], ymd: r[0], d: fmtYmd_(r[0]), p: r[7], m: (md && cents_(r[7]) === cents_(md.v)) ? 1 : 0, f: splitFotos_(r[8]) };
  });
  var itemsCero = ceros.map(function (r) { return { id: r[9], k: r[5], cor: 1, pdv: r[2], ymd: r[0], d: fmtYmd_(r[0]), p: 0, m: 0, f: splitFotos_(r[8]) }; });
  items.sort(function (a, b) {
    return (b.m - a.m) || (a.pdv < b.pdv ? -1 : a.pdv > b.pdv ? 1 : 0) || (b.ymd - a.ymd);
  });
  var distMap = {}, pdvAll = {}, pdvModa = {};
  items.forEach(function (it) {
    var c = cents_(it.p), g = distMap[c] = distMap[c] || { p: it.p, n: 0, set: {} };
    g.n++; g.set[it.pdv] = 1;
    pdvAll[it.pdv] = 1; if (it.m) pdvModa[it.pdv] = 1;
  });
  var dist = Object.keys(distMap).map(function (k) {
    var g = distMap[k]; return { p: g.p, n: g.n, pdvs: Object.keys(g.set).length, m: md && cents_(g.p) === cents_(md.v) ? 1 : 0 };
  }).sort(function (a, b) { return (b.n - a.n) || (a.p - b.p); }).slice(0, 12);
  return {
    moda: md ? md.v : null, n: items.length,
    pdvs: Object.keys(pdvAll).length, pdvsModa: Object.keys(pdvModa).length,
    total: items.length, items: items.slice(0, 600).concat(itemsCero), dist: dist
  };
}


// =====================================================================
// COMPETENCIA: SKU de CN (nuestros) contra la competencia del mismo ml, envase y pack
// =====================================================================
var COMP_SUBS = ['AKI', 'MAXI', 'TITAN', 'HIPER', 'MICO', 'MINI', 'TIA', 'CORAL'];   // columnas de la vista del BI
var HEAD_COMP = ['Orden', 'Grupo', 'SKU'];
// Segmentos manuales [orden, grupo, sku]: los SKU con el mismo nombre de grupo se comparan entre sí.
// La marca (CN = nuestro; Heineken, Amstel, Sol, Biela, Prima = competencia) sale sola del nombre del SKU.
var COMP_DEFAULT = [
  [1, '330 NR x6 · Estándar', 'AMSTEL 330 NR X6'], [2, '330 NR x6 · Estándar', 'PILSENER 330 NR X6'], [3, '330 NR x6 · Estándar', 'CLUB PLATINO 330 NR X6'], [4, '330 NR x6 · Estándar', 'ROYAL 330 LATA X6'],
  [4, '355 lata x6 · Estándar', 'AMSTEL 355 LATA X6'], [5, '355 lata x6 · Estándar', 'PILSENER 355 LATA X6'], [6, '355 lata x6 · Estándar', 'CLUB PLATINO 355 LATA X6'],
  [7, '330 NR x6 · Premium', 'HEINEKEN 330 NR X6'], [8, '330 NR x6 · Premium', 'CLUB PREMIUM 330 NR X6'], [9, '330 NR x6 · Premium', 'ROYAL 330 NR X6'],
  [9, '355 lata x6 · Premium', 'HEINEKEN 355 LATA X6'], [10, '355 lata x6 · Premium', 'CLUB PREMIUM 355 LATA X6'],
  [11, '330 NR x6 · Sol vs Corona', 'SOL 330 NR X6'], [13, '330 NR x6 · Sol vs Corona', 'CORONA 330 NR X6'],
  [14, '355 lata x6 · Biela', 'BIELA LAGER 355 LATA X6'],
  [15, '269 lata x6', 'CLUB PREMIUM 269 LATA X6'], [16, '269 lata x6', 'CORONA 269 X6'], [17, '269 lata x6', 'PILSENER LIGHT 269 LATA X6'],
  [18, '269 lata x6', 'PILSENER 269 LATA X6'], [19, '269 lata x6', 'AMSTEL 269 LATA X6'], [20, '269 lata x6', 'HEINEKEN 269 LATA X6'],
  [21, '330 x6 · Cero', 'HEINEKEN CERO 330 X6'], [22, '330 x6 · Cero', 'CORONA CERO 330 NR X6'],
  [23, '269 lata x6 · Cero', 'HEINEKEN CERO 269 LATA X6'], [24, '269 lata x6 · Cero', 'CORONA CERO 269 LATA X6'],
  [26, '250 NR x10 · Royal', 'ROYAL 250 NR X10'], [28, '250 NR x10 · Royal', 'ROYAL 250 8,5 NR X10'],
  [29, '207 x6 · Coronita', 'CORONITA 207 X6']
];
var ENVASE_POR_ML = { 207: 'NR', 269: 'LATA', 330: 'NR', 355: 'LATA', 473: 'LATA' };   // cuando el nombre no dice LATA ni NR

/** "CLUB PREMIUM 355 LATA X6" -> {ml:355, env:'LATA', pack:6, key:'355|LATA|6', label:'355 ml lata x6'}; null si no trae ml o pack. */
function formatoSku_(skuKey) {
  var t = String(skuKey).toUpperCase();
  var ml = t.match(/\b(\d{3})\b/), pk = t.match(/\bX\s*(\d{1,2})\b/);
  if (!ml || !pk) return null;
  var m = Number(ml[1]), p = Number(pk[1]);
  var env = /\bLATA\b/.test(t) ? 'LATA' : /\bNR\b/.test(t) ? 'NR' : (ENVASE_POR_ML[m] || '');
  return { ml: m, env: env, pack: p, key: m + '|' + env + '|' + p, label: m + ' ml ' + (env === 'LATA' ? 'lata' : env === 'NR' ? 'NR' : '') + (env ? ' ' : '') + 'x' + p };
}

/**
 * matriz: resultado de computeDashboard_().matriz   config: filas [orden, grupo, sku] de la hoja COMPETENCIA
 * Devuelve:
 *   skus   { skuKey: {s, m, cel:{sub:{v,n,pdvs,lo,hi,inh,from}}} }  (precio de cada subcadena, ya con las copias aplicadas)
 *   grupos [{id, nombre, tipo:'M'|'A', def, f:[[skuKey, orden]], refs:{sub:{a,mn,mx,n,q}}}]
 *          refs = precio de la competencia del grupo en cada subcadena (promedio, mínimo, máximo)
 */
function competencia_(matriz, config) {
  var byK = {};
  matriz.forEach(function (m) { byK[m.k] = m; });
  var skus = {}, grupos = [], sinDatos = [], enManual = {};
  function addSku(k) {
    if (skus[k]) return;
    var mx = byK[k], cel = {}, any = false;
    SUBS_REALES.forEach(function (sub) {
      var c = mx && mx.c[sub];
      if (!c) return;
      any = true;
      var x = { v: c.v, n: c.n, pdvs: c.pdvs, lo: c.lo, hi: c.hi, inh: c.inh ? 1 : 0 };
      if (c.inh) x.from = c.from;
      if (c.pv != null) x.pv = c.pv;
      if (c.hp) x.hp = 1;
      if (c.man) { x.man = 1; x.md = c.md; }
      if (c.esc) { x.esc = 1; if (c.orig != null) x.orig = c.orig; if (c.foto) x.foto = c.foto; }
      cel[sub] = x;
    });
    var pl = mx && mx.c[SUB_PLAN], pr = mx && mx.c[SUB_PROM];
    skus[k] = { s: nombreSku_(k), m: marcaDe_(k), cel: cel, any: any, plan: pl ? pl.v : null, prom: pr ? pr.v : null };
  }

  // 1) segmentos manuales (hoja COMPETENCIA)
  var porNombre = {}, orden = [];
  (config || []).forEach(function (r, i) {
    var k = normalizeSku_(r[2]), nombre = String(r[1] == null ? '' : r[1]).trim();
    if (!k || !nombre) return;
    var o = (r[0] === '' || r[0] == null) ? NaN : Number(r[0]);
    var g = porNombre[nombre];
    if (!g) { g = porNombre[nombre] = { id: 'M:' + nombre, nombre: nombre, tipo: 'M', def: 1, f: [], i: i }; orden.push(g); }
    g.f.push([k, isFinite(o) ? o : null, i]);
    enManual[k] = 1;
    addSku(k);
    if (!skus[k].any && sinDatos.indexOf(skus[k].s) < 0) sinDatos.push(skus[k].s);
  });
  orden.forEach(function (g) {
    g.f.sort(function (a, b) { return ((a[1] == null ? 1e9 : a[1]) - (b[1] == null ? 1e9 : b[1])) || (a[2] - b[2]); });
    g.min = g.f.length && g.f[0][1] != null ? g.f[0][1] : 1e9;
  });
  orden.sort(function (a, b) { return (a.min - b.min) || (a.i - b.i); });
  grupos = orden;

  // 2) formatos automáticos: mismo ml + envase + pack, todas las marcas con precio
  var fmt = {};
  matriz.forEach(function (m) {
    var f = formatoSku_(m.k);
    if (!f) return;
    var g = fmt[f.key] = fmt[f.key] || { f: f, ks: [] };
    g.ks.push(m.k);
  });
  Object.keys(fmt).map(function (k) { return fmt[k]; }).sort(function (a, b) {
    return (a.f.ml - b.f.ml) || (a.f.pack - b.f.pack) || (a.f.env < b.f.env ? -1 : a.f.env > b.f.env ? 1 : 0);
  }).forEach(function (g) {
    var cn = g.ks.filter(function (k) { return marcaDe_(k) === 'CN'; }), comp = g.ks.filter(function (k) { return marcaDe_(k) !== 'CN'; });
    if (!cn.length || !comp.length) return;               // sin los dos lados no hay comparación
    g.ks.sort(function (a, b) {
      var ca = marcaDe_(a) === 'CN' ? 1 : 0, cb = marcaDe_(b) === 'CN' ? 1 : 0;
      return (ca - cb) || (a < b ? -1 : a > b ? 1 : 0);
    });
    g.ks.forEach(addSku);
    var nuevo = cn.some(function (k) { return !enManual[k]; });
    grupos.push({ id: 'A:' + g.f.key, nombre: 'Formato ' + g.f.label + ' · todas las marcas', tipo: 'A', def: 0, f: g.ks.map(function (k) { return [k, null]; }) });
  });

  // 3) referencia de la competencia por grupo y subcadena
  grupos.forEach(function (g) {
    var refs = {};
    g.f.forEach(function (x) {
      var sk = skus[x[0]];
      if (sk.m === 'CN') return;
      SUBS_REALES.forEach(function (sub) {
        var c = sk.cel[sub];
        if (!c) return;
        var r = refs[sub] = refs[sub] || { vals: [], q: [] };
        r.vals.push(c.v); r.q.push([sk.s, c.v]);
      });
    });
    g.refs = {};
    Object.keys(refs).forEach(function (sub) {
      var r = refs[sub];
      g.refs[sub] = { a: round2_(mean_(r.vals)), mn: Math.min.apply(null, r.vals), mx: Math.max.apply(null, r.vals), n: r.vals.length, q: r.q.slice(0, 4) };
    });
    g.f = g.f.map(function (x) { return [x[0], x[1]]; });
    delete g.i; delete g.min;
  });
  Object.keys(skus).forEach(function (k) { delete skus[k].any; });

  var subs = COMP_SUBS.map(function (s) { return { id: s, x: 0 }; });
  SUBS_REALES.forEach(function (s) { if (COMP_SUBS.indexOf(s) < 0) subs.push({ id: s, x: 1 }); });
  return { grupos: grupos, skus: skus, subs: subs, sinDatos: sinDatos };
}


// =====================================================================
// ENCUESTAS EN BLANCO: encuestas subidas sin ningún precio
// rows: [ymd, id, cadena, pdv, sub, empleado, hora]
var VAC_MAX_FILAS = 3000;
function vacias_(rows, f) {
  var inSel = makeInSel_(f), por = {}, lista = [], noVig = 0, total = 0, dates = {};
  SUBS_REALES.forEach(function (s) { por[s] = 0; });
  rows.forEach(function (r) {
    if (!inSel(r[0])) return;
    if (!(r[4] in por)) { noVig++; return; }
    por[r[4]]++; total++; dates[r[0]] = 1;
    lista.push({ sub: r[4], cad: r[2], pdv: r[3], emp: r[5], hora: r[6], d: fmtYmd_(r[0]), ymd: r[0], id: r[1] });
  });
  lista.sort(function (a, b) {
    return (a.sub < b.sub ? -1 : a.sub > b.sub ? 1 : 0) || (b.ymd - a.ymd) || (a.hora < b.hora ? 1 : a.hora > b.hora ? -1 : 0) || (a.pdv < b.pdv ? -1 : a.pdv > b.pdv ? 1 : 0);
  });
  var subs = SUBS_REALES.map(function (s) { return { grupo: GRUPO_DE_SUB[s], sub: s, vac: por[s] }; })
    .sort(function (a, b) { return (a.grupo < b.grupo ? 1 : a.grupo > b.grupo ? -1 : 0) || (a.sub < b.sub ? -1 : a.sub > b.sub ? 1 : 0); });
  var ds = Object.keys(dates).map(Number).sort(function (a, b) { return a - b; });
  return {
    fechaTxt: !ds.length ? '' : ds.length === 1 ? fmtYmd_(ds[0]) : fmtYmd_(ds[0]) + ' al ' + fmtYmd_(ds[ds.length - 1]) + ' (' + ds.length + ' días)',
    subs: subs, total: total, noVigente: noVig, filas: lista.slice(0, VAC_MAX_FILAS), recortado: lista.length > VAC_MAX_FILAS
  };
}

/**
 * Locales visitados en una subcadena (selección actual) y si levantaron precio del SKU `k`.
 * rows: filas de precios; vac: encuestas en blanco [ymd, id, cad, pdv, sub, emp, hora].
 * Las encuestas con precios no guardan encuestador ni hora; solo las en blanco los traen.
 */
var VIS_MAX_FILAS = 500;
function visitas_(rows, vac, f, sub, k) {
  var inSel = makeInSel_(f), por = {}, ids = [], dates = {};
  rows.forEach(function (r) {
    if (r[3] !== sub || !inSel(r[0]) || !(r[7] > 0)) return;
    var v = por[r[9]];
    if (!v) { v = por[r[9]] = { id: r[9], ymd: r[0], cad: r[1], pdv: r[2], n: 0, tiene: 0, emp: '', hora: '', blanco: 0 }; ids.push(r[9]); }
    v.n++; if (r[5] === k) v.tiene = 1;
  });
  (vac || []).forEach(function (r) {
    if (r[4] !== sub || !inSel(r[0]) || por[r[1]]) return;
    por[r[1]] = { id: r[1], ymd: r[0], cad: r[2], pdv: r[3], n: 0, tiene: 0, emp: r[5], hora: r[6], blanco: 1 };
    ids.push(r[1]);
  });
  var lista = ids.map(function (id) { var v = por[id]; dates[v.ymd] = 1; v.d = fmtYmd_(v.ymd); return v; });
  var sin = lista.filter(function (v) { return !v.tiene; }).length, blancos = lista.filter(function (v) { return v.blanco; }).length;
  lista.sort(function (a, b) {
    return (a.tiene - b.tiene) || (b.blanco - a.blanco) || (a.pdv < b.pdv ? -1 : a.pdv > b.pdv ? 1 : 0) || (b.ymd - a.ymd);
  });
  var ds = Object.keys(dates).map(Number).sort(function (a, b) { return a - b; });
  return {
    fechaTxt: !ds.length ? '' : ds.length === 1 ? fmtYmd_(ds[0]) : fmtYmd_(ds[0]) + ' al ' + fmtYmd_(ds[ds.length - 1]) + ' (' + ds.length + ' días)',
    total: lista.length, sin: sin, blancos: blancos, filas: lista.slice(0, VIS_MAX_FILAS), recortado: lista.length > VIS_MAX_FILAS
  };
}

// =====================================================================
// AUDITORÍA: encuestas por subcadena y precios sin foto
// =====================================================================
var AUD_MAX_FILAS = 3000;

/**
 * rows: mismo formato que computeDashboard_.  Cuenta las encuestas (ID único) y los PDV de cada subcadena en la selección
 * y lista los precios que no traen foto. "m" = 1 cuando el precio es la moda de su celda (el que se ve en Control de precios).
 */
function auditoria_(rows, f, emp) {
  emp = emp || {};
  var inSel = makeInSel_(f), sel = [], noVig = {}, i;
  for (i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (!(r[7] > 0) || !inSel(r[0])) continue;
    if (r[3] === 'no vigente') { noVig[r[9]] = 1; continue; }
    sel.push(r);
  }
  var por = {}, allEnc = {}, allPdv = {};
  SUBS_REALES.forEach(function (s) { por[s] = { enc: {}, pdv: {}, n: 0, sf: 0 }; });
  var cell = {};
  sel.forEach(function (r) {
    var a = por[r[3]]; if (!a) return;
    a.enc[r[9]] = 1; a.pdv[r[2]] = 1; a.n++;
    allEnc[r[9]] = 1; allPdv[r[2]] = 1;
    var k = r[3] + '|' + r[5];
    (cell[k] = cell[k] || []).push(r[7]);
  });
  // Un precio (subcadena + SKU + valor) solo se pide si NINGUNA encuesta que lo reportó tiene foto,
  // y se lista únicamente la encuesta más reciente (mayor ID), que es la que el mercaderista aún puede recuperar.
  var modaC = {}, lista = [], sfTotal = 0, sfModa = 0, grp = {};
  function masNueva_(x, y) {
    var nx = Number(x), ny = Number(y);
    if (isFinite(nx) && isFinite(ny) && nx !== ny) return nx > ny;
    return String(x) > String(y);
  }
  sel.forEach(function (r) {
    if (!por[r[3]]) return;
    var g = r[3] + '|' + r[5] + '|' + cents_(r[7]), e = grp[g] || (grp[g] = { foto: false, best: null, n: 0 });
    e.n++;
    if (r[8] && splitFotos_(r[8]).length) { e.foto = true; return; }
    if (!e.best || r[0] > e.best[0] || (r[0] === e.best[0] && masNueva_(r[9], e.best[9]))) e.best = r;
  });
  Object.keys(grp).forEach(function (g) {
    var e = grp[g]; if (e.foto || !e.best) return;
    var r = e.best, a = por[r[3]];
    a.sf++; sfTotal++;
    var k = r[3] + '|' + r[5];
    if (!(k in modaC)) { var md = modaHermanas_(r[3], function (x) { return cell[x + '|' + r[5]] || null; }); modaC[k] = md ? cents_(md.v) : null; }
    var esModa = modaC[k] !== null && cents_(r[7]) === modaC[k] ? 1 : 0;
    if (esModa) sfModa++;
    lista.push({ sub: r[3], cad: r[1], pdv: r[2], k: r[5], s: r[6], p: r[7], d: fmtYmd_(r[0]), id: r[9], m: esModa, n: e.n, emp: emp[String(r[9])] || '' });
  });
  lista.sort(function (a, b) {
    return (b.m - a.m) || (a.sub < b.sub ? -1 : a.sub > b.sub ? 1 : 0) || (a.pdv < b.pdv ? -1 : a.pdv > b.pdv ? 1 : 0) || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0);
  });
  // mismo orden que la tabla del BI: cadena descendente, subcadena ascendente
  var subs = SUBS_REALES.map(function (s) {
    var a = por[s];
    return { grupo: GRUPO_DE_SUB[s], sub: s, enc: Object.keys(a.enc).length, pdv: Object.keys(a.pdv).length, precios: a.n, sinFoto: a.sf };
  }).sort(function (a, b) { return (a.grupo < b.grupo ? 1 : a.grupo > b.grupo ? -1 : 0) || (a.sub < b.sub ? -1 : a.sub > b.sub ? 1 : 0); });
  var dates = {}; sel.forEach(function (r) { dates[r[0]] = 1; });
  var ds = Object.keys(dates).map(Number).sort(function (a, b) { return a - b; });
  return {
    fechaTxt: !ds.length ? '' : ds.length === 1 ? fmtYmd_(ds[0]) : fmtYmd_(ds[0]) + ' al ' + fmtYmd_(ds[ds.length - 1]) + ' (' + ds.length + ' días)',
    subs: subs,
    total: { enc: Object.keys(allEnc).length, pdv: Object.keys(allPdv).length, precios: sel.length, sinFoto: sfTotal },
    noVigente: Object.keys(noVig).length,
    sinFoto: { total: sfTotal, moda: sfModa, rows: lista.slice(0, AUD_MAX_FILAS) }
  };
}
