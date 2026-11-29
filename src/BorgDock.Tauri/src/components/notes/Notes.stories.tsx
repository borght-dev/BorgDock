import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { userEvent, waitFor, within } from 'storybook/test';
import {
  LAUNCH_BRANCHES,
  LAUNCH_CATALOGUE,
  makeDispatchScene,
} from '@/components/dispatch/__fixtures__/dispatch-data';
import { MainWindow } from '@/components/layout/MainWindow';
import { ViewStack } from '@/components/layout/ViewStack';
import { makePr } from '@/components/pr-detail/__fixtures__/pr-detail-data';
import { rememberCaptureContext } from '@/services/notes/capture';
import { useDispatchStore } from '@/stores/dispatch-store';
import { usePrStore } from '@/stores/pr-store';
import { useSettingsStore } from '@/stores/settings-store';
import { type ActiveSection, useUiStore } from '@/stores/ui-store';
import { getControl } from '../../../.storybook/mocks/control';
import { collectionNotes, seedCanvas } from './__fixtures__/notes-collections';
import { type NotesScene, seedNotes } from './__fixtures__/notes-data';
import { NoteCaptureApp } from './NoteCaptureApp';
import { NoteThreadSheet } from './NoteThreadSheet';

interface HarnessProps extends NotesScene {
  /** Show another section, with the notes loaded behind it. */
  section?: ActiveSection;
  /** Open PR 3712's detail on its Notes tab. */
  prNotes?: boolean;
  /** Open the start-a-thread sheet over the note. */
  threadSheet?: boolean;
}

function Harness({ section = 'notes', prNotes, threadSheet, ...scene }: HarnessProps) {
  useState(() => {
    getControl().invokeResponses.t3_catalogue = LAUNCH_CATALOGUE;
    getControl().invokeResponses.t3_list_branches = LAUNCH_BRANCHES;
    if (prNotes) {
      const pr = makePr({
        pullRequest: {
          repoOwner: 'acme',
          repoName: 'shop',
          number: 3712,
          headRef: 'fix/60102-csv-last-column',
          htmlUrl: 'https://github.com/acme/shop/pull/3712',
          title: 'Fix the missing last column in CSV exports',
          authorLogin: 'mira',
          body: 'Preserve the trailing delimiter when the final cell is empty.',
        },
        overallStatus: 'green',
        passedCount: 24,
        totalCheckCount: 24,
        pendingCheckNames: [],
      });
      usePrStore.getState().setPullRequests([pr]);
      useSettingsStore.setState(({ settings }) => ({
        settings: {
          ...settings,
          repos: [
            {
              owner: 'acme',
              name: 'shop',
              enabled: true,
              worktreeBasePath: '',
              worktreeSubfolder: '',
            },
          ],
        },
      }));
    }
    if (scene.view === 'canvas') seedCanvas();
    seedNotes(
      scene,
      scene.view === 'library' || scene.view === 'canvas' ? collectionNotes : undefined,
    );
    if (threadSheet) {
      const dispatch = makeDispatchScene();
      useDispatchStore.setState({
        threads: dispatch.threads,
        projects: dispatch.projects,
        hosts: dispatch.hosts,
      });
    }
    useUiStore.setState({
      activeSection: prNotes ? 'prs' : section,
      viewStack: prNotes
        ? [
            { kind: 'list' },
            { kind: 'pr-detail', owner: 'acme', repo: 'shop', number: 3712, initialTab: 'notes' },
          ]
        : [{ kind: 'list' }],
    });
    return null;
  });
  return (
    <>
      <MainWindow>
        <ViewStack />
      </MainWindow>
      {threadSheet && (
        <NoteThreadSheet
          path="Projects/CSV export drops the last column.md"
          text="Ask QA to export a report with an empty last column, then check the Excel path."
          onClose={() => {}}
        />
      )}
    </>
  );
}

const meta: Meta<typeof Harness> = {
  title: 'Notes/Notes',
  component: Harness,
  parameters: { layout: 'fullscreen' },
};
export default meta;

type Story = StoryObj<typeof Harness>;

/** A note in live preview: chips with the live state of the PR, item and thread it names. */
export const Section: Story = { args: {} };

/** The same in the light theme. */
export const SectionLight: Story = { args: {}, globals: { theme: 'light' } };

/** Today's note: yesterday's activity written in, and what was captured with Ctrl+F8. */
export const DailyNote: Story = { args: { open: 'today' } };

/** Every open task across the vault, ticked from one list. */
export const Tasks: Story = { args: { view: 'tasks' } };

export const Library: Story = {
  args: { view: 'library' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Filter' }));
    await userEvent.selectOptions(canvas.getByLabelText('Filter property'), 'project');
    await userEvent.type(canvas.getByLabelText('Filter value'), 'Exports');
    await userEvent.click(canvas.getByRole('heading', { name: 'Library' }));
  },
};

export const Canvas: Story = { args: { view: 'canvas' } };

/** A decision written down as a note. */
export const DecisionNote: Story = { args: { open: 'decision' } };

/** The file changed in Obsidian while this note held an unsaved edit: nothing was overwritten. */
export const Conflict: Story = { args: { conflict: true } };

/** A new vault. */
export const Empty: Story = { args: { empty: true } };

/** Ctrl+O: open a note by title. */
export const QuickSwitcher: Story = {
  args: {},
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const open = await waitFor(() => canvas.getByRole('button', { name: /Open or search/ }), {
      timeout: 15_000,
    });
    await userEvent.click(open);
    await userEvent.keyboard('exp');
  },
};

/** A pull request's Notes tab: every note that mentions it. */
export const PullRequestNotes: Story = {
  args: { prNotes: true },
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByRole('button', { name: /CSV export drops the last column/ });
  },
};

/** Focus: today's note and the open tasks. */
export const FocusCard: Story = { args: { section: 'focus', open: null } };

/** Start a T3 thread from a note. */
export const StartThread: Story = { args: { threadSheet: true } };

function CaptureHarness() {
  useState(() => {
    seedNotes({});
    rememberCaptureContext({
      kind: 'pr',
      owner: 'acme',
      repo: 'shop',
      number: 3712,
      title: 'fix: CSV export keeps the last column',
    });
    return null;
  });
  return (
    <div style={{ width: 560, height: 230 }}>
      <NoteCaptureApp />
    </div>
  );
}

/** The quick note window (Ctrl+F8 from anywhere), linked to the PR you had open. */
export const QuickNote: StoryObj = {
  render: () => <CaptureHarness />,
  play: async () => {
    await userEvent.keyboard('Empty trailing cells also break the PDF renderer?');
  },
};
