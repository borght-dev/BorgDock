import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { useQuickReviewStore } from '@/stores/quick-review-store';
import { getControl } from '../../../.storybook/mocks/control';
import { CONTEXT_FILES, TOTALS_PATH, TOTALS_TEXT } from './__fixtures__/quick-review-context';
import { makePr } from './__tests__/helpers';
import { QuickReviewOverlay } from './QuickReviewOverlay';

const pr = makePr({
  number: 482,
  repoOwner: 'acme',
  repoName: 'shop',
  title: 'Checkout: tell shoppers why a discount code was refused',
  headSha: 'search-head',
  headRef: 'feature/discount-refusals',
  authorLogin: 'mvisser',
  changedFiles: CONTEXT_FILES.length,
  body: 'The API now returns a reason, and the discount field shows a sentence for it.',
});

/** GitHub's answer to the search reading whole files: only the totals have a text here. */
function answerFileTexts(_query: string, variables: Record<string, unknown> = {}) {
  const texts = Object.entries(variables)
    .filter(([name]) => /^f\d+$/.test(name))
    .map(([name, at]) => [
      name,
      String(at).endsWith(`:${TOTALS_PATH}`) ? { text: TOTALS_TEXT, isTruncated: false } : null,
    ]);
  return { repository: Object.fromEntries(texts) };
}

function seed() {
  const { githubResponses } = getControl();
  githubResponses.getPRReviewDetails = { pr: pr.pullRequest, baseSha: 'search-base' };
  githubResponses.getPRFiles = CONTEXT_FILES;
  githubResponses.getReviews = [];
  githubResponses.getAllComments = [];
  githubResponses.graphql = answerFileTexts;
}

const meta: Meta<typeof QuickReviewOverlay> = {
  title: 'Focus/Quick review/Search',
  component: QuickReviewOverlay,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => {
      seed();
      return <Story />;
    },
  ],
  beforeEach: () => {
    for (const preference of ['fullscreen', 'wrap-lines', 'split-diff', 'rendered', 'tree-width'])
      localStorage.removeItem(`borgdock-quick-review-${preference}`);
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

/** Opens the walk, presses `/` and types `query`. */
async function searchFor(canvasElement: HTMLElement, query: string) {
  const canvas = within(canvasElement);
  const start = await canvas.findByRole('button', { name: 'Review files' });
  await waitFor(() => expect(start).toBeEnabled());
  await userEvent.click(start);
  await canvas.findByRole('textbox', { name: 'Search file names and content' });
  await userEvent.keyboard('/');
  await userEvent.keyboard(query);
  await waitFor(() => expect(canvas.queryByText('Reading the files…')).toBeNull());
  return canvas;
}

/** Names and lines that match, with the diff's matches marked. */
export const Results: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await searchFor(canvasElement, 'refusal');
    await canvas.findByText(/results in/);
    await userEvent.keyboard('{Enter}');
    await canvas.findByText(/1 of \d+ results/);
  },
};
export const ResultsLight: Story = { ...Results, globals: { theme: 'light' } };

/** A line the diff leaves out opens in the full file. */
export const LineOutsideTheDiff: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await searchFor(canvasElement, 'FREE_SHIPPING_FROM');
    await userEvent.click((await canvas.findAllByRole('button', { name: /outside the diff/ }))[1]!);
    await waitFor(() =>
      expect(canvasElement.querySelector('tr[data-revealed] mark[data-current]')).not.toBeNull(),
    );
  },
};

export const LineOutsideTheDiffSplit: Story = {
  play: async (context) => {
    await LineOutsideTheDiff.play?.(context);
    await userEvent.click(within(context.canvasElement).getByRole('button', { name: 'Split' }));
  },
};

export const ByFolder: Story = {
  play: async ({ canvasElement }) => {
    await searchFor(canvasElement, 'src/ch');
  },
};

export const NoResults: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await searchFor(canvasElement, 'giftCard');
    await canvas.findByText(/No file name or line has/);
  },
};
