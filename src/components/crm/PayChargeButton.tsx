import { useState } from 'react';
import { Checkbox } from '@/components/ui/Checkbox';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FilePicker } from '@/components/ui/FilePicker';
import { Skeleton } from '@/components/ui/Skeleton';
import { useCachedState } from '@/utils/dataCache';
import { getBankInfo, startChargeCheckout, uploadTransferProof, PROOF_MAX_BYTES, PROOF_TYPES, type BankInfo, type InvoiceData } from '@/services/data/supabaseData';

type Lang = 'en' | 'es';

const RFC_RE = /^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/;

const t = {
  pay: { en: 'Pay', es: 'Pagar' },
  opening: { en: 'Opening…', es: 'Abriendo…' },
  notConfigured: { en: 'Payments are not set up yet. Please contact us.', es: 'Los pagos todavía no están configurados. Escríbenos.' },
  error: { en: 'Could not open the payment. Try again.', es: 'No se pudo abrir el pago. Intenta de nuevo.' },
  how: { en: 'How do you want to pay?', es: '¿Cómo quieres pagar?' },
  online: { en: 'Online (card)', es: 'En línea (tarjeta)' },
  transfer: { en: 'Bank transfer', es: 'Transferencia' },
  back: { en: 'Back', es: 'Volver' },
  close: { en: 'Close', es: 'Cerrar' },
  amount: { en: 'Amount to transfer', es: 'Monto a transferir' },
  bank: { en: 'Bank', es: 'Banco' },
  holder: { en: 'Account holder', es: 'Titular' },
  account: { en: 'Account number', es: 'Número de cuenta' },
  card: { en: 'Card number', es: 'Número de tarjeta' },
  clabe: { en: 'CLABE', es: 'CLABE interbancaria' },
  concept: { en: 'Concept', es: 'Concepto' },
  steps: { en: 'Make the transfer, then attach a screenshot or receipt. We confirm it and your payment is marked as paid.', es: 'Haz la transferencia y adjunta una captura o comprobante. Lo confirmamos y tu pago queda como pagado.' },
  noBank: { en: 'Bank details are not available yet. Please contact us.', es: 'Los datos bancarios todavía no están disponibles. Escríbenos.' },
  attach: { en: 'Attach receipt', es: 'Adjuntar comprobante' },
  attaching: { en: 'Uploading', es: 'Subiendo' },
  attachHint: { en: 'PDF or image, up to 10 MB.', es: 'PDF o imagen, hasta 10 MB.' },
  badFile: { en: 'That file type or size is not allowed.', es: 'Ese tipo o tamaño de archivo no está permitido.' },
  sent: { en: 'Receipt sent. We will confirm your payment soon.', es: 'Comprobante enviado. Confirmaremos tu pago pronto.' },
  needInvoice: { en: 'I need an invoice', es: 'Requiero factura' },
  invoiceNote: { en: 'Fill in your tax details before attaching the receipt.', es: 'Llena tus datos fiscales antes de adjuntar el comprobante.' },
  invoiceBad: { en: 'Check your tax details: RFC, 5-digit postal code, email and all fields.', es: 'Revisa tus datos fiscales: RFC, código postal de 5 dígitos, correo y todos los campos.' },
  fRfc: { en: 'RFC', es: 'RFC' }, fRazon: { en: 'Legal name', es: 'Razón social' }, fCp: { en: 'Tax postal code', es: 'Código postal fiscal' },
  fReg: { en: 'Tax regime (e.g. 601)', es: 'Régimen fiscal (ej. 601)' }, fUso: { en: 'CFDI use (e.g. G03)', es: 'Uso de CFDI (ej. G03)' }, fMail: { en: 'Email for the invoice', es: 'Correo para la factura' },
  uploadFail: { en: 'Could not send the receipt. Try again.', es: 'No se pudo enviar el comprobante. Intenta de nuevo.' },
};

const money = (n: number, lang: Lang) => new Intl.NumberFormat(lang === 'es' ? 'es-MX' : 'en-US', { style: 'currency', currency: 'MXN' }).format(n);

export interface PayableCharge { id: string; group_id: string; amount: number; concept: string }

/**
 * «Pagar» de un cobro del CRM. Sin `charge`: va directo a la tarjeta (Stripe). Con `charge`: pregunta «¿En línea o transferencia?»;
 * la transferencia muestra los datos bancarios y deja adjuntar el comprobante (queda «en revisión» hasta que finanzas lo confirme).
 * Stripe regresa a /finance y el pago lo marca el aviso del servidor, no esta pantalla.
 */
