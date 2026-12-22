import { relations } from 'drizzle-orm';
import {
  authThrottles,
  authTokens,
  companies,
  companyPartners,
  companyStatusHistory,
  consentRecords,
  credentials,
  devices,
  membershipRoles,
  memberships,
  mfaEnrolments,
  mfaRecoveryCodes,
  platformMemberships,
  rolePermissions,
  roles,
  sessions,
  supportAccessEvents,
  supportGrants,
  users,
} from './identity';
import {
  billingEvents,
  companyCreditBalances,
  companySubscriptions,
  creditAdjustments,
  creditLedgerEntries,
  creditPurchases,
  creditReservations,
  feeQuotes,
  invoiceLines,
  invoices,
  payments,
  paymentWebhookEvents,
  plans,
  planVersions,
  reconciliationItems,
  reconciliationRuns,
  refunds,
} from './commercial';
import {
  catalogueImportChanges,
  catalogueImportRows,
  catalogueImports,
  declarationTemplates,
  masterApprovals,
  modelRequests,
  productDataLicences,
  products,
  productVerifications,
  productVersions,
  stcReferenceSources,
  stcRuleSets,
  stcRuleTestCases,
  stcRuleTestRuns,
  stcRuleVersions,
  taskAssignmentGroups,
  taskDefinitions,
  taskDependencies,
  taskLibraryItems,
  taskTemplates,
  templateVersions,
} from './master';
import {
  customers,
  fieldCheckIns,
  fieldSubmissions,
  jobAssignmentGroups,
  jobDuplicateWarnings,
  jobEquipment,
  jobExternalStatusEvents,
  jobMaterialChanges,
  jobNumberSequences,
  jobPackageDownloads,
  jobReassignmentItems,
  jobReassignments,
  jobs,
  jobStateHistory,
  jobTasks,
  jobTaskSlots,
  jobTeam,
  jobTemplateMigrations,
  jobVisitMembers,
  jobVisits,
  sitePinHistory,
  siteReviewRequests,
  sites,
} from './work';
import {
  captureEvents,
  evidenceAssets,
  evidenceExportItems,
  evidenceRecoveryGrants,
  evidenceExports,
  reviewBulkDecisions,
  reviewDecisions,
  reviewIssues,
  reviewQueueItems,
  serialRecords,
  taskAttemptItems,
  taskAttempts,
  uploadSessionParts,
  uploadSessions,
} from './evidence';
import {
  jobDeclarations,
  jobDocuments,
  reportExports,
  signatureOrderExceptions,
  signatureRequests,
  signatures,
  signingRenewalRequests,
  signingTokens,
  stcEstimateComponents,
  stcEstimates,
} from './outputs';
import {
  auditLogs,
  dataExports,
  fileAccessLog,
  fileScans,
  locationAccessLog,
  messageDeliveries,
  messageTemplates,
  messageTemplateVersions,
  notificationPolicies,
  notificationRules,
  notifications,
  pilotMeasureBaselines,
  quarantinedFiles,
  releaseReadinessDecisions,
  releaseReadinessItems,
  reminderDispatches,
  termsAcceptances,
  termsDocuments,
} from './platform';
import { lawfulAccessLog, legalHolds, privacyRequestEvents, privacyRequests } from './privacy';

/*
 * Relations for drizzle's relational query API (tx.query.jobs.findFirst({ with: { tasks: true } })).
 *
 * Every foreign key declared in the schema has a one() on the referencing table. Naming:
 *  - one(): the FK property without its "Id" suffix (jobId -> job, currentPinHistoryId -> currentPin);
 *    actor columns without "Id" get a "User" suffix (approvedBy -> approvedByUser) unless renamed
 *    (requestedBy -> requester). Composite FKs are named after the column paired with the target id.
 *  - many(): the child export name (jobs.equipment, invoices.lines use short names) on the owning parent
 *    only (the FK named after the parent); companies lists only its top-level aggregates.
 *  - relationName "<child>_<key>" is set wherever a table references the same target more than once.
 * Soft references whose FK is created in SQL (jobs.currentEstimateId, jobTasks.currentAttemptId,
 * supportGrants.jobId, modelRequests.jobId) are declared explicitly at the end of their table's block.
 */

export const authThrottlesRelations = relations(authThrottles, ({ one }) => ({
  user: one(users, { fields: [authThrottles.userId], references: [users.id] }),
}));

export const authTokensRelations = relations(authTokens, ({ one, many }) => ({
  user: one(users, { fields: [authTokens.userId], references: [users.id] }),
  company: one(companies, { fields: [authTokens.companyId], references: [companies.id] }),
  membership: one(memberships, { fields: [authTokens.membershipId], references: [memberships.id] }),
  session: one(sessions, { fields: [authTokens.sessionId], references: [sessions.id] }),
  acceptedDevice: one(devices, { fields: [authTokens.acceptedDeviceId], references: [devices.id] }),
  mfaEnrolments: many(mfaEnrolments),
}));

export const companiesRelations = relations(companies, ({ one, many }) => ({
  primaryAdminUser: one(users, { fields: [companies.primaryAdminUserId], references: [users.id], relationName: 'companies_primaryAdminUser' }),
  recoveryContactUser: one(users, { fields: [companies.recoveryContactUserId], references: [users.id], relationName: 'companies_recoveryContactUser' }),
  partners: many(companyPartners),
  statusHistory: many(companyStatusHistory),
  credentials: many(credentials),
  devices: many(devices),
  memberships: many(memberships),
  roles: many(roles),
  supportGrants: many(supportGrants),
  billingEvents: many(billingEvents),
  subscriptions: many(companySubscriptions),
  creditLedgerEntries: many(creditLedgerEntries),
  creditPurchases: many(creditPurchases),
  invoices: many(invoices),
  payments: many(payments),
  customers: many(customers),
  jobs: many(jobs),
  notificationPolicies: many(notificationPolicies),
  creditBalance: one(companyCreditBalances, { fields: [companies.id], references: [companyCreditBalances.companyId] }),
}));

export const companyPartnersRelations = relations(companyPartners, ({ one, many }) => ({
  company: one(companies, { fields: [companyPartners.companyId], references: [companies.id] }),
  jobs: many(jobs, { relationName: 'jobs_partner' }),
}));

export const companyStatusHistoryRelations = relations(companyStatusHistory, ({ one }) => ({
  company: one(companies, { fields: [companyStatusHistory.companyId], references: [companies.id] }),
}));

export const consentRecordsRelations = relations(consentRecords, ({ one }) => ({
  company: one(companies, { fields: [consentRecords.companyId], references: [companies.id] }),
  user: one(users, { fields: [consentRecords.userId], references: [users.id] }),
  membership: one(memberships, { fields: [consentRecords.membershipId], references: [memberships.id] }),
  device: one(devices, { fields: [consentRecords.deviceId], references: [devices.id] }),
}));

export const credentialsRelations = relations(credentials, ({ one, many }) => ({
  company: one(companies, { fields: [credentials.companyId], references: [companies.id] }),
  membership: one(memberships, { fields: [credentials.membershipId], references: [memberships.id] }),
  user: one(users, { fields: [credentials.userId], references: [users.id] }),
  supersededBy: one(credentials, { fields: [credentials.supersededById], references: [credentials.id], relationName: 'credentials_supersededBy' }),
  jobTeam: many(jobTeam),
}));

export const devicesRelations = relations(devices, ({ one, many }) => ({
  user: one(users, { fields: [devices.userId], references: [users.id] }),
  company: one(companies, { fields: [devices.companyId], references: [companies.id] }),
  membership: one(memberships, { fields: [devices.membershipId], references: [memberships.id] }),
  consentRecords: many(consentRecords),
  sessions: many(sessions),
  fieldCheckIns: many(fieldCheckIns),
  fieldSubmissions: many(fieldSubmissions),
  jobPackageDownloads: many(jobPackageDownloads),
  siteReviewRequests: many(siteReviewRequests),
  captureEvents: many(captureEvents),
  evidenceAssets: many(evidenceAssets),
  reviewIssues: many(reviewIssues),
  serialRecords: many(serialRecords),
  taskAttempts: many(taskAttempts),
  uploadSessions: many(uploadSessions),
  jobDocuments: many(jobDocuments),
  signatures: many(signatures),
  fileAccessLog: many(fileAccessLog),
}));

export const membershipRolesRelations = relations(membershipRoles, ({ one }) => ({
  company: one(companies, { fields: [membershipRoles.companyId], references: [companies.id] }),
  membership: one(memberships, { fields: [membershipRoles.membershipId], references: [memberships.id] }),
  role: one(roles, { fields: [membershipRoles.roleId], references: [roles.id] }),
}));

export const membershipsRelations = relations(memberships, ({ one, many }) => ({
  company: one(companies, { fields: [memberships.companyId], references: [companies.id] }),
  user: one(users, { fields: [memberships.userId], references: [users.id] }),
  invitations: many(authTokens),
  consentRecords: many(consentRecords),
  credentials: many(credentials),
  devices: many(devices),
  roles: many(membershipRoles),
  sessions: many(sessions),
  fieldCheckIns: many(fieldCheckIns),
  jobPackageDownloads: many(jobPackageDownloads),
  jobTeam: many(jobTeam),
  jobVisitMembers: many(jobVisitMembers),
  siteReviewRequests: many(siteReviewRequests),
  captureEvents: many(captureEvents),
  evidenceAssets: many(evidenceAssets),
  serialRecords: many(serialRecords),
  taskAttempts: many(taskAttempts, { relationName: 'taskAttempts_membership' }),
  fileAccessLog: many(fileAccessLog),
}));

export const mfaEnrolmentsRelations = relations(mfaEnrolments, ({ one, many }) => ({
  user: one(users, { fields: [mfaEnrolments.userId], references: [users.id] }),
  authToken: one(authTokens, { fields: [mfaEnrolments.authTokenId], references: [authTokens.id] }),
  recoveryCodes: many(mfaRecoveryCodes),
}));

export const mfaRecoveryCodesRelations = relations(mfaRecoveryCodes, ({ one }) => ({
  user: one(users, { fields: [mfaRecoveryCodes.userId], references: [users.id] }),
  enrolment: one(mfaEnrolments, { fields: [mfaRecoveryCodes.enrolmentId], references: [mfaEnrolments.id] }),
}));

export const platformMembershipsRelations = relations(platformMemberships, ({ one }) => ({
  user: one(users, { fields: [platformMemberships.userId], references: [users.id] }),
  role: one(roles, { fields: [platformMemberships.roleId], references: [roles.id] }),
}));

export const rolePermissionsRelations = relations(rolePermissions, ({ one }) => ({
  role: one(roles, { fields: [rolePermissions.roleId], references: [roles.id] }),
}));

export const rolesRelations = relations(roles, ({ one, many }) => ({
  company: one(companies, { fields: [roles.companyId], references: [companies.id] }),
  members: many(membershipRoles),
  platformMemberships: many(platformMemberships),
  permissions: many(rolePermissions),
}));

export const sessionsRelations = relations(sessions, ({ one, many }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
  company: one(companies, { fields: [sessions.companyId], references: [companies.id] }),
  membership: one(memberships, { fields: [sessions.membershipId], references: [memberships.id] }),
  device: one(devices, { fields: [sessions.deviceId], references: [devices.id] }),
  authTokens: many(authTokens),
}));

