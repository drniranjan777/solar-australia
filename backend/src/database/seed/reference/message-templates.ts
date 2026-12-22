/**
 * Message templates and delivery rules (S17, S17-A; auth contract "Message templates").
 *
 * - Every key listed in docs/contracts/auth.md is seeded with a published version 1.
 * - The S17 trigger catalogue is seeded as notification_rules, each pointing at a published template.
 *
 * Variables are written `{{name}}` (auth contract). Auth templates use the contract's camelCase names;
 * notification templates use the dotted names shown in S17-A (`{{recipient.first_name}}`, `{{job.number}}`).
 * Staff templates never carry customer names, site addresses or signing links (S17-A "No personal site data");
 * `{{signing.link}}` is allowed only in customer signature templates.
 *
 * Idempotent: template metadata (name, variables, samples) follows this file; a version is created only when
 * the template has none, because published wording is immutable (message_template_versions_immutable) and
 * later wording changes are published from S17-A. Rules are inserted when missing and never overwritten,
 * because operators tune channels and timing in S17.
 */
import { eq } from 'drizzle-orm';
import {
  type MessageChannel,
  messageTemplates,
  messageTemplateVersions,
  type NotificationAudience,
  type NotificationCategory,
  notificationRules,
  type NotificationTiming,
} from '../../schema/platform';
import type { Tx } from '../../db.types';
import { SYSTEM_ACTOR_ID } from '../support';

export interface MessageTemplateSeed {
  key: string;
  /** Shown as the eyebrow in previews and as the template name in S17-A. */
  name: string;
  description: string;
  audience: NotificationAudience;
  allowedVariables: string[];
  sampleValues: Record<string, string>;
  allowsSigningLink?: boolean;
  usesPersonalData?: boolean;
  /** Email subject and push title (≤ 120). */
  title: string;
  /** Email / in-app body (≤ 1,000). */
  body: string;
  smsText?: string;
  pushText?: string;
  ctaLabel?: string;
}

