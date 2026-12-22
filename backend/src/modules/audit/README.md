# audit module

Read side of the append-only audit trail and the location access log. Writing audit entries stays
with the core `AuditService` (`src/core/audit`); this module never updates or deletes rows.

| Route | Permission | Screen |
|---|---|---|
| `GET /platform/audit-events` | `platform.audit.read` | S18 list (filters `q`, `module`, `result`, `actorType`, `from`, `to`, `ref`, `correlationId`, `companyId`, `actorUserId`, `entityType`, `entityId`) |
| `GET /platform/audit-events/export` | `platform.audit.read` | S18 "Export CSV" (audited `audit.exported`, 50,000 row cap) |
| `GET /platform/audit-events/integrity` | `platform.audit.read` | whole-chain tamper check (`audit_logs_first_broken_seq()`) |
| `GET /platform/audit-events/:eventId` | `platform.audit.read` | S18-A (changes, provider event, message, hash/link check) |
| `GET /platform/location-access[/export]` | `platform.audit.read` | location access log across companies (BRD p14) |
| `GET /activity[/export]` | `activity.read` / `activity.export` | C30 company activity (`jobId`, `eventType`, `actorId`, deep-link ids) |
| `GET /activity/location-access[/export]` | `activity.read` / `activity.export` | the company's own location access log |

## Classification

`module`, `result` and `source` are stored when the writer knows them and derived on read otherwise
(`audit-classification.ts`, the same rules in TypeScript and SQL). Platform readers see entries without
a company, support-access entries, and company entries of platform-concern modules (security,
companies, users, billing, ledger, payments, support, governance) that are not tied to a job. Tenant
job and evidence history stays in the company log (BRD p4); field values of job rows are withheld in S18-A.

## Location access log (BRD p14)

`AccessLogService` is exported (the module is global). Every endpoint that returns coordinates, a map
centred on a site or a computed distance calls it in the same transaction:

```ts
await this.accessLog.record({
  subjectType: 'evidence_asset', subjectId: asset.id, jobId,
  dataKinds: ['coordinates', 'distance'], purpose: 'evidence_review',
  endpoint: 'GET /jobs/:jobId/evidence/:assetId',
});
// List responses: omit subjectId and pass itemCount (0 writes nothing).
```

Actor, membership, device, support grant, signing link, IP, user agent and correlation id come from
the request context; platform readers outside a support grant pass `companyId`.
