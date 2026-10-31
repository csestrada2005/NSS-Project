
import { SiteFact, SiteFactBlock } from '@/components/SiteFact';

export function Footer() {
  return (
    <footer
      className="w-full mt-auto"
      style={{ background: 'hsl(var(--brand-bg))', color: 'hsl(var(--brand-fg))' }}
    >
      {/* Top divider accent */}
      <div className="w-full h-px" style={{ background: 'hsl(var(--brand-accent)/0.25)' }} />

      <div className="max-w-6xl mx-auto px-6 py-16 md:px-12">
        {/* Grid */}
        <div className="grid grid-cols-1 gap-12 md:grid-cols-3">

          {/* Col 1 — Brand */}
          <div className="flex flex-col gap-4">
            <img
              src="https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/d6585557-f6b4-4ac4-be1c-e4dcec38d2e8/8ace4a0a-priority-logo-horizontal-dark-bg.webp"
              alt="Logotipo de Priority - escudo azul con letra P blanca en el centro"
              className="h-10 w-auto object-contain"
              loading="lazy"
            />
            <p
              className="text-xs tracking-widest uppercase font-mono"
              style={{ color: 'hsl(var(--brand-muted))', fontFamily: 'var(--font-mono)' }}
            >
              <SiteFact field="tagline" />
            </p>
            <p
              className="text-xs mt-2"
              style={{ color: 'hsl(var(--brand-muted))', fontFamily: 'var(--font-mono)' }}
            >
              <a
                href="https://priority.mx"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline transition-opacity hover:opacity-80"
                style={{ color: 'hsl(var(--brand-muted))' }}
              >
                priority.mx
              </a>
            </p>
          </div>

          {/* Col 2 — Contact */}
          <div className="flex flex-col gap-3">
            <h3
              className="text-xs tracking-widest uppercase font-mono mb-1"
              style={{ color: 'hsl(var(--brand-accent))', fontFamily: 'var(--font-mono)' }}
            >
              Contacto
            </h3>
            <SiteFactBlock field="phone">
              <span className="text-sm" style={{ color: 'hsl(var(--brand-fg))' }}>
                <SiteFact field="phone" />
              </span>
            </SiteFactBlock>
            <SiteFactBlock field="email">
              <span className="text-sm" style={{ color: 'hsl(var(--brand-fg))' }}>
                <SiteFact field="email" />
              </span>
            </SiteFactBlock>
            <SiteFactBlock field="address">
              <span className="text-sm leading-relaxed" style={{ color: 'hsl(var(--brand-muted))' }}>
                <SiteFact field="address" />
              </span>
            </SiteFactBlock>
          </div>

          {/* Col 3 — Nav */}
          <div className="flex flex-col gap-3">
            <h3
              className="text-xs tracking-widest uppercase font-mono mb-1"
              style={{ color: 'hsl(var(--brand-accent))', fontFamily: 'var(--font-mono)' }}
            >
              Secciones
            </h3>
            {[
              { label: 'Áreas de protección', href: '#proteccion' },
              { label: 'Acompañamiento', href: '#acompanamiento' },
              { label: 'Contacto', href: '#contacto' },
            ].map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="text-sm transition-opacity hover:opacity-70"
                style={{ color: 'hsl(var(--brand-fg))' }}
              >
                {link.label}
              </a>
            ))}
          </div>
        </div>

        {/* Legal */}
        <div
          className="mt-12 pt-8 border-t"
          style={{ borderColor: 'hsl(var(--brand-accent)/0.15)' }}
        >
          <p
            className="text-xs leading-relaxed max-w-2xl"
            style={{ color: 'hsl(var(--brand-muted))', fontFamily: 'var(--font-mono)' }}
          >
            Los seguros son emitidos por sus respectivas aseguradoras y se rigen por las condiciones de cada póliza. Priority te acompaña en su elección, comprensión y seguimiento, conforme al alcance del servicio acordado.
          </p>

          <div
            className="mt-6 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between"
          >
            <p
              className="text-xs"
              style={{ color: 'hsl(var(--brand-muted))', fontFamily: 'var(--font-mono)' }}
            >
              © 2025 Priority. Todos los derechos reservados.
            </p>

            {/* Unsplash credits */}
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs leading-normal" style={{ color: 'hsl(var(--brand-muted))', fontFamily: 'var(--font-mono)' }}>
              <a
                href="https://unsplash.com/?utm_source=wyrd_forge&utm_medium=referral"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline opacity-70 hover:opacity-100 transition-opacity"
                style={{ color: 'hsl(var(--brand-muted))' }}
              >
                Fotos vía Unsplash
              </a>
              <a
                href="https://unsplash.com/@chrishardyphotography?utm_source=wyrd_forge&utm_medium=referral"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline opacity-70 hover:opacity-100 transition-opacity"
                style={{ color: 'hsl(var(--brand-muted))' }}
              >
                Chris Hardy
              </a>
              <a
                href="https://unsplash.com/@alingavriliuc?utm_source=wyrd_forge&utm_medium=referral"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline opacity-70 hover:opacity-100 transition-opacity"
                style={{ color: 'hsl(var(--brand-muted))' }}
              >
                Alin Gavriliuc
              </a>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
                          