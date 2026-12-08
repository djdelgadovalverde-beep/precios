# Precios y promociones (SGF Global)

Página estática (GitHub Pages) + base de datos en Supabase. Acceso con usuario y contraseña; la sesión queda recordada en el equipo.

- `index.html` se genera con `python3 build.py` a partir de `src/Index.html` (cliente) y `js/` (login, capa Supabase, emulación de Apps Script y `server.js`, el mismo código de `Code.gs`).
- La clave `anon` en `js/config.js` es pública por diseño; los datos están protegidos con RLS (solo usuarios en `pp_usuarios`).
- La contraseña **no** está en el repositorio: vive hasheada en Supabase Auth.
