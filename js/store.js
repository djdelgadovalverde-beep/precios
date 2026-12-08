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
        return r.text().then(function (t) { return t ? JSON.parse(t) : null; });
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
    var p = loaded ? Promise.resolve() : idbAll().then(function (all) { for (var k in all) remote[k] = all[k]; });
    return p.then(function () {
      if (loaded && !force && Date.now() - lastCheck < 2500) return false;
      return rest('pp_hojas?select=hoja,chunk,ver&order=hoja,chunk&limit=100000');
    }).then(function (meta) {
      if (meta === false) return false;
      lastCheck = Date.now();
      var seen = {}, need = {}, changed = false, borrar = [];
      meta.forEach(function (m) {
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
        loaded = true;
        idbWrite(puts, borrar);
        return changed || !tasks.length ? changed : changed;
      });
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
  function reset() { remote = {}; loaded = false; lastCheck = 0; try { indexedDB.deleteDatabase('pp-cache'); } catch (e) { } idb = null; }

  window.PPStore = { CH: CH, login: login, restore: restore, logout: logout, pull: pull, snapshot: snapshot, push: push, reset: reset, user: function () { return user; } };
})();
