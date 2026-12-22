import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { ArrowLeft, LockKeyhole } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  KeyValue,
  KeyValueList,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Skeleton,
  StatusPill,
  formatCount,
  formatDate,
} from '@solara/ui';
import { useProduct, type CompanyProductDetail } from './api';
import { CATEGORY_LABELS, SOURCE_LABELS, trimNumber } from './labels';
import { ModelRequestModal } from './ModelRequestModal';

function value(v: string | number | null | undefined, unit = ''): string {
  if (v === null || v === undefined || v === '') return '—';
  return `${typeof v === 'string' ? trimNumber(v) : v.toLocaleString('en-AU')}${unit}`;
}

function ratingRows(p: CompanyProductDetail) {
  switch (p.category) {
    case 'panel':
      return <KeyValue label="Panel output (W)" value={value(p.panelW)} />;
    case 'inverter':
      return (
        <>
          <KeyValue label="Nominal AC output (kW)" value={value(p.nominalAcKw)} />
          <KeyValue label="MPPT" value={value(p.mpptCount)} />
          {p.permittedDcLoadingPct ? <KeyValue label="Maximum DC loading ratio" value={value(p.permittedDcLoadingPct, '%')} /> : null}
        </>
      );
    case 'battery':
      return (
        <>
          <KeyValue label="Nominal capacity (kWh)" value={value(p.nominalKwh)} />
          <KeyValue label="Usable capacity (kWh)" value={value(p.usableKwh)} />
          <KeyValue label="Modules" value={value(p.moduleCount)} />
          <KeyValue label="Supported configuration" value={p.supportedConfiguration ?? '—'} />
        </>
      );
    default:
      return null;
  }
}

/** UI-CA-05 Product details (`/catalogue/:productId`): read-only record with a correction request. */
export default function ProductPage() {
  const { productId = '' } = useParams();
  const [params] = useSearchParams();
  const validOn = params.get('validOn') ?? undefined;
  const query = useProduct(productId, validOn);
  const canRequest = useCan('catalogue.request');
  const [requesting, setRequesting] = useState(false);

  if (query.isPending) {
    return (
      <Page>
        <Skeleton height={48} />
        <Skeleton height={360} />
      </Page>
    );
  }
  if (query.isError) {
    if (isApiError(query.error) && (query.error.status === 404 || query.error.status === 400)) return <NotFoundState backTo="/catalogue" backLabel="Back to catalogue" />;
    return (
      <Page>
        <ErrorState error={query.error} thing="this product" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      </Page>
    );
  }
  const p = query.data;
  const category = CATEGORY_LABELS[p.category] ?? p.category;

  return (
    <Page>
      <PageHeading title="Product details" description={`${category} / ${p.model} / Catalogue record v${p.revisionNo}`} meta={<StatusPill domain="catalogue" value={p.status} />} />
      {p.selectability.reason ? (
        <Alert tone={p.selectability.selectable ? 'b' : 'y'} title={p.selectability.selectable ? 'Selectable on jobs' : 'Not selectable on jobs'} live="off">
          {`${p.selectability.reason} Checked for ${formatDate(p.validOn)}.`}
        </Alert>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Panel title="Identity and rating">
          <div className="stack">
            <KeyValueList className="grid gap-x-6 sm:grid-cols-2">
              <KeyValue label="Product type" value={category} />
              <KeyValue label="Manufacturer" value={p.manufacturer} />
              <KeyValue label="Brand" value={p.brand} />
              <KeyValue label="Series" value={p.series ?? '—'} />
              <KeyValue label="Model code" value={p.model} />
              <KeyValue label="Variant" value={p.variant || '—'} />
              {ratingRows(p)}
              <KeyValue label="Listing ID" value={p.listingId ?? '—'} />
              <KeyValue label="Approved on" value={formatDate(p.approvedOn)} />
              <KeyValue label="Expiry date" value={formatDate(p.expiresOn)} />
              <KeyValue label="Data source" value={p.source ? (SOURCE_LABELS[p.source] ?? p.source) : '—'} />
              <KeyValue label="Status" value={<StatusPill domain="catalogue" value={p.status} />} />
            </KeyValueList>
            <div>
              <ButtonLink to="/catalogue" icon={ArrowLeft}>
                Back to catalogue
              </ButtonLink>
            </div>
          </div>
        </Panel>
        <div className="stack">
          <Panel title="Revision history">
            <KeyValueList>
              <KeyValue label="Last verified" value={formatDate(p.lastVerifiedOn)} />
              <KeyValue label="Revision" value={String(p.revisionNo)} />
              <KeyValue label="Used on your jobs" value={formatCount(p.usedOnCompanyJobs, 'job')} />
            </KeyValueList>
          </Panel>
          <Alert
            tone="b"
            icon={LockKeyhole}
            title="Read-only record"
            live="off"
            actions={
              canRequest ? (
                <Button variant="link" onClick={() => setRequesting(true)}>
                  Request a correction
                </Button>
              ) : undefined
            }
          >
            Only the platform team can change catalogue records. Request a correction if something is wrong.
          </Alert>
        </div>
      </div>
      {canRequest ? <ModelRequestModal open={requesting} onClose={() => setRequesting(false)} product={p} /> : null}
    </Page>
  );
}
