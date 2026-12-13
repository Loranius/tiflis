import { Component, type ErrorInfo, type ReactNode } from 'react';
import { isPortalWorker } from '../lib/portalWorker';

interface RootErrorBoundaryProps {
  children: ReactNode;
}

interface RootErrorBoundaryState {
  error: Error | null;
  recovering: boolean;
}

async function clearPortalRuntime(): Promise<void> {
  const jobs: Promise<unknown>[] = [];

  if ('serviceWorker' in navigator) {
    jobs.push(
      navigator.serviceWorker.getRegistrations().then((registrations) => Promise.allSettled(
        registrations.filter(isPortalWorker).map((registration) => registration.unregister()),
      )),
    );
  }

  if ('caches' in window) {
    jobs.push(
      caches.keys().then((keys) => Promise.allSettled(
        keys.filter((key) => key.toLowerCase().startsWith('tiflis')).map((key) => caches.delete(key)),
      )),
    );
  }

  await Promise.allSettled(jobs);
}

export class RootErrorBoundary extends Component<RootErrorBoundaryProps, RootErrorBoundaryState> {
  state: RootErrorBoundaryState = {
    error: null,
    recovering: false,
  };

  static getDerivedStateFromError(error: Error): RootErrorBoundaryState {
    return { error, recovering: false };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Tiflis] Unhandled application error', error, info.componentStack);
  }

  private recover = () => {
    if (this.state.recovering) return;
    this.setState({ recovering: true });

    void clearPortalRuntime().finally(() => {
      const url = new URL(window.location.href);
      url.searchParams.set('recover', Date.now().toString());
      window.location.replace(url.toString());
    });
  };

  render() {
    if (!this.state.error) return this.props.children;

    // Literal DESIGN.md values: this screen must render even if the theme CSS failed to load.
    return (
      <main style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: 20,
        background: '#161514',
        color: '#F4F0E8',
        fontFamily: '"Golos Text", system-ui, -apple-system, "Segoe UI", sans-serif',
      }}>
        <section style={{
          width: 'min(100%, 460px)',
          display: 'grid',
          gap: 12,
          padding: 20,
          border: '1px solid rgba(244, 238, 226, 0.08)',
          borderRadius: 22,
          background: '#201F1E',
          textAlign: 'center',
        }}>
          <span style={{ color: '#ADA79C', fontSize: 13, fontWeight: 500 }}>
            Захищене відновлення
          </span>
          <h1 style={{ margin: 0, color: '#F4F0E8', fontSize: 19, fontWeight: 700 }}>
            Розділ не завантажився
          </h1>
          <p style={{ margin: 0, color: '#ADA79C', fontSize: 15, lineHeight: 1.55 }}>
            Портал не залишить вас на чорному екрані. Перезапустіть робочу версію — застарілий кеш Тифлісу буде очищено автоматично.
          </p>
          <button
            type="button"
            onClick={this.recover}
            disabled={this.state.recovering}
            style={{
              height: 52,
              marginTop: 8,
              padding: '0 20px',
              border: 0,
              borderRadius: 14,
              background: '#D1B46B',
              color: '#1A1918',
              font: 'inherit',
              fontSize: 15,
              fontWeight: 600,
              cursor: this.state.recovering ? 'wait' : 'pointer',
              opacity: this.state.recovering ? 0.72 : 1,
            }}
          >
            {this.state.recovering ? 'Відновлюємо…' : 'Перезапустити портал'}
          </button>
        </section>
      </main>
    );
  }
}
