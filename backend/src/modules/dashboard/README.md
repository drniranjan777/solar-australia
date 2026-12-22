# dashboard module

C01 Installation dashboard (company-admin-1, UI-CA-01) and the header command palette search.

| Route | Permission | Notes |
| --- | --- | --- |
| `GET /dashboard/summary` | `dashboard.read` | KPI tiles. Installation-date range (default month to date, max `dashboard.maxRangeDays`), the C33 job filters, the reader's `jobs.read` scope. In progress and ready for review match `GET /jobs/counts` for the same filters. |
| `GET /dashboard/jobs-created` | `dashboard.read` | Jobs per day by creation date in the company time zone, zero days included; discarded drafts excluded. |
| `GET /dashboard/attention` | `dashboard.read` | "Needs attention": blocker serial issues, location flags, document waits, expired signature links and overdue tasks; red before amber, oldest first; `limit` 1-20 with the full `total`. |
| `GET /search` | `jobs.read` or `customers.read` | Jobs (scope-aware) and customers (only with `customers.read`; email/phone matched only when contact details are visible). Shape used by `company-admin/src/app/shellApi.ts`. |

Parity: the summary applies the job list's filter SQL (`JobListService.filterSql`, through
`job-filters.ts`) and `JobListService.scopeSql`. Every query is one bounded
aggregate per request (no per-job loops). Estimated STCs sum current indicative estimates only; jobs
without one are reported as `unavailableJobs`, never counted as zero.
