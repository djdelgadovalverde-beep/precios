-- Tablas reales (una fila por fila de la hoja). nro = posición de la fila en la hoja (1 = primera fila de datos).
-- pp_hojas NO se toca: queda como respaldo.

create table if not exists public.precios (
  nro integer not null,
  hoja text not null,
  key text not null default '',
  fecha date,
  anio integer,
  mes_num integer,
  mes text not null default '',
  dia integer,
  cadena text not null default '',
  pdv text not null default '',
  sub text not null default '',
  marca text not null default '',
  sku text not null default '',
  sku_key text not null default '',
  precio numeric,
  fotos text not null default '',
  id_encuesta text not null default '',
  novedad text not null default '',
  primary key (hoja, nro)
);
create table if not exists public.promo (
  nro integer not null,
  key text not null default '',
  fecha date,
  anio integer,
  mes_num integer,
  mes text not null default '',
  dia integer,
  sku_key text not null default '',
  precio numeric,
  primary key (nro)
);
create table if not exists public.cargas (
  nro integer not null,
  fecha_carga text not null default '',
  tipo text not null default '',
  archivo text not null default '',
  filas_leidas integer,
  nuevas integer,
  actualizadas integer,
  desde text not null default '',
  hasta text not null default '',
  usuario text not null default '',
  primary key (nro)
);
create table if not exists public.competencia (
  nro integer not null,
  orden integer,
  grupo text not null default '',
  sku text not null default '',
  extra text not null default '',
  como_editar text not null default '',
  primary key (nro)
);
create table if not exists public.ecm (
  nro integer not null,
  ecm text not null default '',
  nombre text not null default '',
  telefono text not null default '',
  supervisor text not null default '',
  primary key (nro)
);
create table if not exists public.encuestas_emp (
  nro integer not null,
  id_encuesta text not null default '',
  fecha date,
  empleado text not null default '',
  primary key (nro)
);
create table if not exists public.encuestas_vacias (
  nro integer not null,
  key text not null default '',
  fecha date,
  anio integer,
  mes_num integer,
  dia integer,
  id_encuesta text not null default '',
  cadena text not null default '',
  pdv text not null default '',
  sub text not null default '',
  empleado text not null default '',
  hora text not null default '',
  primary key (nro)
);
create table if not exists public.no_disponible (
  nro integer not null,
  sub text not null default '',
  sku text not null default '',
  usuario text not null default '',
  registrado text not null default '',
  primary key (nro)
);
create table if not exists public.precios_corregidos (
  nro integer not null,
  id_encuesta text not null default '',
  sku_key text not null default '',
  precio_nuevo numeric,
  precio_original numeric,
  usuario text not null default '',
  registrado text not null default '',
  primary key (nro)
);
create table if not exists public.precios_manuales (
  nro integer not null,
  fecha text not null default '',
  sub text not null default '',
  sku text not null default '',
  precio numeric,
  usuario text not null default '',
  registrado text not null default '',
  tipo text not null default '',
  foto text not null default '',
  primary key (nro)
);
create table if not exists public.locales (
  nro integer not null,
  cadena text not null default '',
  pdv text not null default '',
  sub text not null default '',
  usuario text not null default '',
  registrado text not null default '',
  primary key (nro)
);
create table if not exists public.marcas_sku (
  nro integer not null,
  sku text not null default '',
  marca text not null default '',
  primary key (nro)
);
create table if not exists public.nombres_sku (
  nro integer not null,
  sku text not null default '',
  nombre text not null default '',
  primary key (nro)
);
create table if not exists public.checkin (
  nro integer not null,
  clave text not null default '',
  datos text not null default '',
  usuario text not null default '',
  registrado text not null default '',
  primary key (nro)
);
create table if not exists public.checkin_dias (
  nro integer not null,
  fecha text not null default '',
  datos text not null default '',
  usuario text not null default '',
  registrado text not null default '',
  primary key (nro)
);
create table if not exists public.vista (
  nro integer not null,
  clave text not null default '',
  datos text not null default '',
  usuario text not null default '',
  registrado text not null default '',
  primary key (nro)
);
create table if not exists public.vistas (
  nro integer not null,
  nombre text not null default '',
  datos text not null default '',
  usuario text not null default '',
  registrado text not null default '',
  primary key (nro)
);
create table if not exists public.wa_enviados (
  nro integer not null,
  clave text not null default '',
  marca_ms bigint,
  usuario text not null default '',
  primary key (nro)
);
create table if not exists public.staging (
  nro integer not null,
  tipo text not null default '',
  ymd bigint,
  id text not null default '',
  cadena text not null default '',
  pdv text not null default '',
  sku_key text not null default '',
  precio numeric,
  fotos text not null default '',
  novedad text not null default '',
  primary key (nro)
);
create index if not exists precios_fecha_idx on public.precios (fecha);
create index if not exists precios_sku_idx on public.precios (sku_key, fecha);
create index if not exists precios_pdv_idx on public.precios (cadena, pdv, fecha);
create index if not exists promo_fecha_idx on public.promo (fecha, sku_key);
create index if not exists encuestas_vacias_fecha_idx on public.encuestas_vacias (fecha);
create index if not exists encuestas_emp_fecha_idx on public.encuestas_emp (fecha);

