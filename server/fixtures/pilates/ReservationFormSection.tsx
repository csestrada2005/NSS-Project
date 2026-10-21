import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { clases } from '@/data/clases';
import { FadeIn } from '@/components/motion/FadeIn';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface FormState {
  clase: string;
  fecha: string;
  hora: string;
  nombre: string;
  correo: string;
  telefono: string;
  notas: string;
}

const initialForm: FormState = {
  clase: clases[0].id,
  fecha: '',
  hora: '',
  nombre: '',
  correo: '',
  telefono: '',
  notas: '',
};

const inputBase =
  'w-full rounded-2xl border border-[hsl(var(--brand-accent)/0.3)] bg-white/70 px-5 py-3.5 font-sans text-sm text-[hsl(var(--brand-fg))] focus:outline-none focus:ring-2 focus:ring-[hsl(var(--brand-primary)/0.4)] transition-shadow duration-200';

export function ReservationFormSection() {
  const [form, setForm] = useState<FormState>(initialForm);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!supabase) {
    return (
      <section id="reservar" className="py-24 bg-[hsl(var(--brand-bg))]">
        <div className="max-w-xl mx-auto px-6 text-center">
          <p className="font-sans text-[hsl(var(--brand-muted))] text-sm">
            El formulario de reservas estará disponible en el sitio publicado.
          </p>
        </div>
      </section>
    );
  }

  function handleChange(
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrorMsg(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);

    const { error } = await supabase!.rpc('crear_reserva', {
      p_nombre: form.nombre,
      p_email: form.correo,
      p_telefono: form.telefono,
      p_clase: form.clase,
      p_fecha: form.fecha,
      p_hora: form.hora,
      p_notas: form.notas,
    });

    setLoading(false);

    if (error) {
      setErrorMsg('No se pudo enviar la reserva. Por favor intenta de nuevo.');
    } else {
      setSuccess(true);
      setForm(initialForm);
    }
  }

  return (
    <section id="reservar" className="py-24 bg-[hsl(var(--brand-bg))]">
      <div className="max-w-2xl mx-auto px-6">
        <FadeIn direction="up">
          <div className="mb-12 text-center">
            <p className="font-mono text-xs uppercase tracking-widest text-[hsl(var(--brand-muted))] mb-3">
              Agenda tu lugar
            </p>
            <h2
              lang="es"
              className="font-display text-4xl md:text-5xl text-[hsl(var(--brand-fg))] leading-tight mb-4"
            >
              Reserva tu clase
            </h2>
            <p className="font-sans text-[hsl(var(--brand-muted))] text-base max-w-md mx-auto">
              Elige la clase que más te llame, elige tu fecha y cuéntanos un poco sobre ti. Te
              confirmaremos tu lugar a la brevedad.
            </p>
          </div>
        </FadeIn>

        <FadeIn direction="up" delay={0.1}>
          <div className="bg-white/60 backdrop-blur-sm rounded-3xl shadow-sm border border-[hsl(var(--brand-accent)/0.2)] px-8 py-10">
            {success ? (
              <div className="text-center py-10">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-[hsl(var(--brand-primary)/0.15)] mb-5">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="w-8 h-8 text-[hsl(var(--brand-primary))]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </div>
                <h3 className="font-display text-2xl text-[hsl(var(--brand-fg))] mb-2">
                  ¡Reserva recibida!
                </h3>
                <p className="font-sans text-[hsl(var(--brand-muted))] text-sm max-w-xs mx-auto">
                  Gracias por escribirnos. Te confirmaremos tu lugar muy pronto. ¡Te esperamos!
                </p>
                <button
                  type="button"
                  onClick={() => setSuccess(false)}
                  className="mt-6 font-sans text-sm text-[hsl(var(--brand-primary))] underline underline-offset-4 hover:opacity-70 transition-opacity"
                >
                  Hacer otra reserva
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-5">
                {/* Clase */}
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="clase"
                    className="font-sans text-xs font-medium uppercase tracking-wide text-[hsl(var(--brand-muted))]"
                  >
                    Clase
                  </label>
                  <select
                    id="clase"
                    name="clase"
                    value={form.clase}
                    onChange={handleChange}
                    required
                    className={cn(inputBase, 'cursor-pointer')}
                  >
                    {clases.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Fecha y Hora */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="fecha"
                      className="font-sans text-xs font-medium uppercase tracking-wide text-[hsl(var(--brand-muted))]"
                    >
                      Fecha
                    </label>
                    <input
                      id="fecha"
                      type="date"
                      name="fecha"
                      value={form.fecha}
                      onChange={handleChange}
                      required
                      min={new Date().toISOString().split('T')[0]}
                      className={inputBase}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="hora"
                      className="font-sans text-xs font-medium uppercase tracking-wide text-[hsl(var(--brand-muted))]"
                    >
                      Hora
                    </label>
                    <input
                      id="hora"
                      type="time"
                      name="hora"
                      value={form.hora}
                      onChange={handleChange}
                      required
                      className={inputBase}
                    />
                  </div>
                </div>

                {/* Nombre */}
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="nombre"
                    className="font-sans text-xs font-medium uppercase tracking-wide text-[hsl(var(--brand-muted))]"
                  >
                    Nombre completo
                  </label>
                  <input
                    id="nombre"
                    type="text"
                    name="nombre"
                    value={form.nombre}
                    onChange={handleChange}
                    required
                    placeholder="Tu nombre"
                    maxLength={120}
                    className={inputBase}
                  />
                </div>

                {/* Correo y Teléfono */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="correo"
                      className="font-sans text-xs font-medium uppercase tracking-wide text-[hsl(var(--brand-muted))]"
                    >
                      Correo electrónico
                    </label>
                    <input
                      id="correo"
                      type="email"
                      name="correo"
                      value={form.correo}
                      onChange={handleChange}
                      required
                      className={inputBase}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="telefono"
                      className="font-sans text-xs font-medium uppercase tracking-wide text-[hsl(var(--brand-muted))]"
                    >
                      Teléfono
                    </label>
                    <input
                      id="telefono"
                      type="tel"
                      name="telefono"
                      value={form.telefono}
                      onChange={handleChange}
                      className={inputBase}
                    />
                  </div>
                </div>

                {/* Notas */}
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="notas"
                    className="font-sans text-xs font-medium uppercase tracking-wide text-[hsl(var(--brand-muted))]"
                  >
                    Notas o preguntas{' '}
                    <span className="normal-case font-normal">(opcional)</span>
                  </label>
                  <textarea
                    id="notas"
                    name="notas"
                    value={form.notas}
                    onChange={handleChange}
                    rows={3}
                    placeholder="Cuéntanos si tienes alguna lesión, embarazo u otra cosa que debamos saber."
                    maxLength={1000}
                    className={cn(inputBase, 'resize-none')}
                  />
                </div>

                {/* Error */}
                {errorMsg && (
                  <p
                    role="alert"
                    className="font-sans text-sm text-destructive bg-destructive/10 rounded-xl px-4 py-3"
                  >
                    {errorMsg}
                  </p>
                )}

                {/* Submit */}
                <Button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-[hsl(var(--brand-primary))] text-[hsl(var(--brand-on-primary))] font-sans font-medium py-3.5 text-sm hover:opacity-90 active:opacity-80 transition-opacity disabled:opacity-50"
                >
                  {loading ? 'Enviando…' : 'Reservar mi lugar'}
                </Button>
              </form>
            )}
          </div>
        </FadeIn>
      </div>
    </section>
  );
}