const AUTH_TEMPLATES: MessageTemplateSeed[] = [
  {
    key: 'auth.invitation',
    name: 'Invitation',
    description: 'Invitation to join a company or the platform, with the activation code (auth contract).',
    audience: 'company_staff',
    allowedVariables: ['firstName', 'inviterName', 'companyName', 'roleNames', 'code', 'webUrl', 'appUrl', 'expiresAt'],
    sampleValues: {
      firstName: 'Leo',
      inviterName: 'Nina Patel',
      companyName: 'Bayline Solar',
      roleNames: 'Installer',
      code: '472039',
      webUrl: 'http://localhost:5173/invitations/sample',
      appUrl: 'solara://activate?token=sample',
      expiresAt: '20 Dec 2026, 14:00 AEDT',
    },
    title: '{{inviterName}} invited you to {{companyName}} on Solara',
    body:
      'Hi {{firstName}},\n\n{{inviterName}} has invited you to join {{companyName}} on Solara as {{roleNames}}.\n\n' +
      'Your activation code is {{code}}.\n\nOpen your invitation to set your password: {{webUrl}}{{appUrl}}\n\n' +
      'The invitation expires {{expiresAt}}. If you were not expecting it, you can ignore this message.',
    smsText: 'Solara: {{inviterName}} invited you to {{companyName}}. Activation code {{code}}. Expires {{expiresAt}}. {{appUrl}}',
    ctaLabel: 'Accept invitation',
  },
  {
    key: 'auth.password_reset_link',
    name: 'Password reset link',
    description: 'One-time password reset link (auth contract, delivery "link").',
    audience: 'company_staff',
    allowedVariables: ['firstName', 'resetUrl', 'expiresInMinutes'],
    sampleValues: { firstName: 'Nina', resetUrl: 'http://localhost:5173/reset-password?token=sample', expiresInMinutes: '30' },
    title: 'Reset your Solara password',
    body:
      'Hi {{firstName}},\n\nWe received a request to reset your Solara password. Use this link within {{expiresInMinutes}} minutes: {{resetUrl}}\n\n' +
      'If you did not ask for a reset, you can ignore this email. Your password stays the same.',
    ctaLabel: 'Reset password',
  },
  {
    key: 'auth.sign_in_link',
    name: 'Sign-in link',
    description: 'One-time sign-in link requested on the website.',
    audience: 'company_staff',
    allowedVariables: ['firstName', 'signInUrl', 'expiresInMinutes'],
    sampleValues: { firstName: 'Nina', signInUrl: 'http://localhost:5175/login/link?token=sample', expiresInMinutes: '15' },
    title: 'Your Solara sign-in link',
    body:
      'Hi {{firstName}},\n\nUse this link within {{expiresInMinutes}} minutes to sign in. It works once: {{signInUrl}}\n\n' +
      'If you did not ask for it, you can ignore this email. Do not forward it to anyone.',
    ctaLabel: 'Sign in',
  },
  {
    key: 'website.signup_confirm',
    name: 'Confirm company sign-up',
    description: 'Link that turns on a company account created on the website.',
    audience: 'company_staff',
    allowedVariables: ['firstName', 'companyName', 'confirmUrl', 'expiresInHours'],
    sampleValues: { firstName: 'Nina', companyName: 'Bayline Solar', confirmUrl: 'http://localhost:5175/sign-up/confirm?token=sample', expiresInHours: '24' },
    title: 'Confirm your email to turn on your account',
    body:
      'Hi {{firstName}},\n\nOpen this link within {{expiresInHours}} hours and enter your password to turn on the account for {{companyName}}: {{confirmUrl}}\n\n' +
      'If you did not create this account, ignore this email and nothing will be set up.',
    ctaLabel: 'Confirm email',
  },
  {
    key: 'website.signup_existing',
    name: 'Sign-up with a known email',
    description: 'Sent instead of the confirmation link when the email address already has an account.',
    audience: 'company_staff',
    allowedVariables: ['firstName', 'signInUrl'],
    sampleValues: { firstName: 'Nina', signInUrl: 'http://localhost:5175/login' },
    title: 'You already have a Solara account',
    body:
      'Hi {{firstName}},\n\nSomeone tried to create a company account with this email address, which already has an account. Sign in, or reset your password there: {{signInUrl}}\n\n' +
      'If this was not you, you can ignore this email.',
    ctaLabel: 'Sign in',
  },
  {
    key: 'website.enquiry_received',
    name: 'Website request received',
    description: 'Tells the support address that a demo request or message arrived. Contact details stay in Super Admin.',
    audience: 'platform_staff',
    allowedVariables: ['enquiryType', 'adminUrl'],
    sampleValues: { enquiryType: 'Demo request', adminUrl: 'http://localhost:5174/website' },
    title: '{{enquiryType}} from the website',
    body: 'A new request arrived on the website. Open it in Super Admin: {{adminUrl}}',
    ctaLabel: 'Open request',
  },
  {
    key: 'auth.password_reset_code',
    name: 'Password reset code',
    description: 'Six-digit password reset code (auth contract, delivery "code").',
    audience: 'field_staff',
    allowedVariables: ['firstName', 'code', 'expiresInMinutes'],
    sampleValues: { firstName: 'Leo', code: '305118', expiresInMinutes: '15' },
    title: 'Your Solara reset code',
    body:
      'Hi {{firstName}},\n\nYour password reset code is {{code}}. It expires in {{expiresInMinutes}} minutes.\n\n' +
      'If you did not ask for a reset, you can ignore this message.',
    smsText: 'Solara: your password reset code is {{code}}. It expires in {{expiresInMinutes}} minutes.',
  },
  {
    key: 'auth.recovery_link',
    name: 'Account recovery link',
    description: 'One-time recovery link sent to the recovery address (C37 "Send recovery link").',
    audience: 'company_staff',
    allowedVariables: ['firstName', 'recoveryUrl', 'expiresInMinutes'],
    sampleValues: { firstName: 'Nina', recoveryUrl: 'http://localhost:5173/reset-password?token=sample', expiresInMinutes: '30' },
    title: 'Your Solara recovery link',
    body:
      'Hi {{firstName}},\n\nUse this one-time link within {{expiresInMinutes}} minutes to recover access to your Solara account: {{recoveryUrl}}\n\n' +
      'If you did not request it, contact your administrator.',
    ctaLabel: 'Recover access',
  },
  {
    key: 'auth.recovery_email_verify',
    name: 'Verify recovery email',
    description: 'Confirms a new recovery email address before it replaces the old one.',
    audience: 'company_staff',
    allowedVariables: ['firstName', 'verifyUrl'],
    sampleValues: { firstName: 'Nina', verifyUrl: 'http://localhost:5173/recovery-email/verify?token=sample' },
    title: 'Confirm your recovery email',
    body: 'Hi {{firstName}},\n\nConfirm this address as the recovery email for your Solara account: {{verifyUrl}}\n\nIf you did not ask for this, ignore this email.',
    ctaLabel: 'Confirm address',
  },
  {
    key: 'auth.security_change',
    name: 'Security changes',
    description: 'Tells the user that a security setting of their account changed.',
    audience: 'company_staff',
    allowedVariables: ['firstName', 'change', 'occurredAt', 'location'],
    sampleValues: { firstName: 'Nina', change: 'Your password was changed', occurredAt: '17 Dec 2026, 14:12 AEDT', location: 'Melbourne' },
    title: 'Security change on your Solara account',
    body:
      'Hi {{firstName}},\n\n{{change}} on {{occurredAt}} {{location}}.\n\n' +
      'If this was you, no action is needed. If not, reset your password and contact your administrator straight away.',
  },
  {
    key: 'auth.mfa_code',
    name: 'Verification code',
    description: 'SMS second-factor code (only while SMS MFA is enabled).',
    audience: 'company_staff',
    allowedVariables: ['code'],
    sampleValues: { code: '814302' },
    title: 'Your Solara verification code',
    body: 'Your Solara verification code is {{code}}. Never share this code.',
    smsText: 'Solara: your verification code is {{code}}. Never share this code.',
  },
  {
    key: 'auth.invitation_accepted',
    name: 'Invitation accepted',
    description: 'Tells the inviter that the invitee activated their account (in-app and email).',
    audience: 'company_staff',
    allowedVariables: ['inviteeName', 'companyName'],
    sampleValues: { inviteeName: 'Leo Chen', companyName: 'Bayline Solar' },
    title: '{{inviteeName}} joined {{companyName}}',
    body: '{{inviteeName}} accepted your invitation and can now sign in to {{companyName}} on Solara.',
    pushText: '{{inviteeName}} accepted your invitation.',
  },
];

const STAFF_JOB_VARS = ['recipient.first_name', 'job.number', 'company.name'];

