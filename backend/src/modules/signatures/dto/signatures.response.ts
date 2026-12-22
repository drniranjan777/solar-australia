import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { ORDER_EXCEPTION_STATUSES, SIGNATURE_REQUEST_CHANNELS, SIGNATURE_REQUEST_STATUSES, SIGNER_ROLES, SIGNING_DECLINE_REASONS } from '../../../database/schema';

export const SIGNATURE_DISPLAY_STATUSES = ['signed', 'awaiting', 'not_requested', 'expired', 'declined', 'invalidated', 'not_required', 'cancelled'] as const;

export class SignatureActionsResponse {
  @ApiProperty({ description: 'Professional: "Request signature" (not requested yet).' })
  canRequest!: boolean;

  @ApiProperty({ description: 'Professional: "Send reminder" (requested, not signed).' })
  canRemind!: boolean;

  @ApiProperty({ description: 'Customer: open C43 to send or resend a secure link.' })
  canSendLink!: boolean;

  @ApiProperty({ description: 'Customer: cancel the active link.' })
  canCancelLink!: boolean;

  @ApiProperty({ description: 'Customer: start in-person signing.' })
  canHandover!: boolean;
}

export class SignatureCardSignatureResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  signedAt!: string;

  @ApiProperty({ enum: ['in_app', 'in_person', 'email_link', 'sms_link'] })
  channel!: string;

  @ApiProperty()
  channelLabel!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Staff member who witnessed an in-person signature.' })
  witnessName!: string | null;

  @ApiProperty({ enum: ['valid', 'invalidated'] })
  status!: string;
}

/** One C16 card (one per signer; two installers give two installer cards). */
export class SignatureCardResponse {
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Null for a derived "Not required" card.' })
  requestId!: string | null;

  @ApiProperty({ enum: SIGNER_ROLES })
  role!: string;

  @ApiProperty({ example: 'Installer' })
  roleLabel!: string;

  @ApiProperty({ type: String, nullable: true })
  signerName!: string | null;

  @ApiProperty({ description: 'Customer card: signed by an approved representative.' })
  signerIsRepresentative!: boolean;

  @ApiProperty({ type: String, nullable: true, enum: SIGNATURE_REQUEST_STATUSES })
  status!: string | null;

  @ApiProperty({ enum: SIGNATURE_DISPLAY_STATUSES })
  displayStatus!: string;

  @ApiProperty({ type: String, nullable: true, enum: SIGNATURE_REQUEST_CHANNELS })
  channel!: string | null;

  @ApiProperty({ type: String, nullable: true })
  channelLabel!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  declarationId!: string | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Declaration version (job revision).' })
  declarationVersion!: number | null;

  @ApiProperty({ description: 'False when the platform has not published wording for this role (signing blocked).' })
  wordingConfigured!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  requestedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  sentAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  viewedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  signedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Customer link expiry.' })
  linkExpiresAt!: string | null;

  @ApiProperty({ description: 'A live link or handover exists.' })
  linkActive!: boolean;

  @ApiProperty({ type: String, nullable: true })
  sentToEmailMasked!: string | null;

  @ApiProperty({ type: String, nullable: true })
  sentToMobileMasked!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  declinedAt!: string | null;

  @ApiProperty({ type: String, nullable: true, enum: SIGNING_DECLINE_REASONS })
  declineReasonCode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  declineReasonLabel!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Customer comment from M39.' })
  declineReason!: string | null;

  @ApiProperty({ type: String, nullable: true, description: '"Not required" / "Re-sign required" / blocked reason.' })
  reason!: string | null;

  @ApiProperty()
  reminderCount!: number;

  @ApiProperty({ type: SignatureCardSignatureResponse, nullable: true })
  signature!: SignatureCardSignatureResponse | null;

  @ApiProperty({ description: 'Customer card locked until the professionals sign (or an exception is approved).' })
  locked!: boolean;

  @ApiProperty({ type: String, nullable: true })
  lockReason!: string | null;

  @ApiProperty({ type: SignatureActionsResponse })
  actions!: SignatureActionsResponse;
}

