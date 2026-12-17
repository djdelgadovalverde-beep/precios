"""Esquema único: genera sql/migracion_tablas.sql y js/tablas.js. Tipos: t=text i=int n=numeric d=date b=bigint."""
import json, re
CH = 1500
T = lambda *a: [list(x) for x in a]
SPEC = [
 dict(hoja=r'^PRECIOS_\d{4}-\d{2}$', tabla='precios', part=True, cols=T(('Key','key','t'),('Fecha','fecha','d'),('Año','anio','i'),('MesNum','mes_num','i'),('Mes','mes','t'),('Dia','dia','i'),('Cadena','cadena','t'),('PDV','pdv','t'),('Sub','sub','t'),('Marca','marca','t'),('Sku','sku','t'),('SkuKey','sku_key','t'),('Precio','precio','n'),('Fotos','fotos','t'),('IdEncuesta','id_encuesta','t'),('Novedad','novedad','t'))),
 dict(hoja='PROMO', tabla='promo', cols=T(('Key','key','t'),('Fecha','fecha','d'),('Año','anio','i'),('MesNum','mes_num','i'),('Mes','mes','t'),('Dia','dia','i'),('SkuKey','sku_key','t'),('Precio','precio','n'))),
 dict(hoja='CARGAS', tabla='cargas', cols=T(('Fecha de carga','fecha_carga','t'),('Tipo','tipo','t'),('Archivo','archivo','t'),('Filas leídas','filas_leidas','i'),('Nuevas','nuevas','i'),('Actualizadas','actualizadas','i'),('Desde','desde','t'),('Hasta','hasta','t'),('Usuario','usuario','t'))),
 dict(hoja='COMPETENCIA', tabla='competencia', cols=T(('Orden','orden','i'),('Grupo','grupo','t'),('SKU','sku','t'),('','extra','t'),('Cómo editar','como_editar','t'))),
 dict(hoja='ECM', tabla='ecm', cols=T(('ECM','ecm','t'),('NOMBRE','nombre','t'),('TELEFONO','telefono','t'),('SUPERVISOR','supervisor','t'))),
 dict(hoja='ENCUESTAS_EMP', tabla='encuestas_emp', cols=T(('IdEncuesta','id_encuesta','t'),('Fecha','fecha','d'),('Empleado','empleado','t'))),
 dict(hoja='ENCUESTAS_VACIAS', tabla='encuestas_vacias', cols=T(('Key','key','t'),('Fecha','fecha','d'),('Año','anio','i'),('MesNum','mes_num','i'),('Dia','dia','i'),('IdEncuesta','id_encuesta','t'),('Cadena','cadena','t'),('PDV','pdv','t'),('Sub','sub','t'),('Empleado','empleado','t'),('Hora','hora','t'))),
 dict(hoja='NO_DISPONIBLE', tabla='no_disponible', cols=T(('Sub','sub','t'),('SKU','sku','t'),('Usuario','usuario','t'),('Registrado','registrado','t'))),
 dict(hoja='PRECIOS_CORREGIDOS', tabla='precios_corregidos', cols=T(('IdEncuesta','id_encuesta','t'),('SkuKey','sku_key','t'),('PrecioNuevo','precio_nuevo','n'),('PrecioOriginal','precio_original','n'),('Usuario','usuario','t'),('Registrado','registrado','t'))),
 dict(hoja='PRECIOS_MANUALES', tabla='precios_manuales', cols=T(('Fecha','fecha','t'),('Sub','sub','t'),('SKU','sku','t'),('Precio','precio','n'),('Usuario','usuario','t'),('Registrado','registrado','t'),('Tipo','tipo','t'),('Foto','foto','t'))),
 dict(hoja='LOCALES', tabla='locales', cols=T(('Cadena','cadena','t'),('PDV','pdv','t'),('Sub','sub','t'),('Usuario','usuario','t'),('Registrado','registrado','t'))),
 dict(hoja='MARCAS_SKU', tabla='marcas_sku', cols=T(('SKU','sku','t'),('Marca','marca','t'))),
 dict(hoja='NOMBRES_SKU', tabla='nombres_sku', cols=T(('SKU','sku','t'),('Nombre','nombre','t'))),
 dict(hoja='CHECKIN', tabla='checkin', cols=T(('Clave','clave','t'),('Datos','datos','t'),('Usuario','usuario','t'),('Registrado','registrado','t'))),
 dict(hoja='CHECKIN_DIAS', tabla='checkin_dias', cols=T(('Fecha','fecha','t'),('Datos','datos','t'),('Usuario','usuario','t'),('Registrado','registrado','t'))),
 dict(hoja='VISTA', tabla='vista', cols=T(('Clave','clave','t'),('Datos','datos','t'),('Usuario','usuario','t'),('Registrado','registrado','t'))),
 dict(hoja='VISTAS', tabla='vistas', cols=T(('Nombre','nombre','t'),('Datos','datos','t'),('Usuario','usuario','t'),('Registrado','registrado','t'))),
 dict(hoja='WA_ENVIADOS', tabla='wa_enviados', cols=T(('Clave','clave','t'),('Marca (ms)','marca_ms','b'),('Usuario','usuario','t'))),
 dict(hoja='_STAGING', tabla='staging', cols=T(('Tipo','tipo','t'),('Ymd','ymd','b'),('Id','id','t'),('Cadena','cadena','t'),('PDV','pdv','t'),('SkuKey','sku_key','t'),('Precio','precio','n'),('Fotos','fotos','t'),('Novedad','novedad','t'))),
]
PG = dict(t='text not null default \'\'', i='integer', n='numeric', d='date', b='bigint')
sql = ['-- Tablas reales (una fila por fila de la hoja). nro = posición de la fila en la hoja (1 = primera fila de datos).',
       '-- pp_hojas NO se toca: queda como respaldo.', '']
