import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import {
  Battery,
  Bell,
  BookOpen,
  Boxes,
  Briefcase,
  Building2,
  Calculator,
  CalendarDays,
  ClipboardCheck,
  Download,
  FileCheck,
  Flag,
  LayoutDashboard,
  ListFilter,
  LogOut,
  MapPin,
  Pencil,
  Plus,
  ScanLine,
  Settings2,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { cn } from '../cn';
import { formatAud, formatDate, formatDateTime, formatNumber, todayIso, addDaysIso } from '../format';
import { Button, IconButton } from '../components/actions/Button';
import { Alert } from '../components/display/Alert';
import { Avatar } from '../components/display/Avatar';
import { Badge, Count } from '../components/display/Badge';
import { Divider } from '../components/display/Divider';
import { DropZone, type FileRejection } from '../components/display/DropZone';
import { Item } from '../components/display/Item';
import { KeyValue, KeyValueList } from '../components/display/KeyValue';
import { Kpi } from '../components/display/Kpi';
import { Logo } from '../components/display/Logo';
import { Mark } from '../components/display/Mark';
import { Pagination } from '../components/display/Pagination';
import { Panel } from '../components/display/Panel';
import { Photo } from '../components/display/Photo';
import { Pill, StatusPill } from '../components/display/Pill';
import { Progress } from '../components/display/Progress';
import { AccessDeniedState, EmptyState, ErrorState, NotFoundState, Skeleton, SkeletonText, StaleDataAlert } from '../components/display/States';
import { Stepper } from '../components/display/Stepper';
import { STATUS_PILLS, type StatusDomain } from '../components/display/statusPill';
import { Table, sortRows, type SortState, type TableColumn } from '../components/display/Table';
import { LinkTabs, Tabs } from '../components/display/Tabs';
import { Tile } from '../components/display/Tile';
import { Timeline } from '../components/display/Timeline';
import { TONES, TONE_NAMES } from '../components/display/tone';
import { Checkbox, RadioGroup, Switch } from '../components/forms/Checkbox';
import { Combobox, type ComboboxOption } from '../components/forms/Combobox';
import { DateInput, DateRangePicker, validateAuDate, type DateRange } from '../components/forms/DateInput';
import { Field } from '../components/forms/Field';
import { FilterSelect } from '../components/forms/FilterSelect';
import { FormErrorSummary } from '../components/forms/FormErrorSummary';
import { MoneyInput } from '../components/forms/MoneyInput';
import { NumberInput } from '../components/forms/NumberInput';
import { OtpInput } from '../components/forms/OtpInput';
import { Select } from '../components/forms/Select';
import { PasswordInput, SearchInput, TextInput, Textarea } from '../components/forms/TextInput';
import { ConfirmDialog, UnsavedChangesDialog } from '../components/overlays/ConfirmDialog';
import { Drawer } from '../components/overlays/Drawer';
import { Menu } from '../components/overlays/Menu';
import { Modal } from '../components/overlays/Modal';
import { Popover } from '../components/overlays/Popover';
import { ToastProvider, useToast } from '../components/overlays/Toast';
import { Tooltip } from '../components/overlays/Tooltip';
import { DeskLayout } from '../components/layout/DeskLayout';
import { Breadcrumb, Header, NotificationButton, SearchSlot, type SearchSlotResult } from '../components/layout/Header';
import { Page, PageHeading } from '../components/layout/Page';
import { EnvironmentBadge, NavGroup, NavItem, OrgCard, Sidebar, UserBlock } from '../components/layout/Sidebar';
import { AreaChart, BarChart, DonutChart, LineChart } from '../components/charts/Charts';
import sitePhoto from '../assets/site.png';

/*
 * Developer reference for the design system, mounted by both portals at /__gallery in development.
 * Everything below is example content for previewing components; none of it is application data.
 */

const SECTIONS = [
  ['foundations', 'Foundations'],
  ['actions', 'Buttons'],
  ['status', 'Status pills'],
  ['display', 'Display'],
  ['tables', 'Tables'],
  ['navigation', 'Tabs and steps'],
  ['states', 'Loading, empty and error states'],
  ['media', 'Photos and uploads'],
  ['forms', 'Forms'],
  ['overlays', 'Overlays and toasts'],
  ['charts', 'Charts'],
  ['layout', 'Desk layout'],
] as const;

interface ExampleRow {
  id: string;
  reference: string;
  customer: string;
  suburb: string;
  status: string;
  stcs: number;
  value: number;
  updated: string;
}

const EXAMPLE_ROWS: ExampleRow[] = [
  { id: '1', reference: 'EX-1001', customer: 'Example customer A', suburb: 'Geelong VIC', status: 'in_review', stcs: 92, value: 368000, updated: '2026-12-15T03:10:00Z' },
  { id: '2', reference: 'EX-1002', customer: 'Example customer B', suburb: 'Ballarat VIC', status: 'approved', stcs: 128, value: 512000, updated: '2026-12-14T22:45:00Z' },
  { id: '3', reference: 'EX-1003', customer: 'Example customer C', suburb: 'Bendigo VIC', status: 'correction', stcs: 74, value: 296000, updated: '2026-12-16T01:30:00Z' },
  { id: '4', reference: 'EX-1004', customer: 'Example customer D', suburb: 'Toowoomba QLD', status: 'draft', stcs: 0, value: 0, updated: '2026-12-16T05:05:00Z' },
  { id: '5', reference: 'EX-1005', customer: 'Example customer E', suburb: 'Newcastle NSW', status: 'in_progress', stcs: 110, value: 440000, updated: '2026-12-13T09:20:00Z' },
];

const EXAMPLE_OPTIONS: ComboboxOption[] = [
  { value: 'pv-415', label: 'Example panel 415 W', description: 'Model EX-415-M' },
  { value: 'pv-440', label: 'Example panel 440 W', description: 'Model EX-440-B' },
  { value: 'inv-5', label: 'Example inverter 5 kW', description: 'Model EX-INV-5K' },
  { value: 'inv-8', label: 'Example inverter 8.2 kW', description: 'Model EX-INV-8K' },
  { value: 'bat-13', label: 'Example battery 13.5 kWh', description: 'Model EX-BAT-13', disabled: true },
];

function delay<T>(value: T, signal: AbortSignal, ms = 350): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => resolve(value), ms);
    signal.addEventListener('abort', () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });
}

