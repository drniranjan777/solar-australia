import type { Schemas } from '@solara/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

// Response types mirror backend/src/modules/communications/platform/dto/communications.response.ts field for field.

export type MessageChannel = 'email' | 'sms' | 'push';
export type SmtpSecurity = 'starttls' | 'tls';
export type SmsProvider = 'sandbox' | 'twilio';
export type RuleTiming = 'immediate' | 'after_professionals_sign' | 'before_due' | 'reminder_until_done' | 'before_expiry';
export type RuleDeliveryState = 'sent' | 'retry' | 'failed' | 'pending' | 'not_sent' | 'off';

export type CommunicationsOption = Schemas['CommunicationsOption'];

export interface SecretStateView {
  configured: boolean;
  last4: string | null;
}

export interface ChannelTestResultView {
  ok: boolean;
  message: string;
  messageReference: string | null;
}

export interface ChannelStateView {
  environment: 'sandbox' | 'live' | null;
  configStatus: string;
  healthStatus: string;
  lastTestedAt: string | null;
  lastTestResult: ChannelTestResultView | null;
  apiKey: SecretStateView;
  rowVersion: number;
}

export interface EmailSettingsView extends ChannelStateView {
  smtpHost: string | null;
  smtpPort: number | null;
  smtpSecurity: SmtpSecurity | null;
  senderNamePattern: string | null;
  senderNameExample: string | null;
  fromAddress: string | null;
  domainStatus: string;
  configured: boolean;
}

export interface SmsSettingsView extends ChannelStateView {
  provider: SmsProvider;
  providerLabel: string;
  senderId: string | null;
  configured: boolean;
}

export interface TestRecipientView {
  email: string | null;
  mobile: string | null;
  pushDevices: number;
}

export interface CommunicationSettingsView {
  email: EmailSettingsView;
  sms: SmsSettingsView;
  smsProviders: CommunicationsOption[];
  smtpSecurityOptions: CommunicationsOption[];
  testRecipient: TestRecipientView;
  canManage: boolean;
}

export type TestMessageQueued = Schemas['TestMessageQueued'];

export interface DeliveryRuleView {
  triggerKey: string;
  name: string;
  description: string | null;
  audience: string;
  channels: MessageChannel[];
  supportedChannels: MessageChannel[];
  channelsLabel: string;
  timing: RuleTiming;
  timingHours: number | null;
  remindEveryHours: number | null;
  maxReminders: number | null;
  daysBefore: number[];
  timingLabel: string;
  enabled: boolean;
  locked: boolean;
  companyConfigurable: boolean;
  templateKey: string;
  templateName: string;
  lastDelivery: RuleDeliveryState;
  lastDeliveryAt: string | null;
  lastDeliveryReference: string | null;
  rowVersion: number;
}

export interface DeliveryRuleList {
  items: DeliveryRuleView[];
}

export interface TemplateVersionView {
  id: string;
  versionNo: number;
  status: 'draft' | 'published' | 'archived';
  title: string;
  body: string;
  smsText: string | null;
  pushText: string | null;
  ctaLabel: string | null;
  changeNote: string | null;
  authorName: string | null;
  publishedByName: string | null;
  publishedAt: string | null;
  updatedAt: string;
  rowVersion: number;
}

export interface TemplateVariableView {
  name: string;
  token: string;
  sample: string | null;
}

export interface TemplateDetail {
  key: string;
  name: string;
  description: string | null;
  audience: string;
  variables: TemplateVariableView[];
  allowsSigningLink: boolean;
  hasCta: boolean;
  usesPersonalData: boolean;
  channels: MessageChannel[];
  usedBy: string[];
  published: TemplateVersionView | null;
  draft: TemplateVersionView | null;
  canManage: boolean;
}

export type TemplateProblem = Schemas['TemplateProblem'];

export interface TemplatePreview {
  eyebrow: string;
  title: string;
  body: string;
  smsText: string | null;
  smsLength: number | null;
  smsParts: number | null;
  pushText: string | null;
  ctaLabel: string | null;
  channelsLabel: string;
  personalData: boolean;
  source: 'draft' | 'published' | 'unsaved';
  versionNo: number | null;
  problems: TemplateProblem[];
}

