export interface AreaData {
  id: string;
  title: string;
  subtitle: string;
  tool: string;
  description: string;
  change: string;
}

export const areas: AreaData[] = [
  {
    id: 'salud',
    title: 'Salud',
    subtitle: 'Poder concentrarte en lo importante',
    tool: 'Seguro de gastos médicos mayores.',
    description:
      'Te ayudamos a comprender tu cobertura, los hospitales disponibles, el deducible y el coaseguro. También te orientamos sobre el uso de tu póliza, los trámites que correspondan y las decisiones de renovación.',
    change:
      'cuando necesitas atención médica, no tienes que descifrar solo el funcionamiento de tu seguro. Tienes mayor claridad sobre qué preguntar, qué esperar y cuál es el siguiente paso.',
  },
  {
    id: 'ahorro',
    title: 'Ahorro, inversión y retiro',
    subtitle: 'Darle dirección a tu futuro',
    tool: 'Proyectos de ahorro, inversión y retiro, de acuerdo con tu objetivo y las soluciones disponibles para tu caso.',
    description:
      'Primero definimos para qué quieres construir ese capital. Después ponemos en claro el plazo, las aportaciones, las condiciones de la herramienta y su evolución, distinguiendo lo que ya has construido de lo que todavía es una proyección.',
    change:
      'el futuro deja de ser únicamente una cifra lejana. Puedes reconocer dónde estás, cuánto has avanzado y qué estás construyendo.',
  },
  {
    id: 'auto',
    title: 'Auto',
    subtitle: 'Seguir tu camino con dirección',
    tool: 'Seguro de automóvil.',
    description:
      'Revisamos que la protección tenga sentido para el uso que das a tu auto. Te explicamos sus coberturas, deducibles y asistencias, y te orientamos sobre cómo proceder ante un incidente o al llegar la renovación.',
    change:
      'si un trayecto se interrumpe, sabes por dónde comenzar y quién interviene en el proceso. No partes de cero frente a una póliza que nunca habías necesitado usar.',
  },
  {
    id: 'vida',
    title: 'Vida',
    subtitle: 'Cuidar la continuidad de quienes amas',
    tool: 'Seguro de vida.',
    description:
      'Te ayudamos a definir a quién deseas proteger y a comprender si la suma asegurada y los beneficiarios siguen siendo congruentes con tu etapa de vida. Esa decisión también merece revisarse cuando tu familia o tus responsabilidades cambian.',
    change:
      'una preocupación importante se convierte en una protección concreta, comprensible y con un propósito claro.',
  },
];