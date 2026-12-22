/* Test-only fixtures shared by the documents and estimates feature tests (not imported by app code). */
import type { JobView } from '../jobs/api';

const allowed = { allowed: true, reason: null };
export function job(overrides: Partial<JobView> = {}): JobView {
  return {
    id: 'j-1',
    jobNumber: 'SL-1048',
    reference: 'BL-2041',
    name: 'Linden Road solar',
    jobType: 'PV',
    status: 'draft',
    statusChangedAt: '2026-12-10T00:00:00Z',
    installationDate: '2026-12-28',
    partner: { id: 'pa-1', name: 'Harbour Energy Partners' },
    retailer: { id: 're-1', name: 'Southern Solar Retail' },
    accountManager: null,
    clientType: 'individual',
    customer: {
      id: 'cu-1',
      type: 'individual',
      displayName: 'Amelia Park',
      firstName: 'Amelia',
      lastName: 'Park',
      organisationName: null,
      abn: null,
      contactName: null,
      email: 'amelia@example.test',
      phone: null,
      mobile: '+61491570006',
      missingChannelReasons: { phone: { code: 'no_landline', note: null }, mobile: null, email: null },
      preferredChannel: 'sms',
      notes: null,
      contactDetailsVisible: true,
      archivedAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      jobCount: 1,
      nonDraftJobCount: 0,
      rowVersion: 1,
    },
    site: {
      id: 's-1',
      unitType: null,
      unitNumber: null,
      streetNumber: '18',
      streetName: 'Linden',
      streetType: 'Road',
      suburb: 'Brighton',
      state: 'VIC',
      postcode: '3186',
      formattedAddress: '18 Linden Road, Brighton VIC 3186',
      timezone: 'Australia/Melbourne',
      addressLatitude: -37.9091,
      addressLongitude: 144.9924,
      latitude: null,
      longitude: null,
      pinVersion: 0,
      pinStatus: 'unconfirmed',
      pinSource: null,
      pinConfirmedAt: null,
      pinConfirmedByName: null,
      geocodeStatus: 'matched',
      postalSameAsSite: true,
      postalAddress: null,
      accessNotes: null,
      distanceFromAddressM: null,
      sharedWithOtherJobs: false,
    },
    siteTimezone: 'Australia/Melbourne',
    gridConnection: 'grid_connected',
    nmi: '6305123456',
    nmiMasked: false,
    meterNumber: null,
    gridApplicationRef: null,
    classification: null,
    previousSystem: null,
    buildingStatus: null,
    propertyUse: null,
    storeys: null,
    mounting: null,
    deemingPeriodMode: null,
    deemingPeriodYears: null,
    pvSystemClass: null,
    previousFailedClaim: null,
    previousFailedClaimNotes: null,
    multipleSystemsAtAddress: null,
    meterBoxSeparate: null,
    requiredBoardCount: 1,
    coesRequired: true,
    notes: null,
    battery: { aggregatedControl: null, defaultsChanged: null, changedSettings: null },
    totals: { dcKw: '8.800', acKw: '5.000', dcAcRatio: '1.76', batteryNominalKwh: null, batteryUsableKwh: null, panelCount: 20, inverterCount: 1, batteryModuleCount: 0 },
    estimate: { status: 'none', totalStcs: null, pvStcs: null, batteryStcs: null, reason: null },
    externalStatus: null,
    wizard: { step: 'site', completedSteps: ['customer'], visitedSteps: ['customer', 'site'] },
    validationStatus: 'incomplete',
    missingRequiredCount: 2,
    cancellation: null,
    version: 7,
    revision: 1,
    approvedRevision: null,
    allowedActions: { edit: allowed, editReopensReview: { allowed: false, reason: null }, assign: allowed, cancel: allowed, discardDraft: allowed, setExternalStatus: { allowed: false, reason: 'Assign the job first.' }, viewActivity: allowed, viewCustomer: allowed },
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-10T00:00:00Z',
    ...overrides,
  };
}

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Headers;
}

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
export const notFound = () => json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);

export function me(permissions: string[]) {
  return {
    user: { id: 'u-nina', email: 'nina@example.test', firstName: 'Nina', lastName: 'Patel', initials: 'NP', mobile: null, mfaEnabled: true },
    surface: 'company',
    company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active', restricted: false, timezone: 'Australia/Melbourne' },
    membership: { id: 'm-nina', roles: [] },
    platformRole: null,
    permissions: permissions.map((code) => ({ code, scope: 'company' })),
    companies: [],
    session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
    environment: 'staging',
    timezone: 'Australia/Melbourne',
  };
}

/** A fetch double: records calls, answers auth and the job, then delegates to `handler` (404 when it returns undefined). */
export function makeFetch(calls: Call[], permissions: () => string[], handler: (call: Call) => Response | undefined | Promise<Response | undefined>): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const text = request.method === 'GET' || request.method === 'DELETE' ? '' : await request.text();
    const call: Call = { method: request.method, path, query: url.searchParams, body: text ? JSON.parse(text) : undefined, headers: request.headers };
    calls.push(call);
    if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
    if (path === '/auth/me') return json(me(permissions()));
    const answer = await handler(call);
    if (answer) return answer;
    if (path === '/jobs/j-1' && request.method === 'GET') return json(job());
    if (path === '/jobs/j-1/overview') return json({});
    return notFound();
  };
}