export interface EmailSettingsInput {
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: SmtpSecurity;
  senderNamePattern: string;
  fromAddress: string;
  apiKey?: string;
  rowVersion: number;
}

export interface SmsSettingsInput {
  provider: SmsProvider;
  /** Optional with Sandbox. */
  senderId?: string;
  apiKey?: string;
  rowVersion: number;
}

export interface RuleInput {
  channels: MessageChannel[];
  timing: RuleTiming;
  timingHours?: number;
  remindEveryHours?: number;
  maxReminders?: number;
  enabled: boolean;
  rowVersion: number;
}

export interface TemplateContent {
  title: string;
  body: string;
  smsText?: string;
  pushText?: string;
  ctaLabel?: string;
}

export const communicationsKeys = {
  all: ['communications'] as const,
  settings: () => ['communications', 'settings'] as const,
  rules: () => ['communications', 'rules'] as const,
  template: (key: string) => ['communications', 'template', key] as const,
  preview: (key: string) => ['communications', 'template', key, 'preview'] as const,
};

const BASE = '/platform/communications';
const tpl = (key: string, suffix = '') => `${BASE}/templates/${encodeURIComponent(key)}${suffix}`;

export function useCommunicationSettings() {
  const client = useApiClient();
  return useQuery({ queryKey: communicationsKeys.settings(), queryFn: () => client.request<CommunicationSettingsView>(`${BASE}/settings`) });
}

export function useDeliveryRules() {
  const client = useApiClient();
  return useQuery({ queryKey: communicationsKeys.rules(), queryFn: () => client.request<DeliveryRuleList>(`${BASE}/rules`) });
}

export function useTemplate(key: string) {
  const client = useApiClient();
  return useQuery({ queryKey: communicationsKeys.template(key), queryFn: () => client.request<TemplateDetail>(tpl(key)) });
}

/** Rendered draft (or published) version with sample values. */
export function useStoredPreview(key: string, enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: communicationsKeys.preview(key), queryFn: () => client.request<TemplatePreview>(tpl(key, '/preview')), enabled });
}

export function useCommunicationActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: communicationsKeys.all });

  const saveSettings = useMutation({
    mutationFn: (body: { email: EmailSettingsInput; sms: SmsSettingsInput }) => client.request<CommunicationSettingsView>(`${BASE}/settings`, { method: 'PUT', body }),
    onSuccess: (data) => {
      queryClient.setQueryData(communicationsKeys.settings(), data);
    },
  });
  const sendTest = useMutation({
    mutationFn: (body: { channel: MessageChannel; templateKey?: string }) =>
      client.request<TestMessageQueued>(`${BASE}/test`, { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: invalidate,
  });
  const updateRule = useMutation({
    mutationFn: ({ triggerKey, ...body }: RuleInput & { triggerKey: string }) =>
      client.request<DeliveryRuleView>(`${BASE}/rules/${encodeURIComponent(triggerKey)}`, { method: 'PUT', body }),
    onSuccess: invalidate,
  });
  return { saveSettings, sendTest, updateRule };
}

export function useTemplateActions(key: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const store = (data: TemplateDetail) => {
    queryClient.setQueryData(communicationsKeys.template(key), data);
    void queryClient.invalidateQueries({ queryKey: communicationsKeys.preview(key) });
    void queryClient.invalidateQueries({ queryKey: communicationsKeys.rules() });
  };

  const preview = useMutation({
    mutationFn: (draft: TemplateContent) => client.request<TemplatePreview>(tpl(key, '/preview'), { method: 'POST', body: { draft } }),
  });
  const saveDraft = useMutation({
    mutationFn: (body: TemplateContent & { changeNote?: string; rowVersion: number }) => client.request<TemplateDetail>(tpl(key, '/draft'), { method: 'PUT', body }),
    onSuccess: store,
  });
  const discardDraft = useMutation({
    mutationFn: (rowVersion: number) => client.request<TemplateDetail>(tpl(key, '/draft'), { method: 'DELETE', query: { rowVersion } }),
    onSuccess: store,
  });
  const publish = useMutation({
    mutationFn: (body: { changeNote: string; rowVersion: number }) =>
      client.request<TemplateDetail>(tpl(key, '/publish'), { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: store,
  });
  return { preview, saveDraft, discardDraft, publish };
}