for s in SPEC:
    cols = ['  nro integer not null'] + (['  hoja text not null'] if s.get('part') else []) + ['  %s %s' % (c[1], PG[c[2]]) for c in s['cols']]
    pk = '(hoja, nro)' if s.get('part') else '(nro)'
    sql.append('create table if not exists public.%s (\n%s,\n  primary key %s\n);' % (s['tabla'], ',\n'.join(cols), pk))
sql.append('create index if not exists precios_fecha_idx on public.precios (fecha);')
sql.append('create index if not exists precios_sku_idx on public.precios (sku_key, fecha);')
sql.append('create index if not exists precios_pdv_idx on public.precios (cadena, pdv, fecha);')
sql.append('create index if not exists promo_fecha_idx on public.promo (fecha, sku_key);')
sql.append('create index if not exists encuestas_vacias_fecha_idx on public.encuestas_vacias (fecha);')
sql.append('create index if not exists encuestas_emp_fecha_idx on public.encuestas_emp (fecha);')
sql.append('''
-- versión de cada tabla/hoja: la página la consulta para saber qué descargar
create table if not exists public.pp_versiones (
  tabla text not null, hoja text not null default '', ver bigint not null default 1, updated_at timestamptz not null default now(),
  primary key (tabla, hoja)
);
''')
names = [s['tabla'] for s in SPEC] + ['pp_versiones']
for n in names:
    sql.append('alter table public.%s enable row level security;' % n)
    sql.append('drop policy if exists %s_all on public.%s;' % (n, n))
    sql.append('create policy %s_all on public.%s for all to authenticated using (public.pp_autorizado()) with check (public.pp_autorizado());' % (n, n))
    sql.append('revoke all on public.%s from anon;' % n)
    sql.append('grant select, insert, update, delete on public.%s to authenticated;' % n)
open('sql/01_tablas.sql','w',encoding='utf-8').write('\n'.join(sql)+'\n')

# copia de datos desde pp_hojas
cp = ['-- Copia de pp_hojas a las tablas (se puede repetir: vacía y vuelve a copiar).', '']
for s in SPEC:
    cols = s['cols']
    names_c = ['nro'] + (['hoja'] if s.get('part') else []) + [c[1] for c in cols]
    exprs = ['(p.chunk * %d + f.ord - 1)::int' % CH] + (['p.hoja'] if s.get('part') else [])
    for j, c in enumerate(cols):
        e = "(f.row->>%d)" % j
        exprs.append("coalesce(%s,'')" % e if c[2]=='t' else "nullif(%s,'')::%s" % (e, {'i':'integer','n':'numeric','d':'date','b':'bigint'}[c[2]]))
    cond = "p.hoja ~ '%s'" % s['hoja'] if s.get('part') else "p.hoja = '%s'" % s['hoja']
    cp.append('truncate public.%s;' % s['tabla'])
    cp.append('insert into public.%s (%s)\nselect %s\nfrom public.pp_hojas p, jsonb_array_elements(p.filas) with ordinality f(row, ord)\nwhere %s and not (p.chunk = 0 and f.ord = 1);' % (s['tabla'], ', '.join(names_c), ',\n       '.join(exprs), cond))
cp.append("delete from public.pp_versiones;")
cp.append("insert into public.pp_versiones (tabla, hoja, ver) select 'precios', hoja, (extract(epoch from clock_timestamp())*1000)::bigint from (select distinct hoja from public.precios) q;")
for s_ in SPEC:
    if not s_.get('part'):
        cp.append("insert into public.pp_versiones (tabla, hoja, ver) values ('%s', '', (extract(epoch from clock_timestamp())*1000)::bigint);" % s_['tabla'])
open('sql/02_copiar_datos.sql','w',encoding='utf-8').write('\n'.join(cp)+'\n')

js = ['/* Generado por tools/tablas_spec.py. Cada hoja del servidor vive en una tabla real. t=texto i=entero n=numérico d=fecha b=entero largo */',
      'window.PP_TABLAS = ' + json.dumps([dict(hoja=s['hoja'], rx=s['hoja'].startswith('^'), tabla=s['tabla'], part=bool(s.get('part')), cols=s['cols']) for s in SPEC], ensure_ascii=False) + ';',
      'window.PP_TABLAS_VERSIONES = "pp_versiones";']
open('js/tablas.js','w',encoding='utf-8').write('\n'.join(js)+'\n')
print(len(SPEC),'tablas')
