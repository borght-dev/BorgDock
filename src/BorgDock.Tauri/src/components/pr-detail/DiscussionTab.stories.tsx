import type { Meta, StoryObj } from '@storybook/react-vite';
import type {
  ClaudeReviewComment,
  ReviewThread,
  ReviewThreadComment,
  ReviewThreadSnippetLine,
} from '@/types';
import type { RawReview } from '../../../.storybook/mocks/control';
import { PanelFrame, richDiscussionPr, withPrDetail } from './__fixtures__/pr-detail-data';
import { DiscussionTab } from './DiscussionTab';

const meta: Meta<typeof DiscussionTab> = {
  title: 'PR Detail/DiscussionTab',
  component: DiscussionTab,
  decorators: [
    (Story) => (
      <PanelFrame>
        <Story />
      </PanelFrame>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof DiscussionTab>;

// ── Shared args ────────────────────────────────────────────────

const baseArgs = {
  pr: richDiscussionPr.pullRequest,
  onJumpToFile: () => {},
};

// ── Synthetic fixture helpers ──────────────────────────────────

function makeComment(
  id: string,
  author: string,
  body: string,
  filePath?: string,
): ClaudeReviewComment {
  return {
    id,
    author,
    body,
    filePath,
    severity: 'unknown',
    createdAt: `2026-05-05T10:${id.padStart(2, '0')}:00Z`,
    htmlUrl: `https://github.com/borght-dev/BorgDock/pull/42#issuecomment-${id}`,
  };
}

function makeReview(
  id: number,
  login: string,
  state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED',
  body: string | null,
): RawReview {
  return {
    id,
    state,
    body,
    submitted_at: `2026-05-06T09:${String(id % 60).padStart(2, '0')}:00Z`,
    user: { login },
  };
}

function makeSnippet(anchorText: string): ReviewThreadSnippetLine[] {
  return [
    { lineNumber: 11, marker: ' ', text: '// context above', isAnchor: false },
    { lineNumber: 12, marker: '+', text: anchorText, isAnchor: true },
    { lineNumber: 13, marker: ' ', text: '// context below', isAnchor: false },
  ];
}

function makeThreadComment(id: string, author: string, body: string): ReviewThreadComment {
  return {
    id,
    databaseId: Number(id.replace(/\D/g, '')),
    author,
    authorIsBot: author.endsWith('[bot]') || author.endsWith('-bot'),
    body,
    createdAt: `2026-05-05T11:${String(Number(id.replace(/\D/g, '')) % 60).padStart(2, '0')}:00Z`,
  };
}

function makeThread(
  id: string,
  filePath: string,
  line: number,
  anchorText: string,
  commentBodies: string[],
  isResolved = false,
): ReviewThread {
  return {
    id,
    filePath,
    line,
    isResolved,
    resolvedBy: isResolved ? 'borght-dev' : undefined,
    snippet: makeSnippet(anchorText),
    comments: commentBodies.map((body, i) =>
      makeThreadComment(`${id}-${i + 1}`, i === 0 ? 'reviewer-bot' : 'borght-dev', body),
    ),
  };
}

// ── Stories ────────────────────────────────────────────────────

export const Empty: Story = {
  decorators: [
    withPrDetail(richDiscussionPr, {
      githubResponses: {
        getAllComments: [],
        getReviewThreads: [],
        getReviews: [],
      },
    }),
  ],
  args: baseArgs,
};

function minutesAgo(minutes: number) {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export const MixedThreadsResolvedAndOpen: Story = {
  decorators: [
    withPrDetail(richDiscussionPr, {
      settings: { commentAuthors: { agents: ['atlas'], bots: [] } },
      githubResponses: {
        getAllComments: [
          {
            ...makeComment('1', 'atlas', 'Added a test for exporting an empty selection.'),
            createdAt: minutesAgo(5),
          },
          {
            ...makeComment(
              '2',
              'github-actions[bot]',
              '**Export tests passed** · 24 scenarios covered.',
            ),
            createdAt: minutesAgo(3),
          },
        ],
        getReviewThreads: [
          {
            id: 'thread-10',
            filePath: 'src/export.ts',
            line: 12,
            isResolved: false,
            snippet: [
              {
                lineNumber: 12,
                marker: '+',
                text: 'const rows = selected.map(toRow);',
                isAnchor: true,
              },
            ],
            comments: [
              {
                ...makeThreadComment(
                  '101',
                  'reviewer-bot',
                  'What happens if no rows are selected?',
                ),
                createdAt: minutesAgo(18),
              },
              {
                ...makeThreadComment(
                  '102',
                  'borght-dev',
                  'You still get a file with the column headers.',
                ),
                createdAt: minutesAgo(9),
              },
            ],
          },
          makeThread(
            'thread-11',
            'src/util.ts',
            30,
            '+export function helper() {',
            ['Naming nit: prefer `helperFn` to match the naming convention.', 'Renamed.'],
            true,
          ),
        ],
        getReviews: [
          {
            ...makeReview(
              201,
              'maya',
              'APPROVED',
              'The exported columns match the order on screen.',
            ),
            submitted_at: minutesAgo(1),
          },
        ],
      },
    }),
  ],
  args: baseArgs,
};

export const CodeThreadOnly: Story = {
  decorators: [
    withPrDetail(richDiscussionPr, {
      githubResponses: {
        getAllComments: [],
        getReviewThreads: [
          makeThread(
            'thread-20',
            'src/components/Button.tsx',
            5,
            '+import React from "react";',
            ['This import is redundant with the new JSX transform.'],
            false,
          ),
          makeThread(
            'thread-21',
            'src/hooks/useData.ts',
            99,
            '+}, [dep1, dep2]);',
            ['Missing `dep3` in the dependency array — stale closure risk.'],
            false,
          ),
        ],
        getReviews: [],
      },
    }),
  ],
  args: baseArgs,
};

export const GeneralCommentsOnly: Story = {
  decorators: [
    withPrDetail(richDiscussionPr, {
      githubResponses: {
        getAllComments: [
          makeComment('30', 'koen', 'Thoughts on splitting this into two PRs for easier review?'),
          makeComment(
            '31',
            'reviewer-bot',
            'Alternatively we could keep it as-is if the diff stays under 500 lines.',
          ),
          makeComment('32', 'koen', 'Agreed, keeping it. The changes are cohesive.'),
        ],
        getReviewThreads: [],
        getReviews: [makeReview(301, 'reviewer-bot', 'COMMENTED', null)],
      },
    }),
  ],
  args: baseArgs,
};

export const ComposerActive: Story = {
  decorators: [
    withPrDetail(richDiscussionPr, {
      githubResponses: {
        getAllComments: [makeComment('40', 'borght-dev', 'CI is green. Ready for final approval.')],
        getReviewThreads: [],
        getReviews: [],
      },
    }),
  ],
  args: baseArgs,
  play: async () => {
    const trigger = [...document.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Comment',
    );
    trigger?.click();
  },
};
