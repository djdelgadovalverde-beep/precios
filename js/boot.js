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
  function entrar(u) {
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
  document.addEventListener('DOMContentLoaded', function () {
    window.PPStore.restore().then(function (u) { if (u) entrar(u); else pedir(); }, pedir);
  });
})();
