-- Clip «acepta todo» (2026-12-05): forge_assets.kind admite 'file' (archivo del sitio subido tal cual: ico, fuente, manifest…).
-- Aditiva: no cambia ni borra filas. El CHECK viejo no tiene DDL en el repo (su nombre solo vive en la base): se quita cualquier
-- CHECK de la tabla que mencione kind y se pone uno con nombre fijo con los valores de siempre + 'file'.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.forge_assets'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%kind%'
  loop
    execute format('alter table public.forge_assets drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.forge_assets add constraint forge_assets_kind_check check (kind in ('image', 'document', 'favicon', 'file'));
