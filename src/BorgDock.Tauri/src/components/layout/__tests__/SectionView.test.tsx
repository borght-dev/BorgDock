import '@/components/work-items/WorkItemsSection';
import '@/components/dispatch/DispatchSection';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/tauri-persist', () => ({
  persistToTauriStore: vi.fn(() => Promise.resolve()),
  readFromTauriStore: vi.fn(() => Promise.resolve(undefined)),
}));
const { focus } = vi.hoisted(() => ({ focus: { broken: false } }));
vi.mock('@/components/focus', () => ({
  FocusList: () => {
    if (focus.broken) throw new Error('labels is null');
    return <div>focus body</div>;
  },
}));
vi.mock('@/components/pr/PrList', () => ({ PrList: () => <div>prs body</div> }));
vi.mock('@/components/work-items/WorkItemsSection', () => ({
  WorkItemsSection: () => <div>workitems body</div>,
}));

import { useUiStore } from '@/stores/ui-store';
import { SectionView } from '../SectionView';

function pane(text: string) {
  return screen.getByText(text).closest('.bd-section');
}

/**
 * jsdom has no AnimationEvent, so React listens for the vendor-prefixed
 * name; fire both so the handler runs either way.
 */
function endAnimation(el: Element) {
  fireEvent.animationEnd(el);
  fireEvent(el, new Event('webkitAnimationEnd', { bubbles: true }));
}

describe('SectionView', () => {
  beforeEach(() => {
    useUiStore.setState({ activeSection: 'focus' });
  });

  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.classList.remove('reduce-motion');
  });

  it.each([
    ['focus', 'focus body'],
    ['prs', 'prs body'],
    ['workitems', 'workitems body'],
  ] as const)('renders the %s section', async (section, text) => {
    useUiStore.setState({ activeSection: section });
    render(<SectionView />);
    await act(async () => {});
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('keeps a crashed section to itself: another one opens, and coming back tries again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    focus.broken = true;
    render(<SectionView />);
    await act(async () => {});
    expect(screen.getByRole('alert')).toHaveTextContent('Focus hit an error');

    await act(() => useUiStore.getState().setActiveSection('prs'));
    expect(screen.getByText('prs body')).toBeInTheDocument();
    endAnimation(pane('prs body')!);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    focus.broken = false;
    await act(() => useUiStore.getState().setActiveSection('focus'));
    expect(pane('focus body')).toHaveAttribute('data-section', 'focus');
  });

  it('does not animate on first render', async () => {
    render(<SectionView />);
    await act(async () => {});
    expect(pane('focus body')).not.toHaveClass('bd-section--entering');
  });

  it('crossfades: the old section leaves while the new one enters, then the old one goes', async () => {
    vi.useFakeTimers();
    render(<SectionView />);
    await act(async () => {});
    await act(() => useUiStore.getState().setActiveSection('prs'));

    expect(pane('prs body')).toHaveClass('bd-section--entering');
    const leaving = pane('focus body');
    expect(leaving).toHaveClass('bd-section--leaving');
    expect(leaving).toHaveAttribute('inert');

    await act(() => vi.advanceTimersByTime(300));
    expect(screen.queryByText('focus body')).not.toBeInTheDocument();
    expect(pane('prs body')).not.toHaveClass('bd-section--entering');
  });

  it('drops the old section as soon as the new one has finished entering', async () => {
    render(<SectionView />);
    await act(async () => {});
    await act(() => useUiStore.getState().setActiveSection('prs'));
    endAnimation(pane('prs body') as HTMLElement);
    expect(screen.queryByText('focus body')).not.toBeInTheDocument();
  });

  it('ignores animationend bubbling up from inside the new section', async () => {
    render(<SectionView />);
    await act(async () => {});
    await act(() => useUiStore.getState().setActiveSection('prs'));
    endAnimation(screen.getByText('prs body'));
    expect(screen.getByText('focus body')).toBeInTheDocument();
  });

  it('swaps instantly under reduced motion', async () => {
    document.documentElement.classList.add('reduce-motion');
    render(<SectionView />);
    await act(async () => {});
    await act(() => useUiStore.getState().setActiveSection('prs'));
    expect(screen.queryByText('focus body')).not.toBeInTheDocument();
    expect(pane('prs body')).not.toHaveClass('bd-section--entering');
  });
});
