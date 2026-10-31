import { useState } from 'react';
import { WyrdOwl } from '../brand/WyrdOwlLazy';
import { approveSheet, proposedCount, type ClientSheet, type SheetLine } from '@/utils/sheetRefiner.js';
import { StudioProgressOverlay } from './StudioLoadOverlay';
import { GenerationPlanList } from './GenerationPlanList';
import type { RepeatedBlock } from '@/utils/repeatedBlocks.js';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';

/**
 * 6D-P/P3 (2026-10-29): «Tu Prompt». Entre las preguntas y las 2 propuestas: el proyecto escrito completo, cada línea con su origen
 * («lo dijiste tú», «viene de tu archivo», «te lo propongo»), editable, con un contador de lo propuesto por revisar y un botón grande para
 * aprobar. Una propuesta que se edita o se confirma pasa a ser del dueño. Los Pendientes se llenan o se dejan: lo vacío no sale en el sitio.
 */
const SIMPLE = [
  ['what', 'sheet.sec.what'],
  ['facts', 'sheet.sec.facts'],
  ['rules', 'sheet.sec.rules'],
  ['exact', 'sheet.sec.exact'],
] as const;
const AFTER = [
  ['invented', 'sheet.sec.invented'],
  ['never', 'sheet.sec.never'],
] as const;
type Key = (typeof SIMPLE)[number][0] | (typeof AFTER)[number][0];

/**
 * Pantalla de espera mientras la IA arma la ficha. Z9: idéntica a la de «Generando tu proyecto» (misma rejilla, búho, barra y paso en
 * curso); solo cambia el título y el paso, que es el que de verdad está haciendo la IA.
 */
export function SheetLoading() {
  const { t } = useForgeLang();
  return (
    <div className="absolute inset-0 z-40" role="status">
      <StudioProgressOverlay band={[0.05, 0.9]} title={t('sheet.loading')} showPercent={false}
        loader={<div style={{ marginBottom: 28 }}><WyrdOwl size={350} state="reading" title="Wyrd" /></div>}>
        <GenerationPlanList lines={[t('sheet.step.writing')]} current={0} />
      </StudioProgressOverlay>
    </div>
  );
}

const clone = (s: ClientSheet): ClientSheet => JSON.parse(JSON.stringify(s));

