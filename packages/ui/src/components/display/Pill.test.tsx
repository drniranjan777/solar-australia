import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CircleCheck } from 'lucide-react';
import { Pill, StatusPill } from './Pill';
import { STATUS_PILLS, locationPillValue, renewalPill, requirementPill, statusPill, type StatusDomain } from './statusPill';
import { TONES } from './tone';

describe('statusPill', () => {
  it('maps job statuses from both the specs and the API', () => {
    expect(statusPill('job', 'approved')).toMatchObject({ tone: 'g', label: 'Approved' });
    expect(statusPill('job', 'in_review')).toMatchObject({ tone: 'y', label: 'In review' });
    expect(statusPill('job', 'correction')).toMatchObject({ tone: 'r', label: 'Correction' });
    expect(statusPill('job', 'correction_needed')).toEqual(statusPill('job', 'correction'));
    expect(statusPill('jobHeader', 'correction')).toMatchObject({ tone: 'r', label: 'Correction needed' });
  });

  it('normalises casing, spaces and hyphens in values', () => {
    expect(statusPill('job', 'IN_REVIEW')).toEqual(statusPill('job', 'in_review'));
    expect(statusPill('job', 'In review')).toEqual(statusPill('job', 'in_review'));
    expect(statusPill('job', 'in-review')).toEqual(statusPill('job', 'in_review'));
  });

  it('falls back to a neutral humanised pill for unknown or missing values', () => {
    expect(statusPill('job', 'awaiting_parts')).toMatchObject({ tone: 'n', label: 'Awaiting parts' });
    const missing = statusPill('job', null);
    expect(missing.tone).toBe('n');
    expect(missing.label).not.toBe('');
  });

  it('names an unknown accuracy, an old position and a missing site pin for what they are', () => {
    const label = (status: string, hasPosition: boolean, accuracyM: number | null) => statusPill('location', locationPillValue(status, { hasPosition, accuracyM })).label;
    expect(label('poor_accuracy', true, null)).toBe('Accuracy unknown');
    expect(label('poor_accuracy', true, 80)).toBe('Low accuracy');
    expect(label('stale', true, 5)).toBe('GPS position out of date');
    expect(label('missing', true, 5)).toBe('No site pin');
    expect(label('missing', false, null)).toBe('No GPS fix');
  });

  it('gives every mapped value a tone, an icon and a label', () => {
    for (const domain of Object.keys(STATUS_PILLS) as StatusDomain[]) {
      for (const value of Object.keys(STATUS_PILLS[domain])) {
        const spec = statusPill(domain, value, { role: 'Installer', date: '17 Dec 2026', radius: 50, version: 3 });
        expect(TONES).toContain(spec.tone);
        expect(spec.label.trim().length, `${domain}.${value}`).toBeGreaterThan(0);
        expect(spec.label, `${domain}.${value}`).not.toMatch(/\{|\}/);
        expect(spec.icon, `${domain}.${value}`).toBeTruthy();
      }
    }
  });

  it('fills templated labels from parameters', () => {
    expect(statusPill('location', 'outside', { radius: 50 }).label).toBe('Outside 50 m');
    expect(statusPill('location', 'outside').label).toBe('Outside radius');
    expect(statusPill('signature', 'awaiting', { role: 'Customer' }).label).toBe('Awaiting customer');
    expect(statusPill('job', 'approved', { label: 'SL-1048' }).label).toBe('SL-1048');
  });

  it('describes renewals and requirement counts', () => {
    expect(renewalPill(90).tone).toBe('g');
    expect(renewalPill(10).tone).toBe('y');
    expect(renewalPill(-1).tone).toBe('r');
    expect(requirementPill(2, 'photos')).toMatchObject({ tone: 'b', label: '2 photos' });
    expect(requirementPill(0, 'photos')).toMatchObject({ tone: 'n', label: 'Not required' });
    expect(renewalPill(1).label).toBe('1 day');
  });
});

describe('Pill', () => {
  it('renders the tone class, a decorative icon and the label', () => {
    const { container } = render(
      <Pill tone="g" icon={CircleCheck}>
        Approved
      </Pill>,
    );
    const pill = screen.getByText('Approved').closest('.pill') as HTMLElement;
    expect(pill).toHaveClass('pill', 'g');
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders a status pill from a domain value', () => {
    render(<StatusPill domain="payment" value="failed" />);
    const spec = statusPill('payment', 'failed');
    const pill = screen.getByText(spec.label).closest('.pill') as HTMLElement;
    expect(pill).toHaveClass(spec.tone);
  });
});
