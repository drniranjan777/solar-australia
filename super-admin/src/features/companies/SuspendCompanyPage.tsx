import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowLeft, ArrowRight, TriangleAlert } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ButtonLink,
  Checkbox,
  DateInput,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Select,
  Skeleton,
  Textarea,
  formatDate,
  formatNumber,
  useToast,
} from '@solara/ui';
import { useCompanyActions, useSuspensionImpact } from './api';
import { SUSPENSION_REASONS, addDays, todayIn } from './labels';

interface Errors {
  reason?: string;
  note?: string;
  reviewOn?: string;
}

/** S23 Suspend company (`/companies/:companyId/suspend`): impact preview, then restricted mode. */
export default function SuspendCompanyPage() {
  const { companyId = '' } = useParams();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const navigate = useNavigate();
  const toast = useToast();
  const impact = useSuspensionImpact(companyId);
  const { suspend } = useCompanyActions(companyId);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [reviewOn, setReviewOn] = useState('');
  const [revokeSessions, setRevokeSessions] = useState(true);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const today = todayIn(timeZone);

  if (impact.isError && isApiError(impact.error) && impact.error.status === 404) return <NotFoundState backTo="/companies" backLabel="Back to companies" />;

  const data = impact.data;
  const alreadySuspended = data?.currentStatus === 'suspended';
  const archived = data?.currentStatus === 'archived';

  const confirm = async () => {
    const found: Errors = {};
    if (!reason) found.reason = 'Choose a reason.';
    if (reason === 'other' && !note.trim()) found.note = 'Add an internal note when the reason is Other.';
    if (note.length > 500) found.note = 'Use 500 characters or fewer.';
    if (reviewOn && !/^\d{4}-\d{2}-\d{2}$/.test(reviewOn)) found.reviewOn = 'Enter a date as DD/MM/YYYY.';
    else if (reviewOn && reviewOn <= today) found.reviewOn = 'Review on must be after today.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setFailure(null);
    try {
      const res = await suspend.mutateAsync({
        reason,
        note: note.trim() || undefined,
        reviewOn: reviewOn || undefined,
        revokeSessions: reason === 'security_incident' ? revokeSessions : undefined,
      });
      toast.success(`${res.tradingName} suspended. Queued field work will still sync.`);
      navigate('/companies');
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        setErrors({ reason: error.fieldErrors.reason?.[0], note: error.fieldErrors.note?.[0], reviewOn: error.fieldErrors.reviewOn?.[0] });
        return;
      }
      if (isApiError(error, 'ALREADY_SUSPENDED')) {
        void impact.refetch();
      }
      setFailure(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <Page>
      <PageHeading
        title="Suspend company"
        description={data ? `Review how this change affects ${data.tradingName}.` : 'Review how this change affects the company.'}
        back={{ to: `/companies/${companyId}`, label: 'Back to company' }}
      />
      {impact.isError ? (
        <ErrorState error={impact.error} thing="the impact preview" onRetry={() => void impact.refetch()} retrying={impact.isFetching} />
      ) : (
        <div className="grid" style={{ ['--cols' as string]: 2 }}>
          <Panel title="Access change">
            <form
              noValidate
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                void confirm();
              }}
            >
              {!data ? (
                <Skeleton height={64} />
              ) : alreadySuspended ? (
                <Alert tone="n" title="Already suspended">
                  {`${data.tradingName} is already suspended${data.suspendedAt ? ` (since ${formatDate(data.suspendedAt, { timeZone })})` : ''}.`}
                </Alert>
              ) : archived ? (
                <Alert tone="n" title="Archived company">{`${data.tradingName} is archived and cannot be suspended.`}</Alert>
              ) : (
                <Alert tone="r" icon={TriangleAlert} title={`${formatNumber(data.activeUsers)} active ${data.activeUsers === 1 ? 'user' : 'users'}`}>
                  New assignments and paid exports will be paused. Members keep sign-in and read access.
                </Alert>
              )}
              {failure ? <Alert tone="r">{failure}</Alert> : null}
              {!alreadySuspended && !archived ? (
                <>
                  <Field label="Reason" name="reason" required error={errors.reason}>
                    <Select placeholder="Choose a reason" options={SUSPENSION_REASONS} value={reason} onChange={(e) => setReason(e.target.value)} />
                  </Field>
                  <Field label="Internal note" name="note" required={reason === 'other'} optional={reason !== 'other'} hint="Platform only. Never sent to the company." error={errors.note}>
                    <Textarea rows={3} maxLength={500} showCount value={note} onChange={(e) => setNote(e.target.value)} />
                  </Field>
                  <Field label="Review on" name="reviewOn" optional hint="You get an inbox reminder on this date." error={errors.reviewOn}>
                    <DateInput value={reviewOn} onChange={setReviewOn} min={addDays(today, 1)} />
                  </Field>
                  {reason === 'security_incident' ? (
                    <Checkbox
                      label="Sign out all company users now"
                      description="Revokes every web and field session immediately."
                      checked={revokeSessions}
                      onChange={(e) => setRevokeSessions(e.target.checked)}
                    />
                  ) : null}
                </>
              ) : null}
              <div className="between">
                <ButtonLink to={`/companies/${companyId}`} icon={ArrowLeft}>
                  {alreadySuspended || archived ? 'Back to company' : 'Keep active'}
                </ButtonLink>
                {!alreadySuspended && !archived ? (
                  <Button type="submit" variant="primary" iconAfter={ArrowRight} pending={suspend.isPending} disabled={!data}>
                    Confirm suspension
                  </Button>
                ) : null}
              </div>
            </form>
          </Panel>
          <Panel title="Recovery plan">
            {data ? (
              <KeyValueList>
                <KeyValue label="Open jobs" value={formatNumber(data.openJobs)} />
                <KeyValue label="Unsynced devices" value={formatNumber(data.unsyncedDevices)} />
                <KeyValue label="Queued work" value="Preserve" />
                <KeyValue label="Recovery contact" value={data.recoveryContact?.name ?? 'Not set'} />
                <KeyValue label="Reactivation" value="Admin review" />
              </KeyValueList>
            ) : (
              <Skeleton height={160} />
            )}
          </Panel>
        </div>
      )}
    </Page>
  );
}
