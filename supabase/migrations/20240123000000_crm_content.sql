-- DB: principal de Wyrd (NO la de ningún fixture). Una transacción. No cambia nada existente: sólo agrega una tabla y,
-- si existe el esquema storage, el bucket privado «content-files» con sus políticas.
--
-- CRM de Nebu, bloque 7a (panel de Marketing + Diseñadora), 2026-11-02. Ver CRM.md.
--   · Una sola tabla de «contenido» con 4 tipos: carrusel propuesto, plan, idea y ya publicado (con métricas en texto libre).
--   · Leen: admin, marketing y diseñadora. Crea marketing (los 4 tipos) y admin; la diseñadora sólo «idea». Cada quien
--     edita o borra lo suyo; el admin todo.
--   · Imágenes: hasta 10 por entrada, en el bucket privado; la ruta empieza con el id de quien las sube.

create table public.crm_content_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('carrusel', 'plan', 'idea', 'publicado')),
  title text not null check (char_length(title) between 1 and 200),
  body text check (char_length(body) <= 5000),
  link text check (link ~* '^https?://'),
  images text[] not null default '{}' check (cardinality(images) <= 10),
  metrics text check (char_length(metrics) <= 2000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index crm_content_items_created_idx on public.crm_content_items (created_at desc);
alter table public.crm_content_items enable row level security;

create policy "crm_content_items: read" on public.crm_content_items for select
  using (public.crm_role() in ('admin', 'marketing', 'disenadora'));
create policy "crm_content_items: insert" on public.crm_content_items for insert
  with check (created_by = auth.uid()
    and (public.crm_role() in ('admin', 'marketing') or (public.crm_role() = 'disenadora' and kind = 'idea')));
create policy "crm_content_items: update" on public.crm_content_items for update
  using (public.crm_role() = 'admin' or created_by = auth.uid())
  with check (public.crm_role() = 'admin'
    or (created_by = auth.uid() and (public.crm_role() = 'marketing' or (public.crm_role() = 'disenadora' and kind = 'idea'))));
create policy "crm_content_items: delete" on public.crm_content_items for delete
  using (public.crm_role() = 'admin' or created_by = auth.uid());

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('content-files', 'content-files', false, 10485760, array['image/png','image/jpeg','image/webp','image/gif'])
    on conflict (id) do nothing;
    execute $p$create policy "content-files: insert" on storage.objects for insert to authenticated
      with check (bucket_id = 'content-files' and public.crm_role() in ('admin', 'marketing', 'disenadora')
        and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "content-files: read" on storage.objects for select to authenticated
      using (bucket_id = 'content-files' and public.crm_role() in ('admin', 'marketing', 'disenadora'))$p$;
    execute $p$create policy "content-files: delete" on storage.objects for delete to authenticated
      using (bucket_id = 'content-files' and (public.crm_role() = 'admin' or (storage.foldername(name))[1] = auth.uid()::text))$p$;
  end if;
end $$;
