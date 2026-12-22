/** S07 STC calculation rules (`/stc-rules`, `/stc-rules/:ruleVersionId`). */
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useBlocker, useParams } from 'react-router';
import { BatteryCharging, BookMarked, History, Plus, Sun, TriangleAlert } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  AccessDeniedState,
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  Item,
  KeyValue,
  KeyValueList,
  LinkTabs,
  Mark,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Pill,
  SkeletonText,
  UnsavedChangesDialog,
  formatDate,
} from '@solara/ui';
import { useReferenceSources, useRuleControls, useRuleVersion, useRuleVersions, type StcRuleVersionSummary, type Technology } from './api';
import { IllustrativePill, NewVersionModal, ReferenceSourcesModal, RuleStatusPill } from './components';
import { RuleEditor } from './RuleEditor';
import { TECHNOLOGIES, TECHNOLOGY_LABELS, TECHNOLOGY_SHORT, defaultVersionId, methodOf, optionLabel } from './model';

export default function StcRulesPage() {
  const { ruleVersionId } = useParams();
  const canManage = useCan('platform.rules.manage');
  const versions = useRuleVersions();
  const controls = useRuleControls();
  const sources = useReferenceSources();
  const selectedId = ruleVersionId ?? (versions.data ? defaultVersionId(versions.data.items) : null);
  const detail = useRuleVersion(selectedId);
  const [newVersion, setNewVersion] = useState<{ technology?: Technology; basedOnId?: string | null } | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const onDirtyChange = useCallback((value: boolean) => setDirty(value), []);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);

  const items = versions.data?.items ?? [];
  const version = detail.data;
  const method = methodOf(controls.data, version?.methodCode);
  const historyHref = `/activity?module=stc_rules${selectedId ? `&entityId=${encodeURIComponent(selectedId)}` : ''}`;

  const byTechnology = useMemo(() => {
    const map: Record<Technology, StcRuleVersionSummary[]> = { pv: [], battery: [] };
    for (const v of items) map[v.technology].push(v);
    for (const t of TECHNOLOGIES) map[t].sort((a, b) => b.versionNo - a.versionNo);
    return map;
  }, [items]);

  const notConfigured = versions.data?.notConfigured ?? [];
  const illustrativeOnly = versions.data?.illustrativeOnly ?? [];

  let left: ReactNode;
  if (versions.isLoading || (selectedId && detail.isLoading)) {
    left = (
      <Panel title="Rule version">
        <SkeletonText lines={8} />
      </Panel>
    );
  } else if (versions.isError) {
    left = <ErrorState error={versions.error} thing="STC rules" onRetry={() => versions.refetch()} retrying={versions.isFetching} />;
  } else if (detail.isError) {
    const status = isApiError(detail.error) ? detail.error.status : 0;
    left =
      status === 404 ? (
        <NotFoundState backTo="/stc-rules" backLabel="Back to STC rules" />
      ) : status === 403 ? (
        <AccessDeniedState backTo="/dashboard" />
      ) : (
        <ErrorState error={detail.error} thing="this rule version" onRetry={() => detail.refetch()} retrying={detail.isFetching} />
      );
  } else if (version) {
    left = (
      <RuleEditor
        key={version.id}
        version={version}
        method={method}
        controls={controls.data}
        sources={sources.data?.items ?? []}
        onDirtyChange={onDirtyChange}
        onReload={() => detail.refetch()}
        onCreateVersion={() => setNewVersion({ technology: version.technology, basedOnId: version.id })}
      />
    );
  } else {
    left = (
      <Panel title="Rule versions">
        <EmptyState
          icon={TriangleAlert}
          tone="y"
          title="No verified rule"
          description="Estimates for PV and batteries show “Estimate unavailable” and charging is blocked until a rule version is published."
          actions={
            canManage ? (
              <Button type="button" variant="primary" icon={Plus} onClick={() => setNewVersion({ technology: 'pv', basedOnId: null })}>
                Create draft
              </Button>
            ) : null
          }
        />
      </Panel>
    );
  }

  return (
    <Page>
      <PageHeading
        title="STC calculation rules"
        description="Publish verified methods for estimating PV and battery quantities."
        actions={
          <ButtonLink to={historyHref} variant="primary" icon={History}>
            Review history
          </ButtonLink>
        }
      />
      <LinkTabs
        label="STC rule sections"
        items={[
          { to: '/stc-rules', label: 'Rule versions', active: true },
          { to: '/ledger', label: 'Usage ledger' },
          { to: '/plans', label: 'Fee settings' },
        ]}
      />

      {notConfigured.length && !versions.isLoading ? (
        <Alert tone="y" icon={TriangleAlert} title="No verified rule">
          {notConfigured.map((t) => TECHNOLOGY_LABELS[t]).join(' and ')}: estimates show “Estimate unavailable” and charging is blocked until a verified version is published.
          {illustrativeOnly.length ? ` Illustrative values serve ${illustrativeOnly.map((t) => TECHNOLOGY_SHORT[t]).join(' and ')} outside production only.` : ''}
        </Alert>
      ) : null}

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.55fr) minmax(0, 1fr)', alignItems: 'start' }}>
        <div className="stack">{left}</div>

        <div className="stack">
          <Panel
            title="Rule library"
            actions={
              canManage ? (
                <Button type="button" variant="link" icon={Plus} onClick={() => setNewVersion({ technology: version?.technology ?? 'pv', basedOnId: null })}>
                  New version
                </Button>
              ) : null
            }
          >
            {versions.isLoading ? (
              <SkeletonText lines={5} />
            ) : versions.isError ? (
              <ErrorState error={versions.error} thing="rule versions" onRetry={() => versions.refetch()} />
            ) : (
              <div className="stack" style={{ gap: 6 }}>
                {TECHNOLOGIES.map((t) =>
                  byTechnology[t].length === 0 ? (
                    <Item
                      key={t}
                      leading={<Mark icon={t === 'pv' ? Sun : BatteryCharging} tone="n" />}
                      title={TECHNOLOGY_SHORT[t]}
                      description="Not configured"
                      trailing={<RuleStatusPillPending />}
                    />
                  ) : (
                    byTechnology[t].map((v) => (
                      <Item
                        key={v.id}
                        to={`/stc-rules/${v.id}`}
                        className={v.id === selectedId ? 'picked' : undefined}
                        leading={<Mark icon={v.status === 'superseded' || v.status === 'retired' ? History : t === 'pv' ? Sun : BatteryCharging} tone={v.status === 'superseded' || v.status === 'retired' ? 'n' : t === 'pv' ? 'g' : 'y'} />}
                        title={`${TECHNOLOGY_SHORT[t]} • v${v.versionNo}`}
                        description={`${v.status === 'superseded' ? 'Prior period' : v.methodLabel} • ${v.regions.length ? v.regions.join(', ') : 'Australia'} • from ${formatDate(v.effectiveFrom)}${v.effectiveTo ? ` to ${formatDate(v.effectiveTo)}` : ''}`}
                        trailing={
                          <span className="row">
                            {v.isIllustrative ? <IllustrativePill /> : null}
                            <RuleStatusPill status={v.status} />
                          </span>
                        }
                      />
                    ))
                  ),
                )}
              </div>
            )}
          </Panel>

          <Panel title="Control checks">
            {controls.isError ? (
              <ErrorState error={controls.error} thing="control checks" onRetry={() => controls.refetch()} />
            ) : (
              <KeyValueList>
                <KeyValue label="Reviewers" value={controls.data ? `${controls.data.requiredReviewers} required` : '—'} />
                <KeyValue label="Missing rule" value="Block estimate" />
                <KeyValue label="Revision reason" value={optionLabel(controls.data?.revisionReasons, version?.revisionReason)} />
                <KeyValue label="Illustrative rules" value={controls.data ? (controls.data.illustrativeAllowed ? `Allowed in ${controls.data.environment} only when requested` : 'Never used') : '—'} />
                <KeyValue label="Engine" value={controls.data?.engineVersion ?? '—'} />
              </KeyValueList>
            )}
          </Panel>

          <Panel
            title="Reference sources"
            actions={
              <Button type="button" variant="link" icon={BookMarked} onClick={() => setSourcesOpen(true)}>
                {canManage ? 'Manage' : 'View'}
              </Button>
            }
          >
            {sources.isLoading ? (
              <SkeletonText lines={2} />
            ) : sources.isError ? (
              <ErrorState error={sources.error} thing="reference sources" onRetry={() => sources.refetch()} />
            ) : sources.data?.items.length ? (
              <KeyValueList>
                {sources.data.items.slice(0, 4).map((s) => (
                  <KeyValue key={s.id} label={s.name} value={s.active ? `${s.versionCount} version${s.versionCount === 1 ? '' : 's'}` : 'Inactive'} />
                ))}
              </KeyValueList>
            ) : (
              <p className="mut">No reference sources yet.</p>
            )}
          </Panel>
        </div>
      </div>

      <NewVersionModal
        open={newVersion !== null}
        onClose={() => setNewVersion(null)}
        versions={items}
        controls={controls.data}
        initialTechnology={newVersion?.technology}
        initialBasedOnId={newVersion?.basedOnId ?? null}
      />
      <ReferenceSourcesModal open={sourcesOpen} onClose={() => setSourcesOpen(false)} sources={sources.data?.items ?? []} canManage={canManage} />
      <UnsavedChangesDialog open={blocker.state === 'blocked'} onCancel={() => blocker.reset?.()} onDiscard={() => blocker.proceed?.()} />
    </Page>
  );
}

/** Empty technology row of the Rule library (UI folder): Pill y "Pending". */
function RuleStatusPillPending() {
  return <Pill tone="y">Pending</Pill>;
}
