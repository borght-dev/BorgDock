import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { openUrl } from '@tauri-apps/plugin-opener';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanLink } from '@/services/plans/links';
import { readPlan } from '@/services/plans/read';
import { PlanReader } from '../PlanReader';

vi.mock('@/services/plans/read', async (original) => ({
  ...(await original<typeof import('@/services/plans/read')>()),
  readPlan: vi.fn(),
}));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({
  writeText: vi.fn().mockResolvedValue(undefined),
}));

function link(slug: string, title: string): PlanLink {
  return {
    plan: { origin: 'https://plans.example.com', slug, version: null },
    title,
    url: `https://plans.example.com/plan-documents/${slug}`,
  };
}
const DISCOUNTS = link('discounts', 'Discount codes');
const REFUNDS = link('refunds', 'Refunds');

const read = vi.mocked(readPlan);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  read.mockImplementation(async (plan, format) => ({
    text: format === 'md' ? `# Plan ${plan.slug}` : `<h1>Page ${plan.slug}</h1>`,
    ageSeconds: 0,
  }));
  URL.createObjectURL = vi.fn(() => 'blob:plan');
  URL.revokeObjectURL = vi.fn();
  // jsdom lays nothing out; the frame waits for a pane with a width.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 500,
    height: 600,
  } as DOMRect);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PlanReader', () => {
  it('shows the Markdown first and the page on HTML, and remembers the choice', async () => {
    const { unmount } = render(<PlanReader plans={[DISCOUNTS]} />);
    expect(await screen.findByRole('heading', { name: 'Plan discounts' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'HTML' }));
    const page = await screen.findByTitle('Plan: Discount codes');
    expect(page).toHaveAttribute('src', 'blob:plan');
    expect(page).toHaveAttribute('sandbox', 'allow-scripts');
    unmount();

    render(<PlanReader plans={[DISCOUNTS]} />);
    expect(await screen.findByTitle('Plan: Discount codes')).toBeInTheDocument();
  });

  it('says it is getting the plan, then what is in the way, and tries again', async () => {
    read.mockRejectedValueOnce({ kind: 'signedOut', message: 'No signed-in account.' });
    render(<PlanReader plans={[DISCOUNTS]} />);
    expect(screen.getByRole('status')).toHaveTextContent('Getting the plan');
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign in to read this plan');
    expect(screen.getByText('vera login')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy command' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('vera login'));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Plan discounts' })).toBeInTheDocument();
  });

  it.each([
    ['notInstalled', 'Vera is not on this computer'],
    ['otherHub', 'This plan is on another server'],
    ['notFound', 'This plan is not there'],
    ['failed', 'The plan could not be read'],
  ])('explains %s and still opens the browser', async (kind, title) => {
    read.mockRejectedValue({ kind, message: 'Why it failed.' });
    render(<PlanReader plans={[DISCOUNTS]} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(title);
    expect(alert).not.toHaveTextContent('vera login');
    fireEvent.click(screen.getAllByRole('button', { name: 'Open in browser' }).at(-1)!);
    expect(openUrl).toHaveBeenCalledWith(DISCOUNTS.url);
  });

  it('shows a plan read before at once and replaces it when the hub has a newer one', async () => {
    read.mockImplementation(async (_plan, _format, fresh) =>
      fresh
        ? { text: '# Second draft', ageSeconds: 0 }
        : { text: '# First draft', ageSeconds: 300 },
    );
    render(<PlanReader plans={[DISCOUNTS]} />);
    expect(await screen.findByRole('heading', { name: 'Second draft' })).toBeInTheDocument();
    expect(read.mock.calls.map((call) => call[2])).toEqual([false, true]);
  });

  it('keeps the plan on screen when the hub cannot be asked again', async () => {
    read.mockImplementation(async (_plan, _format, fresh) => {
      if (fresh) throw { kind: 'signedOut', message: 'Expired.' };
      return { text: '# First draft', ageSeconds: 300 };
    });
    render(<PlanReader plans={[DISCOUNTS]} />);
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('heading', { name: 'First draft' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not ask again for a plan read just now', async () => {
    render(<PlanReader plans={[DISCOUNTS]} />);
    await screen.findByRole('heading', { name: 'Plan discounts' });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('picks between several plans and pops out the one on screen', async () => {
    const onPopOut = vi.fn();
    render(<PlanReader plans={[DISCOUNTS, REFUNDS]} onPopOut={onPopOut} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Plan' }), { target: { value: '1' } });
    expect(await screen.findByRole('heading', { name: 'Plan refunds' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pop out' }));
    expect(onPopOut).toHaveBeenCalledWith(REFUNDS);
  });

  it('has no pop-out button and no list in a window of its own', async () => {
    render(<PlanReader plans={[DISCOUNTS]} />);
    await screen.findByRole('heading', { name: 'Plan discounts' });
    expect(screen.queryByRole('button', { name: 'Pop out' })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('returns to where the plan was read', async () => {
    const plan = link('scrolled', 'Scrolled');
    const { container, unmount } = render(<PlanReader plans={[plan]} />);
    await screen.findByRole('heading', { name: 'Plan scrolled' });
    const box = () => document.querySelector<HTMLElement>('.bd-plan__scroll')!;
    box().scrollTop = 240;
    fireEvent.scroll(box());
    expect(container).toBeInTheDocument();
    unmount();
    render(<PlanReader plans={[plan]} />);
    await screen.findByRole('heading', { name: 'Plan scrolled' });
    expect(box().scrollTop).toBe(240);
  });
});
