import { openFileViewer } from '@/components/ui/fileViewer';
import { useLayoutEffect, useRef } from 'react';
import { Paperclip, Mic, ArrowUp, Square, X, FileText, Image as ImageIcon, Crosshair, FileArchive } from 'lucide-react';
import type { ProjectAsset } from '@/services/PlatformService';
import { targetFile, targetKind, type PickedTarget } from '@/utils/previewBridge';
import type { ForgeKey } from '@/i18n/forge/en';
import LoadingSquares from '../brand/LoadingSquares';
import { ModeSelector } from './ModeSelector';
import type { ChatSendMode } from '@/utils/chatModeMark.js';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

/**
 * Typebar — Bloque 1 del rediseño: nodo vivo | selector de modo | input |
 * adjuntar | dictar | enviar↔cancelar.
 *
 * Sin la pista de debajo (texto "Modo automático"/"Modo plan · ...") — el
 * propio dropdown de modo ya dice en qué modo está y qué hace cada uno al
 * abrirse; repetirlo en una línea aparte era redundante (pedido explícito,
 * 2026-09-20). Los créditos se movieron arriba del todo, ver CreditsBadge en
 * ChatInterface.tsx — ya no viven en esta pista tampoco.
 *
 * Dictar no tiene capacidad real detrás hoy — se pinta inerte con tooltip
 * "Próximamente", mismo trato que "Editar el plan".
 *
 * Adjuntar (bloque 3, 2026-10-07): fotos y PDFs, en fichas encima de la barra.
 * Cada ficha dice si leerla gasta créditos (la IA mira las fotos y lee los
 * PDFs una vez al enviar; un SVG sólo aporta su dirección).
 * 2026-12-05: el clip acepta cualquier archivo; el servidor decide si sirve (la ficha muestra el motivo si no).
 */

