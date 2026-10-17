import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { StepsCollapse } from './StepsCollapse';
import { useSqlPreview } from './useSqlPreview';
import { DDLApprovalButton } from '../forge/DDLApprovalButton';
import type { DdlProposal, ProposalSourceMessage } from '@/utils/ddlProposalState.js';
import type { ChatPlanStep } from './types';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { TypeIssue } from '../../services/PlatformService';
import { t as tNow } from '@/i18n/forge/lang';
import { MiniMarkdown } from './MiniMarkdown';
import { useTypewriter } from './useTypewriter';
import { markdownPreview } from '../../utils/markdownPreview.js';
import { planAsEditableText } from '../../utils/planEdit.js';
import { wyrdPrompt } from '@/components/ui/wyrdDialog';
import type { SavedFact } from '../../utils/siteData.js';
import { savedFactsList, pendingFieldsList } from '../../utils/siteFactsText';

/** La respuesta de la IA se escribe sola (2026-10-01); el formato se aplica sobre lo ya escrito. */
function TypedMarkdown({ text }: { text: string }) {
  return <MiniMarkdown text={useTypewriter(text)} />;
}

/**
 * ResultCards — las 5 variantes de tarjeta de resultado (Bloque 3 del
 * rediseño) + una sexta (ErrorCard) que el mockup no cubre pero que el chat
 * ya necesitaba: saldo insuficiente y "no pude arreglar el error de compilar
 * tras 3 intentos" son estados reales del pipeline, no cosméticos — quitarlos
 * habría sido una regresión, no una limpieza. Se pinta con el mismo look
 * neutro que CANCELADO (ninguno de los dos es "acción pendiente" en rojo).
 *
 * Regla dura del padre (ChatInterface): en 'listo' se monta EXACTAMENTE una
 * de estas por vez — la exclusión vive ahí, no aquí.
 */

function FilesLine({ count, seconds }: { count: number; seconds: number }) {
  const { t, tn } = useForgeLang();
  return (
    <div className="fc-resumen-texto" style={{ fontSize: 12, marginBottom: 11 }}>
      <b>{tn('chat.files.modified', count)}</b> · {t('chat.files.compiled')} · {seconds}s
    </div>
  );
}

interface StepsProps {
  steps: string[];
  completedCount: number;
}

