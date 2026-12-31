import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { alreadyReloaded, isMissingCode, reloadIfReachable } from './recover';

type Props = { children: ReactNode };
type State = { error: Error | null; recovering: boolean };

/** Route-level error boundary: a failed page never takes down navigation. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, recovering: false };
  static getDerivedStateFromError(error: Error): State {
    return { error, recovering: isMissingCode(error) && !alreadyReloaded() };
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    if (this.state.recovering) {
      void reloadIfReachable().then((reloading) => {
        if (!reloading) this.setState({ recovering: false });
      });
      return;
    }
    // No personal data is logged; only the error and component stack.
    console.error('Route error', error.message, info.componentStack?.split('\n').slice(0, 4).join('\n'));
  }
  override render() {
    const { error, recovering } = this.state;
    if (!error) return this.props.children;
    if (recovering) return <div className="min-h-[70svh]" aria-busy="true" />;
    return (
      <div className="wv-container py-32">
        <p className="t-label text-platinum">Something went wrong</p>
        <h1 className="t-display-2 mt-6 max-w-3xl">{isMissingCode(error) ? 'This page could not load. Your connection may have dropped.' : 'This page hit an unexpected error.'}</h1>
        <p className="t-body-lg mt-6 max-w-[60ch] text-platinum">Nothing you entered elsewhere on the site has been lost. Try again, or go back to the home page.</p>
        <div className="mt-10 flex flex-wrap gap-3">
          <button type="button" className="btn-primary inline-flex min-h-12 items-center px-6 font-medium" onClick={() => window.location.reload()}>Try again</button>
          <a href="/" className="inline-flex min-h-12 items-center border border-[color-mix(in_srgb,var(--color-ivory)_30%,transparent)] px-6 font-medium no-underline">Go to home page</a>
        </div>
      </div>
    );
  }
}
