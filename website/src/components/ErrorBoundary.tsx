import { Component, type ReactNode } from 'react';

/** Last resort when a page fails to load, for example after a new version was published. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="mx-auto max-w-[520px] px-5 py-24">
        <h1 className="text-h2">This page didn’t load</h1>
        <p className="mt-3">Reload to try again.</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-6 min-h-12 rounded-[10px] bg-orange px-[22px] font-display text-[15px] font-semibold text-navy">
          Reload the page
        </button>
      </main>
    );
  }
}
