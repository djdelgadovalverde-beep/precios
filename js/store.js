/* Capa Supabase: login con sesión recordada + almacenamiento de hojas (tabla pp_hojas) con caché en IndexedDB. */
(function () {
  var C = window.PP_CONFIG, SK = 'pp.session', CH = 1500;
  var session = null, user = '';

  function lsGet(k) { try { return localStorage.getItem(k) || sessionStorage.getItem(k); } catch (e) { return null; } }
  function saveSession(s, recordar) {
    session = s;
    try { localStorage.removeItem(SK); sessionStorage.removeItem(SK); (recordar === false ? sessionStorage : localStorage).setItem(SK, JSON.stringify(s)); } catch (e) { /* sin almacenamiento */ }
  }
  function clearSession() { session = null; try { localStorage.removeItem(SK); sessionStorage.removeItem(SK); } catch (e) { } }

  function authCall(path, body) {
    return fetch(C.SUPABASE_URL + '/auth/v1/' + path, { method: 'POST', headers: { apikey: C.SUPABASE_ANON, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error_description || j.msg || j.message || 'Error de acceso'); return j; }); });
  }
  function toSession(j) { return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (j.expires_in || 3600), usuario: (j.user && j.user.user_metadata && j.user.user_metadata.usuario) || user || 'admin' }; }

  function login(usuario, clave, recordar) {
    usuario = String(usuario || '').trim().toLowerCase();
    var email = usuario.indexOf('@') > 0 ? usuario : usuario + '@' + C.EMAIL_DOMAIN;
    return authCall('token?grant_type=password', { email: email, password: clave }).then(function (j) {
      user = usuario.split('@')[0]; var s = toSession(j); s.usuario = user; saveSession(s, recordar); return s;
    }).catch(function (e) { if (/invalid/i.test(e.message)) throw new Error('Usuario o contraseña incorrectos.'); throw e; });
  }
  function refresh() {
    if (!session) return Promise.reject(new Error('Sin sesión'));
    var inLocal = !!localStorage.getItem(SK);
    return authCall('token?grant_type=refresh_token', { refresh_token: session.refresh_token }).then(function (j) {
      var s = toSession(j); s.usuario = session.usuario; saveSession(s, inLocal); return s;
    });
  }
  /* Restaura la sesión guardada; si el token venció lo renueva. Devuelve usuario o null. */
  function restore() {
    var raw = lsGet(SK); if (!raw) return Promise.resolve(null);
    try { session = JSON.parse(raw); } catch (e) { clearSession(); return Promise.resolve(null); }
    user = session.usuario || 'admin';
    if (session.expires_at - 60 > Date.now() / 1000) return Promise.resolve(user);
    return refresh().then(function () { return user; }, function (e) { if (/network|fetch|failed/i.test(e.message)) return user; clearSession(); return null; });
  }
  function token() {
    if (!session) return Promise.reject(new Error('Sesión cerrada'));
    if (session.expires_at - 60 > Date.now() / 1000) return Promise.resolve(session.access_token);
    return refresh().then(function (s) { return s.access_token; });
  }
  function logout() { clearSession(); try { indexedDB.deleteDatabase('pp-cache'); } catch (e) { } }

  function rest(path, opt) {
    return token().then(function (t) {
      opt = opt || {};
      var h = { apikey: C.SUPABASE_ANON, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' };
      for (var k in (opt.headers || {})) h[k] = opt.headers[k];
      return fetch(C.SUPABASE_URL + '/rest/v1/' + path, { method: opt.method || 'GET', headers: h, body: opt.body }).then(function (r) {
        if (r.status === 401) { clearSession(); location.reload(); throw new Error('Sesión vencida'); }
        if (!r.ok) return r.text().then(function (x) { throw new Error('Supabase ' + r.status + ': ' + x.slice(0, 200)); });
        return r.text().then(function (t) { var d = t ? JSON.parse(t) : null; return opt.full ? { data: d, cr: r.headers.get('content-range') || '' } : d; });
      });
    });
  }

  /* ---------- IndexedDB (caché de fragmentos) ---------- */
  var idb = null;
  function idbOpen() {
    if (idb) return idb;
    idb = new Promise(function (res) {
      try {
        var q = indexedDB.open('pp-cache', 1);
        q.onupgradeneeded = function () { q.result.createObjectStore('ch'); };
        q.onsuccess = function () { res(q.result); };
        q.onerror = function () { res(null); };
      } catch (e) { res(null); }
    });
    return idb;
  }
  function idbAll() {
    return idbOpen().then(function (db) {
      if (!db) return {};
      return new Promise(function (res) {
        var out = {}, tx = db.transaction('ch', 'readonly'), c = tx.objectStore('ch').openCursor();
        c.onsuccess = function () { var x = c.result; if (x) { out[x.key] = x.value; x.continue(); } else res(out); };
        c.onerror = function () { res({}); };
      });
    });
  }
  function idbWrite(puts, dels) {
    return idbOpen().then(function (db) {
      if (!db) return;
      return new Promise(function (res) {
        var tx = db.transaction('ch', 'readwrite'), s = tx.objectStore('ch');
        puts.forEach(function (p) { s.put(p.v, p.k); });
        dels.forEach(function (k) { s.delete(k); });
        tx.oncomplete = tx.onerror = tx.onabort = function () { res(); };
      });
    });
  }

  /* ---------- Hojas ---------- */
  var remote = {};   // "hoja|chunk" -> { hoja, chunk, ver, filas }
  var tdata = {};    // "T:tabla|hoja" -> { tabla, hoja, ver, rows } (filas de las tablas reales, sin la fila de encabezado)
  function key(h, c) { return h + '|' + c; }
  var loaded = false, lastCheck = 0;

  function pool(tasks, n) {
    var i = 0, out = [];
    function next() { if (i >= tasks.length) return Promise.resolve(); var t = tasks[i++]; return t().then(function (r) { out.push(r); return next(); }); }
    var ws = []; for (var k = 0; k < n; k++) ws.push(next());
    return Promise.all(ws).then(function () { return out; });
  }

  /* Sincroniza con el servidor: devuelve { hojas: {nombre: filas[][] }, cambios: bool } */
  function pull(force, onProgress) {
    var p = loaded ? Promise.resolve() : idbAll().then(function (all) { for (var k in all) { if (k.indexOf('T:') === 0) tdata[k] = all[k]; else remote[k] = all[k]; } });
    return p.then(function () {
      if (loaded && !force && Date.now() - lastCheck < 2500) return false;
      return rest('pp_hojas?select=hoja,chunk,ver&order=hoja,chunk&limit=100000');
    }).then(function (meta) {
      if (meta === false) return false;
      lastCheck = Date.now();
      var seen = {}, need = {}, changed = false, borrar = [];
      meta.forEach(function (m) {
        if (mapa(m.hoja)) return;   // esa hoja ya vive en una tabla real: se ignora la copia vieja de pp_hojas
        var k = key(m.hoja, m.chunk); seen[k] = 1;
        if (!remote[k] || String(remote[k].ver) !== String(m.ver)) { (need[m.hoja] = need[m.hoja] || []).push(m.chunk); }
      });
      Object.keys(remote).forEach(function (k) { if (!seen[k]) { delete remote[k]; borrar.push(k); changed = true; } });
      var tasks = [], total = 0, hecho = 0;
      Object.keys(need).forEach(function (h) {
        var cs = need[h];
        for (var i = 0; i < cs.length; i += 3) (function (grupo) {
          total += grupo.length;
          tasks.push(function () {
            return rest('pp_hojas?select=hoja,chunk,ver,filas&hoja=eq.' + encodeURIComponent(h) + '&chunk=in.(' + grupo.join(',') + ')').then(function (rows) {
              rows.forEach(function (r) { remote[key(r.hoja, r.chunk)] = r; });
              hecho += grupo.length; if (onProgress) onProgress(hecho, total);
              return rows;
            });
          });
        })(cs.slice(i, i + 3));
      });
      return pool(tasks, 4).then(function (res) {
        var puts = []; res.forEach(function (rs) { rs.forEach(function (r) { puts.push({ k: key(r.hoja, r.chunk), v: r }); changed = true; }); });
        idbWrite(puts, borrar);
        return pullTablas(onProgress).then(function (c2) { loaded = true; return changed || c2; });
      });
    });
  }
  /* ---------- Tablas reales: cada hoja del servidor es una tabla con columnas tipadas; una fila de la hoja = una fila de la tabla ---------- */
  var TB = window.PP_TABLAS || [], RXC = {};
  function mapa(hoja) {
    for (var i = 0; i < TB.length; i++) {
      var t = TB[i];
      if (t.rx) { var r = RXC[t.hoja] || (RXC[t.hoja] = new RegExp(t.hoja)); if (r.test(hoja)) return t; } else if (t.hoja === hoja) return t;
    }
    return null;
  }
  function porTabla(tabla) { for (var i = 0; i < TB.length; i++) if (TB[i].tabla === tabla) return TB[i]; return null; }
  function tk(tabla, hoja) { return 'T:' + tabla + '|' + (hoja || ''); }
  /* valor de la hoja -> valor normalizado (el mismo que vuelve de la tabla) */
  function celda(t, v) {
    if (t === 't') return v == null ? '' : (typeof v === 'string' ? v : String(v));
    if (v == null || v === '') return '';
    if (t === 'd') { v = String(v); return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : ''; }
    var n = Number(v); return isNaN(n) ? '' : n;
  }
  function norm(def, row) { var o = new Array(def.cols.length); for (var j = 0; j < o.length; j++) o[j] = celda(def.cols[j][2], row[j]); return o; }
  function aReg(def, hoja, nro, row) {
    var r = { nro: nro }; if (def.part) r.hoja = hoja;
    for (var j = 0; j < def.cols.length; j++) { var c = def.cols[j], v = celda(c[2], row[j]); r[c[1]] = (c[2] !== 't' && v === '') ? null : v; }
    return r;
  }
  function deReg(def, r) {
    var o = new Array(def.cols.length);
    for (var j = 0; j < o.length; j++) { var c = def.cols[j], v = r[c[1]]; o[j] = v == null ? '' : (c[2] === 't' || c[2] === 'd' ? v : Number(v)); }
    return o;
  }
  var PAG = 1000;
  function cargarTabla(v, onPage) {
    var def = porTabla(v.tabla); if (!def) return Promise.resolve(null);
    var sel = 'nro,' + def.cols.map(function (c) { return c[1]; }).join(','), fil = def.part ? '&hoja=eq.' + encodeURIComponent(v.hoja) : '';
    var base = v.tabla + '?select=' + sel + fil + '&order=nro&limit=' + PAG;
    return rest(base + '&offset=0', { full: true, headers: { Prefer: 'count=exact' } }).then(function (r0) {
      var m = /\/(\d+)$/.exec(r0.cr), total = m ? Number(m[1]) : r0.data.length, pages = [r0.data], tasks = [];
      for (var off = PAG; off < total; off += PAG) (function (o, ix) { tasks.push(function () { return rest(base + '&offset=' + o).then(function (d) { pages[ix] = d; if (onPage) onPage(); return d; }); }); })(off, off / PAG);
      if (onPage) onPage();
      return pool(tasks, 4).then(function () {
        var rows = [], maxn = 0;
        pages.forEach(function (pg) { pg.forEach(function (r) { rows[r.nro - 1] = deReg(def, r); if (r.nro > maxn) maxn = r.nro; }); });
        for (var i = 0; i < maxn; i++) if (!rows[i]) rows[i] = norm(def, []);
        return { k: tk(v.tabla, v.hoja), tabla: v.tabla, hoja: v.hoja, ver: v.ver, rows: rows, total: total };
      });
    });
  }
  function pullTablas(onProgress) {
    return rest('pp_versiones?select=tabla,hoja,ver&limit=10000').then(function (vs) {
      var seen = {}, need = [], changed = false, borrar = [];
      vs.forEach(function (v) { var k = tk(v.tabla, v.hoja); seen[k] = 1; var c = tdata[k]; if (!c || String(c.ver) !== String(v.ver)) need.push(v); });
      Object.keys(tdata).forEach(function (k) { if (!seen[k]) { delete tdata[k]; borrar.push(k); changed = true; } });
      var hecho = 0, tot = need.length;
      var tasks = need.map(function (v) { return function () { return cargarTabla(v).then(function (r) { hecho++; if (onProgress) onProgress(hecho, tot); return r; }); }; });
      return pool(tasks, 2).then(function (res) {
        var puts = [];
        res.forEach(function (r) { if (!r) return; tdata[r.k] = { tabla: r.tabla, hoja: r.hoja, ver: r.ver, rows: r.rows }; puts.push({ k: r.k, v: tdata[r.k] }); changed = true; });
        idbWrite(puts, borrar);
        return changed;
      });
    });
  }
  /* Guarda cambios de tablas: [{ hoja, up:[{nro,row}], desde:(nro desde el que se borra)|null, borrarHoja:bool, rows: filas de datos finales }] */
  function pushTablas(cambios) {
    var ver = Date.now(), tasks = [], puts = [], dels = [];
    cambios.forEach(function (c) {
      var def = mapa(c.hoja), hj = def.part ? c.hoja : '', filtro = def.part ? 'hoja=eq.' + encodeURIComponent(c.hoja) + '&' : '';
      if (c.borrarHoja) {
        tasks.push(function () { return rest(def.tabla + '?' + filtro + 'nro=gte.0', { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); });
        tasks.push(function () { return rest('pp_versiones?tabla=eq.' + def.tabla + '&hoja=eq.' + encodeURIComponent(hj), { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); });
        return;
      }
      var lote = [], size = 0;
      function cierra() { if (lote.length) { var l = lote; lote = []; size = 0; tasks.push(function () { return rest(def.tabla + '?on_conflict=' + (def.part ? 'hoja,nro' : 'nro'), { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(l) }); }); } }
      c.up.forEach(function (u) { var o = aReg(def, c.hoja, u.nro, u.row), z = JSON.stringify(o).length; if (size + z > 700000) cierra(); lote.push(o); size += z; });
      cierra();
      if (c.desde != null) tasks.push(function () { return rest(def.tabla + '?' + filtro + 'nro=gte.' + c.desde, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); });
      tasks.push(function () { return rest('pp_versiones?on_conflict=tabla,hoja', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([{ tabla: def.tabla, hoja: hj, ver: ver, updated_at: new Date().toISOString() }]) }); });
    });
    return pool(tasks, 1).then(function () {
      cambios.forEach(function (c) {
        var def = mapa(c.hoja), k = tk(def.tabla, def.part ? c.hoja : '');
        if (c.borrarHoja) { delete tdata[k]; dels.push(k); return; }
        tdata[k] = { tabla: def.tabla, hoja: def.part ? c.hoja : '', ver: ver, rows: c.rows }; puts.push({ k: k, v: tdata[k] });
      });
      lastCheck = Date.now();
      return idbWrite(puts, dels);
    });
  }

  function snapshot() {
    var h = {};
    Object.keys(remote).forEach(function (k) { var r = remote[k]; (h[r.hoja] = h[r.hoja] || []).push(r); });
    var out = {};
    Object.keys(h).forEach(function (n) {
      var cs = h[n].sort(function (a, b) { return a.chunk - b.chunk; }), rows = [];
      cs.forEach(function (c) { for (var i = 0; i < c.filas.length; i++) rows.push(c.filas[i]); });
      out[n] = { rows: rows, nchunks: cs.length, vers: cs.reduce(function (o, c) { o[c.chunk] = c.ver; return o; }, {}) };
    });
    Object.keys(tdata).forEach(function (k) {
      var t = tdata[k], def = porTabla(t.tabla); if (!def) return;
      var nombre = def.part ? t.hoja : def.hoja;
      out[nombre] = { rows: [def.cols.map(function (c) { return c[0]; })].concat(t.rows), nchunks: 0, vers: {}, tabla: true };
    });
    return out;
  }

  /* Guarda: cambios = [{hoja, chunk, filas}], borrar = [{hoja, desde}] ; desde=0 borra la hoja */
  function push(upserts, borrados) {
    var ver = Date.now(), tasks = [], lote = [], size = 0;
    function cierra() { if (lote.length) { var l = lote; lote = []; size = 0; tasks.push(function () { return rest('pp_hojas?on_conflict=hoja,chunk', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(l) }); }); } }
    upserts.forEach(function (u) {
      var o = { hoja: u.hoja, chunk: u.chunk, filas: u.filas, ver: ver }, s = JSON.stringify(u.filas).length;
      if (size + s > 900000) cierra();
      lote.push(o); size += s;
    });
    cierra();
    borrados.forEach(function (b) {
      tasks.push(function () { return rest('pp_hojas?hoja=eq.' + encodeURIComponent(b.hoja) + (b.desde ? '&chunk=gte.' + b.desde : ''), { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); });
    });
    return pool(tasks, 1).then(function () {
      var puts = [], dels = [];
      upserts.forEach(function (u) { var r = { hoja: u.hoja, chunk: u.chunk, ver: ver, filas: u.filas }; remote[key(u.hoja, u.chunk)] = r; puts.push({ k: key(u.hoja, u.chunk), v: r }); });
      borrados.forEach(function (b) { Object.keys(remote).forEach(function (k) { var r = remote[k]; if (r.hoja === b.hoja && r.chunk >= (b.desde || 0)) { delete remote[k]; dels.push(k); } }); });
      lastCheck = Date.now();
      return idbWrite(puts, dels);
    });
  }
  function reset() { remote = {}; tdata = {}; loaded = false; lastCheck = 0; try { indexedDB.deleteDatabase('pp-cache'); } catch (e) { } idb = null; }

  window.PPStore = { mapa: mapa, norm: norm, pushTablas: pushTablas, CH: CH, login: login, restore: restore, logout: logout, pull: pull, snapshot: snapshot, push: push, reset: reset, user: function () { return user; } };
})();
