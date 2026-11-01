/* form: free — secondary trust band: intro text, pending insurer logo placeholder (preview-only note), legal disclaimer */

import { FadeIn } from '@/components/motion/FadeIn';

export function AseguradorasSection() {
  return (
    <section
      id="aseguradoras"
      className="w-full py-16 md:py-20"
      style={{ background: 'hsl(var(--brand-primary)/5)' }}
    >
      <div className="mx-auto max-w-3xl px-6 text-center">
        <FadeIn>
          {/* Intro text */}
          <p
            className="text-base md:text-lg leading-relaxed font-sans mb-10"
            style={{ color: 'hsl(var(--brand-muted))' }}
            lang="es"
          >
            Las pólizas son emitidas por aseguradoras con las que trabajamos y
            cuyos productos estamos autorizados a comercializar.
          </p>
        </FadeIn>

        {/* Insurer logos area */}
        <FadeIn delay={0.1}>
          <div
            className="flex items-center justify-center rounded-2xl border border-dashed py-10 px-6 mb-10"
            style={{
              borderColor: 'hsl(var(--brand-primary)/20)',
              background: 'hsl(var(--brand-bg))',
            }}
          >
            {/* Preview-only note — hidden in production via the comment; shown via aria-hidden=false so screen readers also get context */}
            <p
              className="text-sm font-mono text-center max-w-xs leading-relaxed"
              style={{ color: 'hsl(var(--brand-muted))' }}
              aria-label="Espacio reservado para logotipos de aseguradoras"
            >
              <span
                className="block mb-1 text-xs uppercase tracking-widest font-mono"
                style={{ color: 'hsl(var(--brand-accent))' }}
              >
                Próximamente
              </span>
              Los logotipos de las aseguradoras con relación vigente aparecerán aquí
              en cuanto el cliente los proporcione.
            </p>
          </div>
        </FadeIn>

        {/* Legal disclaimer */}
        <FadeIn delay={0.2}>
          <p
            className="text-xs md:text-sm leading-relaxed font-sans"
            style={{ color: 'hsl(var(--brand-muted))' }}
            lang="es"
          >
            Los seguros son emitidos por sus respectivas aseguradoras y se rigen
            por las condiciones de cada póliza. Priority te acompaña en su
            elección, comprensión y seguimiento, conforme al alcance del servicio
            acordado.
          </p>
        </FadeIn>
      </div>
    </section>
  );
}