export function PayChargeButton({ paymentId, lang, charge, onChanged }: { paymentId: string; lang: Lang; charge?: PayableCharge; onChanged?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'choose' | 'transfer'>('choose');
  const [bank, setBank] = useCachedState<BankInfo | null | undefined>('pay:bank', undefined);
  const [uploading, setUploading] = useState(false);
  const [wantInvoice, setWantInvoice] = useState(false);
  const [inv, setInv] = useState<InvoiceData>({ rfc: '', razon_social: '', cp: '', regimen: '', uso_cfdi: '', email: '' });

  const card = async () => {
    if (busy) return;
    setBusy(true);
    const r = await startChargeCheckout(paymentId);
    if (r.ok) { window.location.assign(r.url); return; }          // se queda «Abriendo…» mientras el navegador cambia de página
    setBusy(false);
    toast.error(r.error === 'NOT_CONFIGURED' ? t.notConfigured[lang] : r.error === 'NETWORK' || r.error === 'STRIPE_ERROR' ? t.error[lang] : r.message);
  };

  const openDialog = () => { setView('choose'); setWantInvoice(false); setOpen(true); };
  const goTransfer = () => { setView('transfer'); getBankInfo().then(setBank); };

  const attach = async (file: File | undefined) => {
    if (!file || !charge || uploading) return;
    if (!PROOF_TYPES.includes(file.type) || file.size > PROOF_MAX_BYTES) return void toast.error(t.badFile[lang]);
    const rfc = inv.rfc.trim().toUpperCase();
    const okInv = RFC_RE.test(rfc) && /^[0-9]{5}$/.test(inv.cp.trim()) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(inv.email.trim()) && [inv.razon_social, inv.regimen, inv.uso_cfdi].every((x) => x.trim());
    if (wantInvoice && !okInv) return void toast.error(t.invoiceBad[lang]);
    setUploading(true);
    const ok = wantInvoice ? await uploadTransferProof(charge.id, charge.group_id, file, { ...inv, rfc }) : await uploadTransferProof(charge.id, charge.group_id, file);
    setUploading(false);
    if (!ok) return void toast.error(t.uploadFail[lang]);
    toast.success(t.sent[lang]);
    setOpen(false);
    onChanged?.();
  };

  if (!charge) return <Button size="sm" onClick={card} loading={busy}>{busy ? t.opening[lang] : t.pay[lang]}</Button>;

  const rows: [string, string][] = bank ? ([[t.bank[lang], bank.bank], [t.holder[lang], bank.holder], [t.account[lang], bank.account], [t.card[lang], bank.card], [t.clabe[lang], bank.clabe]] as [string, string][]).filter(([, v]) => v) : [];

  return (
    <>
      <Button size="sm" onClick={openDialog}>{t.pay[lang]}</Button>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md" onClick={() => !uploading && setOpen(false)} />
          <div role="dialog" aria-label={t.how[lang]} className="nebu-modal relative w-full max-w-md bg-card border border-border shadow-2xl rounded-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <h2 className="text-lg font-semibold text-foreground">{view === 'choose' ? t.how[lang] : t.transfer[lang]}</h2>
              <button type="button" aria-label={t.close[lang]} onClick={() => !uploading && setOpen(false)} className="p-1 text-muted-foreground hover:text-foreground"><X size={16} /></button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-muted-foreground">{charge.concept} · <b className="text-foreground">{money(charge.amount, lang)}</b></p>
              {view === 'choose' ? (
                <div className="grid gap-2">
                  <Button onClick={card} loading={busy}>{busy ? t.opening[lang] : t.online[lang]}</Button>
                  <Button variant="outline" onClick={goTransfer} disabled={busy}>{t.transfer[lang]}</Button>
                </div>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">{t.steps[lang]}</p>
                  {bank === undefined ? <Skeleton lines={4} /> : rows.length === 0 ? <p className="text-sm text-muted-foreground">{t.noBank[lang]}</p> : (
                    <dl className="rounded-md border border-border bg-background p-3 space-y-1 text-sm">
                      <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{t.amount[lang]}</dt><dd className="font-semibold text-foreground">{money(charge.amount, lang)}</dd></div>
                      {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{k}</dt><dd className="text-foreground break-all text-right select-all">{v}</dd></div>)}
                      <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{t.concept[lang]}</dt><dd className="text-foreground text-right">{bank?.concept_hint || charge.concept}</dd></div>
                    </dl>
                  )}
                  <Checkbox checked={wantInvoice} onChange={(e) => setWantInvoice(e.target.checked)} className="text-foreground">{t.needInvoice[lang]}</Checkbox>
                  {wantInvoice && (
                    <div className="grid gap-2">
                      <p className="text-xs text-muted-foreground">{t.invoiceNote[lang]}</p>
                      {([['rfc', t.fRfc[lang], 13], ['razon_social', t.fRazon[lang], 200], ['cp', t.fCp[lang], 5], ['regimen', t.fReg[lang], 200], ['uso_cfdi', t.fUso[lang], 200], ['email', t.fMail[lang], 200]] as const).map(([k, label, max]) => (
                        <input key={k} aria-label={label} placeholder={label} maxLength={max} value={inv[k]} onChange={(e) => setInv((f) => ({ ...f, [k]: e.target.value }))} className="rounded-md border border-border bg-background px-3 py-1.5 text-sm" />
                      ))}
                    </div>
                  )}
                  <FilePicker label={t.attach[lang]} busyLabel={t.attaching[lang]} hint={t.attachHint[lang]} accept={PROOF_TYPES.join(',')} busy={uploading} onPick={(fs) => attach(fs[0])} />
                  <Button variant="outline" size="sm" onClick={() => setView('choose')} disabled={uploading}>{t.back[lang]}</Button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
