# stc-rules

S07 STC calculation rules (Super Admin) and the STC engine used by every estimate.

## Principle

No regulatory formula, factor, zone, rating, deeming period, band or rounding rule lives in code.
The engine (`engine/`) only knows two *method shapes*; every number comes from a published rule
version's `parameters` (JSON data with a canonical sha256 `parametersHash`) and `validInputs`.
The BRD worked example (65 PV + 154 battery = 219 STCs) is a fixture of the illustrative demo
rules, not code.

| Method | Formula shape (data-driven) |
| --- | --- |
| `pv_postcode_zone_deeming` | capacity kW × rating(zone(postcode)) × deeming years (capped by the period for the install date) |
| `battery_capacity_band_taper` | Σ overlap(usable kWh, band) × band share × date-band factor |

Arithmetic is exact (BigInt rationals, `engine/decimal.ts`); rounding mode is data (floor, ceil,
half_up, half_even) and applies once to each component.

## StcEngineService (exported)

```ts
calculate(inputs: StcCalculationInputs, at: string | Date, options?: { allowIllustrative?: boolean }): Promise<StcCalculation>
ruleOptions(technology: 'pv' | 'battery', at, state?, options?): Promise<StcRuleOptions>
```

* `at` is the installation date (a `Date` is converted in Australia/Melbourne).
* Only `published` or `superseded` versions covering the date serve estimates; a state-specific
  version beats a national one; the highest version number wins.
* Illustrative versions serve only with `allowIllustrative: true` **and** `APP_ENV !== 'production'`.
* When nothing applies the result is `{ unavailable: true, reason, message }` ("Estimate unavailable");
  callers must block the estimate, never fall back to a constant.
* Every component carries provenance: rule version id/number, parameters hash, rounding mode,
  reference source, breakdown and the unrounded value.
* Runs in the caller's transaction scope; tenants see published/superseded/retired versions only (RLS).
* `ruleOptions` returns `validInputs` (e.g. `systemClasses` for BRD-p11-06, `minPanelCount` for
  BRD-p03-04) and the maximum deeming years for the job wizard.

## Workflow

draft → (fixtures + passing test run on the exact parameters hash + rounding confirmed + reference
source) → submit → `stcRules.requiredReviewers` independent approvals (author never counts; each
approval needs step-up) → `published` (or `scheduled` when effective in the future; the activation job
promotes it every 10 minutes). Publishing closes an open-ended predecessor with the same regions
(`effective_to` = day before, `closed_by_version_id`) and supersedes it on activation. Any other
overlap is 409 `OVERLAP`. Retiring a scheduled successor before its date reopens the predecessor;
retiring a published version leaves a gap (estimates become unavailable, T09).

Edits to parameters, valid inputs, rounding or dates reset every fixture to "Not run".
Database triggers freeze non-draft content and fixtures; test runs are append-only.

## API (`/api/v1/platform/stc-rules`)

`GET|POST versions`, `GET|PATCH|DELETE versions/:id`, `POST versions/:id/submit`,
`POST versions/:id/approvals`, `POST versions/:id/retire`, `GET|POST versions/:id/fixtures`,
`DELETE versions/:id/fixtures/:fixtureId`, `GET|POST versions/:id/test-runs`,
`GET|POST reference-sources`, `PATCH reference-sources/:id`, `GET controls`.

Permissions: `platform.rules.read` (view), `platform.rules.manage` (draft, fixtures, tests, sources),
`platform.rules.publish` (approve/return, retire).

## Tests

* `engine/*.spec.ts`: exact arithmetic, rounding, both methods, boundaries, selection, provenance, validation.
* `test/stc-rules.e2e-spec.ts`: the full workflow, permissions, overlap, activation, retirement, tenant visibility.
* `test/stc-rules-demo.e2e-spec.ts`: the illustrative demo data and the BRD worked example.