function searchExamples(query: string, signal: AbortSignal): Promise<readonly ComboboxOption[]> {
  const needle = query.toLocaleLowerCase('en-AU');
  return delay(
    EXAMPLE_OPTIONS.filter((option) => option.label.toLocaleLowerCase('en-AU').includes(needle) || option.description?.toLocaleLowerCase('en-AU').includes(needle)),
    signal,
  );
}

function searchCommands(query: string, signal: AbortSignal): Promise<readonly SearchSlotResult[]> {
  const needle = query.toLocaleLowerCase('en-AU');
  const results: SearchSlotResult[] = EXAMPLE_ROWS.filter(
    (row) => row.reference.toLocaleLowerCase('en-AU').includes(needle) || row.customer.toLocaleLowerCase('en-AU').includes(needle),
  ).map((row) => ({ id: row.id, label: row.reference, description: `${row.customer} • ${row.suburb}`, group: 'Jobs', icon: Briefcase, to: `?nav=jobs&job=${row.id}` }));
  return delay(results, signal);
}

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={`gallery-${id}`} className="gallery-section stack" aria-labelledby={`gallery-${id}-title`}>
      <div className="heading">
        <h2 id={`gallery-${id}-title`}>{title}</h2>
        {description ? <p className="mut">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Swatch({ name, value }: { name: string; value: string }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="gallery-swatch" style={{ background: value }} />
      <small>
        <b>{name}</b> <span className="mut">{value}</span>
      </small>
    </div>
  );
}

function FoundationsSection() {
  return (
    <Section id="foundations" title="Foundations" description="Colour tokens, tones and type scale from the prototype.">
      <div className="grid" style={{ ['--cols' as string]: 6 }}>
        <Swatch name="Ink" value="#01193d" />
        <Swatch name="Brand" value="#174080" />
        <Swatch name="Navigation" value="#01193d" />
        <Swatch name="Muted" value="#4c5a72" />
        <Swatch name="Border" value="#dde3ec" />
        <Swatch name="Action" value="#fe9110" />
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {TONES.map((tone) => (
          <Pill key={tone} tone={tone}>
            {TONE_NAMES[tone]}
          </Pill>
        ))}
      </div>
      <Panel>
        <div className="stack">
          <div className="eyebrow">Eyebrow</div>
          <h1>Heading 1 (29 px)</h1>
          <h2>Heading 2 (17 px)</h2>
          <div className="big">33 px figure 1,296</div>
          <p>Body text 14 px with muted colour for supporting copy.</p>
          <small>Small text 12 px</small>
          <div className="row">
            <Logo />
            <Logo markOnly />
          </div>
        </div>
      </Panel>
    </Section>
  );
}

function ActionsSection() {
  const [pending, setPending] = useState(false);
  return (
    <Section id="actions" title="Buttons">
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Button variant="primary" icon={Plus}>
          Create job
        </Button>
        <Button>Secondary</Button>
        <Button variant="sun" icon={Sun}>
          Sun
        </Button>
        <Button variant="danger" icon={Trash2}>
          Delete
        </Button>
        <Button variant="danger-solid">Delete permanently</Button>
        <Button variant="link">Link button</Button>
        <Button disabled>Disabled</Button>
        <Button
          variant="primary"
          pending={pending}
          pendingLabel="Saving…"
          onClick={() => {
            setPending(true);
            window.setTimeout(() => setPending(false), 1500);
          }}
        >
          Save (shows pending)
        </Button>
        <IconButton label="Edit" icon={Pencil} />
        <IconButton label="Download" icon={Download} appearance="outline" />
        <IconButton label="Small filter" icon={ListFilter} size="sm" />
      </div>
    </Section>
  );
}

