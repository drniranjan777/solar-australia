import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { History, MapPin, MapPinCheck } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  Checkbox,
  Combobox,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
  formatDateTime,
  formatDistance,
  NumberInput,
  Panel,
  Select,
  Skeleton,
  SkeletonText,
  StatusPill,
  Textarea,
  TextInput,
  type ComboboxOption,
} from '@solara/ui';
import { useCustomer } from '../../customers/api';
import { newIdempotencyKey, useAddressLookup, useConfirmPin, usePinHistory, usePutJobSite, type JobSiteView, type PinConfirmed, type PutSiteInput } from '../api';
import { googleMapsKey } from '../../maps/googleMaps';
import { GOOGLE_SEARCH, googleAddressLookup } from '../../maps/googlePlaces';
import type { LatLng } from '../../maps/types';
import { useWizard } from './context';
import { fieldError, saveProblem } from './saveErrors';
import { StepFooter } from './StepFooter';
import { useUnsavedChangesGuard } from './unsavedChanges';

const PinMap = lazy(() => import('../../maps/PinMap'));

const STATES = ['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA'];

interface AddressValues {
  unitType: string;
  unitNumber: string;
  streetNumber: string;
  streetName: string;
  streetType: string;
  suburb: string;
  state: string;
  postcode: string;
  postalSameAsSite: boolean;
  postalLine1: string;
  postalLine2: string;
  postalSuburb: string;
  postalState: string;
  postalPostcode: string;
  accessNotes: string;
}

function addressFrom(site: JobSiteView | null): AddressValues {
  return {
    unitType: site?.unitType ?? '',
    unitNumber: site?.unitNumber ?? '',
    streetNumber: site?.streetNumber ?? '',
    streetName: site?.streetName ?? '',
    streetType: site?.streetType ?? '',
    suburb: site?.suburb ?? '',
    state: site?.state ?? '',
    postcode: site?.postcode ?? '',
    postalSameAsSite: site?.postalSameAsSite ?? true,
    postalLine1: site?.postalAddress?.line1 ?? '',
    postalLine2: site?.postalAddress?.line2 ?? '',
    postalSuburb: site?.postalAddress?.suburb ?? '',
    postalState: site?.postalAddress?.state ?? '',
    postalPostcode: site?.postalAddress?.postcode ?? '',
    accessNotes: site?.accessNotes ?? '',
  };
}

/** Fields that move the site; changing one drops the point found for the previous address. */
const LOCATING: ReadonlyArray<keyof AddressValues> = ['unitNumber', 'streetNumber', 'streetName', 'streetType', 'suburb', 'state', 'postcode'];

const nul = (s: string) => (s.trim() ? s.trim() : null);

/** C04 Installation site (`/jobs/:jobId/edit/site`): address lookup, postal address, access notes, roof pin and pin history. */
export default function SiteStep() {
  const { job } = useWizard();
  // Kept here because the form starts afresh once a new site is saved.
  const [foundPoint, setFoundPoint] = useState<LatLng | null>(null);
  if (!job) return null;
  if (!job.customer) {
    return (
      <EmptyState
        icon={MapPin}
        title="Add the customer first"
        description="The installation site belongs to the job’s customer."
        actions={<ButtonLink to={`/jobs/${job.id}/edit/customer`}>Go to the customer step</ButtonLink>}
      />
    );
  }
  return <SiteForm key={`${job.site?.id ?? 'none'}`} foundPoint={foundPoint} onFoundPoint={setFoundPoint} />;
}