export class OrderExceptionResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ORDER_EXCEPTION_STATUSES })
  status!: string;

  @ApiProperty()
  reasonCode!: string;

  @ApiProperty()
  reasonLabel!: string;

  @ApiProperty()
  note!: string;

  @ApiProperty()
  requestedByName!: string;

  @ApiProperty({ format: 'uuid' })
  requestedBy!: string;

  @ApiProperty({ format: 'date-time' })
  requestedAt!: string;

  @ApiProperty({ type: String, nullable: true })
  decidedByName!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  decidedAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  decisionNote!: string | null;

  @ApiProperty({ description: 'The caller may approve or reject (permission, not the requester).' })
  canDecide!: boolean;

  @ApiProperty({ description: 'The caller requested it and it is still pending.' })
  canWithdraw!: boolean;

  @ApiProperty({ description: 'Approved and the caller may revoke it.' })
  canRevoke!: boolean;
}

export class ReasonOptionResponse {
  @ApiProperty()
  code!: string;

  @ApiProperty()
  label!: string;
}

export class WordingStatusResponse {
  @ApiProperty({ enum: SIGNER_ROLES })
  role!: string;

  @ApiProperty()
  roleLabel!: string;

  @ApiProperty()
  configured!: boolean;
}

/** C16 payload (`GET /jobs/:jobId/signatures`). */
export class JobSignaturesResponse {
  @ApiProperty({ format: 'uuid' })
  jobId!: string;

  @ApiProperty()
  jobNumber!: string;

  @ApiProperty()
  jobStatus!: string;

  @ApiProperty({ description: 'Company time zone for dates and times.' })
  timezone!: string;

  @ApiProperty({ description: 'False for draft and cancelled jobs (no signatures collected).' })
  active!: boolean;

  @ApiProperty({ type: String, nullable: true, description: 'Why signatures are not collected (draft / cancelled).' })
  inactiveReason!: string | null;

  @ApiProperty({ description: 'Current job revision (material version).' })
  jobVersion!: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Revision of the current declarations.' })
  declarationVersion!: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Latest superseded declaration revision ("Job details changed").' })
  supersededVersion!: number | null;

  @ApiProperty({ type: [SignatureCardResponse] })
  cards!: SignatureCardResponse[];

  @ApiProperty({ type: [WordingStatusResponse], description: 'Published wording per needed role; unconfigured roles cannot sign.' })
  wording!: WordingStatusResponse[];

  @ApiProperty()
  professionalComplete!: boolean;

  @ApiProperty({ type: [String], example: ['Designer', 'Electrician'] })
  waitingFor!: string[];

  @ApiProperty()
  customerUnlocked!: boolean;

  @ApiProperty({ type: String, nullable: true })
  lockReason!: string | null;

  @ApiProperty({ description: 'Every required declaration of the current revision is signed.' })
  allSigned!: boolean;

  @ApiProperty({ type: OrderExceptionResponse, nullable: true })
  exception!: OrderExceptionResponse | null;

  @ApiProperty({ type: [ReasonOptionResponse], description: 'Configured exception reasons (empty: exceptions not configured).' })
  exceptionReasons!: ReasonOptionResponse[];

  @ApiProperty({ description: 'The caller may request an exception now.' })
  canRequestException!: boolean;
}

export class DeclarationDetailResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: SIGNER_ROLES })
  role!: string;

  @ApiProperty()
  roleLabel!: string;

  @ApiProperty()
  versionNo!: number;

  @ApiProperty({ enum: ['current', 'superseded'] })
  status!: string;

  @ApiProperty()
  jobNumber!: string;

  @ApiProperty()
  wordingCode!: string;

  @ApiProperty()
  wordingVersion!: number;

  @ApiProperty()
  consentVersion!: number;

  @ApiProperty()
  declarationText!: string;

  @ApiProperty()
  consentText!: string;

  @ApiProperty({ description: 'SHA-256 of the frozen declaration snapshot.' })
  documentHash!: string;

  @ApiProperty({ format: 'date-time' })
  issuedAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  supersededAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  supersededReason!: string | null;

  @ApiProperty({ type: [SignatureCardSignatureResponse] })
  signatures!: SignatureCardSignatureResponse[];
}