function StatusSection() {
  const domains: StatusDomain[] = ['job', 'company', 'payment', 'evidenceReview', 'credential', 'user'];
  return (
    <Section id="status" title="Status pills" description="statusPill(domain, value) maps every status in the specs to a tone, icon and label.">
      <div className="stack">
        {domains.map((domain) => (
          <div key={domain} className="row" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            <code style={{ minWidth: 130 }}>{domain}</code>
            {Object.keys(STATUS_PILLS[domain]).map((value) => (
              <StatusPill key={value} domain={domain} value={value} params={{ role: 'Installer', date: formatDate(todayIso()), radius: 50, version: 3 }} />
            ))}
          </div>
        ))}
        <div className="row">
          <code style={{ minWidth: 130 }}>unknown value</code>
          <StatusPill domain="job" value="awaiting_parts" />
          <Pill tone="b" spin>
            Syncing
          </Pill>
        </div>
      </div>
    </Section>
  );
}

function DisplaySection() {
  const [selectedTile, setSelectedTile] = useState('residential');
  const [alertVisible, setAlertVisible] = useState(true);
  return (
    <Section id="display" title="Display">
      <div className="grid" style={{ ['--cols' as string]: 4 }}>
        <Kpi label="STCs this month" value={formatNumber(7120)} caption="Up 12% on November" icon={Sun} />
        <Kpi label="In review" value="18" caption="4 waiting over 2 days" icon={ClipboardCheck} tone="y" />
        <Kpi label="Loading" value="" loading />
        <Kpi label="Dark KPI" value={formatAud(129600)} caption="Paid this month" dark />
      </div>
      <div className="grid" style={{ ['--cols' as string]: 2 }}>
        <Panel title="Panel title" description="Panel with actions and items" actions={<Button variant="link">View all</Button>}>
          <Item leading={<Mark icon={Battery} />} title="Battery module 05" description="Serial captured 14:12 AEDT" trailing={<StatusPill domain="serial" value="verified" />} />
          <Item leading={<Mark icon={MapPin} tone="y" />} title="Location check" description="Captured 186 m from the site" trailing={<Pill tone="y">Review</Pill>} />
          <Item leading={<Avatar name="Example Installer" />} title="Example Installer" description="Installer" trailing={<Badge tone="g">Active</Badge>} />
        </Panel>
        <Panel title="Dark panel" dark eyebrow="Summary">
          <KeyValueList>
            <KeyValue label="System size" value="6.6 kW" />
            <KeyValue label="Deeming period" value="5 years" />
            <KeyValue label="Created" value={formatDate('2026-12-17')} />
          </KeyValueList>
          <Progress label="Evidence complete" value={18} max={24} valueText="18 of 24 items" />
        </Panel>
      </div>
      <div className="stack">
        <Alert tone="g" title="Pack exported">
          The STC pack was generated.
        </Alert>
        <Alert tone="y" title="Check before submitting" actions={<Button>Review</Button>}>
          Two photos were captured outside the site radius.
        </Alert>
        <Alert tone="r" title="Payment failed">
          The card was declined. Update the payment method.
        </Alert>
        {alertVisible ? (
          <Alert tone="b" title="Dismissible information" onDismiss={() => setAlertVisible(false)}>
            Select dismiss to hide this alert.
          </Alert>
        ) : null}
      </div>
      <div className="grid" style={{ ['--cols' as string]: 3 }}>
        {[
          { id: 'residential', title: 'Residential', description: 'Rooftop PV and batteries', icon: Sun },
          { id: 'commercial', title: 'Commercial', description: 'Business premises', icon: Building2 },
          { id: 'battery', title: 'Battery only', description: 'Retrofit storage', icon: Battery },
        ].map((tile) => (
          <Tile key={tile.id} icon={tile.icon} title={tile.title} description={tile.description} selected={selectedTile === tile.id} onSelect={() => setSelectedTile(tile.id)} />
        ))}
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Avatar name="Ava Cooper" />
        <Avatar name="Nina Patel" tone="y" size="sm" />
        <Mark icon={ShieldCheck} tone="g" />
        <Mark icon={Flag} tone="r" size="sm" />
        <Count value={4} label="4 unread" />
        <Count value={240} tone="r" />
        <Divider orientation="vertical" />
        <Progress label="Warning progress" value={92} tone="warn" style={{ width: 160 }} />
        <Progress label="Danger progress" value={100} tone="danger" style={{ width: 160 }} />
      </div>
      <Divider />
      <Timeline
        label="Example activity"
        items={[
          { id: 'a', icon: FileCheck, tone: 'g', title: 'Evidence approved', description: 'Example reviewer', time: formatDateTime('2026-12-17T03:12:00Z'), dateTime: '2026-12-17T03:12:00Z' },
          { id: 'b', icon: ScanLine, tone: 'b', title: 'Serial scanned', description: 'Inverter EX-INV-5K', time: formatDateTime('2026-12-17T01:40:00Z'), dateTime: '2026-12-17T01:40:00Z' },
          { id: 'c', icon: Flag, tone: 'r', title: 'Correction requested', description: 'Roof photo is blurred', time: formatDateTime('2026-12-16T23:05:00Z'), dateTime: '2026-12-16T23:05:00Z' },
        ]}
      />
    </Section>
  );
}

