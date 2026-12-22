import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Query } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

// Response types mirror backend/src/modules/customers/dto/customers.response.ts field for field.

export type CustomerType = 'individual' | 'organisation';
export type MissingChannelCode = 'no_landline' | 'no_mobile' | 'declined' | 'other';
export type ContactChannel = 'email' | 'sms' | 'phone';

export interface MissingChannelReasonView {
  code: string;
  note: string | null;
}
export interface MissingChannelReasonsView {
  phone: MissingChannelReasonView | null;
  mobile: MissingChannelReasonView | null;
  email: MissingChannelReasonView | null;
}
export interface JobRef {
  id: string;
  jobNumber: string;
  status: string;
  wizardStep: string;
}
export interface SiteSummaryView {
  suburb: string | null;
  count: number;
}
export interface CustomerListItem {
  id: string;
  displayName: string | null;
  type: string;
  siteSummary: SiteSummaryView | null;
  email: string | null;
  mobile: string | null;
  mobileMissingReason: string | null;
  latestJob: JobRef | null;
  jobCount: number;
  archived: boolean;
}
export interface CustomerPage {
  items: CustomerListItem[];
  page: number;
  pageSize: number;
  total: number;
  contactDetailsVisible: boolean;
}
export interface SuburbList {
  items: string[];
}
export interface CustomerView {
  id: string;
  type: string;
  displayName: string | null;
  firstName: string | null;
  lastName: string | null;
  organisationName: string | null;
  abn: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  missingChannelReasons: MissingChannelReasonsView;
  preferredChannel: string | null;
  notes: string | null;
  contactDetailsVisible: boolean;
  archivedAt: string | null;
  createdAt: string;
  jobCount: number;
  nonDraftJobCount: number;
  rowVersion: number;
}
export interface CustomerSiteView {
  id: string;
  formattedAddress: string | null;
  shortAddress: string | null;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
  pinStatus: string;
  pinVersion: number;
  jobCount: number;
  latestJob: JobRef | null;
}
export interface CustomerJobView {
  id: string;
  jobNumber: string;
  reference: string | null;
  name: string | null;
  jobType: string;
  status: string;
  wizardStep: string;
  installationDate: string | null;
  siteShortAddress: string | null;
  dcKw: string | null;
}
export interface CustomerDetail {
  customer: CustomerView;
  sites: CustomerSiteView[];
  jobs: CustomerJobView[];
}
export interface CustomerUpdated {
  customer: CustomerView;
}
export interface CustomerMatch {
  id: string;
  displayName: string | null;
  mobileMasked: string | null;
  emailMasked: string | null;
  matchedOn: Array<'mobile' | 'email'>;
  jobCount: number;
}
export interface CustomerMatchList {
  matches: CustomerMatch[];
}

/** Body of customer writes (backend CustomerFieldsDto). */
export interface CustomerFields {
  type: CustomerType;
  firstName: string | null;
  lastName: string | null;
  organisationName: string | null;
  abn: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  missingChannelReasons: { phone?: { code: MissingChannelCode; note?: string } | null; mobile?: { code: MissingChannelCode; note?: string } | null; email?: { code: MissingChannelCode; note?: string } | null } | null;
  preferredChannel: ContactChannel | null;
  notes: string | null;
}

export const customerKeys = {
  list: (query: Query) => ['customers', 'list', query] as const,
  suburbs: ['customers', 'suburbs'] as const,
  detail: (id: string) => ['customers', 'detail', id] as const,
};

export function useCustomers(query: Query) {
  const client = useApiClient();
  return useQuery({ queryKey: customerKeys.list(query), queryFn: () => client.request<CustomerPage>('/customers', { query }), placeholderData: keepPreviousData });
}

export function useSuburbs() {
  const client = useApiClient();
  return useQuery({ queryKey: customerKeys.suburbs, queryFn: () => client.request<SuburbList>('/customers/suburbs'), staleTime: 60_000 });
}

export function useCustomer(customerId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: customerKeys.detail(customerId), queryFn: () => client.request<CustomerDetail>(`/customers/${customerId}`) });
}

export function useUpdateCustomer(customerId: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<CustomerFields> & { rowVersion: number }) => client.request<CustomerUpdated>(`/customers/${customerId}`, { method: 'PATCH', body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['customers'] });
      void qc.invalidateQueries({ queryKey: ['jobs'] });
    },
  });
}

export function useCustomerMatch() {
  const client = useApiClient();
  return (body: { mobile?: string; email?: string; excludeCustomerId?: string }) =>
    client.request<CustomerMatchList>('/customers/match', { method: 'POST', body });
}
