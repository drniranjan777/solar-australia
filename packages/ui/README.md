# @solara/ui

Shared design system for the two Solara web portals (`super-admin`, `company-admin`): design tokens as a
Tailwind CSS v4 theme, a faithful port of the prototype stylesheet as component classes, accessible React 19
components, en-AU formatting helpers and hooks.

Visual source of truth: `docs/design/prototype-style.css` and `docs/design/screens/<ID>.html`. Behaviour and copy:
`docs/specs/*.md` (§0 of each spec). Engineering rules: `docs/CONVENTIONS.md`.

## Usage

```ts
// main.tsx (once per app, before the app's own CSS)
import '@solara/ui/styles.css';

import { DeskLayout, Sidebar, Header, Page, PageHeading, Panel, Pill, statusPill, Table } from '@solara/ui';
import { formatAud, formatDate } from '@solara/ui/format';
import siteImage from '@solara/ui/assets/site.png';
```

Wrap the app in `<ToastProvider>` (for `useToast`) inside the router (NavLink-based components need a router context;
components that only navigate optionally work without one).

The developer gallery renders every component in its states. Mount it at a development-only route:

```tsx
const Gallery = lazy(() => import('@solara/ui/gallery').then((m) => ({ default: m.Gallery })));
// { path: '/__gallery', element: <Gallery /> } only when import.meta.env.DEV
```

### Exports

| Specifier | Content |
|---|---|
| `@solara/ui` | All components, hooks, `cn()` and the format helpers |
| `@solara/ui/format` | Format/parse helpers only (no React), safe for non-UI code |
| `@solara/ui/styles.css` | Tailwind v4 entry: `@import 'tailwindcss'`, `@source` for this package, `@font-face`, `@theme`, base and components layers |
| `@solara/ui/gallery` | `<Gallery/>` visual QA page |
| `@solara/ui/assets/*` | `site.png` (sign-in/brand imagery, S01), `sign-in-hero.jpg` |
| `@solara/ui/fonts/*` | Inter 400 and 700 (SIL OFL 1.1, see `src/fonts/OFL.txt`) |

## Tokens

Declared in `@theme static` in `src/styles/solara.css`, taken from `docs/reference/Design_tokens.json` and the
prototype stylesheet. Each token is both a CSS variable and a Tailwind utility (`bg-brand`, `text-muted`,
`rounded-panel`, `shadow-panel`, `w-sidebar`, `text-title`...).

| Group | Tokens |
|---|---|
| Core colours | `ink #01193d` and `navigation #01193d` (logo navy), `action #fe9110` and `accent #fe9110` (logo orange; buttons use ink text on it), `brand #174080` (links, tabs, selected controls), `muted #4c5a72`, `border #dde3ec`, `soft #e6eaf2`, `danger #b53136`, `page #f3f5f9` |
| Tones (text / bg) | `tone-g`, `tone-y`, `tone-r`, `tone-b`, `tone-n`, `tone-v` and `*-bg` (pills, marks, alerts) |
| Focus | `focus #c96a00` (3 px outline, offset 2 px on `:focus-visible`), `focus-field #4a6fa5` |
| Radii | `cell 8`, `btn 9`, `org 10`, `alert 11`, `steps 12`, `panel 15`, `pill 20` |
| Layout | `sidebar 233px`, `rail 72px` (collapsed sidebar), `header 72px`, page padding `29px 34px 38px`, panel padding `23px`, touch target `48px` |
| Type | Inter 400/700; `title 29`, `big 33`, `section 18`, `subsection 15`, `body 14`, `table 13.5`, `control 13`, `caption 12`, `pill 11.5`, `eyebrow 11` |
| Charts | `chart-1..5`, `chart-line`, `chart-area`, `chart-grid` |

## Prototype classes

