/* form: photo_text */
import { motion } from 'framer-motion';
import { LineReveal } from '@/kits/firma/LineReveal';
import { Button } from '@/components/ui/button';

export function HeroSection() {
  return (
    <section
      id="inicio"
      className="relative w-full min-h-screen flex items-center"
      style={{ backgroundColor: 'hsl(var(--brand-bg))' }}
    >
      <div className="w-full max-w-7xl mx-auto px-6 md:px-10 lg:px-16 py-16 md:py-20">
        <div className="flex flex-col-reverse md:flex-row md:items-center md:gap-12 lg:gap-16">

          {/* ── Left column: text ── */}
          <div className="flex-1 flex flex-col gap-6 mt-10 md:mt-0">

            {/* Logo */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
            >
              <img
                src="https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/472ba544-4d27-486c-b493-c8c74344c547/dee97e04-priority-logo-horizontal-dark-bg.webp"
                alt="Logotipo de Priority"
                className="h-10 md:h-12 w-auto object-contain"
                loading="eager"
              />
            </motion.div>

            {/* Tagline label */}
            <motion.p
              className="font-mono text-xs tracking-widest uppercase"
              style={{ color: 'hsl(var(--brand-accent))' }}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: 'easeOut', delay: 0.1 }}
            >
              Bienestar para tu futuro
            </motion.p>

            {/* Headline */}
            <motion.h1
              lang="es"
              className="font-display font-black text-3xl sm:text-4xl lg:text-5xl leading-tight"
              style={{ color: 'hsl(var(--brand-fg))' }}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: 'easeOut', delay: 0.18 }}
            >
              Cada parte de tu vida merece una mirada distinta
            </motion.h1>

            {/* Subtitle */}
            <motion.p
              className="font-sans text-base md:text-lg leading-relaxed max-w-lg"
              style={{ color: 'hsl(var(--brand-muted))' }}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: 'easeOut', delay: 0.28 }}
            >
              Tu salud, tus planes, tus trayectos, las personas que amas y tu hogar necesitan formas distintas de cuidado.
            </motion.p>

            {/* CTA */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: 'easeOut', delay: 0.4 }}
            >
              <Button
                asChild
                size="lg"
                className="w-fit font-sans font-semibold"
                style={{
                  backgroundColor: 'hsl(var(--brand-accent))',
                  color: 'hsl(var(--brand-on-accent))',
                }}
              >
                <a href="#contacto">Cuéntanos qué necesitas proteger</a>
              </Button>
            </motion.div>
          </div>

          {/* ── Right column: illustration ── */}
          <div className="flex-1 flex flex-col items-center justify-center">
            <motion.div
              className="w-full"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8, ease: 'easeOut', delay: 0.2 }}
            >
              <LineReveal
                src="https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/472ba544-4d27-486c-b493-c8c74344c547/f788d41c-linea-de-vida.webp"
                alt="Línea de vida continua con iconos de salud, naturaleza, automóvil, personas y hogar conectados por un trazo fluido en color teal"
                duration={1.6}
                className="w-full"
              />
            </motion.div>
          </div>

        </div>
      </div>
    </section>
  );
}

export default HeroSection;