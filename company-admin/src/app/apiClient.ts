import { createApiClient } from '@solara/api-client';

/** The portal's single API client: company refresh cookie, base URL from VITE_API_URL or `/api/v1`. */
export const apiClient = createApiClient({ surface: 'company', clientApp: 'company-admin' });
