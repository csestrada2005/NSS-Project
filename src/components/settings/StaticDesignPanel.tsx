import { useCallback, useEffect, useRef, useState } from 'react';
import LoadingSquares from '../brand/LoadingSquares';
import { Button } from '@/components/ui/button';
import { platformService, type StaticReplaceJob, type StaticReplaceStatus } from '@/services/PlatformService';
import { readStaticZip, type StaticZipPlan } from '@/services/StaticImportService';
import { abortReplacement, uploadReplacement, waitDesignJob, type ReplaceReport } from '@/services/StaticReplaceService';
import { DownloadSiteButton } from '@/components/studio/StaticCodePanel';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { useBusy } from '@/utils/busyRegistry';
import { wyrdToast as toast } from '@/utils/wyrdToast';

/** report falta cuando el cambio se retomó tras recargar la página (el informe solo vivía en la pestaña que lo pidió). */
export type DesignChange = { kind: 'replaced'; report?: ReplaceReport } | { kind: 'restored' };

type Step =
  | { name: 'idle' }
  | { name: 'uploading'; done: number; total: number }
  | { name: 'report'; report: ReplaceReport; plan: StaticZipPlan }
  | { name: 'applying' | 'restoring'; done: number; total: number };

/**
 * C2: Ajustes → Diseño de un sitio importado. «Reemplazar diseño» sube un zip nuevo a la zona de espera, muestra qué se conserva y qué se pierde
 * y, solo si el dueño acepta, cambia TODO el diseño. «Restaurar diseño anterior» vuelve al respaldo (uno por proyecto).
 */
