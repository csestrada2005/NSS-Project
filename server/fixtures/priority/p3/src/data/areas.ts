// Escrito por Wyrd desde la ficha aprobada (origen: Servicios Priority (1).pdf). Los textos son los del cliente, tal cual: no se reescriben.
export interface AreasItem {
  id: string;
  titulo: string;
  frase: string;
  herramienta: string;
  detalle: string;
  que_cambia_para_ti: string;
  image: string | null;
}

export const areasFields = [
  {
    "key": "titulo",
    "label": "Título"
  },
  {
    "key": "frase",
    "label": "Frase"
  },
  {
    "key": "herramienta",
    "label": "Herramienta"
  },
  {
    "key": "detalle",
    "label": "Detalle"
  },
  {
    "key": "que_cambia_para_ti",
    "label": "Lo que cambia para ti",
    "highlight": true
  }
] as const;

export const areas: AreasItem[] = [
  {
    "id": "areas-1",
    "titulo": "Salud",
    "frase": "Poder concentrarte en lo importante",
    "herramienta": "seguro de gastos médicos mayores.",
    "detalle": "Te ayudamos a comprender tu cobertura, los hospitales disponibles, el deducible y el coaseguro. También te orientamos sobre el uso de tu póliza, los trámites que correspondan y las decisiones de renovación.",
    "que_cambia_para_ti": "cuando necesitas atención médica, no tienes que descifrar solo el funcionamiento de tu seguro. Tienes mayor claridad sobre qué preguntar, qué esperar y cuál es el siguiente paso.",
    "image": "https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/184ebe8a-salud.webp"
  },
  {
    "id": "areas-2",
    "titulo": "Ahorro, inversión y retiro",
    "frase": "Darle dirección a tu futuro",
    "herramienta": "proyectos de ahorro, inversión y retiro, de acuerdo con tu objetivo y las soluciones disponibles para tu caso.",
    "detalle": "Primero definimos para qué quieres construir ese capital. Después ponemos en claro el plazo, las aportaciones, las condiciones de la herramienta y su evolución, distinguiendo lo que ya has construido de lo que todavía es una proyección.",
    "que_cambia_para_ti": "el futuro deja de ser únicamente una cifra lejana. Puedes reconocer dónde estás, cuánto has avanzado y qué estás construyendo.",
    "image": "https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/279173cc-ahorro-retiro.webp"
  },
  {
    "id": "areas-3",
    "titulo": "Auto",
    "frase": "Seguir tu camino con dirección",
    "herramienta": "seguro de automóvil.",
    "detalle": "Revisamos que la protección tenga sentido para el uso que das a tu auto. Te explicamos sus coberturas, deducibles y asistencias, y te orientamos sobre cómo proceder ante un incidente o al llegar la renovación.",
    "que_cambia_para_ti": "si un trayecto se interrumpe, sabes por dónde comenzar y quién interviene en el proceso. No partes de cero frente a una póliza que nunca habías necesitado usar.",
    "image": "https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/b2566408-auto.webp"
  },
  {
    "id": "areas-4",
    "titulo": "Vida",
    "frase": "Cuidar la continuidad de quienes amas",
    "herramienta": "seguro de vida.",
    "detalle": "Te ayudamos a definir a quién deseas proteger y a comprender si la suma asegurada y los beneficiarios siguen siendo congruentes con tu etapa de vida. Esa decisión también merece revisarse cuando tu familia o tus responsabilidades cambian.",
    "que_cambia_para_ti": "una preocupación importante se convierte en una protección concreta, comprensible y con un propósito claro.",
    "image": "https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/16f02dcd-vida.webp"
  },
  {
    "id": "areas-5",
    "titulo": "Hogar",
    "frase": "Cuidar el patrimonio que habitas",
    "herramienta": "seguro de hogar y coberturas patrimoniales adecuadas para cada propiedad.",
    "detalle": "Revisamos el inmueble, su uso y los riesgos relevantes para distinguir qué conviene proteger: edificio, contenidos, responsabilidad civil y otras coberturas cuando correspondan.",
    "que_cambia_para_ti": "sabes qué parte de tu patrimonio está protegida, bajo qué condiciones y qué aspectos requieren una decisión adicional.",
    "image": "https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/b6132535-hogar.webp"
  }
];
