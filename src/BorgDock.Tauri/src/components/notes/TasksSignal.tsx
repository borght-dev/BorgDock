import { useMemo } from 'react';
import { RailCard } from '@/components/layout/rail-blocks';
import { Button } from '@/components/shared/primitives';
import { SignalPill } from '@/components/shared/SignalPill';
import { showNote, showSection } from '@/services/navigation';
import { ensureDailyNote } from '@/services/notes/daily';
import { focusTasks } from '@/services/notes/focus-tasks';
import { titleOf } from '@/services/notes/parse';
import { dailyPath } from '@/services/notes/paths';
import { useNotesStore } from '@/stores/notes-store';
import { useSettingsStore } from '@/stores/settings-store';
import { toastError } from '@/stores/toast-store';

async function openToday() {
  try {
    await showNote(await ensureDailyNote());
  } catch (error) {
    toastError("Today's note not opened", error);
  }
}

/**
 * TasksSignal — Focus's pill for today's tasks, once the vault holds notes:
 * the open tasks in today's note and the ones tagged #focus anywhere (the
 * rest stay in Notes → Tasks), and today's note itself. Without such tasks
 * the pill only offers today's note.
 */
export function TasksSignal() {
  const status = useNotesStore((s) => s.status);
  const tasks = useNotesStore((s) => s.index.tasks);
  const dailyNoteFolder = useSettingsStore((s) => s.settings.dailyNoteFolder);
  const todayPath = useNotesStore((s) =>
    dailyPath(new Date(), s.folders, s.texts, dailyNoteFolder),
  );
  const hasToday = useNotesStore((s) => s.texts[todayPath] !== undefined);
  const hasNotes = useNotesStore((s) => Object.keys(s.texts).length > 0);
  const shown = useMemo(() => focusTasks(tasks, todayPath), [tasks, todayPath]);
  // Someone who doesn't keep notes never sees the pill; the rail has the section.
  if (status !== 'ready' || !hasNotes) return null;

  const label =
    shown.length > 0
      ? `${shown.length} ${shown.length === 1 ? 'task' : 'tasks'} for today`
      : "Today's note";

  return (
    <SignalPill
      label={label}
      tone="neutral"
      card={(close) => (
        <RailCard
          title={label}
          footer={<span>A task shows here when it's in today's note or tagged #focus.</span>}
        >
          {shown.map((task) => (
            <button
              key={`${task.path}:${task.line}`}
              type="button"
              className="bd-tasks-signal__task"
              onClick={() => {
                close();
                void showNote(task.path);
              }}
            >
              <span className="bd-tasks-signal__box" aria-hidden="true" />
              <span className="bd-tasks-signal__text">{task.text}</span>
              <span className="bd-tasks-signal__note">
                {task.path === todayPath ? "Today's note" : titleOf(task.path)}
              </span>
            </button>
          ))}
          <span className="bd-machines__actions">
            <Button
              variant={shown.length > 0 ? 'secondary' : 'primary'}
              size="sm"
              onClick={() => {
                close();
                void openToday();
              }}
            >
              {hasToday ? "Open today's note" : "Start today's note"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                close();
                useNotesStore.getState().setView('tasks');
                void showSection('notes');
              }}
            >
              All tasks
            </Button>
          </span>
        </RailCard>
      )}
    >
      {shown.length > 0 ? (
        <>
          <b>{shown.length}</b> {shown.length === 1 ? 'task' : 'tasks'} for today
        </>
      ) : (
        label
      )}
    </SignalPill>
  );
}