export const supportAccessEventsRelations = relations(supportAccessEvents, ({ one }) => ({
  company: one(companies, { fields: [supportAccessEvents.companyId], references: [companies.id] }),
  supportGrant: one(supportGrants, { fields: [supportAccessEvents.supportGrantId], references: [supportGrants.id] }),
  actorUser: one(users, { fields: [supportAccessEvents.actorUserId], references: [users.id] }),
}));

export const supportGrantsRelations = relations(supportGrants, ({ one, many }) => ({
  company: one(companies, { fields: [supportGrants.companyId], references: [companies.id] }),
  requester: one(users, { fields: [supportGrants.requestedBy], references: [users.id] }),
  accessEvents: many(supportAccessEvents),
  auditLogs: many(auditLogs),
  fileAccessLog: many(fileAccessLog),
  job: one(jobs, { fields: [supportGrants.jobId], references: [jobs.id] }),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  authThrottles: many(authThrottles),
  authTokens: many(authTokens),
  consentRecords: many(consentRecords),
  credentials: many(credentials),
  devices: many(devices),
  memberships: many(memberships),
  mfaEnrolments: many(mfaEnrolments),
  mfaRecoveryCodes: many(mfaRecoveryCodes),
  sessions: many(sessions),
  fieldCheckIns: many(fieldCheckIns),
  jobTeam: many(jobTeam),
  uploadSessions: many(uploadSessions),
  notifications: many(notifications),
  platformMembership: one(platformMemberships, { fields: [users.id], references: [platformMemberships.userId] }),
}));

export const billingEventsRelations = relations(billingEvents, ({ one, many }) => ({
  company: one(companies, { fields: [billingEvents.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [billingEvents.jobId], references: [jobs.id] }),
  previousEvent: one(billingEvents, { fields: [billingEvents.previousEventId], references: [billingEvents.id], relationName: 'billingEvents_previousEvent' }),
  currentQuote: one(feeQuotes, { fields: [billingEvents.currentQuoteId], references: [feeQuotes.id], relationName: 'billingEvents_currentQuote' }),
  planVersion: one(planVersions, { fields: [billingEvents.planVersionId], references: [planVersions.id] }),
  paidPayment: one(payments, { fields: [billingEvents.paidPaymentId], references: [payments.id], relationName: 'billingEvents_paidPayment' }),
  creditLedgerEntries: many(creditLedgerEntries),
  reservations: many(creditReservations),
  quotes: many(feeQuotes, { relationName: 'feeQuotes_billingEvent' }),
  invoices: many(invoices),
  payments: many(payments, { relationName: 'payments_billingEvent' }),
  reconciliationItems: many(reconciliationItems),
  reports: many(reportExports),
}));

export const companyCreditBalancesRelations = relations(companyCreditBalances, ({ one }) => ({
  company: one(companies, { fields: [companyCreditBalances.companyId], references: [companies.id] }),
}));

export const companySubscriptionsRelations = relations(companySubscriptions, ({ one, many }) => ({
  company: one(companies, { fields: [companySubscriptions.companyId], references: [companies.id] }),
  plan: one(plans, { fields: [companySubscriptions.planId], references: [plans.id] }),
  planVersion: one(planVersions, { fields: [companySubscriptions.planVersionId], references: [planVersions.id] }),
  previousSubscription: one(companySubscriptions, {
    fields: [companySubscriptions.previousSubscriptionId],
    references: [companySubscriptions.id],
    relationName: 'companySubscriptions_previousSubscription',
  }),
  creditLedgerEntries: many(creditLedgerEntries),
  creditPurchases: many(creditPurchases),
  feeQuotes: many(feeQuotes),
  invoices: many(invoices),
}));

export const creditAdjustmentsRelations = relations(creditAdjustments, ({ one, many }) => ({
  company: one(companies, { fields: [creditAdjustments.companyId], references: [companies.id] }),
  relatedJob: one(jobs, { fields: [creditAdjustments.relatedJobId], references: [jobs.id] }),
  relatedPayment: one(payments, { fields: [creditAdjustments.relatedPaymentId], references: [payments.id] }),
  requester: one(users, { fields: [creditAdjustments.requestedBy], references: [users.id], relationName: 'creditAdjustments_requester' }),
  secondReviewer: one(users, { fields: [creditAdjustments.secondReviewerId], references: [users.id], relationName: 'creditAdjustments_secondReviewer' }),
  decider: one(users, { fields: [creditAdjustments.decidedBy], references: [users.id], relationName: 'creditAdjustments_decider' }),
  ledgerEntry: one(creditLedgerEntries, {
    fields: [creditAdjustments.ledgerEntryId],
    references: [creditLedgerEntries.id],
    relationName: 'creditAdjustments_ledgerEntry',
  }),
  creditLedgerEntries: many(creditLedgerEntries, { relationName: 'creditLedgerEntries_adjustment' }),
}));

export const creditLedgerEntriesRelations = relations(creditLedgerEntries, ({ one, many }) => ({
  company: one(companies, { fields: [creditLedgerEntries.companyId], references: [companies.id] }),
  planVersion: one(planVersions, { fields: [creditLedgerEntries.planVersionId], references: [planVersions.id] }),
  subscription: one(companySubscriptions, { fields: [creditLedgerEntries.subscriptionId], references: [companySubscriptions.id] }),
  job: one(jobs, { fields: [creditLedgerEntries.jobId], references: [jobs.id] }),
  billingEvent: one(billingEvents, { fields: [creditLedgerEntries.billingEventId], references: [billingEvents.id] }),
  payment: one(payments, { fields: [creditLedgerEntries.paymentId], references: [payments.id] }),
  reservation: one(creditReservations, { fields: [creditLedgerEntries.reservationId], references: [creditReservations.id] }),
  adjustment: one(creditAdjustments, {
    fields: [creditLedgerEntries.adjustmentId],
    references: [creditAdjustments.id],
    relationName: 'creditLedgerEntries_adjustment',
  }),
  creditPurchase: one(creditPurchases, { fields: [creditLedgerEntries.creditPurchaseId], references: [creditPurchases.id] }),
  refund: one(refunds, { fields: [creditLedgerEntries.refundId], references: [refunds.id] }),
  reversesEntry: one(creditLedgerEntries, {
    fields: [creditLedgerEntries.reversesEntryId],
    references: [creditLedgerEntries.id],
    relationName: 'creditLedgerEntries_reversesEntry',
  }),
  creditAdjustments: many(creditAdjustments, { relationName: 'creditAdjustments_ledgerEntry' }),
}));

export const creditPurchasesRelations = relations(creditPurchases, ({ one, many }) => ({
  company: one(companies, { fields: [creditPurchases.companyId], references: [companies.id] }),
  planVersion: one(planVersions, { fields: [creditPurchases.planVersionId], references: [planVersions.id] }),
  subscription: one(companySubscriptions, { fields: [creditPurchases.subscriptionId], references: [companySubscriptions.id] }),
  creditLedgerEntries: many(creditLedgerEntries),
  invoices: many(invoices),
  payments: many(payments),
}));

export const creditReservationsRelations = relations(creditReservations, ({ one, many }) => ({
  company: one(companies, { fields: [creditReservations.companyId], references: [companies.id] }),
  billingEvent: one(billingEvents, { fields: [creditReservations.billingEventId], references: [billingEvents.id] }),
  quote: one(feeQuotes, { fields: [creditReservations.quoteId], references: [feeQuotes.id] }),
  payment: one(payments, { fields: [creditReservations.paymentId], references: [payments.id] }),
  creditLedgerEntries: many(creditLedgerEntries),
}));

export const feeQuotesRelations = relations(feeQuotes, ({ one, many }) => ({
  company: one(companies, { fields: [feeQuotes.companyId], references: [companies.id] }),
  billingEvent: one(billingEvents, { fields: [feeQuotes.billingEventId], references: [billingEvents.id], relationName: 'feeQuotes_billingEvent' }),
  job: one(jobs, { fields: [feeQuotes.jobId], references: [jobs.id] }),
  estimate: one(stcEstimates, { fields: [feeQuotes.estimateId], references: [stcEstimates.id] }),
  pvRuleVersion: one(stcRuleVersions, { fields: [feeQuotes.pvRuleVersionId], references: [stcRuleVersions.id], relationName: 'feeQuotes_pvRuleVersion' }),
  batteryRuleVersion: one(stcRuleVersions, {
    fields: [feeQuotes.batteryRuleVersionId],
    references: [stcRuleVersions.id],
    relationName: 'feeQuotes_batteryRuleVersion',
  }),
  planVersion: one(planVersions, { fields: [feeQuotes.planVersionId], references: [planVersions.id] }),
  subscription: one(companySubscriptions, { fields: [feeQuotes.subscriptionId], references: [companySubscriptions.id] }),
  creditReservations: many(creditReservations),
  payments: many(payments),
}));

export const invoiceLinesRelations = relations(invoiceLines, ({ one }) => ({
  company: one(companies, { fields: [invoiceLines.companyId], references: [companies.id] }),
  invoice: one(invoices, { fields: [invoiceLines.invoiceId], references: [invoices.id] }),
}));

export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  company: one(companies, { fields: [invoices.companyId], references: [companies.id] }),
  payment: one(payments, { fields: [invoices.paymentId], references: [payments.id] }),
  billingEvent: one(billingEvents, { fields: [invoices.billingEventId], references: [billingEvents.id] }),
  creditPurchase: one(creditPurchases, { fields: [invoices.creditPurchaseId], references: [creditPurchases.id] }),
  subscription: one(companySubscriptions, { fields: [invoices.subscriptionId], references: [companySubscriptions.id] }),
  job: one(jobs, { fields: [invoices.jobId], references: [jobs.id] }),
  refund: one(refunds, { fields: [invoices.refundId], references: [refunds.id] }),
  originalInvoice: one(invoices, { fields: [invoices.originalInvoiceId], references: [invoices.id], relationName: 'invoices_originalInvoice' }),
  lines: many(invoiceLines),
  creditNotes: many(invoices, { relationName: 'invoices_originalInvoice' }),
}));

export const paymentWebhookEventsRelations = relations(paymentWebhookEvents, ({ one, many }) => ({
  company: one(companies, { fields: [paymentWebhookEvents.companyId], references: [companies.id] }),
  payment: one(payments, { fields: [paymentWebhookEvents.paymentId], references: [payments.id] }),
  refund: one(refunds, { fields: [paymentWebhookEvents.refundId], references: [refunds.id] }),
  reconciliationItems: many(reconciliationItems),
}));

export const paymentsRelations = relations(payments, ({ one, many }) => ({
  company: one(companies, { fields: [payments.companyId], references: [companies.id] }),
  billingEvent: one(billingEvents, { fields: [payments.billingEventId], references: [billingEvents.id], relationName: 'payments_billingEvent' }),
  quote: one(feeQuotes, { fields: [payments.quoteId], references: [feeQuotes.id] }),
  creditPurchase: one(creditPurchases, { fields: [payments.creditPurchaseId], references: [creditPurchases.id] }),
  job: one(jobs, { fields: [payments.jobId], references: [jobs.id] }),
  planVersion: one(planVersions, { fields: [payments.planVersionId], references: [planVersions.id] }),
  creditLedgerEntries: many(creditLedgerEntries),
  creditReservations: many(creditReservations),
  invoices: many(invoices),
  paymentWebhookEvents: many(paymentWebhookEvents),
  reconciliationItems: many(reconciliationItems),
  refunds: many(refunds),
}));

