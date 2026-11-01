/* form: form */
import { FadeIn } from '@/components/motion/FadeIn';
import { LeadForm } from '@/kits/funcion/LeadForm';
import { LEAD_INTERESTS } from '@/data/leadInterests';
import { supabase } from '@/lib/supabase';

export function ContactSection() {
  async function handleSubmit(values: {
    interes: string;
    nombre: string;
    whatsapp?: string;
    correo?: string;
    mensaje?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    utm_content?: string;
    referrer?: string;
  }) {
    if (!supabase) {
      throw new Error('El servicio no está disponible en este momento. Por favor intenta más tarde.');
    }

    const { error } = await supabase.rpc('insert_lead', {
      p_nombre: values.nombre,
      p_whatsapp: values.whatsapp ?? null,
      p_correo: values.correo ?? null,
      p_interes: values.interes,
      p_mensaje: values.mensaje ?? null,
      p_utm_source: values.utm_source ?? null,
      p_utm_medium: values.utm_medium ?? null,
      p_utm_campaign: values.utm_campaign ?? null,
      p_utm_content: values.utm_content ?? null,
      p_referrer: values.referrer ?? null,
    });

    if (error) {
      throw new Error('No pudimos registrar tu mensaje. Por favor intenta de nuevo.');
    }
  }

  return (
    <section
      id="contacto"
      className="w-full py-20 md:py-28"
      style={{ background: 'hsl(var(--brand-bg))' }}
    >
      <div className="mx-auto max-w-xl px-6">
        <FadeIn direction="up" delay={0}>
          <div className="mb-8 text-center">
            <h2
              lang="es"
              className="font-display text-2xl font-black leading-tight tracking-tight text-[hsl(var(--brand-primary))] md:text-3xl"
            >
              ¿Qué necesitas proteger, revisar o construir?
            </h2>
            <p className="mt-3 font-sans text-base text-[hsl(var(--brand-muted))]">
              Empezamos por entender tu situación.
            </p>
          </div>
        </FadeIn>

        <FadeIn direction="up" delay={0.1}>
          <div className="rounded-2xl bg-white p-6 shadow-sm md:p-8">
            <LeadForm
              interests={LEAD_INTERESTS}
              need="whatsapp"
              onSubmit={handleSubmit}
              privacyUrl=""
              lang="es"
              id="contacto-form"
              texts={{
                submit: 'Enviar mensaje',
                success:
                  '¡Gracias por escribirnos! El equipo de Priority revisará tu mensaje y se pondrá en contacto contigo por WhatsApp.',
              }}
            />
          </div>
        </FadeIn>
      </div>
    </section>
  );
}