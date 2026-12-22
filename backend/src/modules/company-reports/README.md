# company-reports module

C27 Operations reports and the UI-12 installation list (company-admin-3).

| Route | Permission | Notes |
| --- | --- | --- |
| `GET /reports/operations` | `operations.read` | KPIs, jobs created per day, reasons for return (all six groups), crew breakdown by lead installer and BRD p2 pilot measures with the company's approved baselines. |
| `GET /reports/operations/export` | `operations.export` | CSV of the same report; audited as `report.operations.exported`. |
| `GET /reports/installations` | `operations.read` or `reports.download` | Jobs installed in the range, newest first, paged. Company-wide with `operations.read`, otherwise the reader's `jobs.read` scope. |
| `GET /reports/installations/export` | `operations.export` | CSV, capped at `exports.csvMaxRows`; audited as `report.installations.exported`. |

Definitions (see the header of `company-reports.service.ts`): jobs are selected by installation
date (drafts and cancelled excluded); a return is a review decision `return` or `report_mismatch`;
first pass is submitted, approved and never returned; export time runs from the first assignment to
the first export; incomplete serial sets count submitted jobs with a required serial task short of
its quantity (BRD p2-43); upload retries add device-reported attempts beyond the first (BRD p2-46);
baselines are the newest approved `pilot_measure_baselines` row per measure (BRD p2-49).
Ranges default to month to date and are limited by `reports.operationsMaxRangeDays`.
