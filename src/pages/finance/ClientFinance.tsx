import { useCachedState, hasCached } from '@/utils/dataCache';
import { tr } from '@/utils/tr';
import { useState, useEffect } from 'react';
import { DollarSign, CheckCircle, Clock, Receipt } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import EmptyState from '@/components/EmptyState';
import { useLanguage } from '@/contexts/LanguageContext';
import { getCharges, getMyGroups, getProofs, ensurePlanCharges, deleteTransferProof, type ChargeRow, type TransferProof } from '@/services/data/supabaseData';
import { PayChargeButton } from '@/components/crm/PayChargeButton';
import { SupabaseService } from '@/services/SupabaseService';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import type { Payment } from '@/types';
import LoadingSquares from '../../components/brand/LoadingSquares';

type PaymentWithProject = Payment & { projects: { title: string } | null; user_id?: string | null };

const labels = {
  title: { en: 'My Finances', es: 'Mis Finanzas' },
  subtitle: { en: 'View your billing history and payment status.', es: 'Consulta tu historial de facturación y estado de pagos.' },
  colInvoice: { en: 'Invoice #', es: 'Factura #' },
  colProject: { en: 'Project', es: 'Proyecto' },
  colAmount: { en: 'Amount', es: 'Monto' },
  colStatus: { en: 'Status', es: 'Estado' },
  colDueDate: { en: 'Due Date', es: 'Vencimiento' },
  colDescription: { en: 'Description', es: 'Descripción' },
  colActions: { en: 'Actions', es: 'Acciones' },
  kpiTotalBilled: { en: 'Total Billed', es: 'Total Facturado' },
  kpiPaid: { en: 'Paid', es: 'Pagado' },
  kpiPending: { en: 'Pending', es: 'Pendiente' },
  emptyTitle: { en: 'No payments yet', es: 'Sin pagos aún' },
  emptySubtitle: {
    en: 'No payment records found for your account.',
    es: 'No se encontraron registros de pago para tu cuenta.',
  },
  markAsPaid: { en: 'Mark as Paid', es: 'Marcar como Pagado' },
  thanks: { en: 'Thank you! Your payment is being confirmed — it can take a few seconds.', es: '¡Gracias! Estamos confirmando tu pago; puede tardar unos segundos.' },
  canceled: { en: 'The payment was canceled. You can pay whenever you want.', es: 'El pago se canceló. Puedes pagar cuando quieras.' },
};

const statusBadgeClass: Record<Payment['status'], string> = {
  paid: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20 hover:bg-emerald-500/20',
  pending: 'bg-amber-500/10 text-amber-500 border-amber-500/20 hover:bg-amber-500/20',
  overdue: 'bg-red-500/10 text-red-500 border-red-500/20 hover:bg-red-500/20',
};

// Todo lo que se cobra desde el CRM es en pesos (MXN).
const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(amount);

const STATUS_ES: Record<string, string> = { paid: 'Pagado', pending: 'Pendiente', overdue: 'Vencido', review: 'En revisión' };
const STATUS_EN: Record<string, string> = { paid: 'Paid', pending: 'Pending', overdue: 'Overdue', review: 'In review' };

