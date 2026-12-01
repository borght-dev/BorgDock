import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
  showDispatchItem: vi.fn(),
  dispatchActions: { openInAdo: vi.fn() },
}));
const navigation = vi.hoisted(() => ({ showSection: vi.fn() }));

vi.mock('@/services/dispatch/actions', () => actions);
vi.mock('@/services/navigation', () => navigation);

import { WALK_ORDER } from '@/services/dispatch/walk';
import { useDispatchStore } from '@/stores/dispatch-store';
import { makeDispatchScene } from '../__fixtures__/dispatch-data';
import { DispatchBand } from '../DispatchBand';

function tile(state: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`.bd-dp-tile[data-state="${state}"]`);
  if (!el) throw new Error(`no tile for ${state}`);
  return el;
}

describe('DispatchBand', () => {
  beforeEach(() => {
    actions.showDispatchItem.mockReset();
    actions.dispatchActions.openInAdo.mockReset();
    navigation.showSection.mockReset();
  });

  it('renders nothing until Dispatch has items', () => {
    useDispatchStore.setState({ overview: null });
    const { container } = render(<DispatchBand />);
    expect(container).toBeEmptyDOMElement();
  });

  it('sums up the work and draws a tile per state, the walk first', () => {
    useDispatchStore.setState({ overview: makeDispatchScene().overview });
    render(<DispatchBand />);

    expect(document.querySelector('.bd-dp-band__summary')?.textContent).toMatch(
      /^\d+ need you · \d+ can move · \d+ agents? working$/,
    );
    const states = [...document.querySelectorAll<HTMLElement>('.bd-dp-tile')].map(
      (t) => t.dataset.state,
    );
    expect(states.slice(0, WALK_ORDER.length)).toEqual(WALK_ORDER);
    expect(tile('Needs Human').querySelector('.bd-dp-tile__sub')).toHaveTextContent(
      /^\d+ need you$/,
    );
    expect(tile('Needs Human')).not.toHaveAttribute('data-calm');
  });

  it("opens a state's items in a card, with the newest word and the row's action", () => {
    useDispatchStore.setState({ overview: makeDispatchScene().overview });
    render(<DispatchBand />);

    fireEvent.click(tile('Needs Human'));
    const card = screen.getByRole('dialog', { name: /^Needs Human: / });
    expect(
      within(card).getByText(/^Vera · plan: I need your decision on two classes/),
    ).toBeInTheDocument();

    fireEvent.click(within(card).getAllByRole('button', { name: 'Answer in ADO' })[0]!);
    expect(actions.dispatchActions.openInAdo).toHaveBeenCalledTimes(1);
    // Acting closes the card.
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the picked item in Dispatch', () => {
    useDispatchStore.setState({ overview: makeDispatchScene().overview });
    render(<DispatchBand />);

    fireEvent.click(tile('Development In Progress'));
    fireEvent.click(screen.getByRole('button', { name: /Order list loses its scroll position/ }));
    expect(actions.showDispatchItem).toHaveBeenCalledWith(60214);

    fireEvent.click(screen.getByRole('button', { name: 'Open Dispatch' }));
    expect(navigation.showSection).toHaveBeenCalledWith('dispatch');
  });

  it('Ctrl+click on a tile goes to Dispatch without opening the card', () => {
    useDispatchStore.setState({ overview: makeDispatchScene().overview });
    render(<DispatchBand />);

    fireEvent.click(tile('Needs Human'), { ctrlKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(actions.showDispatchItem).toHaveBeenCalledTimes(1);
  });
});
