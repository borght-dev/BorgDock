import { useEffect, useState } from 'react';
import {
  getReviewThreads,
  replyToReviewThread,
  resolveReviewThread,
  unresolveReviewThread,
} from '@/services/github/reviewThreads';
import { getClientForRepo } from '@/services/github/singleton';
import type { PullRequest, ReviewThread } from '@/types';
import { parseError } from '@/utils/parse-error';

/** No patches: each thread's snippet comes from its first comment's `diffHunk`. */
const NO_PATCHES = new Map<string, string | undefined>();

/**
 * The review threads on a pull request (inline comments with their replies),
 * read once `enabled` and again when the head moves or after Reply, Resolve
 * or Unresolve. Those three act on GitHub right away.
 */
export function usePrReviewThreads(pr: PullRequest, enabled: boolean) {
  const { repoOwner, repoName, number, headSha } = pr;
  const client = getClientForRepo(repoOwner, repoName);
  const requestKey = `${repoOwner}/${repoName}#${number}@${headSha ?? ''}`;
  const [threads, setThreads] = useState<ReviewThread[]>([]);
  const [loadedFor, setLoadedFor] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    void revision;
    let cancelled = false;
    setLoading(true);
    async function load() {
      try {
        if (!client) throw new Error('No GitHub account is connected for this repository.');
        const list = await getReviewThreads(client, repoOwner, repoName, number, NO_PATCHES);
        if (cancelled) return;
        setThreads(list);
        setError('');
      } catch (err) {
        if (!cancelled) setError(parseError(err).message);
      } finally {
        if (!cancelled) {
          setLoadedFor(requestKey);
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [enabled, client, repoOwner, repoName, number, requestKey, revision]);

  const reload = () => setRevision((n) => n + 1);

  function patch(id: string, change: Partial<ReviewThread>) {
    setThreads((list) => list.map((t) => (t.id === id ? { ...t, ...change } : t)));
  }

  async function act(run: () => Promise<void>, undo?: () => void) {
    if (!client) throw new Error('No GitHub account is connected for this repository.');
    try {
      await run();
    } catch (err) {
      undo?.();
      throw err;
    } finally {
      reload();
    }
  }

  const current = loadedFor === requestKey;
  return {
    threads: current ? threads : [],
    error: current ? error : '',
    loading: enabled && (loading || !current),
    reload,
    /** Shown resolved at once; put back when GitHub refuses. */
    resolve: (id: string) => {
      patch(id, { isResolved: true });
      return act(
        () => resolveReviewThread(client!, id),
        () => patch(id, { isResolved: false }),
      );
    },
    unresolve: (id: string) => {
      patch(id, { isResolved: false });
      return act(
        () => unresolveReviewThread(client!, id),
        () => patch(id, { isResolved: true }),
      );
    },
    reply: (id: string, body: string) => act(() => replyToReviewThread(client!, id, body)),
  };
}

export type PrReviewThreads = ReturnType<typeof usePrReviewThreads>;
