import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { setForgeLang } from '@/i18n/forge/lang';
import { MigrationApplyModal } from './MigrationApplyModal';

// N2/3 (2026-10-31): la tarjeta «Esta migración destruye datos» no se sale del modal con nombres de archivo y SQL largos.
const LONG = '20261026104821_wyrd_roles_cliente_acciones_con_un_nombre_muy_largo_sin_espacios.sql';

describe('MigrationApplyModal · tarjeta destructiva', () => {
  it('contiene su ancho: no desborda con archivos y sentencias largas', () => {
    setForgeLang('es');
    render(
      <MigrationApplyModal
        paths={[`supabase/migrations/${LONG}`]}
        flagged={[{ path: `supabase/migrations/${LONG}`, finding: { kind: 'drop', line: 3, statement: `drop table public.${'tabla_'.repeat(30)};` } as never }]}
        targets={['tabla']}
        isApplying={false}
        onCancel={() => {}}
        onConfirm={() => {}}
      />,
    );
    const card = screen.getByTestId('destructive-card');
    expect(card.className).toContain('min-w-0');
    expect(card.className).toContain('overflow-hidden');
    const head = screen.getByText(new RegExp(`${LONG}:3`));
    expect(head.className).toContain('[overflow-wrap:anywhere]');
    const pre = card.querySelector('pre')!;
    expect(pre.className).toContain('[overflow-wrap:anywhere]');
    expect(pre.className).toContain('max-w-full');
    expect(screen.getByText(LONG).closest('ul')!.className).toContain('[overflow-wrap:anywhere]');
  });
});
