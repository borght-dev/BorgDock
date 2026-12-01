import { describe, expect, it } from 'vitest';
import { authorKindOf, movableKinds, moveAccount } from '../comment-authors';

const lists = { agents: ['vera_acme', 'claude[bot]'], bots: ['release-acme'] };

describe('authorKindOf', () => {
  it('files GitHub Actions, app accounts and everyone else', () => {
    expect(authorKindOf('github-actions[bot]')).toBe('actions');
    expect(authorKindOf('coderabbitai[bot]')).toBe('bot');
    expect(authorKindOf('renovate-bot')).toBe('bot');
    expect(authorKindOf('asmith')).toBe('human');
    expect(authorKindOf('')).toBe('human');
  });

  it('lets the lists win over GitHub marks, ignoring case and the [bot] suffix', () => {
    expect(authorKindOf('Vera_Acme', lists)).toBe('agent');
    expect(authorKindOf('claude[bot]', lists)).toBe('agent');
    expect(authorKindOf('claude', lists)).toBe('agent');
    expect(authorKindOf('release-acme', lists)).toBe('bot');
  });
});

describe('moveAccount', () => {
  it('moves a person to agents and back to humans', () => {
    const agents = moveAccount(lists, 'asmith', 'agent');
    expect(agents.agents).toEqual(['vera_acme', 'claude[bot]', 'asmith']);
    expect(moveAccount(agents, 'ASmith', 'human')).toEqual(lists);
  });

  it('never lists an app account as a bot, since it is one already', () => {
    expect(moveAccount(lists, 'claude[bot]', 'bot')).toEqual({
      agents: ['vera_acme'],
      bots: ['release-acme'],
    });
  });

  it('takes an account off the other list when it moves', () => {
    expect(moveAccount(lists, 'release-acme', 'agent')).toEqual({
      agents: ['vera_acme', 'claude[bot]', 'release-acme'],
      bots: [],
    });
  });
});

describe('movableKinds', () => {
  it('offers no move for GitHub Actions and no Humans for an app', () => {
    expect(movableKinds('github-actions[bot]')).toEqual([]);
    expect(movableKinds('coderabbitai[bot]')).toEqual(['agent', 'bot']);
    expect(movableKinds('asmith')).toEqual(['human', 'agent', 'bot']);
  });
});
