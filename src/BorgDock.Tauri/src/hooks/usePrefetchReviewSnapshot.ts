import { useEffect } from 'react';
import { backgroundDownloadsAllowed } from '@/services/background-downloads';
import { getClientForRepo } from '@/services/github/singleton';
import { loadCachedReviewSnapshot } from '@/services/quick-review';
import { ensureReviewGuide } from '@/stores/review-guide-store';
import type { PullRequest } from '@/types';

/**
 * Loads a PR's files before its review opens. With `guide`, its review guide
 * is written ahead too: the agent needs half a minute, and the PR before it
 * takes longer than that to read.
 */
export function usePrefetchReviewSnapshot(
  pr: PullRequest | undefined,
  { guide = false }: { guide?: boolean } = {},
) {
  const client = pr ? getClientForRepo(pr.repoOwner, pr.repoName) : null;
  useEffect(() => {
    if (!client || !pr || pr.state.toLowerCase() !== 'open') return;
    let current = true;
    // Opening the review retries a failed preload and displays any error.
    void backgroundDownloadsAllowed()
      .then((allowed) => (allowed && current ? loadCachedReviewSnapshot(client, pr) : null))
      .then(async (snapshot) => {
        if (!snapshot || !guide || !current) return;
        const allowed = await backgroundDownloadsAllowed();
        if (allowed && current) await ensureReviewGuide(snapshot);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [client, pr, guide]);
}
