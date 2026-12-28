import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { PLAN_BODY, PLAN_HTML, PLAN_MARKDOWN } from '@/components/plan/__fixtures__/discount-plan';
import type { PlanFormat } from '@/generated/commands';
import { utf8ToBase64 } from '@/services/file-preview';
import { useQuickReviewStore } from '@/stores/quick-review-store';
import { getControl } from '../../../.storybook/mocks/control';
import { CONTEXT_FILES, TOTALS_PATH, TOTALS_TEXT } from './__fixtures__/quick-review-context';
import { makePr } from './__tests__/helpers';
import { QuickReviewOverlay } from './QuickReviewOverlay';

const BASE_SHA = 'context-base';
const pr = makePr({
  number: 483,
  repoOwner: 'acme',
  repoName: 'shop',
  title: 'Checkout: tell shoppers why a discount code was refused',
  headSha: 'context-head',
  headRef: 'feature/discount-refusals',
  authorLogin: 'mvisser',
  changedFiles: CONTEXT_FILES.length,
  body: PLAN_BODY,
});

function seed() {
  const control = getControl();
  control.githubResponses.getPRReviewDetails = { pr: pr.pullRequest, baseSha: BASE_SHA };
  control.githubResponses.getPRFiles = CONTEXT_FILES;
  control.githubResponses.getReviews = [];
  control.githubResponses.getAllComments = [];
  control.invokeResponses.plan_read = (args: unknown) => ({
    text: (args as { format: PlanFormat }).format === 'md' ? PLAN_MARKDOWN : PLAN_HTML,
    ageSeconds: 0,
  });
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
  title: 'Focus/Quick review/Plan',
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
    for (const key of ['borgdock-plan-format', 'borgdock-quick-review-side-width'])
      localStorage.removeItem(key);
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

/** Opens the walk on the changed file, then the plan with the header's chip. */
async function openPlan(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const start = await canvas.findByRole('button', { name: 'Review files' });
  await waitFor(() => expect(start).toBeEnabled());
  await userEvent.click(start);
  const inTree = () => canvasElement.querySelector<HTMLElement>(`.qr-file[title="${TOTALS_PATH}"]`);
  await waitFor(() => expect(inTree()).not.toBeNull());
  await userEvent.click(inTree()!);
  const walk = within(canvas.getByRole('region', { name: 'File walk' }));
  await userEvent.click(walk.getAllByRole('button', { name: 'Plan' })[0]!);
  await walk.findByRole('region', { name: /^Plan: / });
  await walk.findByRole('heading', { name: 'Decisions' });
  return walk;
}

/** Key 5, or the Plan chip: the plan sits in the context panel, the diff beside it. */
export const BesideTheDiff: Story = {
  play: async ({ canvasElement }) => {
    await openPlan(canvasElement);
  },
};
export const BesideTheDiffLight: Story = { ...BesideTheDiff, globals: { theme: 'light' } };

/** Expand gives the plan the diff's space; "Show the diff", Escape or the next file goes back. */
export const Expanded: Story = {
  play: async ({ canvasElement }) => {
    const walk = await openPlan(canvasElement);
    await userEvent.click(walk.getByRole('button', { name: 'Expand' }));
  },
};

export const PageBesideTheDiff: Story = {
  play: async ({ canvasElement }) => {
    const walk = await openPlan(canvasElement);
    await userEvent.click(walk.getByRole('button', { name: 'HTML' }));
    await walk.findByTitle(/^Plan: /);
  },
};