export const planVersionsRelations = relations(planVersions, ({ one, many }) => ({
  plan: one(plans, { fields: [planVersions.planId], references: [plans.id] }),
  basedOnVersion: one(planVersions, { fields: [planVersions.basedOnVersionId], references: [planVersions.id], relationName: 'planVersions_basedOnVersion' }),
  billingEvents: many(billingEvents),
  companySubscriptions: many(companySubscriptions),
  creditLedgerEntries: many(creditLedgerEntries),
  creditPurchases: many(creditPurchases),
  feeQuotes: many(feeQuotes),
  payments: many(payments),
  stcEstimates: many(stcEstimates),
}));

export const plansRelations = relations(plans, ({ many }) => ({
  companySubscriptions: many(companySubscriptions),
  versions: many(planVersions),
}));

export const reconciliationItemsRelations = relations(reconciliationItems, ({ one }) => ({
  company: one(companies, { fields: [reconciliationItems.companyId], references: [companies.id] }),
  payment: one(payments, { fields: [reconciliationItems.paymentId], references: [payments.id] }),
  refund: one(refunds, { fields: [reconciliationItems.refundId], references: [refunds.id] }),
  billingEvent: one(billingEvents, { fields: [reconciliationItems.billingEventId], references: [billingEvents.id] }),
  webhookEvent: one(paymentWebhookEvents, { fields: [reconciliationItems.webhookEventId], references: [paymentWebhookEvents.id] }),
  run: one(reconciliationRuns, { fields: [reconciliationItems.runId], references: [reconciliationRuns.id] }),
  resolver: one(users, { fields: [reconciliationItems.resolvedBy], references: [users.id], relationName: 'reconciliationItems_resolver' }),
  secondReviewer: one(users, { fields: [reconciliationItems.secondReviewerId], references: [users.id], relationName: 'reconciliationItems_secondReviewer' }),
}));

export const reconciliationRunsRelations = relations(reconciliationRuns, ({ many }) => ({
  items: many(reconciliationItems),
}));

export const refundsRelations = relations(refunds, ({ one, many }) => ({
  payment: one(payments, { fields: [refunds.paymentId], references: [payments.id] }),
  company: one(companies, { fields: [refunds.companyId], references: [companies.id] }),
  requester: one(users, { fields: [refunds.requestedBy], references: [users.id], relationName: 'refunds_requester' }),
  approver: one(users, { fields: [refunds.approverId], references: [users.id], relationName: 'refunds_approver' }),
  approvedByUser: one(users, { fields: [refunds.approvedBy], references: [users.id], relationName: 'refunds_approvedByUser' }),
  creditLedgerEntries: many(creditLedgerEntries),
  creditNotes: many(invoices),
  paymentWebhookEvents: many(paymentWebhookEvents),
  reconciliationItems: many(reconciliationItems),
}));

export const catalogueImportChangesRelations = relations(catalogueImportChanges, ({ one }) => ({
  import: one(catalogueImports, { fields: [catalogueImportChanges.importId], references: [catalogueImports.id] }),
  row: one(catalogueImportRows, { fields: [catalogueImportChanges.rowId], references: [catalogueImportRows.id] }),
  product: one(products, { fields: [catalogueImportChanges.productId], references: [products.id] }),
}));

export const catalogueImportRowsRelations = relations(catalogueImportRows, ({ one, many }) => ({
  import: one(catalogueImports, { fields: [catalogueImportRows.importId], references: [catalogueImports.id] }),
  product: one(products, { fields: [catalogueImportRows.productId], references: [products.id] }),
  changes: many(catalogueImportChanges),
  productVersions: many(productVersions),
}));

export const catalogueImportsRelations = relations(catalogueImports, ({ one, many }) => ({
  supersedesImport: one(catalogueImports, {
    fields: [catalogueImports.supersedesImportId],
    references: [catalogueImports.id],
    relationName: 'catalogueImports_supersedesImport',
  }),
  changes: many(catalogueImportChanges),
  rows: many(catalogueImportRows),
  productVersions: many(productVersions),
}));

export const declarationTemplatesRelations = relations(declarationTemplates, ({ one, many }) => ({
  basedOnVersion: one(declarationTemplates, {
    fields: [declarationTemplates.basedOnVersionId],
    references: [declarationTemplates.id],
    relationName: 'declarationTemplates_basedOnVersion',
  }),
  approvals: many(masterApprovals),
  jobDeclarations: many(jobDeclarations),
  signatureRequests: many(signatureRequests),
}));

export const masterApprovalsRelations = relations(masterApprovals, ({ one }) => ({
  templateVersion: one(templateVersions, { fields: [masterApprovals.templateVersionId], references: [templateVersions.id] }),
  declarationTemplate: one(declarationTemplates, { fields: [masterApprovals.declarationTemplateId], references: [declarationTemplates.id] }),
  stcRuleVersion: one(stcRuleVersions, { fields: [masterApprovals.stcRuleVersionId], references: [stcRuleVersions.id] }),
  reviewer: one(users, { fields: [masterApprovals.reviewerId], references: [users.id] }),
}));

export const modelRequestsRelations = relations(modelRequests, ({ one }) => ({
  company: one(companies, { fields: [modelRequests.companyId], references: [companies.id] }),
  requester: one(users, { fields: [modelRequests.requestedBy], references: [users.id] }),
  targetProduct: one(products, { fields: [modelRequests.targetProductId], references: [products.id], relationName: 'modelRequests_targetProduct' }),
  product: one(products, { fields: [modelRequests.productId], references: [products.id], relationName: 'modelRequests_product' }),
  job: one(jobs, { fields: [modelRequests.jobId], references: [jobs.id] }),
}));

export const productVerificationsRelations = relations(productVerifications, ({ one }) => ({
  product: one(products, { fields: [productVerifications.productId], references: [products.id] }),
  productVersion: one(productVersions, { fields: [productVerifications.productVersionId], references: [productVersions.id] }),
}));

export const productVersionsRelations = relations(productVersions, ({ one, many }) => ({
  product: one(products, { fields: [productVersions.productId], references: [products.id], relationName: 'productVersions_product' }),
  import: one(catalogueImports, { fields: [productVersions.importId], references: [catalogueImports.id] }),
  importRow: one(catalogueImportRows, { fields: [productVersions.importRowId], references: [catalogueImportRows.id] }),
  productVerifications: many(productVerifications),
  jobEquipment: many(jobEquipment),
  serialRecords: many(serialRecords),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  currentVersion: one(productVersions, { fields: [products.currentVersionId], references: [productVersions.id], relationName: 'products_currentVersion' }),
  catalogueImportChanges: many(catalogueImportChanges),
  catalogueImportRows: many(catalogueImportRows),
  modelRequests: many(modelRequests, { relationName: 'modelRequests_product' }),
  verifications: many(productVerifications),
  versions: many(productVersions, { relationName: 'productVersions_product' }),
  jobEquipment: many(jobEquipment),
  serialRecords: many(serialRecords),
}));

export const stcReferenceSourcesRelations = relations(stcReferenceSources, ({ many }) => ({
  testCases: many(stcRuleTestCases),
  ruleVersions: many(stcRuleVersions),
}));

export const stcRuleSetsRelations = relations(stcRuleSets, ({ many }) => ({
  versions: many(stcRuleVersions),
}));

export const stcRuleTestCasesRelations = relations(stcRuleTestCases, ({ one }) => ({
  ruleVersion: one(stcRuleVersions, { fields: [stcRuleTestCases.ruleVersionId], references: [stcRuleVersions.id] }),
  referenceSource: one(stcReferenceSources, { fields: [stcRuleTestCases.referenceSourceId], references: [stcReferenceSources.id] }),
  lastRun: one(stcRuleTestRuns, { fields: [stcRuleTestCases.lastRunId], references: [stcRuleTestRuns.id] }),
}));

export const stcRuleTestRunsRelations = relations(stcRuleTestRuns, ({ one }) => ({
  ruleVersion: one(stcRuleVersions, { fields: [stcRuleTestRuns.ruleVersionId], references: [stcRuleVersions.id] }),
}));

export const stcRuleVersionsRelations = relations(stcRuleVersions, ({ one, many }) => ({
  ruleSet: one(stcRuleSets, { fields: [stcRuleVersions.ruleSetId], references: [stcRuleSets.id] }),
  referenceSource: one(stcReferenceSources, { fields: [stcRuleVersions.referenceSourceId], references: [stcReferenceSources.id] }),
  basedOnVersion: one(stcRuleVersions, {
    fields: [stcRuleVersions.basedOnVersionId],
    references: [stcRuleVersions.id],
    relationName: 'stcRuleVersions_basedOnVersion',
  }),
  approvals: many(masterApprovals),
  testCases: many(stcRuleTestCases),
  testRuns: many(stcRuleTestRuns),
  stcEstimateComponents: many(stcEstimateComponents),
}));

export const taskAssignmentGroupsRelations = relations(taskAssignmentGroups, ({ one, many }) => ({
  templateVersion: one(templateVersions, { fields: [taskAssignmentGroups.templateVersionId], references: [templateVersions.id] }),
  definitions: many(taskDefinitions),
  jobAssignmentGroups: many(jobAssignmentGroups),
  jobTasks: many(jobTasks),
}));

export const taskDefinitionsRelations = relations(taskDefinitions, ({ one, many }) => ({
  templateVersion: one(templateVersions, { fields: [taskDefinitions.templateVersionId], references: [templateVersions.id] }),
  libraryItem: one(taskLibraryItems, {
    fields: [taskDefinitions.libraryItemId, taskDefinitions.code],
    references: [taskLibraryItems.id, taskLibraryItems.code],
  }),
  taskAssignmentGroup: one(taskAssignmentGroups, {
    fields: [taskDefinitions.templateVersionId, taskDefinitions.assignmentGroupCode],
    references: [taskAssignmentGroups.templateVersionId, taskAssignmentGroups.code],
  }),
  taskDependencies: many(taskDependencies, { relationName: 'taskDependencies_definition' }),
  jobTasks: many(jobTasks),
}));

export const taskDependenciesRelations = relations(taskDependencies, ({ one }) => ({
  definition: one(taskDefinitions, { fields: [taskDependencies.definitionId], references: [taskDefinitions.id], relationName: 'taskDependencies_definition' }),
  dependsOn: one(taskDefinitions, { fields: [taskDependencies.dependsOnId], references: [taskDefinitions.id], relationName: 'taskDependencies_dependsOn' }),
}));

export const taskLibraryItemsRelations = relations(taskLibraryItems, ({ one, many }) => ({
  firstPublishedVersion: one(templateVersions, { fields: [taskLibraryItems.firstPublishedVersionId], references: [templateVersions.id] }),
  definitions: many(taskDefinitions),
}));

export const taskTemplatesRelations = relations(taskTemplates, ({ one, many }) => ({
  currentPublishedVersion: one(templateVersions, {
    fields: [taskTemplates.currentPublishedVersionId],
    references: [templateVersions.id],
    relationName: 'taskTemplates_currentPublishedVersion',
  }),
  versions: many(templateVersions, { relationName: 'templateVersions_template' }),
}));