export interface AttachmentChip {
  key: string;
  name: string;
  kind: 'image' | 'document' | 'file' | 'zip';
  mime: string;
  status: 'uploading' | 'ready' | 'error';
  /** E2b (sitio importado): true = solo se la muestra al editor, no se guarda en el sitio. */
  reference?: boolean;
  asset?: ProjectAsset;
  /** CLIP2: un zip = una ficha; sus archivos ya subidos (cada uno con su sitePath) y los que se saltaron. */
  files?: ProjectAsset[];
  skipped?: string[];
  error?: string;
}
export function Typebar({
  value,
  onChange,
  onSend,
  isBusy,
  isCancelling,
  mode,
  onModeChange,
  onModeMenuOpenChange,
  inputRef,
  attachments = [],
  onAttach,
  onToggleReference,
  onRemoveAttachment,
  pointer,
}: {
  /** E1: «Señalar» (sitio importado con edición por chat): modo activo, fichas elegidas (máx. 3) y sus acciones. */
  pointer?: { active: boolean; targets: PickedTarget[]; onToggle: () => void; onRemove: (index: number) => void };
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  isBusy: boolean;
  /** El cierre de una cancelación ya en curso — el botón se deshabilita para no mandar un segundo abort. */
  isCancelling?: boolean;
  mode: ChatSendMode;
  onModeChange: (mode: ChatSendMode) => void;
  /** N2/9: el selector de modo avisa cuando abre o cierra su menú. */
  onModeMenuOpenChange?: (open: boolean) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  attachments?: AttachmentChip[];
  /** Sin él (sin proyecto o sólo lectura) el clip queda inerte. */
  onAttach?: (files: FileList | File[] | null, opts?: { pasted?: boolean }) => void;
  /** E2b: cambia una imagen entre «Usar en el sitio» y «Solo mostrársela al editor». Solo en sitios importados. */
  onToggleReference?: (key: string) => void;
  onRemoveAttachment?: (key: string) => void;
}) {
  const { t, tn } = useForgeLang();
  const fileRef = useRef<HTMLInputElement>(null);

  // Alto según el texto: se mide en cada cambio; el tope lo pone el CSS
  // (max-height) y pasado el tope la caja se desplaza por dentro.
  useLayoutEffect(() => {
    const box = inputRef.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight}px`;
  }, [value, inputRef]);


  const chipNote = (a: AttachmentChip) => {
    if (a.status === 'uploading') return t('chat.attach.uploading');
    if (a.status === 'error') return t('chat.attach.failed', { message: a.error ?? '' });
    // CLIP3: un documento se lee en cada mensaje (las lecturas guardadas eran del generador retirado).
    if (a.kind === 'document') return t('chat.attach.willRead');
    if (a.kind === 'zip') {
      const note = tn('chat.attach.zipNote', a.files?.length ?? 0);
      return a.skipped?.length ? `${note} · ${tn('chat.attach.zipSkipped', a.skipped.length, { names: a.skipped.slice(0, 3).join(', ') + (a.skipped.length > 3 ? '…' : '') })}` : note;
    }
    if (a.kind === 'file') return t('chat.attach.willSave');
    return a.mime === 'image/svg+xml' ? t('chat.attach.willSave') : t('chat.attach.willSee');
  };
  return (
    <div className="fc-stack fc-stack-barra">
      {pointer && pointer.targets.length > 0 && (
        <ul className="fc-adjuntos" aria-label={t('chat.point.list')} data-testid="point-chips">
          {pointer.targets.map((tg, i) => {
            const label = `${t(`chat.point.k.${targetKind(tg.tag)}` as ForgeKey)}${tg.text ? ` "${tg.text}"` : ''} · ${targetFile(tg.path)}`;
            return (
              <li key={`${tg.path}|${tg.selector}`} className="fc-adjunto">
                <Crosshair size={13} />
                <span className="fc-adjunto-nombre" title={label}>{label}</span>
                <button type="button" className="fc-adjunto-quitar" aria-label={t('chat.point.remove')} disabled={isBusy} onClick={() => pointer.onRemove(i)}>
                  <X size={12} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {attachments.length > 0 && (
        <ul className="fc-adjuntos" aria-label={t('chat.input.attach')}>
          {attachments.map((a) => (
            <li key={a.key} className={`fc-adjunto ${a.status === 'error' ? 'fc-adjunto-error' : ''}`}>
              {a.status === 'uploading'
                ? <LoadingSquares size={12} />
                : a.kind === 'image' ? (a.asset?.public_url ? <img src={a.asset.public_url} alt="" className="fc-adjunto-mini" /> : <ImageIcon size={13} />) : a.kind === 'zip' ? <FileArchive size={13} /> : <FileText size={13} />}
              {a.asset?.public_url && a.status === 'ready'
                ? <button type="button" className="fc-adjunto-nombre fc-adjunto-ver" title={a.name} data-testid="chip-view" onClick={() => openFileViewer({ name: a.name, url: a.asset!.public_url, mime: a.mime })}>{a.name}</button>
                : <span className="fc-adjunto-nombre" title={a.name}>{a.name}</span>}
              <span className="fc-adjunto-nota">{a.reference ? t('chat.attach.refNote') : chipNote(a)}</span>
              {onToggleReference && a.kind === 'image' && a.status === 'ready' && (
                <button type="button" className="fc-adjunto-quitar" style={{ width: 'auto', padding: '0 6px', fontSize: 11 }} disabled={isBusy} data-testid="ref-toggle" onClick={() => onToggleReference(a.key)}>
                  {a.reference ? t('chat.attach.useInSite') : t('chat.attach.lookOnly')}
                </button>
              )}
              <button
                type="button"
                className="fc-adjunto-quitar"
                aria-label={t('chat.attach.remove', { name: a.name })}
                disabled={isBusy}
                onClick={() => onRemoveAttachment?.(a.key)}
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="typebar">
        <ModeSelector mode={mode} onChange={onModeChange} disabled={isBusy} onOpenChange={onModeMenuOpenChange} />
        {/* Crece con el texto hasta ~8 líneas (2026-10-08, Samuel): un pedido
            largo se puede revisar antes de enviarlo. Enter envía; Shift+Enter
            es salto de línea. */}
        <textarea
          ref={inputRef}
          rows={1}
          value={value}
          disabled={isBusy}
          placeholder={t('chat.input.placeholder')}
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => {
            // Ctrl+V con una imagen en el portapapeles la adjunta (si además trae texto, gana el texto).
            if (!onAttach || e.clipboardData.getData('text/plain')) return;
            const imgs = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
            if (imgs.length === 0) return;
            e.preventDefault();
            onAttach(imgs, { pasted: true });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSend();
            }
          }}
        />
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            onAttach?.(e.target.files);
            e.target.value = '';
          }}
        />
        {/* Clip: abre directo el selector de archivos (2026-12-06, Samuel: «Elegir de Archivos» salió del clip). */}
        <div className="fc-clip">
          <button
            type="button"
            className="fc-icon-btn"
            aria-label={t('chat.input.attach')}
            title={onAttach ? t('chat.input.attach') : t('common.comingSoon')}
            disabled={!onAttach || isBusy}
            onClick={() => fileRef.current?.click()}
          >
            <Paperclip size={14} />
          </button>
        </div>
        <button type="button" className="fc-icon-btn" aria-label={t('chat.input.dictate')} disabled title={t('common.comingSoon')}>
          <Mic size={14} />
        </button>
        {pointer && (
          <button type="button" className="fc-icon-btn" style={pointer.active ? { background: '#D62828', color: '#fff' } : undefined} aria-pressed={pointer.active} aria-label={t('chat.point.toggle')} title={t('chat.point.hint')} disabled={isBusy} onClick={pointer.onToggle} data-testid="point-toggle">
            <Crosshair size={14} />
          </button>
        )}
        <button
          type="button"
          className={`fc-icon-btn fc-enviar ${isBusy ? 'fc-cancelar' : ''}`}
          aria-label={isBusy ? t('common.cancel') : t('chat.input.send')}
          disabled={isBusy && isCancelling}
          onClick={onSend}
        >
          {isBusy ? <Square size={13} /> : <ArrowUp size={16} />}
        </button>
      </div>
    </div>
  );
}
