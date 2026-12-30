import { useRef, useState } from 'react';
import { KeyRound, Plus } from 'lucide-react';
import LoadingSquares from '../../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import { useBusy } from '@/utils/busyRegistry';

const MASK = '••••••••••••••••';

/**
 * Campo seguro para pegar una llave (2026-10-08). Lo usan la tarjeta del chat
 * y Ajustes → Secretos. El valor sólo vive aquí hasta que se guarda: se manda
 * al servidor del proyecto y se borra del campo; nunca se vuelve a mostrar.
 *
 * `locked` (llave ya guardada, pedido de Samuel 2026-10-08): se ve como un
 * secreto (puntitos) con "Reemplazar"; al pulsarlo se abre vacío y, al
 * guardar, `confirmMessage` pide confirmación antes de pisar la anterior.
 */
export function SecretValueForm({
  label,
  onSave,
  submitLabel,
  disabled,
  compact,
  locked,
  confirmMessage,
}: {
  /** Nombre de la llave, para lectores de pantalla. */
  label: string;
  onSave: (value: string) => Promise<void>;
  submitLabel?: string;
  disabled?: boolean;
  compact?: boolean;
  locked?: boolean;
  confirmMessage?: string;
}) {
  const { t } = useForgeLang();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  // Una llave escrita y sin guardar (o guardándose) cuenta como a medias.
  useBusy('secret', busy || value.trim() !== '');
  const inputRef = useRef<HTMLInputElement>(null);
  const showMask = locked && !editing;

  const submit = async () => {
    if (!value.trim() || busy) return;
    if (locked && confirmMessage && !(await wyrdConfirm({ message: confirmMessage, confirmLabel: t('secrets.replace'), danger: true }))) return;
    setBusy(true);
    try {
      await onSave(value);
      setValue('');
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  const startReplace = () => {
    setEditing(true);
    // El campo se habilita en el siguiente render.
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const size = compact ? 'py-1.5 text-xs' : 'py-2 text-sm';
  const button = `inline-flex items-center justify-center gap-1.5 font-medium transition-colors disabled:opacity-50 ${compact ? 'h-8 px-3 text-xs' : 'h-9 px-4 text-sm'}`;

  return (
    <form
      className="flex items-center gap-2 flex-1 min-w-[12rem]"
      onSubmit={(e) => { e.preventDefault(); void submit(); }}
    >
      {showMask && <span className="w-1.5 h-1.5 rounded-full bg-[#4CC38A] shrink-0" aria-hidden="true" />}
      <input
        ref={inputRef}
        type="password"
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        placeholder={showMask ? MASK : t('secrets.valuePlaceholder')}
        value={value}
        readOnly={showMask}
        disabled={disabled || busy}
        onChange={(e) => setValue(e.target.value)}
        className={`flex-1 min-w-0 bg-muted border border-border px-3 ${size} text-foreground font-mono focus:border-primary focus:outline-none ${showMask ? 'placeholder:text-muted-foreground opacity-80 cursor-default' : ''}`}
      />
      {showMask ? (
        <button
          type="button"
          onClick={startReplace}
          disabled={disabled}
          title={t('secrets.replace')}
          aria-label={t('secrets.replace')}
          className={`${button} bg-secondary/40 hover:bg-accent text-foreground border border-border hover:border-foreground/50`}
        >
          <Plus size={14} />
        </button>
      ) : (
        <>
          <button
            type="submit"
            disabled={disabled || busy || !value.trim()}
            className={`${button} nebu-cta font-semibold`}
          >
            {busy ? <LoadingSquares size={12} /> : <KeyRound size={compact ? 12 : 14} />}
            {submitLabel ?? t('secrets.setValue')}
          </button>
          {locked && (
            <button
              type="button"
              onClick={() => { setEditing(false); setValue(''); }}
              disabled={busy}
              className={`${button} bg-secondary/40 hover:bg-accent text-muted-foreground hover:text-foreground border border-border`}
            >
              {t('secrets.cancel')}
            </button>
          )}
        </>
      )}
    </form>
  );
}