export const templateVersionsRelations = relations(templateVersions, ({ one, many }) => ({
  template: one(taskTemplates, { fields: [templateVersions.templateId], references: [taskTemplates.id], relationName: 'templateVersions_template' }),
  basedOnVersion: one(templateVersions, {
    fields: [templateVersions.basedOnVersionId],
    references: [templateVersions.id],
    relationName: 'templateVersions_basedOnVersion',
  }),
  approvals: many(masterApprovals),
  assignmentGroups: many(taskAssignmentGroups),
  definitions: many(taskDefinitions),
  jobAssignmentGroups: many(jobAssignmentGroups),
  jobTasks: many(jobTasks),
  jobs: many(jobs),
}));

export const customersRelations = relations(customers, ({ one, many }) => ({
  company: one(companies, { fields: [customers.companyId], references: [companies.id] }),
  jobs: many(jobs),
  sites: many(sites),
  signatureRequests: many(signatureRequests),
  signatures: many(signatures),
}));

export const fieldCheckInsRelations = relations(fieldCheckIns, ({ one, many }) => ({
  company: one(companies, { fields: [fieldCheckIns.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [fieldCheckIns.jobId], references: [jobs.id] }),
  site: one(sites, { fields: [fieldCheckIns.siteId], references: [sites.id] }),
  user: one(users, { fields: [fieldCheckIns.userId], references: [users.id] }),
  membership: one(memberships, { fields: [fieldCheckIns.membershipId], references: [memberships.id] }),
  device: one(devices, { fields: [fieldCheckIns.deviceId], references: [devices.id] }),
  siteReviewRequest: one(siteReviewRequests, {
    fields: [fieldCheckIns.siteReviewRequestId],
    references: [siteReviewRequests.id],
    relationName: 'fieldCheckIns_siteReviewRequest',
  }),
  sitePinHistory: one(sitePinHistory, {
    fields: [fieldCheckIns.siteId, fieldCheckIns.sitePinHistoryId],
    references: [sitePinHistory.siteId, sitePinHistory.id],
  }),
  jobTask: one(jobTasks, { fields: [fieldCheckIns.jobId, fieldCheckIns.jobTaskId], references: [jobTasks.jobId, jobTasks.id] }),
  visit: one(jobVisits, { fields: [fieldCheckIns.jobId, fieldCheckIns.visitId], references: [jobVisits.jobId, jobVisits.id] }),
  siteReviewRequests: many(siteReviewRequests, { relationName: 'siteReviewRequests_checkIn' }),
}));

export const fieldSubmissionsRelations = relations(fieldSubmissions, ({ one }) => ({
  company: one(companies, { fields: [fieldSubmissions.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [fieldSubmissions.jobId], references: [jobs.id], relationName: 'fieldSubmissions_job' }),
  submitter: one(users, { fields: [fieldSubmissions.submittedBy], references: [users.id] }),
  submittedByMembership: one(memberships, {
    fields: [fieldSubmissions.submittedByMembershipId],
    references: [memberships.id],
    relationName: 'fieldSubmissions_submittedByMembership',
  }),
  device: one(devices, { fields: [fieldSubmissions.deviceId], references: [devices.id] }),
  reviewerMembership: one(memberships, {
    fields: [fieldSubmissions.reviewerMembershipId],
    references: [memberships.id],
    relationName: 'fieldSubmissions_reviewerMembership',
  }),
  supersededBy: one(fieldSubmissions, {
    fields: [fieldSubmissions.supersededById],
    references: [fieldSubmissions.id],
    relationName: 'fieldSubmissions_supersededBy',
  }),
}));

export const jobAssignmentGroupsRelations = relations(jobAssignmentGroups, ({ one }) => ({
  company: one(companies, { fields: [jobAssignmentGroups.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobAssignmentGroups.jobId], references: [jobs.id] }),
  templateVersion: one(templateVersions, { fields: [jobAssignmentGroups.templateVersionId], references: [templateVersions.id] }),
  assigneeMembership: one(memberships, { fields: [jobAssignmentGroups.assigneeMembershipId], references: [memberships.id] }),
  taskAssignmentGroup: one(taskAssignmentGroups, {
    fields: [jobAssignmentGroups.templateVersionId, jobAssignmentGroups.groupCode],
    references: [taskAssignmentGroups.templateVersionId, taskAssignmentGroups.code],
  }),
}));

export const jobDuplicateWarningsRelations = relations(jobDuplicateWarnings, ({ one }) => ({
  company: one(companies, { fields: [jobDuplicateWarnings.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobDuplicateWarnings.jobId], references: [jobs.id], relationName: 'jobDuplicateWarnings_job' }),
  duplicateJob: one(jobs, { fields: [jobDuplicateWarnings.duplicateJobId], references: [jobs.id], relationName: 'jobDuplicateWarnings_duplicateJob' }),
}));

export const jobEquipmentRelations = relations(jobEquipment, ({ one, many }) => ({
  company: one(companies, { fields: [jobEquipment.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobEquipment.jobId], references: [jobs.id] }),
  product: one(products, { fields: [jobEquipment.productId], references: [products.id] }),
  productVersion: one(productVersions, { fields: [jobEquipment.productVersionId], references: [productVersions.id] }),
  slots: many(jobTaskSlots),
  tasks: many(jobTasks),
  serials: many(serialRecords),
}));

export const jobMaterialChangesRelations = relations(jobMaterialChanges, ({ one, many }) => ({
  company: one(companies, { fields: [jobMaterialChanges.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobMaterialChanges.jobId], references: [jobs.id] }),
  jobTemplateMigrations: many(jobTemplateMigrations),
}));

export const jobNumberSequencesRelations = relations(jobNumberSequences, ({ one }) => ({
  company: one(companies, { fields: [jobNumberSequences.companyId], references: [companies.id] }),
}));

export const jobPackageDownloadsRelations = relations(jobPackageDownloads, ({ one }) => ({
  company: one(companies, { fields: [jobPackageDownloads.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobPackageDownloads.jobId], references: [jobs.id] }),
  device: one(devices, { fields: [jobPackageDownloads.deviceId], references: [devices.id] }),
  membership: one(memberships, { fields: [jobPackageDownloads.membershipId], references: [memberships.id] }),
}));

export const jobReassignmentItemsRelations = relations(jobReassignmentItems, ({ one }) => ({
  company: one(companies, { fields: [jobReassignmentItems.companyId], references: [companies.id] }),
  reassignment: one(jobReassignments, { fields: [jobReassignmentItems.reassignmentId], references: [jobReassignments.id] }),
  job: one(jobs, { fields: [jobReassignmentItems.jobId], references: [jobs.id] }),
  jobTask: one(jobTasks, { fields: [jobReassignmentItems.jobTaskId], references: [jobTasks.id] }),
  fromMembership: one(memberships, {
    fields: [jobReassignmentItems.fromMembershipId],
    references: [memberships.id],
    relationName: 'jobReassignmentItems_fromMembership',
  }),
  toMembership: one(memberships, {
    fields: [jobReassignmentItems.toMembershipId],
    references: [memberships.id],
    relationName: 'jobReassignmentItems_toMembership',
  }),
}));

export const jobReassignmentsRelations = relations(jobReassignments, ({ one, many }) => ({
  company: one(companies, { fields: [jobReassignments.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobReassignments.jobId], references: [jobs.id] }),
  items: many(jobReassignmentItems),
}));

export const jobStateHistoryRelations = relations(jobStateHistory, ({ one }) => ({
  company: one(companies, { fields: [jobStateHistory.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobStateHistory.jobId], references: [jobs.id] }),
}));

export const jobTaskSlotsRelations = relations(jobTaskSlots, ({ one, many }) => ({
  company: one(companies, { fields: [jobTaskSlots.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobTaskSlots.jobId], references: [jobs.id] }),
  subjectMembership: one(memberships, { fields: [jobTaskSlots.subjectMembershipId], references: [memberships.id] }),
  jobTask: one(jobTasks, { fields: [jobTaskSlots.jobId, jobTaskSlots.jobTaskId], references: [jobTasks.jobId, jobTasks.id] }),
  jobEquipment: one(jobEquipment, { fields: [jobTaskSlots.jobId, jobTaskSlots.jobEquipmentId], references: [jobEquipment.jobId, jobEquipment.id] }),
  captureEvents: many(captureEvents),
  assets: many(evidenceAssets),
  serials: many(serialRecords),
  attemptItems: many(taskAttemptItems),
}));

export const jobTasksRelations = relations(jobTasks, ({ one, many }) => ({
  company: one(companies, { fields: [jobTasks.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobTasks.jobId], references: [jobs.id] }),
  taskDefinition: one(taskDefinitions, { fields: [jobTasks.taskDefinitionId], references: [taskDefinitions.id] }),
  templateVersion: one(templateVersions, { fields: [jobTasks.templateVersionId], references: [templateVersions.id] }),
  subjectMembership: one(memberships, { fields: [jobTasks.subjectMembershipId], references: [memberships.id], relationName: 'jobTasks_subjectMembership' }),
  assigneeMembership: one(memberships, { fields: [jobTasks.assigneeMembershipId], references: [memberships.id], relationName: 'jobTasks_assigneeMembership' }),
  taskAssignmentGroup: one(taskAssignmentGroups, {
    fields: [jobTasks.templateVersionId, jobTasks.assignmentGroupCode],
    references: [taskAssignmentGroups.templateVersionId, taskAssignmentGroups.code],
  }),
  jobEquipment: one(jobEquipment, { fields: [jobTasks.jobId, jobTasks.jobEquipmentId], references: [jobEquipment.jobId, jobEquipment.id] }),
  fieldCheckIns: many(fieldCheckIns),
  jobReassignmentItems: many(jobReassignmentItems),
  slots: many(jobTaskSlots),
  captureEvents: many(captureEvents),
  assets: many(evidenceAssets),
  reviewDecisions: many(reviewDecisions),
  reviewIssues: many(reviewIssues),
  reviewQueueItems: many(reviewQueueItems),
  serials: many(serialRecords),
  attemptItems: many(taskAttemptItems),
  attempts: many(taskAttempts),
  uploadSessions: many(uploadSessions),
  jobDocuments: many(jobDocuments),
  currentAttempt: one(taskAttempts, { fields: [jobTasks.currentAttemptId], references: [taskAttempts.id], relationName: 'jobTasks_currentAttempt' }),
}));

export const jobTeamRelations = relations(jobTeam, ({ one, many }) => ({
  company: one(companies, { fields: [jobTeam.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobTeam.jobId], references: [jobs.id] }),
  membership: one(memberships, { fields: [jobTeam.membershipId], references: [memberships.id] }),
  user: one(users, { fields: [jobTeam.userId], references: [users.id] }),
  credential: one(credentials, { fields: [jobTeam.credentialId], references: [credentials.id] }),
  jobVisitMembers: many(jobVisitMembers),
}));

export const jobExternalStatusEventsRelations = relations(jobExternalStatusEvents, ({ one }) => ({
  company: one(companies, { fields: [jobExternalStatusEvents.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobExternalStatusEvents.jobId], references: [jobs.id] }),
}));

export const jobTemplateMigrationsRelations = relations(jobTemplateMigrations, ({ one }) => ({
  company: one(companies, { fields: [jobTemplateMigrations.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobTemplateMigrations.jobId], references: [jobs.id] }),
  fromTemplateVersion: one(templateVersions, {
    fields: [jobTemplateMigrations.fromTemplateVersionId],
    references: [templateVersions.id],
    relationName: 'jobTemplateMigrations_fromTemplateVersion',
  }),
  toTemplateVersion: one(templateVersions, {
    fields: [jobTemplateMigrations.toTemplateVersionId],
    references: [templateVersions.id],
    relationName: 'jobTemplateMigrations_toTemplateVersion',
  }),
  materialChange: one(jobMaterialChanges, { fields: [jobTemplateMigrations.materialChangeId], references: [jobMaterialChanges.id] }),
}));

export const jobVisitMembersRelations = relations(jobVisitMembers, ({ one }) => ({
  company: one(companies, { fields: [jobVisitMembers.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobVisitMembers.jobId], references: [jobs.id] }),
  membership: one(memberships, { fields: [jobVisitMembers.membershipId], references: [memberships.id] }),
  jobTeam: one(jobTeam, { fields: [jobVisitMembers.jobTeamId], references: [jobTeam.id] }),
  visit: one(jobVisits, { fields: [jobVisitMembers.jobId, jobVisitMembers.visitId], references: [jobVisits.jobId, jobVisits.id] }),
}));

export const jobVisitsRelations = relations(jobVisits, ({ one, many }) => ({
  company: one(companies, { fields: [jobVisits.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobVisits.jobId], references: [jobs.id] }),
  fieldCheckIns: many(fieldCheckIns),
  jobVisitMembers: many(jobVisitMembers),
}));

export const jobsRelations = relations(jobs, ({ one, many }) => ({
  company: one(companies, { fields: [jobs.companyId], references: [companies.id] }),
  partner: one(companyPartners, { fields: [jobs.partnerId], references: [companyPartners.id], relationName: 'jobs_partner' }),
  retailer: one(companyPartners, { fields: [jobs.retailerId], references: [companyPartners.id], relationName: 'jobs_retailer' }),
  customer: one(customers, { fields: [jobs.customerId], references: [customers.id] }),
  site: one(sites, { fields: [jobs.siteId], references: [sites.id] }),
  accountManagerMembership: one(memberships, {
    fields: [jobs.accountManagerMembershipId],
    references: [memberships.id],
    relationName: 'jobs_accountManagerMembership',
  }),
  reviewerMembership: one(memberships, { fields: [jobs.reviewerMembershipId], references: [memberships.id], relationName: 'jobs_reviewerMembership' }),
  deemingRuleVersion: one(stcRuleVersions, { fields: [jobs.deemingRuleVersionId], references: [stcRuleVersions.id] }),
  templateVersion: one(templateVersions, { fields: [jobs.templateVersionId], references: [templateVersions.id] }),
  latestFieldSubmission: one(fieldSubmissions, {
    fields: [jobs.latestFieldSubmissionId],
    references: [fieldSubmissions.id],
    relationName: 'jobs_latestFieldSubmission',
  }),
  billingEvents: many(billingEvents),
  creditLedgerEntries: many(creditLedgerEntries),
  feeQuotes: many(feeQuotes),
  invoices: many(invoices),
  payments: many(payments),
  checkIns: many(fieldCheckIns),
  fieldSubmissions: many(fieldSubmissions, { relationName: 'fieldSubmissions_job' }),
  assignmentGroups: many(jobAssignmentGroups),
  duplicateWarnings: many(jobDuplicateWarnings, { relationName: 'jobDuplicateWarnings_job' }),
  equipment: many(jobEquipment),
  externalStatusEvents: many(jobExternalStatusEvents),
  materialChanges: many(jobMaterialChanges),
  packageDownloads: many(jobPackageDownloads),
  reassignmentItems: many(jobReassignmentItems),
  reassignments: many(jobReassignments),
  stateHistory: many(jobStateHistory),
  taskSlots: many(jobTaskSlots),
  tasks: many(jobTasks),
  team: many(jobTeam),
  templateMigrations: many(jobTemplateMigrations),
  visitMembers: many(jobVisitMembers),
  visits: many(jobVisits),
  sitePinHistory: many(sitePinHistory),
  siteReviewRequests: many(siteReviewRequests),
  captureEvents: many(captureEvents),
  evidenceAssets: many(evidenceAssets),
  evidenceExports: many(evidenceExports),
  reviewBulkDecisions: many(reviewBulkDecisions),
  reviewDecisions: many(reviewDecisions),
  issues: many(reviewIssues),
  reviewQueueItems: many(reviewQueueItems),
  serialRecords: many(serialRecords),
  taskAttemptItems: many(taskAttemptItems),
  taskAttempts: many(taskAttempts),
  uploadSessions: many(uploadSessions),
  declarations: many(jobDeclarations),
  documents: many(jobDocuments),
  reports: many(reportExports),
  signatureRequests: many(signatureRequests),
  signatures: many(signatures),
  signingRenewalRequests: many(signingRenewalRequests),
  estimates: many(stcEstimates),
  messageDeliveries: many(messageDeliveries),
  notifications: many(notifications),
  currentEstimate: one(stcEstimates, { fields: [jobs.currentEstimateId], references: [stcEstimates.id], relationName: 'jobs_currentEstimate' }),
}));

export const sitePinHistoryRelations = relations(sitePinHistory, ({ one, many }) => ({
  company: one(companies, { fields: [sitePinHistory.companyId], references: [companies.id] }),
  site: one(sites, { fields: [sitePinHistory.siteId], references: [sites.id], relationName: 'sitePinHistory_site' }),
  job: one(jobs, { fields: [sitePinHistory.jobId], references: [jobs.id] }),
  siteReviewRequest: one(siteReviewRequests, {
    fields: [sitePinHistory.siteReviewRequestId],
    references: [siteReviewRequests.id],
    relationName: 'sitePinHistory_siteReviewRequest',
  }),
  changedByMembership: one(memberships, { fields: [sitePinHistory.changedByMembershipId], references: [memberships.id] }),
  fieldCheckIns: many(fieldCheckIns),
  siteReviewRequests: many(siteReviewRequests, { relationName: 'siteReviewRequests_sitePinHistory' }),
  evidenceAssets: many(evidenceAssets),
}));

export const siteReviewRequestsRelations = relations(siteReviewRequests, ({ one, many }) => ({
  company: one(companies, { fields: [siteReviewRequests.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [siteReviewRequests.jobId], references: [jobs.id] }),
  site: one(sites, { fields: [siteReviewRequests.siteId], references: [sites.id] }),
  raiser: one(users, { fields: [siteReviewRequests.raisedBy], references: [users.id] }),
  membership: one(memberships, { fields: [siteReviewRequests.membershipId], references: [memberships.id] }),
  device: one(devices, { fields: [siteReviewRequests.deviceId], references: [devices.id] }),
  checkIn: one(fieldCheckIns, { fields: [siteReviewRequests.checkInId], references: [fieldCheckIns.id], relationName: 'siteReviewRequests_checkIn' }),
  sitePinHistory: one(sitePinHistory, {
    fields: [siteReviewRequests.siteId, siteReviewRequests.sitePinHistoryId],
    references: [sitePinHistory.siteId, sitePinHistory.id],
    relationName: 'siteReviewRequests_sitePinHistory',
  }),
  fieldCheckIns: many(fieldCheckIns, { relationName: 'fieldCheckIns_siteReviewRequest' }),
  pinChanges: many(sitePinHistory, { relationName: 'sitePinHistory_siteReviewRequest' }),
  assets: many(evidenceAssets),
  reviewIssues: many(reviewIssues),
}));

export const sitesRelations = relations(sites, ({ one, many }) => ({
  company: one(companies, { fields: [sites.companyId], references: [companies.id] }),
  customer: one(customers, { fields: [sites.customerId], references: [customers.id] }),
  currentPin: one(sitePinHistory, {
    fields: [sites.id, sites.currentPinHistoryId],
    references: [sitePinHistory.siteId, sitePinHistory.id],
    relationName: 'sites_currentPin',
  }),
  fieldCheckIns: many(fieldCheckIns),
  jobs: many(jobs),
  pins: many(sitePinHistory, { relationName: 'sitePinHistory_site' }),
  siteReviewRequests: many(siteReviewRequests),
}));

export const captureEventsRelations = relations(captureEvents, ({ one }) => ({
  company: one(companies, { fields: [captureEvents.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [captureEvents.jobId], references: [jobs.id] }),
  attempt: one(taskAttempts, { fields: [captureEvents.attemptId], references: [taskAttempts.id] }),
  membership: one(memberships, { fields: [captureEvents.membershipId], references: [memberships.id] }),
  device: one(devices, { fields: [captureEvents.deviceId], references: [devices.id] }),
  jobTask: one(jobTasks, { fields: [captureEvents.jobId, captureEvents.jobTaskId], references: [jobTasks.jobId, jobTasks.id] }),
  jobTaskSlot: one(jobTaskSlots, { fields: [captureEvents.jobTaskId, captureEvents.slotNo], references: [jobTaskSlots.jobTaskId, jobTaskSlots.slotNo] }),
}));

export const evidenceAssetsRelations = relations(evidenceAssets, ({ one, many }) => ({
  company: one(companies, { fields: [evidenceAssets.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [evidenceAssets.jobId], references: [jobs.id] }),
  uploadSession: one(uploadSessions, { fields: [evidenceAssets.uploadSessionId], references: [uploadSessions.id] }),
  recoveryGrant: one(evidenceRecoveryGrants, { fields: [evidenceAssets.recoveryGrantId], references: [evidenceRecoveryGrants.id] }),
  membership: one(memberships, { fields: [evidenceAssets.membershipId], references: [memberships.id] }),
  device: one(devices, { fields: [evidenceAssets.deviceId], references: [devices.id] }),
  sitePinHistory: one(sitePinHistory, { fields: [evidenceAssets.sitePinHistoryId], references: [sitePinHistory.id] }),
  capturedTemplateVersion: one(templateVersions, { fields: [evidenceAssets.capturedTemplateVersionId], references: [templateVersions.id] }),
  siteReviewRequest: one(siteReviewRequests, { fields: [evidenceAssets.siteReviewRequestId], references: [siteReviewRequests.id] }),
  supersededByAsset: one(evidenceAssets, {
    fields: [evidenceAssets.supersededByAssetId],
    references: [evidenceAssets.id],
    relationName: 'evidenceAssets_supersededByAsset',
  }),
  jobTask: one(jobTasks, { fields: [evidenceAssets.jobId, evidenceAssets.jobTaskId], references: [jobTasks.jobId, jobTasks.id] }),
  jobTaskSlot: one(jobTaskSlots, { fields: [evidenceAssets.jobTaskId, evidenceAssets.slotNo], references: [jobTaskSlots.jobTaskId, jobTaskSlots.slotNo] }),
  attempt: one(taskAttempts, { fields: [evidenceAssets.attemptId, evidenceAssets.jobTaskId], references: [taskAttempts.id, taskAttempts.jobTaskId] }),
  evidenceExportItems: many(evidenceExportItems),
  reviewDecisions: many(reviewDecisions),
  reviewIssues: many(reviewIssues),
  taskAttemptItems: many(taskAttemptItems),
}));

export const evidenceExportItemsRelations = relations(evidenceExportItems, ({ one }) => ({
  company: one(companies, { fields: [evidenceExportItems.companyId], references: [companies.id] }),
  export: one(evidenceExports, { fields: [evidenceExportItems.exportId], references: [evidenceExports.id] }),
  asset: one(evidenceAssets, { fields: [evidenceExportItems.assetId], references: [evidenceAssets.id] }),
}));

export const evidenceExportsRelations = relations(evidenceExports, ({ one, many }) => ({
  company: one(companies, { fields: [evidenceExports.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [evidenceExports.jobId], references: [jobs.id] }),
  items: many(evidenceExportItems),
}));

export const reviewBulkDecisionsRelations = relations(reviewBulkDecisions, ({ one, many }) => ({
  company: one(companies, { fields: [reviewBulkDecisions.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [reviewBulkDecisions.jobId], references: [jobs.id] }),
  decisions: many(reviewDecisions),
}));

export const reviewDecisionsRelations = relations(reviewDecisions, ({ one }) => ({
  company: one(companies, { fields: [reviewDecisions.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [reviewDecisions.jobId], references: [jobs.id] }),
  jobTask: one(jobTasks, { fields: [reviewDecisions.jobTaskId], references: [jobTasks.id] }),
  attempt: one(taskAttempts, { fields: [reviewDecisions.attemptId], references: [taskAttempts.id] }),
  asset: one(evidenceAssets, { fields: [reviewDecisions.assetId], references: [evidenceAssets.id] }),
  serialRecord: one(serialRecords, { fields: [reviewDecisions.serialRecordId], references: [serialRecords.id] }),
  document: one(jobDocuments, { fields: [reviewDecisions.documentId], references: [jobDocuments.id] }),
  issue: one(reviewIssues, { fields: [reviewDecisions.issueId], references: [reviewIssues.id] }),
  bulkDecision: one(reviewBulkDecisions, { fields: [reviewDecisions.bulkDecisionId], references: [reviewBulkDecisions.id] }),
  reviewerMembership: one(memberships, { fields: [reviewDecisions.reviewerMembershipId], references: [memberships.id] }),
}));

export const reviewIssuesRelations = relations(reviewIssues, ({ one, many }) => ({
  company: one(companies, { fields: [reviewIssues.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [reviewIssues.jobId], references: [jobs.id] }),
  asset: one(evidenceAssets, { fields: [reviewIssues.assetId], references: [evidenceAssets.id] }),
  serialRecord: one(serialRecords, { fields: [reviewIssues.serialRecordId], references: [serialRecords.id] }),
  document: one(jobDocuments, { fields: [reviewIssues.documentId], references: [jobDocuments.id], relationName: 'reviewIssues_document' }),
  signatureRequest: one(signatureRequests, { fields: [reviewIssues.signatureRequestId], references: [signatureRequests.id] }),
  siteReviewRequest: one(siteReviewRequests, { fields: [reviewIssues.siteReviewRequestId], references: [siteReviewRequests.id] }),
  ownerMembership: one(memberships, { fields: [reviewIssues.ownerMembershipId], references: [memberships.id], relationName: 'reviewIssues_ownerMembership' }),
  reviewerMembership: one(memberships, {
    fields: [reviewIssues.reviewerMembershipId],
    references: [memberships.id],
    relationName: 'reviewIssues_reviewerMembership',
  }),
  raisedByMembership: one(memberships, {
    fields: [reviewIssues.raisedByMembershipId],
    references: [memberships.id],
    relationName: 'reviewIssues_raisedByMembership',
  }),
  device: one(devices, { fields: [reviewIssues.deviceId], references: [devices.id] }),
  resubmittedDocument: one(jobDocuments, {
    fields: [reviewIssues.resubmittedDocumentId],
    references: [jobDocuments.id],
    relationName: 'reviewIssues_resubmittedDocument',
  }),
  escalatedFromIssue: one(reviewIssues, {
    fields: [reviewIssues.escalatedFromIssueId],
    references: [reviewIssues.id],
    relationName: 'reviewIssues_escalatedFromIssue',
  }),
  jobTask: one(jobTasks, { fields: [reviewIssues.jobId, reviewIssues.jobTaskId], references: [jobTasks.jobId, jobTasks.id] }),
  attempt: one(taskAttempts, {
    fields: [reviewIssues.attemptId, reviewIssues.jobTaskId],
    references: [taskAttempts.id, taskAttempts.jobTaskId],
    relationName: 'reviewIssues_attempt',
  }),
  resubmittedAttempt: one(taskAttempts, {
    fields: [reviewIssues.resubmittedAttemptId, reviewIssues.jobTaskId],
    references: [taskAttempts.id, taskAttempts.jobTaskId],
    relationName: 'reviewIssues_resubmittedAttempt',
  }),
  decisions: many(reviewDecisions),
  taskAttempts: many(taskAttempts, { relationName: 'taskAttempts_issue' }),
}));

export const reviewQueueItemsRelations = relations(reviewQueueItems, ({ one }) => ({
  company: one(companies, { fields: [reviewQueueItems.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [reviewQueueItems.jobId], references: [jobs.id] }),
  jobTask: one(jobTasks, { fields: [reviewQueueItems.jobTaskId], references: [jobTasks.id] }),
  reviewerMembership: one(memberships, { fields: [reviewQueueItems.reviewerMembershipId], references: [memberships.id] }),
}));

export const serialRecordsRelations = relations(serialRecords, ({ one, many }) => ({
  company: one(companies, { fields: [serialRecords.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [serialRecords.jobId], references: [jobs.id] }),
  product: one(products, { fields: [serialRecords.productId], references: [products.id] }),
  frameAsset: one(evidenceAssets, { fields: [serialRecords.frameAssetId], references: [evidenceAssets.id], relationName: 'serialRecords_frameAsset' }),
  labelAsset: one(evidenceAssets, { fields: [serialRecords.labelAssetId], references: [evidenceAssets.id], relationName: 'serialRecords_labelAsset' }),
  productVersion: one(productVersions, { fields: [serialRecords.productVersionId], references: [productVersions.id] }),
  membership: one(memberships, { fields: [serialRecords.membershipId], references: [memberships.id] }),
  device: one(devices, { fields: [serialRecords.deviceId], references: [devices.id] }),
  supersededBy: one(serialRecords, { fields: [serialRecords.supersededById], references: [serialRecords.id], relationName: 'serialRecords_supersededBy' }),
  duplicateOf: one(serialRecords, {
    fields: [serialRecords.companyId, serialRecords.duplicateOfId],
    references: [serialRecords.companyId, serialRecords.id],
    relationName: 'serialRecords_duplicateOf',
  }),
  attempt: one(taskAttempts, { fields: [serialRecords.attemptId, serialRecords.jobTaskId], references: [taskAttempts.id, taskAttempts.jobTaskId] }),
  jobTask: one(jobTasks, { fields: [serialRecords.jobId, serialRecords.jobTaskId], references: [jobTasks.jobId, jobTasks.id] }),
  jobEquipment: one(jobEquipment, { fields: [serialRecords.jobId, serialRecords.jobEquipmentId], references: [jobEquipment.jobId, jobEquipment.id] }),
  jobTaskSlot: one(jobTaskSlots, { fields: [serialRecords.jobTaskId, serialRecords.slotNo], references: [jobTaskSlots.jobTaskId, jobTaskSlots.slotNo] }),
  reviewDecisions: many(reviewDecisions),
  reviewIssues: many(reviewIssues),
  taskAttemptItems: many(taskAttemptItems),
}));

export const taskAttemptItemsRelations = relations(taskAttemptItems, ({ one }) => ({
  company: one(companies, { fields: [taskAttemptItems.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [taskAttemptItems.jobId], references: [jobs.id] }),
  asset: one(evidenceAssets, { fields: [taskAttemptItems.assetId], references: [evidenceAssets.id] }),
  serialRecord: one(serialRecords, { fields: [taskAttemptItems.serialRecordId], references: [serialRecords.id] }),
  carriedFromAttempt: one(taskAttempts, {
    fields: [taskAttemptItems.carriedFromAttemptId],
    references: [taskAttempts.id],
    relationName: 'taskAttemptItems_carriedFromAttempt',
  }),
  jobTask: one(jobTasks, { fields: [taskAttemptItems.jobId, taskAttemptItems.jobTaskId], references: [jobTasks.jobId, jobTasks.id] }),
  attempt: one(taskAttempts, {
    fields: [taskAttemptItems.attemptId, taskAttemptItems.jobTaskId],
    references: [taskAttempts.id, taskAttempts.jobTaskId],
    relationName: 'taskAttemptItems_attempt',
  }),
  jobTaskSlot: one(jobTaskSlots, { fields: [taskAttemptItems.jobTaskId, taskAttemptItems.slotNo], references: [jobTaskSlots.jobTaskId, jobTaskSlots.slotNo] }),
}));

export const taskAttemptsRelations = relations(taskAttempts, ({ one, many }) => ({
  company: one(companies, { fields: [taskAttempts.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [taskAttempts.jobId], references: [jobs.id] }),
  membership: one(memberships, { fields: [taskAttempts.membershipId], references: [memberships.id], relationName: 'taskAttempts_membership' }),
  device: one(devices, { fields: [taskAttempts.deviceId], references: [devices.id] }),
  correctionOfAttempt: one(taskAttempts, {
    fields: [taskAttempts.correctionOfAttemptId],
    references: [taskAttempts.id],
    relationName: 'taskAttempts_correctionOfAttempt',
  }),
  reviewerMembership: one(memberships, {
    fields: [taskAttempts.reviewerMembershipId],
    references: [memberships.id],
    relationName: 'taskAttempts_reviewerMembership',
  }),
  capturedTemplateVersion: one(templateVersions, { fields: [taskAttempts.capturedTemplateVersionId], references: [templateVersions.id] }),
  supersededByAttempt: one(taskAttempts, {
    fields: [taskAttempts.supersededByAttemptId],
    references: [taskAttempts.id],
    relationName: 'taskAttempts_supersededByAttempt',
  }),
  jobTask: one(jobTasks, { fields: [taskAttempts.jobId, taskAttempts.jobTaskId], references: [jobTasks.jobId, jobTasks.id] }),
  issue: one(reviewIssues, {
    fields: [taskAttempts.issueId, taskAttempts.jobTaskId],
    references: [reviewIssues.id, reviewIssues.jobTaskId],
    relationName: 'taskAttempts_issue',
  }),
  captureEvents: many(captureEvents),
  assets: many(evidenceAssets),
  reviewDecisions: many(reviewDecisions),
  reviewIssues: many(reviewIssues, { relationName: 'reviewIssues_attempt' }),
  serials: many(serialRecords),
  items: many(taskAttemptItems, { relationName: 'taskAttemptItems_attempt' }),
}));

export const uploadSessionPartsRelations = relations(uploadSessionParts, ({ one }) => ({
  company: one(companies, { fields: [uploadSessionParts.companyId], references: [companies.id] }),
  uploadSession: one(uploadSessions, { fields: [uploadSessionParts.uploadSessionId], references: [uploadSessions.id] }),
}));

export const uploadSessionsRelations = relations(uploadSessions, ({ one, many }) => ({
  company: one(companies, { fields: [uploadSessions.companyId], references: [companies.id] }),
  user: one(users, { fields: [uploadSessions.userId], references: [users.id] }),
  device: one(devices, { fields: [uploadSessions.deviceId], references: [devices.id] }),
  job: one(jobs, { fields: [uploadSessions.jobId], references: [jobs.id] }),
  jobTask: one(jobTasks, { fields: [uploadSessions.jobId, uploadSessions.jobTaskId], references: [jobTasks.jobId, jobTasks.id] }),
  evidenceAssets: many(evidenceAssets),
  parts: many(uploadSessionParts),
  recoveryGrant: one(evidenceRecoveryGrants, { fields: [uploadSessions.recoveryGrantId], references: [evidenceRecoveryGrants.id] }),
}));

export const evidenceRecoveryGrantsRelations = relations(evidenceRecoveryGrants, ({ one, many }) => ({
  company: one(companies, { fields: [evidenceRecoveryGrants.companyId], references: [companies.id] }),
  user: one(users, { fields: [evidenceRecoveryGrants.userId], references: [users.id], relationName: 'evidenceRecoveryGrants_user' }),
  membership: one(memberships, { fields: [evidenceRecoveryGrants.membershipId], references: [memberships.id], relationName: 'evidenceRecoveryGrants_membership' }),
  device: one(devices, { fields: [evidenceRecoveryGrants.deviceId], references: [devices.id] }),
  job: one(jobs, { fields: [evidenceRecoveryGrants.jobId], references: [jobs.id] }),
  grantedByUser: one(users, { fields: [evidenceRecoveryGrants.grantedBy], references: [users.id], relationName: 'evidenceRecoveryGrants_grantedBy' }),
  grantedByMembership: one(memberships, {
    fields: [evidenceRecoveryGrants.grantedByMembershipId],
    references: [memberships.id],
    relationName: 'evidenceRecoveryGrants_grantedByMembership',
  }),
  uploadSessions: many(uploadSessions),
  evidenceAssets: many(evidenceAssets),
}));

export const jobDeclarationsRelations = relations(jobDeclarations, ({ one, many }) => ({
  company: one(companies, { fields: [jobDeclarations.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobDeclarations.jobId], references: [jobs.id] }),
  declarationTemplate: one(declarationTemplates, { fields: [jobDeclarations.declarationTemplateId], references: [declarationTemplates.id] }),
  supersededByMaterialChange: one(jobMaterialChanges, { fields: [jobDeclarations.supersededByMaterialChangeId], references: [jobMaterialChanges.id] }),
  requests: many(signatureRequests),
  signatures: many(signatures),
}));

export const jobDocumentsRelations = relations(jobDocuments, ({ one, many }) => ({
  company: one(companies, { fields: [jobDocuments.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [jobDocuments.jobId], references: [jobs.id] }),
  supersedesDocument: one(jobDocuments, {
    fields: [jobDocuments.supersedesDocumentId],
    references: [jobDocuments.id],
    relationName: 'jobDocuments_supersedesDocument',
  }),
  device: one(devices, { fields: [jobDocuments.deviceId], references: [devices.id] }),
  jobTask: one(jobTasks, { fields: [jobDocuments.jobTaskId], references: [jobTasks.id] }),
  submittedByUser: one(users, { fields: [jobDocuments.submittedByUserId], references: [users.id] }),
  supersededByDocument: one(jobDocuments, {
    fields: [jobDocuments.supersededByDocumentId],
    references: [jobDocuments.id],
    relationName: 'jobDocuments_supersededByDocument',
  }),
  reviewDecisions: many(reviewDecisions),
  reviewIssues: many(reviewIssues, { relationName: 'reviewIssues_document' }),
}));

export const reportExportsRelations = relations(reportExports, ({ one }) => ({
  company: one(companies, { fields: [reportExports.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [reportExports.jobId], references: [jobs.id] }),
  billingEvent: one(billingEvents, { fields: [reportExports.billingEventId], references: [billingEvents.id] }),
  estimate: one(stcEstimates, { fields: [reportExports.estimateId], references: [stcEstimates.id] }),
  supersededByReport: one(reportExports, {
    fields: [reportExports.supersededByReportId],
    references: [reportExports.id],
    relationName: 'reportExports_supersededByReport',
  }),
  supersededByMaterialChange: one(jobMaterialChanges, { fields: [reportExports.supersededByMaterialChangeId], references: [jobMaterialChanges.id] }),
}));

export const signatureRequestsRelations = relations(signatureRequests, ({ one, many }) => ({
  company: one(companies, { fields: [signatureRequests.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [signatureRequests.jobId], references: [jobs.id] }),
  jobDeclaration: one(jobDeclarations, { fields: [signatureRequests.jobDeclarationId], references: [jobDeclarations.id] }),
  signerUser: one(users, { fields: [signatureRequests.signerUserId], references: [users.id] }),
  signerMembership: one(memberships, { fields: [signatureRequests.signerMembershipId], references: [memberships.id] }),
  customer: one(customers, { fields: [signatureRequests.customerId], references: [customers.id] }),
  declarationTemplate: one(declarationTemplates, { fields: [signatureRequests.declarationTemplateId], references: [declarationTemplates.id] }),
  invalidatedByMaterialChange: one(jobMaterialChanges, { fields: [signatureRequests.invalidatedByMaterialChangeId], references: [jobMaterialChanges.id] }),
  supersededByRequest: one(signatureRequests, {
    fields: [signatureRequests.supersededByRequestId],
    references: [signatureRequests.id],
    relationName: 'signatureRequests_supersededByRequest',
  }),
  reviewIssues: many(reviewIssues),
  signatures: many(signatures),
  renewalRequests: many(signingRenewalRequests),
  tokens: many(signingTokens),
  signature: one(signatures, { fields: [signatureRequests.id], references: [signatures.signatureRequestId], relationName: 'signatureRequests_signature' }),
  orderException: one(signatureOrderExceptions, {
    fields: [signatureRequests.orderExceptionId],
    references: [signatureOrderExceptions.id],
    relationName: 'signatureRequests_orderException',
  }),
  orderExceptions: many(signatureOrderExceptions, { relationName: 'signatureOrderExceptions_signatureRequest' }),
}));

export const signatureOrderExceptionsRelations = relations(signatureOrderExceptions, ({ one }) => ({
  company: one(companies, { fields: [signatureOrderExceptions.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [signatureOrderExceptions.jobId], references: [jobs.id] }),
  signatureRequest: one(signatureRequests, {
    fields: [signatureOrderExceptions.signatureRequestId],
    references: [signatureRequests.id],
    relationName: 'signatureOrderExceptions_signatureRequest',
  }),
  requestedByMembership: one(memberships, {
    fields: [signatureOrderExceptions.requestedByMembershipId],
    references: [memberships.id],
    relationName: 'signatureOrderExceptions_requestedByMembership',
  }),
  decidedByMembership: one(memberships, {
    fields: [signatureOrderExceptions.decidedByMembershipId],
    references: [memberships.id],
    relationName: 'signatureOrderExceptions_decidedByMembership',
  }),
  revokedByMaterialChange: one(jobMaterialChanges, { fields: [signatureOrderExceptions.revokedByMaterialChangeId], references: [jobMaterialChanges.id] }),
}));

export const signaturesRelations = relations(signatures, ({ one }) => ({
  company: one(companies, { fields: [signatures.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [signatures.jobId], references: [jobs.id] }),
  signatureRequest: one(signatureRequests, { fields: [signatures.signatureRequestId], references: [signatureRequests.id] }),
  jobDeclaration: one(jobDeclarations, { fields: [signatures.jobDeclarationId], references: [jobDeclarations.id] }),
  signerUser: one(users, { fields: [signatures.signerUserId], references: [users.id], relationName: 'signatures_signerUser' }),
  signerMembership: one(memberships, { fields: [signatures.signerMembershipId], references: [memberships.id] }),
  customer: one(customers, { fields: [signatures.customerId], references: [customers.id] }),
  signingToken: one(signingTokens, { fields: [signatures.signingTokenId], references: [signingTokens.id] }),
  witnessUser: one(users, { fields: [signatures.witnessUserId], references: [users.id], relationName: 'signatures_witnessUser' }),
  device: one(devices, { fields: [signatures.deviceId], references: [devices.id] }),
  invalidatedByMaterialChange: one(jobMaterialChanges, { fields: [signatures.invalidatedByMaterialChangeId], references: [jobMaterialChanges.id] }),
}));

export const signingRenewalRequestsRelations = relations(signingRenewalRequests, ({ one }) => ({
  company: one(companies, { fields: [signingRenewalRequests.companyId], references: [companies.id] }),
  signingToken: one(signingTokens, { fields: [signingRenewalRequests.signingTokenId], references: [signingTokens.id] }),
  signatureRequest: one(signatureRequests, { fields: [signingRenewalRequests.signatureRequestId], references: [signatureRequests.id] }),
  job: one(jobs, { fields: [signingRenewalRequests.jobId], references: [jobs.id] }),
}));

export const signingTokensRelations = relations(signingTokens, ({ one, many }) => ({
  company: one(companies, { fields: [signingTokens.companyId], references: [companies.id] }),
  signatureRequest: one(signatureRequests, { fields: [signingTokens.signatureRequestId], references: [signatureRequests.id] }),
  witnessUser: one(users, { fields: [signingTokens.witnessUserId], references: [users.id] }),
  handoverDevice: one(devices, { fields: [signingTokens.handoverDeviceId], references: [devices.id] }),
  signatures: many(signatures),
  renewalRequests: many(signingRenewalRequests),
  fileAccessLog: many(fileAccessLog),
  deliveries: many(messageDeliveries),
}));

export const stcEstimateComponentsRelations = relations(stcEstimateComponents, ({ one }) => ({
  company: one(companies, { fields: [stcEstimateComponents.companyId], references: [companies.id] }),
  estimate: one(stcEstimates, { fields: [stcEstimateComponents.estimateId], references: [stcEstimates.id] }),
  ruleVersion: one(stcRuleVersions, { fields: [stcEstimateComponents.ruleVersionId], references: [stcRuleVersions.id] }),
}));

export const stcEstimatesRelations = relations(stcEstimates, ({ one, many }) => ({
  company: one(companies, { fields: [stcEstimates.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [stcEstimates.jobId], references: [jobs.id] }),
  pvRuleVersion: one(stcRuleVersions, { fields: [stcEstimates.pvRuleVersionId], references: [stcRuleVersions.id], relationName: 'stcEstimates_pvRuleVersion' }),
  batteryRuleVersion: one(stcRuleVersions, {
    fields: [stcEstimates.batteryRuleVersionId],
    references: [stcRuleVersions.id],
    relationName: 'stcEstimates_batteryRuleVersion',
  }),
  planVersion: one(planVersions, { fields: [stcEstimates.planVersionId], references: [planVersions.id] }),
  previousEstimate: one(stcEstimates, {
    fields: [stcEstimates.previousEstimateId],
    references: [stcEstimates.id],
    relationName: 'stcEstimates_previousEstimate',
  }),
  invalidatedByMaterialChange: one(jobMaterialChanges, { fields: [stcEstimates.invalidatedByMaterialChangeId], references: [jobMaterialChanges.id] }),
  supersededByEstimate: one(stcEstimates, {
    fields: [stcEstimates.supersededByEstimateId],
    references: [stcEstimates.id],
    relationName: 'stcEstimates_supersededByEstimate',
  }),
  feeQuotes: many(feeQuotes),
  reportExports: many(reportExports),
  components: many(stcEstimateComponents),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  supportGrant: one(supportGrants, { fields: [auditLogs.supportGrantId], references: [supportGrants.id] }),
}));

export const dataExportsRelations = relations(dataExports, ({ one }) => ({
  company: one(companies, { fields: [dataExports.companyId], references: [companies.id] }),
  membership: one(memberships, { fields: [dataExports.membershipId], references: [memberships.id] }),
}));

export const reminderDispatchesRelations = relations(reminderDispatches, ({ one }) => ({
  company: one(companies, { fields: [reminderDispatches.companyId], references: [companies.id] }),
  rule: one(notificationRules, { fields: [reminderDispatches.triggerKey], references: [notificationRules.triggerKey] }),
  job: one(jobs, { fields: [reminderDispatches.jobId], references: [jobs.id] }),
  recipientUser: one(users, { fields: [reminderDispatches.recipientUserId], references: [users.id] }),
}));

export const fileScansRelations = relations(fileScans, ({ one }) => ({
  company: one(companies, { fields: [fileScans.companyId], references: [companies.id] }),
}));

export const quarantinedFilesRelations = relations(quarantinedFiles, ({ one }) => ({
  company: one(companies, { fields: [quarantinedFiles.companyId], references: [companies.id] }),
  job: one(jobs, { fields: [quarantinedFiles.jobId], references: [jobs.id] }),
  scan: one(fileScans, { fields: [quarantinedFiles.scanId], references: [fileScans.id], relationName: 'quarantinedFiles_scan' }),
  releaseScan: one(fileScans, { fields: [quarantinedFiles.releaseScanId], references: [fileScans.id], relationName: 'quarantinedFiles_releaseScan' }),
}));

export const privacyRequestsRelations = relations(privacyRequests, ({ one, many }) => ({
  company: one(companies, { fields: [privacyRequests.companyId], references: [companies.id] }),
  customer: one(customers, { fields: [privacyRequests.customerId], references: [customers.id] }),
  events: many(privacyRequestEvents),
}));

export const privacyRequestEventsRelations = relations(privacyRequestEvents, ({ one }) => ({
  company: one(companies, { fields: [privacyRequestEvents.companyId], references: [companies.id] }),
  request: one(privacyRequests, { fields: [privacyRequestEvents.requestId], references: [privacyRequests.id] }),
}));

export const legalHoldsRelations = relations(legalHolds, ({ one }) => ({
  company: one(companies, { fields: [legalHolds.companyId], references: [companies.id] }),
  customer: one(customers, { fields: [legalHolds.customerId], references: [customers.id] }),
  job: one(jobs, { fields: [legalHolds.jobId], references: [jobs.id] }),
}));

export const lawfulAccessLogRelations = relations(lawfulAccessLog, ({ one }) => ({
  company: one(companies, { fields: [lawfulAccessLog.companyId], references: [companies.id] }),
  customer: one(customers, { fields: [lawfulAccessLog.customerId], references: [customers.id] }),
  job: one(jobs, { fields: [lawfulAccessLog.jobId], references: [jobs.id] }),
  correctsEntry: one(lawfulAccessLog, { fields: [lawfulAccessLog.correctsEntryId], references: [lawfulAccessLog.id], relationName: 'lawfulAccessLog_correctsEntry' }),
}));

export const fileAccessLogRelations = relations(fileAccessLog, ({ one }) => ({
  company: one(companies, { fields: [fileAccessLog.companyId], references: [companies.id] }),
  membership: one(memberships, { fields: [fileAccessLog.membershipId], references: [memberships.id] }),
  supportGrant: one(supportGrants, { fields: [fileAccessLog.supportGrantId], references: [supportGrants.id] }),
  signingToken: one(signingTokens, { fields: [fileAccessLog.signingTokenId], references: [signingTokens.id] }),
  device: one(devices, { fields: [fileAccessLog.deviceId], references: [devices.id] }),
}));

export const messageDeliveriesRelations = relations(messageDeliveries, ({ one }) => ({
  company: one(companies, { fields: [messageDeliveries.companyId], references: [companies.id] }),
  rule: one(notificationRules, { fields: [messageDeliveries.triggerKey], references: [notificationRules.triggerKey] }),
  templateVersion: one(messageTemplateVersions, { fields: [messageDeliveries.templateVersionId], references: [messageTemplateVersions.id] }),
  recipientUser: one(users, { fields: [messageDeliveries.recipientUserId], references: [users.id] }),
  notification: one(notifications, { fields: [messageDeliveries.notificationId], references: [notifications.id] }),
  signingToken: one(signingTokens, { fields: [messageDeliveries.signingTokenId], references: [signingTokens.id] }),
  job: one(jobs, { fields: [messageDeliveries.jobId], references: [jobs.id] }),
}));

export const messageTemplateVersionsRelations = relations(messageTemplateVersions, ({ one, many }) => ({
  template: one(messageTemplates, { fields: [messageTemplateVersions.templateId], references: [messageTemplates.id] }),
  basedOnVersion: one(messageTemplateVersions, {
    fields: [messageTemplateVersions.basedOnVersionId],
    references: [messageTemplateVersions.id],
    relationName: 'messageTemplateVersions_basedOnVersion',
  }),
  deliveries: many(messageDeliveries),
}));

export const messageTemplatesRelations = relations(messageTemplates, ({ many }) => ({
  versions: many(messageTemplateVersions),
  notificationRules: many(notificationRules),
}));

export const notificationPoliciesRelations = relations(notificationPolicies, ({ one }) => ({
  company: one(companies, { fields: [notificationPolicies.companyId], references: [companies.id] }),
  rule: one(notificationRules, { fields: [notificationPolicies.eventKey], references: [notificationRules.triggerKey] }),
}));

export const notificationRulesRelations = relations(notificationRules, ({ one, many }) => ({
  template: one(messageTemplates, { fields: [notificationRules.templateKey], references: [messageTemplates.key] }),
  deliveries: many(messageDeliveries),
  policies: many(notificationPolicies),
}));

export const notificationsRelations = relations(notifications, ({ one, many }) => ({
  company: one(companies, { fields: [notifications.companyId], references: [companies.id] }),
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
  job: one(jobs, { fields: [notifications.jobId], references: [jobs.id] }),
  deliveries: many(messageDeliveries),
}));

// ------------------------------------------------------------------ governance (release readiness, terms, baselines, licences)

export const locationAccessLogRelations = relations(locationAccessLog, ({ one }) => ({
  company: one(companies, { fields: [locationAccessLog.companyId], references: [companies.id] }),
  user: one(users, { fields: [locationAccessLog.userId], references: [users.id] }),
  membership: one(memberships, { fields: [locationAccessLog.membershipId], references: [memberships.id] }),
  device: one(devices, { fields: [locationAccessLog.deviceId], references: [devices.id] }),
  supportGrant: one(supportGrants, { fields: [locationAccessLog.supportGrantId], references: [supportGrants.id] }),
  job: one(jobs, { fields: [locationAccessLog.jobId], references: [jobs.id] }),
}));

export const releaseReadinessItemsRelations = relations(releaseReadinessItems, ({ one, many }) => ({
  creator: one(users, { fields: [releaseReadinessItems.createdBy], references: [users.id], relationName: 'release_readiness_items_creator' }),
  requester: one(users, { fields: [releaseReadinessItems.requestedBy], references: [users.id], relationName: 'release_readiness_items_requester' }),
  approvalDecision: one(releaseReadinessDecisions, {
    fields: [releaseReadinessItems.approvalDecisionId],
    references: [releaseReadinessDecisions.id],
    relationName: 'release_readiness_items_approval_decision',
  }),
  decisions: many(releaseReadinessDecisions, { relationName: 'release_readiness_decisions_item' }),
}));

export const releaseReadinessDecisionsRelations = relations(releaseReadinessDecisions, ({ one }) => ({
  item: one(releaseReadinessItems, {
    fields: [releaseReadinessDecisions.itemId],
    references: [releaseReadinessItems.id],
    relationName: 'release_readiness_decisions_item',
  }),
  requester: one(users, { fields: [releaseReadinessDecisions.requestedBy], references: [users.id], relationName: 'release_readiness_decisions_requester' }),
  decidedByUser: one(users, { fields: [releaseReadinessDecisions.decidedBy], references: [users.id], relationName: 'release_readiness_decisions_decided_by' }),
}));

export const termsDocumentsRelations = relations(termsDocuments, ({ one, many }) => ({
  basedOnVersion: one(termsDocuments, { fields: [termsDocuments.basedOnVersionId], references: [termsDocuments.id], relationName: 'terms_documents_based_on' }),
  creator: one(users, { fields: [termsDocuments.createdBy], references: [users.id], relationName: 'terms_documents_creator' }),
  publishedByUser: one(users, { fields: [termsDocuments.publishedBy], references: [users.id], relationName: 'terms_documents_published_by' }),
  acceptances: many(termsAcceptances),
}));

export const termsAcceptancesRelations = relations(termsAcceptances, ({ one }) => ({
  termsDocument: one(termsDocuments, { fields: [termsAcceptances.termsDocumentId], references: [termsDocuments.id] }),
  user: one(users, { fields: [termsAcceptances.userId], references: [users.id] }),
  company: one(companies, { fields: [termsAcceptances.companyId], references: [companies.id] }),
  membership: one(memberships, { fields: [termsAcceptances.membershipId], references: [memberships.id] }),
  device: one(devices, { fields: [termsAcceptances.deviceId], references: [devices.id] }),
}));

export const pilotMeasureBaselinesRelations = relations(pilotMeasureBaselines, ({ one }) => ({
  company: one(companies, { fields: [pilotMeasureBaselines.companyId], references: [companies.id] }),
  recorder: one(users, { fields: [pilotMeasureBaselines.recordedBy], references: [users.id], relationName: 'pilot_measure_baselines_recorder' }),
  decidedByUser: one(users, { fields: [pilotMeasureBaselines.decidedBy], references: [users.id], relationName: 'pilot_measure_baselines_decided_by' }),
  supersededBy: one(pilotMeasureBaselines, {
    fields: [pilotMeasureBaselines.supersededById],
    references: [pilotMeasureBaselines.id],
    relationName: 'pilot_measure_baselines_superseded_by',
  }),
}));

export const productDataLicencesRelations = relations(productDataLicences, ({ one }) => ({
  recorder: one(users, { fields: [productDataLicences.recordedBy], references: [users.id], relationName: 'product_data_licences_recorder' }),
  activatedByUser: one(users, { fields: [productDataLicences.activatedBy], references: [users.id], relationName: 'product_data_licences_activated_by' }),
  revokedByUser: one(users, { fields: [productDataLicences.revokedBy], references: [users.id], relationName: 'product_data_licences_revoked_by' }),
}));