function TablesSection() {
  const toast = useToast();
  const [sort, setSort] = useState<SortState | null>({ key: 'updated', direction: 'desc' });
  const [selected, setSelected] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState('rows');
  const rows = useMemo(
    () =>
      sortRows(EXAMPLE_ROWS, sort, {
        reference: (row) => row.reference,
        customer: (row) => row.customer,
        stcs: (row) => row.stcs,
        value: (row) => row.value,
        updated: (row) => row.updated,
      }),
    [sort],
  );
  const columns: TableColumn<ExampleRow>[] = [
    { id: 'reference', header: 'Job', sortable: true, cell: (row) => row.reference },
    {
      id: 'customer',
      header: 'Customer',
      sortable: true,
      cell: (row) => (
        <>
          {row.customer}
          <br />
          <small>{row.suburb}</small>
        </>
      ),
    },
    { id: 'status', header: 'Status', cell: (row) => <StatusPill domain="job" value={row.status} /> },
    { id: 'stcs', header: 'STCs', sortable: true, align: 'right', firstSortDirection: 'desc', cell: (row) => formatNumber(row.stcs) },
    { id: 'value', header: 'Value', sortable: true, align: 'right', firstSortDirection: 'desc', cell: (row) => formatAud(row.value) },
    { id: 'updated', header: 'Updated', sortable: true, firstSortDirection: 'desc', cell: (row) => formatDateTime(row.updated) },
  ];
  return (
    <Section id="tables" title="Tables" description="Sortable headers, clickable rows (Enter opens), selection, sticky header, loading, empty and error states.">
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <FilterSelect
          label="Table state"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'rows', label: 'With rows' },
            { value: 'loading', label: 'Loading' },
            { value: 'empty', label: 'Empty' },
            { value: 'error', label: 'Error' },
          ]}
        />
        <small className="mut">{selected.length > 0 ? `${selected.length} selected` : 'No rows selected'}</small>
      </div>
      <Panel flush>
        <Table
          caption="Example jobs"
          columns={columns}
          rows={mode === 'rows' ? rows : []}
          getRowId={(row) => row.id}
          sort={sort}
          onSortChange={setSort}
          onRowClick={(row) => toast.info(`Opened ${row.reference}.`)}
          loading={mode === 'loading'}
          empty={mode === 'empty' ? <EmptyState title="No jobs yet" description="Jobs you create appear here." actions={<Button variant="primary" icon={Plus}>Create job</Button>} compact /> : undefined}
          error={mode === 'error' ? <ErrorState thing="jobs" error={{ status: 500, requestId: 'req_example_0001' }} onRetry={() => setMode('rows')} /> : undefined}
          stickyHeader
          selection={{ selectedIds: selected, onChange: setSelected, rowLabel: (id) => `Select job ${EXAMPLE_ROWS.find((row) => row.id === id)?.reference ?? id}` }}
        />
        <div style={{ padding: '14px 20px' }}>
          <Pagination page={page} pageSize={5} total={52} noun="jobs" onPageChange={setPage} />
        </div>
      </Panel>
    </Section>
  );
}

function NavigationSection() {
  const [tab, setTab] = useState('all');
  const location = useLocation();
  return (
    <Section id="navigation" title="Tabs and steps">
      <Tabs
        label="Example tabs"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'all', label: 'All jobs', count: 84 },
          { id: 'review', label: 'In review', count: 18 },
          { id: 'correction', label: 'Correction', count: 3 },
          { id: 'archived', label: 'Archived', disabled: true },
        ]}
      >
        <p>{`Selected tab: ${tab}`}</p>
      </Tabs>
      <LinkTabs
        label="Router tabs"
        items={[
          { to: location.pathname, label: 'Overview' },
          { to: `${location.pathname}?tab=evidence`, label: 'Evidence', count: 24 },
          { to: `${location.pathname}?tab=activity`, label: 'Activity' },
        ]}
      />
      <Stepper
        label="Create job"
        current="system"
        steps={[
          { id: 'customer', label: 'Customer' },
          { id: 'site', label: 'Site' },
          { id: 'system', label: 'System' },
          { id: 'tasks', label: 'Tasks' },
          { id: 'review', label: 'Review' },
        ]}
      />
    </Section>
  );
}

