import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { CommentAuthorSettings } from '@/types/settings';
import { CommentAuthorsCard } from './CommentAuthorsCard';

function Editable({ initial }: { initial: CommentAuthorSettings }) {
  const [commentAuthors, setCommentAuthors] = useState(initial);
  return (
    <div style={{ maxWidth: 640, padding: 24 }}>
      <CommentAuthorsCard commentAuthors={commentAuthors} onChange={setCommentAuthors} />
    </div>
  );
}

const meta: Meta<typeof Editable> = {
  title: 'Settings/CommentAuthorsCard',
  component: Editable,
};
export default meta;
type Story = StoryObj<typeof Editable>;

/** An agent that posts from an ordinary account, and a release script GitHub doesn't mark. */
export const WithAccounts: Story = {
  args: { initial: { agents: ['vera_acme'], bots: ['release-acme'] } },
};

/** Nothing listed yet: GitHub's own marks decide. */
export const Empty: Story = {
  args: { initial: { agents: [], bots: [] } },
};
