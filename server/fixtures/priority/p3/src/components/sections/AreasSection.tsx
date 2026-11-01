/* form: uneven_blocks */
import { areas } from '@/data/areas';
import { FadeIn } from '@/components/motion/FadeIn';
import { StaggerChildren } from '@/components/motion/StaggerChildren';
import { PreselectLink } from '@/kits/funcion/PreselectLink';
import { BrandPhoto } from '@/kits/escena/BrandPhoto';

const AREA_IMAGES: Record<string, { src: string; alt: string }> = {
  salud: {
    src: 'https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/184ebe8a-salud.webp',
    alt: 'Línea continua de ilustración conectando documentos de salud, meditación y atención médica en una trayectoria de bienestar integrado.',
  },
  'ahorro-retiro': {
    src: 'https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/279173cc-ahorro-retiro.webp',
    alt: 'Ilustración de un niño caminando sobre piedras hacia un árbol azul en crecimiento, representando progreso financiero y ahorro para el retiro.',
  },
  auto: {
    src: 'https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/b2566408-auto.webp',
    alt: 'Ilustración de auto azul conduciendo en carretera sinuosa a través de paisaje rural con colinas, nubes, sol y directional sign',
  },
  vida: {
    src: 'https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/16f02dcd-vida.webp',
    alt: 'Dos figuras pasándose el sol entre ellas sobre un paisaje ondulante con un arco de cielo azul claro de fondo, representando conexión y compartir.',
  },
  hogar: {
    src: 'https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/b6132535-hogar.webp',
    alt: 'Ilustración vectorial de una casa de dos pisos en corte transversal mostrando sala de estar, cocina, comedor y dormitorio con mobiliario y decoración moderna en tonos azul y blanco.',
  },
};

export function AreasSection() {
  return (
    <section id="areas" aria-label="Las cinco áreas de protección">
      {/* Section header */}
      <div className="bg-[hsl(var(--brand-bg))] px-6 py-16 md:px-12 lg:px-20">
        <FadeIn>
          <div className="mx-auto max-w-3xl text-center">
            <p
              lang="es"
              className="font-mono text-xs uppercase tracking-widest text-[hsl(var(--brand-accent))] mb-4"
            >
              Las cinco áreas de protección
            </p>
            <p className="font-sans text-lg leading-relaxed text-[hsl(var(--brand-muted))] md:text-xl">
              En Priority comenzamos por entender qué significa cada área para ti. Después te ayudamos a elegir las herramientas adecuadas, a comprender cómo funcionan y a revisar si siguen respondiendo a tu vida con el paso del tiempo.
            </p>
          </div>
        </FadeIn>
      </div>

      {/* Area blocks */}
      <StaggerChildren className="divide-y divide-[hsl(var(--brand-primary)/8)]">
        {areas.map((area, index) => {
          const isEven = index % 2 === 0;
          const bg = isEven
            ? 'bg-[hsl(var(--brand-bg))]'
            : 'bg-[hsl(var(--brand-primary)/5)]';
          const image = AREA_IMAGES[area.id];

          return (
            <FadeIn key={area.id}>
              <article
                id={area.id}
                className={`${bg} px-6 py-16 md:px-12 lg:px-20`}
              >
                <div
                  className={`mx-auto max-w-6xl flex flex-col gap-10 md:gap-16 md:items-center ${
                    isEven ? 'md:flex-row' : 'md:flex-row-reverse'
                  }`}
                >
                  {/* Illustration */}
                  <div className="w-full md:w-5/12 lg:w-1/2 flex-shrink-0">
                    {image && (
                      <BrandPhoto
                        src={image.src}
                        alt={image.alt}
                        className="w-full aspect-[4/3] object-contain"
                        loading="lazy"
                      />
                    )}
                  </div>

                  {/* Text content */}
                  <div className="w-full md:w-7/12 lg:w-1/2 flex flex-col gap-6">
                    {/* Area title */}
                    <div>
                      <p className="font-mono text-xs uppercase tracking-widest text-[hsl(var(--brand-accent))] mb-2">
                        {area.titulo}
                      </p>
                      <h2
                        lang="es"
                        className="font-display font-black text-3xl leading-tight text-[hsl(var(--brand-primary))] md:text-4xl"
                      >
                        {area.frase}
                      </h2>
                    </div>

                    {/* Herramienta */}
                    <div className="flex flex-col gap-1">
                      <span className="font-mono text-xs uppercase tracking-widest text-[hsl(var(--brand-muted))]">
                        La herramienta
                      </span>
                      <p className="font-sans text-base text-[hsl(var(--brand-fg))] leading-relaxed">
                        {area.herramienta}
                      </p>
                    </div>

                    {/* Detalle */}
                    {area.detalle && (
                      <p className="font-sans text-sm text-[hsl(var(--brand-muted))] leading-relaxed">
                        {area.detalle}
                      </p>
                    )}

                    {/* Lo que cambia para ti — highlighted box */}
                    <div className="rounded-2xl border-l-4 border-[hsl(var(--brand-accent))] bg-[hsl(var(--brand-accent)/8)] px-6 py-5">
                      <span className="font-mono text-xs uppercase tracking-widest text-[hsl(var(--brand-muted))] block mb-2">
                        Lo que cambia para ti
                      </span>
                      <p className="font-sans text-base font-semibold text-[hsl(var(--brand-primary))] leading-snug">
                        {area.que_cambia_para_ti}
                      </p>
                    </div>

                    {/* CTA */}
                    <div className="pt-2">
                      <PreselectLink
                        interest={area.titulo}
                        className="inline-flex items-center gap-2 font-sans text-sm font-semibold text-[hsl(var(--brand-primary))] underline underline-offset-4 decoration-[hsl(var(--brand-accent))] hover:text-[hsl(var(--brand-accent))] transition-colors"
                      >
                        Hablemos de{' '}
                        {area.titulo === 'Ahorro, inversión y retiro'
                          ? 'ahorro y retiro'
                          : area.titulo.toLowerCase()}
                      </PreselectLink>
                    </div>
                  </div>
                </div>
              </article>
            </FadeIn>
          );
        })}
      </StaggerChildren>
    </section>
  );
}