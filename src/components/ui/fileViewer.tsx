import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Download, ExternalLink, FileText, X } from 'lucide-react';
import { t } from '@/i18n/forge/lang';

/**
 * openFileViewer — UX5 (Samuel, 2026-12-08): ver un archivo encima de la página en vez de abrir otra pestaña.
 * Imagen, PDF y texto se ven ahí; lo demás muestra el nombre y «Descargar». Igual que wyrdConfirm,
 * cada llamada monta su raíz en <body> y la quita al cerrar.
 */
export interface FileViewerOptions {
  name: string;
  /** La dirección, o cómo pedirla (enlaces firmados): null = no se pudo. */
  url: string | (() => Promise<string | null>);
  mime?: string | null;
}

export type ViewKind = 'image' | 'pdf' | 'text' | 'other';
export function viewKind(name: string, mime?: string | null): ViewKind {
  const m = (mime ?? '').toLowerCase();
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (m.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif'].includes(ext)) return 'image';
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (m.startsWith('text/') || ['txt', 'csv', 'md', 'json'].includes(ext)) return 'text';
  return 'other';
}

function FileViewer({ name, url, mime, onClose }: FileViewerOptions & { onClose: () => void }) {
  const [href, setHref] = useState<string | null>(typeof url === 'string' ? url : null);
  const [failed, setFailed] = useState(url === '');   // UX5-fix: dirección vacía = no se puede abrir (no «cargando» para siempre)
  const [text, setText] = useState<string | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const kind = viewKind(name, mime);

  useEffect(() => {
    closeBtn.current?.focus();
    if (typeof url !== 'string') url().then((u) => (u ? setHref(u) : setFailed(true)), () => setFailed(true));
  }, [url]);
  useEffect(() => {
    if (kind !== 'text' || !href) return;
    fetch(href).then((r) => (r.ok ? r.text() : Promise.reject())).then((s) => setText(s.slice(0, 200_000)), () => setFailed(true));
  }, [kind, href]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const download = async () => {
    if (!href) return;
    try {
      const blob = await (await fetch(href)).blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch { window.open(href, '_blank', 'noopener,noreferrer'); }   // otro dominio sin permiso de lectura: que lo baje el navegador
  };

  const btn = 'inline-flex items-center gap-1.5 rounded border border-white/30 px-2.5 py-1 text-xs text-white hover:bg-white/10 disabled:opacity-40';
  return (
    <div className="fixed inset-0 z-[210] flex flex-col bg-black/85 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={name} data-testid="file-viewer" onClick={onClose}>
      <div className="flex items-center gap-2 px-4 py-2 text-white" onClick={(e) => e.stopPropagation()}>
        <span className="flex-1 truncate text-sm font-medium" title={name}>{name}</span>
        <button type="button" className={btn} disabled={!href} onClick={() => void download()}><Download size={13} />{t('viewer.download')}</button>
        <button type="button" className={btn} disabled={!href} onClick={() => href && window.open(href, '_blank', 'noopener,noreferrer')}><ExternalLink size={13} />{t('viewer.newTab')}</button>
        <button ref={closeBtn} type="button" className={btn} aria-label={t('common.close')} onClick={onClose}><X size={14} /></button>
      </div>
      <div className="flex flex-1 min-h-0 items-center justify-center p-4">
        <div className="flex max-h-full max-w-full" onClick={(e) => e.stopPropagation()}>
          {failed ? <p className="text-sm text-white">{t('viewer.failed')}</p>
            : !href ? <p className="text-sm text-white/70">{t('common.loading')}</p>
            : kind === 'image' ? <img src={href} alt={name} className="max-h-[calc(100vh-6rem)] max-w-full object-contain" />
            : kind === 'pdf' ? <iframe src={href} title={name} className="h-[calc(100vh-6rem)] w-[min(900px,92vw)] rounded bg-white" />
            : kind === 'text' ? <pre className="max-h-[calc(100vh-6rem)] w-[min(900px,92vw)] overflow-auto rounded bg-white p-4 text-xs text-black whitespace-pre-wrap break-words">{text ?? t('common.loading')}</pre>
            : <div className="flex flex-col items-center gap-3 rounded bg-white/10 px-8 py-6 text-white"><FileText size={32} /><span className="text-sm">{t('viewer.noPreview')}</span>
                <button type="button" className={btn} onClick={() => void download()}><Download size={13} />{t('viewer.download')}</button></div>}
        </div>
      </div>
    </div>
  );
}

export function openFileViewer(options: FileViewerOptions): void {
  const previousFocus = document.activeElement as HTMLElement | null;
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const close = () => { root.unmount(); container.remove(); previousFocus?.focus?.(); };
  root.render(<FileViewer {...options} onClose={close} />);
}
