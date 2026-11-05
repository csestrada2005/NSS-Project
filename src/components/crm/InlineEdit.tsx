import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/DatePicker';

/**
 * Formulario chico para corregir un renglón en su lugar (un cobro, un costo, un registro de horas...). Cada pantalla le dice qué
 * campos tiene y qué hacer al guardar; si `onSave` devuelve false el formulario se queda abierto con lo escrito.
 */
export interface EditField { key: string; label: string; type?: 'text' | 'number' | 'date'; optional?: boolean; max?: number }
type Lang = 'en' | 'es';

const T = { save: { en: 'Save', es: 'Guardar' }, discard: { en: 'Discard', es: 'Descartar' } };

export const InlineEdit = ({ fields, values, lang, hint, onSave, onCancel }: {
  fields: EditField[]; values: Record<string, string>; lang: Lang; hint?: string;
  onSave: (v: Record<string, string>) => Promise<boolean>; onCancel: () => void;
}) => {
  const [v, setV] = useState(values);
  const [saving, setSaving] = useState(false);
  const missing = fields.some((f) => !f.optional && !String(v[f.key] ?? '').trim());
  const save = async () => {
    if (missing || saving) return;
    setSaving(true);
    const ok = await onSave(v);
    setSaving(false);
    if (ok) onCancel();
  };
  return (
    <div className="w-full space-y-2 rounded-md border border-border p-2.5">
      <div className="flex flex-wrap items-end gap-2">
        {fields.map((f) => (
          <div key={f.key} className="min-w-[8rem] flex-1 space-y-1">
            <label className="text-xs text-muted-foreground" htmlFor={`ie-${f.key}`}>{f.label}</label>
            {f.type === 'date'
              ? <DatePicker id={`ie-${f.key}`} lang={lang} clearable={!!f.optional} value={v[f.key] ?? ''} onChange={(e) => setV((p) => ({ ...p, [f.key]: e.target.value }))} disabled={saving} className="w-full" />
              : <Input id={`ie-${f.key}`} type={f.type ?? 'text'} step={f.type === 'number' ? '0.01' : undefined} min={f.type === 'number' ? '0' : undefined} maxLength={f.max} value={v[f.key] ?? ''} onChange={(e) => setV((p) => ({ ...p, [f.key]: e.target.value }))} disabled={saving} />}
          </div>
        ))}
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <div className="flex gap-2">
        <Button size="sm" loading={saving} disabled={missing} onClick={save}>{T.save[lang]}</Button>
        <Button size="sm" variant="ghost" disabled={saving} onClick={onCancel}>{T.discard[lang]}</Button>
      </div>
    </div>
  );
};
