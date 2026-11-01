/* form: big_phrase */
import { FadeIn } from '@/components/motion/FadeIn';
import { LineReveal } from '@/kits/firma/LineReveal';

export function AcompañamientoSection() {
  return (
    <section
      id="acompañamiento"
      className="w-full py-20 md:py-28"
      style={{ background: 'hsl(var(--brand-accent)/0.08)' }}
    >
      <div className="mx-auto max-w-3xl px-6 text-center">
        <FadeIn direction="up" delay={0}>
          <h2
            lang="es"
            className="font-display text-2xl font-black uppercase leading-tight tracking-tight text-[hsl(var(--brand-bg))] md:text-3xl"
          >
            Un acompañamiento que continúa
          </h2>
        </FadeIn>

        <FadeIn direction="up" delay={0.12}>
          <p className="mt-6 font-sans text-lg leading-relaxed text-[hsl(var(--brand-bg))] md:text-xl">
            Priority no toma las decisiones por ti ni promete que nada inesperado
            ocurrirá. Te aporta contexto para elegir y claridad para comprender la
            protección que construyes, utilizas y revisas a lo largo del tiempo.
          </p>
        </FadeIn>
      </div>

      <FadeIn direction="up" delay={0.24}>
        <div className="mx-auto mt-14 max-w-4xl px-6 md:mt-20">
          <LineReveal
            src="https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/472ba544-4d27-486c-b493-c8c74344c547/f788d41c-linea-de-vida.webp"
            alt="Línea de vida continua con iconos de salud, naturaleza, automóvil, personas y hogar conectados por un trazo fluido en color teal."
            duration={1.6}
            className="w-full"
          />
        </div>
      </FadeIn>
    </section>
  );
}

export default AcompañamientoSection;