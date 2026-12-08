-- SH1 Compartir proyecto (2026-12-08): un admin/dev invitado ve y edita el MISMO proyecto que el dueño.
-- Aditiva: no borra ni cambia políticas existentes ni filas. Solo agrega una función y políticas nuevas.

-- 1) ¿Quien llama es dueño o invitado aceptado del proyecto? security definer: lee forge_projects y forge_project_collaborators
--    sin pasar por sus políticas (si no, la política de forge_projects se llamaría a sí misma).
create or replace function public.is_project_member(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.forge_projects p where p.id = pid and p.user_id = auth.uid())
      or exists (select 1 from public.forge_project_collaborators c
                 where c.project_id = pid and c.user_id = auth.uid() and c.status = 'accepted');
$$;
revoke all on function public.is_project_member(uuid) from public;
grant execute on function public.is_project_member(uuid) to authenticated;

-- 2) El invitado lee el proyecto (no lo cambia: cambiar el dueño queda fuera) y edita sus archivos, chat y versiones.
--    Con esto el dueño también ve las versiones que guardó un invitado.
create policy "sh1: miembro lee" on public.forge_projects for select to authenticated
  using (public.is_project_member(id));
create policy "sh1: miembro" on public.forge_files for all to authenticated
  using (public.is_project_member(project_id)) with check (public.is_project_member(project_id));
create policy "sh1: miembro" on public.forge_chat_messages for all to authenticated
  using (public.is_project_member(project_id)) with check (public.is_project_member(project_id));
create policy "sh1: miembro" on public.forge_snapshots for all to authenticated
  using (public.is_project_member(project_id)) with check (public.is_project_member(project_id));

-- 3) Las invitaciones las escribe solo el servidor. Las políticas viejas de forge_project_collaborators dejaban que cualquiera
--    con sesión se insertara como invitado de CUALQUIER proyecto; con el paso 2 eso daría acceso de edición. Restrictivas:
--    se suman a las viejas sin borrarlas, y el navegador ya no puede insertar, cambiar ni borrar filas (leer sí).
create policy "sh1: navegador no inserta" on public.forge_project_collaborators as restrictive for insert to authenticated, anon
  with check (false);
create policy "sh1: navegador no cambia" on public.forge_project_collaborators as restrictive for update to authenticated, anon
  using (false);
create policy "sh1: navegador no borra" on public.forge_project_collaborators as restrictive for delete to authenticated, anon
  using (false);
