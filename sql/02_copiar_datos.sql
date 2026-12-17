-- Copia de pp_hojas a las tablas (se puede repetir: vacía y vuelve a copiar).

truncate public.precios;
insert into public.precios (nro, hoja, key, fecha, anio, mes_num, mes, dia, cadena, pdv, sub, marca, sku, sku_key, precio, fotos, id_encuesta, novedad)
select (p.chunk * 1500 + f.ord - 1)::int,
       p.hoja,
       coalesce((f.row->>0),''),
       nullif((f.row->>1),'')::date,
       nullif((f.row->>2),'')::integer,
       nullif((f.row->>3),'')::integer,
       coalesce((f.row->>4),''),
       nullif((f.row->>5),'')::integer,
       coalesce((f.row->>6),''),
       coalesce((f.row->>7),''),
       coalesce((f.row->>8),''),
       coalesce((f.row->>9),''),
       coalesce((f.row->>10),''),
       coalesce((f.row->>11),''),
       nullif((f.row->>12),'')::numeric,
       coalesce((f.row->>13),''),
       coalesce((f.row->>14),''),
       coalesce((f.row->>15),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja ~ '^PRECIOS_\d{4}-\d{2}$' and not (p.chunk = 0 and f.ord = 1);
truncate public.promo;
insert into public.promo (nro, key, fecha, anio, mes_num, mes, dia, sku_key, precio)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       nullif((f.row->>1),'')::date,
       nullif((f.row->>2),'')::integer,
       nullif((f.row->>3),'')::integer,
       coalesce((f.row->>4),''),
       nullif((f.row->>5),'')::integer,
       coalesce((f.row->>6),''),
       nullif((f.row->>7),'')::numeric
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'PROMO' and not (p.chunk = 0 and f.ord = 1);
truncate public.cargas;
insert into public.cargas (nro, fecha_carga, tipo, archivo, filas_leidas, nuevas, actualizadas, desde, hasta, usuario)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),''),
       coalesce((f.row->>2),''),
       nullif((f.row->>3),'')::integer,
       nullif((f.row->>4),'')::integer,
       nullif((f.row->>5),'')::integer,
       coalesce((f.row->>6),''),
       coalesce((f.row->>7),''),
       coalesce((f.row->>8),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'CARGAS' and not (p.chunk = 0 and f.ord = 1);
truncate public.competencia;
insert into public.competencia (nro, orden, grupo, sku, extra, como_editar)
select (p.chunk * 1500 + f.ord - 1)::int,
       nullif((f.row->>0),'')::integer,
       coalesce((f.row->>1),''),
       coalesce((f.row->>2),''),
       coalesce((f.row->>3),''),
       coalesce((f.row->>4),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'COMPETENCIA' and not (p.chunk = 0 and f.ord = 1);
truncate public.ecm;
insert into public.ecm (nro, ecm, nombre, telefono, supervisor)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),''),
       coalesce((f.row->>2),''),
       coalesce((f.row->>3),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'ECM' and not (p.chunk = 0 and f.ord = 1);
truncate public.encuestas_emp;
insert into public.encuestas_emp (nro, id_encuesta, fecha, empleado)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       nullif((f.row->>1),'')::date,
       coalesce((f.row->>2),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'ENCUESTAS_EMP' and not (p.chunk = 0 and f.ord = 1);
truncate public.encuestas_vacias;
insert into public.encuestas_vacias (nro, key, fecha, anio, mes_num, dia, id_encuesta, cadena, pdv, sub, empleado, hora)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       nullif((f.row->>1),'')::date,
       nullif((f.row->>2),'')::integer,
       nullif((f.row->>3),'')::integer,
       nullif((f.row->>4),'')::integer,
       coalesce((f.row->>5),''),
       coalesce((f.row->>6),''),
       coalesce((f.row->>7),''),
       coalesce((f.row->>8),''),
       coalesce((f.row->>9),''),
       coalesce((f.row->>10),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'ENCUESTAS_VACIAS' and not (p.chunk = 0 and f.ord = 1);
truncate public.no_disponible;
insert into public.no_disponible (nro, sub, sku, usuario, registrado)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),''),
       coalesce((f.row->>2),''),
       coalesce((f.row->>3),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'NO_DISPONIBLE' and not (p.chunk = 0 and f.ord = 1);
truncate public.precios_corregidos;
insert into public.precios_corregidos (nro, id_encuesta, sku_key, precio_nuevo, precio_original, usuario, registrado)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),''),
       nullif((f.row->>2),'')::numeric,
       nullif((f.row->>3),'')::numeric,
       coalesce((f.row->>4),''),
       coalesce((f.row->>5),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'PRECIOS_CORREGIDOS' and not (p.chunk = 0 and f.ord = 1);
truncate public.precios_manuales;
insert into public.precios_manuales (nro, fecha, sub, sku, precio, usuario, registrado, tipo, foto)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),''),
       coalesce((f.row->>2),''),
       nullif((f.row->>3),'')::numeric,
       coalesce((f.row->>4),''),
       coalesce((f.row->>5),''),
       coalesce((f.row->>6),''),
       coalesce((f.row->>7),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'PRECIOS_MANUALES' and not (p.chunk = 0 and f.ord = 1);
truncate public.locales;
insert into public.locales (nro, cadena, pdv, sub, usuario, registrado)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),''),
       coalesce((f.row->>2),''),
       coalesce((f.row->>3),''),
       coalesce((f.row->>4),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'LOCALES' and not (p.chunk = 0 and f.ord = 1);
truncate public.marcas_sku;
insert into public.marcas_sku (nro, sku, marca)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'MARCAS_SKU' and not (p.chunk = 0 and f.ord = 1);
truncate public.nombres_sku;
insert into public.nombres_sku (nro, sku, nombre)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'NOMBRES_SKU' and not (p.chunk = 0 and f.ord = 1);
truncate public.checkin;
insert into public.checkin (nro, clave, datos, usuario, registrado)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),''),
       coalesce((f.row->>2),''),
       coalesce((f.row->>3),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'CHECKIN' and not (p.chunk = 0 and f.ord = 1);
truncate public.checkin_dias;
insert into public.checkin_dias (nro, fecha, datos, usuario, registrado)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),''),
       coalesce((f.row->>2),''),
       coalesce((f.row->>3),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'CHECKIN_DIAS' and not (p.chunk = 0 and f.ord = 1);
truncate public.vista;
insert into public.vista (nro, clave, datos, usuario, registrado)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),''),
       coalesce((f.row->>2),''),
       coalesce((f.row->>3),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'VISTA' and not (p.chunk = 0 and f.ord = 1);
truncate public.vistas;
insert into public.vistas (nro, nombre, datos, usuario, registrado)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       coalesce((f.row->>1),''),
       coalesce((f.row->>2),''),
       coalesce((f.row->>3),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'VISTAS' and not (p.chunk = 0 and f.ord = 1);
truncate public.wa_enviados;
insert into public.wa_enviados (nro, clave, marca_ms, usuario)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       nullif((f.row->>1),'')::bigint,
       coalesce((f.row->>2),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = 'WA_ENVIADOS' and not (p.chunk = 0 and f.ord = 1);
truncate public.staging;
insert into public.staging (nro, tipo, ymd, id, cadena, pdv, sku_key, precio, fotos, novedad)
select (p.chunk * 1500 + f.ord - 1)::int,
       coalesce((f.row->>0),''),
       nullif((f.row->>1),'')::bigint,
       coalesce((f.row->>2),''),
       coalesce((f.row->>3),''),
       coalesce((f.row->>4),''),
       coalesce((f.row->>5),''),
       nullif((f.row->>6),'')::numeric,
       coalesce((f.row->>7),''),
       coalesce((f.row->>8),'')
from public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)
where p.hoja = '_STAGING' and not (p.chunk = 0 and f.ord = 1);
delete from public.pp_versiones;
insert into public.pp_versiones (tabla, hoja, ver) select 'precios', hoja, (extract(epoch from clock_timestamp())*1000)::bigint from (select distinct hoja from public.precios) q;
insert into public.pp_versiones (tabla, hoja, ver) values ('promo', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('cargas', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('competencia', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('ecm', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('encuestas_emp', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('encuestas_vacias', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('no_disponible', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('precios_corregidos', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('precios_manuales', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('locales', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('marcas_sku', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('nombres_sku', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('checkin', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('checkin_dias', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('vista', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('vistas', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('wa_enviados', '', (extract(epoch from clock_timestamp())*1000)::bigint);
insert into public.pp_versiones (tabla, hoja, ver) values ('staging', '', (extract(epoch from clock_timestamp())*1000)::bigint);
