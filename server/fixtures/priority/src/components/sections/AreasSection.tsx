/* form: numbered_list */
import { areas } from '@/data/areas';
import { ShieldDivider } from '@/components/ShieldDivider';

export function AreasSection() {
  return (
    <section id="proteccion" className="bg-[hsl(var(--brand-bg))] py-20 md:py-28">
      <div className="mx-auto max-w-4xl px-6 md:px-10">
        {/* Section heading */}
        <h2
          lang="es"
          className="font-display text-2xl font-black text-[hsl(var(--brand-fg))] md:text-3xl lg:text-4xl mb-12 md:mb-16 leading-tight"
        >
          Cinco áreas de tu vida. Una conversación que comienza contigo.
        </h2>

        {/* Numbered list */}
        <ol className="divide-y divide-[hsl(var(--brand-muted)/0.2)]">
          {areas.map((area, index) => (
            <li key={area.id} className="py-10 md:py-12 first:pt-0 last:pb-0">
              <div className="grid grid-cols-1 gap-6 md:grid-cols-[3rem_1fr] md:gap-10">
                {/* Number */}
                <div className="flex items-start">
                  <span className="font-mono text-xs tracking-widest text-[hsl(var(--brand-muted))] pt-1 select-none">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                </div>

                {/* Content */}
                <div className="space-y-4">
                  {/* Title */}
                  <h3
                    lang="es"
                    className="font-display text-xl font-black text-[hsl(var(--brand-fg))] md:text-2xl leading-tight"
                  >
                    {area.title}
                  </h3>

                  {/* Subtitle in accent color */}
                  <p className="font-sans text-base font-semibold text-[hsl(var(--brand-accent))] leading-snug">
                    {area.subtitle}
                  </p>

                  {/* Tool label */}
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-[0.65rem] tracking-widest uppercase text-[hsl(var(--brand-muted))] shrink-0">
                      La herramienta
                    </span>
                    <span className="font-mono text-xs text-[hsl(var(--brand-muted))]">
                      — {area.tool}
                    </span>
                  </div>

                  {/* Description */}
                  <p className="font-sans text-sm text-[hsl(var(--brand-fg)/0.8)] leading-relaxed md:text-base max-w-2xl">
                    {area.description}
                  </p>

                  {/* Lo que cambia para ti */}
                  <div className="border-l-2 border-[hsl(var(--brand-accent)/0.4)] pl-4 mt-4">
                    <p className="font-sans text-sm text-[hsl(var(--brand-fg)/0.7)] leading-relaxed md:text-base max-w-2xl">
                      <span className="font-semibold text-[hsl(var(--brand-fg))]">
                        Lo que cambia para ti:
                      </span>{' '}
                      {area.change}
                    </p>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>

      {/* Shield divider at bottom */}
      <ShieldDivider className="mt-16 md:mt-20" />
    </section>
  );
}

export default AreasSection;