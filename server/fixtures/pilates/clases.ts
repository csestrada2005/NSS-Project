export interface Clase {
  id: string;
  nombre: string;
  descripcion: string;
  imagen: string;
  imagenAlt: string;
  imagenCredit: {
    name: string;
    url: string;
  };
}

export const clases: Clase[] = [
  {
    id: 'pilates-mat',
    nombre: 'Pilates Mat',
    descripcion:
      'Trabaja tu centro de fuerza, mejora tu postura y gana flexibilidad con ejercicios en colchoneta adaptados a tu nivel. Una práctica accesible que puedes sentir desde la primera clase.',
    imagen:
      'https://images.unsplash.com/photo-1731325632687-51e90609e700?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8MXx8cGlsYXRlcyUyMG1hdCUyMGNsYXNzJTIwd29tZW58ZW58MHwwfHx8MTc5MjU3ODk4NHww&ixlib=rb-4.1.0&q=80&w=1080',
    imagenAlt: 'Grupo de mujeres practicando pilates en colchoneta en un estudio luminoso',
    imagenCredit: {
      name: 'Jessica Streser',
      url: 'https://unsplash.com/@rothaargebirge?utm_source=wyrd_forge&utm_medium=referral',
    },
  },
  {
    id: 'pilates-reformer',
    nombre: 'Pilates Reformer',
    descripcion:
      'El reformer añade resistencia y profundidad a cada movimiento, permitiendo un trabajo más preciso de la musculatura. Ideal para quienes buscan resultados más rápidos con cuidado articular.',
    imagen:
      'https://images.unsplash.com/photo-1717500252709-05a73fc4f1da?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8Mnx8cGlsYXRlcyUyMHJlZm9ybWVyJTIwc3R1ZGlvfGVufDB8MHx8fDE3OTI1NjY2NDR8MA&ixlib=rb-4.1.0&q=80&w=1080',
    imagenAlt: 'Sala de estudio con diferentes equipos de pilates reformer',
    imagenCredit: {
      name: 'Ahmet Kurt',
      url: 'https://unsplash.com/@ahmetkurt?utm_source=wyrd_forge&utm_medium=referral',
    },
  },
  {
    id: 'pilates-prenatal',
    nombre: 'Pilates Prenatal',
    descripcion:
      'Un espacio seguro y amoroso para acompañar tu embarazo con movimiento consciente. Fortalece el suelo pélvico, alivia tensiones y prepara tu cuerpo para el parto con ejercicios especialmente diseñados para ti.',
    imagen:
      'https://images.unsplash.com/photo-1717500252747-7fb0d76be34f?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8MXx8cHJlbmF0YWwlMjBwaWxhdGVzJTIwZXhlcmNpc2V8ZW58MHwwfHx8MTc5MjU3ODk4NHww&ixlib=rb-4.1.0&q=80&w=1080',
    imagenAlt: 'Grupo de mujeres realizando ejercicios de pilates prenatal en un gimnasio tranquilo',
    imagenCredit: {
      name: 'Ahmet Kurt',
      url: 'https://unsplash.com/@ahmetkurt?utm_source=wyrd_forge&utm_medium=referral',
    },
  },
];