Every desktop class of the prototype is available with the same name inside `@layer components`, so screen markup can
be ported directly: `.desk`, `aside`/`.side`, `.top`, `.page`, `.heading`/`.action`, `.panel` (+ `.dark`), `.kpi`,
`.stat`, `.big`, `.mark`, `.pill` + `y r g b n v`, `.btn` + `primary sun danger link`, `.filter`, `.tabs` (`.on` =
orange 3 px underline), `.alert`, `.tile`, `.progress`, `.field`/`.cell` (`aria-invalid` turns red), `.drop`,
`.photo`, tables (`th`, clickable rows hover `#f5f7fb`), `.item`, `.key`, `.between`, `.grid*`, `.smalltable`,
`.steps` and the rest. New components (modal, drawer, popover, menu, tooltip, toast, combobox, skeleton) use plain
class names defined in the same layer and styled with the same tokens.

Deliberate deviations from `prototype-style.css`:

- `.photo > i::before` shows a real image (`--photo-src` custom property or the `<img class="photo-img">` rendered by
  `<Photo>`) instead of the prototype's `field.png` sprite with `--xx/--yy` offsets; `.photo.crew` (sprite variant)
  is therefore not ported. Loading shimmer and an accessible fallback were added.
- Mobile-only prototype classes (`.handset`, `.mob`, `.homeTools`, the phone frame) are Flutter territory and are
  not part of the web portals (a few `.mob` rules remain only for the public signing page layout).
- `.desk` drops the prototype's fixed `min-width:1240px`/`min-height:980px` canvas size; the grid is responsive and the
  sidebar collapses to a 72 px rail (persisted) and becomes an off-canvas drawer below 1024 px.
- Tailwind's `filter` utility is excluded (`@source not inline('filter')`) so the prototype `.filter` chip keeps
  its own styles.

## Components

All components are named exports from `src/index.ts`, typed with strict TypeScript, accept `className`, and
forward refs where a consumer needs the DOM node (all form controls work with react-hook-form `register`).

- **Layout**: `DeskLayout` (sidebar + header + main, skip link, collapsible rail persisted with `storageKey`,
  `useDeskLayout`), `Sidebar`, `SidebarLogo`, `OrgCard` (optional organisation switcher), `NavGroup` (eyebrow),
  `NavItem` (react-router `NavLink`, `aria-current`), `UserBlock`, `EnvironmentBadge`, `Header`, `Breadcrumb`,
  `RouteBreadcrumb`, `SearchSlot` (Ctrl/⌘K hint and hotkey), `NotificationButton`, `Page`, `PageHeading`
  (title, description, actions), `AuthLayout` (S01-style sign-in pages).
- **Actions**: `Button` (`primary | sun | danger | link | default`, loading state), `ButtonLink`, `ButtonAnchor`,
  `IconButton` (required accessible label).
- **Display**: `Panel` (+ dark), `Kpi`, `Mark`, `Pill`, `StatusPill`, `statusPill(domain, value)` with the
  status dictionaries of every spec (company, plan, payment, job, evidence review, signature, pack, support access,
  integration...), `KeyValue`/`KeyValueList`, `Item`, `Table`, `Pagination`, `Tabs` (controlled) and `LinkTabs`
  (router), `Alert`, `Tile` (selectable), `Progress`, `Avatar`, `Timeline`, `Stepper`, `Photo`, `DropZone`,
  `EmptyState`, `NoResultsState`, `ErrorState` (message, request id, Try again), `StaleDataAlert`,
  `AccessDeniedState`, `NotFoundState`, `Skeleton`, `SkeletonText`, `Logo`/`LogoMark` (sun mark SVG),
  `Divider`, `Badge`, `Count`, `Icon` (lucide wrapper with the prototype stroke width).
- **Table**: typed `columns`, sortable headers bound to `sort`/`onSortChange` (`aria-sort`), `parseSort` /
  `serializeSort` for `sort=field:dir` URL params, clickable or linked rows (focusable, Enter activates,
  Ctrl/⌘-click opens link in new tab), row selection, sticky header, skeleton rows, empty and error slots,
  visually hidden caption.
