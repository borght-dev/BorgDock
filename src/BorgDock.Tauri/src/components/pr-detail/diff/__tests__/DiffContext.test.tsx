import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRenderedFiles } from '@/hooks/useRenderedFile';
import type { DiffFile, DiffViewMode } from '@/types';
import { DiffFileSection } from '../DiffFileSection';

const client = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/services/github/singleton', () => ({ getClientForRepo: () => client }));
vi.mock('@/hooks/useSyntaxHighlight', () => ({ useSyntaxHighlight: () => null }));

/** 60 lines; line 30 changes. */
const LINES = Array.from({ length: 60 }, (_, i) => (i === 29 ? 'new thirty' : `line ${i + 1}`));
const SOURCE = { owner: 'acme', repo: 'shop', path: 'src/cart.ts', ref: 'head' };

function makeFile(overrides: Partial<DiffFile> = {}): DiffFile {
  return {
    filename: 'src/cart.ts',
    status: 'modified',
    additions: 1,
    deletions: 1,
    patch: [
      '@@ -27,7 +27,7 @@ total()',
      ' line 27',
      ' line 28',
      ' line 29',
      '-old thirty',
      '+new thirty',
      ' line 31',
      ' line 32',
      ' line 33',
    ].join('\n'),
    isBinary: false,
    isTruncated: false,
    sha: 'sha',
    ...overrides,
  };
}

function answer(text: string) {
  return { type: 'file', size: text.length, encoding: 'base64', content: btoa(text) };
}

function show(props: Partial<Parameters<typeof DiffFileSection>[0]> = {}) {
  const section = (more: typeof props = {}) => (
    <DiffFileSection
      file={FILE}
      viewMode="unified"
      onCopyPath={vi.fn()}
      source={SOURCE}
      {...props}
      {...more}
    />
  );
  const view = render(section());
  return { ...view, update: (more: typeof props) => view.rerender(section(more)) };
}

const FILE = makeFile();
const gap = (index: number) =>
  screen.getAllByRole('group', { name: 'Hidden unchanged lines' })[index]!;
/** Whether a line with this code is drawn; the word diff cuts a changed line in pieces. */
const onScreen = (code: string) =>
  [...document.querySelectorAll('[data-diff-code], td[data-line-kind]')].some(
    (cell) => cell.textContent?.replace(/^[ +-]/, '') === code,
  );

beforeEach(() => {
  resetRenderedFiles();
  client.get.mockReset();
  client.get.mockResolvedValue(answer(`${LINES.join('\n')}\n`));
});
afterEach(cleanup);

