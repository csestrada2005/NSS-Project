
import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { cn } from '@/lib/utils';

const NAV_LINKS = [
  { href: '#proteccion', label: 'Protección' },
  { href: '#acompanamiento', label: 'Acompañamiento' },
  { href: '#contacto', label: 'Contacto' },
];

export function Header() {
  const [open, setOpen] = useState(false);

  return (
    <header
      className={cn(
        'fixed top-0 left-0 right-0 z-50',
        'h-[var(--header-h,4.5rem)]',
        'bg-[hsl(var(--brand-bg))]',
        'border-b border-[hsl(var(--brand-fg)/0.1)]',
      )}
    >
      <div className="mx-auto h-full max-w-6xl px-6 flex items-center justify-between">
        {/* Logo */}
        <a href="#" aria-label="Inicio Priority">
          <img
            src="https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/d6585557-f6b4-4ac4-be1c-e4dcec38d2e8/8ace4a0a-priority-logo-horizontal-dark-bg.webp"
            alt="Logotipo de Priority - escudo azul con letra P blanca en el centro"
            className="h-8 w-auto object-contain"
            loading="eager"
          />
        </a>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-8" aria-label="Navegación principal">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className={cn(
                'font-sans text-sm tracking-wide',
                'text-[hsl(var(--brand-muted))]',
                'hover:text-[hsl(var(--brand-fg))]',
                'transition-colors duration-150',
              )}
            >
              {link.label}
            </a>
          ))}

          {/* CTA */}
          <a
            href="#contacto"
            className={cn(
              'font-sans text-sm font-semibold',
              'px-5 py-2',
              'bg-[hsl(var(--brand-accent))]',
              'text-[hsl(var(--brand-bg))]',
              'hover:bg-[hsl(var(--brand-accent)/0.85)]',
              'transition-colors duration-150',
            )}
          >
            Quiero hablar con Priority
          </a>
        </nav>

        {/* Mobile hamburger */}
        <button
          className="md:hidden text-[hsl(var(--brand-fg))] p-1"
          aria-label={open ? 'Cerrar menú' : 'Abrir menú'}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X size={24} /> : <Menu size={24} />}
        </button>
      </div>

      {/* Mobile nav drawer */}
      {open && (
        <div
          className={cn(
            'md:hidden absolute top-[var(--header-h,4.5rem)] left-0 right-0',
            'bg-[hsl(var(--brand-bg))]',
            'border-b border-[hsl(var(--brand-fg)/0.1)]',
            'flex flex-col px-6 py-6 gap-6',
          )}
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className={cn(
                'font-sans text-base tracking-wide',
                'text-[hsl(var(--brand-muted))]',
                'hover:text-[hsl(var(--brand-fg))]',
                'transition-colors duration-150',
              )}
              onClick={() => setOpen(false)}
            >
              {link.label}
            </a>
          ))}
          <a
            href="#contacto"
            className={cn(
              'font-sans text-sm font-semibold text-center',
              'px-5 py-3',
              'bg-[hsl(var(--brand-accent))]',
              'text-[hsl(var(--brand-bg))]',
              'hover:bg-[hsl(var(--brand-accent)/0.85)]',
              'transition-colors duration-150',
            )}
            onClick={() => setOpen(false)}
          >
            Quiero hablar con Priority
          </a>
        </div>
      )}
    </header>
  );
}

export default Header;
                          