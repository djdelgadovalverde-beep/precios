# Precios y promociones (SGF Global)

Página estática (GitHub Pages) + base de datos en Supabase. Acceso con usuario y contraseña; la sesión queda recordada en el equipo.

- `index.html` se genera con `python3 build.py` a partir de `src/Index.html` (cliente) y `js/` (login, capa Supabase, emulación de Apps Script y `server.js`, el mismo código de `Code.gs`).
- La clave `anon` en `js/config.js` es pública por diseño; los datos están protegidos con RLS (solo usuarios en `pp_usuarios`).
- La contraseña **no** está en el repositorio: vive hasheada en Supabase Auth.

## Base de datos: tablas reales

Cada hoja del servidor vive en su propia tabla de Supabase (`precios`, `promo`, `ecm`, `cargas`, `checkin_dias`, …) con columnas tipadas; una fila de la hoja es una fila de la tabla (`nro` = posición). `pp_versiones` indica cuándo cambió cada tabla para que la página descargue solo lo nuevo.

- El esquema sale de `tools/tablas_spec.py` (genera `js/tablas.js` y `sql/*.sql`).
- `pp_hojas` queda solo como respaldo (sin permisos de escritura).
- Para agregar una columna: cambiar `tablas_spec.py`, `alter table` en Supabase y regenerar.
