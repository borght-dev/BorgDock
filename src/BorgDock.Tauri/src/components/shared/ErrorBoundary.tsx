import { getCurrentWindow } from '@tauri-apps/api/window';
import type { ErrorInfo, ReactNode } from 'react';
import { Component } from 'react';
import { createLogger } from '@/services/logger';
import { Button } from './primitives/Button';

interface ErrorBoundaryProps {
  children: ReactNode;
  /**
   * What this boundary holds ("Focus", "Quick Review"), for the message and the
   * log. Without it the boundary is the window's last one: its screen can move,
   * reload and close the window, because the title bar went down too.
   */
  area?: string;
  /** Set for something that lies over the window: shows a card that closes it. */
  onClose?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

const log = createLogger('error-boundary');

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(thrown: unknown): ErrorBoundaryState {
    return { error: thrown instanceof Error ? thrown : new Error(String(thrown)) };
  }

  componentDidCatch(_: unknown, info: ErrorInfo) {
    log.error(`${this.props.area ?? 'window'} crashed`, this.state.error, {
      component: info.componentStack?.trim().split('\n').slice(0, 6).join(' | '),
    });
  }

  retry = () => this.setState({ error: null });

  close = () => {
    this.retry();
    this.props.onClose?.();
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const { area, onClose } = this.props;
    if (!area) {
      return (
        <Crash title="BorgDock hit an error" error={error} place="window">
          <Button variant="primary" size="md" onClick={() => window.location.reload()}>
            Reload window
          </Button>
          <Button variant="secondary" size="md" onClick={() => void getCurrentWindow().close()}>
            Close
          </Button>
        </Crash>
      );
    }
    return (
      <Crash title={`${area} hit an error`} error={error} place={onClose ? 'card' : 'panel'}>
        <Button variant="primary" size="md" onClick={this.retry}>
          Try again
        </Button>
        {onClose && (
          <Button variant="secondary" size="md" onClick={this.close}>
            Close
          </Button>
        )}
      </Crash>
    );
  }
}

const PLACES = {
  window: 'h-screen w-full bg-[var(--color-background)]',
  panel: 'h-full w-full',
  card: 'fixed left-1/2 top-1/3 z-50 w-80 -translate-x-1/2 rounded-lg border border-[var(--color-strong-border)] bg-[var(--color-modal-bg)] shadow-lg',
};

function Crash({
  title,
  error,
  place,
  children,
}: {
  title: string;
  error: Error;
  place: keyof typeof PLACES;
  children: ReactNode;
}) {
  return (
    <div
      role="alert"
      data-tauri-drag-region={place === 'window' ? true : undefined}
      className={`flex flex-col items-center justify-center gap-3 p-6 text-center ${PLACES[place]}`}
    >
      <div className="text-sm font-medium text-[var(--color-text-primary)]">{title}</div>
      <div className="max-w-xs break-words text-xs text-[var(--color-text-muted)]">
        {error.message || 'An unexpected error occurred.'}
      </div>
      <div className="mt-1 flex gap-2">{children}</div>
    </div>
  );
}