function StatesSection() {
  const toast = useToast();
  const retry = () => toast.info('Retry requested.');
  return (
    <Section id="states" title="Loading, empty and error states">
      <div className="grid" style={{ ['--cols' as string]: 2 }}>
        <Panel title="Skeleton">
          <div className="stack" style={{ gap: 10 }}>
            <Skeleton height={20} width="60%" />
            <SkeletonText lines={3} />
            <div className="row">
              <Skeleton circle width={38} height={38} />
              <Skeleton height={14} width={180} />
            </div>
          </div>
        </Panel>
        <Panel title="Empty state">
          <EmptyState title="No customers yet" description="Customers are created with their first job." compact />
        </Panel>
      </div>
      <ErrorState thing="the dashboard" error={{ status: 500, requestId: 'req_example_0002' }} onRetry={retry} />
      <ErrorState thing="payments" error={{ status: 503, retryReference: 'retry_example_01' }} onRetry={retry} />
      <StaleDataAlert updatedBy="Example administrator" updatedAt="2026-12-17T02:15:00Z" onReload={() => toast.info('Reloaded the latest version.')} />
      <div className="grid" style={{ ['--cols' as string]: 2 }}>
        <Panel>
          <AccessDeniedState backTo="/" />
        </Panel>
        <Panel>
          <NotFoundState backTo="/" />
        </Panel>
      </div>
    </Section>
  );
}

function MediaSection() {
  const toast = useToast();
  const [files, setFiles] = useState<File[]>([]);
  const [rejections, setRejections] = useState<FileRejection[]>([]);
  return (
    <Section id="media" title="Photos and uploads">
      <div className="grid" style={{ ['--cols' as string]: 3 }}>
        <Photo src={sitePhoto} alt="Example roof installation" height={211} overlay={<Pill tone="g">Within 12 m</Pill>} />
        <Photo src={null} alt="Missing photo" height={211} />
        <Photo src={sitePhoto} alt="Example site photo" height={211} onOpen={() => toast.info('The photo viewer opens here.')} openLabel="Open example site photo" />
      </div>
      <DropZone
        accept={['image/jpeg', 'image/png', 'application/pdf']}
        maxSize={10_000_000}
        maxFiles={5}
        multiple
        onFiles={(next) => {
          setFiles(next);
          setRejections([]);
        }}
        onReject={setRejections}
        title="Drop files here or browse"
        description="JPG, PNG or PDF up to 10 MB each"
      />
      {files.length > 0 ? <small>{`${files.length} file${files.length === 1 ? '' : 's'} selected: ${files.map((file) => file.name).join(', ')}`}</small> : null}
      {rejections.length > 0 ? <small className="red">{`${rejections.length} file${rejections.length === 1 ? '' : 's'} rejected`}</small> : null}
    </Section>
  );
}

