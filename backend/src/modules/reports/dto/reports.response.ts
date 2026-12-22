import { ApiProperty } from '@nestjs/swagger';

const CONTENT_STATES = ['ready', 'pending', 'missing', 'not_required'] as const;
const PACK_STATUSES = ['queued', 'generating', 'ready', 'failed', 'superseded'] as const;
const GATE_STATES = ['paid', 'covered', 'not_required', 'payment_required', 'pending_payment', 'agreement_required', 'blocked'] as const;

export class PackCoverView {
  @ApiProperty({ example: 'SL-1048' }) jobNumber!: string;
  @ApiProperty({ example: 'Linden Road solar' }) jobName!: string;
  @ApiProperty({ example: '18 Linden Road, Brighton VIC 3186' }) siteAddress!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Leo Chen' }) leadInstallerName!: string | null;
  @ApiProperty({ example: '11 kW PV + 30 kWh storage' }) systemLabel!: string;
  @ApiProperty({ type: String, nullable: true }) dcKw!: string | null;
  @ApiProperty({ type: String, nullable: true }) usableKwh!: string | null;
  @ApiProperty({ example: 29 }) serialsAccepted!: number;
  @ApiProperty({ example: 29 }) serialsRequired!: number;
  @ApiProperty({ enum: ['reviewed', 'pending', 'missing', 'not_required'] }) signaturesDocsStatus!: string;
  @ApiProperty({ type: Number, nullable: true, example: 219, description: 'Null when no verified estimate applies (shown as "Estimate unavailable").' })
  indicativeStcs!: number | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) coverAssetId!: string | null;
}

export class ReportContentItemView {
  @ApiProperty({ enum: ['customer_site_team', 'evidence_serials', 'declarations', 'documents', 'estimate'] }) key!: string;
  @ApiProperty({ example: 'Signed declarations' }) title!: string;
  @ApiProperty({ example: 'Four signers' }) subtitle!: string;
  @ApiProperty({ enum: CONTENT_STATES }) state!: string;
  @ApiProperty({ example: '/jobs/0f0c…/signatures', description: 'Workspace route the item opens.' }) target!: string;
}

export class ReportSectionView {
  @ApiProperty({ example: '01' }) no!: string;
  @ApiProperty({ example: 'Installation overview' }) title!: string;
  @ApiProperty({ example: 'Site and client' }) subtitle!: string;
  @ApiProperty({ example: '/jobs/0f0c…', description: 'Live workspace route (the PDF holds the frozen content).' }) target!: string;
}

export class PackSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 2, description: 'Pack version ("Evidence pack • v2"): the approved job revision.' }) version!: number;
  @ApiProperty({ example: 2 }) jobVersion!: number;
  @ApiProperty({ enum: PACK_STATUSES }) status!: string;
  @ApiProperty() requestedAt!: string;
  @ApiProperty({ type: String, nullable: true }) generatedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) failedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'IMAGE_UNAVAILABLE' }) errorCode!: string | null;
  @ApiProperty({ type: String, nullable: true }) error!: string | null;
  @ApiProperty() attempts!: number;
  @ApiProperty({ description: 'Automatic attempts before the pack shows "Generation failed" (reports.generationMaxAttempts).' }) maxAttempts!: number;
  @ApiProperty({ type: String, nullable: true }) supersededAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) supersededReason!: string | null;
  @ApiProperty({ description: 'False once a material edit changed the job or a newer pack replaced this one (T11).' }) isLatest!: boolean;
  @ApiProperty() downloadCount!: number;
  @ApiProperty({ type: Number, nullable: true }) byteSize!: number | null;
  @ApiProperty({ type: Number, nullable: true }) pageCount!: number | null;
  @ApiProperty({ type: String, nullable: true }) sha256!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) billingEventId!: string | null;
}

export class ReportBlocker {
  @ApiProperty({ example: 'estimate_unavailable' }) code!: string;
  @ApiProperty() message!: string;
}

