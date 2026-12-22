import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

// Types mirror backend/src/modules/company-settings/dto/company-settings.response.ts field for field.

export interface OptionItem {
  value: string;
  label: string;
}

export interface PartnerOption {
  id: string;
  name: string;
  status: 'active' | 'inactive';
  isDefault: boolean;
}

export interface CompanyProfile {
  id: string;
  code: string;
  tradingName: string;
  legalName: string;
  abn: string | null;
  state: string;
  timezone: string;
  officeEmail: string | null;
  phoneE164: string | null;
  addressLine: string | null;
  suburb: string | null;
  postcode: string | null;
  officeAddress: string | null;
  customerUpdateChannels: string;
  contactName: string | null;
  billingName: string | null;
  billingEmail: string | null;
  website: string | null;
  retailerId: string | null;
  defaultPartnerId: string | null;
  rowVersion: number;
}

export interface CompanyBranding {
  hasLogo: boolean;
  logoUrl: string | null;
  logoUrlExpiresAt: string | null;
  logoSha256: string | null;
}

export interface CompanyDefaults {
  defaultJobType: string | null;
  coesRequiredDefault: boolean;
  credentialExpiryWarningDays: number | null;
  platformCredentialExpiryWarningDays: number;
  fieldShareTeamPhone: boolean;
  businessHours: { start: string; end: string } | null;
}

export interface SubscriptionSummary {
  planName: string;
  status: string;
  startsOn: string;
  endsOn: string;
  pvRateCents: number | null;
  batteryRateCents: number | null;
}

export interface JobTypeOption {
  value: string;
  label: string;
  enabled: boolean;
}

export interface SettingsOptions {
  states: OptionItem[];
  timezones: string[];
  stateTimezones: Record<string, string>;
  customerUpdateChannels: OptionItem[];
  retailers: PartnerOption[];
  partners: PartnerOption[];
  jobTypes: JobTypeOption[];
}

export interface CompanySettingsResponse {
  profile: CompanyProfile;
  branding: CompanyBranding;
  defaults: CompanyDefaults;
  subscription: SubscriptionSummary | null;
  currency: string;
  platformSupportEmail: string | null;
  canManage: boolean;
  options: SettingsOptions;
}

export interface NotificationPolicyItem {
  eventKey: string;
  label: string;
  description: string | null;
  category: string;
  audience: string;
  enabled: boolean;
  channels: string[];
  availableChannels: string[];
  supportsLeadTime: boolean;
  leadTimeMinutes: number | null;
  leadTimeLabel: string | null;
  summary: string;
  locked: boolean;
  platformDisabled: boolean;
  customised: boolean;
  rowVersion: number | null;
}

export interface NotificationPolicyList {
  items: NotificationPolicyItem[];
  leadTimes: OptionItem[];
}

export interface IntegrationStatusItem {
  key: string;
  label: string;
  icon: string;
  status: 'connected' | 'degraded' | 'outage' | 'not_connected' | (string & {});
  sandbox: boolean;
  message: string | null;
  checkedAt: string | null;
}

export interface IntegrationStatusList {
  items: IntegrationStatusItem[];
  timezone: string;
}

export interface CompanyPartnerItem {
  id: string;
  kind: 'partner' | 'retailer' | (string & {});
  kindLabel: string;
  name: string;
  abn: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  status: 'active' | 'inactive' | (string & {});
  isDefault: boolean;
  jobCount: number;
  deactivatedAt: string | null;
  updatedAt: string;
  rowVersion: number;
}

export interface CompanyPartnerList {
  items: CompanyPartnerItem[];
}

// Request bodies (backend dto/company-settings.dto.ts).

export interface UpdateProfileBody {
  rowVersion: number;
  tradingName: string;
  state: string;
  timezone: string;
  officeEmail: string | null;
  phone: string | null;
  addressLine: string | null;
  suburb: string | null;
  postcode: string | null;
  customerUpdateChannels: string;
  contactName: string | null;
  billingName: string | null;
  billingEmail: string | null;
  website: string | null;
  defaultRetailerId: string | null;
  defaultPartnerId: string | null;
}

