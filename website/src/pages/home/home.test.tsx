import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderSite } from '../../test/server';
import { FINISHED, frameAt } from './heroTimeline';

const reduceMotion = () => vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList);

/** Records what is watched so a test can say "this has been scrolled to". */
function stubObserver() {
  const watchers: Array<{ callback: IntersectionObserverCallback; elements: Set<Element> }> = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly watcher;
      constructor(callback: IntersectionObserverCallback) {
        this.watcher = { callback, elements: new Set<Element>() };
        watchers.push(this.watcher);
      }
      observe(element: Element) {
        this.watcher.elements.add(element);
      }
      unobserve(element: Element) {
        this.watcher.elements.delete(element);
      }
      disconnect() {
        this.watcher.elements.clear();
      }
    },
  );
  return (element: Element) =>
    act(() => {
      for (const { callback, elements } of watchers) {
        if (elements.has(element)) callback([{ isIntersecting: true, target: element } as IntersectionObserverEntry], {} as IntersectionObserver);
      }
    });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('hero scene', () => {
  it('starts dark, finishes lit and fades before it repeats', () => {
    expect(frameAt(0)).toEqual({ t: 0.1, live: 0 });
    expect(frameAt(FINISHED)).toEqual({ t: 0.87, live: 1 });
    expect(frameAt(FINISHED + 5000 + 350).live).toBeCloseTo(0.5);
    expect(frameAt(FINISHED + 5000 + 700)).toEqual(frameAt(0));
  });

  it('can be paused and played', async () => {
    renderSite('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Pause animation' }));
    await userEvent.click(screen.getByRole('button', { name: 'Play animation' }));
    expect(screen.getByRole('button', { name: 'Pause animation' })).toBeInTheDocument();
  });

  it('shows the finished state, not playing, when reduced motion is set', async () => {
    reduceMotion();
    stubObserver();
    renderSite('/');
    expect(await screen.findByRole('button', { name: 'Play animation' })).toBeInTheDocument();
    expect(screen.getByText('136 STCs calculated')).toBeInTheDocument();
    expect(screen.getByText('Ready to claim')).toBeInTheDocument();
    expect(document.querySelector('.rise, .run-wait')).toBeNull();
  });
});

describe('sections on scroll', () => {
  it('appear once they are reached', async () => {
    const reach = stubObserver();
    renderSite('/');
    const step = (await screen.findByRole('heading', { name: 'Create STCs' })).closest('li')!;
    expect(step).toHaveClass('rise');
    expect(step).not.toHaveClass('rise-in');
    reach(step);
    expect(step).toHaveClass('rise-in');
  });

  it('are simply visible where the browser cannot watch scrolling', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    Reflect.deleteProperty(window, 'IntersectionObserver');
    renderSite('/');
    await screen.findByRole('heading', { name: 'Create STCs' });
    expect(document.querySelector('.rise, .run-wait')).toBeNull();
  });
});
