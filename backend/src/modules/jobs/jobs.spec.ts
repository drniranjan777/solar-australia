import { capacityText, computeTotals } from './job-totals';
import { validateJob, type ValidationContext } from './job-validation';
import { toLine } from './job-equipment.service';

const snapshot = (over: Record<string, unknown> = {}) => ({
  productId: 'p', productVersionId: 'v', versionNo: 1, category: 'panel', manufacturer: 'Aurora', brand: 'Aurora Works', series: null, model: 'AX-440', variant: '',
  listingId: 'L1', source: 'demo_only', approvedOn: '2025-01-01', expiresOn: '2030-01-01', verifiedOn: null, verificationStatus: 'verified',
  panelW: '440', nominalAcKw: null, mpptCount: null, maxDcLoadingRatio: null, nominalKwh: null, usableKwh: null, moduleCount: null,
  supportedConfiguration: null, serialUnit: null, serialPattern: null, takenAt: '2026-12-01T00:00:00.000Z', ...over,
});
const line = (category: string, quantity: number, snap: Record<string, unknown> = {}, over: Record<string, unknown> = {}) =>
  ({ id: `${category}-${quantity}`, lineNo: 1, category, productId: 'p', productVersionId: 'v', snapshot: snapshot({ category, ...snap }), snapshotStatus: 'valid', listingState: 'active', quantity, removedAt: null,
    batteryAggregatedControl: null, batteryDefaultsChanged: null, batterySettings: null, ...over }) as never;

const settings = {
  serviceAreaStates: ['VIC'], pinAddressWarningMetres: 200, defaultNumberPrefix: 'SL', firstNumber: 1001, installationDateWarnPastDays: 90, installationDateWarnFutureDays: 365,
  duplicateDateWindowDays: 0, duplicateEquipmentTolerancePercent: 0, minPanelCountWarning: null, externalStatusOptions: [], csvExportAsyncThreshold: 5000, timezone: 'Australia/Melbourne',
};

function context(over: Partial<ValidationContext> = {}, job: Record<string, unknown> = {}): ValidationContext {
  return {
    job: {
      id: 'j', jobType: 'PV', status: 'draft', name: 'Linden Road solar', reference: 'BL-1', partnerId: 'pa', retailerId: 're', installationDate: '2026-12-20', clientType: 'individual',
      gridConnection: 'grid_connected', nmi: '6305123456', classification: 'new', previousSystem: null, propertyUse: 'residential', buildingStatus: 'existing', storeys: 1, mounting: 'building',
      deemingPeriodMode: 'maximum', deemingPeriodYears: 5, previousFailedClaim: false, previousFailedClaimNotes: null, multipleSystemsAtAddress: false, ...job,
    } as never,
    customer: { type: 'individual', firstName: 'Amelia', lastName: 'Park', phone: '+61355500110', mobile: '+61491570006', missingChannelReasons: {}, archivedAt: null } as never,
    site: { streetNumber: '18', unitType: null, unitNumber: null, streetName: 'Linden', streetType: 'Road', suburb: 'Brighton', state: 'VIC', postcode: '3186', geocodeStatus: 'matched',
      postalSameAsSite: true, postalAddress: null, pinStatus: 'confirmed', addressLatitude: -37.9091, addressLongitude: 144.9924, latitude: -37.9091, longitude: 144.9924 } as never,
    lines: [line('panel', 20), line('inverter', 1, { panelW: null, nominalAcKw: '5' })],
    partners: [{ id: 'pa', kind: 'partner', status: 'active' }, { id: 're', kind: 'retailer', status: 'active' }],
    team: [{ jobRole: 'installer', status: 'planned' }],
    settings,
    today: '2026-12-19',
    eligibleJobTypes: ['PV', 'PVB'],
    restricted: false,
    templateAvailable: true,
    deemingYearsOffered: [1, 2, 3, 4, 5],
    minPanelCount: null,
    openDuplicates: [],
    referenceReusedOn: [],
    ...over,
  };
}

const codes = (ctx: ValidationContext) => validateJob(ctx).issues.map((i) => i.code);

