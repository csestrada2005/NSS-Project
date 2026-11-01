
import { SiteFact, SiteFactBlock } from '@/components/SiteFact';

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer style={{ background: 'hsl(var(--brand-primary))' }} className="mt-auto">
      <div className="container mx-auto px-6 py-14">
        <div className="grid grid-cols-1 gap-12 md:grid-cols-3">

          {/* Left: Logo + claim */}
          <div className="flex flex-col gap-4">
            <img
              src="https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/49169900-priority-logo-horizontal-dark-bg.webp"
              alt="Logo Priority con escudo cian y texto en blanco"
              className="h-10 w-auto object-contain"
            />
            <p
              className="text-sm font-medium tracking-wide"
              style={{ color: 'hsl(var(--brand-accent))' }}
            >
              Bienestar para tu futuro
            </p>
          </div>

          {/* Middle: Contact */}
          <div className="flex flex-col gap-3" style={{ color: 'hsl(var(--brand-on-primary))' }}>
            <p className="mb-1 text-xs font-semibold uppercase tracking-widest opacity-60">
              Contacto
            </p>
            <SiteFactBlock field="email">
              <span className="flex items-start gap-2 text-sm">
                <SiteFact field="email" />
              </span>
            </SiteFactBlock>
            <SiteFactBlock field="phone">
              <span className="flex items-start gap-2 text-sm">
                <SiteFact field="phone" />
              </span>
            </SiteFactBlock>
            <SiteFactBlock field="address">
              <span className="flex items-start gap-2 text-sm">
                <SiteFact field="address" />
              </span>
            </SiteFactBlock>
            <SiteFactBlock field="map">
              <span className="flex items-start gap-2 text-sm">
                <SiteFact field="map" label="Ver mapa" />
              </span>
            </SiteFactBlock>
          </div>

          {/* Right: Section links */}
          <div className="flex flex-col gap-3" style={{ color: 'hsl(var(--brand-on-primary))' }}>
            <p className="mb-1 text-xs font-semibold uppercase tracking-widest opacity-60">
              Navegación
            </p>
            <nav className="flex flex-col gap-2">
              {[
                { href: '#hero', label: 'Inicio' },
                { href: '#areas', label: 'Áreas de protección' },
                { href: '#acompanamiento', label: 'Acompañamiento' },
                { href: '#contacto', label: 'Contacto' },
                { href: '#aseguradoras', label: 'Aseguradoras' },
              ].map(({ href, label }) => (
                <a
                  key={href}
                  href={href}
                  className="text-sm opacity-80 transition-opacity hover:opacity-100"
                  style={{ color: 'hsl(var(--brand-on-primary))' }}
                >
                  {label}
                </a>
              ))}
            </nav>
          </div>
        </div>

        {/* Copyright */}
        <div
          className="mt-12 border-t pt-6 text-center text-xs opacity-60"
          style={{
            borderColor: 'hsl(var(--brand-on-primary) / 0.2)',
            color: 'hsl(var(--brand-on-primary))',
          }}
        >
          © {year} Priority. Todos los derechos reservados.
        </div>
      </div>
    </footer>
  );
}

export default Footer;
                          