function FormsSection() {
  const [email, setEmail] = useState('not-an-email');
  const [date, setDate] = useState<string>(todayIso());
  const [range, setRange] = useState<DateRange>({ from: addDaysIso(todayIso(), -16), to: todayIso() });
  const [amount, setAmount] = useState<number | null>(129600);
  const [size, setSize] = useState<number | null>(6.6);
  const [code, setCode] = useState('');
  const [model, setModel] = useState<string | null>('pv-440');
  const [asyncModel, setAsyncModel] = useState<string | null>(null);
  const [asyncOption, setAsyncOption] = useState<ComboboxOption | null>(null);
  const [jobType, setJobType] = useState('residential');
  const [notify, setNotify] = useState(true);
  const [state, setState] = useState('');
  const [search, setSearch] = useState('');
  const [submitCount, setSubmitCount] = useState(0);
  const emailError = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? undefined : 'Enter an email address in the correct format, like name@example.com.';
  const dateError = validateAuDate(date, { required: true, label: 'the installation date' }) ?? undefined;
  const stateError = state ? undefined : 'Choose a state.';
  const errors = { email: emailError, installDate: dateError, state: stateError };

  return (
    <Section id="forms" title="Forms" description="Field wiring (label, hint, error, required), Australian dates, AUD cents, OTP and searchable selects.">
      <FormErrorSummary errors={errors} submitCount={submitCount} />
      <div className="form-grid">
        <Field label="Work email" name="email" required hint="We send sign-in links here." error={emailError}>
          <TextInput type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
        </Field>
        <Field label="Password" name="password" required>
          <PasswordInput autoComplete="new-password" />
        </Field>
        <Field label="Installation date" name="installDate" required error={dateError} hint="DD/MM/YYYY">
          <DateInput value={date} onChange={setDate} />
        </Field>
        <Field label="State" name="state" required error={stateError}>
          <Select
            value={state}
            onChange={(event) => setState(event.target.value)}
            placeholder="Choose a state"
            options={['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA'].map((value) => ({ value, label: value }))}
          />
        </Field>
        <Field label="Invoice amount" name="amount" hint={amount === null ? 'No amount' : Number.isNaN(amount) ? 'Not a valid amount' : `${formatNumber(amount)} cents`}>
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="System size" name="systemSize">
          <NumberInput value={size} onChange={setSize} unit="kW" />
        </Field>
        <Field label="Panel model" name="panelModel" hint="Static options, filtered as you type">
          <Combobox value={model} onChange={(value) => setModel(value)} options={EXAMPLE_OPTIONS} placeholder="Choose a model" />
        </Field>
        <Field label="Equipment search" name="equipment" hint="Async search (type 2 characters)">
          <Combobox value={asyncModel} selectedOption={asyncOption} onChange={(value, option) => { setAsyncModel(value); setAsyncOption(option); }} loadOptions={searchExamples} placeholder="Search models" searchIcon />
        </Field>
        <Field label="Authenticator code" name="otp" hint={code.length === 6 ? 'Complete' : 'Enter the 6-digit code'}>
          <OtpInput value={code} onChange={setCode} />
        </Field>
        <Field label="Notes" name="notes" optional>
          <Textarea maxLength={500} showCount placeholder="Add a note for the installer" />
        </Field>
      </div>
      <RadioGroup
        name="jobType"
        label="Job type"
        variant="tiles"
        columns={3}
        value={jobType}
        onValueChange={setJobType}
        options={[
          { value: 'residential', label: 'Residential', description: 'Rooftop PV', icon: Sun },
          { value: 'battery', label: 'Battery', description: 'Storage only', icon: Battery },
          { value: 'commercial', label: 'Commercial', description: 'Business premises', icon: Building2 },
        ]}
      />
      <RadioGroup
        name="delivery"
        label="Send invoices by"
        variant="inline"
        defaultValue="email"
        options={[
          { value: 'email', label: 'Email' },
          { value: 'post', label: 'Post' },
        ]}
      />
      <div className="row" style={{ flexWrap: 'wrap', gap: 24 }}>
        <Checkbox label="Accept the terms" description="Required to continue" />
        <Checkbox label="Partly selected" indeterminate readOnly />
        <Checkbox label="Disabled" disabled />
        <Switch label="Email notifications" checked={notify} onChange={(event) => setNotify(event.target.checked)} />
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <SearchInput placeholder="Search jobs" value={search} onChange={setSearch} />
        <DateRangePicker label="Date" value={range} onChange={setRange} />
        <small className="mut">{search ? `Searching for “${search}”` : 'Type to search'}</small>
      </div>
      <div>
        <Button variant="primary" onClick={() => setSubmitCount((count) => count + 1)}>
          Validate form
        </Button>
      </div>
    </Section>
  );
}