const NOTIFICATION_TEMPLATES: MessageTemplateSeed[] = [
  {
    key: 'job_assignment',
    name: 'New assignment',
    description: 'A job or task was assigned to a field user.',
    audience: 'field_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'job.installation_date', 'task.summary', 'due.time'],
    sampleValues: { 'recipient.first_name': 'Leo', 'job.number': 'SL-1048', 'company.name': 'Bayline Solar', 'job.installation_date': '17 Dec 2026', 'task.summary': 'Start, mid and end selfies', 'due.time': '15:00 AEDT' },
    title: 'New job {{job.number}}',
    body: 'Hi {{recipient.first_name}}, {{company.name}} assigned you to job {{job.number}} on {{job.installation_date}}: {{task.summary}}, due {{due.time}}.',
    pushText: 'Job {{job.number}} assigned: {{task.summary}}, due {{due.time}}.',
    ctaLabel: 'Open job',
  },
  {
    key: 'job_reassignment',
    name: 'Assignment changed',
    description: 'Work was moved between field users; sent to the former and the new owner.',
    audience: 'field_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'task.summary', 'change.summary'],
    sampleValues: { 'recipient.first_name': 'Maya', 'job.number': 'SL-1047', 'company.name': 'Bayline Solar', 'task.summary': 'Panel serials', 'change.summary': 'moved to Eli Walsh' },
    title: 'Assignment changed on {{job.number}}',
    body: 'Hi {{recipient.first_name}}, {{task.summary}} on job {{job.number}} was {{change.summary}}.',
    pushText: '{{job.number}}: {{task.summary}} {{change.summary}}.',
    ctaLabel: 'Open job',
  },
  {
    key: 'task_due',
    name: 'Task due soon',
    description: 'Reminder before a task is due.',
    audience: 'field_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'task.summary', 'due.time'],
    sampleValues: { 'recipient.first_name': 'Eli', 'job.number': 'SL-1048', 'company.name': 'Bayline Solar', 'task.summary': 'PV and inverter scans', 'due.time': '14:00 AEDT' },
    title: '{{task.summary}} due at {{due.time}}',
    body: 'Hi {{recipient.first_name}}, {{task.summary}} on job {{job.number}} is due at {{due.time}}.',
    pushText: '{{job.number}}: {{task.summary}} due at {{due.time}}.',
    ctaLabel: 'Open task',
  },
  {
    key: 'correction_request',
    name: 'Return for correction',
    description: 'A reviewer returned an item for correction (S17 preview sample).',
    audience: 'field_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'issue.title', 'issue.summary', 'issue.item', 'due.time'],
    sampleValues: {
      'recipient.first_name': 'Leo',
      'job.number': 'SL-1048',
      'company.name': 'Bayline Solar',
      'issue.title': 'One battery serial is missing',
      'issue.summary': 'five of six battery serials',
      'issue.item': 'module 06',
      'due.time': '14:30 AEDT',
    },
    title: '{{issue.title}}',
    body: 'Hi {{recipient.first_name}}, job {{job.number}} has {{issue.summary}}. Open the task to check {{issue.item}}.',
    pushText: '{{job.number}}: {{issue.title}}. Check {{issue.item}}.',
    ctaLabel: 'Review task',
  },
  {
    key: 'resubmission_received',
    name: 'Resubmission received',
    description: 'A returned item was resubmitted and is ready for the reviewer.',
    audience: 'company_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'issue.title', 'submitted.by'],
    sampleValues: { 'recipient.first_name': 'Nina', 'job.number': 'SL-1048', 'company.name': 'Bayline Solar', 'issue.title': 'Module 06 received', 'submitted.by': 'Leo Chen' },
    title: 'Resubmitted on {{job.number}}: {{issue.title}}',
    body: 'Hi {{recipient.first_name}}, {{submitted.by}} resubmitted "{{issue.title}}" on job {{job.number}}. It is ready for your review.',
    pushText: '{{job.number}}: {{issue.title}} is ready for review.',
    ctaLabel: 'Review item',
  },
  {
    key: 'signature_request',
    name: 'Signature request',
    description: 'Asks the property owner to sign the declaration through a single-use link.',
    audience: 'customer',
    allowsSigningLink: true,
    usesPersonalData: true,
    allowedVariables: ['customer.first_name', 'company.name', 'job.number', 'signing.link', 'signing.expires_at'],
    sampleValues: { 'customer.first_name': 'Amelia', 'company.name': 'Bayline Solar', 'job.number': 'SL-1048', 'signing.link': 'http://localhost:5173/sign/sample', 'signing.expires_at': '18 Dec 2026, 13:40 AEDT' },
    title: '{{company.name}} needs your signature',
    body:
      'Hi {{customer.first_name}},\n\n{{company.name}} has finished the paperwork for your solar installation ({{job.number}}). ' +
      'Please review and sign your declaration: {{signing.link}}\n\nThe link can be used once and expires {{signing.expires_at}}. ' +
      'You will confirm your identity before signing.',
    smsText: '{{company.name}}: please review and sign your solar declaration for {{job.number}}: {{signing.link}} Expires {{signing.expires_at}}.',
    ctaLabel: 'Review and sign',
  },
  {
    key: 'signing.verification_code',
    name: 'Signing verification code',
    description: 'One-time code the customer enters on the signing page before reviewing and signing.',
    audience: 'customer',
    allowedVariables: ['code'],
    sampleValues: { code: '814302' },
    title: 'Your signing verification code',
    body: 'Your verification code is {{code}}. Enter it on the signing page to continue. Never share this code.',
    smsText: 'Your signing verification code is {{code}}. Never share this code.',
  },
  {
    key: 'signature_reminder',
    name: 'Signature reminder',
    description: 'Reminder while a customer signature is outstanding.',
    audience: 'customer',
    allowsSigningLink: true,
    usesPersonalData: true,
    allowedVariables: ['customer.first_name', 'company.name', 'job.number', 'signing.link', 'signing.expires_at'],
    sampleValues: { 'customer.first_name': 'Amelia', 'company.name': 'Bayline Solar', 'job.number': 'SL-1048', 'signing.link': 'http://localhost:5173/sign/sample', 'signing.expires_at': '18 Dec 2026, 13:40 AEDT' },
    title: 'Reminder: your signature is still needed',
    body: 'Hi {{customer.first_name}},\n\n{{company.name}} is still waiting for your signature on {{job.number}}: {{signing.link}}\n\nThe link expires {{signing.expires_at}}.',
    smsText: 'Reminder from {{company.name}}: please sign your declaration for {{job.number}}: {{signing.link}} Expires {{signing.expires_at}}.',
    ctaLabel: 'Review and sign',
  },
  {
    key: 'signature_link_expired',
    name: 'Signing link expired',
    description: 'Tells the requester that a customer signing link expired unused.',
    audience: 'company_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'signer.role'],
    sampleValues: { 'recipient.first_name': 'Nina', 'job.number': 'SL-1038', 'company.name': 'Bayline Solar', 'signer.role': 'Property owner' },
    title: 'Signing link expired on {{job.number}}',
    body: 'Hi {{recipient.first_name}}, the {{signer.role}} signing link for job {{job.number}} expired before it was used. Send a new link from the job.',
    pushText: '{{job.number}}: the {{signer.role}} signing link expired.',
    ctaLabel: 'Open signatures',
  },
  {
    key: 'job_decision',
    name: 'Job decision',
    description: 'A reviewer approved or returned a job.',
    audience: 'company_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'decision.outcome', 'decision.by'],
    sampleValues: { 'recipient.first_name': 'Leo', 'job.number': 'SL-1048', 'company.name': 'Bayline Solar', 'decision.outcome': 'approved', 'decision.by': 'Nina Patel' },
    title: 'Job {{job.number}} {{decision.outcome}}',
    body: 'Hi {{recipient.first_name}}, {{decision.by}} {{decision.outcome}} job {{job.number}}.',
    pushText: 'Job {{job.number}} {{decision.outcome}}.',
    ctaLabel: 'Open job',
  },
  {
    key: 'payment_receipt',
    name: 'Payment receipt',
    description: 'Tax invoice / receipt after a verified payment.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'payment.reference', 'invoice.number', 'payment.amount', 'payment.units', 'job.number'],
    sampleValues: { 'recipient.first_name': 'Nina', 'company.name': 'Bayline Solar', 'payment.reference': 'TX-3519', 'invoice.number': 'INV-881', 'payment.amount': 'A$87.60', 'payment.units': '219', 'job.number': 'SL-1048' },
    title: 'Receipt {{invoice.number}} for {{payment.amount}}',
    body:
      'Hi {{recipient.first_name}}, we received {{payment.amount}} from {{company.name}} for {{payment.units}} STC units on job {{job.number}} ' +
      '(payment {{payment.reference}}). Your receipt {{invoice.number}} is attached.',
    ctaLabel: 'View receipt',
  },
  {
    key: 'payment_failed',
    name: 'Payment failed',
    description: 'A checkout failed or was declined.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'payment.reference', 'payment.amount', 'failure.reason'],
    sampleValues: { 'recipient.first_name': 'Nina', 'company.name': 'Bayline Solar', 'payment.reference': 'TX-3516', 'payment.amount': 'A$26.00', 'failure.reason': 'Card declined' },
    title: 'Payment {{payment.reference}} did not go through',
    body: 'Hi {{recipient.first_name}}, payment {{payment.reference}} for {{payment.amount}} failed ({{failure.reason}}). No charge was made. You can try again from Billing.',
    ctaLabel: 'Open billing',
  },
  {
    key: 'credit_purchase_receipt',
    name: 'Credit purchase receipt',
    description: 'Receipt for a prepaid credit purchase.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'purchase.number', 'purchase.units', 'payment.amount', 'balance.after'],
    sampleValues: { 'recipient.first_name': 'Nina', 'company.name': 'Bayline Solar', 'purchase.number': 'CR-301', 'purchase.units': '500', 'payment.amount': 'A$200.00', 'balance.after': '580' },
    title: '{{purchase.units}} credits added to {{company.name}}',
    body: 'Hi {{recipient.first_name}}, purchase {{purchase.number}} for {{payment.amount}} added {{purchase.units}} credits. Available credits are now {{balance.after}}.',
    ctaLabel: 'View receipt',
  },
  {
    key: 'plan_expiry_warning',
    name: 'Subscription expiring',
    description: 'Warning before the company subscription ends.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'plan.name', 'subscription.ends_on', 'days.remaining'],
    sampleValues: { 'recipient.first_name': 'Nina', 'company.name': 'Bayline Solar', 'plan.name': 'Growth', 'subscription.ends_on': '31 Dec 2026', 'days.remaining': '14' },
    title: 'Your {{plan.name}} plan ends in {{days.remaining}} days',
    body:
      'Hi {{recipient.first_name}}, the {{plan.name}} subscription for {{company.name}} ends on {{subscription.ends_on}}. ' +
      'Contact the platform operator to renew so assignments and exports keep working.',
    ctaLabel: 'View plan',
  },
  {
    key: 'company_suspended',
    name: 'Company access restricted',
    description: 'The platform suspended the company (restricted mode).',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'suspension.reason'],
    sampleValues: { 'recipient.first_name': 'Marcus', 'company.name': 'Cedar Electric', 'suspension.reason': 'Payment overdue' },
    title: '{{company.name}} is in restricted mode',
    body:
      'Hi {{recipient.first_name}}, the platform operator restricted {{company.name}} ({{suspension.reason}}). ' +
      'Field capture keeps working, but new assignments, payments and reports are paused until access is restored.',
  },
  {
    key: 'credential_expiry',
    name: 'Credential expiring',
    description: 'A member’s licence or accreditation is about to expire.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'member.name', 'credential.type', 'credential.expires_on'],
    sampleValues: { 'recipient.first_name': 'Nina', 'company.name': 'Bayline Solar', 'member.name': 'Jack Smith', 'credential.type': 'Electrical licence', 'credential.expires_on': '05 Jan 2027' },
    title: '{{member.name}}’s {{credential.type}} expires on {{credential.expires_on}}',
    body: 'Hi {{recipient.first_name}}, {{member.name}}’s {{credential.type}} expires on {{credential.expires_on}}. Upload the renewed credential to keep assignments available.',
    ctaLabel: 'Open team',
  },
  {
    key: 'support_access_request',
    name: 'Support access request',
    description: 'The platform asks a company for time-boxed support access.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'support.reference', 'support.reason', 'support.duration_minutes'],
    sampleValues: { 'recipient.first_name': 'Nina', 'company.name': 'Bayline Solar', 'support.reference': 'SUP-081', 'support.reason': 'Investigate a stalled upload for SL-1048', 'support.duration_minutes': '30' },
    title: 'Support access requested ({{support.reference}})',
    body:
      'Hi {{recipient.first_name}}, platform support asked for {{support.duration_minutes}} minutes of access to {{company.name}}: "{{support.reason}}". ' +
      'Nothing is shared until an administrator grants the request.',
    pushText: 'Support access requested: {{support.reference}}.',
    ctaLabel: 'Review request',
  },
  {
    key: 'support_access_decision',
    name: 'Support access decision',
    description: 'A company granted, declined or revoked a support request.',
    audience: 'platform_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'support.reference', 'decision.outcome'],
    sampleValues: { 'recipient.first_name': 'Ava', 'company.name': 'Bayline Solar', 'support.reference': 'SUP-081', 'decision.outcome': 'granted' },
    title: '{{company.name}} {{decision.outcome}} {{support.reference}}',
    body: 'Hi {{recipient.first_name}}, {{company.name}} {{decision.outcome}} support request {{support.reference}}.',
    ctaLabel: 'Open request',
  },
  {
    key: 'company_reactivated',
    name: 'Company access restored',
    description: 'The platform reactivated a suspended company.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'reactivation.note'],
    sampleValues: { 'recipient.first_name': 'Marcus', 'company.name': 'Cedar Electric', 'reactivation.note': 'Full access is restored.' },
    title: '{{company.name}} access restored',
    body: 'Hi {{recipient.first_name}}, the platform operator restored access for {{company.name}}. {{reactivation.note}}',
  },
  {
    key: 'company_renewed',
    name: 'Subscription renewed',
    description: 'The platform renewed the company subscription.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'plan.name', 'subscription.ends_on'],
    sampleValues: { 'recipient.first_name': 'Nina', 'company.name': 'Bayline Solar', 'plan.name': 'Growth', 'subscription.ends_on': '30 Jun 2027' },
    title: '{{company.name}} subscription renewed',
    body: 'Hi {{recipient.first_name}}, the {{plan.name}} subscription for {{company.name}} is renewed until {{subscription.ends_on}}.',
  },
  {
    key: 'company_archived',
    name: 'Company archived',
    description: 'The platform archived the company; sign-in and invitations stop working.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name'],
    sampleValues: { 'recipient.first_name': 'Marcus', 'company.name': 'Cedar Electric' },
    title: '{{company.name}} has been archived',
    body:
      'Hi {{recipient.first_name}}, the platform operator archived {{company.name}}. Sign-in and open invitations no longer work. ' +
      'Contact the platform operator if you need a copy of your records.',
  },
  {
    key: 'plan_price_change',
    name: 'Plan price change',
    description: 'A scheduled plan version changes the STC fee for the company.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'plan.name', 'change.date', 'plan.rates'],
    sampleValues: { 'recipient.first_name': 'Nina', 'company.name': 'Bayline Solar', 'plan.name': 'Growth', 'change.date': '01/02/2027', 'plan.rates': 'PV 40c per STC; battery 40c per STC' },
    title: '{{plan.name}} plan price changes on {{change.date}}',
    body:
      'Hi {{recipient.first_name}}, from {{change.date}} the {{plan.name}} plan for {{company.name}} changes to: {{plan.rates}}. ' +
      'Existing quotes and payments are unchanged.',
    ctaLabel: 'View billing',
  },
  {
    key: 'credit_adjustment_review',
    name: 'Credit adjustment review',
    description: 'A credit adjustment names the recipient as the second reviewer.',
    audience: 'platform_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'adjustment.reference', 'adjustment.units', 'requester.name'],
    sampleValues: { 'recipient.first_name': 'Ava', 'company.name': 'Bayline Solar', 'adjustment.reference': 'CS-1942', 'adjustment.units': '+20 STCs', 'requester.name': 'Liam Chen' },
    title: 'Credit adjustment awaiting your review • {{adjustment.reference}}',
    body: 'Hi {{recipient.first_name}}, {{requester.name}} requested {{adjustment.units}} for {{company.name}} and named you as the second reviewer.',
    ctaLabel: 'Review adjustment',
  },
  {
    key: 'task_overdue',
    name: 'Task overdue',
    description: 'Reminder while an assigned task is past its due time.',
    audience: 'field_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'task.summary', 'due.time'],
    sampleValues: { 'recipient.first_name': 'Eli', 'job.number': 'SL-1048', 'company.name': 'Bayline Solar', 'task.summary': 'PV and inverter scans', 'due.time': '14:00 AEDT' },
    title: '{{task.summary}} is overdue',
    body: 'Hi {{recipient.first_name}}, {{task.summary}} on job {{job.number}} was due at {{due.time}} and is not finished.',
    pushText: '{{job.number}}: {{task.summary}} was due at {{due.time}}.',
    ctaLabel: 'Open task',
  },
  {
    key: 'correction_due',
    name: 'Correction due soon',
    description: 'Reminder before a returned item is due.',
    audience: 'field_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'issue.title', 'due.time'],
    sampleValues: { 'recipient.first_name': 'Leo', 'job.number': 'SL-1048', 'company.name': 'Bayline Solar', 'issue.title': 'One battery serial is missing', 'due.time': '14:30 AEDT' },
    title: 'Correction due at {{due.time}}',
    body: 'Hi {{recipient.first_name}}, "{{issue.title}}" on job {{job.number}} is due at {{due.time}}.',
    pushText: '{{job.number}}: {{issue.title}}. Due at {{due.time}}.',
    ctaLabel: 'Review task',
  },
  {
    key: 'correction_overdue',
    name: 'Correction overdue',
    description: 'Reminder while a returned item is past its due time.',
    audience: 'field_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'issue.title', 'due.time'],
    sampleValues: { 'recipient.first_name': 'Leo', 'job.number': 'SL-1048', 'company.name': 'Bayline Solar', 'issue.title': 'One battery serial is missing', 'due.time': '14:30 AEDT' },
    title: 'Correction overdue on {{job.number}}',
    body: 'Hi {{recipient.first_name}}, "{{issue.title}}" on job {{job.number}} was due at {{due.time}} and is still open.',
    pushText: '{{job.number}}: {{issue.title}} was due at {{due.time}}.',
    ctaLabel: 'Review task',
  },
  {
    key: 'document_outstanding',
    name: 'Document outstanding',
    description: 'Reminder while a required document is missing after the installation date, or was returned.',
    audience: 'company_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'document.name'],
    sampleValues: { 'recipient.first_name': 'Nina', 'job.number': 'SL-1048', 'company.name': 'Bayline Solar', 'document.name': 'CES form' },
    title: '{{document.name}} needed for {{job.number}}',
    body: 'Hi {{recipient.first_name}}, job {{job.number}} still needs an accepted {{document.name}}.',
    pushText: '{{job.number}}: {{document.name}} is still needed.',
    ctaLabel: 'Open documents',
  },
  {
    key: 'export_ready',
    name: 'Export ready',
    description: 'A CSV export built in the background is ready to download.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'export.name', 'export.rows', 'export.expires_at'],
    sampleValues: { 'recipient.first_name': 'Nina', 'export.name': 'STC jobs', 'export.rows': '12,480', 'export.expires_at': '22 Dec 2026, 10:15 AEDT' },
    title: 'Your export is ready: {{export.name}}',
    body: 'Hi {{recipient.first_name}}, your {{export.name}} export ({{export.rows}} rows) is ready. Sign in to download it before {{export.expires_at}}.',
    ctaLabel: 'Open exports',
  },
  {
    key: 'privacy_request_review',
    name: 'Personal-data request review',
    description: 'A personal-data request waits for a second person.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'request.reference', 'request.kind'],
    sampleValues: { 'recipient.first_name': 'Nina', 'company.name': 'Bayline Solar', 'request.reference': 'PRV-012', 'request.kind': 'Access export' },
    title: 'Personal-data request {{request.reference}} needs approval',
    body: 'Hi {{recipient.first_name}}, {{request.reference}} ({{request.kind}}) is waiting for your approval.',
    ctaLabel: 'Review request',
  },
  {
    key: 'file_quarantined',
    name: 'File quarantined',
    description: 'The malware scan blocked an uploaded file.',
    audience: 'company_staff',
    allowedVariables: ['recipient.first_name', 'company.name', 'file.context'],
    sampleValues: { 'recipient.first_name': 'Nina', 'company.name': 'Bayline Solar', 'file.context': 'a document on job SL-1048' },
    title: 'An uploaded file was quarantined',
    body: 'Hi {{recipient.first_name}}, the malware scan blocked {{file.context}}. Nobody can open the file. Upload a clean copy.',
    ctaLabel: 'Open documents',
  },
  {
    key: 'checklist_migration_review',
    name: 'Checklist change review',
    description: 'A proposal to move a job to a newer checklist version waits for a second person.',
    audience: 'company_staff',
    allowedVariables: [...STAFF_JOB_VARS, 'requester.name', 'checklist.versions'],
    sampleValues: { 'recipient.first_name': 'Nina', 'job.number': 'SL-1048', 'company.name': 'Bayline Solar', 'requester.name': 'Liam Chen', 'checklist.versions': 'v3 to v4' },
    title: 'Checklist change on {{job.number}} needs review',
    body: 'Hi {{recipient.first_name}}, {{requester.name}} proposed moving job {{job.number}} from checklist {{checklist.versions}}. Review the differences before it is applied.',
    ctaLabel: 'Review change',
  },
  {
    key: 'integration_outage',
    name: 'Integration outage',
    description: 'A provider failed several health checks in a row, or recovered.',
    audience: 'platform_staff',
    allowedVariables: ['recipient.first_name', 'integration.name', 'integration.state', 'integration.since'],
    sampleValues: { 'recipient.first_name': 'Ava', 'integration.name': 'Email and SMS', 'integration.state': 'outage', 'integration.since': '21 Dec 2026, 09:40 AEDT' },
    title: '{{integration.name}}: {{integration.state}}',
    body: 'Hi {{recipient.first_name}}, {{integration.name}} has been in the state "{{integration.state}}" since {{integration.since}}.',
    ctaLabel: 'Open integrations',
  },
];

