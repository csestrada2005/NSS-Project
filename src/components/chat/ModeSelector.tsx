import { useEffect, useRef, useState } from 'react';
import type { ChatSendMode } from '@/utils/chatModeMark.js';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

/**
 * ModeSelector — el dropdown de modo (1.3 del rediseño). SUSTITUYE al checkbox
 * "Plan Mode" que vivía junto al input (CIRUGÍA B3) — mismo par valor/setter
 * (`mode`/`onChange`, aquí como string en vez de boolean), ningún camino
 * nuevo hacia el pipeline. El padre sigue siendo dueño del valor
 * (sessionStorage vive en StudioEngine, sin cambios).
 */
export function ModeSelector({
  mode,
  onChange,
  disabled,
  onOpenChange,
}: {
  mode: ChatSendMode;
  onChange: (mode: ChatSendMode) => void;
  disabled?: boolean;
  /** N2/9: avisa al padre cuando el menú abre o cierra (el búho se esconde mientras está abierto). */
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  useEffect(() => () => onOpenChange?.(false), [onOpenChange]);
  const { t } = useForgeLang();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [open]);

  const select = (next: ChatSendMode) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <div className="fc-modo" ref={rootRef}>
      <button
        type="button"
        className="fc-modo-btn"
        aria-haspopup="true"
        aria-expanded={open}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      >
        <span className={`fc-glifo fc-${mode}`} />
        <span>{t(`chat.mode.${mode}`)}</span>
        <span className="fc-flecha">▲</span>
      </button>
      <div className={`fc-modo-menu ${open ? 'fc-abierto' : ''}`} role="menu">
        <button
          type="button"
          className="fc-modo-opt"
          role="menuitemradio"
          aria-checked={mode === 'auto'}
          onClick={() => select('auto')}
        >
          <span className="fc-glifo fc-auto" />
          <span>
            <strong>{t('chat.mode.auto')}</strong>
            <span>{t('chat.mode.autoHint')}</span>
          </span>
        </button>
        <button
          type="button"
          className="fc-modo-opt"
          role="menuitemradio"
          aria-checked={mode === 'plan'}
          onClick={() => select('plan')}
        >
          <span className="fc-glifo fc-plan" />
          <span>
            <strong>{t('chat.mode.plan')}</strong>
            <span>{t('chat.mode.planHint')}</span>
          </span>
        </button>
        {/* Chat (2026-10-08): la IA sólo responde; el pipeline ni clasifica. */}
        <button
          type="button"
          className="fc-modo-opt"
          role="menuitemradio"
          aria-checked={mode === 'chat'}
          onClick={() => select('chat')}
        >
          <span className="fc-glifo fc-chat" />
          <span>
            <strong>{t('chat.mode.chat')}</strong>
            <span>{t('chat.mode.chatHint')}</span>
          </span>
        </button>
      </div>
    </div>
  );
}
