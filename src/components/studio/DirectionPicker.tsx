import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { WyrdOwl } from '../brand/WyrdOwlLazy';
import { DirectionThumb, loadDirectionFonts, type ThumbBrief } from './DirectionThumb';
import { currentDirection, directionFontHrefs } from '@/utils/directionTheme.js';
import type { DirectionOption } from '@/utils/directionProposal.js';
import type { DirectionProposal } from '@/services/DesignBriefService';
import { allAnswered } from '@/utils/briefQuestions.js';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';

/**
 * Pantalla de elección de la dirección de arte (2026-10-14, bloque 2b).
 * Dos recomendadas al frente (o las 5 sin recomendada si el brief falló) y
 * "ver otras 3" debajo. Las letras de las recomendadas se cargan ANTES de
 * mostrar (máx. 1,5 s); las de las otras, al abrirlas. Elegir no llama a la IA.
 */
export function DirectionPicker({
  proposal,
  onChoose,
  busy = false,
  photosPanel,
  uploadProgress,
}: {
  proposal: DirectionProposal;
  /** `answers[i]` = texto elegido o escrito de la pregunta i (6D-2); [] si no hay preguntas. */
  onChoose: (option: DirectionOption, answers: string[]) => void;
  busy?: boolean;
  /** "¿Tienes fotos relevantes?" (2026-10-15): debajo de las miniaturas. */
  photosPanel?: ReactNode;
  /** Subidas en curso: si eligen antes de que terminen, la generación espera. */
  uploadProgress?: { done: number; total: number };
}) {
  const { t } = useForgeLang();
  const recommended = proposal.options.filter((o) => o.recommended);
  const others = proposal.options.filter((o) => !o.recommended);
  const front = recommended.length > 0 ? recommended : proposal.options;
  const rest = recommended.length > 0 ? others : [];
  const [ready, setReady] = useState(false);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const uploading = !!uploadProgress && uploadProgress.done < uploadProgress.total;
  const [showOthers, setShowOthers] = useState(false);
  // 6D-2: sin botón de saltar; cada pregunta se contesta con una de sus 3 opciones o con texto propio (pick 3).
  const questions = proposal.questions ?? [];
  const [picks, setPicks] = useState<{ pick: number | null; text: string }[]>(() => questions.map(() => ({ pick: null, text: '' })));
  const answers = questions.map((q, i) => (picks[i]?.pick === 3 ? picks[i].text : picks[i]?.pick != null ? q.options[picks[i].pick!] : ''));
  const answered = allAnswered(questions, answers);
  const setPick = (i: number, next: Partial<{ pick: number | null; text: string }>) =>
    setPicks((prev) => prev.map((p, j) => (j === i ? { ...p, ...next } : p)));

  const fontHref = (o: DirectionOption) => directionFontHrefs(currentDirection(o.id).spec.fonts[o.fontPair]).main;

  useEffect(() => {
    let alive = true;
    void loadDirectionFonts(front, fontHref).finally(() => { if (alive) setReady(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (showOthers) void loadDirectionFonts(rest, fontHref, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showOthers]);

  const thumbBrief: ThumbBrief = useMemo(() => {
    const b = proposal.brief;
    const facts = b?.facts;
    const hours = facts?.hours?.[0];
    return {
      brandName: b?.brand_name ?? '',
      tagline: b?.tagline ?? '',
      photoUrl: proposal.pool?.[0]?.url,
      city: facts?.address?.city ?? undefined,
      phone: facts?.phone ?? undefined,
      hours: hours ? `${hours.days} ${hours.open}–${hours.close}` : undefined,
    };
  }, [proposal]);

  const card = (o: DirectionOption, big: boolean) => (
    <button
      key={o.id}
      type="button"
      disabled={busy || !!chosenId || !answered}
      onClick={() => { setChosenId(o.id); onChoose(o, answers); }}
      className="group text-left rounded-xl border border-border bg-card p-3 hover:border-primary focus-visible:border-primary focus-visible:outline-none transition-colors disabled:opacity-60 disabled:cursor-wait"
    >
      <DirectionThumb option={o} brief={thumbBrief} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className={`${big ? 'text-sm' : 'text-xs'} font-semibold text-foreground`}>
          {t(`direction.label.${o.id}` as ForgeKey)}
        </span>
        {o.recommended && (
          <span className="text-[10px] uppercase tracking-wide rounded-full bg-primary/15 text-primary px-2 py-0.5">
            {t('direction.recommended')}
          </span>
        )}
        {o.darkNote && <span className="text-[10px] rounded-full bg-muted text-muted-foreground px-2 py-0.5">{t('direction.darkNote')}</span>}
        {o.provisionalColors && <span className="text-[10px] rounded-full bg-muted text-muted-foreground px-2 py-0.5">{t('direction.provisional')}</span>}
      </div>
      {big && (
        <p className="mt-1 text-xs text-muted-foreground">
          {o.why ?? t(`direction.pitch.${o.id}` as ForgeKey)}
        </p>
      )}
      {chosenId === o.id && uploading ? (
        <span className="mt-2 inline-block text-xs font-medium text-primary">
          {t('direction.uploading', { done: uploadProgress!.done, total: uploadProgress!.total })}
        </span>
      ) : (
        <span className="mt-2 inline-block text-xs font-medium text-primary opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
          {t('direction.choose')} →
        </span>
      )}
    </button>
  );

  return (
    <div className="absolute inset-0 z-40 overflow-y-auto bg-background">
      <div className="mx-auto max-w-5xl px-4 py-8 flex flex-col gap-6">
        <div className="flex items-center gap-4">
          <div className="shrink-0"><WyrdOwl size={96} state="speaking" title="Wyrd" /></div>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-foreground">{t('direction.title')}</h2>
            <p className="text-sm text-muted-foreground">
              {!proposal.brief ? t('direction.subtitleNoBrief') : recommended.length === 1 ? t('direction.subtitleOne') : t('direction.subtitle')}
            </p>
          </div>
        </div>

        {questions.length > 0 && (
          <section className="rounded-xl border border-border bg-card p-4 flex flex-col gap-4" aria-label={t('direction.q.title')}>
            <div>
              <h3 className="text-sm font-semibold text-foreground">{t('direction.q.title')}</h3>
              {!answered && <p className="text-xs text-muted-foreground">{t('direction.q.hint')}</p>}
            </div>
            {questions.map((q, i) => (
              <fieldset key={q.id} className="flex flex-col gap-2">
                <legend className="text-sm text-foreground mb-1">{q.q}</legend>
                {[...q.options, null].map((opt, k) => (
                  <label key={k} className="flex items-start gap-2 text-sm cursor-pointer">
                    <input
                      type="radio"
                      name={q.id}
                      checked={picks[i]?.pick === k}
                      onChange={() => setPick(i, { pick: k })}
                      className="mt-1"
                    />
                    <span className="flex flex-wrap items-center gap-2">
                      {opt ?? t('direction.q.other')}
                      {k === 0 && (
                        <span className="text-[10px] uppercase tracking-wide rounded-full bg-primary/15 text-primary px-2 py-0.5">
                          {t('direction.recommended')}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
                {picks[i]?.pick === 3 && (
                  <input
                    type="text"
                    autoFocus
                    value={picks[i].text}
                    maxLength={300}
                    onChange={(e) => setPick(i, { text: e.target.value })}
                    placeholder={t('direction.q.otherPlaceholder')}
                    className="ml-6 rounded-md border border-border bg-background px-3 py-1.5 text-sm"
                  />
                )}
              </fieldset>
            ))}
          </section>
        )}

        <div
          // Una sola recomendada (ninguna otra encaja y es distinta): una tarjeta, sin hueco al lado.
          className={`grid gap-4 ${front.length > 2 ? 'sm:grid-cols-2 lg:grid-cols-3' : front.length === 2 ? 'sm:grid-cols-2' : 'max-w-xl'} transition-opacity duration-300`}
          style={{ opacity: ready ? 1 : 0 }}
        >
          {front.map((o) => card(o, true))}
        </div>

        {photosPanel}

        {rest.length > 0 && (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setShowOthers((s) => !s)}
              className="self-start text-sm text-muted-foreground hover:text-foreground underline underline-offset-4"
            >
              {showOthers ? t('direction.hideOthers') : t('direction.showOthers', { count: rest.length })}
            </button>
            {showOthers && <div className="grid gap-4 sm:grid-cols-3">{rest.map((o) => card(o, true))}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
