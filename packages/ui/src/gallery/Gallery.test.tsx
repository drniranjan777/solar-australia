import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { Gallery } from './Gallery';

describe('Gallery', () => {
  it('renders every section inside a router without errors', () => {
    render(
      <MemoryRouter initialEntries={['/__gallery']}>
        <Gallery />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Solara component gallery' })).toBeInTheDocument();
    for (const name of ['Foundations', 'Buttons', 'Status pills', 'Display', 'Tables', 'Tabs and steps', 'Forms', 'Overlays and toasts', 'Charts', 'Desk layout']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Example jobs' })).toBeInTheDocument();
  });
});