// ---------------------------------------------------------------------------
// 3.1 — RESUMEN
// ---------------------------------------------------------------------------
export function ResumenCard({
  text,
  filesCount,
  durationSeconds,
  steps,
  completedCount,
  onOpenHistory,
  offer,
  isLoading = false,
  onOffer,
}: StepsProps & {
  text?: string; filesCount: number; durationSeconds: number; onOpenHistory: () => void;
  /** Pregunta del final (candado de infraestructura): la decisión es del usuario. */
  offer?: { text: string; action: string; label: string };
  isLoading?: boolean;
  onOffer?: (action: string) => void;
}) {
  const { t, tn } = useForgeLang();
  const [offerSent, setOfferSent] = useState(false);
  return (
    <div className="fc-pieza">
      <div className="fc-resumen">
        <div className="fc-resumen-texto">
          {/* 2026-09-30 (Samuel): la tarjeta dice lo mismo que el historial
              ("Listo. Cambié 1 archivo: HeroSection"); sin texto, el conteo. */}
          {text
            ? <>{text} · {durationSeconds}s</>
            : <><b>{tn('chat.files.modified', filesCount)}</b> · {t('chat.files.compiled')} · {durationSeconds}s</>}
        </div>
        <button type="button" className="fc-pill" onClick={onOpenHistory}>{t('chat.card.fullHistory')}</button>
      </div>
      {offer && onOffer && (
        <>
          <div className="fc-sep" />
          <div className="fc-resumen-texto" style={{ marginBottom: 8 }}>{offer.text}</div>
          <div className="fc-accion-fila">
            <button
              type="button"
              className="fc-accion-btn"
              disabled={isLoading || offerSent}
              onClick={() => { setOfferSent(true); onOffer(offer.action); }}
            >
              {offer.label}
            </button>
          </div>
        </>
      )}
      {steps.length > 0 && (
        <>
          <div className="fc-sep" />
          <StepsCollapse steps={steps} completedCount={completedCount} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// DATOS DEL NEGOCIO (K3, 2026-10-17) — debajo de la tarjeta del turno:
//  - lo que se guardó desde el mensaje, SIEMPRE con qué y dónde, y "Deshacer";
//  - los pendientes que quedan tras la primera generación, con "Llenar datos".
// ---------------------------------------------------------------------------
export function SiteFactsCard({ saved, showSavedText, pending, isLoading = false, onUndo, onFill }: {
  saved?: SavedFact[];
  /** false cuando la respuesta del turno ya dice qué se guardó (sólo datos). */
  showSavedText: boolean;
  pending?: string[];
  isLoading?: boolean;
  onUndo?: () => Promise<void>;
  onFill?: () => void;
}) {
  const { t, tn } = useForgeLang();
  const [undoing, setUndoing] = useState(false);
  const hasSaved = !!saved && saved.length > 0 && !!onUndo;
  const hasPending = !!pending && pending.length > 0 && !!onFill;
  if (!hasSaved && !hasPending) return null;
  return (
    <div className="fc-pieza">
      {hasSaved && (
        <>
          {showSavedText && <div className="fc-resumen-texto" style={{ marginBottom: 8 }}>{t('facts.savedNote', { list: savedFactsList(saved!) })}</div>}
          <div className="fc-accion-fila">
            <button
              type="button"
              className="fc-accion-btn"
              disabled={isLoading || undoing}
              onClick={async () => { setUndoing(true); try { await onUndo!(); } finally { setUndoing(false); } }}
            >
              {t('facts.undo')}
            </button>
          </div>
        </>
      )}
      {hasSaved && hasPending && <div className="fc-sep" />}
      {hasPending && (
        <>
          <div className="fc-resumen-texto" style={{ marginBottom: 8 }}>
            {tn('facts.pendingAfterBuild', pending!.length, { list: pendingFieldsList(pending!) })}
          </div>
          <div className="fc-accion-fila">
            <button type="button" className="fc-accion-btn" disabled={isLoading} onClick={onFill}>
              {t('facts.fill')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ÚLTIMO MENSAJE — al abrir un proyecto con historial (2026-09-30, Samuel:
// sin tarjeta no había forma de llegar al historial). Tras recargar sólo
// existe el texto: no se muestran archivos, segundos ni pasos.
// ---------------------------------------------------------------------------
export function UltimoMensajeCard({ text, onOpenHistory }: { text: string; onOpenHistory: () => void }) {
  const { t } = useForgeLang();
  return (
    <div className="fc-pieza">
      <div className="fc-resumen">
        <div
          className="fc-resumen-texto"
          style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', whiteSpace: 'pre-line' }}
        >
          {/* Texto limpio, sin markdown en crudo (2026-10-08); el formato
              completo está en el historial. */}
          {markdownPreview(text)}
        </div>
        <button type="button" className="fc-pill" onClick={onOpenHistory}>{t('chat.card.fullHistory')}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// MIGRACIÓN PENDIENTE DE UN TURNO ANTERIOR (2026-09-30, decisión de Samuel):
// antes la tarjeta DDL de una migración vieja sin aplicar ganaba siempre y
// tapaba el resultado de cada pedido nuevo. Ahora manda el resultado nuevo y
// la migración vieja queda como esta línea: "Revisar" abre su tarjeta de
// siempre; "Descartar" (con confirmación) la cierra SIN tocar la base.
// ---------------------------------------------------------------------------
export function PendingDdlNotice({
  paths,
  reviewOpen,
  onToggleReview,
  onDismiss,
  disabled,
}: {
  paths: string[];
  reviewOpen: boolean;
  onToggleReview: () => void;
  onDismiss: () => void;
  disabled?: boolean;
}) {
  const { t } = useForgeLang();
  const [confirming, setConfirming] = useState(false);
  const names = paths.map((p) => p.split('/').pop() ?? p).join(', ');
  return (
    <div className="fc-pieza" style={{ padding: '10px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--fc-texto-2)' }}>
          {confirming ? t('chat.ddl.dismissConfirm') : t('chat.ddl.pending', { names })}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          {confirming ? (
            <>
              <button type="button" className="fc-pill" disabled={disabled} onClick={() => { setConfirming(false); onDismiss(); }}>
                {t('chat.ddl.dismissYes')}
              </button>
              <button type="button" className="fc-pill" onClick={() => setConfirming(false)}>
                {t('common.cancel')}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="fc-pill" onClick={onToggleReview}>
                {reviewOpen ? t('chat.ddl.hide') : t('chat.ddl.review')}
              </button>
              <button type="button" className="fc-pill" disabled={disabled} onClick={() => setConfirming(true)}>
                {t('chat.ddl.dismiss')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Ocultar / Descartar dentro de la fila de acciones de la tarjeta DDL, SÓLO
 * cuando la tarjeta se abrió con "Revisar" desde PendingDdlNotice (2026-10-01,
 * Samuel: en la línea chica casi no se veían). Mismo estilo que "Ver el SQL".
 */
export function PendingDdlActions({
  onHide,
  onDismiss,
  disabled,
  dismissLabel,
}: {
  /** Sólo en "Revisar" de una migración de un turno anterior. */
  onHide?: () => void;
  onDismiss: () => void;
  disabled?: boolean;
  /** "No aplicar" en la tarjeta del último pedido; "Descartar" por defecto. */
  dismissLabel?: string;
}) {
  const { t } = useForgeLang();
  const [confirming, setConfirming] = useState(false);
  if (confirming) {
    return (
      <>
        <span className="fc-accion-cuerpo" style={{ margin: 0, fontSize: 12 }}>{t('chat.ddl.dismissConfirm')}</span>
        <button type="button" className="fc-accion-btn fc-rechazar" disabled={disabled} onClick={() => { setConfirming(false); onDismiss(); }}>
          {t('chat.ddl.dismissYes')}
        </button>
        <button type="button" className="fc-accion-btn fc-secundario" onClick={() => setConfirming(false)}>
          {t('common.cancel')}
        </button>
      </>
    );
  }
  return (
    <>
      {onHide && (
        <button type="button" className="fc-accion-btn fc-secundario" onClick={onHide}>
          {t('chat.ddl.hide')}
        </button>
      )}
      <button type="button" className="fc-accion-btn fc-rechazar" disabled={disabled} onClick={() => setConfirming(true)}>
        {dismissLabel ?? t('chat.ddl.dismiss')}
      </button>
    </>
  );
}

// ---------------------------------------------------------------------------
// 3.2 — DDL (aprobación de migración)
// ---------------------------------------------------------------------------
export function DDLCard({
  bodyText,
  proposal,
  projectId,
  isReadOnly,
  isLoading,
  getMessages,
  onOutcome,
  filesCount,
  durationSeconds,
  steps,
  completedCount,
  onOpenHistory,
  extraActions,
  hideHistory,
  warning,
  suggestedAction,
  onSuggestedAction,
}: StepsProps & {
  /** Aviso del turno (p. ej. la guardia de datos personales): visible aquí, no sólo en el historial. */
  warning?: string;
  /** "Arreglarlo" del aviso (2026-10-13): arregla la migración ANTES de aplicarla. */
  suggestedAction?: string;
  onSuggestedAction?: (action: string) => void;
  /** "No aplicar" (último pedido) u Ocultar / Descartar (Revisar de un turno anterior). */
  extraActions?: React.ReactNode;
  /** En "Revisar" el historial no cabe en la fila: se quita. */
  hideHistory?: boolean;
  bodyText: string;
  proposal: DdlProposal;
  projectId?: string | null;
  isReadOnly?: boolean;
  isLoading: boolean;
  getMessages: () => ProposalSourceMessage[];
  onOutcome: (content: string) => void;
  filesCount: number;
  durationSeconds: number;
  onOpenHistory: () => void;
}) {
  const sql = useSqlPreview(projectId, proposal.paths);
  const { t } = useForgeLang();

  return (
    <div className="fc-pieza fc-accion">
      <span className="fc-marcador">{t('chat.card.ddl.tag')}</span>
      <div className="fc-pieza-head">
        <span className="fc-pieza-titulo">{t('chat.card.ddl.title')}</span>
      </div>
      <p className="fc-accion-cuerpo">{bodyText} {t('chat.card.ddl.body')}</p>
      {warning && (
        <p className="fc-accion-cuerpo" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', color: 'rgba(245, 190, 90, .95)' }}>
          <AlertTriangle size={14} style={{ flex: '0 0 auto', marginTop: 3 }} />
          <span>{warning}</span>
        </p>
      )}
      <div className="fc-accion-fila">
        {warning && suggestedAction && onSuggestedAction && (
          <button
            type="button"
            className="fc-accion-btn"
            disabled={isReadOnly || isLoading}
            onClick={() => onSuggestedAction(suggestedAction)}
          >
            {t('chat.card.security.fix')}
          </button>
        )}
        <DDLApprovalButton
          proposal={proposal}
          projectId={projectId}
          getMessages={getMessages}
          onOutcome={onOutcome}
          disabled={isReadOnly || isLoading}
        />
        <button type="button" className="fc-accion-btn fc-secundario" onClick={sql.toggle} disabled={sql.loading}>
          {sql.loading ? t('chat.card.ddl.reading') : sql.open ? t('chat.card.ddl.hideSql') : t('chat.card.ddl.showSql')}
        </button>
        {extraActions}
        {!hideHistory && (
          <button type="button" className="fc-accion-btn fc-secundario" onClick={onOpenHistory}>
            {t('chat.card.fullHistory')}
          </button>
        )}
      </div>
      {sql.open && (
        <div style={{ marginTop: 10 }}>
          {sql.error && (
            <p className="fc-accion-cuerpo" style={{ color: 'rgba(214,40,40,.85)', margin: 0 }}>{sql.error}</p>
          )}
          {sql.sqlByPath?.map(([path, text]) => (
            <div key={path} style={{ marginTop: 8 }}>
              <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--fc-texto-3)', marginBottom: 4 }}>
                {sql.fileName(path)}
              </div>
              {/* Altura limitada con su propio scroll (2026-10-01, Samuel: un SQL
                  largo dejaba "Aplicar" fuera de la vista). */}
              <pre className="fc-accion-cuerpo fc-sql" style={{ margin: 0, whiteSpace: 'pre-wrap', overflow: 'auto', maxHeight: '32vh', fontFamily: 'var(--fc-mono)', fontSize: 11 }}>
                {text}
              </pre>
            </div>
          ))}
        </div>
      )}
      <div className="fc-sep" />
      <FilesLine count={filesCount} seconds={durationSeconds} />
      <StepsCollapse steps={steps} completedCount={completedCount} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3.3 — SEGURIDAD (guard RLS/código de cliente actuó, sin nada que aprobar)
// ---------------------------------------------------------------------------
export function SeguridadCard({
  warningText,
  filesCount,
  durationSeconds,
  steps,
  completedCount,
  onOpenHistory,
  suggestedAction,
  isLoading = false,
  onSuggestedAction,
}: StepsProps & {
  warningText: string;
  filesCount: number;
  durationSeconds: number;
  onOpenHistory: () => void;
  /** Hay algo que Wyrd no arregló solo: botón "Arreglarlo" (2026-10-12). */
  suggestedAction?: string;
  isLoading?: boolean;
  onSuggestedAction?: (action: string) => void;
}) {
  // "Ver qué cambió" no tiene un visor de diff dedicado — expande el mismo
  // colapsable de pasos, que es lo más cercano que existe a "qué se tocó" sin
  // inventar una vista nueva fuera de alcance de esta sesión (sólo-UI).
  const [detailOpen, setDetailOpen] = useState(false);
  const { t } = useForgeLang();
  return (
    <div className="fc-pieza fc-accion">
      <span className="fc-marcador">{t('chat.card.security.tag')}</span>
      <div className="fc-pieza-head">
        <span className="fc-pieza-titulo">
          {suggestedAction ? t('chat.card.security.titleFix') : t('chat.card.security.title')}
        </span>
      </div>
      <p className="fc-accion-cuerpo">{warningText}</p>
      <div className="fc-accion-fila">
        {suggestedAction && onSuggestedAction && (
          <button
            type="button"
            className="fc-accion-btn"
            disabled={isLoading}
            onClick={() => onSuggestedAction(suggestedAction)}
          >
            {isLoading ? <LoadingSquares size={14} style={{ marginRight: 6 }} /> : null}
            {t('chat.card.security.fix')}
          </button>
        )}
        <button type="button" className="fc-accion-btn fc-secundario" onClick={() => setDetailOpen(v => !v)}>
          {detailOpen ? t('chat.card.security.hide') : t('chat.card.security.show')}
        </button>
        <button type="button" className="fc-accion-btn fc-secundario" onClick={onOpenHistory}>
          {t('chat.card.fullHistory')}
        </button>
      </div>
      <div className="fc-sep" />
      <FilesLine count={filesCount} seconds={durationSeconds} />
      <StepsCollapse steps={steps} completedCount={completedCount} open={detailOpen} onToggle={setDetailOpen} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3.4 — PLAN (modo plan / gate de un delete en modo automático)
// ---------------------------------------------------------------------------
export function PlanCard({
  steps,
  onApprove,
  onReject,
  onEdit,
  onOpenHistory,
}: {
  steps: ChatPlanStep[];
  onApprove?: () => void;
  onReject?: () => void;
  /** "Revisar" (2026-10-08): abre el plan editable; lo enviado vuelve a planear y construye. */
  onEdit?: (text: string) => void;
  onOpenHistory: () => void;
}) {
  const ordered = [...steps].sort((a, b) => a.order - b.order);
  const deletions = ordered.filter(s => s.action === 'delete');
  const { t, tn } = useForgeLang();
  const intro = tn('chat.card.plan.intro', steps.length);

  return (
    <div className="fc-pieza fc-accion">
      <span className="fc-marcador">{t('chat.card.plan.tag')}</span>
      <div className="fc-pieza-head">
        <span className="fc-pieza-titulo">{t('chat.card.plan.title')}</span>
      </div>
      <p className="fc-accion-cuerpo">{intro}</p>
      <ul className="fc-pasos" style={{ marginBottom: 14 }}>
        {ordered.map((step, i) => (
          <li key={i} className="fc-paso fc-listo">
            <span className="fc-marca" />
            <span>
              {step.summary || step.description}
              {step.action === 'delete' && (
                <span style={{ display: 'block', color: 'rgba(214,40,40,.85)', fontSize: 12 }}>
                  {t('chat.card.plan.deletes', { file: step.file_path })}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {deletions.length > 0 && (
        <p className="fc-accion-cuerpo" style={{ fontSize: 12 }}>
          {t('chat.card.plan.deleteNote')}
        </p>
      )}
      <div className="fc-accion-fila">
        <button type="button" className="fc-accion-btn" onClick={onApprove}>{t('chat.card.plan.build')}</button>
        <button
          type="button"
          className="fc-accion-btn fc-secundario"
          disabled={!onEdit}
          title={onEdit ? undefined : t('common.comingSoon')}
          onClick={async () => {
            if (!onEdit) return;
            const text = await wyrdPrompt({
              title: t('chat.card.plan.reviewTitle'),
              message: t('chat.card.plan.reviewHint'),
              defaultValue: planAsEditableText(ordered),
              confirmLabel: t('chat.card.plan.reviewSend'),
              multiline: true,
            });
            if (text && text.trim()) onEdit(text);
          }}
        >
          {t('chat.card.plan.edit')}
        </button>
        <button type="button" className="fc-accion-btn fc-secundario" onClick={onOpenHistory}>
          {t('chat.card.fullHistory')}
        </button>
        <button type="button" className="fc-accion-btn fc-rechazar" onClick={onReject}>{t('chat.card.plan.reject')}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// RESPUESTA — el turno terminó con TEXTO de la IA (respuesta a una pregunta o
// pregunta de aclaración), no con cambios. Antes caía en RESUMEN y mostraba
// "0 archivos modificados" sin el texto: "el modal no dice nada". Si la IA
// propone una acción (SUGGESTED_ACTION), va como botón.
// ---------------------------------------------------------------------------
export function RespuestaCard({
  text,
  suggestedAction,
  isLoading,
  onSuggestedAction,
  onOpenHistory,
}: {
  text: string;
  suggestedAction?: string;
  isLoading: boolean;
  onSuggestedAction: (action: string) => void;
  onOpenHistory: () => void;
}) {
  const { t } = useForgeLang();
  return (
    <div className="fc-pieza">
      <div className="fc-accion-cuerpo fc-respuesta">
        <TypedMarkdown text={text} />
      </div>
      <div className="fc-accion-fila">
        {suggestedAction && (
          <button
            type="button"
            className="fc-accion-btn"
            disabled={isLoading}
            onClick={() => onSuggestedAction(suggestedAction)}
          >
            {suggestedAction}
          </button>
        )}
        <button type="button" className="fc-accion-btn fc-secundario" onClick={onOpenHistory}>
          {t('chat.card.fullHistory')}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bucket 6 — FUNCIONA, PERO AÚN NO SE PUEDE PUBLICAR
// La segunda puerta del Verifier dejó errores de tipos: el preview (esbuild)
// no los ve, pero `tsc -b` en Vercel sí y no construiría. "Arreglar ahora"
// manda al chat un pedido con la lista exacta, igual que "Corregir con IA".
// ---------------------------------------------------------------------------
const TYPE_ERRORS_SHOWN = 8;

/** Pedido que envía "Arreglar ahora": la lista literal, en el idioma elegido. */
export function buildTypeFixPrompt(errors: TypeIssue[]): string {
  const list = errors
    .map((e) => `- ${e.file ?? '?'}${e.line ? `(${e.line},${e.column ?? 0})` : ''}: TS${e.code} ${e.message}`)
    .join('\n');
  return tNow('chat.types.fixPrompt', { list });
}

export function TypeErrorsCard({
  errors,
  isLoading,
  onFix,
}: {
  errors: TypeIssue[];
  isLoading: boolean;
  onFix: (prompt: string) => void;
}) {
  const { t, tn } = useForgeLang();
  const [open, setOpen] = useState(false);
  const shown = errors.slice(0, TYPE_ERRORS_SHOWN);
  const rest = errors.length - shown.length;
  return (
    <div className="fc-pieza fc-accion">
      <span className="fc-marcador"><AlertTriangle size={11} style={{ marginRight: 2 }} />{t('chat.types.tag')}</span>
      <div className="fc-pieza-head">
        <span className="fc-pieza-titulo">{t('chat.types.title')}</span>
      </div>
      <p className="fc-accion-cuerpo">{tn('chat.types.body', errors.length)}</p>
      <div className="fc-accion-fila">
        <button type="button" className="fc-accion-btn" disabled={isLoading} onClick={() => onFix(buildTypeFixPrompt(errors))}>
          {isLoading ? <LoadingSquares size={14} style={{ marginRight: 6 }} /> : null}
          {t('chat.types.fix')}
        </button>
        <button type="button" className="fc-accion-btn fc-secundario" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? t('chat.types.hide') : t('chat.types.show')}
        </button>
      </div>
      {open && (
        <ul className="fc-accion-cuerpo" style={{ margin: '10px 0 0', paddingLeft: 16, fontFamily: 'var(--fc-mono)', fontSize: 12 }}>
          {shown.map((e, i) => (
            <li key={i} style={{ marginBottom: 6 }}>
              {e.file ?? '?'}{e.line ? `:${e.line}` : ''} — {e.message}
            </li>
          ))}
          {rest > 0 && <li style={{ listStyle: 'none' }}>{t('chat.types.more', { count: rest })}</li>}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3.5 — CANCELADO
// ---------------------------------------------------------------------------
export function CanceladoCard({ steps, completedCount, onResume }: StepsProps & { completedCount: number; onResume: () => void }) {
  const { t } = useForgeLang();
  return (
    <div className="fc-pieza fc-neutra">
      <span className="fc-marcador">{t('chat.card.cancelled.tag')}</span>
      <div className="fc-pieza-head">
        <span className="fc-pieza-titulo">{t('chat.card.cancelled.title')}</span>
      </div>
      <p className="fc-accion-cuerpo">
        {t('chat.card.cancelled.body')}
      </p>
      <div className="fc-accion-fila">
        <button type="button" className="fc-accion-btn" onClick={onResume}>{t('chat.card.cancelled.resume')}</button>
      </div>
      {steps.length > 0 && (
        <>
          <div className="fc-sep" />
          <StepsCollapse steps={steps} completedCount={completedCount} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Extra (no está en el mockup, pero quitarla habría sido una regresión real):
// saldo insuficiente / no se pudo arreglar el error de compilar tras 3
// intentos. Mismo look neutro que CANCELADO — tampoco es "acción pendiente".
// ---------------------------------------------------------------------------
export function ErrorCard({
  text,
  retryLabel,
  onRetry,
  errorDetail,
  suggestedAction,
  actionLabel,
  isLoading,
  onSuggestedAction,
}: {
  text: string;
  /** "Reintentar" / "Empezar de nuevo" (2026-10-16): se desactiva al primer clic. */
  retryLabel?: string;
  onRetry?: () => void;
  errorDetail?: string;
  suggestedAction?: string;
  actionLabel?: string;
  isLoading: boolean;
  onSuggestedAction: (action: string) => void;
}) {
  const [showDetail, setShowDetail] = useState(false);
  const [retried, setRetried] = useState(false);
  const { t } = useForgeLang();
  return (
    <div className="fc-pieza fc-neutra">
      <span className="fc-marcador"><AlertTriangle size={11} style={{ marginRight: 2 }} />{t('chat.card.error.tag')}</span>
      <div className="fc-pieza-head">
        <span className="fc-pieza-titulo">{text}</span>
      </div>
      {errorDetail && (
        <div className="fc-accion-fila" style={{ marginBottom: 10 }}>
          <button type="button" className="fc-accion-btn fc-secundario" onClick={() => setShowDetail(v => !v)}>
            {showDetail ? t('chat.card.error.hide') : t('chat.card.error.show')}
          </button>
        </div>
      )}
      {showDetail && errorDetail && (
        <pre className="fc-accion-cuerpo" style={{ whiteSpace: 'pre-wrap', overflowX: 'auto', fontFamily: 'var(--fc-mono)', fontSize: 11 }}>
          {errorDetail}
        </pre>
      )}
      {retryLabel && onRetry && (
        <div className="fc-accion-fila">
          <button
            type="button"
            className="fc-accion-btn"
            disabled={isLoading || retried}
            onClick={() => { setRetried(true); onRetry(); }}
          >
            {retryLabel}
          </button>
        </div>
      )}
      {suggestedAction && (
        <div className="fc-accion-fila">
          <button
            type="button"
            className="fc-accion-btn"
            disabled={isLoading}
            onClick={() => onSuggestedAction(suggestedAction)}
          >
            {isLoading ? <LoadingSquares size={14} style={{ marginRight: 6 }} /> : null}
            {actionLabel ?? suggestedAction}
          </button>
        </div>
      )}
    </div>
  );
}
