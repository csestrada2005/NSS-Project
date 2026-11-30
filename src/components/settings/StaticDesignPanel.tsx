import { useCallback, useEffect, useRef, useState } from 'react';
import LoadingSquares from '../brand/LoadingSquares';
import { Button } from '@/components/ui/button';
import { platformService } from '@/services/PlatformService';
import { readStaticZip, type StaticZipPlan } from '@/services/StaticImportService';
import { abortReplacement, uploadReplacement, type ReplaceReport } from '@/services/StaticReplaceService';
import { DownloadSiteButton } from '@/components/studio/StaticCodePanel';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { useBusy } from '@/utils/busyRegistry';
import { wyrdToast as toast } from '@/utils/wyrdToast';

export type DesignChange = { kind: 'replaced'; report: ReplaceReport } | { kind: 'restored' };

type Step =
  | { name: 'idle' }
  | { name: 'uploading'; done: number; total: number }
  | { name: 'report'; report: ReplaceReport; plan: StaticZipPlan }
  | { name: 'applying' }
  | { name: 'restoring' };

/**
 * C2: Ajustes → Diseño de un sitio importado. «Reemplazar diseño» sube un zip nuevo a la zona de espera, muestra qué se conserva y qué se pierde
 * y, solo si el dueño acepta, cambia TODO el diseño. «Restaurar diseño anterior» vuelve al respaldo (uno por proyecto).
 */
export function StaticDesignPanel({ projectId, onChanged }: { projectId: string | null; onChanged: (c: DesignChange) => void }) {
  const { t, lang } = useForgeLang();
  const [step, setStep] = useState<Step>({ name: 'idle' });
  const [backup, setBackup] = useState<{ created_at: string; files: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const working = step.name !== 'idle' && step.name !== 'report';
  useBusy('design', working);

  const refresh = useCallback(async () => { if (projectId) setBackup(await platformService.staticReplaceBackup(projectId)); }, [projectId]);
  useEffect(() => { void refresh(); }, [refresh]);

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
    setStep({ name: 'applying' });
    try {
      await platformService.staticReplaceStep(projectId, 'apply');
      setStep({ name: 'idle' });
      void refresh();
      onChanged({ kind: 'replaced', report });
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t('design.failed'));
      setStep({ name: 'idle' });
    }
  };

  const restore = async () => {
    if (!projectId) return;
    setStep({ name: 'restoring' });
    try {
      await platformService.staticReplaceStep(projectId, 'restore');
      void refresh();
      onChanged({ kind: 'restored' });
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t('design.restoreFailed'));
    } finally {
      setStep({ name: 'idle' });
    }
  };

  if (!projectId) return null;

  if (step.name === 'uploading') {
    return <Working text={t('design.uploading', { done: String(step.done), total: String(step.total) })} />;
  }
  if (step.name === 'applying') return <Working text={t('design.applying')} />;
  if (step.name === 'restoring') return <Working text={t('design.restoring')} />;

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
      <p className="text-sm">{t('design.intro')}</p>
      <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" data-testid="design-zip"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f); }} />
      <div className="flex flex-wrap items-center gap-3">
        <DownloadSiteButton projectId={projectId} />
        <Button onClick={() => fileRef.current?.click()}>{t('design.replace')}</Button>
        {backup && <Button variant="outline" onClick={() => void restore()}>{t('design.restore')}</Button>}
      </div>
      {backup && <p className="text-sm">{t('design.restoreDate', { date: new Date(backup.created_at).toLocaleString(lang) })}</p>}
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