export class DownloadUrlResponse {
  @ApiProperty()
  url!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty()
  fileName!: string;
}

export class SignatureRequestResultResponse {
  @ApiProperty({ type: [String], description: 'Requests that were requested, reminded or sent.' })
  requestIds!: string[];

  @ApiProperty({ enum: ['requested', 'reminded', 'link_sent'] })
  outcome!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  linkExpiresAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  sentToEmailMasked!: string | null;

  @ApiProperty({ type: String, nullable: true })
  sentToMobileMasked!: string | null;

  @ApiProperty({ description: 'An earlier link was cancelled by this one.' })
  replacedPrevious!: boolean;

  @ApiProperty({ type: String, nullable: true, description: 'Recipient name for the toast.' })
  recipientName!: string | null;
}

export class ChannelOptionResponse {
  @ApiProperty({ enum: ['email_and_sms', 'email', 'sms'] })
  value!: string;

  @ApiProperty()
  label!: string;

  @ApiProperty()
  available!: boolean;

  @ApiProperty({ type: String, nullable: true })
  unavailableReason!: string | null;
}

export class ActiveLinkResponse {
  @ApiProperty()
  channel!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  sentAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ type: String, nullable: true })
  sentToEmailMasked!: string | null;

  @ApiProperty({ type: String, nullable: true })
  sentToMobileMasked!: string | null;

  @ApiProperty({ enum: ['remote', 'handover'] })
  mode!: string;
}

export class LinkRecipientResponse {
  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'E.164.' })
  mobile!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '0491 570 006' })
  mobileDisplay!: string | null;
}

/** C43 / M37 form context. */
export class LinkOptionsResponse {
  @ApiProperty({ format: 'uuid' })
  signatureRequestId!: string;

  @ApiProperty()
  jobNumber!: string;

  @ApiProperty()
  declarationVersion!: number;

  @ApiProperty({ enum: SIGNATURE_REQUEST_STATUSES })
  status!: string;

  @ApiProperty({ type: LinkRecipientResponse })
  recipient!: LinkRecipientResponse;

  @ApiProperty({ type: [ChannelOptionResponse] })
  channels!: ChannelOptionResponse[];

  @ApiProperty({ type: String, nullable: true, enum: ['email_and_sms', 'email', 'sms'] })
  defaultChannel!: string | null;

  @ApiProperty({ type: [Number], example: [24, 48, 72, 168] })
  ttlOptionsHours!: number[];

  @ApiProperty()
  defaultTtlHours!: number;

  @ApiProperty({ type: ActiveLinkResponse, nullable: true })
  activeLink!: ActiveLinkResponse | null;

  @ApiProperty()
  unlocked!: boolean;

  @ApiProperty({ type: String, nullable: true })
  lockReason!: string | null;

  @ApiProperty({ type: [String] })
  waitingFor!: string[];

  @ApiProperty()
  timezone!: string;
}

export class MessagePreviewResponse {
  @ApiProperty({ description: 'Platform message template is published.' })
  templateConfigured!: boolean;

  @ApiProperty()
  companyName!: string;

  @ApiProperty({ type: String, nullable: true })
  title!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Email body; the link shows as "[secure link]".' })
  body!: string | null;

  @ApiProperty({ type: String, nullable: true })
  smsText!: string | null;

  @ApiProperty({ type: String, nullable: true })
  ctaLabel!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Preview signing page (watermarked, cannot sign); only when requested.' })
  previewUrl!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  previewExpiresAt!: string | null;
}

export class HandoverResponse {
  @ApiProperty({ description: 'Single-use in-person signing URL (open in a new window).' })
  handoverUrl!: string;

  @ApiProperty({ description: 'Raw token for the field app Customer mode.' })
  signingToken!: string;

  @ApiProperty({ format: 'uuid' })
  signatureRequestId!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}

/** UI-CA-07 role cell. */
export class SignatureListCell {
  @ApiProperty({ enum: SIGNATURE_DISPLAY_STATUSES })
  displayStatus!: string;

