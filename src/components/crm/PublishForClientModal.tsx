import { Select } from '@/components/ui/Select';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { SupabaseService } from '@/services/SupabaseService';
import { getMyGroups, getPreviewGroupForProject, publishClientPreview, type CrmGroup } from '@/services/data/supabaseData';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { platformService } from '@/services/PlatformService';

const t = {
  title: { en: 'Publish for the client', es: 'Publicar para el cliente' },
  intro: { en: 'The client will see a snapshot of the project as it is right now (read-only, they can browse but not edit). They will not see later changes until you publish again.', es: 'El cliente verá una foto del proyecto tal como está ahora (solo para ver: puede navegar, no editar). No verá los cambios posteriores hasta que publiques otra vez.' },
  linked: { en: 'This project is linked to:', es: 'Este proyecto está ligado a:' },
  pick: { en: 'Which client project is this for?', es: '¿Para cuál proyecto de cliente es?' },
  choose: { en: 'Choose a project…', es: 'Elige un proyecto…' },
  none: { en: 'You are not in any client project yet. The admin adds you when a deal is won.', es: 'Aún no estás en ningún proyecto de cliente. El admin te agrega cuando se gana un deal.' },
  introStatic: { en: 'The client will get a frozen copy of the whole site, with its own link. They will not see later changes until you publish again. Anything saved in the browser (like the cart) empties on reload.', es: 'El cliente recibirá una copia congelada de todo el sitio, con su propio enlace. No verá los cambios posteriores hasta que publiques otra vez. Lo que se guarda en el navegador (como el carrito) se vacía al recargar.' },
  noPreview: { en: 'There is no valid preview to publish yet. Wait until the project compiles without errors.', es: 'Aún no hay una vista válida para publicar. Espera a que el proyecto compile sin errores.' },
  publish: { en: 'Publish', es: 'Publicar' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  ok: { en: 'Published. The client can see it now.', es: 'Publicado. El cliente ya lo puede ver.' },
  fail: { en: 'Could not publish. The client keeps seeing the previous version.', es: 'No se pudo publicar. El cliente sigue viendo la versión anterior.' },
};

// «Publicar para el cliente»: guarda una foto del HTML ya compilado del studio. Un proyecto creado con «Crear en Forge» ya nació ligado
// a su cliente: sólo se confirma. Sólo el proyecto suelto del admin pregunta a cuál cliente pertenece (queda ligado al publicar).
export function PublishForClientModal({ projectId, html, canPublish, isStatic = false, onClose }: { projectId: string; html: string; canPublish: boolean; isStatic?: boolean; onClose: () => void }) {
  const { lang } = useForgeLang();
  const [groups, setGroups] = useState<CrmGroup[] | null>(null);
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [clientCfg, setClientCfg] = useState<{ enabled: boolean } | null>(null);   // CL-1: bandera del servidor

  useEffect(() => {
    let alive = true;
    Promise.all([getMyGroups(), getPreviewGroupForProject(projectId)]).then(([rows, link]) => {
      if (!alive) return;
      setGroups((rows ?? []).filter((g) => g.kind === 'project'));
      setLinkedId(link?.group_id ?? null);
    });
    return () => { alive = false; };
  }, [projectId]);

  useEffect(() => {
    let alive = true;
    void platformService.staticClientConfig().then((c) => { if (alive) setClientCfg(c); });
    return () => { alive = false; };
  }, []);

  // CL-1: un sitio importado con la bandera encendida se publica como copia congelada (sin html). Sin bandera, todo como hoy.
  const frozen = isStatic && clientCfg?.enabled === true;
  const ready = frozen || canPublish;
  const targetId = linkedId ?? pick;
  const linkedName = groups?.find((g) => g.id === linkedId)?.name;

  const publish = async () => {
    if (!targetId || busy) return;
    setBusy(true);
    try {
      const { data } = await SupabaseService.getInstance().client.auth.getUser();
      let ok = false;
      if (frozen) {
        let token: string;
        try { token = await platformService.freezeClientVersion(projectId); } catch (e) { return void toast.error(e instanceof Error && e.message ? e.message : t.fail[lang]); }
        ok = data.user ? await publishClientPreview(targetId, projectId, data.user.id, '', token) : false;
        if (!ok) void platformService.deleteClientVersion(projectId, token);   // la fila no se guardó: la copia no debe quedar suelta
      } else if (data.user) {
        ok = clientCfg?.enabled ? await publishClientPreview(targetId, projectId, data.user.id, html, null) : await publishClientPreview(targetId, projectId, data.user.id, html);
      }
      if (!ok) return void toast.error(t.fail[lang]);
      toast.success(t.ok[lang]);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-md p-4" onClick={onClose}>
      <div className="nebu-modal w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl p-5 space-y-4" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t.title[lang]}>
        <h2 className="text-lg font-semibold text-foreground">{t.title[lang]}</h2>
        <p className="text-sm text-muted-foreground">{frozen ? t.introStatic[lang] : t.intro[lang]}</p>
        {!ready ? <p className="text-sm text-amber-500">{t.noPreview[lang]}</p> : groups === null ? null : linkedId ? (
          <p className="text-sm text-foreground">{t.linked[lang]} <b>{linkedName ?? '—'}</b></p>
        ) : groups.length === 0 ? (
          <p className="text-sm text-amber-500">{t.none[lang]}</p>
        ) : (
          <label className="block text-sm text-foreground space-y-1">
            <span>{t.pick[lang]}</span>
            <Select value={pick} onChange={(e) => setPick(e.target.value)} className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm">
              <option value="">{t.choose[lang]}</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </Select>
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 text-sm rounded-md border border-border text-foreground hover:bg-accent">{t.cancel[lang]}</button>
          <button type="button" onClick={publish} disabled={!ready || !targetId || busy} className="px-3 py-1.5 text-sm rounded-md bg-primary text-primary-foreground disabled:opacity-50">{t.publish[lang]}</button>
        </div>
      </div>
    </div>
  );
}
