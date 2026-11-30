import type { ReactNode } from 'react';
import type { PanelMode } from './types';

// Qué se ve en el estudio de un sitio importado (kind 'static'): el marco con el sitio o el panel de Ajustes (Publicar, Dominios…).
// Antes el botón Publicar cambiaba el modo a «settings» pero la rama de los sitios importados siempre dibujaba el marco, y no pasaba
// nada (A3, 2026-11-11). Aquí la decisión vive en un componente que SÍ se prueba (StudioEngine no se puede montar en las pruebas).
// El marco no se desmonta al abrir Ajustes: se oculta, para no volver a cargar el sitio (≈ 8 s) al cerrarlo.
export function StaticSiteStage({ panelMode, preview, settings, code }: { panelMode: PanelMode; preview: ReactNode; settings: ReactNode; code?: ReactNode }) {
  const settingsOpen = panelMode === 'settings';
  const codeOpen = panelMode === 'code' && Boolean(code);
  return (
    <div className="relative h-full w-full" data-testid="static-site-stage">
      <div className="h-full w-full" hidden={settingsOpen || codeOpen} data-testid="static-stage-preview">{preview}</div>
      {codeOpen && <div className="relative h-full w-full" data-testid="static-stage-code">{code}</div>}
      {settingsOpen && <div className="relative h-full w-full" data-testid="static-stage-settings">{settings}</div>}
    </div>
  );
}
