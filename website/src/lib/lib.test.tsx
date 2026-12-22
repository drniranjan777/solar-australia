import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatAbn, isAuMobile, isAuPhone, isValidAbn } from './au';
import { Markdown } from './markdown';
import { passwordChecks } from './password';

describe('Australian numbers', () => {
  it('checks and formats an ABN', () => {
    expect(isValidAbn('51 824 753 556')).toBe(true);
    expect(isValidAbn('51 824 753 557')).toBe(false);
    expect(isValidAbn('5182475355')).toBe(false);
    expect(formatAbn('51824753556')).toBe('51 824 753 556');
    expect(formatAbn('5182')).toBe('51 82');
  });
  it('tells mobiles from landlines', () => {
    expect(isAuMobile('+61 412 345 678')).toBe(true);
    expect(isAuMobile('02 9123 4567')).toBe(false);
    expect(isAuPhone('(02) 9123 4567')).toBe(true);
    expect(isAuPhone('12345')).toBe(false);
  });
});

it('scores the password checks', () => {
  expect(passwordChecks('rooftop1', '', 12).map((c) => c.ok)).toEqual([false, true, false, false]);
  expect(passwordChecks('rooftop-quokka-7', 'rooftop-quokka-7', 12).every((c) => c.ok)).toBe(true);
});

it('renders legal text without running markup in it', () => {
  render(<Markdown source={'# Terms\nIntro **bold**\n\n- one\n- two\n\n<img src=x onerror=alert(1)> [bad](javascript:alert(1)) [ok](https://example.test)'} />);
  expect(screen.getByRole('heading', { name: 'Terms' })).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['https://example.test']);
});
