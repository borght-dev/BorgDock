import { useState } from 'react';
import { Card, TextInput } from '@/components/shared/primitives';
import { DEFAULT_REVIEW_SIGNALS } from '@/services/review-signals';
import type { RepoReviewSignals, RepoSettings } from '@/types/settings';

interface Props {
  repos: RepoSettings[];
  onChange: (index: number, patch: Partial<RepoSettings>) => void;
}

type Kind = keyof RepoReviewSignals;

const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'database', label: 'Database change' },
  { kind: 'contracts', label: 'API contract' },
];

function patternsOf(text: string): string[] | undefined {
  const patterns = text
    .split(',')
    .map((pattern) => pattern.trim())
    .filter(Boolean);
  return patterns.length ? patterns : undefined;
}

/**
 * Which paths make Quick Review's header say "Database change" or "API
 * contract", per repository. Empty keeps the defaults shown as placeholder.
 */
export function RepoReviewSignalsCard({ repos, onChange }: Props) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  if (repos.length === 0) return null;

  const save = (index: number, kind: Kind, text: string) => {
    const repo = repos[index];
    if (!repo) return;
    const next: RepoReviewSignals = { ...repo.reviewSignals, [kind]: patternsOf(text) };
    if (!next[kind]) delete next[kind];
    onChange(index, { reviewSignals: Object.keys(next).length ? next : undefined });
  };

  return (
    <Card variant="default" padding="md">
      <h3 className="mb-1 text-[13px] font-semibold tracking-tight text-[var(--color-text-primary)]">
        Review signals
      </h3>
      <p className="mb-2 text-[11.5px] leading-relaxed text-[var(--color-text-tertiary)]">
        Quick Review marks a pull request that changes these paths. Patterns such as{' '}
        <code>Database/Migrations</code> or <code>*.sql</code>; separate them with commas. Leave a
        field empty for the defaults.
      </p>
      {repos.map((repo, index) => {
        const label = `${repo.owner}/${repo.name}`;
        return (
          <div
            key={label}
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-center gap-x-3 gap-y-1.5 border-b border-[var(--color-subtle-border)] py-2.5 last:border-b-0"
            data-testid={`review-signals-${label}`}
          >
            <div className="col-span-2 text-[12px] font-medium text-[var(--color-text-primary)]">
              {label}
            </div>
            {KINDS.map(({ kind, label: kindLabel }) => {
              const key = `${label}:${kind}`;
              const text = drafts[key] ?? (repo.reviewSignals?.[kind] ?? []).join(', ');
              return (
                <div key={kind} className="contents">
                  <span className="text-[11.5px] text-[var(--color-text-secondary)]">
                    {kindLabel}
                  </span>
                  <TextInput
                    ariaLabel={`${kindLabel} paths for ${label}`}
                    value={text}
                    placeholder={DEFAULT_REVIEW_SIGNALS[kind].join(', ')}
                    mono
                    onChange={(next) => setDrafts((current) => ({ ...current, [key]: next }))}
                    onBlur={() => save(index, kind, text)}
                  />
                </div>
              );
            })}
          </div>
        );
      })}
    </Card>
  );
}
