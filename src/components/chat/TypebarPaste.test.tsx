import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { createRef } from 'react';
import { Typebar, type AttachmentChip } from './Typebar';

const base = { onChange: vi.fn(), onSend: vi.fn(), isBusy: false, mode: 'auto' as const, onModeChange: vi.fn(), inputRef: createRef<HTMLTextAreaElement>(), value: '' };
const png = new File(['x'], 'image.png', { type: 'image/png' });
const paste = (files: File[], text = '') => fireEvent.paste(screen.getByRole('textbox'), { clipboardData: { files, getData: () => text } });

describe('Typebar — pegar captura (E2b)', () => {
  it('Ctrl+V con una imagen la adjunta como pegada', () => {
    const onAttach = vi.fn();
    render(<Typebar {...base} onAttach={onAttach} />);
    paste([png]);
    expect(onAttach).toHaveBeenCalledWith([png], { pasted: true });
  });
  it('pegar texto no adjunta nada', () => {
    const onAttach = vi.fn();
    render(<Typebar {...base} onAttach={onAttach} />);
    paste([png], 'hola');
    expect(onAttach).not.toHaveBeenCalled();
  });
  it('el interruptor aparece solo en imágenes listas y cambia de modo', () => {
    const chip: AttachmentChip = { key: 'k', name: 'a.png', kind: 'image', mime: 'image/png', status: 'ready', reference: true };
    const onToggle = vi.fn();
    render(<Typebar {...base} attachments={[chip]} onToggleReference={onToggle} />);
    fireEvent.click(screen.getByTestId('ref-toggle'));
    expect(onToggle).toHaveBeenCalledWith('k');
    expect(screen.getByTestId('ref-toggle').textContent).toMatch(/Usar en el sitio|Use in the site/);
  });
});