describe('job validation catalogue (§0.9)', () => {
  it('passes a complete job', () => {
    const out = validateJob(context());
    expect(out.issues).toEqual([]);
    expect(out.canAssign).toBe(true);
    expect(Object.values(out.steps).every((s) => s.complete)).toBe(true);
  });

  it('asks for an eligible PV system class only when the rule version lists classes (BRD p11), before approval', () => {
    const beforeApproval = (ctx: ValidationContext) => validateJob(ctx).beforeApproval.map((i) => i.code);
    expect(beforeApproval(context({ systemClassesOffered: [] }))).not.toContain('job.system_class_required');
    expect(beforeApproval(context({ systemClassesOffered: ['grid_connected'] }))).toContain('job.system_class_required');
    expect(beforeApproval(context({ systemClassesOffered: ['grid_connected'] }, { pvSystemClass: 'off_grid' }))).toContain('job.system_class_not_offered');
    const ok = validateJob(context({ systemClassesOffered: ['grid_connected'] }, { pvSystemClass: 'Grid_Connected' }));
    expect(ok.beforeApproval.map((i) => i.code)).not.toContain('job.system_class_not_offered');
    expect(ok.canAssign).toBe(true);
  });

  it('blocks assignment on missing required items, step by step', () => {
    const out = validateJob(context({ customer: null, site: null, lines: [], team: [] }, { name: null, partnerId: null, gridConnection: null }));
    expect(out.canAssign).toBe(false);
    expect(out.steps.customer.complete).toBe(false);
    expect(out.steps.site.complete).toBe(false);
    expect(out.steps.equipment.complete).toBe(false);
    expect(out.steps.team.complete).toBe(false);
    expect(out.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['job.name_required', 'job.partner_required', 'customer.required', 'site.required', 'job.grid_connection_required', 'equipment.panel_required', 'team.installer_required']));
  });

  it('flags grid conflicts and battery rules', () => {
    expect(codes(context({}, { jobType: 'PV', gridConnection: 'grid_with_storage' }))).toContain('job.grid_conflict');
    expect(codes(context({}, { jobType: 'PVB', gridConnection: 'grid_with_storage' }))).toContain('equipment.battery_required');
    const pvb = context({ lines: [line('panel', 20), line('inverter', 1, { nominalAcKw: '5' }), line('battery', 1, { usableKwh: '9.6' }, { batteryDefaultsChanged: true })] }, { jobType: 'PVB', gridConnection: 'grid_with_storage' });
    expect(codes(pvb)).toEqual(expect.arrayContaining(['equipment.battery_control_required', 'equipment.battery_settings_required']));
    expect(codes(context({ lines: [line('panel', 20), line('inverter', 1), line('battery', 1)] }))).toContain('equipment.battery_on_pv');
  });

  it('checks listings on the installation date and warns on pending verification and stale snapshots', () => {
    const out = validateJob(context({ lines: [line('panel', 20, { expiresOn: '2026-12-01' }), line('inverter', 1, { verificationStatus: 'pending' }, { snapshotStatus: 'stale' })] }));
    const byCode = Object.fromEntries(out.issues.map((i) => [i.code, i.severity]));
    expect(byCode['equipment.listing_expired']).toBe('conflict');
    expect(byCode['equipment.pending_verification']).toBe('warning');
    expect(byCode['equipment.newer_record']).toBe('warning');
    expect(out.checks.find((c) => c.code === 'equipment_listing')?.result).toBe('fail');
  });

  it('warns on DC to AC ratio only against a verified limit, and on the panel minimum from rule or setting', () => {
    const ratio = context({ lines: [line('panel', 20), line('inverter', 1, { nominalAcKw: '5', maxDcLoadingRatio: '1.33' })] });
    expect(codes(ratio)).toContain('equipment.dc_ac_ratio');
    const unverified = context({ lines: [line('panel', 20), line('inverter', 1, { nominalAcKw: '5', maxDcLoadingRatio: '1.33', verificationStatus: 'pending' })] });
    expect(codes(unverified)).not.toContain('equipment.dc_ac_ratio');
    expect(codes(context({ minPanelCount: 24 }))).toContain('equipment.panel_count_below_minimum');
    expect(codes(context({ minPanelCount: null }))).not.toContain('equipment.panel_count_below_minimum');
  });

  it('warns on dates outside the configured windows and outside the service area', () => {
    expect(codes(context({}, { installationDate: '2026-01-01' }))).toContain('job.installation_date_past');
    expect(codes(context({}, { installationDate: '2028-06-01' }))).toContain('job.installation_date_future');
    const nsw = context();
    (nsw.site as { state: string }).state = 'NSW';
    expect(codes(nsw)).toContain('site.outside_service_area');
  });

  it('lists C06 gaps before approval without blocking assignment', () => {
    const out = validateJob(context({}, { propertyUse: null, deemingPeriodYears: 7, previousFailedClaim: true }));
    expect(out.canAssign).toBe(true);
    expect(out.beforeApproval.map((i) => i.code)).toEqual(expect.arrayContaining(['job.property_use_required', 'job.deeming_not_offered', 'job.previous_claim_notes_required']));
  });

  it('requires duplicate acknowledgement, a plan, a template and an active company', () => {
    const out = validateJob(context({ openDuplicates: [{ jobNumber: 'SL-1031', message: 'SL-1031 is booked here.' }], restricted: true, templateAvailable: false, eligibleJobTypes: null }));
    expect(out.issues.filter((i) => i.step === 'review').map((i) => i.code)).toEqual(['review.possible_duplicate', 'review.restricted_mode', 'review.no_template', 'review.no_plan']);
    expect(codes(context({ eligibleJobTypes: ['PV'] }, { jobType: 'PVB', gridConnection: 'grid_with_storage' }))).toContain('job.job_type_not_in_plan');
  });
});

