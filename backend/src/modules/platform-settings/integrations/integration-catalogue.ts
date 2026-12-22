import type { IntegrationKind } from '../../../database/schema';

/** UI-12 service rows; `editable` keys have a UI-12-A page here, the others link to their own screens. */
export const INTEGRATION_KEYS = ['maps', 'email-sms', 'push', 'payments', 'file-storage', 'equipment-data'] as const;
export type IntegrationKey = (typeof INTEGRATION_KEYS)[number];

export const EDITABLE_INTEGRATION_KEYS = ['maps', 'push', 'file-storage', 'equipment-data'] as const;
export type EditableIntegrationKey = (typeof EDITABLE_INTEGRATION_KEYS)[number];

export interface SecretField {
  name: string;
  label: string;
  /** Only required in some configurations (e.g. feed credentials for a scheduled feed). */
  requiredWhen?: (config: Record<string, unknown>, mode: string, provider: string) => boolean;
}

export interface ProviderOption {
  value: string;
  label: string;
}

export interface IntegrationDefinition {
  key: IntegrationKey;
  name: string;
  description: string;
  icon: string;
  /** integration_settings.kind rows behind the service. */
  kinds: IntegrationKind[];
  /** Page that edits it. */
  target: string;
  providers: ProviderOption[];
  secrets: SecretField[];
  /** What happens while the service is not connected (UI-12 alert copy). */
  consequence: string;
}

const notSandbox = (_c: Record<string, unknown>, mode: string, provider: string) => mode === 'live' || provider !== 'sandbox';

export const INTEGRATIONS: Record<IntegrationKey, IntegrationDefinition> = {
  maps: {
    key: 'maps',
    name: 'Maps / geocoding',
    description: 'Address search, site pins and satellite view',
    icon: 'map-pin',
    kinds: ['maps'],
    target: '/integrations/maps',
    providers: [
      { value: 'sandbox', label: 'Sandbox (test addresses)' },
      { value: 'google_maps', label: 'Google Maps Platform' },
      { value: 'mapbox', label: 'Mapbox' },
      { value: 'nominatim', label: 'OpenStreetMap Nominatim' },
    ],
    secrets: [{ name: 'apiKey', label: 'API key', requiredWhen: (_c, mode, provider) => mode === 'live' || !['sandbox', 'nominatim'].includes(provider) }],
    consequence: 'Address search falls back to manual pin confirmation until maps and geocoding are connected.',
  },
  'email-sms': {
    key: 'email-sms',
    name: 'Email & SMS',
    description: 'Sender identity, templates and delivery',
    icon: 'send',
    kinds: ['email', 'sms'],
    target: '/communications',
    providers: [],
    secrets: [],
    consequence: 'Invitations, job notifications and signing requests cannot be sent.',
  },
  push: {
    key: 'push',
    name: 'Push notifications',
    description: 'Field app alerts on iOS and Android',
    icon: 'bell-ring',
    kinds: ['push'],
    target: '/integrations/push',
    providers: [
      { value: 'sandbox', label: 'Sandbox (log only)' },
      { value: 'fcm_apns', label: 'Firebase Cloud Messaging and Apple Push' },
    ],
    secrets: [
      { name: 'androidCredentials', label: 'Android credentials (service account JSON)', requiredWhen: notSandbox },
      { name: 'iosKey', label: 'iOS key (.p8)', requiredWhen: notSandbox },
    ],
    consequence: 'Field users see new work only when they open the app.',
  },
  payments: {
    key: 'payments',
    name: 'Payment gateway',
    description: 'Hosted checkout and payment webhooks',
    icon: 'credit-card',
    kinds: ['payments'],
    target: '/payments/settings',
    providers: [],
    secrets: [],
    consequence: 'Companies cannot pay for exports or buy credits.',
  },
  'file-storage': {
    key: 'file-storage',
    name: 'Private file storage',
    description: 'Original evidence, previews and documents',
    icon: 'hard-drive',
    kinds: ['storage'],
    target: '/integrations/file-storage',
    providers: [{ value: 's3', label: 'Amazon S3' }],
    secrets: [{ name: 'accessRole', label: 'Access role reference', requiredWhen: (_c, mode) => mode === 'live' }],
    consequence: 'Evidence uploads stay queued on devices until storage is connected.',
  },
  'equipment-data': {
    key: 'equipment-data',
    name: 'Approved equipment data',
    description: 'Product listing source for the catalogue',
    icon: 'boxes',
    kinds: ['equipment_data'],
    target: '/integrations/equipment-data',
    providers: [{ value: 'product_register', label: 'Product register' }],
    secrets: [{ name: 'feedCredentials', label: 'Feed credentials', requiredWhen: (c) => c.syncMode === 'scheduled_feed' }],
    consequence: 'Catalogue updates rely on manual CSV imports; affected rows show "Pending verification".',
  },
};

export const KEY_TO_KIND: Record<EditableIntegrationKey, IntegrationKind> = {
  maps: 'maps',
  push: 'push',
  'file-storage': 'storage',
  'equipment-data': 'equipment_data',
};

export const AU_STORAGE_REGIONS = [
  { value: 'ap-southeast-2', label: 'Sydney (ap-southeast-2)' },
  { value: 'ap-southeast-4', label: 'Melbourne (ap-southeast-4)' },
] as const;
