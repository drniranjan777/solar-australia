import { groupReasons, operationsCsvRows, statusLabel, topReason } from './company-reports.service';
import type { OperationsReport } from './dto/company-reports.response';

describe('company reports helpers', () => {
  it('groups return reasons with every group present and unknown or missing codes as other', () => {
    const reasons = groupReasons([
      { reason_code: 'missing_serial', n: 2 },
      { reason_code: 'duplicate_serial', n: 1 },
      { reason_code: 'outside_radius', n: 1 },
      { reason_code: null, n: 2 },
      { reason_code: 'not_a_code', n: 1 },
    ]);
    expect(reasons).toEqual([
      { reason: 'serial', count: 3 },
      { reason: 'gps', count: 1 },
      { reason: 'photo', count: 0 },
      { reason: 'document', count: 0 },
      { reason: 'signature', count: 0 },
      { reason: 'other', count: 3 },
    ]);
    expect(topReason(reasons)).toEqual({ reason: 'serial', count: 3 });
    expect(topReason(groupReasons([]))).toBeNull();
  });

  it('keeps the legend order on ties', () => {
    expect(topReason(groupReasons([{ reason_code: 'outside_radius', n: 2 }, { reason_code: 'blurred', n: 2 }]))).toEqual({ reason: 'gps', count: 2 });
  });

  it('labels statuses with the C02 vocabulary', () => {
    expect(statusLabel('field_submitted')).toBe('In review');
    expect(statusLabel('exported')).toBe('Exported');
  });

  it('flattens the report into CSV lines', () => {
    const report = {
      range: { from: '2026-11-01', to: '2026-11-02', timeZone: 'Australia/Melbourne', today: '2026-11-02', defaulted: false, maxDays: 366 },
      kpis: {
        firstPass: { rate: 0.875, approved: 7, submissions: 8 },
        returnedJobs: { count: 1, topReason: 'serial', topReasonCount: 1 },
        medianExportDays: 2.4,
        exportedJobs: 5,
        totalStcs: 400,
        unavailableEstimates: 1,
        jobs: 9,
      },
      jobsCreated: [
        { date: '2026-11-01', count: 2 },
        { date: '2026-11-02', count: 0 },
      ],
      returnReasons: groupReasons([{ reason_code: 'missing_serial', n: 1 }]),
      crew: [{ leadInstallerId: 'm1', name: 'Leo Chen', submitted: 8, firstPass: 7, returned: 1, medianDays: 2.4 }],
      pilotMeasures: {
        incompleteSerialSets: { jobs: 1, submittedJobs: 8, perJob: 0.125 },
        uploadRetries: { retries: 4, uploadsWithRetries: 2, uploads: 20 },
        medianAssignmentToExportHours: 57.6,
        baselines: [],
      },
    } as OperationsReport;
    const rows = operationsCsvRows(report);
    expect(rows.find((r) => r.item === 'First-pass approval (%)')?.value).toBe(87.5);
    expect(rows.filter((r) => r.section === 'Jobs created')).toHaveLength(2);
    expect(rows.filter((r) => r.section === 'Reasons for return')).toHaveLength(6);
    expect(rows.find((r) => r.section === 'Crew breakdown')).toMatchObject({ item: 'Leo Chen', submitted: 8, firstPass: 7, returned: 1, medianDays: 2.4 });
  });
});
