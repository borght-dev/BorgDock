import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { logError, closeWindow } = vi.hoisted(() => ({ logError: vi.fn(), closeWindow: vi.fn() }));
vi.mock('@/services/logger', () => ({ createLogger: () => ({ error: logError }) }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ close: closeWindow }),
}));

import { ErrorBoundary } from '../ErrorBoundary';

let broken = true;
function Fragile() {
  if (broken) throw new Error('labels is null');
  return <p>All good</p>;
}

describe('ErrorBoundary', () => {
  beforeEach(() => {
    broken = true;
    vi.clearAllMocks();
    // React reports a caught error on the console as well.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('keeps a crash inside its area and shows the area again on Try again', () => {
    render(
      <>
        <nav>Rail</nav>
        <ErrorBoundary area="Focus">
          <Fragile />
        </ErrorBoundary>
      </>,
    );
    expect(screen.getByText('Rail')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Focus hit an error');
    expect(screen.getByRole('alert')).toHaveTextContent('labels is null');

    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('All good')).toBeInTheDocument();
  });

  it('writes the error and the component that threw it to the log', () => {
    render(
      <ErrorBoundary area="Focus">
        <Fragile />
      </ErrorBoundary>,
    );
    expect(logError).toHaveBeenCalledWith(
      'Focus crashed',
      expect.objectContaining({ message: 'labels is null' }),
      { component: expect.stringContaining('Fragile') },
    );
  });

  it('closes an overlay that crashed', () => {
    const onClose = vi.fn();
    render(
      <ErrorBoundary area="Quick Review" onClose={onClose}>
        <Fragile />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(closeWindow).not.toHaveBeenCalled();
  });

  it('can close the window when the whole window crashed', () => {
    render(
      <ErrorBoundary>
        <Fragile />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('button', { name: 'Reload window' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(closeWindow).toHaveBeenCalledTimes(1);
  });

  it('survives something that is not an Error being thrown', () => {
    function ThrowsNothing(): never {
      throw undefined;
    }
    render(
      <ErrorBoundary area="Notes">
        <ThrowsNothing />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Notes hit an error');
  });
});