function OverlaysSection() {
  const toast = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [dangerOpen, setDangerOpen] = useState(false);
  const [unsavedOpen, setUnsavedOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [installer, setInstaller] = useState<string | null>(null);
  const popoverAnchor = useRef<HTMLButtonElement>(null);
  return (
    <Section id="overlays" title="Overlays and toasts">
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Button onClick={() => setModalOpen(true)}>Open modal</Button>
        <Button onClick={() => setConfirmOpen(true)}>Confirm with reason</Button>
        <Button variant="danger" onClick={() => setDangerOpen(true)}>
          Danger confirm
        </Button>
        <Button onClick={() => setUnsavedOpen(true)}>Unsaved changes</Button>
        <Button onClick={() => setDrawerOpen(true)}>Open drawer</Button>
        <Button ref={popoverAnchor} onClick={() => setPopoverOpen((open) => !open)} aria-expanded={popoverOpen}>
          Popover
        </Button>
        <Menu
          label="Job actions"
          items={[
            { id: 'edit', label: 'Edit job', icon: Pencil, onSelect: () => toast.info('Edit selected.') },
            { id: 'download', label: 'Download pack', icon: Download, onSelect: () => toast.success('Download started.') },
            { id: 'sep', type: 'separator' },
            { id: 'delete', label: 'Delete job', icon: Trash2, tone: 'danger', onSelect: () => toast.error('Delete selected.') },
          ]}
          trigger={(props) => (
            <Button {...props} iconAfter={ListFilter}>
              Menu
            </Button>
          )}
        />
        <Tooltip content="Tooltips add supplementary detail">
          <Button>Hover or focus me</Button>
        </Tooltip>
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Button onClick={() => toast.success('Draft EX-1004 saved.')}>Success toast</Button>
        <Button onClick={() => toast.info('Sync will resume when the device is online.')}>Info toast</Button>
        <Button onClick={() => toast.warning('Two photos are outside the site radius.', { title: 'Check evidence' })}>Warning toast</Button>
        <Button onClick={() => toast.error('We couldn’t save the job. Try again.')}>Error toast</Button>
        <Button onClick={() => toast.show({ message: 'Task removed.', kind: 'info', duration: 10_000, action: { label: 'Undo', onAction: () => toast.success('Task restored.') } })}>Toast with Undo</Button>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Edit site details"
        description="Changes apply to this job only."
        footer={
          <>
            <Button onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => setModalOpen(false)}>
              Save changes
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <Field label="Street address" name="modal-street" required>
            <TextInput data-autofocus />
          </Field>
          <Field label="Postcode" name="modal-postcode" required>
            <TextInput inputMode="numeric" maxLength={4} />
          </Field>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={(reason) => delay(reason, new AbortController().signal, 800).then(() => toast.success(`Resubmission requested: ${reason ?? ''}`))}
        title="Request resubmission?"
        description="The installer is notified and the job returns to Correction."
        confirmLabel="Request resubmission"
        requireReason
        reasonHint="Shown to the installer."
      />
      <ConfirmDialog
        open={dangerOpen}
        onClose={() => setDangerOpen(false)}
        onConfirm={() => {
          toast.success('Job deleted.');
        }}
        title="Delete job EX-1004?"
        description="This removes the draft and its tasks. You can’t undo this."
        confirmLabel="Delete job"
        confirmIcon={Trash2}
        tone="danger"
      />
      <UnsavedChangesDialog open={unsavedOpen} onCancel={() => setUnsavedOpen(false)} onDiscard={() => setUnsavedOpen(false)} />
      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Filters" description="Narrow the job list." footer={<><Button onClick={() => setDrawerOpen(false)}>Clear</Button><Button variant="primary" onClick={() => setDrawerOpen(false)}>Apply filters</Button></>}>
        <Field label="Installer" name="drawer-installer">
          <Combobox value={installer} onChange={(value) => setInstaller(value)} options={EXAMPLE_OPTIONS} placeholder="Any installer" />
        </Field>
      </Drawer>
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen} anchorRef={popoverAnchor} padded aria-label="Example popover">
        <div className="stack" style={{ gap: 8, maxWidth: 260 }}>
          <b>Popover</b>
          <small>Anchored content that closes on Esc or an outside click.</small>
          <Button variant="link" onClick={() => setPopoverOpen(false)}>
            Close
          </Button>
        </div>
      </Popover>
    </Section>
  );
}

function ChartsSection() {
  const daily = useMemo(
    () =>
      Array.from({ length: 17 }, (_, index) => ({
        date: addDaysIso('2026-12-01', index),
        stcs: 3800 + index * 190 + (index % 2 === 0 ? 0 : -260),
        target: 4000 + index * 150,
      })),
    [],
  );
  const monthly = [
    { month: 'Jul', approved: 410, correction: 32 },
    { month: 'Aug', approved: 468, correction: 41 },
    { month: 'Sep', approved: 502, correction: 28 },
    { month: 'Oct', approved: 560, correction: 35 },
    { month: 'Nov', approved: 618, correction: 22 },
    { month: 'Dec', approved: 344, correction: 12 },
  ];
  return (
    <Section id="charts" title="Charts" description="Recharts wrappers with the prototype palette, an accessible summary and a hidden data table.">
      <div className="grid" style={{ ['--cols' as string]: 2 }}>
        <Panel title="STCs created (area)">
          <AreaChart
            data={daily}
            xKey="date"
            series={[{ key: 'stcs', label: 'STCs created' }]}
            summary="Example data: STCs created rose from 3,800 on 1 December to about 6,800 on 17 December."
            categoryLabel="Date"
            formatCategory={(value) => formatDate(value, { year: false })}
          />
        </Panel>
        <Panel title="Companies by plan (donut)">
          <DonutChart
            data={[
              { label: 'Growth', value: 27 },
              { label: 'Scale', value: 9 },
              { label: 'Starter', value: 8 },
              { label: 'Trial', value: 4 },
            ]}
          />
        </Panel>
        <Panel title="Jobs by month (bar)">
          <BarChart
            data={monthly}
            xKey="month"
            series={[
              { key: 'approved', label: 'Approved' },
              { key: 'correction', label: 'Correction' },
            ]}
            summary="Example data: approved jobs grew each month from July to November."
            categoryLabel="Month"
            stacked
          />
        </Panel>
        <Panel title="Actual and target (line)">
          <LineChart
            data={daily}
            xKey="date"
            series={[
              { key: 'stcs', label: 'Actual' },
              { key: 'target', label: 'Target' },
            ]}
            summary="Example data: actual STCs tracked close to the target line."
            categoryLabel="Date"
            formatCategory={(value) => formatDate(value, { year: false })}
          />
        </Panel>
      </div>
    </Section>
  );
}

