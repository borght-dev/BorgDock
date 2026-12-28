import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import type { PlanFormat } from '@/generated/commands';
import { getControl } from '../../../.storybook/mocks/control';
import { DISCOUNT_PLAN, PLAN_HTML, PLAN_MARKDOWN, REFUND_PLAN } from './__fixtures__/discount-plan';
import { PlanReader } from './PlanReader';

type Answer = (format: PlanFormat) => unknown;

const asWritten: Answer = (format) => ({
  text: format === 'md' ? PLAN_MARKDOWN : PLAN_HTML,
  ageSeconds: 0,
});

function answering(answer: Answer): Decorator {
  return (Story) => {
    getControl().invokeResponses.plan_read = (args: unknown) =>
      answer((args as { format: PlanFormat }).format);
    return <Story />;
  };
}

const meta: Meta<typeof PlanReader> = {
  title: 'Plan/PlanReader',
  component: PlanReader,
  parameters: { layout: 'fullscreen' },
  args: { plans: [DISCOUNT_PLAN], onPopOut: () => undefined },
  render: (args) => (
    <div style={{ display: 'flex', width: 'min(520px, 100vw)', height: '100vh' }}>
      <PlanReader {...args} />
    </div>
  ),
  beforeEach: () => localStorage.removeItem('borgdock-plan-format'),
};
export default meta;
type Story = StoryObj<typeof PlanReader>;

export const Markdown: Story = { decorators: [answering(asWritten)] };
export const MarkdownLight: Story = { ...Markdown, globals: { theme: 'light' } };

/** The plan's own page, scaled to the panel. */
export const Page: Story = {
  ...Markdown,
  beforeEach: () => localStorage.setItem('borgdock-plan-format', 'html'),
};

/** More than one plan in the description: a list picks between them. */
export const SeveralPlans: Story = { ...Markdown, args: { plans: [DISCOUNT_PLAN, REFUND_PLAN] } };

export const Loading: Story = {
  decorators: [answering(() => new Promise(() => undefined))],
};

function refusing(kind: string, message: string): Story {
  return {
    decorators: [
      answering(() => {
        throw { kind, message };
      }),
    ],
  };
}

export const SignedOut: Story = refusing('signedOut', 'No signed-in account.');
export const SignedOutLight: Story = { ...SignedOut, globals: { theme: 'light' } };
export const NotInstalled: Story = refusing('notInstalled', 'No vera command.');
export const OtherServer: Story = refusing(
  'otherHub',
  'This link is not on the plan server you are signed in to.',
);
