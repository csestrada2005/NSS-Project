import type { ReactNode } from 'react';

// Páginas públicas que Google pide para verificar la app (privacidad y términos). Sin sesión, sin datos.
const CONTACT_EMAIL = 'j.cuatrecasas@nebustudio.com';
const UPDATED = '4 de noviembre de 2026';

const Shell = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="min-h-screen bg-background text-foreground">
    <article className="mx-auto max-w-2xl px-4 py-12 space-y-4 text-sm leading-relaxed">
      <a href="/" className="text-xs text-muted-foreground hover:text-foreground">← Nebu Studio</a>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-xs text-muted-foreground">Última actualización: {UPDATED}</p>
      {children}
      <p className="pt-4 text-xs text-muted-foreground">Contacto: <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
    </article>
  </main>
);

const H = ({ children }: { children: ReactNode }) => <h2 className="pt-2 text-base font-semibold">{children}</h2>;

export const PrivacyPage = () => (
  <Shell title="Aviso de privacidad">
    <p>Nebu Studio (nebustudio.com) es una plataforma para crear y administrar sitios y sistemas para negocios. Este aviso explica qué datos usamos y para qué.</p>
    <H>Qué datos recibimos</H>
    <ul className="list-disc pl-5 space-y-1">
      <li>Al entrar con Google: tu nombre, correo y foto de perfil. No pedimos acceso a tu correo, contactos, archivos ni calendario.</li>
      <li>Lo que tú o tu equipo capturan en la plataforma: proyectos, contactos, propuestas, pagos y archivos.</li>
      <li>Datos técnicos mínimos para que el servicio funcione: sesión iniciada y registros de errores.</li>
    </ul>
    <H>Para qué los usamos</H>
    <p>Para identificarte, darte acceso a tu cuenta, operar la plataforma, cobrar y enviarte avisos del servicio. No vendemos tus datos ni los usamos para publicidad de terceros.</p>
    <H>Con quién los compartimos</H>
    <p>Sólo con los proveedores necesarios para operar: Supabase (base de datos y autenticación), Render (alojamiento), Stripe (pagos con tarjeta) y Google (inicio de sesión). Cada uno trata los datos según sus propias políticas.</p>
    <H>Cuánto tiempo los guardamos</H>
    <p>Mientras tu cuenta esté activa o sea necesario para cumplir obligaciones legales y fiscales.</p>
    <H>Tus derechos</H>
    <p>Puedes pedir acceso, corrección o eliminación de tus datos, o retirar tu consentimiento, escribiéndonos al correo de contacto. Responderemos en un plazo razonable.</p>
    <H>Cambios</H>
    <p>Si este aviso cambia, publicaremos la nueva versión en esta página con su fecha.</p>
  </Shell>
);

export const TermsPage = () => (
  <Shell title="Términos del servicio">
    <p>Al usar Nebu Studio aceptas estos términos.</p>
    <H>El servicio</H>
    <p>Nebu Studio ofrece herramientas para crear, administrar y publicar sitios y sistemas, incluido contenido generado con ayuda de inteligencia artificial. Puede cambiar o interrumpirse por mantenimiento u otras causas.</p>
    <H>Tu cuenta</H>
    <p>Eres responsable de tu cuenta y de lo que se haga con ella. Debes darnos información verdadera y avisarnos si sospechas un uso no autorizado.</p>
    <H>Uso aceptable</H>
    <p>No puedes usar el servicio para actividades ilegales, para dañar a otras personas o sistemas, ni para publicar contenido que infrinja derechos de terceros.</p>
    <H>Contenido generado</H>
    <p>El contenido generado con IA puede contener errores. Revísalo antes de publicarlo o usarlo para decisiones importantes.</p>
    <H>Pagos</H>
    <p>Los precios, plazos y formas de pago se acuerdan en cada propuesta o plan. Los pagos con tarjeta los procesa Stripe y las transferencias se confirman manualmente.</p>
    <H>Responsabilidad</H>
    <p>Ofrecemos el servicio tal como está. En la medida que permite la ley, no somos responsables por pérdidas indirectas derivadas de su uso.</p>
    <H>Terminación</H>
    <p>Podemos suspender cuentas que incumplan estos términos. Tú puedes dejar de usar el servicio cuando quieras.</p>
    <H>Ley aplicable</H>
    <p>Estos términos se rigen por las leyes de México.</p>
  </Shell>
);
