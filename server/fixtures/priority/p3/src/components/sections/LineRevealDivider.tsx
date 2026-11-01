import { LineReveal } from '@/kits/firma/LineReveal';
import { areas } from '@/data/areas';

const SIGNATURE_SRC =
  'https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/0b8f217f-linea-de-vida.webp';

export function LineRevealDivider() {
  const SIGNATURE_POINTS = areas.map((area) => ({
    x: area.lineX,
    y: 50,
    label: area.titulo,
    href: `#${area.id}`,
  }));

  return (
    <section
      id="linea-vida"
      className="w-full py-8"
      aria-label="Línea de vida — cinco áreas de protección"
    >
      <LineReveal
        src={SIGNATURE_SRC}
        alt="Línea de vida con cinco iconos: cruz médica, planta, auto, dos personas y casa, representando salud, ahorro, transporte, vida y hogar."
        points={SIGNATURE_POINTS}
        duration={1.6}
        className="w-full"
      />
    </section>
  );
}