export interface UpdateDefaultsBody {
  rowVersion: number;
  defaultJobType: string | null;
  coesRequiredDefault: boolean;
  credentialExpiryWarningDays: number | null;
  fieldShareTeamPhone: boolean;
  businessHoursStart?: string | null;
  businessHoursEnd?: string | null;
}

export interface UpdatePolicyBody {
  enabled: boolean;
  channels: string[];
  leadTimeMinutes?: number | null;
  rowVersion?: number | null;
}

export interface PartnerBody {
  kind?: 'partner' | 'retailer';
  name?: string;
  abn?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  isDefault?: boolean;
  status?: 'active' | 'inactive';
  rowVersion?: number;
}

export const settingsKeys = {
  settings: ['company', 'settings'] as const,
  policies: ['company', 'notification-policies'] as const,
  integrations: ['company', 'integration-status'] as const,
  partners: ['company', 'partners'] as const,
};

export function useCompanySettings() {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.settings, queryFn: () => client.request<CompanySettingsResponse>('/company/settings') });
}

export function useNotificationPolicies() {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.policies, queryFn: () => client.request<NotificationPolicyList>('/company/notification-policies') });
}

export function useIntegrationStatus() {
  const client = useApiClient();
  return useQuery({
    queryKey: settingsKeys.integrations,
    queryFn: () => client.request<IntegrationStatusList>('/company/integration-status'),
    refetchInterval: 5 * 60_000,
  });
}

export function usePartners() {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.partners, queryFn: () => client.request<CompanyPartnerList>('/company/partners', { query: { status: 'all' } }) });
}

export function useSettingsMutations() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const store = (data: CompanySettingsResponse) => queryClient.setQueryData(settingsKeys.settings, data);
  const profile = useMutation({
    mutationFn: (body: UpdateProfileBody) => client.request<CompanySettingsResponse>('/company/profile', { method: 'PATCH', body }),
    onSuccess: (data) => {
      store(data);
      void queryClient.invalidateQueries({ queryKey: settingsKeys.partners });
    },
  });
  const defaults = useMutation({
    mutationFn: (body: UpdateDefaultsBody) => client.request<CompanySettingsResponse>('/company/defaults', { method: 'PATCH', body }),
    onSuccess: store,
  });
  const uploadLogo = useMutation({
    mutationFn: ({ file, rowVersion }: { file: File; rowVersion: number }) => {
      const form = new FormData();
      form.append('rowVersion', String(rowVersion));
      form.append('file', file);
      return client.request<CompanySettingsResponse>('/company/branding/logo', { method: 'POST', body: form });
    },
    onSuccess: store,
  });
  const removeLogo = useMutation({
    mutationFn: (rowVersion: number) => client.request<CompanySettingsResponse>('/company/branding/logo', { method: 'DELETE', query: { rowVersion } }),
    onSuccess: store,
  });
  const policy = useMutation({
    mutationFn: ({ eventKey, body }: { eventKey: string; body: UpdatePolicyBody }) =>
      client.request<NotificationPolicyItem>(`/company/notification-policies/${encodeURIComponent(eventKey)}`, { method: 'PUT', body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKeys.policies }),
  });
  const createPartner = useMutation({
    mutationFn: (body: PartnerBody) =>
      client.request<CompanyPartnerItem>('/company/partners', { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: settingsKeys.partners }), queryClient.invalidateQueries({ queryKey: settingsKeys.settings })]),
  });
  const updatePartner = useMutation({
    mutationFn: ({ id, body }: { id: string; body: PartnerBody }) => client.request<CompanyPartnerItem>(`/company/partners/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: settingsKeys.partners }), queryClient.invalidateQueries({ queryKey: settingsKeys.settings })]),
  });
  return { profile, defaults, uploadLogo, removeLogo, policy, createPartner, updatePartner };
}