  @ApiProperty({ type: String, nullable: true })
  signerName!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  at!: string | null;

  @ApiProperty({ description: 'Number of signers in this role (two installers → 2).' })
  count!: number;
}

export class SignatureListItem {
  @ApiProperty({ format: 'uuid' })
  jobId!: string;

  @ApiProperty()
  jobNumber!: string;

  @ApiProperty({ type: String, nullable: true })
  jobName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  customerName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  suburb!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  installationDate!: string | null;

  @ApiProperty({ type: SignatureListCell })
  installer!: SignatureListCell;

  @ApiProperty({ type: SignatureListCell })
  designer!: SignatureListCell;

  @ApiProperty({ type: SignatureListCell })
  electrician!: SignatureListCell;

  @ApiProperty({ type: SignatureListCell })
  customer!: SignatureListCell;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  linkExpiresAt!: string | null;

  @ApiProperty({ description: 'Row action "Resend link" applies (customer expired, declined or expiring).' })
  canResend!: boolean;
}

export class SignatureListCounts {
  @ApiProperty()
  awaiting!: number;

  @ApiProperty()
  expiring!: number;

  @ApiProperty()
  expired_declined!: number;

  @ApiProperty()
  complete!: number;

  @ApiProperty()
  all!: number;
}

export class SignatureListResponse extends PagedResponse<SignatureListItem> {
  @ApiProperty({ type: [SignatureListItem] })
  declare items: SignatureListItem[];

  @ApiProperty({ type: SignatureListCounts })
  counts!: SignatureListCounts;

  @ApiProperty()
  timezone!: string;
}

// ------------------------------------------------------------------ field app
export class FieldSignerRow {
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  requestId!: string | null;

  @ApiProperty({ enum: SIGNER_ROLES })
  role!: string;

  @ApiProperty()
  roleLabel!: string;

  @ApiProperty({ type: String, nullable: true })
  signerName!: string | null;

  @ApiProperty({ enum: [...SIGNATURE_DISPLAY_STATUSES, 'blocked', 'link_sent'] })
  status!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  signedAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  channel!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  linkExpiresAt!: string | null;

  @ApiProperty()
  isCurrentUser!: boolean;

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
}

export class FieldExceptionRef {
  @ApiProperty({ type: String, nullable: true })
  by!: string | null;

  @ApiProperty()
  reason!: string;
}

export class FieldCustomerSummary {
  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  requestId!: string | null;

  @ApiProperty()
  unlocked!: boolean;

  @ApiProperty({ type: String, nullable: true })
  lockReason!: string | null;

  @ApiProperty({ type: FieldExceptionRef, nullable: true })
  exceptionApproved!: FieldExceptionRef | null;

  @ApiProperty({ type: ActiveLinkResponse, nullable: true })
  activeLink!: ActiveLinkResponse | null;
}

/** M17 payload. */
export class FieldJobSignaturesResponse {
  @ApiProperty({ type: Number, nullable: true })
  declarationVersion!: number | null;

  @ApiProperty()
  jobVersion!: number;

  @ApiProperty()
  jobNumber!: string;

  @ApiProperty()
  signedCount!: number;

  @ApiProperty()
  requiredCount!: number;

  @ApiProperty({ type: [FieldSignerRow] })
  signers!: FieldSignerRow[];

  @ApiProperty({ type: FieldCustomerSummary })
  customer!: FieldCustomerSummary;

  @ApiProperty()
  timezone!: string;
}

export class FieldCredentialRef {
  @ApiProperty({ type: String, nullable: true })
  number!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  validTo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  status!: string | null;
}

/** M18 / M44 / M53 content: the caller's own declaration only. */
export class FieldSignatureRequestResponse {
  @ApiProperty({ format: 'uuid' })
  requestId!: string;

  @ApiProperty({ format: 'uuid' })
  jobId!: string;

