import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApproveButton, ciNote, QuickReviewCard } from '../QuickReviewCard';
import { QuickReviewFiles } from '../QuickReviewOverview';
import { makePr, resetSeq } from './helpers';

// Mock react-markdown to render children as plain text
vi.mock('react-markdown', () => ({
  default: ({ children }: { children: string }) => <div data-testid="markdown">{children}</div>,
}));

vi.mock('remark-gfm', () => ({
  default: {},
}));

afterEach(cleanup);

const FILES = [
  'src/services/a.ts',
  'src/services/b.ts',
  'src/components/pr/Row.tsx',
  'README.md',
  'bun.lock',
  'src/generated/changelog.ts',
];

const UNKNOWN = { result: null, loading: false };

function card(
  overrides: Parameters<typeof makePr>[0] = {},
  more: { sidebar?: ReactNode; body?: ReactNode } = {},
) {
  const pr = makePr(overrides);
  return render(
    <QuickReviewCard pr={pr} readiness={UNKNOWN} actions={<button>Act</button>} {...more} />,
  );
}

function files(
  overrides: Parameters<typeof makePr>[0] = {},
  reviewed: string[] = [],
  list: string[] | null = FILES,
) {
  return render(
    <QuickReviewFiles detail={makePr(overrides).pullRequest} files={list} reviewed={reviewed} />,
  );
}

describe('QuickReviewCard', () => {
  beforeEach(() => {
    resetSeq();
  });

  it('renders the title, author, repository and number', () => {
    const { container } = card({
      title: 'Fix critical bug',
      authorLogin: 'johndoe',
      repoOwner: 'acme',
      repoName: 'widget',
      number: 42,
    });
    expect(container.querySelector('[data-pr-title]')?.textContent).toBe('Fix critical bug');
    expect(screen.getByText('johndoe')).toBeInTheDocument();
    expect(screen.getByText('acme/widget')).toBeInTheDocument();
    expect(screen.getByText('#42')).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Pull request #42' })).toBeInTheDocument();
  });

  it('shows the branch in the header', () => {
    card({ headRef: 'feature/login', baseRef: 'develop' });
    expect(screen.getByText('feature/login → develop')).toBeInTheDocument();
  });

  it('keeps its own chips grey: what needs you is in the sidebar list', () => {
    const { container } = card({ body: 'Stacked on #12. Retarget after it merges.' });
    const header = within(container.querySelector<HTMLElement>('.qr-prhead')!);
    expect(header.queryByText('Stacked on #12')).toBeNull();
    expect(header.getByText('Required checks unverified').closest('.bd-pill')).toHaveClass(
      'bd-pill--ghost',
    );
    expect(screen.queryByText(/\d+\/\d+ reviewed/)).toBeNull();
  });

  it('puts the sidebar beside the description', () => {
    card({}, { sidebar: <p>Before you approve</p> });
    expect(
      within(screen.getByRole('complementary', { name: 'Review overview' })).getByText(
        'Before you approve',
      ),
    ).toBeInTheDocument();
  });

  it.each([
    [{ failed: 0, pending: 1, passed: 3, total: 4 }, 'CI still running'],
    [{ failed: 0, pending: 0, passed: 4, total: 4 }, 'Reported checks passing'],
    [{ failed: 0, pending: 0, passed: 0, total: 0 }, 'No checks on this PR'],
    [{ failed: 1, pending: 0, passed: 5, total: 6 }, 'CI is failing, review can wait'],
  ])('CI note for %o is "%s"', (c, note) => {
    const pr = {
      ...makePr(),
      failedCheckNames: Array.from({ length: c.failed }, (_, i) => `f${i}`),
      pendingCheckNames: Array.from({ length: c.pending }, (_, i) => `p${i}`),
      passedCount: c.passed,
      totalCheckCount: c.total,
    };
    expect(ciNote(pr)).toBe(note);
  });

  it('shows the full description without clipped content', () => {
    card({
      body: `## Changes\n\n${'A long line of description. '.repeat(20)}\n\nMore details for reviewers.\n\nAdditional validation.`,
    });
    expect(screen.getByTestId('markdown').textContent).toContain('## Changes');
    expect(screen.getByTestId('markdown')).toHaveTextContent('Additional validation.');
    expect(screen.queryByRole('button', { name: 'Read full description' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Developer proof' })).toBeNull();
  });

  it('says so when there is no description', () => {
    card({ body: '' });
    expect(screen.getByText('No description provided.')).toBeInTheDocument();
  });

  it('replaces the summary and its sidebar with a custom body (the composer)', () => {
    card({}, { body: <p>Composer</p>, sidebar: <p>Before you approve</p> });
    expect(screen.getByText('Composer')).toBeInTheDocument();
    expect(screen.queryByText('Before you approve')).toBeNull();
  });
});

describe('QuickReviewFiles', () => {
  beforeEach(() => {
    resetSeq();
  });

  it('shows the size over the files', () => {
    files({ additions: 100, deletions: 50, changedFiles: 8, commitCount: 1 });
    const region = screen.getByRole('region', { name: 'Files by folder' });
    expect(region.querySelector('h4 .qr-left')).toHaveTextContent('8 files · +100 −50 · 1 commit');
  });

  it('counts files per folder, biggest first, with generated files pooled last', () => {
    files();
    const region = screen.getByRole('region', { name: 'Files by folder' });
    expect([...region.querySelectorAll('summary')].map((item) => item.textContent)).toEqual([
      'src/services2',
      'Repository root1',
      'components/pr1',
      'Generated2',
    ]);
    const generated = region.querySelector('[data-generated]');
    expect(generated).not.toHaveAttribute('open');
    fireEvent.click(region.querySelector('summary')!);
    expect(region.querySelector('button[title="src/services/a.ts"]')).toBeInTheDocument();
  });

  it('says how many files are left to review, excluding generated ones', () => {
    files({}, ['src/services/a.ts', 'bun.lock']);
    expect(screen.getByText('3 of 4 to review, 2 generated')).toBeInTheDocument();
    cleanup();
    files(
      {},
      FILES.filter((f) => !f.includes('generated') && f !== 'bun.lock'),
    );
    expect(screen.getByText('0 of 4 to review, 2 generated')).toBeInTheDocument();
  });

  it('shows a loading line until the files arrive', () => {
    files({}, [], null);
    expect(screen.getByText('Loading changed files…')).toBeInTheDocument();
  });
});

describe('ApproveButton', () => {
  it('stays focusable while blocked, ignores clicks and points at the reason', () => {
    const onApprove = vi.fn();
    render(
      <>
        <ApproveButton
          issue="3 files not reviewed yet"
          busy={false}
          onApprove={onApprove}
          reasonId="why"
        />
        <p id="why">3 files not reviewed yet</p>
      </>,
    );
    const button = screen.getByRole('button', { name: 'Approve' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(onApprove).not.toHaveBeenCalled();
    expect(button).toHaveAccessibleDescription('3 files not reviewed yet');
    // The hover tooltip repeats the reason without being read twice.
    expect(document.querySelector('.qr-tip')).toHaveAttribute('aria-hidden', 'true');
  });

  it('approves when nothing blocks it', () => {
    const onApprove = vi.fn();
    render(<ApproveButton issue={null} busy={false} onApprove={onApprove} />);
    const button = screen.getByRole('button', { name: 'Approve' });
    expect(button).not.toHaveAttribute('aria-disabled');
    fireEvent.click(button);
    expect(onApprove).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.qr-tip')).toBeNull();
  });
});
