import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { startChargeCheckout } from '@/services/data/supabaseData';

const t = {
  pay: { en: 'Pay', es: 'Pagar' },
  opening: { en: 'Opening…', es: 'Abriendo…' },
  notConfigured: { en: 'Payments are not set up yet. Please contact us.', es: 'Los pagos todavía no están configurados. Escríbenos.' },
  error: { en: 'Could not open the payment. Try again.', es: 'No se pudo abrir el pago. Intenta de nuevo.' },
};

/**
 * «Pagar» de un cobro del CRM: pide al servidor la sesión de Stripe (el monto sale de la base) y manda al cliente a la página segura
 * de pago. Al terminar, Stripe lo regresa a /finance y el pago queda marcado por el aviso del servidor, no por esta pantalla.
 */
export function PayChargeButton({ paymentId, lang }: { paymentId: string; lang: 'en' | 'es' }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (busy) return;
    setBusy(true);
    const r = await startChargeCheckout(paymentId);
    if (r.ok) { window.location.assign(r.url); return; }          // se queda «Abriendo…» mientras el navegador cambia de página
    setBusy(false);
    toast.error(r.error === 'NOT_CONFIGURED' ? t.notConfigured[lang] : r.error === 'NETWORK' || r.error === 'STRIPE_ERROR' ? t.error[lang] : r.message);
  };
  return <Button size="sm" onClick={go} disabled={busy}>{busy ? t.opening[lang] : t.pay[lang]}</Button>;
}