function LayoutSection() {
  const toast = useToast();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const nav = params.get('nav') ?? 'dashboard';
  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Workspace' },
    { id: 'jobs', label: 'STC jobs', icon: Briefcase, group: 'Workspace', count: 3 },
    { id: 'schedule', label: 'Schedule', icon: CalendarDays, group: 'Workspace' },
    { id: 'review', label: 'Review queue', icon: ClipboardCheck, group: 'Workspace', count: 18 },
    { id: 'notifications', label: 'Notifications', icon: Bell, group: 'Workspace' },
    { id: 'team', label: 'Team members', icon: Users, group: 'Management' },
    { id: 'equipment', label: 'Equipment', icon: Boxes, group: 'Management' },
    { id: 'rules', label: 'STC rules', icon: Calculator, group: 'Management' },
    { id: 'ledger', label: 'Usage ledger', icon: BookOpen, group: 'Management' },
    { id: 'settings', label: 'Settings', icon: Settings2, group: 'Management' },
  ];
  const current = navItems.find((item) => item.id === nav) ?? navItems[0];
  const groups = ['Workspace', 'Management'];
  return (
    <Section id="layout" title="Desk layout" description="Collapsible sidebar (persisted), header with breadcrumb, ⌘K / Ctrl+K search and notifications. Resize below 1024 px for the drawer.">
      <div className="gallery-frame">
        <DeskLayout
          embedded
          storageKey="solara.gallery.sidebarCollapsed"
          sidebar={
            <Sidebar
              homeTo={location.pathname}
              org={
                <OrgCard
                  name="Example Solar Co"
                  caption="Company Admin"
                  companies={[
                    { id: 'a', name: 'Example Solar Co' },
                    { id: 'b', name: 'Second Example Pty Ltd' },
                  ]}
                  currentId="a"
                  onSwitch={(id) => toast.info(`Switched to company ${id}.`)}
                />
              }
              user={<UserBlock name="Example Administrator" caption="Administrator" to={`${location.pathname}?nav=settings`} actions={<IconButton label="Sign out" icon={LogOut} onDark size="sm" onClick={() => toast.info('Sign out runs here in the apps.')} />} />}
              footer={<EnvironmentBadge environment="development" />}
            >
              {groups.map((group) => (
                <NavGroup key={group} label={group}>
                  {navItems
                    .filter((item) => item.group === group)
                    .map((item) => (
                      <NavItem key={item.id} to={`${location.pathname}?nav=${item.id}`} label={item.label} icon={item.icon} active={item.id === current?.id} count={item.count} />
                    ))}
                </NavGroup>
              ))}
            </Sidebar>
          }
          header={
            <Header
              breadcrumb={<Breadcrumb items={[{ label: 'Example Solar Co', to: `${location.pathname}?nav=dashboard` }, { label: current?.label ?? 'Dashboard' }]} />}
              search={<SearchSlot placeholder="Search jobs or customers…" loadResults={searchCommands} hotkey={null} />}
              actions={<NotificationButton count={4} to={`${location.pathname}?nav=notifications`} />}
            />
          }
        >
          <Page>
            <PageHeading
              eyebrow="Example"
              title={current?.label ?? 'Dashboard'}
              description="Embedded preview of the desk shell."
              actions={
                <>
                  <Button icon={Upload}>Import</Button>
                  <Button variant="primary" icon={Plus}>
                    Create job
                  </Button>
                </>
              }
            />
            <div className="grid" style={{ ['--cols' as string]: 3 }}>
              <Kpi label="Open jobs" value="84" icon={Briefcase} />
              <Kpi label="In review" value="18" icon={ClipboardCheck} tone="y" />
              <Kpi label="STCs this month" value={formatNumber(7120)} icon={Sun} tone="g" />
            </div>
          </Page>
        </DeskLayout>
      </div>
    </Section>
  );
}

function GalleryContent() {
  return (
    <div className="page" style={{ maxWidth: 1240 }}>
      <PageHeading
        eyebrow="Development only"
        title="Solara component gallery"
        description="Every @solara/ui component in its main states. Content on this page is example data for previewing components."
      />
      <nav aria-label="Gallery sections">
        <ul className="row" style={{ flexWrap: 'wrap', listStyle: 'none', margin: 0, padding: 0, gap: 8 }}>
          {SECTIONS.map(([id, label]) => (
            <li key={id}>
              <a className={cn('filter')} href={`#gallery-${id}`}>
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <FoundationsSection />
      <ActionsSection />
      <StatusSection />
      <DisplaySection />
      <TablesSection />
      <NavigationSection />
      <StatesSection />
      <MediaSection />
      <FormsSection />
      <OverlaysSection />
      <ChartsSection />
      <LayoutSection />
    </div>
  );
}

/**
 * Component gallery for development (`/__gallery`). Must be rendered inside the app's router.
 * Has its own ToastProvider so the toast examples work on their own.
 */
export function Gallery() {
  return (
    <ToastProvider>
      <div style={{ background: 'var(--bg)', minHeight: '100vh' }}>
        <GalleryContent />
      </div>
    </ToastProvider>
  );
}
