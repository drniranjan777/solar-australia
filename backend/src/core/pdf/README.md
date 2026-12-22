# PDF rendering (`src/core/pdf`)

`PdfService` renders a declarative document spec to a PDF with pdfkit and, optionally, writes it to private
storage through `StorageService`. It is registered and exported by `CoreModule`, so any feature module can inject
it. Used by evidence packs (BRD p10, C36, T11), invoices and receipts (C35) and report exports (C46–C49).

## API

```ts
import { PdfService, manifestSha256, PDF_RENDERER_VERSION, type PdfDocumentSpec } from '../../core/pdf';

const result = await pdf.render(spec, { companyId });                 // { buffer, sha256, byteSize, pageCount, fontFamily }
const stored = await pdf.renderToStorage(spec, key, { companyId, metadata: { reportId } });
                                                                      // { key, sha256, byteSize, pageCount, fontFamily }
```

- `spec.createdAt` is required and must be a fixed, stored time (for example `report_exports.requested_at` or the
  invoice issue time), never `new Date()` at render time. It is written as CreationDate and ModDate and seeds the
  PDF file identifier.
- `companyId`: when given, `renderToStorage` refuses a key outside `companies/<companyId>/` and image storage keys
  outside that prefix (`TENANT_KEY_MISMATCH`). Build keys with `StorageService.companyKey(...)`.
- `onImageError`: `'error'` (default) fails the render when an image is missing or not JPEG/PNG; `'placeholder'`
  draws a labelled box instead (use for draft previews only).
- Stored objects get `contentType: application/pdf` and metadata `sha256` and `renderer` (`PDF_RENDERER_VERSION`).
  Store `PDF_RENDERER_VERSION` in `report_exports.generator_version`.

### Spec

`{ title, author?, subject?, keywords?, createdAt, brandName?, header?: { title?, right? }, footer?: { left? },
watermark?, blocks }`. Every page gets the brand and header title on the left, `header.right` on the right, a hairline,
and a footer with `footer.left` and "Page n of m". `watermark` (for example `DRAFT`) is drawn diagonally on every page.

Blocks:

| type | Fields |
|---|---|
| `heading` | `text`, `level` 1–3 |
| `paragraph` | `text`, `tone` default/muted/small, `align` |
| `eyebrow` | `text` (upper-case label) |
| `keyValue` | `rows: { label, value }[]`, `columns` 1 or 2 |
| `table` | `columns: { key, header, width?, align? }[]`, `rows`, `footerRows?`, `emptyText?`, `caption?`; breaks across pages and repeats the header |
| `image` | `source: { storageKey } \| { buffer }`, `caption?`, `maxHeight?`; JPEG or PNG, EXIF orientation respected |
| `pill` | `text`, `tone` g/y/r/b/n (status pill with a vector glyph, matching the UI tones) |
| `alert` | `tone`, `title`, `text` |
| `amount` | `label`, `value` (large right-aligned figure) |
| `spacer` / `divider` / `pageBreak` | layout |
| `keepTogether` | `blocks`: moved to a new page when they do not fit |

Format money, dates and units before building the spec (integer cents → `A$87.60`, Australia/Sydney or the company
time zone). The renderer does no arithmetic and holds no business data.

## Determinism

The same spec, fonts and images give the same bytes, so a retry of a frozen pack reproduces its `sha256`:
fixed CreationDate/ModDate, file ID derived from the document info, no random object ordering, deterministic font
subsets. Tests assert byte equality.

`manifestSha256(manifest)` hashes the canonical JSON (sorted keys, ISO dates, no `undefined`) of the frozen inputs:
job version, approved review decision, evidence asset ids and SHA-256s, signature ids, estimate snapshot, settings
used, `PDF_RENDERER_VERSION`. Store it in `report_exports.manifest_sha256` (required for a ready evidence pack).
Once a row is ready, `report_exports_guard` freezes the file and hashes; a change produces a new version and the old
one becomes superseded.

## Fonts and brand

Colours and type sizes follow `packages/ui/src/styles/solara.css` (`pdf-brand.ts`). Inter is used when both
`Inter-Regular.ttf` (or `Inter_400Regular.ttf`) and `Inter-Bold.ttf` (or `Inter_700Bold.ttf`) are present in
`backend/assets/fonts`. Otherwise the standard Helvetica faces are used, text is mapped to WinAnsi (`≥` → `>=`,
`→` → `->`, unsupported characters → `?`), and a warning is logged once. Since wave 3c integration the Inter faces
(SIL OFL, `OFL.txt` alongside) are bundled in `backend/assets/fonts` and `PDF_RENDERER_VERSION` is `solara-pdf/2`. The
deployment image must copy `backend/assets/` next to `dist/` (the loader looks in `../../../assets/fonts` from
`dist/core/pdf` and in `assets/fonts` under the working directory). Changing fonts changes bytes: bump
`PDF_RENDERER_VERSION` when you do.
