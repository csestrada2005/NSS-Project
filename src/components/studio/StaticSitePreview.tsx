import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Code2, ExternalLink, History, Menu, MessageSquare, RefreshCw, Settings } from 'lucide-react';
import { platformService } from '@/services/PlatformService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { ViewportToggle } from './ViewportToggle';
import { LangToggle } from '../forge/LangToggle';
import { WyrdSelect } from '../ui/WyrdSelect';
import { ThemeToggle } from '../ThemeToggle';
import LoadingSquares from '../brand/LoadingSquares';
import type { ViewportMode } from './types';
import type { LintFinding } from '@/utils/layoutLint';
import { acceptPreviewMessage, pageUrl, type CheckResult, type PickedTarget, type PreviewCheck, type PreviewMessage, type TestAction, type TestBridge } from '@/utils/previewBridge';
import './previewNavbar.css';

// Vista previa de un sitio importado (kind 'static', A2b). El sitio vive en su propia dirección (<token>.<PREVIEW_HOST>, la sirve el
// servidor de Wyrd con sandbox) y aquí sólo se muestra en un marco. Nada se compila.
// Con el aislamiento encendido el marco NO lleva allow-same-origin (como la cabecera del servidor); si el servidor lo apaga, sí.
const FRAME_SANDBOX = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads';
const WIDTH: Record<ViewportMode, string> = { desktop: '100%', tablet: '768px', mobile: '390px' };

/** E2a: abre la misma página en un marco oculto de 390 px, le pide la revisión de acomodo y lo destruye. null = no contestó a tiempo. */
function lintHidden(url: string, sandbox: string): Promise<LintFinding[] | null> {
  return new Promise((resolve) => {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', sandbox);
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    f.style.cssText = 'position:fixed;left:-10000px;top:0;width:390px;height:844px;border:0;opacity:0;pointer-events:none';
    const id = Math.random().toString(36).slice(2);
    let over = false;
    const end = (v: LintFinding[] | null) => { if (over) return; over = true; clearTimeout(timer); window.removeEventListener('message', onMsg); f.remove(); resolve(v); };
    const onMsg = (e: MessageEvent) => { const m = acceptPreviewMessage(e, f.contentWindow); if (m?.kind === 'lint' && m.id === id) end(m.findings); };
    const timer = setTimeout(() => end(null), 9_000);
    window.addEventListener('message', onMsg);
    f.onload = () => f.contentWindow?.postMessage({ wyrd: 'lint', id }, '*');
    f.src = url;
    document.body.appendChild(f);
  });
}