export class ReportPaymentRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'TX-3519' }) reference!: string;
  @ApiProperty({ example: 8760 }) amountCents!: number;
  @ApiProperty({ example: 'AUD' }) currency!: string;
  @ApiProperty({ example: 'hosted' }) method!: string;
  @ApiProperty({ example: 'succeeded' }) status!: string;
  @ApiProperty({ type: String, nullable: true }) verifiedAt!: string | null;
}

/** C19 dark panel: fee quote and export state. Money in integer cents (AUD), before any separate tax. */
export class ReportFeeView {
  @ApiProperty({ enum: GATE_STATES }) state!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) billingEventId!: string | null;
  @ApiProperty({ type: String, nullable: true, enum: ['export', 'delta'] }) kind!: string | null;
  @ApiProperty() pvUnits!: number;
  @ApiProperty() batteryUnits!: number;
  @ApiProperty() totalUnits!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'From the active plan version (or the accepted quote); null when no published rate.' }) pvRateCents!: number | null;
  @ApiProperty({ type: Number, nullable: true }) batteryRateCents!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'units × rates, before any separate tax; null when it cannot be priced.' }) amountCents!: number | null;
  @ApiProperty({ example: 'AUD' }) currency!: string;
  @ApiProperty({ type: String, nullable: true }) planName!: string | null;
  @ApiProperty() creditsAvailable!: number;
  @ApiProperty({ description: 'Prepaid units that would be used ("{n} prepaid units will be used").' }) prepaidUnitsToUse!: number;
  @ApiProperty({ description: 'Reduced units credited after agreement (BRD-p12-20).' }) creditUnits!: number;
  @ApiProperty({ description: 'No verified estimate: charging is blocked (BRD p11, T09).' }) estimateUnavailable!: boolean;
  @ApiProperty({ type: String, nullable: true }) estimateMessage!: string | null;
  @ApiProperty({ type: [ReportBlocker] }) blockers!: ReportBlocker[];
  @ApiProperty({ type: String, nullable: true, example: '/billing/checkout/0f0c…' }) checkoutPath!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) pendingPaymentId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) invoiceId!: string | null;
  @ApiProperty({ type: ReportPaymentRef, nullable: true }) payment!: ReportPaymentRef | null;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'uuid',
    description: 'C19 "Payment unsuccessful": the latest attempt of this unpaid export failed, expired or was cancelled (C36 at /billing/payments/:id).',
  })
  failedPaymentId!: string | null;
}

export class ReportOpenItem {
  @ApiProperty() code!: string;
  @ApiProperty() label!: string;
  @ApiProperty() count!: number;
}

export class ReportReadinessView {
  @ApiProperty({ enum: ['ready', 'blocked'] }) overall!: string;
  @ApiProperty() openItemCount!: number;
  @ApiProperty({ type: [ReportOpenItem] }) openItems!: ReportOpenItem[];
  @ApiProperty({ description: 'The job is in review (or submitted/correction) and every gate passes: "Approve report" shows.' }) canApprove!: boolean;
}

export class ReportJobRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ example: 'PVB' }) jobType!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ description: 'Current material revision.' }) revision!: number;
  @ApiProperty({ type: Number, nullable: true }) approvedRevision!: number | null;
  @ApiProperty({ description: 'expectedVersion for POST /jobs/:id/reviews.' }) rowVersion!: number;
  @ApiProperty({ type: String, nullable: true }) installationDate!: string | null;
  @ApiProperty({ example: 'Australia/Melbourne' }) timezone!: string;
  @ApiProperty({ type: String, nullable: true }) exportedAt!: string | null;
}

export class ReportPackPreview {
  @ApiProperty({ description: 'Revision the preview describes.' }) revision!: number;
  @ApiProperty({ enum: ['draft', 'approved', 'exported'] }) state!: string;
  @ApiProperty({ type: PackCoverView }) cover!: PackCoverView;
  @ApiProperty({ type: String, nullable: true, description: 'Signed preview URL of the cover photo (logged in file_access_log).' }) coverUrl!: string | null;
}