export const MESSAGE_TEMPLATE_SEEDS: readonly MessageTemplateSeed[] = [...AUTH_TEMPLATES, ...NOTIFICATION_TEMPLATES];

export interface NotificationRuleSeed {
  triggerKey: string;
  name: string;
  description: string;
  audience: NotificationAudience;
  category: NotificationCategory;
  channels: MessageChannel[];
  supportedChannels: MessageChannel[];
  timing: NotificationTiming;
  timingHours?: number;
  remindEveryHours?: number;
  maxReminders?: number;
  daysBefore?: number[];
  /** "Enabled" locked on (S17 "Edit rule"). */
  locked?: boolean;
  companyConfigurable?: boolean;
  templateKey: string;
}

/** S17 "Seed trigger catalogue" with its default channels and timing. */
export const NOTIFICATION_RULE_SEEDS: readonly NotificationRuleSeed[] = [
  { triggerKey: 'job_assignment', name: 'Job assignment', description: 'Every assignment of a job or task.', audience: 'field_staff', category: 'job', channels: ['push', 'email'], supportedChannels: ['push', 'email', 'sms'], timing: 'immediate', companyConfigurable: true, templateKey: 'job_assignment' },
  { triggerKey: 'job_reassignment', name: 'Job reassignment', description: 'Former and new owner when work moves.', audience: 'field_staff', category: 'job', channels: ['push', 'email'], supportedChannels: ['push', 'email', 'sms'], timing: 'immediate', companyConfigurable: true, templateKey: 'job_reassignment' },
  { triggerKey: 'task_due', name: 'Task due', description: 'Reminder before the task due time.', audience: 'field_staff', category: 'job', channels: ['push'], supportedChannels: ['push', 'email', 'sms'], timing: 'before_due', timingHours: 1, companyConfigurable: true, templateKey: 'task_due' },
  { triggerKey: 'correction_request', name: 'Correction request', description: 'A reviewer returned an item.', audience: 'field_staff', category: 'job', channels: ['push', 'email'], supportedChannels: ['push', 'email', 'sms'], timing: 'immediate', locked: true, templateKey: 'correction_request' },
  { triggerKey: 'resubmission_received', name: 'Resubmission received', description: 'Returned item resubmitted; sent to the reviewer.', audience: 'company_staff', category: 'job', channels: ['email'], supportedChannels: ['email', 'push'], timing: 'immediate', companyConfigurable: true, templateKey: 'resubmission_received' },
  { triggerKey: 'signature_request', name: 'Signature request', description: 'Customer signing link after the professionals sign.', audience: 'customer', category: 'signature', channels: ['email', 'sms'], supportedChannels: ['email', 'sms'], timing: 'after_professionals_sign', locked: true, templateKey: 'signature_request' },
  { triggerKey: 'signature_reminder', name: 'Signature reminder', description: 'Reminder while the customer has not signed.', audience: 'customer', category: 'signature', channels: ['email', 'sms'], supportedChannels: ['email', 'sms'], timing: 'reminder_until_done', remindEveryHours: 24, maxReminders: 3, companyConfigurable: true, templateKey: 'signature_reminder' },
  { triggerKey: 'signature_link_expired', name: 'Signing link expired', description: 'Sent to the requester when a link expires unused.', audience: 'company_staff', category: 'signature', channels: ['email'], supportedChannels: ['email', 'push'], timing: 'immediate', templateKey: 'signature_link_expired' },
  { triggerKey: 'job_decision', name: 'Job decision', description: 'Approval or return of a job.', audience: 'company_staff', category: 'job', channels: ['email'], supportedChannels: ['email', 'push'], timing: 'immediate', companyConfigurable: true, templateKey: 'job_decision' },
  { triggerKey: 'payment_receipt', name: 'Payment receipt', description: 'Receipt after a verified payment.', audience: 'company_staff', category: 'payments', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', locked: true, templateKey: 'payment_receipt' },
  { triggerKey: 'payment_failed', name: 'Payment failed', description: 'Failed or declined checkout.', audience: 'company_staff', category: 'payments', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'payment_failed' },
  { triggerKey: 'credit_purchase_receipt', name: 'Credit purchase receipt', description: 'Receipt for prepaid credits.', audience: 'company_staff', category: 'billing', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'credit_purchase_receipt' },
  { triggerKey: 'plan_expiry_warning', name: 'Plan expiry warning', description: 'Warnings before the subscription ends.', audience: 'company_staff', category: 'billing', channels: ['email'], supportedChannels: ['email'], timing: 'before_expiry', daysBefore: [30, 14, 7], templateKey: 'plan_expiry_warning' },
  { triggerKey: 'company_suspended', name: 'Company suspended', description: 'Company placed in restricted mode.', audience: 'company_staff', category: 'companies', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'company_suspended' },
  { triggerKey: 'company_reactivated', name: 'Company reactivated', description: 'Access restored after a suspension.', audience: 'company_staff', category: 'companies', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'company_reactivated' },
  { triggerKey: 'company_renewed', name: 'Subscription renewed', description: 'The platform renewed the subscription.', audience: 'company_staff', category: 'companies', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'company_renewed' },
  { triggerKey: 'company_archived', name: 'Company archived', description: 'The company was archived; sign-in stops.', audience: 'company_staff', category: 'companies', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'company_archived' },
  { triggerKey: 'plan_price_change', name: 'Plan price change', description: 'A scheduled plan version changes the company’s fee.', audience: 'company_staff', category: 'billing', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'plan_price_change' },
  { triggerKey: 'credit_adjustment_review', name: 'Credit adjustment review', description: 'Second reviewer named on a credit adjustment.', audience: 'platform_staff', category: 'approvals', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'credit_adjustment_review' },
  { triggerKey: 'user_invitation', name: 'User invitation', description: 'Invitation with activation code (email or SMS).', audience: 'company_staff', category: 'team', channels: ['email'], supportedChannels: ['email', 'sms'], timing: 'immediate', locked: true, templateKey: 'auth.invitation' },
  { triggerKey: 'credential_expiry', name: 'Credential expiry', description: 'Licence or accreditation about to expire.', audience: 'company_staff', category: 'team', channels: ['email'], supportedChannels: ['email', 'push'], timing: 'before_expiry', daysBefore: [30], companyConfigurable: true, templateKey: 'credential_expiry' },
  { triggerKey: 'support_access_request', name: 'Support access request', description: 'Request for temporary support access (email and company inbox).', audience: 'company_staff', category: 'support', channels: ['email'], supportedChannels: ['email', 'push'], timing: 'immediate', templateKey: 'support_access_request' },
  { triggerKey: 'task_overdue', name: 'Task overdue', description: 'Reminder while a task is past its due time.', audience: 'field_staff', category: 'job', channels: ['push'], supportedChannels: ['push', 'email'], timing: 'reminder_until_done', remindEveryHours: 24, maxReminders: 3, templateKey: 'task_overdue' },
  { triggerKey: 'correction_due', name: 'Correction due', description: 'Reminder before a returned item is due.', audience: 'field_staff', category: 'job', channels: ['push'], supportedChannels: ['push', 'email'], timing: 'before_due', timingHours: 1, templateKey: 'correction_due' },
  { triggerKey: 'correction_overdue', name: 'Correction overdue', description: 'Reminder while a returned item is past its due time.', audience: 'field_staff', category: 'job', channels: ['push', 'email'], supportedChannels: ['push', 'email'], timing: 'reminder_until_done', remindEveryHours: 24, maxReminders: 3, templateKey: 'correction_overdue' },
  { triggerKey: 'document_outstanding', name: 'Document outstanding', description: 'Reminder while a required document is missing or returned.', audience: 'company_staff', category: 'job', channels: ['email'], supportedChannels: ['email', 'push'], timing: 'reminder_until_done', remindEveryHours: 72, maxReminders: 3, templateKey: 'document_outstanding' },
  { triggerKey: 'export_ready', name: 'Export ready', description: 'A background CSV export can be downloaded.', audience: 'company_staff', category: 'system', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'export_ready' },
  { triggerKey: 'privacy_request_review', name: 'Personal-data request review', description: 'A personal-data request waits for approval.', audience: 'company_staff', category: 'approvals', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'privacy_request_review' },
  { triggerKey: 'file_quarantined', name: 'File quarantined', description: 'The malware scan blocked an uploaded file.', audience: 'company_staff', category: 'security', channels: ['email'], supportedChannels: ['email', 'push'], timing: 'immediate', templateKey: 'file_quarantined' },
  { triggerKey: 'checklist_migration_review', name: 'Checklist change review', description: 'A checklist version change waits for a second person.', audience: 'company_staff', category: 'approvals', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'checklist_migration_review' },
  { triggerKey: 'integration_outage', name: 'Integration outage', description: 'A provider is down, or has recovered.', audience: 'platform_staff', category: 'system', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'integration_outage' },
  { triggerKey: 'support_access_decision', name: 'Support access decision', description: 'Company decision on a support request (platform inbox).', audience: 'platform_staff', category: 'support', channels: ['email'], supportedChannels: ['email'], timing: 'immediate', templateKey: 'support_access_decision' },
];

/** Change note of every seeded version 1. */
export const SEEDED_TEMPLATE_CHANGE_NOTE = 'Initial wording installed with the platform.';

export async function seedMessageTemplates(tx: Tx): Promise<void> {
  const now = new Date();
  for (const t of MESSAGE_TEMPLATE_SEEDS) {
    const meta = {
      name: t.name,
      description: t.description,
      audience: t.audience,
      allowedVariables: t.allowedVariables,
      sampleValues: t.sampleValues,
      allowsSigningLink: t.allowsSigningLink ?? false,
      hasCta: Boolean(t.ctaLabel),
      usesPersonalData: t.usesPersonalData ?? false,
    };
    const [existing] = await tx.select({ id: messageTemplates.id }).from(messageTemplates).where(eq(messageTemplates.key, t.key)).limit(1);
    let templateId: string;
    if (existing) {
      templateId = existing.id;
      await tx.update(messageTemplates).set(meta).where(eq(messageTemplates.id, templateId));
    } else {
      const [created] = await tx
        .insert(messageTemplates)
        .values({ key: t.key, ...meta })
        .returning({ id: messageTemplates.id });
      templateId = created.id;
    }
    const [anyVersion] = await tx
      .select({ id: messageTemplateVersions.id })
      .from(messageTemplateVersions)
      .where(eq(messageTemplateVersions.templateId, templateId))
      .limit(1);
    if (anyVersion) continue;
    await tx.insert(messageTemplateVersions).values({
      templateId,
      versionNo: 1,
      status: 'published',
      title: t.title,
      body: t.body,
      smsText: t.smsText ?? null,
      pushText: t.pushText ?? null,
      ctaLabel: t.ctaLabel ?? null,
      changeNote: SEEDED_TEMPLATE_CHANGE_NOTE,
      publishedBy: SYSTEM_ACTOR_ID,
      publishedAt: now,
    });
  }
}

export async function seedNotificationRules(tx: Tx): Promise<void> {
  await tx
    .insert(notificationRules)
    .values(
      NOTIFICATION_RULE_SEEDS.map((r) => ({
        triggerKey: r.triggerKey,
        name: r.name,
        description: r.description,
        audience: r.audience,
        category: r.category,
        channels: r.channels,
        supportedChannels: r.supportedChannels,
        timing: r.timing,
        timingHours: r.timingHours ?? null,
        remindEveryHours: r.remindEveryHours ?? null,
        maxReminders: r.maxReminders ?? null,
        daysBefore: r.daysBefore ?? null,
        enabled: true,
        locked: r.locked ?? false,
        companyConfigurable: r.companyConfigurable ?? false,
        templateKey: r.templateKey,
      })),
    )
    .onConflictDoNothing({ target: notificationRules.triggerKey });
}