  @ApiProperty({ description: 'Company time zone; signing times are shown in it.' })
  timezone!: string;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'number' }, description: 'Minimum-ink rule from settings (signing.signatureMinInk); the API checks it again.' })
  minInk!: Record<string, number>;

  @ApiProperty({ enum: SIGNER_ROLES })
  role!: string;

  @ApiProperty()
  roleLabel!: string;

  @ApiProperty()
  signerName!: string;

  @ApiProperty()
  jobNumber!: string;

  @ApiProperty()
  jobName!: string;

  @ApiProperty()
  declarationVersion!: number;

  @ApiProperty()
  wordingVersion!: number;

  @ApiProperty()
  declarationText!: string;

  @ApiProperty()
  consentText!: string;

  @ApiProperty()
  consentTextVersion!: number;

  @ApiProperty()
  documentHash!: string;

  @ApiProperty({ enum: SIGNATURE_REQUEST_STATUSES })
  status!: string;

  @ApiProperty({ type: FieldCredentialRef, nullable: true })
  credential!: FieldCredentialRef | null;

  @ApiProperty()
  canSign!: boolean;

  @ApiProperty({ type: String, nullable: true })
  blockedReason!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  signedAt!: string | null;
}

export class ProfessionalSignatureResult {
  @ApiProperty({ format: 'uuid' })
  signatureId!: string;

  @ApiProperty({ format: 'date-time' })
  signedAt!: string;

  @ApiProperty()
  declarationVersion!: number;

  @ApiProperty({ description: 'True when the same clientSignatureId was replayed.' })
  replayed!: boolean;
}

export class FieldLinkSentResponse {
  @ApiProperty({ type: String, nullable: true })
  sentToEmailMasked!: string | null;

  @ApiProperty({ type: String, nullable: true })
  sentToMobileMasked!: string | null;

  @ApiProperty({ format: 'date-time' })
  sentAt!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ enum: ['link_sent'] })
  status!: string;
}

export class FieldHandoverResponse {
  @ApiProperty()
  signingToken!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}

// ------------------------------------------------------------------ public signing
export class VerificationChannelResponse {
  @ApiProperty({ enum: ['email', 'sms'] })
  type!: string;

  @ApiProperty()
  masked!: string;
}

export class SigningDeclarationResponse {
  @ApiProperty()
  version!: number;

  @ApiProperty()
  wordingVersion!: number;

  @ApiProperty()
  summaryText!: string;

  @ApiProperty()
  consentText!: string;

  @ApiProperty()
  consentTextVersion!: number;

  @ApiProperty()
  documentHash!: string;

  @ApiProperty()
  hasFullDocument!: boolean;
}

export class SigningPrivacyNoticeResponse {
  @ApiProperty()
  title!: string;

  @ApiProperty()
  body!: string;

  @ApiProperty()
  versionNo!: number;
}

export class SigningSummaryResponse {
  @ApiProperty({ enum: ['verify', 'ready', 'signed', 'declined', 'closed'] })
  state!: string;

  @ApiProperty({ enum: ['remote', 'handover', 'preview'] })
  mode!: string;

  @ApiProperty()
  tenantTradingName!: string;

  @ApiProperty()
  requiresVerification!: boolean;

  @ApiProperty({ type: [VerificationChannelResponse] })
  verificationChannels!: VerificationChannelResponse[];

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'When "Resend code" becomes available.' })
  resendAvailableAt!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  codeSendsLeft!: number | null;

  @ApiProperty({ type: String, nullable: true, enum: ['email', 'sms'] })
  codeSentTo!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ type: Number, description: 'Minutes of inactivity before the page ends the session.' })
  idleMinutes!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  signerFirstName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  signerName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  jobName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  jobNumber!: string | null;

  @ApiProperty({ type: String, nullable: true })
  customerName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  addressShort!: string | null;

  @ApiProperty({ type: String, nullable: true })
  solarKw!: string | null;

  @ApiProperty({ type: String, nullable: true })
  storageKwh!: string | null;

  @ApiProperty({ description: 'The declaration covers panels. With solarKw null: say the capacity is not entered.' })
  hasSolar!: boolean;

  @ApiProperty({ description: 'The declaration covers a battery. With storageKwh null: say the capacity is not entered.' })
  hasStorage!: boolean;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  installationDate!: string | null;

  @ApiProperty({ type: [String], description: 'Equipment summary lines.' })
  equipment!: string[];

  @ApiProperty({ type: SigningDeclarationResponse, nullable: true })
  declaration!: SigningDeclarationResponse | null;

  @ApiProperty({ type: SigningPrivacyNoticeResponse, nullable: true })
  privacyNotice!: SigningPrivacyNoticeResponse | null;

  @ApiProperty({ type: [ReasonOptionResponse] })
  declineReasons!: ReasonOptionResponse[];

  @ApiProperty({ description: 'Customer signing waits for the professionals (409 CUSTOMER_LOCKED on submit).' })
  locked!: boolean;

  @ApiProperty({ type: Object, nullable: true, description: 'Minimum-ink rule from settings.' })
  minInk!: Record<string, number> | null;

  @ApiProperty({ type: String, nullable: true })
  timezone!: string | null;
}

