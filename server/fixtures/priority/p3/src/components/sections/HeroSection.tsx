/* form: side_photo */
import { FadeIn } from '@/components/motion/FadeIn';
import { BrandPhoto } from '@/kits/escena/BrandPhoto';
import { cn } from '@/lib/utils';

export function HeroSection() {
  return (
    <section
      id="hero"
      className="relative w-full min-h-screen flex items-center"
      style={{ backgroundColor: 'hsl(var(--brand-bg))' }}
    >
      {/* Two-column grid: text left, photo right */}
      <div className="w-full max-w-7xl mx-auto px-6 md:px-10 lg:px-16 py-16 md:py-24">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16 items-center">

          {/* ── LEFT COLUMN: text content ── */}
          <div className="flex flex-col gap-6 order-2 lg:order-1">
            {/* Logo — plain img, never BrandPhoto, never rotated or shadowed */}
            <FadeIn direction="up" delay={0}>
              <img
                src="https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/2ceecd94-priority-logo-horizontal-clear.webp"
                alt="Logo de Priority con escudo azul y letra P estilizada, junto a texto PRIORITY en azul marino"
                className="h-10 w-auto object-contain"
                draggable={false}
              />
            </FadeIn>

            {/* Tagline label */}
            <FadeIn direction="up" delay={0.08}>
              <p
                className="text-xs font-mono tracking-widest uppercase"
                style={{ color: 'hsl(var(--brand-accent))' }}
              >
                Bienestar para tu futuro
              </p>
            </FadeIn>

            {/* H1 */}
            <FadeIn direction="up" delay={0.16}>
              <h1
                lang="es"
                className="font-display font-black text-4xl sm:text-5xl lg:text-[3.25rem] xl:text-6xl leading-[1.05] tracking-tight"
                style={{ color: 'hsl(var(--brand-primary))' }}
              >
                Cada parte de tu vida merece una mirada distinta
              </h1>
            </FadeIn>

            {/* Subtitle */}
            <FadeIn direction="up" delay={0.24}>
              <p
                className="text-base sm:text-lg leading-relaxed max-w-xl"
                style={{ color: 'hsl(var(--brand-fg))' }}
              >
                Tu salud, tus proyectos, tus trayectos, las personas que amas y tu hogar necesitan formas distintas de cuidado.
              </p>
            </FadeIn>

            {/* Supporting phrase — muted */}
            <FadeIn direction="up" delay={0.32}>
              <p
                className="text-sm sm:text-base leading-relaxed max-w-lg"
                style={{ color: 'hsl(var(--brand-muted))' }}
              >
                Cinco áreas de tu vida. Una conversación que comienza contigo.
              </p>
            </FadeIn>

            {/* Primary CTA */}
            <FadeIn direction="up" delay={0.40}>
              <a
                href="#contacto"
                className={cn(
                  'inline-flex items-center justify-center px-7 py-3.5',
                  'text-sm font-semibold tracking-wide transition-opacity duration-200',
                  'hover:opacity-90 focus-visible:outline-none focus-visible:ring-2',
                  'focus-visible:ring-offset-2 focus-visible:ring-[hsl(var(--brand-accent))]',
                  'self-start mt-2'
                )}
                style={{
                  backgroundColor: 'hsl(var(--brand-primary))',
                  color: 'hsl(var(--brand-on-primary))',
                  borderRadius: 'var(--radius-button)',
                }}
              >
                Cuéntanos qué necesitas proteger
              </a>
            </FadeIn>
          </div>

          {/* ── RIGHT COLUMN: hero image ── */}
          <FadeIn
            direction="up"
            delay={0.1}
            className="order-1 lg:order-2 w-full"
          >
            <div className="relative w-full aspect-[4/5] rounded-3xl overflow-hidden shadow-lg">
              <BrandPhoto
                src="https://images.unsplash.com/photo-1532377416656-e35d0e574765?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8MXx8bGluZSUyMGlsbHVzdHJhdGlvbiUyMGZhbWlseSUyMHByb3RlY3Rpb258ZW58MHwwfHx8MTc5MzUyMjMwNHww&ixlib=rb-4.1.0&q=80&w=1080"
                alt="Señal amarilla de familia representando protección familiar y bienestar"
                className="absolute inset-0 w-full h-full object-cover"
                loading="eager"
              />
            </div>
          </FadeIn>

        </div>
      </div>
    </section>
  );
}