/** Archivo del sitio → dirección que abre el marco: index.html es «/» (también dentro de carpetas). */
export const pagePath = (file: string) => `/${file.replace(/(^|\/)index\.html?$/i, '$1')}`;
/** La dirección abierta sin ?consulta ni #ancla, para compararla con la lista. */
const bare = (p: string) => p.replace(/[?#].*$/, '');

type State =
  | { phase: 'loading' }
  | { phase: 'ready'; url: string; isolated: boolean }
  | { phase: 'unavailable' }
  | { phase: 'error'; message: string };

interface Props {
  projectId: string;
  viewportMode: ViewportMode;
  onViewportChange: (mode: ViewportMode) => void;
  onOpenMenu: () => void;
  onOpenChat: () => void;
  /** Abre el historial (B1, sólo con la edición por chat encendida). */
  onOpenHistory?: () => void;
  /** Abre Ajustes (el botón con la ruedita, como en el navbar de un proyecto generado). */
  onOpenSettings: () => void;
  /** WN7: abre el panel «Código» (archivos y descarga del sitio actual). */
  onOpenCode?: () => void;
  /** B3: el estudio pide aquí recargar el marco, leer sus errores y correr pruebas (solo con la sonda activa en el servidor). */
  bridgeRef?: MutableRefObject<TestBridge | null>;
  /** E1: el dueño tocó un elemento en modo «señalar» / apagó el modo desde la sonda (Escape). */
  onPick?: (target: PickedTarget) => void;
  onPickEnd?: () => void;
}

export function StaticSitePreview({ projectId, viewportMode, onViewportChange, onOpenMenu, onOpenChat, onOpenHistory, onOpenSettings, onOpenCode, bridgeRef, onPick, onPickEnd }: Props) {
  const { t } = useForgeLang();
  const onPickRef = useRef(onPick);
  const onPickEndRef = useRef(onPickEnd);
  onPickRef.current = onPick;
  onPickEndRef.current = onPickEnd;
  const [state, setState] = useState<State>({ phase: 'loading' });
  const sandboxRef = useRef(FRAME_SANDBOX);   // E2a: el marco oculto de 390 px lleva el mismo aislamiento que el visible
  sandboxRef.current = state.phase === 'ready' && !state.isolated ? `${FRAME_SANDBOX} allow-same-origin` : FRAME_SANDBOX;
  const [attempt, setAttempt] = useState(0);  // «Reintentar»: vuelve a pedir la dirección
  const [nonce, setNonce] = useState(0);       // «Recargar»: vuelve a montar el marco
  const [frameSrc, setFrameSrc] = useState('');   // dirección con la que se monta el marco (una recarga se queda en la página abierta)
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [pages, setPages] = useState<string[]>([]);   // páginas .html del sitio (menú de la barra)
  const [curPath, setCurPath] = useState('/');          // página abierta en el marco
  const opened = useRef(0);                    // instante en que se abrió el proyecto (mundo 10: segundos de «abrí» a «lo veo»)
  const addressAt = useRef(0);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const pathRef = useRef('/');                                              // B5: página abierta en el marco (la última que avisó probe-ready)
  const urlRef = useRef('');
  const reportRef = useRef<string[]>([]);                                   // último reporte de errores de la carga actual
  const reportWaiters = useRef(new Set<() => void>());
  const waiting = useRef(new Map<string, (m: PreviewMessage) => void>());   // respuestas del marco por id (pruebas, snapshot, acciones)
  const readyCount = useRef(0);                                             // B4: cuántas páginas anunciaron probe-ready
  const readySeen = useRef(0);
  const readyWaiters = useRef(new Set<() => void>());
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    opened.current = performance.now();
    setState({ phase: 'loading' });
    setFrameLoaded(false);
    pathRef.current = '/';
    setCurPath('/');
    platformService.staticPreview(projectId)
      .then((r) => {
        if (!alive) return;
        addressAt.current = performance.now();
        if (r.available && r.url) { urlRef.current = r.url; setFrameSrc(r.url); setState({ phase: 'ready', url: r.url, isolated: r.isolated !== false }); }
        else setState({ phase: 'unavailable' });
      })
      .catch((e) => { if (alive) setState({ phase: 'error', message: e?.message ?? '' }); });
    return () => { alive = false; };
  }, [projectId, attempt]);

  // Cuando un archivo del proyecto se guarda, el marco se recarga (con un respiro por si llegan varios seguidos).
  useEffect(() => {
    const onSaved = (e: Event) => {
      if ((e as CustomEvent).detail?.projectId !== projectId) return;
      clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => { setFrameLoaded(false); setFrameSrc(pageUrl(urlRef.current, pathRef.current)); setNonce((n) => n + 1); }, 600);
    };
    window.addEventListener('forge:file-saved', onSaved);
    return () => { window.removeEventListener('forge:file-saved', onSaved); clearTimeout(savedTimer.current); };
  }, [projectId]);

  // B3: lo que dice la sonda del marco. Solo cuenta si viene de la ventana de ESTE marco y con la forma esperada (previewBridge.ts).
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const m = acceptPreviewMessage(e, frameRef.current?.contentWindow);
      if (!m) return;
      if (m.kind === 'report') {
        reportRef.current = m.errors;
        reportWaiters.current.forEach((f) => f());
        reportWaiters.current.clear();
      } else if (m.kind === 'select') {
        onPickRef.current?.(m.target);
      } else if (m.kind === 'chatHotkey') {
        window.dispatchEvent(new Event('forge:chat-hotkey'));   // lo escucha StudioEngine, igual que el Ctrl+Espacio de su ventana
      } else if (m.kind === 'selectEnd') {
        onPickEndRef.current?.();
      } else if (m.kind === 'ready') {
        if (m.path) { pathRef.current = m.path; setCurPath(m.path); }
        readyCount.current++;
        readyWaiters.current.forEach((f) => f());
        readyWaiters.current.clear();
      } else {
        waiting.current.get(m.id)?.(m);
        waiting.current.delete(m.id);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!bridgeRef) return;
    bridgeRef.current = {
      report: () => reportRef.current,
      currentPage: () => pathRef.current,
      // B5: abre otra página del sitio en el marco y espera su probe-ready (máx. 10 s). Quita la recarga diferida de «archivo guardado».
      goTo: (page: string) => new Promise<boolean>((resolve) => {
        const frame = frameRef.current;
        if (!frame || !urlRef.current) return resolve(false);
        clearTimeout(savedTimer.current);
        const done = () => { clearTimeout(t); resolve(true); };
        const t = setTimeout(() => { readyWaiters.current.delete(done); resolve(false); }, 10_000);
        readyWaiters.current.add(done);
        frame.src = pageUrl(urlRef.current, `/${page.replace(/^\/+/, '')}`);
      }),
      // Recarga YA (cancela la recarga diferida de «archivo guardado») y espera el primer reporte del marco nuevo, máx. 10 s.
      reload: () => new Promise<void>((resolve) => {
        clearTimeout(savedTimer.current);
        reportRef.current = [];
        const done = () => { clearTimeout(t); resolve(); };
        const t = setTimeout(() => { reportWaiters.current.delete(done); resolve(); }, 10_000);
        reportWaiters.current.add(done);
        setFrameLoaded(false);
        setFrameSrc(pageUrl(urlRef.current, pathRef.current));
        setNonce((n) => n + 1);
      }),
      // Pide algo al marco y espera su respuesta con el mismo id (o null a los ms dados).
      ...(() => {
        const ask = <T,>(payload: Record<string, unknown>, pick: (m: PreviewMessage) => T | null, ms: number) => new Promise<T | null>((resolve) => {
          const w = frameRef.current?.contentWindow;
          if (!w) return resolve(null);
          const id = Math.random().toString(36).slice(2);
          const t = setTimeout(() => { waiting.current.delete(id); resolve(null); }, ms);
          waiting.current.set(id, (m) => { clearTimeout(t); resolve(pick(m)); });
          w.postMessage({ ...payload, id }, '*');
        });
        const tell = (wyrd: string) => { frameRef.current?.contentWindow?.postMessage({ wyrd }, '*'); };
        return {
          runChecks: (checks: PreviewCheck[]) => ask<CheckResult[]>({ wyrd: 'run-checks', checks }, (m) => (m.kind === 'results' ? m.results : null), 12_000),
          testStart: () => tell('test-start'),
          testEnd: () => tell('test-end'),
          lint: async () => {
            const main = await ask<LintFinding[]>({ wyrd: 'lint' }, (m) => (m.kind === 'lint' ? m.findings : null), 8_000);
            if (main === null) return null;
            const frame = frameRef.current;
            if (!frame || frame.clientWidth <= 420) return main;   // la vista previa ya es de celular: no hay segundo ancho
            const mobile = await lintHidden(pageUrl(urlRef.current, pathRef.current), sandboxRef.current);
            return mobile === null ? null : [...main, ...mobile];
          },
          selectStart: () => tell('select-start'),
          selectEnd: () => tell('select-end'),
          snapshot: () => ask({ wyrd: 'snapshot' }, (m) => (m.kind === 'snapshot' ? m.snapshot : null), 5_000),
          // Solo viajan los campos de la acción; el texto «say» es para el usuario, no para la página.
          act: (a: TestAction) => ask({ wyrd: 'act', action: { kind: a.kind, ref: a.ref, text: a.text, value: a.value, key: a.key, ms: a.ms } },
            (m) => (m.kind === 'act' ? { ok: m.ok, note: m.note, ...(m.layout ? { layout: m.layout } : {}) } : null), 6_000),
          waitReady: (ms: number) => new Promise<boolean>((resolve) => {
            if (readyCount.current > readySeen.current) { readySeen.current = readyCount.current; return resolve(true); }
            const done = () => { clearTimeout(t); readySeen.current = readyCount.current; resolve(true); };
            const t = setTimeout(() => { readyWaiters.current.delete(done); resolve(false); }, ms);
            readyWaiters.current.add(done);
          }),
          consumeReady: () => { const was = readyCount.current > readySeen.current; readySeen.current = readyCount.current; return was; },
        };
      })(),
    };
    return () => { bridgeRef.current = null; };
  }, [bridgeRef]);

  const onFrameLoad = () => {
    if (!frameLoaded) {
      const now = performance.now();
      // Evidencia cruda para el check: total y la parte que tardó el servidor en dar la dirección.
      console.info(`[static-preview] abrir→cargado ${Math.round(now - opened.current)} ms (dirección lista a los ${Math.round(addressAt.current - opened.current)} ms)`);
    }
    setFrameLoaded(true);
    void platformService.staticPages(projectId).then((l) => setPages(l));   // el chat pudo crear páginas nuevas: se vuelve a leer en cada carga
  };

  const reload = () => { setFrameLoaded(false); setFrameSrc(pageUrl(urlRef.current, pathRef.current)); setNonce((n) => n + 1); };

  // El menú de páginas: abre la elegida en el marco (mismo origen, lo valida pageUrl). Si la página abierta no está en la lista (otra ruta), se agrega.
  const go = (path: string) => { pathRef.current = path; setCurPath(path); reload(); };
  const options = pages.map((f) => ({ file: f, path: pagePath(f) }));
  const shown = bare(curPath);
  const known = options.some((o) => o.path === shown);

  return (
    <div className="relative flex h-full w-full flex-col" data-testid="static-site-preview">
      <div className="wf-navbar">
        <div className="wf-zone wf-left">
          <button type="button" className="wf-btn wf-icon-only" aria-label={t('studio.nav.menu')} onClick={onOpenMenu}>
            <Menu size={16} />
          </button>
        </div>
        <div className="wf-zone wf-center">
          {state.phase === 'ready' && options.length > 1 && (
            <WyrdSelect
              value={shown}
              options={[...(known ? [] : [{ value: shown, label: shown }]), ...options.map((o) => ({ value: o.path, label: o.path }))]}
              onChange={go}
              ariaLabel={t('studio.static.pages')}
              size="sm"
              className="w-[300px] !h-[34px] !bg-[var(--wf-select-bg)] !text-[var(--ink)] !border-[var(--chrome-line)] hover:!border-[var(--ink-dim)] font-mono"
            />
          )}
        </div>
        <div className="wf-zone wf-right">
          {state.phase === 'ready' && (
            <a href={state.url} target="_blank" rel="noopener noreferrer" className="wf-btn wf-icon-only" title={t('studio.static.openTab')} aria-label={t('studio.static.openTab')} data-testid="static-open-tab">
              <ExternalLink size={14} />
            </a>
          )}
          {state.phase === 'ready' && (
            <button type="button" className="wf-btn wf-icon-only" title={t('studio.static.reload')} aria-label={t('studio.static.reload')} onClick={reload}>
              <RefreshCw size={14} />
            </button>
          )}
          {onOpenHistory && (
            <button type="button" className="wf-btn wf-icon-only" title={t('studio.static.history')} aria-label={t('studio.static.history')} onClick={onOpenHistory} data-testid="static-history">
              <History size={14} />
            </button>
          )}
          <ViewportToggle mode={viewportMode} onChange={onViewportChange} />
          <div className="wf-divider" />
          <ThemeToggle iconOnly className="wf-btn" />
          <LangToggle className="wf-btn" />
          <button type="button" className="wf-btn" onClick={onOpenChat}>
            <MessageSquare size={15} />
            <span>{t('studio.nav.chat')}</span>
          </button>
          {onOpenCode && (
            <button type="button" className="wf-btn" onClick={onOpenCode} data-testid="static-open-code">
              <Code2 size={15} />
              <span>{t('studio.nav.code')}</span>
            </button>
          )}
          <button type="button" className="wf-btn" onClick={onOpenSettings}>
            <Settings size={15} />
            <span>{t('studio.nav.settings')}</span>
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 justify-center overflow-auto bg-muted/20">
        {state.phase === 'loading' && (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground" role="status">
            <LoadingSquares size={16} />
            {t('studio.static.preparing')}
          </div>
        )}
        {state.phase === 'unavailable' && (
          <p className="m-auto max-w-md px-6 text-center text-sm text-muted-foreground" role="status" data-testid="static-unavailable">{t('studio.static.noHost')}</p>
        )}
        {state.phase === 'error' && (
          <div className="m-auto flex max-w-md flex-col items-center gap-3 px-6 text-center text-sm" role="alert" data-testid="static-error">
            <p className="text-destructive">{t('studio.static.failed')}</p>
            <button type="button" className="wf-btn" onClick={() => setAttempt((n) => n + 1)}>{t('studio.static.retry')}</button>
          </div>
        )}
        {state.phase === 'ready' && (
          <div className="relative h-full" style={{ width: WIDTH[viewportMode], maxWidth: '100%' }}>
            {!frameLoaded && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/70" role="status">
                <LoadingSquares size={16} />
              </div>
            )}
            <iframe
              ref={frameRef}
              key={`${state.url}#${nonce}`}
              src={frameSrc}
              title={t('studio.static.frameTitle')}
              sandbox={state.isolated ? FRAME_SANDBOX : `${FRAME_SANDBOX} allow-same-origin`}
              className="h-full w-full border-none bg-white"
              onLoad={onFrameLoad}
              data-testid="static-frame"
            />
          </div>
        )}
      </div>
    </div>
  );
}
