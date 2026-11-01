/* form: big_phrase */
import { FadeIn } from '@/components/motion/FadeIn';

export function IntroSection() {
  return (
    <section
      id="propuesta"
      className="w-full bg-[hsl(var(--brand-fg))] py-20 md:py-28 lg:py-32"
    >
      <div className="mx-auto max-w-4xl px-6 md:px-10 lg:px-12">
        <FadeIn direction="up" delay={0.05}>
          <p
            lang="es"
            className="font-sans text-lg leading-relaxed text-[hsl(var(--brand-bg))] opacity-80 md:text-xl lg:text-2xl"
          >
            En Priority comenzamos por entender qué significa cada uno para ti.
            Después te ayudamos a elegir las herramientas adecuadas, a comprender
            cómo funcionan y a revisar si siguen respondiendo a tu vida con el
            paso del tiempo.
          </p>
        </FadeIn>

        <FadeIn direction="up" delay={0.2}>
          <div
            className="mt-10 border-l-4 border-[hsl(var(--brand-accent))] pl-6 md:mt-14 md:pl-8"
          >
            <p
              lang="es"
              className="font-display text-2xl font-black leading-tight tracking-tight text-[hsl(var(--brand-bg))] md:text-3xl lg:text-4xl"
            >
              Cinco áreas de tu vida.{' '}
              <span className="text-[hsl(var(--brand-accent))]">
                Una conversación que comienza contigo.
              </span>
            </p>
          </div>
        </FadeIn>
      </div>
    </section>
  );
}

export default IntroSection;