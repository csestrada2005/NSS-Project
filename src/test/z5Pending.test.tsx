import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { setForgeLang } from '@/i18n/forge/lang';
import { PreviewNavbar } from '@/components/studio/PreviewNavbar';
import { renderSiteTs, SITE_FACT_TSX } from '../utils/siteData.js';

// 6D-Z/Z5 (2026-10-31): los avisos de datos pendientes de la vista previa arrancan apagados; «Ver lo que falta» los enciende.
vi.mock('@/components/studio/PageDropdown', () => ({ PageDropdown: () => null }));
vi.mock('@/components/studio/ViewportToggle', () => ({ ViewportToggle: () => null }));
vi.mock('@/components/forge/LangToggle', () => ({ LangToggle: () => null }));

function Harness({ pendingCount }: { pendingCount: number }) {
  const [show, setShow] = useState(false);
  return (
    <>
      <span data-testid="state">{show ? 'on' : 'off'}</span>
      <PreviewNavbar
        onOpenMenu={() => {}} editMode="interaction" onPreview={() => {}} onVisual={() => {}}
        viewportMode={'desktop' as never} onViewportChange={() => {}} files={new Map()}
        iframeRef={{ current: null }} activeRoute="/" setActiveRoute={() => {}} panelMode="preview"
        onOpenCode={() => {}} onOpenSettings={() => {}} onOpenChat={() => {}} onPublish={() => {}}
        pendingCount={pendingCount} showPending={show} onTogglePending={() => setShow((v) => !v)}
      />
    </>
  );
}

describe('Z5 · botón «Ver lo que falta»', () => {
  it('apagado por defecto y encendido / apagado con el botón', () => {
    setForgeLang('es');
    render(<Harness pendingCount={2} />);
    const btn = screen.getByRole('button', { name: 'Ver lo que falta' });
    expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('state')).toHaveTextContent('off');
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('state')).toHaveTextContent('on');
    fireEvent.click(btn);
    expect(screen.getByTestId('state')).toHaveTextContent('off');
  });

  it('sin datos pendientes no hay botón', () => {
    setForgeLang('es');
    render(<Harness pendingCount={0} />);
    expect(screen.queryByRole('button', { name: 'Ver lo que falta' })).toBeNull();
  });
});

describe('Z5 · la pieza SiteFact', () => {
  it('el botón pendiente (con label) lleva data-pending-cta en sus dos formas; el texto pendiente no', () => {
    const tsx: string = SITE_FACT_TSX;
    expect(tsx.match(/data-pending-cta="1"/g)).toHaveLength(2);
    expect(tsx).toMatch(/<span \{\.\.\.attrs\} data-pending=\{key\} className=\{className\} style=\{\{ \.\.\.attrs\?\.style, \.\.\.pendingStyle \}\}>/);
    void renderSiteTs;
  });
});