export function SheetScreen({ sheet, onDone, blocks = [] }: { sheet: ClientSheet; onDone: (approved: ClientSheet) => void; blocks?: RepeatedBlock[] }) {
  const { t } = useForgeLang();
  const [draft, setDraft] = useState<ClientSheet>(() => clone(sheet));
  const [answers, setAnswers] = useState<string[]>(() => sheet.pending.map(() => ''));
  const [sent, setSent] = useState(false);
  const left = proposedCount(draft);

  const patch = (fn: (d: ClientSheet) => void) => setDraft((prev) => { const next = clone(prev); fn(next); return next; });
  const originLabel = (o: string) => (o === 'cliente' ? t('sheet.origin.client') : o === 'propuesta' ? t('sheet.origin.proposed') : t('sheet.origin.file', { name: o.replace(/^archivo:/, '') }));

  // Función y no componente: un componente definido aquí se re-crearía en cada tecla y el cuadro perdería el foco.
  const renderLine = (id: string, { line, onText, onOk, onRemove }: { line: SheetLine; onText: (v: string) => void; onOk: () => void; onRemove: () => void }) => (
    <li key={id} className="flex flex-col gap-1 rounded-lg border border-border bg-background px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className={`text-[10px] font-medium uppercase tracking-wide rounded-full px-2 py-0.5 ${line.o === 'propuesta' && !line.r ? 'bg-amber-500/15 text-amber-600' : 'bg-primary/15 text-primary'}`}>
          {line.o === 'propuesta' && line.r ? t('sheet.origin.client') : originLabel(line.o)}
        </span>
        <span className="flex items-center gap-2">
          {line.o === 'propuesta' && !line.r && (
            <button type="button" onClick={onOk} className="text-xs text-primary hover:underline">{t('sheet.ok')}</button>
          )}
          <button type="button" onClick={onRemove} aria-label={t('sheet.remove')} className="text-xs text-muted-foreground hover:text-foreground">✕</button>
        </span>
      </div>
      <textarea
        value={line.t}
        rows={Math.max(1, Math.ceil(line.t.length / 70))}
        onChange={(e) => onText(e.target.value)}
        aria-label={line.t}
        className="w-full resize-none bg-transparent text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
      />
    </li>
  );

  const block = (key: Key, titleKey: ForgeKey) => {
    const lines = draft[key];
    if (lines.length === 0) return null;
    return (
      <section key={key} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
        <h3 className="text-sm font-semibold text-foreground">{t(titleKey)}</h3>
        <ul className="flex flex-col gap-2">
          {lines.map((l, i) => (
            renderLine(`${key}${i}`, {
              line: l,
              onText: (v) => patch((d) => { d[key][i] = { ...d[key][i], t: v, r: true }; }),
              onOk: () => patch((d) => { d[key][i] = { ...d[key][i], r: true }; }),
              onRemove: () => patch((d) => { d[key].splice(i, 1); }),
            })
          ))}
        </ul>
      </section>
    );
  };

  return (
    <div className="absolute inset-0 z-40 overflow-y-auto bg-background">
      <div className="mx-auto max-w-4xl px-4 pt-8 pb-28 flex flex-col md:flex-row gap-8 items-start">
        <div className="shrink-0 mx-auto md:mx-0 md:sticky md:top-8"><WyrdOwl size={140} state="speaking" title="Wyrd" /></div>
        <div className="min-w-0 flex-1 flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-semibold text-foreground">{t('sheet.title')}</h2>
            <p className="text-sm text-muted-foreground">{t('sheet.hint')}</p>
            <p className="text-sm font-medium text-foreground" data-testid="sheet-counter">
              {left === 0 ? t('sheet.counter.zero') : t(left === 1 ? 'sheet.counter.one' : 'sheet.counter.other', { n: left })}
            </p>
          </div>
          {SIMPLE.map(([k, title]) => block(k, title))}
          {draft.structure.length > 0 && (
            <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <h3 className="text-sm font-semibold text-foreground">{t('sheet.sec.structure')}</h3>
              {draft.structure.map((sec, si) => (
                <div key={`${sec.section}${si}`} className="flex flex-col gap-2">
                  <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{sec.section}</h4>
                  <ul className="flex flex-col gap-2">
                    {sec.lines.map((l, i) => (
                      renderLine(`s${si}-${i}`, {
                        line: l,
                        onText: (v) => patch((d) => { d.structure[si].lines[i] = { ...d.structure[si].lines[i], t: v, r: true }; }),
                        onOk: () => patch((d) => { d.structure[si].lines[i] = { ...d.structure[si].lines[i], r: true }; }),
                        onRemove: () => patch((d) => { d.structure[si].lines.splice(i, 1); }),
                      })
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
          {/* E-C: el molde que el material repite, para que el dueño lo revise (lo escribe Wyrd tal cual, sin IA). */}
          {blocks.map((b) => (
            <section key={b.slug} data-testid="sheet-block" className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <h3 className="text-sm font-semibold text-foreground">{t('sheet.sec.blocks', { name: b.name, n: b.items.length })}</h3>
              <p className="text-xs text-muted-foreground">{t('sheet.blocks.hint')}</p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-foreground">
                  <thead><tr><th className="pr-3 pb-1 font-medium">{t('sheet.blocks.field')}</th><th className="pb-1 font-medium">{t('sheet.blocks.example')}</th></tr></thead>
                  <tbody>
                    {b.fields.map((f) => (
                      <tr key={f.key} className="align-top border-t border-border">
                        <td className="py-1 pr-3 whitespace-nowrap">{f.label}{f.highlight ? ' ★' : ''}{f.long ? ' ◆' : ''}</td>
                        <td className="py-1 text-muted-foreground">{(b.items[0]?.[f.key] ?? '').slice(0, 90)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">{b.items.map((it) => it.titulo).join(' · ')}</p>
            </section>
          ))}
          {AFTER.map(([k, title]) => block(k, title))}
          {draft.pending.length > 0 && (
            <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <h3 className="text-sm font-semibold text-foreground">{t('sheet.sec.pending')}</h3>
              <p className="text-xs text-muted-foreground">{t('sheet.pending.hint')}</p>
              {draft.pending.map((p, i) => (
                <label key={`p${i}`} className="flex flex-col gap-1 text-sm text-foreground">
                  {p.t}
                  <input
                    type="text"
                    value={answers[i] ?? ''}
                    maxLength={300}
                    onChange={(e) => setAnswers((prev) => prev.map((a, j) => (j === i ? e.target.value : a)))}
                    placeholder={t('sheet.pending.placeholder')}
                    className="rounded-lg border border-border bg-background px-4 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </label>
              ))}
            </section>
          )}
        </div>
      </div>
      <div className="fixed bottom-0 inset-x-0 border-t border-border bg-background/90 backdrop-blur px-4 py-3">
        <div className="mx-auto max-w-4xl flex justify-end">
          <button
            type="button"
            disabled={sent}
            onClick={() => { setSent(true); onDone(approveSheet(draft, answers)); }}
            className="nebu-cta px-6 py-3 rounded-md text-base font-medium disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t('sheet.approve')} →
          </button>
        </div>
      </div>
    </div>
  );
}
