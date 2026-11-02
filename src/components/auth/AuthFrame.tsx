import type { ReactNode } from 'react';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { ThemeToggle } from '@/components/ThemeToggle';

/**
 * Marco de las páginas de entrada (login, selector de rol, aprobación pendiente). Estilo «papel y tinta» de la landing (neoPaper.css):
 * claro por defecto con interruptor arriba a la derecha, y el búho —la imagen real, teñida con el color del tema— encima del contenido.
 * Estas páginas viven fuera de los diseños del CRM y de Wyrd, así que traen su propio ThemeProvider (la preferencia es la misma: `nebu-theme`).
 */
export const AuthFrame = ({ children, owl = 'md' }: { children: ReactNode; owl?: 'md' | 'lg' }) => (
  <ThemeProvider>
    <section className="np-auth">
      <div className="np-auth-toggle"><ThemeToggle iconOnly className="np-toggle" /></div>
      <div className="np-auth-body">
        <div className={`np-owl ${owl === 'lg' ? 'np-owl-lg' : ''}`} role="img" aria-label="Nebu Studio" />
        {children}
      </div>
    </section>
  </ThemeProvider>
);

/** Pantalla de carga de las páginas de entrada: el búho que se dibuja, con el color del tema. */
export const AuthSplash = ({ children }: { children: ReactNode }) => (
  <ThemeProvider>
    <section className="np-auth"><div className="np-auth-center">{children}</div></section>
  </ThemeProvider>
);
