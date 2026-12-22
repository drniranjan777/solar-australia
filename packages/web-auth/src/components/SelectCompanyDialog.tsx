import { useState } from 'react';
import { Building2, ChevronRight } from 'lucide-react';
import { Alert, Button, Icon, Mark, Modal, Pill, StatusPill } from '@solara/ui';
import type { CompanyChoiceView } from '../types';

export interface SelectCompanyDialogProps {
  open: boolean;
  companies: readonly CompanyChoiceView[];
  /** Opens the chosen company; a rejection keeps the dialog open (show it through `error`). */
  onSelect: (companyId: string) => void | Promise<unknown>;
  onCancel: () => void;
  /** Error from the last attempt (e.g. "Your sign-in timed out. Sign in again."). */
  error?: string | null;
  title?: string;
}

/** S01 "Choose a company": one row per eligible company (name + roles), shown when sign-in answers select_company. */
export function SelectCompanyDialog({ open, companies, onSelect, onCancel, error, title = 'Choose a company' }: SelectCompanyDialogProps) {
  const [pendingId, setPendingId] = useState<string | null>(null);

  const choose = async (companyId: string) => {
    if (pendingId) return;
    setPendingId(companyId);
    try {
      await onSelect(companyId);
    } catch {
      // The caller reports the error through `error`.
    } finally {
      setPendingId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      description="Your account can open more than one company. Choose the one to work in."
      busy={pendingId !== null}
      size="sm"
      footer={
        <>
          <Button onClick={onCancel} disabled={pendingId !== null}>
            Cancel
          </Button>
          <span />
        </>
      }
    >
      <div className="stack" style={{ gap: 0 }}>
        {error ? (
          <Alert tone="r" title="We couldn’t open that company" style={{ marginBottom: 12 }}>
            {error}
          </Alert>
        ) : null}
        <ul role="list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {companies.map((company) => {
            const roles = company.roleNames?.length ? company.roleNames.join(', ') : null;
            const busy = pendingId === company.companyId;
            return (
              <li key={company.companyId}>
                <button
                  type="button"
                  className="item"
                  style={{ width: '100%', textAlign: 'left' }}
                  onClick={() => choose(company.companyId)}
                  disabled={pendingId !== null}
                  aria-busy={busy || undefined}
                >
                  <span className="row">
                    <Mark icon={Building2} />
                    <span>
                      <b>{company.tradingName}</b>
                      <small>{[roles, company.code].filter(Boolean).join(' • ')}</small>
                    </span>
                  </span>
                  <span className="row" style={{ gap: 8 }}>
                    {company.status && company.status !== 'active' ? <StatusPill domain="company" value={company.status} /> : null}
                    {busy ? <Pill tone="b" spin>Opening…</Pill> : <Icon icon={ChevronRight} />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
