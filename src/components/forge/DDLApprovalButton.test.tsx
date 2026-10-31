import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { setForgeLang } from '@/i18n/forge/lang';

// N1/2 (2026-10-31): al confirmar la migración, «Aplicando…» aparece al instante, antes de las relecturas del SQL.
const { readMigrationSql, applyMigration } = vi.hoisted(() => ({ readMigrationSql: vi.fn(), applyMigration: vi.fn() }));

vi.mock('@/services/MigrationRunner', () => ({ MigrationRunner: { readMigrationSql, applyMigration, runMigration: applyMigration } }));
vi.mock('@/services/AIOrchestrator', () => ({ AIOrchestrator: { removeProjectFiles: vi.fn() } }));
vi.mock('@/services/AccountEmailService', () => ({ AccountEmailService: {} }));
vi.mock('@/utils/ddlProposalState.js', async (orig) => {
  const real = await orig<typeof import('@/utils/ddlProposalState.js')>();
  return { ...real, isStillExecutable: () => true };
});
vi.mock('./MigrationApplyModal', () => ({
  MigrationApplyModal: ({ isApplying, onConfirm }: { isApplying: boolean; onConfirm: () => void }) => (
    <div>
      <span data-testid="modal-state">{isApplying ? 'applying' : 'ready'}</span>
      <button onClick={onConfirm}>confirmar</button>
    </div>
  ),
}));

import { DDLApprovalButton } from './DDLApprovalButton';
import { EXECUTABLE, type DdlProposal } from '@/utils/ddlProposalState.js';

const proposal = { state: EXECUTABLE, paths: ['supabase/migrations/20260101000000_fix.sql'], outcome: null } as unknown as DdlProposal;

describe('DDLApprovalButton · Aplicando al instante', () => {
  beforeEach(() => {
    setForgeLang('es');
    readMigrationSql.mockReset();
    applyMigration.mockReset();
  });

  it('tras confirmar, el botón pasa a «Aplicando…» antes de que termine la relectura del SQL', async () => {
    let releaseSecondRead: (v: { sql: string; error: null }) => void = () => {};
    readMigrationSql
      .mockResolvedValueOnce({ sql: 'create table x (id int);', error: null }) // la lectura del primer clic
      .mockImplementationOnce(() => new Promise((resolve) => { releaseSecondRead = resolve; })); // la relectura al confirmar

    render(<DDLApprovalButton proposal={proposal} projectId="p1" getMessages={() => []} onOutcome={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Aplicar/ }));
    await screen.findByText('confirmar');
    expect(screen.getByTestId('modal-state')).toHaveTextContent('ready');

    fireEvent.click(screen.getByText('confirmar'));
    // La relectura sigue pendiente, y aun así ya se ve «Aplicando…» y el botón principal está deshabilitado.
    await waitFor(() => expect(screen.getByTestId('modal-state')).toHaveTextContent('applying'));
    expect(screen.getAllByRole('button', { name: /Aplicando/ })[0]).toBeDisabled();
    expect(readMigrationSql).toHaveBeenCalledTimes(2);

    // Si el SQL cambió mientras tanto, se aborta y el botón vuelve a quedar libre.
    await act(async () => { releaseSecondRead({ sql: 'OTRO SQL', error: null }); });
    await waitFor(() => expect(screen.queryByTestId('modal-state')).toBeNull());
    expect(screen.getByRole('button', { name: /Aplicar/ })).not.toBeDisabled();
    expect(applyMigration).not.toHaveBeenCalled();
  });
});
