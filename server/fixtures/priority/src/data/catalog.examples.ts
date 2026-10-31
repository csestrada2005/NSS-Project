// Productos de EJEMPLO: los escribe la IA sólo si el pedido no nombra ningún producto
// (máximo 4). Con el primer producto real, el sitio deja de mostrarlos.
// Las secciones NUNCA importan este archivo: leen useCatalog() de @/data/catalog.
export interface ExampleProduct {
  name: string;
  description: string;
  /** Dirección de la foto (del grupo aprobado de DESIGN.md). */
  photo: string | null;
  photoAlt?: string;
  category?: string | null;
}

export const exampleProducts: ExampleProduct[] = [];
