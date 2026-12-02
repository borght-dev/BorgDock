// .storybook/mocks/services-github-singleton.ts
//
// Drop-in replacement for @/services/github/singleton. FilesTab (and other
// tab components) guard their fetch calls with `if (!client) return;` or
// `if (!client) throw`. Because the mock functions for getPRFiles etc. ignore
// the client argument entirely, we just need getClient() to return a non-null
// sentinel so those guards pass.

import { getControl } from './control';

const DUMMY_CLIENT = {
  get: async <T>(path: string): Promise<T> => {
    const response = getControl().githubResponses.getRepositoryObject;
    if (response) return (await response(path)) as T;
    throw new Error('services-github-singleton mock: direct client.get() not supported');
  },
  graphql: async <T>(query: string, variables?: Record<string, unknown>): Promise<T> => {
    const response = getControl().githubResponses.graphql;
    if (response) return (await response(query, variables)) as T;
    throw new Error('services-github-singleton mock: direct client.graphql() not supported');
  },
  post: async (path: string, body: unknown) => {
    getControl().invocations.push({ command: 'github.client.post', args: { path, body } });
    return null;
  },
};

let _client: typeof DUMMY_CLIENT | null = null;

export function getClient(): typeof DUMMY_CLIENT | null {
  // Always return a non-null client so FilesTab / CommitsTab / DiscussionTab
  // guards pass and delegate to the mocked service functions.
  return _client ?? DUMMY_CLIENT;
}

export function getClientForRepo(_owner: string, _repo: string): typeof DUMMY_CLIENT | null {
  return getClient();
}

export function bindRepoClient(_owner: string, _repo: string, _account?: string): void {
  // Storybook uses one deterministic client for every fixture repository.
}

export function initClient(tokenGetter: () => Promise<string>): typeof DUMMY_CLIENT {
  getControl().invocations.push({ command: 'github.initClient' });
  void tokenGetter; // consumed by PRDetailApp; ignored by mock
  _client = DUMMY_CLIENT;
  return _client;
}

export function resetClient(): void {
  _client = null;
}