describe('the lines around a change', () => {
  it('reads nothing until the reader asks', () => {
    show();
    expect(client.get).not.toHaveBeenCalled();
    expect(within(gap(0)).getByText('All 26 lines')).toBeInTheDocument();
    expect(within(gap(1)).getByText('Rest of the file')).toBeInTheDocument();
  });

  it.each<DiffViewMode>([
    'unified',
    'split',
  ])('opens 20 lines, then the rest (%s)', async (mode) => {
    show({ viewMode: mode });
    fireEvent.click(within(gap(0)).getByRole('button', { name: /20 lines before/ }));
    await waitFor(() => expect(onScreen('line 7')).toBe(true));
    expect(onScreen('line 6')).toBe(false);
    expect(String(client.get.mock.calls[0]?.[0])).toContain('/contents/src/cart.ts?ref=head');

    fireEvent.click(within(gap(0)).getByText('Show 6 lines'));
    expect(onScreen('line 1')).toBe(true);
    expect(client.get).toHaveBeenCalledTimes(1);
    // Now known from the file: 27 more lines after the change.
    expect(within(gap(0)).getByText('All 27 lines')).toBeInTheDocument();
  });

  it('takes comments on the lines of the diff only', async () => {
    const { container } = show({ onAddComment: vi.fn() });
    const commentable = container.querySelectorAll('[data-diff-comment]').length;
    fireEvent.click(within(gap(1)).getByText('Rest of the file'));
    await waitFor(() => expect(onScreen('line 60')).toBe(true));
    expect(container.querySelectorAll('[data-diff-comment]')).toHaveLength(commentable);
    expect(screen.getByLabelText('Comment on new line 33')).toBeInTheDocument();
    expect(screen.queryByLabelText('Comment on new line 34')).toBeNull();
  });

  it('keeps an open draft while lines come in above it', async () => {
    show({
      onAddComment: vi.fn(),
      renderLineAttachment: (line) =>
        line.content === 'new thirty' ? <textarea aria-label="Draft" /> : null,
    });
    const draft = screen.getByLabelText<HTMLTextAreaElement>('Draft');
    draft.value = 'half a sentence';
    fireEvent.click(within(gap(0)).getByText('All 26 lines'));
    await waitFor(() => expect(onScreen('line 1')).toBe(true));
    expect(screen.getByLabelText('Draft')).toBe(draft);
  });

  it('says why the file cannot be shown, and tries again on the next click', async () => {
    client.get.mockRejectedValueOnce(new Error('Offline'));
    show();
    fireEvent.click(within(gap(0)).getByText('All 26 lines'));
    expect(await screen.findByRole('status')).toHaveTextContent('could not be read. Offline');
    fireEvent.click(within(gap(0)).getByText('All 26 lines'));
    await waitFor(() => expect(onScreen('line 1')).toBe(true));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows no lines of another version of the file', async () => {
    client.get.mockResolvedValue(answer('something\nelse\n'));
    show();
    fireEvent.click(within(gap(0)).getByText('All 26 lines'));
    expect(await screen.findByRole('status')).toHaveTextContent('another version of the file');
    expect(onScreen('something')).toBe(false);
  });
});

describe('the full file', () => {
  it('shows every line with the change in place, and only the diff again after', async () => {
    const { update, container } = show({ header: false, wholeFile: true });
    await waitFor(() => expect(onScreen('line 60')).toBe(true));
    expect(onScreen('line 1')).toBe(true);
    expect(onScreen('old thirty')).toBe(true);
    expect(container.querySelectorAll('[data-line-kind]')).toHaveLength(61);
    expect(container.querySelector('[data-hunk-header]')).toBeNull();

    update({ wholeFile: false });
    await waitFor(() => expect(onScreen('line 1')).toBe(false));
    expect(onScreen('line 29')).toBe(true);
  });

  it('opens hunks that are folded as noise', async () => {
    const folds = new Map([[0, { folded: true, row: <span>Whitespace only</span> }]]);
    const { update } = show({ header: false, hunkFolds: folds });
    expect(screen.getByText('Whitespace only')).toBeInTheDocument();
    expect(onScreen('new thirty')).toBe(false);
    update({ hunkFolds: folds, wholeFile: true });
    await waitFor(() => expect(onScreen('new thirty')).toBe(true));
    expect(screen.queryByText('Whitespace only')).toBeNull();
  });

  it('has a button in the file header', async () => {
    show();
    const button = screen.getByRole('button', { name: 'Full file' });
    fireEvent.click(button);
    await waitFor(() => expect(onScreen('line 60')).toBe(true));
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    await waitFor(() => expect(onScreen('line 60')).toBe(false));
  });

  it('draws no file longer than the limit, and says so', async () => {
    const long = [...LINES, ...Array.from({ length: 6000 }, (_, i) => `more ${i}`)];
    client.get.mockResolvedValue(answer(`${long.join('\n')}\n`));
    show({ header: false, wholeFile: true });
    expect(await screen.findByRole('status')).toHaveTextContent('6,061 lines');
    expect(onScreen('more 0')).toBe(false);
  });

  it('is not offered for a file the diff already shows whole', () => {
    show({ file: makeFile({ status: 'added', patch: '@@ -0,0 +1,2 @@\n+a\n+b' }) });
    expect(screen.queryByRole('button', { name: 'Full file' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Hidden unchanged lines' })).toBeNull();
  });
});