/** GET /jobs/:jobId/report (C19, UI-JW-10). */
export class JobReportView {
  @ApiProperty({ type: ReportJobRef }) job!: ReportJobRef;
  @ApiProperty({ type: ReportPackPreview }) pack!: ReportPackPreview;
  @ApiProperty({ type: [ReportContentItemView] }) contents!: ReportContentItemView[];
  @ApiProperty({ type: ReportReadinessView }) readiness!: ReportReadinessView;
  @ApiProperty({ type: ReportFeeView }) fee!: ReportFeeView;
  @ApiProperty({ type: PackSummary, nullable: true, description: 'Pack of the approved revision, if any.' }) current!: PackSummary | null;
  @ApiProperty({ type: [PackSummary], description: 'Every evidence pack of the job, newest first ("Previous exports").' }) exports!: PackSummary[];
}

export class PackBillingRef {
  @ApiProperty({ enum: ['settled', 'locked'] }) state!: string;
  @ApiProperty({ type: String, nullable: true }) eventStatus!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) billingEventId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) invoiceId!: string | null;
  @ApiProperty({ type: String, nullable: true }) checkoutPath!: string | null;
}

/** GET /jobs/:jobId/reports/:version (C48). */
export class PackDetailView extends PackSummary {
  @ApiProperty({ type: ReportJobRef }) job!: ReportJobRef;
  @ApiProperty({ type: PackCoverView, nullable: true }) cover!: PackCoverView | null;
  @ApiProperty({ type: String, nullable: true }) coverUrl!: string | null;
  @ApiProperty({ type: [ReportSectionView] }) sections!: ReportSectionView[];
  @ApiProperty({ type: [ReportContentItemView] }) contents!: ReportContentItemView[];
  @ApiProperty({ type: String, nullable: true }) approvedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) approvedAt!: string | null;
  @ApiProperty({ description: 'Latest job revision (v{latest} in "A newer version exists").' }) latestVersion!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'Version of the newest evidence pack, when one exists.' }) latestPackVersion!: number | null;
  @ApiProperty({ type: PackBillingRef }) billing!: PackBillingRef;
  @ApiProperty({ description: 'Ready (or superseded) and paid: "Download pack" is enabled.' }) downloadable!: boolean;
}

export class PackSignedUrl {
  @ApiProperty() url!: string;
  @ApiProperty() expiresAt!: string;
  @ApiProperty({ example: 'SL-1048-evidence-pack-v2.pdf' }) fileName!: string;
}

export class PackPreviewUrl extends PackSignedUrl {
  @ApiProperty({ format: 'uuid' }) reportId!: string;
  @ApiProperty({ description: 'Draft preview number.' }) version!: number;
  @ApiProperty({ example: 'DRAFT' }) watermark!: string;
  @ApiProperty({ description: 'True when an identical preview (same frozen inputs) was reused.' }) reused!: boolean;
}

export class PackGenerationAccepted {
  @ApiProperty({ format: 'uuid' }) reportId!: string;
  @ApiProperty() version!: number;
  @ApiProperty({ enum: PACK_STATUSES }) status!: string;
}

export class ExportGateBlocker {
  @ApiProperty() code!: string;
  @ApiProperty() message!: string;
}

/** POST /jobs/:jobId/billing-events (the billing module's ExportGate). */
export class ReportExportGate {
  @ApiProperty({ enum: GATE_STATES }) state!: string;
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty({ type: Number, nullable: true }) jobVersion!: number | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) billingEventId!: string | null;
  @ApiProperty({ type: String, nullable: true, enum: ['export', 'delta'] }) kind!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) paidPaymentId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) pendingPaymentId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) invoiceId!: string | null;
  @ApiProperty({ type: String, nullable: true }) checkoutPath!: string | null;
  @ApiProperty({ type: [ExportGateBlocker] }) blockers!: ExportGateBlocker[];
}
