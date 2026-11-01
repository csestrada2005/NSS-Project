/* form: big_phrase */
import { FadeIn } from '@/components/motion/FadeIn';
import { cn } from '@/lib/utils';

export function AseguradorasSection() {
  return (
    <section
      id="aseguradoras"
      className={cn(
        'w-full bg-[hsl(var(--brand-bg)/0.04)] border-t border-[hsl(var(--brand-muted)/0.2)]',
        'py-12 px-6 md:px-12'
      )}
    >
      <div className="max-w-3xl mx-auto text-center space-y-6">
        <FadeIn direction="up" delay={0.05}>
          <p
            className="font-display text-lg md:text-xl font-semibold text-[hsl(var(--brand-muted))] tracking-wide uppercase"
            lang="es"
          >
            Trabajamos con aseguradoras cuyos productos estamos autorizados a comercializar
          </p>
        </FadeIn>

        <FadeIn direction="up" delay={0.15}>
          <p className="font-sans text-xs md:text-sm text-[hsl(var(--brand-muted)/0.75)] leading-relaxed max-w-2xl mx-auto">
            Los seguros son emitidos por sus respectivas aseguradoras y se rigen
            por las condiciones de cada póliza. Priority te acompaña en su
            elección, comprensión y seguimiento, conforme al alcance del
            servicio acordado.
          </p>
        </FadeIn>
      </div>
    </section>
  );
}