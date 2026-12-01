import { X } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';
import { Card, Field } from '@/components/shared/primitives';
import { accountKey } from '@/services/comment-authors';
import type { CommentAuthorSettings } from '@/types/settings';

interface Props {
  commentAuthors: CommentAuthorSettings | undefined;
  onChange: (next: CommentAuthorSettings) => void;
}

/** GitHub logins typed one by one: Enter, a comma or a space adds one; Backspace takes the last back. */
function AccountList({
  label,
  accounts,
  onChange,
}: {
  label: string;
  accounts: readonly string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');

  function add(text: string) {
    const fresh = text
      .split(/[\s,]+/)
      .map((login) => login.replace(/^@/, '').trim())
      .filter(
        (login, index, all) =>
          login &&
          !accounts.some((a) => accountKey(a) === accountKey(login)) &&
          all.findIndex((other) => accountKey(other) === accountKey(login)) === index,
      );
    if (fresh.length) onChange([...accounts, ...fresh]);
    setDraft('');
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',' || e.key === ' ') {
      e.preventDefault();
      add(draft);
    } else if (e.key === 'Backspace' && !draft && accounts.length) {
      onChange(accounts.slice(0, -1));
    }
  }

  return (
    <div className="flex min-h-[30px] flex-wrap items-center gap-1.5 rounded-[5px] border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-[6px] py-[3px]">
      {accounts.map((login) => (
        <span
          key={login}
          className="inline-flex h-[22px] items-center gap-1 rounded-[4px] bg-[var(--color-surface-hover)] pl-2 pr-0.5 font-mono text-[11.5px] text-[var(--color-text-primary)]"
        >
          {login}
          <button
            type="button"
            aria-label={`Remove ${login}`}
            className="grid size-[18px] place-items-center rounded-[3px] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-active)] hover:text-[var(--color-text-primary)]"
            onClick={() => onChange(accounts.filter((a) => a !== login))}
          >
            <X size={11} strokeWidth={2.25} aria-hidden />
          </button>
        </span>
      ))}
      <input
        type="text"
        aria-label={label}
        value={draft}
        placeholder={accounts.length ? '' : 'Add a GitHub username'}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => add(draft)}
        className="h-[22px] min-w-[140px] flex-1 bg-transparent px-1 font-mono text-[11.5px] text-[var(--color-text-primary)] outline-none placeholder:font-sans placeholder:text-xs placeholder:text-[var(--color-text-faint)]"
      />
    </div>
  );
}

/**
 * CommentAuthorsCard — Settings → Agents → Comment authors: which GitHub
 * accounts Quick Review's Comments tab files under Agents or Bots.
 */
export function CommentAuthorsCard({ commentAuthors, onChange }: Props) {
  const agents = commentAuthors?.agents ?? [];
  const bots = commentAuthors?.bots ?? [];
  return (
    <Card variant="default" padding="md">
      <h3
        id="comment-authors"
        className="mb-1 text-[13px] font-semibold tracking-tight text-[var(--color-text-primary)]"
      >
        Comment authors
      </h3>
      <p className="mb-3 text-[12px] text-[var(--color-text-tertiary)]">
        Quick Review's Comments tab groups comments into Humans, Agents, Bots and GitHub Actions.
        GitHub marks apps such as coderabbitai and claude as bots, but an agent that posts from an
        ordinary account looks like a person. Right-click a comment there to move its author.
      </p>
      <Field
        label="Agent accounts"
        hint="Their comments count as Agents, even an app GitHub marks as a bot."
        anchorId="comment-agent-accounts"
      >
        <AccountList
          label="Agent accounts"
          accounts={agents}
          onChange={(next) => onChange({ agents: next, bots })}
        />
      </Field>
      <Field
        label="Also count as bots"
        hint="Accounts GitHub doesn't mark as apps. github-actions[bot] always counts as GitHub Actions."
        anchorId="comment-bot-accounts"
        dense
      >
        <AccountList
          label="Also count as bots"
          accounts={bots}
          onChange={(next) => onChange({ agents, bots: next })}
        />
      </Field>
    </Card>
  );
}
