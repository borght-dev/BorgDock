import type { PullRequest } from '@/types';
import { copyToClipboard } from '@/utils/clipboard';

export function copyBorgDockPrLink({
  repoOwner,
  repoName,
  number,
}: Pick<PullRequest, 'repoOwner' | 'repoName' | 'number'>): Promise<boolean> {
  const owner = encodeURIComponent(repoOwner);
  const repo = encodeURIComponent(repoName);
  return copyToClipboard(`https://borgdock.dev/download/#pr/${owner}/${repo}/${number}`);
}
