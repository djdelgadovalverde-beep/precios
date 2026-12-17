/* Emula la parte de Google Apps Script que usa el servidor original (SpreadsheetApp, Utilities, ...),
   guardando las hojas en Supabase mediante PPStore. El código del servidor (server.js) se ejecuta tal cual. */
(function (G) {
  var CH = G.PPStore.CH, sheets = {}, tombs = {}, tombsOrig = {}, built = false, curUser = 'admin', props = {};

  function Sheet(name, rows, nchunks) { this.name = name; this.rows = rows || []; this.nchunks = nchunks || 0; this.dirty = {}; this.isNew = false; this.def = G.PPStore.mapa(name); this.orig = []; }
  var SP = Sheet.prototype;
  SP.getName = function () { return this.name; };
  SP.markRow = function (i) { this.dirty[Math.floor(i / CH)] = 1; };
  SP.trim = function () {
    var r = this.rows;
    while (r.length) {
      var row = r[r.length - 1], vacia = true;
      for (var j = 0; j < row.length; j++) if (row[j] !== '' && row[j] != null) { vacia = false; break; }
      if (!vacia) break;
      this.markRow(r.length - 1); r.pop();
    }
  };
  SP.getLastRow = function () { this.trim(); return this.rows.length; };
  SP.getLastColumn = function () { var r = this.rows[0] || [], n = r.length; while (n > 0 && (r[n - 1] === '' || r[n - 1] == null)) n--; return n; };
  SP.getMaxRows = function () { return 1e9; };
  SP.insertRowsAfter = function () { return this; };
  SP.setFrozenRows = function () { return this; };
  SP.getRange = function (r, c, nr, nc) { return new Range(this, r, c, nr || 1, nc || 1); };

  function Range(sh, r, c, nr, nc) { this.sh = sh; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
  var RP = Range.prototype;
  ['setNumberFormat', 'setFontWeight', 'setFontColor', 'setBackground', 'setHorizontalAlignment', 'setWrap'].forEach(function (m) { RP[m] = function () { return this; }; });
  RP.getValues = function () {
    var out = [], rows = this.sh.rows;
    for (var i = 0; i < this.nr; i++) {
      var src = rows[this.r - 1 + i] || [], row = new Array(this.nc);
      for (var j = 0; j < this.nc; j++) { var v = src[this.c - 1 + j]; row[j] = v == null ? '' : v; }
      out.push(row);
    }
    return out;
  };
  RP.getDisplayValues = RP.getValues;
  RP.getValue = function () { return this.getValues()[0][0]; };
  function norm(v) { if (v == null) return ''; if (v instanceof Date) return Utilities.formatDate(v, 'x', 'yyyy-MM-dd HH:mm'); return v; }
  RP.setValues = function (vals) {
    var sh = this.sh, rows = sh.rows;
    for (var i = 0; i < vals.length; i++) {
      var ri = this.r - 1 + i;
      while (rows.length <= ri) rows.push([]);
      var row = rows[ri], v = vals[i];
      for (var j = 0; j < v.length; j++) { var cj = this.c - 1 + j; while (row.length < cj) row.push(''); row[cj] = norm(v[j]); }
      sh.markRow(ri);
    }
    return this;
  };
  RP.setValue = function (v) {
    var m = []; for (var i = 0; i < this.nr; i++) { var r = []; for (var j = 0; j < this.nc; j++) r.push(v); m.push(r); }
    return this.setValues(m);
  };
  RP.clearContent = function () {
    var rows = this.sh.rows;
    for (var i = 0; i < this.nr; i++) {
      var ri = this.r - 1 + i; if (ri >= rows.length) break;
      var row = rows[ri];
      for (var j = 0; j < this.nc; j++) if (this.c - 1 + j < row.length) row[this.c - 1 + j] = '';
      this.sh.markRow(ri);
    }
    this.sh.trim();
    return this;
  };

  var SS = {
    getSheetByName: function (n) { return sheets[n] || null; },
    getSheets: function () { return Object.keys(sheets).map(function (k) { return sheets[k]; }); },
    insertSheet: function (n) {
      if (sheets[n]) throw new Error('Ya existe la hoja ' + n);
      var s = new Sheet(n, [], tombs[n] || 0); delete tombs[n]; if (tombsOrig[n]) { s.orig = tombsOrig[n]; delete tombsOrig[n]; } s.isNew = true; s.dirty[0] = 1; sheets[n] = s; return s;
    },
    deleteSheet: function (sh) { tombs[sh.name] = sh.nchunks; if (sh.def) tombsOrig[sh.name] = sh.orig; delete sheets[sh.name]; }
  };
  G.SpreadsheetApp = { openById: function () { return SS; } };

  function pad(n) { return ('0' + n).slice(-2); }
  G.Utilities = {
    formatDate: function (d, tz, fmt) {
      var t = new Date(d.getTime() - 5 * 3600000);   // America/Guayaquil (UTC-5, sin horario de verano)
      return fmt.replace('yyyy', t.getUTCFullYear()).replace('MM', pad(t.getUTCMonth() + 1)).replace('dd', pad(t.getUTCDate()))
        .replace('HH', pad(t.getUTCHours())).replace('mm', pad(t.getUTCMinutes())).replace('ss', pad(t.getUTCSeconds()));
    },
    base64Encode: function () { throw new Error('no disponible'); }, base64Decode: function () { throw new Error('no disponible'); },
    newBlob: function () { throw new Error('no disponible'); }, gzip: function () { throw new Error('no disponible'); }, ungzip: function () { throw new Error('no disponible'); }
  };
  G.Session = { getScriptTimeZone: function () { return 'America/Guayaquil'; }, getActiveUser: function () { return { getEmail: function () { return curUser; } }; } };
  G.PropertiesService = { getScriptProperties: function () { return { getProperty: function (k) { return props[k] == null ? null : props[k]; }, setProperty: function (k, v) { props[k] = String(v); } }; } };
  G.CacheService = { getScriptCache: function () { return { get: function () { return null; }, getAll: function () { return {}; }, put: function () { }, putAll: function () { }, remove: function () { } }; } };
  G.LockService = { getScriptLock: function () { return { waitLock: function () { }, releaseLock: function () { } }; } };

  function build() {
    var snap = G.PPStore.snapshot(), old = sheets;
    sheets = {};
    Object.keys(snap).forEach(function (n) {
      var s = sheets[n] = new Sheet(n, snap[n].rows, snap[n].nchunks);
      if (s.def && snap[n].tabla) for (var i = 1; i < s.rows.length; i++) s.orig[i] = JSON.stringify(G.PPStore.norm(s.def, s.rows[i]));
    });
    tombs = {}; tombsOrig = {}; built = true; old = null;
  }

  function flush() {
    var up = [], del = [], tb = [];
    Object.keys(sheets).forEach(function (n) {
      var s = sheets[n];
      if (s.def) {   // hoja que vive en una tabla real: solo se envían las filas que cambiaron
        var total = s.rows.length, ch = [], lim = Math.max(total, s.orig.length);
        for (var i = 1; i < total; i++) {
          if (!s.isNew && !s.dirty[Math.floor(i / CH)]) continue;
          var js = JSON.stringify(G.PPStore.norm(s.def, s.rows[i]));
          if (js !== s.orig[i]) { ch.push({ nro: i, row: s.rows[i], js: js }); }
        }
        var desde = s.orig.length > total ? Math.max(total, 1) : null;
        if (ch.length || desde != null || s.isNew) {
          tb.push({ hoja: n, up: ch, desde: desde, rows: s.rows.slice(1).map(function (r) { return G.PPStore.norm(s.def, r); }), _s: s, _ch: ch, _total: total });
        }
        s.dirty = {}; s.isNew = false;
        return;
      }
      var total = Math.max(1, Math.ceil(s.rows.length / CH)), cs = Object.keys(s.dirty).map(Number).filter(function (c) { return c < total; });
      if (s.isNew && cs.indexOf(0) < 0) cs.push(0);
      cs.forEach(function (c) { up.push({ hoja: n, chunk: c, filas: s.rows.slice(c * CH, (c + 1) * CH) }); });
      if (total < s.nchunks) del.push({ hoja: n, desde: total });
      s.nchunks = Math.max(total, s.nchunks > total ? total : total); s.dirty = {}; s.isNew = false;
    });
    Object.keys(tombs).forEach(function (n) { if (G.PPStore.mapa(n)) tb.push({ hoja: n, borrarHoja: true }); else del.push({ hoja: n, desde: 0 }); });
    tombs = {}; tombsOrig = {};
    if (!up.length && !del.length && !tb.length) return Promise.resolve();
    return (up.length || del.length ? G.PPStore.push(up, del) : Promise.resolve()).then(function () {
      if (!tb.length) return;
      return G.PPStore.pushTablas(tb).then(function () {
        tb.forEach(function (c) {
          if (!c._s) return;
          var s = c._s; s.orig.length = Math.min(s.orig.length, c._total);
          c._ch.forEach(function (x) { s.orig[x.nro] = x.js; });
        });
      });
    });
  }

  var cola = Promise.resolve();
  /* Importa hojas completas { nombre: filas[][] } (respaldo del Google Sheet); reemplaza las que existan. */
  G.ppImport = function (mapa, onProgress) {
    var tarea = cola.then(function () {
      return G.PPStore.pull(true, onProgress).then(function (changed) {
        if (!built || changed) build();
        Object.keys(mapa).forEach(function (n) {
          var rows = mapa[n], old = sheets[n], s = new Sheet(n, rows, old ? old.nchunks : (tombs[n] || 0));
          if (old && old.def) s.orig = old.orig; else if (tombsOrig[n]) s.orig = tombsOrig[n];
          s.isNew = true; for (var c = 0; c * CH < Math.max(rows.length, 1); c++) s.dirty[c] = 1;
          sheets[n] = s; delete tombs[n];
        });
        return flush().then(function () { return Object.keys(mapa).length; }, function (e) { built = false; G.PPStore.reset(); throw e; });
      });
    });
    cola = tarea.catch(function () { });
    return tarea;
  };
  /* Ejecuta una función del servidor original; devuelve una promesa con su resultado. */
  G.ppCall = function (fn, args, onProgress) {
    var tarea = cola.then(function () {
      var F = G.PPServer && G.PPServer[fn]; if (typeof F !== 'function') throw new Error('Función desconocida: ' + fn);
      return G.PPStore.pull(false, onProgress).then(function (changed) {
        if (!built || changed) build();
        curUser = G.PPStore.user() || 'admin';
        var r = F.apply(null, args), res = r === undefined ? null : JSON.parse(JSON.stringify(r));
        return flush().then(function () { return res; }, function (e) { built = false; G.PPStore.reset(); throw e; });
      });
    });
    cola = tarea.catch(function () { });
    return tarea;
  };
})(window);
