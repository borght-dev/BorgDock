import type { CommentAuthorSettings } from '@/types/settings';

/**
 * Who wrote a PR comment, for Quick Review's Comments filter. GitHub marks
 * app accounts (`coderabbitai[bot]`) but not an agent that posts from an
 * ordinary user account, so Settings keeps the agents (and bots GitHub
 * doesn't mark). Pure.
 */
export type AuthorKind = 'human' | 'agent' | 'bot' | 'actions';

/** In the order the filter chips show them. */
export const AUTHOR_KINDS: readonly AuthorKind[] = ['human', 'agent', 'bot', 'actions'];

export const AUTHOR_KIND_LABEL: Record<AuthorKind, string> = {
  human: 'Humans',
  agent: 'Agents',
  bot: 'Bots',
  actions: 'GitHub Actions',
};

const ACTIONS_LOGIN = 'github-actions';

/** A login as the lists compare it: lower case, without GitHub's `[bot]` suffix. */
export function accountKey(login: string): string {
  return login
    .trim()
    .toLowerCase()
    .replace(/\[bot\]$/, '');
}

function isAppAccount(login: string): boolean {
  const lower = login.trim().toLowerCase();
  return lower.endsWith('[bot]') || lower.endsWith('-bot');
}

function listed(list: readonly string[] | undefined, key: string): boolean {
  return (list ?? []).some((login) => accountKey(login) === key);
}

/**
 * The lists win over GitHub's marks, so an app account can be moved to
 * Agents. Then `github-actions`, then any other app account, then a person.
 */
export function authorKindOf(login: string, settings?: CommentAuthorSettings): AuthorKind {
  const key = accountKey(login);
  if (!key) return 'human';
  if (listed(settings?.agents, key)) return 'agent';
  if (listed(settings?.bots, key)) return 'bot';
  if (key === ACTIONS_LOGIN) return 'actions';
  if (isAppAccount(login)) return 'bot';
  return 'human';
}

/** The kinds a login can be moved to: an app account is never a person. */
export function movableKinds(login: string): AuthorKind[] {
  if (accountKey(login) === ACTIONS_LOGIN) return [];
  return isAppAccount(login) ? ['agent', 'bot'] : ['human', 'agent', 'bot'];
}

/** The lists with `login` moved to `kind`; Humans takes it off both. */
export function moveAccount(
  settings: CommentAuthorSettings | undefined,
  login: string,
  kind: AuthorKind,
): CommentAuthorSettings {
  const key = accountKey(login);
  const without = (list: readonly string[] | undefined) =>
    (list ?? []).filter((entry) => accountKey(entry) !== key);
  const agents = without(settings?.agents);
  const bots = without(settings?.bots);
  // An app account is a bot without being listed.
  if (kind === 'agent') agents.push(login);
  if (kind === 'bot' && !isAppAccount(login)) bots.push(login);
  return { agents, bots };
}