export function StaticDesignPanel({ projectId, onChanged }: { projectId: string | null; onChanged: (c: DesignChange) => void }) {
  const { t, lang } = useForgeLang();
  const [step, setStep] = useState<Step>({ name: 'idle' });
  const [backup, setBackup] = useState<StaticReplaceStatus['backup']>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const onChangedRef = useRef(onChanged);   // el padre manda una función nueva en cada render: con ref, retomar el avance corre una sola vez
  onChangedRef.current = onChanged;
  const working = step.name !== 'idle' && step.name !== 'report';
  useBusy('design', working);

  const refresh = useCallback(async () => {
    if (!projectId) return null;
    const s = await platformService.staticReplaceStatus(projectId);
    setBackup(s?.backup ?? null);
    return s;
  }, [projectId]);

  // Aplicar/restaurar corren en el servidor en segundo plano: se espera aquí con el avance en pantalla y luego se avisa cómo terminó.
  const follow = useCallback(async (kind: StaticReplaceJob['kind'], report?: ReplaceReport) => {
    if (!projectId) return;
    const name = kind === 'apply' ? 'applying' : 'restoring';
    let job: StaticReplaceJob;
    try {
      job = await waitDesignJob(projectId, (done, total) => setStep({ name, done, total }));
    } catch (e) {
      toast.error(t((e as { code?: string }).code === 'INTERRUPTED' ? 'design.interrupted' : 'design.lost'));
      setStep({ name: 'idle' });
      void refresh();
      return;
    }
    setStep({ name: 'idle' });
    void refresh();
    if (job.state === 'ok') onChangedRef.current(kind === 'apply' ? { kind: 'replaced', report } : { kind: 'restored' });
    else toast.error(job.error || t(kind === 'apply' ? 'design.failed' : 'design.restoreFailed'));
  }, [projectId, refresh, t]);

  // Al abrir el panel: si hay un cambio corriendo (otra pestaña, o se recargó la página), se retoma su avance.
  useEffect(() => {
    void refresh().then((s) => {
      const job = s?.job;
      if (job?.state !== 'running') return;
      setStep({ name: job.kind === 'apply' ? 'applying' : 'restoring', done: job.done, total: job.total });
      void follow(job.kind);
    });
  }, [refresh, follow]);

  const pick = async (file: File | undefined) => {
    if (!file || !projectId) return;
    const read = await readStaticZip(file);
    if (!read.ok) { toast.error(read.error === 'readFailed' ? t('design.readFailed') : read.error); return; }
    setStep({ name: 'uploading', done: 0, total: read.plan.files.length });
    try {
      const report = await uploadReplacement(projectId, read.plan, (done, total) => setStep({ name: 'uploading', done, total }));
      setStep({ name: 'report', report, plan: read.plan });
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t('design.failed'));
      setStep({ name: 'idle' });
    }
  };

  const cancel = async () => {
    if (projectId) await abortReplacement(projectId);
    setStep({ name: 'idle' });
  };

  const apply = async () => {
    if (!projectId || step.name !== 'report') return;
    const { report } = step;
    setStep({ name: 'applying', done: 0, total: report.files });
    try {
      await platformService.staticReplaceStep(projectId, 'apply');
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t('design.failed'));
      setStep({ name: 'idle' });
      return;
    }
    await follow('apply', report);
  };

  const restore = async () => {
    if (!projectId) return;
    setStep({ name: 'restoring', done: 0, total: backup?.files ?? 0 });
    try {
      await platformService.staticReplaceStep(projectId, 'restore');
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t('design.restoreFailed'));
      setStep({ name: 'idle' });
      return;
    }
    await follow('restore');
  };

  if (!projectId) return null;

  if (step.name === 'uploading') {
    return <Working text={t('design.uploading', { done: String(step.done), total: String(step.total) })} />;
  }
  if (step.name === 'applying' || step.name === 'restoring') {
    return <Working text={t(step.name === 'applying' ? 'design.applying' : 'design.restoring', { done: String(step.done), total: String(step.total) })} />;
  }

  if (step.name === 'report') {
    const { report, plan } = step;
    const k = report.kept;
    const list = (a: string[]) => a.join(', ');
    return (
      <div className="space-y-5 text-foreground" data-testid="design-report">
        <h3 className="text-lg font-semibold">{t('design.reportTitle')}</h3>

        <section>
          <h4 className="font-semibold mb-1">{t('design.keep.title')}</h4>
          <ul className="list-disc pl-5 text-sm space-y-0.5">
            {k.db && <li>{t('design.keep.db')}</li>}
            {k.tables.length > 0 && <li>{t('design.keep.tables', { names: list(k.tables) })}</li>}
            {k.db && <li>{t('design.keep.accounts')}</li>}
            {k.ai.length > 0 && <li>{t('design.keep.ai', { names: list(k.ai) })}</li>}
            {k.google && <li>{t('design.keep.google')}</li>}
            {k.domain && <li>{t('design.keep.domain', { domain: k.domain })}</li>}
            <li>{t('design.keep.preview')}</li>
            <li>{t('design.keep.client')}</li>
          </ul>
        </section>

        <section>
          <h4 className="font-semibold mb-1">{t('design.lose.title')}</h4>
          <ul className="list-disc pl-5 text-sm space-y-0.5">
            <li>{t('design.lose.chat')}</li>
            {report.lost.map((l) => <li key={l.key}>{t('design.lose.item', { label: l.label, n: String(l.filesNow) })}</li>)}
          </ul>
          {report.lost.length === 0 && <p className="text-sm mt-1">{t('design.lose.none')}</p>}
        </section>

        <section>
          <h4 className="font-semibold mb-1">{t('design.pages.title')}</h4>
          <ul className="list-disc pl-5 text-sm space-y-0.5">
            {report.pages.removed.length > 0 && <li>{t('design.pages.removed', { names: list(report.pages.removed) })}</li>}
            {report.pages.added.length > 0 && <li>{t('design.pages.added', { names: list(report.pages.added) })}</li>}
            {report.pages.removed.length === 0 && report.pages.added.length === 0 && <li>{t('design.pages.same')}</li>}
          </ul>
          {plan.discarded.length > 0 && <p className="text-sm mt-1">{t('design.discarded', { n: String(plan.discarded.length) })}</p>}
        </section>

        <p className="text-sm">{t('design.published')}</p>

        <div className="flex gap-2">
          <Button onClick={() => void apply()}>{t('design.replace')}</Button>
          <Button variant="outline" onClick={() => void cancel()}>{t('design.cancel')}</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-foreground">
      <h3 className="text-lg font-semibold">{t('design.title')}</h3>
      <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" data-testid="design-zip"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f); }} />
      <div className="flex flex-wrap items-center gap-3">
        <DownloadSiteButton projectId={projectId} />
        <Button onClick={() => fileRef.current?.click()}>{t('design.replace')}</Button>
        {backup && <Button variant="outline" onClick={() => void restore()}>{t('design.restore')}</Button>}
      </div>
      {backup && <p className="text-sm">{t('design.restoreDate', { date: new Date(backup.created_at).toLocaleString(lang) })}</p>}
      {backup?.pending && <p className="text-sm text-destructive" data-testid="design-pending">{t('design.pending')}</p>}
    </div>
  );
}

function Working({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 text-foreground" role="status" data-testid="design-working">
      <LoadingSquares size={18} />
      <span className="text-sm">{text}</span>
    </div>
  );
}
