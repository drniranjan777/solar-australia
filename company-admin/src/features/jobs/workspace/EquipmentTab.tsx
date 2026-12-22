import { useParams } from 'react-router';
import { Calculator, Pencil } from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import { useRouteExists } from './useRouteExists';
import { ButtonLink, EmptyState, ErrorState, formatDate, KeyValue, KeyValueList, Panel, Pill, SkeletonText, StatusPill, Table } from '@solara/ui';
import { useJob, useJobEquipment } from '../api';
import { capacity, CATEGORY_LABELS, stepPath } from '../labels';

/** C11 Equipment (`/jobs/:jobId/equipment`): installed equipment as recorded on the job, with listing checks. */
export default function EquipmentTab() {
  const { jobId = '' } = useParams();
  const job = useJob(jobId);
  const equipment = useJobEquipment(jobId);
  const exists = useRouteExists();
  const canEstimate = useCan('estimates.read');

  if (equipment.isError) return <ErrorState error={equipment.error} thing="equipment" onRetry={() => void equipment.refetch()} />;
  if (equipment.isPending || !job.data) return <SkeletonText lines={8} />;
  const data = equipment.data;
  const editable = job.data.allowedActions.edit?.allowed && job.data.status !== 'cancelled';

  return (
    <div className="stack">
      <Panel
        title="Equipment"
        description="Records are copied from the catalogue when added, so later catalogue changes don’t alter this job."
        flush
        actions={
          editable ? (
            <ButtonLink to={stepPath(jobId, 'equipment')} icon={Pencil}>
              Change equipment
            </ButtonLink>
          ) : null
        }
      >
        {data.lines.length === 0 ? (
          <EmptyState compact title="No equipment yet" description="Equipment is added on the job’s equipment step." />
        ) : (
          <Table
            caption="Equipment"
            rows={data.lines}
            getRowId={(l) => l.id}
            columns={[
              { id: 'category', header: 'Type', cell: (l) => CATEGORY_LABELS[l.category]?.replace(/s$/, '') ?? l.category },
              {
                id: 'product',
                header: 'Product',
                cell: (l) => (
                  <div className="stack gap-0.5">
                    <span className="font-semibold">
                      {l.snapshot.brand} {l.snapshot.model} {l.snapshot.variant}
                    </span>
                    <span className="text-caption text-muted">
                      {l.snapshot.manufacturer}
                      {l.snapshot.listingId ? ` • Listing ${l.snapshot.listingId}` : ''}
                      {l.snapshot.expiresOn ? ` • Listed until ${formatDate(l.snapshot.expiresOn)}` : ''}
                    </span>
                  </div>
                ),
              },
              { id: 'rating', header: 'Rating', cell: (l) => l.unitRatingLabel },
              { id: 'qty', header: 'Quantity', align: 'right', cell: (l) => <span className="num">{l.quantity}</span> },
              { id: 'total', header: 'Total', cell: (l) => l.totalLabel },
              {
                id: 'check',
                header: 'Listing check',
                cell: (l) =>
                  l.verificationStatus === 'verified' ? (
                    <Pill tone="g">Listed on the installation date</Pill>
                  ) : (
                    <StatusPill domain="equipmentVerification" value={l.verificationStatus} />
                  ),
              },
            ]}
          />
        )}
      </Panel>
      <Panel
        title="Totals"
        actions={
          canEstimate && exists(`/jobs/${jobId}/estimate`) ? (
            <ButtonLink to={`/jobs/${jobId}/estimate`} icon={Calculator}>
              Indicative STC estimate
            </ButtonLink>
          ) : null
        }
      >
        <KeyValueList>
          <KeyValue label="Solar (DC)" value={capacity(data.totals.dcKw, data.totals.panelCount) ?? 'No panels'} />
          <KeyValue label="Inverter (AC)" value={capacity(data.totals.acKw, data.totals.inverterCount) ?? 'No inverter'} />
          <KeyValue label="DC to AC ratio" value={data.totals.dcAcRatio ?? 'Not available'} />
          <KeyValue label="Panels" value={String(data.totals.panelCount)} />
          {data.totals.batteryModuleCount > 0 ? (
            <>
              <KeyValue label="Battery (usable)" value={capacity(data.totals.batteryUsableKwh, data.totals.batteryModuleCount, 'kWh')} />
              <KeyValue label="Battery (nominal)" value={capacity(data.totals.batteryNominalKwh, data.totals.batteryModuleCount, 'kWh')} />
            </>
          ) : null}
        </KeyValueList>
      </Panel>
    </div>
  );
}
