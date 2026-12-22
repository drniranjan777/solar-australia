import { Link, useParams } from 'react-router';
import { ArrowLeft, Download, Send } from 'lucide-react';
import { isApiError, openSignedUrl } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  Button,
  ButtonLink,
  ErrorState,
  errorStatus,
  formatAbn,
  formatDate,
  formatTime,
  KeyValue,
  KeyValueList,
  Logo,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  SkeletonText,
  Table,
  Tooltip,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { usePageTitle } from '../../app/layout/pageTitle';
import { useInvoice, useInvoiceDownload, useResendReceipt, type InvoiceDetail } from './api';
import { aud, DeliveryPill, InvoiceStatusPill, METHOD_LABELS } from './labels';

type Line = InvoiceDetail['lines'][number] | { lineNo: number; component: 'refund'; description: string; units: number | null; unitPriceCents: null; amountCents: number };

/**
 * C35 Invoice (company-admin-3; BRD p4 invoice download, p5/p11 tax shown separately once agreed,
 * p12 receipts and refunds): an immutable platform service receipt with PDF download and resend.
 */
export default function InvoicePage() {
  const { invoiceId = '' } = useParams();
  const invoice = useInvoice(invoiceId);
  const canDownload = useCan('billing.invoices');
  const download = useInvoiceDownload(invoiceId);
  const resend = useResendReceipt(invoiceId);
  const toast = useToast();
  usePageTitle(invoice.data ? `Invoice ${invoice.data.number}` : undefined);

  if (invoice.isPending) {
    return (
      <Page>
        <PageHeading title="Invoice" />
        <SkeletonText lines={8} />
      </Page>
    );
  }
  if (invoice.isError) {
    return (
      <Page>
        <PageHeading title="Invoice" back={{ to: '/billing', label: 'All invoices' }} />
        {errorStatus(invoice.error) === 404 ? <NotFoundState backTo="/billing" backLabel="Back to billing" /> : <ErrorState error={invoice.error} thing="the invoice" onRetry={() => void invoice.refetch()} />}
      </Page>
    );
  }
  const inv = invoice.data;
  const tz = inv.timezone;
  const purchase = inv.kind === 'credit_purchase';
  const pdfReady = inv.pdfStatus === 'ready';

  const downloadPdf = () =>
    download.mutate(undefined, {
      onSuccess: ({ url }) => openSignedUrl(url),
      onError: (e) => toast.error(isApiError(e) ? e.message : 'The download failed. Try again.'),
    });
  const resendReceipt = () =>
    resend.mutate(undefined, {
      onSuccess: ({ recipient }) => toast.success(`Receipt sent to ${recipient}`),
      onError: (e) => toast.error(isApiError(e) ? e.message : 'The receipt couldn’t be resent. Try again.'),
    });

  const lines: Line[] = [
    ...inv.lines,
    ...inv.refunds.map((r, i) => ({ lineNo: 1000 + i, component: 'refund' as const, description: `Refund • ${r.reference}`, units: r.units ? -r.units : null, unitPriceCents: null, amountCents: -r.amountCents })),
  ];
  const columns: TableColumn<Line>[] = [
    { id: 'description', header: 'Description', cell: (l) => l.description },
    { id: 'units', header: 'Units', align: 'right', cell: (l) => (l.units === null ? '—' : l.units.toLocaleString('en-AU')) },
    { id: 'rate', header: 'Rate', align: 'right', cell: (l) => (l.unitPriceCents === null ? '—' : aud(l.unitPriceCents)) },
    { id: 'amount', header: 'Amount', align: 'right', cell: (l) => aud(l.amountCents) },
  ];
  const showTax = inv.taxPolicy === 'gst_exclusive' || inv.taxPolicy === 'gst_inclusive';

  return (
    <Page>
      <PageHeading
        title={`Invoice ${inv.number}`}
        description={[inv.billedToName, 'Platform service charge', purchase ? 'Prepaid credits' : 'Receipt'].join(' / ')}
        actions={
          <>
            <ButtonLink to="/billing" icon={ArrowLeft}>
              All invoices
            </ButtonLink>
            {canDownload ? (
              pdfReady ? (
                <Button icon={Download} onClick={downloadPdf} pending={download.isPending}>
                  Download PDF
                </Button>
              ) : (
                <Tooltip content="Preparing PDF…">
                  <Button icon={Download} aria-disabled="true" onClick={(e) => e.preventDefault()}>
                    Download PDF
                  </Button>
                </Tooltip>
              )
            ) : null}
          </>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Panel>
          <div className="stack gap-4">
            <div className="between">
              <Logo />
              <InvoiceStatusPill status={inv.status} />
            </div>
            <h2>Payment receipt</h2>
            <KeyValueList>
              <KeyValue label="Billed to" value={inv.billedToAbn ? `${inv.billedToName} • ABN ${formatAbn(inv.billedToAbn)}` : inv.billedToName} />
              <KeyValue label="Issue date" value={formatDate(inv.issueDate)} />
              <KeyValue label="Payment" value={inv.payment ? (inv.payment.method === 'credits' ? 'Prepaid credits' : `${inv.payment.reference} • ${METHOD_LABELS[inv.payment.method] ?? inv.payment.method}`) : '—'} />
              {purchase ? (
                <KeyValue label="Purchase" value={inv.creditPurchase?.number ?? '—'} />
              ) : (
                <KeyValue label="Job" value={inv.job ? <Link to={`/jobs/${inv.job.id}`}>{inv.job.number}</Link> : '—'} />
              )}
              <KeyValue label="Issued by" value={inv.issuerAbn ? `${inv.issuerName} • ABN ${formatAbn(inv.issuerAbn)}` : inv.issuerName} />
            </KeyValueList>
            <Table caption="Invoice lines" columns={columns} rows={lines} getRowId={(l) => String(l.lineNo)} size="small" />
            <KeyValueList>
              <KeyValue label="Subtotal" value={aud(inv.subtotalCents)} />
              {showTax ? <KeyValue label={inv.taxPolicy === 'gst_inclusive' ? 'Includes GST' : 'GST'} value={aud(inv.taxCents)} /> : null}
              <KeyValue label="Total" value={aud(inv.totalCents)} />
              {inv.refundedCents > 0 ? (
                <>
                  <KeyValue label="Refunded" value={aud(inv.refundedCents)} />
                  <KeyValue label="Net received" value={aud(inv.amountReceivedCents - inv.refundedCents)} />
                </>
              ) : null}
            </KeyValueList>
            <div className="between">
              <h2>Amount received</h2>
              <p className="big">{aud(inv.amountReceivedCents)}</p>
            </div>
            <p className="text-caption text-muted">{showTax ? inv.taxPolicyLabel : 'Tax fields depend on the agreed billing policy.'}</p>
            {inv.issuerFooter ? <p className="text-caption text-muted">{inv.issuerFooter}</p> : null}
          </div>
        </Panel>
        <Panel title="Receipt delivery">
          <KeyValueList>
            <KeyValue label="Recipient" value={inv.delivery?.recipient ?? '—'} />
            <KeyValue label="Channel" value={inv.delivery ? (inv.delivery.channel === 'email' ? 'Email' : inv.delivery.channel) : '—'} />
            <KeyValue
              label="Sent"
              value={
                inv.delivery ? (
                  inv.delivery.status === 'failed' || inv.delivery.status === 'queued' || !inv.delivery.sentAt ? (
                    <span className="stack gap-1">
                      <DeliveryPill status={inv.delivery.status} />
                      {inv.delivery.failureReason ? <small>{inv.delivery.failureReason}</small> : null}
                    </span>
                  ) : (
                    formatTime(inv.delivery.sentAt, tz, { zone: true })
                  )
                ) : (
                  '—'
                )
              }
            />
            <KeyValue label="Balance" value={aud(inv.balanceCents)} />
          </KeyValueList>
          {canDownload ? (
            <Button className="mt-3" variant="link" icon={Send} onClick={resendReceipt} pending={resend.isPending}>
              Resend receipt
            </Button>
          ) : null}
        </Panel>
      </div>
    </Page>
  );
}