const ClientFinance = () => {
  const { lang } = useLanguage();
  const [payments, setPayments] = useCachedState<PaymentWithProject[]>('clientfinance:payments', []);
  const [isLoading, setIsLoading] = useState(() => !hasCached('clientfinance:payments'));
  // Cobros del CRM que se pagan con tarjeta (Stripe): para ésos va «Pagar» en vez de «Marcar como pagado».
  const [crmCharges, setCrmCharges] = useCachedState<ChargeRow[]>('clientfinance:charges', []);
  const [proofs, setProofs] = useCachedState<TransferProof[]>('clientfinance:proofs', []);
  const [refreshKey, setRefreshKey] = useState(0);

  // Stripe regresa aquí con ?paid=1 (o ?canceled=1): se avisa y, si pagó, se vuelve a leer en unos segundos (el aviso del servidor tarda un poco).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('paid') === '1') {
      toast.success(labels.thanks[lang]);
      const id = setTimeout(() => setRefreshKey((k) => k + 1), 4000);
      return () => clearTimeout(id);
    }
    if (q.get('canceled') === '1') toast.message(labels.canceled[lang]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const supabase = SupabaseService.getInstance().client;
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setIsLoading(false); return; }

      // Los cobros del plan salen solos de la forma de pago ganada; se crean (una sola vez) al abrir esta pantalla.
      const mine = ((await getMyGroups()) ?? []).filter((g) => g.kind === 'project');
      await Promise.all(mine.map((g) => ensurePlanCharges(g.id)));

      const { data: projectData } = await supabase
        .from('projects')
        .select('id')
        .eq('client_profile_id', user.id);
      const projectIdsFromProjects = (projectData ?? []).map((p) => p.id);
      // Socio del cliente: también ve los cobros de esos deals (sin la migración 20240176 la lectura falla y queda []).
      const { data: partnerData } = await supabase.from('crm_deal_partners').select('deal_id').eq('profile_id', user.id);
      const partnerDeals = (partnerData ?? []).map((p) => p.deal_id);

      let query = supabase
        .from('payments')
        .select('*, projects(title)')
        .order('created_at', { ascending: false });

      const ors = [`recipient_profile_id.eq.${user.id}`];
      if (projectIdsFromProjects.length > 0) ors.push(`project_id.in.(${projectIdsFromProjects.join(',')})`);
      if (partnerDeals.length > 0) ors.push(`deal_id.in.(${partnerDeals.join(',')})`);
      query = ors.length > 1 ? query.or(ors.join(',')) : query.eq('recipient_profile_id', user.id);

      const { data: paymentData } = await query;

      const fetchedPayments = (paymentData ?? []) as PaymentWithProject[];
      setPayments(fetchedPayments);
      const charges = (await getCharges()) ?? [];
      setCrmCharges(charges);
      const lists = await Promise.all(mine.map((g) => getProofs(g.id)));
      setProofs(lists.flatMap((l) => l ?? []));
      setIsLoading(false);
    };
    load();
  }, [refreshKey]);

  const handleMarkAsPaid = async (payment: PaymentWithProject) => {
    const supabase = SupabaseService.getInstance().client;
    const { error } = await supabase
      .from('payments')
      .update({ status: 'paid' })
      .eq('id', payment.id);

    if (error) {
      toast.error(tr(lang, 'Failed to mark as paid'));
      return;
    }

    setPayments((prev) =>
      prev.map((p) => (p.id === payment.id ? { ...p, status: 'paid' as Payment['status'] } : p))
    );

    // Notify sender
    if (payment.user_id) {
      const supabase = SupabaseService.getInstance().client;
      await supabase.from('notifications').insert({
        user_id: payment.user_id,
        type: 'invoice_paid',
        title: 'Invoice paid',
        body: `Your invoice of ${formatCurrency(payment.amount)} has been marked as paid.`,
        read: false,
      });

      // Fire-and-forget an email to the sender if possible
      const projectId = payment.project_id;
      if (projectId) {
        try {
          const { data: senderProfile } = await supabase
            .from('profiles')
            .select('email')
            .eq('id', payment.user_id)
            .maybeSingle();

          if (senderProfile?.email) {
            const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
            fetch(`/api/email/${projectId}/send`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization },
              body: JSON.stringify({
                to: senderProfile.email,
                templateName: 'invoice_paid',
                variables: {
                  amount: formatCurrency(payment.amount),
                  project: payment.projects?.title ?? '',
                  invoice_number: payment.invoice_number ?? '',
                },
              }),
            }).catch(() => {});
          }
        } catch {
          // Ignore
        }
      }
    }

    toast.success(tr(lang, 'Marked as paid'));
  };

  // Las tarjetas suman EXACTAMENTE la lista de abajo (antes sumaban por «proyecto viejo» y los cobros del CRM salían en 0).
  const kpis = {
    totalBilled: payments.reduce((a, p) => a + Number(p.amount), 0),
    paid: payments.filter((p) => p.status === 'paid').reduce((a, p) => a + Number(p.amount), 0),
    pending: payments.filter((p) => p.status !== 'paid').reduce((a, p) => a + Number(p.amount), 0),
  };
  const chargeOf = (paymentId: string) => crmCharges.find((c) => c.payment_id === paymentId);
  const inReview = (paymentId: string) => { const c = chargeOf(paymentId); return !!c && c.status === 'pending' && proofs.some((p) => p.charge_id === c.id && p.status === 'en_revision'); };
  const removeProof = async (paymentId: string) => {
    const c = chargeOf(paymentId);
    const proof = c && proofs.find((p) => p.charge_id === c.id && p.status === 'en_revision');
    if (!proof) return;
    const msg = lang === 'es' ? '¿Quitar tu comprobante? Podrás subir otro.' : 'Remove your receipt? You can upload another one.';
    if (!(await wyrdConfirm({ message: msg, confirmLabel: lang === 'es' ? 'Quitar' : 'Remove', cancelLabel: lang === 'es' ? 'Cancelar' : 'Cancel', danger: true }))) return;
    if (!(await deleteTransferProof(proof.id))) return void toast.error(lang === 'es' ? 'No se pudo quitar. Quizá ya lo revisaron.' : 'Could not remove it. It may already be reviewed.');
    setRefreshKey((k) => k + 1);
  };
  const rejected = (paymentId: string) => { const c = chargeOf(paymentId); if (!c) return false; const last = proofs.find((p) => p.charge_id === c.id); return c.status === 'pending' && last?.status === 'rechazado'; };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold text-foreground">{labels.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-0.5">{labels.subtitle[lang]}</p>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 md:grid-cols-3 sm:grid-cols-1">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {labels.kpiTotalBilled[lang]}
            </CardTitle>
            <DollarSign className="h-4 w-4 text-neutral-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">
              {isLoading ? '—' : formatCurrency(kpis.totalBilled)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {labels.kpiPaid[lang]}
            </CardTitle>
            <CheckCircle className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">
              {isLoading ? '—' : formatCurrency(kpis.paid)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {labels.kpiPending[lang]}
            </CardTitle>
            <Clock className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">
              {isLoading ? '—' : formatCurrency(kpis.pending)}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Table */}
      <div className="rounded-xl bg-card border border-border overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <LoadingSquares size={32} />
          </div>
        ) : payments.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title={labels.emptyTitle}
            subtitle={labels.emptySubtitle}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{labels.colInvoice[lang]}</TableHead>
                <TableHead>{labels.colProject[lang]}</TableHead>
                <TableHead>{labels.colAmount[lang]}</TableHead>
                <TableHead>{labels.colStatus[lang]}</TableHead>
                <TableHead>{labels.colDueDate[lang]}</TableHead>
                <TableHead>{labels.colDescription[lang]}</TableHead>
                <TableHead>{labels.colActions[lang]}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((payment) => (
                <TableRow key={payment.id}>
                  <TableCell className="font-medium text-foreground">
                    {payment.invoice_number ?? '—'}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {payment.projects?.title ?? '—'}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {formatCurrency(payment.amount)}
                  </TableCell>
                  <TableCell>
                    <Badge variant="default" className={statusBadgeClass[payment.status]}>
                      {(lang === 'es' ? STATUS_ES : STATUS_EN)[inReview(payment.id) ? 'review' : payment.status] ?? payment.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {payment.due_date
                      ? new Date(payment.due_date).toLocaleDateString()
                      : '—'}
                  </TableCell>
                  <TableCell className="text-muted-foreground max-w-[200px]">
                    {payment.description
                      ? payment.description.length > 50
                        ? payment.description.slice(0, 50) + '…'
                        : payment.description
                      : '—'}
                  </TableCell>
                  <TableCell>
                    {chargeOf(payment.id) && payment.status !== 'paid' && !inReview(payment.id) && (
                      <div className="space-y-1">
                        <PayChargeButton paymentId={payment.id} lang={lang} charge={{ id: chargeOf(payment.id)!.id, group_id: chargeOf(payment.id)!.group_id, amount: chargeOf(payment.id)!.amount, concept: chargeOf(payment.id)!.concept }} onChanged={() => setRefreshKey((k) => k + 1)} />
                        {rejected(payment.id) && <p className="text-xs text-red-500">{lang === 'es' ? 'No pudimos confirmar tu comprobante. Sube uno nuevo.' : 'We could not confirm your receipt. Upload a new one.'}</p>}
                      </div>
                    )}
                    {inReview(payment.id) && (
                      <Button size="sm" variant="outline" onClick={() => removeProof(payment.id)}>{lang === 'es' ? 'Quitar comprobante' : 'Remove receipt'}</Button>
                    )}
                    {payment.status === 'pending' && !chargeOf(payment.id) && (
                      <button
                        onClick={() => handleMarkAsPaid(payment)}
                        className="px-2 py-1 text-xs font-medium rounded-md bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 border border-emerald-500/20 transition-colors"
                      >
                        {labels.markAsPaid[lang]}
                      </button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
};

export default ClientFinance;