function SiteForm({ foundPoint, onFoundPoint }: { foundPoint: LatLng | null; onFoundPoint: (point: LatLng | null) => void }) {
  const wizard = useWizard();
  const job = wizard.job!;
  const site = job.site;
  const navigate = useNavigate();
  const putSite = usePutJobSite(job.id);
  const serverLookup = useAddressLookup();
  const usesGoogle = googleMapsKey() !== null;
  const lookup = usesGoogle ? googleAddressLookup : serverLookup;
  const canReadCustomers = useCan('customers.read');
  const customerSites = useCustomer(canReadCustomers ? job.customer!.id : '');
  const initial = useMemo(() => addressFrom(site), [site]);
  const [values, setValues] = useState<AddressValues>(initial);
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [lookupNote, setLookupNote] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [banner, setBanner] = useState<{ message: string; stale: boolean } | null>(null);
  const sessionToken = useRef(newIdempotencyKey());
  const dirty = JSON.stringify(values) !== JSON.stringify(initial) || placeId !== null;
  const guard = useUnsavedChangesGuard(dirty && !putSite.isPending);
  const set = <K extends keyof AddressValues>(key: K, value: AddressValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (LOCATING.includes(key)) onFoundPoint(null);
  };
  const otherSites = (customerSites.data?.sites ?? []).filter((s) => s.id !== site?.id);

  const loadSuggestions = async (q: string): Promise<ComboboxOption[]> => {
    try {
      const res = await lookup.suggest(q, sessionToken.current);
      if (!res.available) {
        setLookupNote(res.message ?? 'Address search isn’t available. Enter the address below.');
        return [];
      }
      setLookupNote(null);
      return res.suggestions.map((s) => ({ value: s.placeId, label: s.label }));
    } catch (e) {
      setLookupNote(isApiError(e) ? e.message : 'Address search isn’t responding. Enter the address below.');
      return [];
    }
  };

  const choosePlace = async (id: string | null) => {
    if (!id) return;
    try {
      const d = await lookup.details(id, sessionToken.current);
      setValues((v) => ({
        ...v,
        unitType: d.unitType ?? '',
        unitNumber: d.unitNumber ?? '',
        streetNumber: d.streetNumber ?? '',
        streetName: d.streetName ?? '',
        streetType: d.streetType ?? '',
        suburb: d.suburb ?? '',
        state: d.state ?? '',
        postcode: d.postcode ?? '',
      }));
      // The server only knows the places of its own lookup.
      if (usesGoogle) onFoundPoint({ latitude: d.latitude, longitude: d.longitude });
      else setPlaceId(id);
      setLookupNote(null);
      sessionToken.current = newIdempotencyKey();
    } catch (e) {
      setLookupNote(isApiError(e) ? e.message : 'That address couldn’t be loaded. Enter it below.');
    }
  };

  const body = (): Omit<PutSiteInput, 'expectedVersion'> => ({
    unitType: nul(values.unitType),
    unitNumber: nul(values.unitNumber),
    streetNumber: nul(values.streetNumber),
    streetName: nul(values.streetName),
    streetType: nul(values.streetType),
    suburb: nul(values.suburb),
    state: values.state || null,
    postcode: nul(values.postcode),
    ...(placeId ? { placeId } : {}),
    postalSameAsSite: values.postalSameAsSite,
    postalAddress: values.postalSameAsSite
      ? null
      : { line1: values.postalLine1.trim(), ...(values.postalLine2.trim() ? { line2: values.postalLine2.trim() } : {}), suburb: values.postalSuburb.trim(), state: values.postalState, postcode: values.postalPostcode.trim() },
    accessNotes: nul(values.accessNotes),
  });

  const run = async (input: Omit<PutSiteInput, 'expectedVersion'>, next: boolean) => {
    setBanner(null);
    if (wizard.reasonRequired && !wizard.reason.trim()) {
      setBanner({ message: 'Enter the reason for the change at the top of the page.', stale: false });
      return;
    }
    wizard.setSaveState('saving');
    try {
      const res = await putSite.mutateAsync({ ...input, expectedVersion: job.version, ...(wizard.reasonRequired ? { reason: wizard.reason.trim() } : {}) });
      wizard.setSaveState('saved');
      setPlaceId(null);
      guard.release();
      if (next && wizard.nextPath) void navigate(wizard.nextPath);
      else if (res.site.id !== site?.id) setErrors({});
    } catch (e) {
      const p = saveProblem(e);
      wizard.setSaveState('failed');
      setErrors(p.fieldErrors);
      setBanner(p.message ? { message: p.message, stale: p.stale } : null);
    }
  };

  const save = (next: boolean) => {
    if (!dirty && site) {
      if (next && wizard.nextPath) void navigate(wizard.nextPath);
      return;
    }
    void run(body(), next);
  };

  return (
    <div className="stack">
      {banner ? (
        <Alert tone="r" actions={banner.stale ? <Button onClick={() => void wizard.reload()}>Reload the job</Button> : undefined}>
          {banner.message}
        </Alert>
      ) : null}
      {otherSites.length > 0 ? (
        <Panel title="Use a saved site" description={`${job.customer!.displayName ?? 'This customer'} has other sites on file.`}>
          <div className="row flex-wrap gap-2">
            {otherSites.map((s) => (
              <Button key={s.id} icon={MapPin} onClick={() => void run({ siteId: s.id }, false)} pending={putSite.isPending}>
                {s.shortAddress ?? s.formattedAddress ?? 'Saved site'}
              </Button>
            ))}
          </div>
        </Panel>
      ) : null}
      <Panel title="Installation address">
        <div className="stack">
          <Field label="Find the address" htmlFor="site-search" hint={`Start typing the street address. Choose a result to fill in the fields below.${usesGoogle ? ' Search by Google.' : ''}`}>
            <Combobox id="site-search" value={null} onChange={(v) => void choosePlace(v)} loadOptions={(q) => loadSuggestions(q)} {...(usesGoogle ? GOOGLE_SEARCH : { minChars: 3 })} placeholder="e.g. 18 Linden Road, Brighton" searchIcon emptyMessage="No matching addresses" />
          </Field>
          {lookupNote ? <Alert tone="b">{lookupNote}</Alert> : null}
          {site?.sharedWithOtherJobs ? (
            <Alert tone="y">This site is used by other jobs. Address changes apply to all of them.</Alert>
          ) : null}
          <div className="grid gap-4 md:grid-cols-4">
            <Field label="Unit type" htmlFor="site-unitType" optional error={fieldError(errors, 'unitType')}>
              <TextInput id="site-unitType" value={values.unitType} maxLength={20} onChange={(e) => set('unitType', e.target.value)} />
            </Field>
            <Field label="Unit number" htmlFor="site-unitNumber" optional error={fieldError(errors, 'unitNumber')}>
              <TextInput id="site-unitNumber" value={values.unitNumber} maxLength={10} onChange={(e) => set('unitNumber', e.target.value)} />
            </Field>
            <Field label="Street number" htmlFor="site-streetNumber" error={fieldError(errors, 'streetNumber')}>
              <TextInput id="site-streetNumber" value={values.streetNumber} maxLength={12} onChange={(e) => set('streetNumber', e.target.value)} />
            </Field>
            <Field label="Street name" htmlFor="site-streetName" error={fieldError(errors, 'streetName')}>
              <TextInput id="site-streetName" value={values.streetName} maxLength={80} onChange={(e) => set('streetName', e.target.value)} />
            </Field>
            <Field label="Street type" htmlFor="site-streetType" error={fieldError(errors, 'streetType')}>
              <TextInput id="site-streetType" value={values.streetType} maxLength={20} onChange={(e) => set('streetType', e.target.value)} />
            </Field>
            <Field label="Suburb" htmlFor="site-suburb" error={fieldError(errors, 'suburb')}>
              <TextInput id="site-suburb" value={values.suburb} maxLength={60} onChange={(e) => set('suburb', e.target.value)} />
            </Field>
            <Field label="State" htmlFor="site-state" error={fieldError(errors, 'state')}>
              <Select id="site-state" value={values.state} placeholder="Choose" options={STATES.map((s) => ({ value: s, label: s }))} onChange={(e) => set('state', e.target.value)} />
            </Field>
            <Field label="Postcode" htmlFor="site-postcode" error={fieldError(errors, 'postcode')}>
              <TextInput id="site-postcode" value={values.postcode} inputMode="numeric" maxLength={4} onChange={(e) => set('postcode', e.target.value)} />
            </Field>
          </div>
          <Checkbox label="Postal address is the same as the site" checked={values.postalSameAsSite} onChange={(e) => set('postalSameAsSite', e.target.checked)} />
          {values.postalSameAsSite ? null : (
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Postal address line 1" htmlFor="postal-line1" error={fieldError(errors, 'postalAddress.line1')}>
                <TextInput id="postal-line1" value={values.postalLine1} maxLength={120} onChange={(e) => set('postalLine1', e.target.value)} />
              </Field>
              <Field label="Postal address line 2" htmlFor="postal-line2" optional>
                <TextInput id="postal-line2" value={values.postalLine2} maxLength={120} onChange={(e) => set('postalLine2', e.target.value)} />
              </Field>
              <Field label="Suburb" htmlFor="postal-suburb" error={fieldError(errors, 'postalAddress.suburb')}>
                <TextInput id="postal-suburb" value={values.postalSuburb} maxLength={60} onChange={(e) => set('postalSuburb', e.target.value)} />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="State" htmlFor="postal-state" error={fieldError(errors, 'postalAddress.state')}>
                  <Select id="postal-state" value={values.postalState} placeholder="Choose" options={STATES.map((s) => ({ value: s, label: s }))} onChange={(e) => set('postalState', e.target.value)} />
                </Field>
                <Field label="Postcode" htmlFor="postal-postcode" error={fieldError(errors, 'postalAddress.postcode')}>
                  <TextInput id="postal-postcode" value={values.postalPostcode} inputMode="numeric" maxLength={4} onChange={(e) => set('postalPostcode', e.target.value)} />
                </Field>
              </div>
            </div>
          )}
          <Field label="Access notes" htmlFor="site-accessNotes" optional hint="Gate codes, pets, parking: anything the installer needs on arrival." error={fieldError(errors, 'accessNotes')}>
            <Textarea id="site-accessNotes" value={values.accessNotes} maxLength={1000} showCount rows={3} onChange={(e) => set('accessNotes', e.target.value)} />
          </Field>
          {site && dirty ? (
            <div className="flex justify-end">
              <Button onClick={() => void run(body(), false)} pending={putSite.isPending} pendingLabel="Saving…">
                Save address
              </Button>
            </div>
          ) : null}
        </div>
      </Panel>
      {site ? <PinPanel site={site} foundPoint={dirty ? null : foundPoint} /> : <Alert tone="b">Save the address to place the roof pin.</Alert>}
      <StepFooter onSave={save} pending={putSite.isPending} />
      {guard.dialog}
    </div>
  );
}

