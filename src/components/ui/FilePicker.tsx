import { useRef } from 'react';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface FilePickerProps {
  /** Texto del botón en reposo, p. ej. «Elegir archivo». */
  label: string;
  /** Texto mientras sube, sin puntos (los pone el botón): «Subiendo». */
  busyLabel?: string;
  /** Lo que se muestra junto al botón cuando no hay nada elegido, p. ej. «Ningún archivo». */
  hint?: string;
  /** Nombre (o resumen) de lo ya elegido; reemplaza al hint. */
  chosen?: string;
  accept?: string;
  multiple?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onPick: (files: File[]) => void;
}

/**
 * Selector de archivos con el estilo del sitio: un botón (nada de «Choose file / No file chosen» del navegador), el nombre de lo
 * elegido al lado y un estado «Subiendo…» con puntos que parpadean. El campo real queda oculto y se vacía tras cada elección.
 */
export function FilePicker({ label, busyLabel, hint, chosen, accept, multiple, busy = false, disabled, onPick }: FilePickerProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        aria-label={label}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onPick(files);
        }}
      />
      <Button type="button" size="sm" variant="outline" loading={busy} disabled={disabled} onClick={() => input.current?.click()}>
        {!busy && <Upload size={14} aria-hidden="true" />}
        {busy ? (busyLabel ?? label) : label}
      </Button>
      {(chosen || hint) && <span className="text-xs text-muted-foreground">{chosen || hint}</span>}
    </div>
  );
}
