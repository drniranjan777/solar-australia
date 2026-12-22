import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { Table, nextSort, parseSort, serializeSort, sortRows, type SortState, type TableColumn } from './Table';

interface Job {
  id: string;
  reference: string;
  stcs: number | null;
}

const JOBS: Job[] = [
  { id: 'a', reference: 'SL-1002', stcs: 120 },
  { id: 'b', reference: 'SL-1010', stcs: null },
  { id: 'c', reference: 'SL-1001', stcs: 92 },
];

const COLUMNS: TableColumn<Job>[] = [
  { id: 'reference', header: 'Job', sortable: true, cell: (row) => row.reference },
  { id: 'stcs', header: 'STCs', sortable: true, firstSortDirection: 'desc', align: 'right', cell: (row) => (row.stcs === null ? '—' : String(row.stcs)) },
  { id: 'actions', header: 'Actions', hideHeader: true, cell: (row) => <button type="button">{`Edit ${row.reference}`}</button> },
];

function SortableJobs({ onRowClick }: { onRowClick?: (job: Job) => void }) {
  const [sort, setSort] = useState<SortState | null>(null);
  const rows = sortRows(JOBS, sort, { reference: (row) => row.reference, stcs: (row) => row.stcs });
  return <Table caption="Jobs" columns={COLUMNS} rows={rows} getRowId={(row) => row.id} sort={sort} onSortChange={setSort} onRowClick={onRowClick ? (row) => onRowClick(row) : undefined} />;
}

function bodyReferences(): string[] {
  const rows = screen.getAllByRole('row').slice(1);
  return rows.map((row) => within(row).getAllByRole('cell')[0]?.textContent ?? '');
}

describe('sort helpers', () => {
  it('parses and serialises the query-string form', () => {
    expect(parseSort('createdAt:desc')).toEqual({ key: 'createdAt', direction: 'desc' });
    expect(parseSort('-createdAt')).toEqual({ key: 'createdAt', direction: 'desc' });
    expect(parseSort('name')).toEqual({ key: 'name', direction: 'asc' });
    expect(parseSort('')).toBeNull();
    expect(serializeSort({ key: 'name', direction: 'asc' })).toBe('name:asc');
    expect(serializeSort(null)).toBe('');
  });

  it('flips the same column and starts a new column at its first direction', () => {
    expect(nextSort(null, 'name')).toEqual({ key: 'name', direction: 'asc' });
    expect(nextSort({ key: 'name', direction: 'asc' }, 'name')).toEqual({ key: 'name', direction: 'desc' });
    expect(nextSort({ key: 'name', direction: 'desc' }, 'createdAt', 'desc')).toEqual({ key: 'createdAt', direction: 'desc' });
  });

  it('sorts numbers, strings (numeric aware) and puts nulls last', () => {
    const accessors = { reference: (row: Job) => row.reference, stcs: (row: Job) => row.stcs };
    expect(sortRows(JOBS, { key: 'reference', direction: 'asc' }, accessors).map((row) => row.id)).toEqual(['c', 'a', 'b']);
    expect(sortRows(JOBS, { key: 'stcs', direction: 'desc' }, accessors).map((row) => row.id)).toEqual(['a', 'c', 'b']);
    expect(sortRows(JOBS, { key: 'stcs', direction: 'asc' }, accessors).map((row) => row.id)).toEqual(['c', 'a', 'b']);
    expect(sortRows(JOBS, { key: 'unknown', direction: 'asc' }, accessors)).toEqual(JOBS);
  });
});