function PinPanel({ site, foundPoint }: { site: JobSiteView; foundPoint: LatLng | null }) {
  const wizard = useWizard();
  const job = wizard.job!;
  const me = useMe();
  const confirm = useConfirmPin(job.id, site.id);
  const canSeeHistory = useCan(['jobs.edit', 'customers.manage'], { mode: 'any' });
  const address: LatLng | null = site.addressLatitude !== null && site.addressLongitude !== null ? { latitude: site.addressLatitude, longitude: site.addressLongitude } : null;
  const confirmed: LatLng | null = site.latitude !== null && site.longitude !== null ? { latitude: site.latitude, longitude: site.longitude } : null;
  const [pin, setPin] = useState<LatLng | null>(confirmed ?? address);
  // Address search found the saved address: start the pin there. It counts only once it is confirmed.
  const [usedPoint, setUsedPoint] = useState<LatLng | null>(null);
  if (foundPoint && foundPoint !== usedPoint) {
    setUsedPoint(foundPoint);
    setPin(foundPoint);
  }
  const [result, setResult] = useState<PinConfirmed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const moved = pin && (!confirmed || pin.latitude !== confirmed.latitude || pin.longitude !== confirmed.longitude);

  const confirmPin = async () => {
    if (!pin) return;
    setError(null);
    if (wizard.reasonRequired && !wizard.reason.trim()) {
      setError('Enter the reason for the change at the top of the page.');
      return;
    }
    const fromAddress = address && pin.latitude === address.latitude && pin.longitude === address.longitude;
    try {
      const res = await confirm.mutateAsync({
        latitude: pin.latitude,
        longitude: pin.longitude,
        source: fromAddress ? 'geocoded' : 'manual',
        expectedPinVersion: site.pinVersion,
        ...(wizard.reasonRequired ? { reason: wizard.reason.trim() } : {}),
      });
      setResult(res);
    } catch (e) {
      const p = saveProblem(e, 'pin');
      setError(p.fieldErrors.reason?.[0] ?? p.fieldErrors.latitude?.[0] ?? p.message);
    }
  };

  return (
    <Panel
      title="Roof pin"
      description="Place the pin on the roof where the panels go. Field photos are checked against this point."
      actions={
        <span className="row gap-2">
          <StatusPill domain="pin" value={site.pinStatus} params={{ version: site.pinVersion }} />
          {canSeeHistory && site.pinVersion > 0 ? (
            <Button icon={History} onClick={() => setHistoryOpen(true)}>
              Pin history
            </Button>
          ) : null}
        </span>
      }
    >
      <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
        <Suspense fallback={<Skeleton height={340} />}>
          <PinMap address={address} pin={pin} onPinChange={setPin} autoLoad={confirmed === null} label="Map of the installation site. Click the map or drag the pin to place it on the roof." />
        </Suspense>
        <div className="stack">
          {!address && !pin ? <Alert tone="y">This address has no map point yet. Enter the pin’s coordinates or click the map.</Alert> : null}
          <Field label="Latitude" htmlFor="pin-lat" hint="Between −44 and −9 for Australia.">
            <NumberInput id="pin-lat" value={pin?.latitude ?? null} onChange={(v) => setPin((p) => (v === null ? p : { latitude: v, longitude: p?.longitude ?? address?.longitude ?? 0 }))} />
          </Field>
          <Field label="Longitude" htmlFor="pin-lng" hint="Between 112 and 154 for Australia.">
            <NumberInput id="pin-lng" value={pin?.longitude ?? null} onChange={(v) => setPin((p) => (v === null ? p : { latitude: p?.latitude ?? address?.latitude ?? 0, longitude: v }))} />
          </Field>
          {site.pinConfirmedAt ? (
            <p className="text-caption text-muted">
              Version {site.pinVersion} confirmed {formatDateTime(site.pinConfirmedAt, me.timezone)}
              {site.pinConfirmedByName ? ` by ${site.pinConfirmedByName}` : ''}
              {site.distanceFromAddressM !== null ? ` • ${formatDistance(site.distanceFromAddressM)} from the address point` : ''}.
            </p>
          ) : null}
          {error ? <Alert tone="r">{error}</Alert> : null}
          {result?.warning ? <Alert tone="y">{result.warning}</Alert> : null}
          {result && !result.warning ? <Alert tone="g">Pin version {result.pinVersion} confirmed.</Alert> : null}
          <Button variant="primary" icon={MapPinCheck} onClick={() => void confirmPin()} pending={confirm.isPending} pendingLabel="Confirming…" disabled={!pin || (!moved && site.pinStatus === 'confirmed')}>
            {site.pinStatus === 'confirmed' && !moved ? 'Pin confirmed' : 'Confirm pin'}
          </Button>
        </div>
      </div>
      <PinHistoryDrawer siteId={site.id} open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </Panel>
  );
}