- **Forms**: `Field` (label, hint, error, required marker; wires `id`, `aria-describedby`, `aria-invalid`,
  `aria-required` to its control through context), `TextInput`, `PasswordInput` (show/hide), `Textarea`
  (optional counter), `SearchInput`, `Select`, `FilterSelect`, `Combobox` (async options, debounced, full
  keyboard support), `Checkbox`, `Radio`, `RadioGroup`, `Switch`, `Calendar`, `DateInput` (DD/MM/YYYY text ↔
  ISO `YYYY-MM-DD` value, min/max), `DateRangePicker`, `MoneyInput` (AUD text ↔ integer cents, rejects
  fractional cents), `NumberInput` (unit suffix), `OtpInput` (6 digits, spaces/dashes ignored, paste),
  `FormErrorSummary` ("Fix {n} fields before continuing" with links that focus each field).
- **Overlays**: `Modal` (portal, focus trap, return focus, Esc/overlay close unless `busy`, `aria-modal`, footer
  layout per spec, sizes 560/640/720), `ConfirmDialog` (danger variant, optional required reason textarea),
  `UnsavedChangesDialog`, `Drawer`, `Popover`, `Menu` (menu button pattern, arrow keys, typeahead, radio items),
  `Tooltip`, `ToastProvider` + `useToast` (success/info/warning/error, auto-dismiss after 5 s, pause on hover/focus,
  `aria-live`).
- **Charts** (recharts): `BarChart`, `LineChart`, `AreaChart`, `DonutChart`, `ChartFrame`, `ChartLegend`; token
  colours, AUD/number tick formatting, and an accessible summary plus a visually hidden data table.
- **Hooks**: `useDisclosure`, `useDebouncedValue`, `useHotkey` (Ctrl/⌘+K), `useLocalStorage`, `useMediaQuery`,
  `useAsyncOptions`.

## Formatting (`@solara/ui/format`)

All helpers are en-AU, take `null`/`undefined` and return `—`.

| Helper | Example |
|---|---|
| `formatAud(129600)` | `A$1,296.00` |
| `formatAudWhole(129600)` | `A$1,296` |
| `formatSignedAud(-4200)` | `−A$42.00` (true minus U+2212) |
| `formatRateCents(40)` / `formatRateCents(40, 'aud')` | `40¢` / `A$0.40` |
| `parseAudToCents('1,296.5')` | `{ ok: true, cents: 129650 }`; `'1.005'` → `fractional` |
| `formatNumber(12345)` | `12,345` |
| `formatUnits(6.6, 'kW')` | `6.6 kW` (W, kW, kW AC, kW DC, kWh, kWh usable, m...; trailing zeros trimmed) |
| `formatDate(iso)` / `formatLongDate(iso)` | `03 Jun 2025` / `1 January 2026` |
| `formatDateRange(a, b)` | collapses shared month/year per super-admin-1 §0.4 |
| `formatTime(instant, 'Australia/Melbourne')` | `14:12 AEDT` (AEST in winter; Brisbane always AEST) |
| `formatDateTime(instant, tz)` | `17 Dec • 14:12` |
| `relativeTime(instant)` | `5 minutes ago`, `yesterday`... |
| `parseAuDate('03/06/2025')` / `formatAuDateInput('2025-06-03')` | `2025-06-03` / `03/06/2025` |
| `formatAbn('51824753556')` / `{ masked: true }` | `51 824 753 556` / `•• ••• ••• 556` |
| `formatAuMobile('+61412345678')` | `0412 345 678` |
| `toWords(3)` | `three` (1–9, digits above) |
| `initials('Maya Chen')` | `MC` |

Money is always integer cents; never pass dollars as floats. Dates that are calendar dates (`YYYY-MM-DD`) are never
shifted by time zone; instants are shown in the company time zone (default `Australia/Melbourne`).

## Development

```sh
npx tsc --noEmit -p packages/ui/tsconfig.json   # typecheck (or: npm run typecheck -w @solara/ui)
cd packages/ui && npx vitest run                # tests (jsdom + Testing Library)
```

Tests live next to the code (`*.test.ts(x)`): format helpers, DateInput, MoneyInput, OtpInput, Field wiring,
FormErrorSummary, Combobox, Table sorting and keyboard activation, Modal focus trap and Esc, ConfirmDialog
reason rule, Toast auto-dismiss, Pill/statusPill mapping and a Gallery smoke test.
