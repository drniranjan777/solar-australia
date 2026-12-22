# ledger module (MODULES.md row 8)

Prepaid STC credits and the S14 usage ledger (BRD p5 usage reporting, p11 second review, p12 reserve /
consume / release and immutable ledger).

## LedgerService (exported)

The only writer of `credit_ledger_entries` and `company_credit_balances`. Payments and billing import
`LedgerModule` and inject it; every method joins the caller's open transaction.

| Method | Movement | Idempotency key |
|---|---|---|
| `balance(companyId)` | read | - |
| `post(input)` | any deltas, never below zero (422 `INSUFFICIENT_CREDITS`) | caller's `idempotencyKey` (unique per company) |
| `credit(...)` | purchase / grant / allowance / opening: +available | caller's |
| `expire(...)` | -available | caller's |
| `adjust(...)` | ±available (approved adjustments) | `adjustment:{id}:approve` |
| `reserve({companyId, billingEventId, units, ...})` | available -> reserved, RES-#### | `reservation:{id}:hold` (one held per billing event) |
| `consume(reservationId)` | reserved -> used | `reservation:{id}:consume` |
| `release(reservationId, reason)` | reserved -> available | `reservation:{id}:release` |

Units are integers, amounts integer cents. Entries are append-only (database triggers). The balance row is
locked `FOR UPDATE` before every posting. In a company session the database only allows hold, release and
usage postings.

## Endpoints

- Platform: `GET /platform/ledger/summary|entries|entries/export|companies`,
  `GET /platform/companies/:companyId/credits`, `POST /platform/companies/:companyId/credit-adjustments`,
  `GET /platform/credit-adjustments[/reviewers|/:id]`, `POST /platform/credit-adjustments/:id/approve|reject|withdraw`.
- Company: `GET /billing/credits/ledger` and `/billing/credits/ledger/export` (`billing.read`, RLS-scoped).
