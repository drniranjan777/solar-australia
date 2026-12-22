import { describe, expect, it } from 'vitest';
import { tabActive, workspaceTab } from './tabs';

describe('workspace tab highlighting', () => {
  const job = 'j1';
  it('matches the overview exactly', () => {
    expect(tabActive(job, workspaceTab('overview'), '/jobs/j1')).toBe(true);
    expect(tabActive(job, workspaceTab('overview'), '/jobs/j1/')).toBe(true);
    expect(tabActive(job, workspaceTab('overview'), '/jobs/j1/team')).toBe(false);
  });
  it('keeps a tab active on its sub-pages', () => {
    expect(tabActive(job, workspaceTab('photos'), '/jobs/j1/photos/a1')).toBe(true);
    expect(tabActive(job, workspaceTab('audit'), '/jobs/j1/audit/i1/verify')).toBe(true);
    expect(tabActive(job, workspaceTab('documents'), '/jobs/j1/documents/new')).toBe(true);
    expect(tabActive(job, workspaceTab('signatures'), '/jobs/j1/signatures/customer/send')).toBe(true);
    expect(tabActive(job, workspaceTab('photos'), '/jobs/j1/photosx')).toBe(false);
  });
  it('highlights Equipment on the C20 estimate page', () => {
    expect(tabActive(job, workspaceTab('equipment'), '/jobs/j1/estimate')).toBe(true);
    expect(tabActive(job, workspaceTab('report'), '/jobs/j1/estimate')).toBe(false);
  });
  it('lets compliance assessors see the Audit tab', () => {
    expect(workspaceTab('audit').permission).toContain('compliance.assess');
  });
});