-- versión de cada tabla/hoja: la página la consulta para saber qué descargar
create table if not exists public.pp_versiones (
  tabla text not null, hoja text not null default '', ver bigint not null default 1, updated_at timestamptz not null default now(),
  primary key (tabla, hoja)
);

alter table public.precios enable row level security;
drop policy if exists precios_all on public.precios;
create policy precios_all on public.precios for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.precios from anon;
grant select, insert, update, delete on public.precios to authenticated;
alter table public.promo enable row level security;
drop policy if exists promo_all on public.promo;
create policy promo_all on public.promo for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.promo from anon;
grant select, insert, update, delete on public.promo to authenticated;
alter table public.cargas enable row level security;
drop policy if exists cargas_all on public.cargas;
create policy cargas_all on public.cargas for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.cargas from anon;
grant select, insert, update, delete on public.cargas to authenticated;
alter table public.competencia enable row level security;
drop policy if exists competencia_all on public.competencia;
create policy competencia_all on public.competencia for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.competencia from anon;
grant select, insert, update, delete on public.competencia to authenticated;
alter table public.ecm enable row level security;
drop policy if exists ecm_all on public.ecm;
create policy ecm_all on public.ecm for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.ecm from anon;
grant select, insert, update, delete on public.ecm to authenticated;
alter table public.encuestas_emp enable row level security;
drop policy if exists encuestas_emp_all on public.encuestas_emp;
create policy encuestas_emp_all on public.encuestas_emp for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.encuestas_emp from anon;
grant select, insert, update, delete on public.encuestas_emp to authenticated;
alter table public.encuestas_vacias enable row level security;
drop policy if exists encuestas_vacias_all on public.encuestas_vacias;
create policy encuestas_vacias_all on public.encuestas_vacias for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.encuestas_vacias from anon;
grant select, insert, update, delete on public.encuestas_vacias to authenticated;
alter table public.no_disponible enable row level security;
drop policy if exists no_disponible_all on public.no_disponible;
create policy no_disponible_all on public.no_disponible for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.no_disponible from anon;
grant select, insert, update, delete on public.no_disponible to authenticated;
alter table public.precios_corregidos enable row level security;
drop policy if exists precios_corregidos_all on public.precios_corregidos;
create policy precios_corregidos_all on public.precios_corregidos for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.precios_corregidos from anon;
grant select, insert, update, delete on public.precios_corregidos to authenticated;
alter table public.precios_manuales enable row level security;
drop policy if exists precios_manuales_all on public.precios_manuales;
create policy precios_manuales_all on public.precios_manuales for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.precios_manuales from anon;
grant select, insert, update, delete on public.precios_manuales to authenticated;
alter table public.locales enable row level security;
drop policy if exists locales_all on public.locales;
create policy locales_all on public.locales for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.locales from anon;
grant select, insert, update, delete on public.locales to authenticated;
alter table public.marcas_sku enable row level security;
drop policy if exists marcas_sku_all on public.marcas_sku;
create policy marcas_sku_all on public.marcas_sku for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.marcas_sku from anon;
grant select, insert, update, delete on public.marcas_sku to authenticated;
alter table public.nombres_sku enable row level security;
drop policy if exists nombres_sku_all on public.nombres_sku;
create policy nombres_sku_all on public.nombres_sku for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.nombres_sku from anon;
grant select, insert, update, delete on public.nombres_sku to authenticated;
alter table public.checkin enable row level security;
drop policy if exists checkin_all on public.checkin;
create policy checkin_all on public.checkin for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.checkin from anon;
grant select, insert, update, delete on public.checkin to authenticated;
alter table public.checkin_dias enable row level security;
drop policy if exists checkin_dias_all on public.checkin_dias;
create policy checkin_dias_all on public.checkin_dias for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.checkin_dias from anon;
grant select, insert, update, delete on public.checkin_dias to authenticated;
alter table public.vista enable row level security;
drop policy if exists vista_all on public.vista;
create policy vista_all on public.vista for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.vista from anon;
grant select, insert, update, delete on public.vista to authenticated;
alter table public.vistas enable row level security;
drop policy if exists vistas_all on public.vistas;
create policy vistas_all on public.vistas for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.vistas from anon;
grant select, insert, update, delete on public.vistas to authenticated;
alter table public.wa_enviados enable row level security;
drop policy if exists wa_enviados_all on public.wa_enviados;
create policy wa_enviados_all on public.wa_enviados for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.wa_enviados from anon;
grant select, insert, update, delete on public.wa_enviados to authenticated;
alter table public.staging enable row level security;
drop policy if exists staging_all on public.staging;
create policy staging_all on public.staging for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.staging from anon;
grant select, insert, update, delete on public.staging to authenticated;
alter table public.pp_versiones enable row level security;
drop policy if exists pp_versiones_all on public.pp_versiones;
create policy pp_versiones_all on public.pp_versiones for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());
revoke all on public.pp_versiones from anon;
grant select, insert, update, delete on public.pp_versiones to authenticated;
