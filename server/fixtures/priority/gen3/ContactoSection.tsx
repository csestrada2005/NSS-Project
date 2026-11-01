/* form: form */
import { supabase } from '@/lib/supabase';
import { LEAD_INTERESTS } from '@/data/leadInterests';
import { LeadForm } from '@/kits/funcion/LeadForm';
import { SiteFact, SiteFactBlock } from '@/components/SiteFact';
import { FadeIn } from '@/components/motion/FadeIn';
import { Mail, Phone } from 'lucide-react';

export function ContactoSection() {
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
    if (!supabase) return;
    const { error } = await supabase.rpc('insert_lead', values);
    if (error) throw error;
  }

  return (
    <section
      id="contacto"
      className="bg-white py-20 md:py-28"
    >
      <div className="mx-auto max-w-6xl px-6 md:px-10">
        <div className="grid gap-16 md:grid-cols-2 md:gap-12 lg:gap-20">
          {/* Left column — heading, intro and contact info */}
          <div className="flex flex-col justify-center gap-8">
            <FadeIn direction="up" delay={0}>
              <div className="space-y-4">
                <h2
                  lang="es"
                  className="font-display text-3xl font-black leading-tight text-[hsl(var(--brand-bg))] md:text-4xl"
                >
                  ¿Qué necesitas proteger, revisar o construir?
                </h2>
                <p className="font-sans text-base leading-relaxed text-[hsl(var(--brand-muted))]">
                  Cuéntanos qué necesitas proteger, revisar o construir. Empezaremos por entender tu situación.
                </p>
              </div>
            </FadeIn>

            <FadeIn direction="up" delay={0.1}>
              <div className="space-y-4 border-t border-[hsl(var(--brand-accent)/0.2)] pt-6">
                <p className="font-mono text-xs uppercase tracking-widest text-[hsl(var(--brand-accent))]">
                  Contáctanos directamente
                </p>

                <div className="space-y-3">
                  <SiteFactBlock field="email">
                    <div className="flex items-center gap-3 text-[hsl(var(--brand-bg))]">
                      <Mail
                        className="h-4 w-4 shrink-0 text-[hsl(var(--brand-accent))]"
                        aria-hidden="true"
                      />
                      <SiteFact field="email" />
                    </div>
                  </SiteFactBlock>

                  <SiteFactBlock field="phone">
                    <div className="flex items-center gap-3 text-[hsl(var(--brand-bg))]">
                      <Phone
                        className="h-4 w-4 shrink-0 text-[hsl(var(--brand-accent))]"
                        aria-hidden="true"
                      />
                      <SiteFact field="phone" />
                    </div>
                  </SiteFactBlock>
                </div>
              </div>
            </FadeIn>

            <FadeIn direction="up" delay={0.15}>
              <div className="rounded-lg border border-[hsl(var(--brand-accent)/0.25)] bg-[hsl(var(--brand-accent)/0.05)] p-4">
                <p className="font-sans text-sm leading-relaxed text-[hsl(var(--brand-muted))]">
                  Priority no toma las decisiones por ti ni promete que nada inesperado ocurrirá. Te aporta contexto para elegir y claridad para comprender la protección que construyes, utilizas y revisas a lo largo del tiempo.
                </p>
              </div>
            </FadeIn>
          </div>

          {/* Right column — the lead form */}
          <FadeIn direction="up" delay={0.2}>
            <div className="rounded-lg border border-[hsl(var(--brand-accent)/0.2)] bg-[hsl(var(--brand-bg)/0.03)] p-6 md:p-8">
              <LeadForm
                interests={LEAD_INTERESTS}
                need="alguno"
                onSubmit={handleSubmit}
                privacyUrl={undefined}
                lang="es"
                id="lead-form"
                texts={{
                  submit: 'Empecemos a conversar',
                }}
              />
            </div>
          </FadeIn>
        </div>
      </div>
    </section>
  );
}

export default ContactoSection;