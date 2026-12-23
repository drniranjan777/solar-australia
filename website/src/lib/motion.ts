import { useLayoutEffect, type RefObject } from 'react';

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const canObserve = () => 'IntersectionObserver' in window;

/** Calls back once, when the element has scrolled a little way into view. */
function onceVisible(elements: Element[], rootMargin: string, show: (element: Element) => void): () => void {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        show(entry.target);
      }
    },
    { rootMargin },
  );
  elements.forEach((element) => observer.observe(element));
  return () => observer.disconnect();
}

/**
 * Elements marked `data-rise` fade up as they are reached; neighbours follow one another. Without
 * JavaScript support for it, or with reduced motion, everything is simply visible.
 */
export function useRise(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    if (!ref.current || !canObserve() || prefersReducedMotion()) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>('[data-rise]')];
    for (const item of items) {
      const siblings = [...(item.parentElement?.children ?? [])].filter((e) => e.hasAttribute('data-rise'));
      item.style.transitionDelay = `${(siblings.indexOf(item) % 5) * 90}ms`;
      item.classList.add('rise');
    }
    const stop = onceVisible(items, '0px 0px -8% 0px', (item) => item.classList.add('rise-in'));
    return () => {
      stop();
      items.forEach((item) => {
        item.classList.remove('rise', 'rise-in');
        item.style.transitionDelay = '';
      });
    };
  }, [ref]);
}

/** Holds the element's CSS animations at their first frame until it is reached (`run-wait` in site.css). */
export function useRunWhenVisible(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !canObserve() || prefersReducedMotion()) return;
    element.classList.add('run-wait');
    const stop = onceVisible([element], '0px 0px -25% 0px', () => element.classList.replace('run-wait', 'run'));
    return () => {
      stop();
      element.classList.remove('run-wait', 'run');
    };
  }, [ref]);
}
