/* form: numbered_list */
import { cn } from '@/lib/utils';
import { SiteFact } from '@/components/SiteFact';

interface PrivacySection {
  number: string;
  title: string;
  content: string | string[];
}

const privacySections: PrivacySection[] = [
  {
    number: '1',
    title: 'Responsable del tratamiento',
    content:
      'Testing By Nebu recopila y trata los datos personales que introduces en este formulario de agendamiento. Para cualquier consulta relacionada con tus datos, puedes contactarnos.',
  },
  {
    number: '2',
    title: 'Datos que se recogen',
    content: [
      'Nombre completo',
      'Dirección de correo electrónico',
      'Tema de la llamada (texto libre)',
      'Adjuntos opcionales: PDF, imagen o texto de hasta 3 MB',
    ],
  },
  {
    number: '3',
    title: 'Finalidad del tratamiento',
    content:
      'Los datos se utilizan exclusivamente para agendar una llamada de 30 minutos con el equipo de Testing By Nebu, enviarte el enlace de Google Meet con los detalles de la cita y remitir una notificación interna al equipo con el resumen de la solicitud.',
  },
  {
    number: '4',
    title: 'Base legal',
    content:
      'El tratamiento se basa en tu consentimiento, otorgado de forma expresa al enviar el formulario de agendamiento. Puedes retirar ese consentimiento en cualquier momento contactándonos, sin que ello afecte a la licitud del tratamiento previo.',
  },
  {
    number: '5',
    title: 'Tiempo de retención',
    content:
      'Los datos se conservan únicamente durante el período necesario para gestionar la llamada agendada y, en su caso, para atender reclamaciones relacionadas con ella. Una vez cumplida esa finalidad, los datos se eliminan de forma segura.',
  },
  {
    number: '6',
    title: 'Derechos ARCO',
    content:
      'Tienes derecho a acceder, rectificar, cancelar y oponerte al tratamiento de tus datos personales (derechos ARCO) enviando una solicitud con el asunto «Derechos ARCO». Responderemos en un plazo razonable conforme a la normativa aplicable.',
  },
  {
    number: '7',
    title: 'Cesión a terceros',
    content:
      'Los datos no se ceden, venden ni comparten con terceros ajenos a Testing By Nebu, salvo obligación legal expresa. Google Calendar y Gmail se utilizan como herramientas internas para la gestión de la agenda y el envío del enlace de Meet.',
  },
  {
    number: '8',
    title: 'Cambios en esta política',
    content:
      'Testing By Nebu se reserva el derecho de actualizar esta política cuando sea necesario. La versión vigente estará siempre disponible en este sitio. El uso continuado del formulario tras cualquier cambio implica la aceptación de la versión actualizada.',
  },
];

export function PrivacyNoticeSection() {
  return (
    <section
      id="privacidad"
      className="w-full bg-[hsl(var(--brand-bg))] py-24 px-6 md:px-12 lg:px-20"
    >
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="mb-12 border-b border-[hsl(var(--brand-fg)/0.12)] pb-8">
          <p
            className={cn(
              'font-mono text-[11px] uppercase tracking-[0.18em] font-semibold mb-4',
              'text-[hsl(var(--brand-muted))]'
            )}
          >
            Aviso de privacidad
          </p>
          <h2
            lang="es"
            className="font-display text-3xl md:text-4xl font-bold leading-tight text-[hsl(var(--brand-fg))]"
          >
            Cómo tratamos tus datos
          </h2>
          <p className="mt-4 text-base text-[hsl(var(--brand-muted))] leading-relaxed">
            Este aviso describe qué información recopila Testing By Nebu a través del formulario de
            agendamiento, con qué propósito y cómo puedes ejercer tus derechos sobre ella.
          </p>
        </div>

        {/* Numbered sections */}
        <ol className="space-y-0" aria-label="Secciones del aviso de privacidad">
          {privacySections.map((section, index) => (
            <li key={section.number}>
              {index > 0 && (
                <div
                  className="border-t border-[hsl(var(--brand-fg)/0.1)]"
                  aria-hidden="true"
                />
              )}
              <div className="py-8 flex gap-8 md:gap-12">
                {/* Number */}
                <span
                  className={cn(
                    'font-mono text-[11px] tracking-[0.14em] font-semibold shrink-0 pt-1',
                    'text-[hsl(var(--brand-muted)/0.6)] select-none w-5'
                  )}
                  aria-hidden="true"
                >
                  {section.number.padStart(2, '0')}
                </span>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <h3 className="font-display text-base font-semibold text-[hsl(var(--brand-fg))] mb-3 leading-snug">
                    {section.title}
                  </h3>

                  {Array.isArray(section.content) ? (
                    <ul className="space-y-1.5">
                      {section.content.map((item) => (
                        <li
                          key={item}
                          className="flex items-baseline gap-3 text-sm text-[hsl(var(--brand-muted))] leading-relaxed"
                        >
                          <span
                            className="shrink-0 w-3.5 h-px bg-[hsl(var(--brand-fg)/0.3)] mt-[0.6em] inline-block"
                            aria-hidden="true"
                          />
                          {item}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-[hsl(var(--brand-muted))] leading-relaxed">
                      {section.content}
                    </p>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>

        {/* Footer note */}
        <div className="mt-2 border-t border-[hsl(var(--brand-fg)/0.12)] pt-8">
          <p className="text-xs text-[hsl(var(--brand-muted)/0.7)] leading-relaxed">
            Última actualización: 2025. Para cualquier consulta escribe a{' '}
            <SiteFact field="email" label="contacto" />
            .
          </p>
        </div>
      </div>
    </section>
  );
}