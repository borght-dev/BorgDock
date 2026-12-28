import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { utf8ToBase64 } from '@/services/file-preview';
import { useQuickReviewStore } from '@/stores/quick-review-store';
import { getControl } from '../../../.storybook/mocks/control';
import { CONTEXT_FILES, TOTALS_PATH, TOTALS_TEXT } from './__fixtures__/quick-review-context';
import { makePr } from './__tests__/helpers';
import { QuickReviewOverlay } from './QuickReviewOverlay';

const BASE_SHA = 'context-base';
const pr = makePr({
  number: 482,
  repoOwner: 'acme',
  repoName: 'shop',
  title: 'Checkout: tell shoppers why a discount code was refused',
  headSha: 'context-head',
  headRef: 'feature/discount-refusals',
  authorLogin: 'mvisser',
  changedFiles: CONTEXT_FILES.length,
  body: 'The API now returns a reason, and the discount field shows a sentence for it.',
});

function seed() {
  const control = getControl();
  control.githubResponses.getPRReviewDetails = { pr: pr.pullRequest, baseSha: BASE_SHA };
  control.githubResponses.getPRFiles = CONTEXT_FILES;
  control.githubResponses.getReviews = [];
  control.githubResponses.getAllComments = [];
  control.githubResponses.getRepositoryObject = (path) => {
    if (path.includes('/compare/')) return { merge_base_commit: { sha: BASE_SHA } };
    if (path.includes(`/contents/${TOTALS_PATH}`))
      return {
        type: 'file',
        size: TOTALS_TEXT.length,
        encoding: 'base64',
        content: utf8ToBase64(TOTALS_TEXT),
      };
    throw new Error(`No fixture for ${path}`);
  };
}

const meta: Meta<typeof QuickReviewOverlay> = {
  title: 'Focus/Quick review/File context',
  component: QuickReviewOverlay,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => {
      seed();
      return <Story />;
    },
  ],
  beforeEach: () => {
    for (const preference of ['fullscreen', 'wrap-lines', 'split-diff', 'rendered'])
      localStorage.removeItem(`borgdock-quick-review-${preference}`);
    // The code is the subject: the context panel folds to its rail.
    localStorage.setItem('borgdock-quick-review-context-open', 'false');
    localStorage.setItem('borgdock-quick-review-order', 'folders');
    seed();
    useQuickReviewStore.setState({ documents: {}, activity: {} });
    useQuickReviewStore.getState().startSinglePr(pr);
    return () => {
      useQuickReviewStore.getState().endSession();
    };
  },
};
export default meta;
type Story = StoryObj<typeof QuickReviewOverlay>;

/** Opens the walk on the changed file once the files have loaded. */
async function openTotals(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const start = await canvas.findByRole('button', { name: 'Review files' });
  await waitFor(() => expect(start).toBeEnabled());
  await userEvent.click(start);
  const inTree = () => canvasElement.querySelector<HTMLElement>(`.qr-file[title="${TOTALS_PATH}"]`);
  await waitFor(() => expect(inTree()).not.toBeNull());
  await userEvent.click(inTree()!);
  await canvas.findAllByRole('group', { name: 'Hidden unchanged lines' });
  return canvas;
}

const showFullFile: Story['play'] = async ({ canvasElement }) => {
  const canvas = await openTotals(canvasElement);
  await userEvent.click(canvas.getByRole('button', { name: 'Full file' }));
  await waitFor(() =>
    expect(canvas.queryByRole('group', { name: 'Hidden unchanged lines' })).toBeNull(),
  );
};

/** The diff as GitHub sends it: a grey bar says how many lines are hidden and opens them. */
export const DiffWithHiddenLines: Story = {
  play: async ({ canvasElement }) => {
    await openTotals(canvasElement);
  },
};
export const DiffWithHiddenLinesLight: Story = {
  ...DiffWithHiddenLines,
  globals: { theme: 'light' },
};

/** 20 lines opened above the first change; the bar still says what is left. */
export const SomeLinesOpened: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await openTotals(canvasElement);
    await userEvent.click(
      canvas.getAllByRole('button', { name: 'Show 20 lines before the code below' })[0]!,
    );
    await waitFor(() => expect(canvasElement.querySelectorAll('[data-revealed]')).toHaveLength(20));
  },
};

/** The whole file with the change in place: Full file in the header, or `F`. */
export const FullFile: Story = { play: showFullFile };
export const FullFileLight: Story = { ...FullFile, globals: { theme: 'light' } };

export const FullFileSplit: Story = {
  play: async (context) => {
    await showFullFile(context);
    await userEvent.click(within(context.canvasElement).getByRole('button', { name: 'Split' }));
  },
};
