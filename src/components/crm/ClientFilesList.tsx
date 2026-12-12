import { EmptyNote } from '@/components/crm/EmptyNote';
import { useEffect } from 'react';
import { useCachedState } from '@/utils/dataCache';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import { openFileViewer } from '@/components/ui/fileViewer';
import { getClientFiles, getClientFileUrl, deleteClientFile, type ClientFile } from '@/services/data/supabaseData';

const T = {
  remove: { en: 'Remove', es: 'Quitar' },
  confirm: { en: 'Remove this file from the project? This cannot be undone.', es: '¿Quitar este archivo del proyecto? No se puede deshacer.' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  error: { en: 'Could not remove it. Try again.', es: 'No se pudo quitar. Intenta de nuevo.' },
};

// Lista de archivos y enlaces del cliente de un proyecto. Sirve al cliente (su panel) y al equipo (Mis proyectos).
export const ClientFilesList = ({ groupId, reloadKey = 0, empty }: { groupId: string; reloadKey?: number; empty: string }) => {
  const { user, profile } = useAuth();
  const { lang } = useLanguage();
  const [files, setFiles] = useCachedState<ClientFile[] | null>(`crm:files:${groupId}`, null);
  useEffect(() => { getClientFiles(groupId).then(setFiles); }, [groupId, reloadKey]);

  const open = async (f: ClientFile) => {
    if (f.kind === 'link') { if (f.url) window.open(f.url, '_blank', 'noopener,noreferrer'); return; }
    const path = f.path;
    if (path) openFileViewer({ name: f.name, url: () => getClientFileUrl(path) });
  };

  const remove = async (f: ClientFile) => {
    if (!(await wyrdConfirm({ title: f.name, message: T.confirm[lang], confirmLabel: T.remove[lang], cancelLabel: T.cancel[lang], danger: true }))) return;
    if (!(await deleteClientFile(f))) return void toast.error(T.error[lang]);
    setFiles((prev) => (prev ?? []).filter((x) => x.id !== f.id));
  };

  if (!files) return <Skeleton lines={2} />;
  if (files.length === 0) return <EmptyNote>{empty}</EmptyNote>;
  return (
    <ul className="space-y-1">
      {files.map((f) => (
        <li key={f.id} className="flex items-center gap-2">
          <button type="button" onClick={() => open(f)} className="text-sm text-primary hover:underline text-left break-all">
            {f.kind === 'link' ? '🔗 ' : '📄 '}{f.name}
          </button>
          {(f.uploader_id === user?.id || profile?.role === 'admin') && (
            <button type="button" aria-label={`${T.remove[lang]} ${f.name}`} onClick={() => remove(f)} className="shrink-0 p-1 text-muted-foreground hover:text-foreground"><Trash2 size={14} /></button>
          )}
        </li>
      ))}
    </ul>
  );
};
