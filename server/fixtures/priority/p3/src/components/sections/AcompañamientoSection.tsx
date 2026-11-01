/* form: big_phrase */
import { FadeIn } from '@/components/motion/FadeIn';

export function AcompañamientoSection() {
  return (
    <section
      id="acompanamiento"
      className="w-full py-24 md:py-32"
      style={{ backgroundColor: 'hsl(var(--brand-primary)/8%)' }}
    >
      <div className="mx-auto max-w-4xl px-6 text-center">
        <FadeIn direction="up">
          <h2
            lang="es"
            className="font-display text-3xl font-black leading-tight tracking-tight text-[hsl(var(--brand-primary))] md:text-4xl lg:text-5xl"
          >
            La vida cambia. Tus proyectos también requieren revisarse.
          </h2>
        </FadeIn>

        <FadeIn direction="up" delay={0.15}>
          <p className="mx-auto mt-8 max-w-2xl text-lg leading-relaxed text-[hsl(var(--brand-muted))] md:text-xl">
            Priority no toma las decisiones por ti ni promete que nada inesperado ocurrirá. Te aporta contexto para elegir y claridad para comprender la protección que construyes, utilizas y revisas a lo largo del tiempo.
          </p>
        </FadeIn>

        <FadeIn direction="up" delay={0.28}>
          <div className="mt-12">
            <a
              href="#contacto"
              className="inline-block rounded-[var(--radius-button)] bg-[hsl(var(--brand-primary))] px-8 py-4 font-sans text-base font-semibold text-[hsl(var(--brand-on-primary))] transition-opacity duration-200 hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--brand-primary))]"
            >
              Cuéntanos qué necesitas proteger, revisar o construir
            </a>
          </div>
        </FadeIn>
      </div>
    </section>
  );
}