function PinHistoryDrawer({ siteId, open, onClose }: { siteId: string; open: boolean; onClose: () => void }) {
  const history = usePinHistory(siteId, open);
  const me = useMe();
  return (
    <Drawer open={open} onClose={onClose} title="Pin history" description="Every confirmed pin version for this site.">
      {history.isError ? (
        <ErrorState error={history.error} thing="pin history" onRetry={() => void history.refetch()} />
      ) : history.isPending ? (
        <SkeletonText lines={6} />
      ) : (
        <ol className="stack">
          {history.data.items.map((h) => (
            <li key={h.id} className="stack gap-0.5 border-b border-border pb-3">
              <strong>Version {h.versionNo}</strong>
              <span className="text-caption text-muted">
                {formatDateTime(h.createdAt, me.timezone)}
                {h.changedBy ? ` • ${h.changedBy.name}` : ''} • {h.source === 'geocoded' ? 'Address point' : h.source === 'device' ? 'Installer’s device' : 'Placed on the map'}
              </span>
              <span className="num">
                {h.latitude.toFixed(6)}, {h.longitude.toFixed(6)}
                {h.distanceFromAddressM !== null ? ` • ${formatDistance(h.distanceFromAddressM)} from the address` : ''}
              </span>
              {h.afterAssignment ? <span className="text-caption">Moved after assignment{h.reason ? `: ${h.reason}` : ''}</span> : h.reason ? <span className="text-caption">{h.reason}</span> : null}
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  );
}
