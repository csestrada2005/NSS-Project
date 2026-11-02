import { useEffect, useState } from 'react';
import { getClientFiles, getClientFileUrl, type ClientFile } from '@/services/data/supabaseData';

// Lista de archivos y enlaces del cliente de un proyecto. Sirve al cliente (su panel) y al equipo (Mis proyectos).
export const ClientFilesList = ({ groupId, reloadKey = 0, empty }: { groupId: string; reloadKey?: number; empty: string }) => {
  const [files, setFiles] = useState<ClientFile[] | null>(null);
  useEffect(() => { getClientFiles(groupId).then(setFiles); }, [groupId, reloadKey]);

  const open = async (f: ClientFile) => {
    const href = f.kind === 'link' ? f.url : f.path ? await getClientFileUrl(f.path) : null;
    if (href) window.open(href, '_blank', 'noopener,noreferrer');
  };

  if (!files) return null;
  if (files.length === 0) return <p className="text-xs text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-1">
      {files.map((f) => (
        <li key={f.id}>
          <button type="button" onClick={() => open(f)} className="text-sm text-primary hover:underline text-left break-all">
            {f.kind === 'link' ? '🔗 ' : '📄 '}{f.name}
          </button>
        </li>
      ))}
    </ul>
  );
};
