import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ChartFrame } from './ChartFrame';

it('hides the data table inside a wrapper, so its height never lengthens the page', () => {
  render(
    <ChartFrame summary="Fees by month" table={{ columns: ['Month', 'Fees'], rows: [['December', '$10']] }}>
      <svg />
    </ChartFrame>,
  );
  const table = screen.getByRole('table');
  expect(table).not.toHaveClass('visually-hidden');
  expect(table.parentElement).toHaveClass('visually-hidden');
});