describe('Table', () => {
  it('renders a captioned table with column headers', () => {
    render(<SortableJobs />);
    const table = screen.getByRole('table', { name: 'Jobs' });
    expect(within(table).getByRole('columnheader', { name: /Job/ })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
  });

  it('sorts by clicking headers and reports aria-sort', async () => {
    const user = userEvent.setup();
    render(<SortableJobs />);
    const jobHeader = screen.getByRole('columnheader', { name: /Job/ });
    expect(jobHeader).not.toHaveAttribute('aria-sort');

    await user.click(within(jobHeader).getByRole('button'));
    expect(jobHeader).toHaveAttribute('aria-sort', 'ascending');
    expect(bodyReferences()).toEqual(['SL-1001', 'SL-1002', 'SL-1010']);

    await user.click(within(jobHeader).getByRole('button'));
    expect(jobHeader).toHaveAttribute('aria-sort', 'descending');
    expect(bodyReferences()).toEqual(['SL-1010', 'SL-1002', 'SL-1001']);

    const stcsHeader = screen.getByRole('columnheader', { name: /STCs/ });
    await user.click(within(stcsHeader).getByRole('button'));
    expect(stcsHeader).toHaveAttribute('aria-sort', 'descending');
    expect(jobHeader).not.toHaveAttribute('aria-sort');
    expect(bodyReferences()).toEqual(['SL-1002', 'SL-1001', 'SL-1010']);
  });

  it('makes clickable rows focusable and activates them with Enter', async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(<SortableJobs onRowClick={onRowClick} />);
    const rows = screen.getAllByRole('row').slice(1);
    for (const row of rows) expect(row).toHaveAttribute('tabindex', '0');

    rows[0]?.focus();
    await user.keyboard('{Enter}');
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowClick).toHaveBeenLastCalledWith(JOBS[0]);

    await user.click(within(rows[2] as HTMLElement).getByRole('cell', { name: 'SL-1001' }));
    expect(onRowClick).toHaveBeenLastCalledWith(JOBS[2]);
    expect(onRowClick).toHaveBeenCalledTimes(2);
  });

  it('ignores Enter and clicks on interactive children', async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(<SortableJobs onRowClick={onRowClick} />);
    const edit = screen.getByRole('button', { name: 'Edit SL-1002' });
    await user.click(edit);
    edit.focus();
    await user.keyboard('{Enter}');
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('navigates to the row link with the keyboard', async () => {
    const user = userEvent.setup();
    function Location() {
      return <p data-testid="location">{useLocation().pathname}</p>;
    }
    render(
      <MemoryRouter initialEntries={['/jobs']}>
        <Routes>
          <Route
            path="/jobs"
            element={<Table caption="Jobs" columns={COLUMNS.slice(0, 1)} rows={JOBS} getRowId={(row) => row.id} getRowHref={(row) => `/jobs/${row.id}`} />}
          />
          <Route path="/jobs/:id" element={<Location />} />
        </Routes>
      </MemoryRouter>,
    );
    const row = screen.getAllByRole('row')[2] as HTMLElement;
    row.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('location')).toHaveTextContent('/jobs/b');
  });

  it('does not make rows focusable without an action', () => {
    render(<Table caption="Jobs" columns={COLUMNS} rows={JOBS} getRowId={(row) => row.id} />);
    for (const row of screen.getAllByRole('row').slice(1)) expect(row).not.toHaveAttribute('tabindex');
  });

  it('shows skeleton rows while loading and an empty state without rows', () => {
    const { rerender, container } = render(<Table caption="Jobs" columns={COLUMNS} rows={[]} getRowId={(row) => row.id} loading />);
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(6);
    rerender(<Table caption="Jobs" columns={COLUMNS} rows={[]} getRowId={(row) => row.id} />);
    expect(screen.getByRole('heading', { name: 'No records yet' })).toBeInTheDocument();
    rerender(<Table caption="Jobs" columns={COLUMNS} rows={JOBS} getRowId={(row) => row.id} error={<p>We couldn’t load jobs.</p>} />);
    expect(screen.getByText('We couldn’t load jobs.')).toBeInTheDocument();
    expect(screen.queryByText('SL-1001')).not.toBeInTheDocument();
  });

  it('selects rows and all rows', async () => {
    const user = userEvent.setup();
    function Selectable() {
      const [selected, setSelected] = useState<string[]>([]);
      return (
        <Table
          caption="Jobs"
          columns={COLUMNS.slice(0, 1)}
          rows={JOBS}
          getRowId={(row) => row.id}
          selection={{ selectedIds: selected, onChange: setSelected, rowLabel: (id) => `Select ${JOBS.find((job) => job.id === id)?.reference}` }}
        />
      );
    }
    render(<Selectable />);
    const all = screen.getByRole('checkbox', { name: 'Select all rows' });
    await user.click(screen.getByRole('checkbox', { name: 'Select SL-1002' }));
    expect(screen.getByRole('checkbox', { name: 'Select SL-1002' })).toBeChecked();
    expect((all as HTMLInputElement).indeterminate).toBe(true);
    await user.click(all);
    for (const box of screen.getAllByRole('checkbox')) expect(box).toBeChecked();
    await user.click(all);
    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked();
  });
});
