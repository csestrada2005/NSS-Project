import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TypeErrorsCard, buildTypeFixPrompt } from './ResultCards';
import { setForgeLang } from '@/i18n/forge/lang';

const errors = [
  { file: 'src/components/InviteUserForm.tsx', line: 30, column: 18, code: 2339, message: "Property 'error' does not exist on type 'AppUser'." },
  { file: 'src/pages/AdminPanel.tsx', line: 170, column: 17, code: 2322, message: "Property 'onCancel' does not exist on type '{ onSuccess?: () => void; }'." },
];

describe('TypeErrorsCard (bucket 6)', () => {
  it('cuenta los errores y despliega la lista; sin botón "Arreglar ahora" (2026-10-18)', async () => {
    setForgeLang('es');
    render(<TypeErrorsCard errors={errors} />);
    expect(screen.getByText('Hay 2 errores de tipos que impedirían publicar.')).toBeInTheDocument();
    expect(screen.queryByText(/InviteUserForm\.tsx:30/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver los errores' }));
    expect(screen.getByText(/InviteUserForm\.tsx:30/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Arreglar ahora' })).toBeNull();
  });

  it('el pedido sale en el idioma de la interfaz', () => {
    setForgeLang('en');
    expect(buildTypeFixPrompt(errors)).toMatch(/^Fix these TypeScript type errors/);
    setForgeLang('es');
  });
});