describe('equipment totals', () => {
  it('sums DC, AC and storage from the snapshots', () => {
    const totals = computeTotals([line('panel', 25, { panelW: '440' }), line('inverter', 2, { nominalAcKw: '5' }), line('battery', 3, { nominalKwh: '10.2', usableKwh: '9.6', moduleCount: 2 })]);
    expect(totals).toMatchObject({ dcKw: '11.000', acKw: '10.000', dcAcRatio: '1.10', batteryNominalKwh: '30.600', batteryUsableKwh: '28.800', panelCount: 25, batteryModuleCount: 6 });
    expect(computeTotals([])).toMatchObject({ dcKw: null, acKw: null, dcAcRatio: null, panelCount: 0 });
  });

  it('gives no partial capacity when an active line has no rating', () => {
    const totals = computeTotals([
      line('panel', 20, { panelW: '440' }),
      line('panel', 5, { panelW: null }),
      line('inverter', 1, { nominalAcKw: '0' }),
      line('battery', 1, { usableKwh: '10', nominalKwh: '10.4' }),
      line('battery', 1, { usableKwh: '10', nominalKwh: null }),
    ]);
    expect(totals).toEqual({ dcKw: null, acKw: null, dcAcRatio: null, batteryNominalKwh: null, batteryUsableKwh: '20.000', panelCount: 25, inverterCount: 1, batteryModuleCount: 2 });
    // A removed line no longer counts, so its missing rating doesn't either.
    expect(computeTotals([line('panel', 20, { panelW: '440' }), line('panel', 5, { panelW: null }, { removedAt: new Date() })])).toMatchObject({ dcKw: '8.800', panelCount: 20 });
    expect([capacityText('11.000'), capacityText('0.000'), capacityText(null)]).toEqual(['11', null, null]);
  });

  it('warns about an unrated line and never compares a partial DC capacity with the inverter limit', () => {
    const lines = [line('panel', 20), line('panel', 5, { panelW: null }), line('inverter', 1, { nominalAcKw: '5', maxDcLoadingRatio: '1.33' })];
    expect(codes(context({ lines }))).toContain('equipment.rating_missing');
    expect(codes(context({ lines }))).not.toContain('equipment.dc_ac_ratio');
    expect(codes(context({ lines: [line('panel', 20), line('inverter', 1, { nominalAcKw: '5' })] }))).not.toContain('equipment.rating_missing');
    expect(toLine(line('panel', 5, { panelW: null }))).toMatchObject({ unitRatingLabel: 'Not entered', totalLabel: 'Not entered' });
  });

  it('labels lines from the dated snapshot', () => {
    expect(toLine(line('panel', 25, { panelW: '500' }))).toMatchObject({ unitRatingLabel: '500 W', totalLabel: '12.5 kW DC', verificationStatus: 'verified' });
    expect(toLine(line('battery', 6, { usableKwh: '5' }))).toMatchObject({ unitRatingLabel: '5 kWh usable', totalLabel: '30 kWh' });
    expect(toLine(line('inverter', 1, { nominalAcKw: '10' }, { snapshotStatus: 'stale' })).verificationStatus).toBe('stale_snapshot');
  });
});
