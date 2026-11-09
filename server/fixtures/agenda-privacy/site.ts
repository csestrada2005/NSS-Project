// GENERADO POR WYRD desde src/data/site.json — no se edita a mano ni con IA:
// cualquier cambio aquí se pierde. Los datos de contacto se muestran con
// <SiteFact field="…" /> (src/components/SiteFact.tsx). null = dato pendiente.
export interface SiteHours { days: string; open: string; close: string }

export const siteInfo = {
  name: "Testing para Google" as string | null,
  tagline: "30 minutos para hablar con nosotros, sin rodeos." as string | null,
  phone: null as string | null,
  whatsapp: null as string | null,
  email: null as string | null,
  address: {
    street: null as string | null,
    city: null as string | null,
    country: null as string | null,
  },
  hours: [
    { days: "Lunes a viernes", open: "10:00", close: "18:00" },
  ] as readonly SiteHours[] | null,
  social: {
    instagram: null as string | null,
    facebook: null as string | null,
    tiktok: null as string | null,
    x: null as string | null,
    linkedin: null as string | null,
    youtube: null as string | null,
  },
  logo: null as string | null,
  privacyUrl: "https://nebustudio.app/studio/5ba156d8-221d-4dd6-8b5d-9565dbacfc19#privacidad" as string | null,
};

/** Enlaces armados por Wyrd (WhatsApp con código de país); null = no se puede armar. */
export const siteLinks = {
  whatsapp: null as string | null,
};

export const siteLang: 'es' | 'en' = "es";
export const siteNotApplicable: readonly string[] = [];
export const sitePending: readonly string[] = ["phone","whatsapp","email","address","social","logo"];

export type SiteInfo = typeof siteInfo;