export class SigningCompleteResponse {
  @ApiProperty({ example: 'SL-1048' })
  reference!: string;

  @ApiProperty({ format: 'date-time' })
  signedAt!: string;

  @ApiProperty({ example: '17 Dec 2026 • 13:49' })
  signedAtLocal!: string;

  @ApiProperty()
  declarationVersion!: number;

  @ApiProperty({ type: String, nullable: true })
  copySentToMasked!: string | null;

  @ApiProperty()
  signerFirstName!: string;
}

// ------------------------------------------------------------------ field requests (M30 declaration_issue / design_mismatch, M25)

export class FieldSignatureIssueResponse {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty({ description: 'REQ-… reference.' }) reference!: string;
  @ApiProperty({ description: 'Issue status (open until the office answers).' }) status!: string;
  @ApiProperty({ description: 'The signature request stays as it was (pending): the declaration is still unsigned.' }) requestStatus!: string;
  @ApiProperty({ format: 'date-time' }) serverReceivedAt!: string;
  @ApiProperty({ description: 'True when this clientRequestId was already received (offline replay).' }) replayed!: boolean;
}

export class DesignReviewPanelLine {
  @ApiProperty() qty!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'Panel rating (W) from the job equipment snapshot.' }) w!: number | null;
}

export class DesignReviewDocument {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() fileName!: string;
  @ApiProperty({ description: '"v2".' }) versionLabel!: string;
  @ApiProperty({ format: 'date-time' }) uploadedAt!: string;
  @ApiProperty() sizeBytes!: number;
}

export class DesignReviewDesigner {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() name!: string;
}

export class FieldDesignReviewResponse {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: DesignReviewDesigner }) designer!: DesignReviewDesigner;
  @ApiProperty({ type: [DesignReviewPanelLine] }) panelLines!: DesignReviewPanelLine[];
  @ApiProperty({ type: String, nullable: true, description: 'Σ qty × W ÷ 1000 ("11"); null when a panel line has no rating.' }) dcKw!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Σ nominal AC kW of the inverters; null when one has no rating.' }) inverterAcKw!: string | null;
  @ApiProperty({ description: 'The job has battery lines.' }) hasStorage!: boolean;
  @ApiProperty({ type: String, nullable: true, description: 'Σ usable kWh; null for PV jobs and when a battery line has no rating.' }) batteryUsableKwh!: string | null;
  @ApiProperty({ description: 'Job revision (materialVersion) the summary describes.' }) jobVersion!: number;
  @ApiProperty({ type: DesignReviewDocument, nullable: true, description: 'Current design document (default, else latest clean version); null shows "No design document yet".' })
  designDocument!: DesignReviewDocument | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'The caller’s request on the current designer declaration, if issued.' }) signatureRequestId!: string | null;
  @ApiProperty({ type: String, nullable: true, enum: SIGNATURE_REQUEST_STATUSES }) status!: string | null;
  @ApiProperty({ description: 'The caller signed an earlier revision that a job change invalidated, and the current one is unsigned: show "Re-sign required".' })
  reSignRequired!: boolean;
  @ApiProperty({ type: String, nullable: true, description: 'Open design mismatch reported by the caller (REQ-…), if any.' }) openMismatchReference!: string | null;
}
