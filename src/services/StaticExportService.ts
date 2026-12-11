import { platformService } from './PlatformService';

// WN7: descargar el sitio actual de un sitio importado. El servidor arma el ZIP (texto + fotos, sin lo de Wyrd, con CONEXIONES.md).

export interface ExportFiles { files: { path: string; size_bytes: number }[]; connections: string; hasNotes: boolean }

export async function exportFiles(projectId: string): Promise<ExportFiles> {
  return (await platformService.staticExport(projectId, '/files')).json();
}

/** Baja el ZIP con el nombre del proyecto. Lanza con el mensaje del servidor (p. ej. «pesa más de 80 MB»). */
export async function downloadStaticSite(projectId: string, name: string): Promise<void> {
  const blob = await (await platformService.staticExport(projectId, '')).blob();
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sitio';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
