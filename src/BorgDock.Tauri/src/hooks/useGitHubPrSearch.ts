import { useEffect, useState } from 'react';
import { type PrSearchPlan, planPrSearch, searchPullRequests } from '@/services/github/search';
import { getClientForRepo } from '@/services/github/singleton';
import { useSettingsStore } from '@/stores/settings-store';
import type { PullRequestWithChecks } from '@/types';

export type GitHubPrSearch =
  | { status: 'idle' }
  | { status: 'searching' }
  | { status: 'done'; prs: PullRequestWithChecks[] }
  | { status: 'error'; error: string };

/** Typing pauses this long before GitHub is asked. */
const DEBOUNCE_MS = 500;
/** A search typed again within this time shows what GitHub said before. */
const KEEP_MS = 2 * 60_000;

const answers = new Map<string, { prs: PullRequestWithChecks[]; at: number }>();

/**
 * The PR list's search sent to GitHub (`services/github/search.ts`) while
 * `enabled`: the list calls it only when nothing it holds matches `text`.
 * One request per pause in typing; the answer for the same text is kept for
 * two minutes.
 */
export function useGitHubPrSearch(text: string, enabled: boolean): GitHubPrSearch {
  const repos = useSettingsStore((s) => s.settings.repos);
  const plan = enabled ? planPrSearch(text) : null;
  const key = plan ? JSON.stringify(plan) : null;
  const [answer, setAnswer] = useState<{ key: string; result: GitHubPrSearch } | null>(null);

  useEffect(() => {
    if (!key) return;
    const kept = answers.get(key);
    if (kept && Date.now() - kept.at < KEEP_MS) {
      setAnswer({ key, result: { status: 'done', prs: kept.prs } });
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const searched: PrSearchPlan = JSON.parse(key);
      const enabledRepos = repos
        .filter((repo) => repo.enabled)
        .map((repo) => ({ owner: repo.owner, name: repo.name }));
      searchPullRequests(searched, enabledRepos, getClientForRepo).then(
        (prs) => {
          answers.set(key, { prs, at: Date.now() });
          if (!cancelled) setAnswer({ key, result: { status: 'done', prs } });
        },
        (error: unknown) => {
          if (cancelled) return;
          const message = error instanceof Error ? error.message : String(error);
          setAnswer({ key, result: { status: 'error', error: message } });
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, repos]);

  if (!key) return { status: 'idle' };
  return answer?.key === key ? answer.result : { status: 'searching' };
}
