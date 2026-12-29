import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePrStore } from '@/stores/pr-store';
import { useUiStore } from '@/stores/ui-store';
import { useStatusBar } from '../useStatusBar';

describe('useStatusBar', () => {
  beforeEach(() => {
    useUiStore.setState({ viewStack: [{ kind: 'list' }] });
  });

  it('returns Focus copy', () => {
    const { result } = renderHook(() => useStatusBar('focus'));
    expect(result.current.left).toMatch(/focus/i);
    expect(result.current.right).toMatch(/Quick Review/i);
  });
  it('returns PRs copy with rate', () => {
    const { result } = renderHook(() => useStatusBar('prs'));
    expect(result.current.left).toMatch(/synced/i);
    expect(result.current.right).toMatch(/F7|F9/);
  });
  it('counts on from the last sync while nothing else changes', () => {
    vi.useFakeTimers();
    try {
      usePrStore.setState({ lastPollTime: new Date() });
      const { result } = renderHook(() => useStatusBar('prs'));
      expect(result.current.left).toBe('Synced just now');
      act(() => {
        vi.advanceTimersByTime(3 * 3_600_000);
      });
      expect(result.current.left).toBe('Synced 3 h ago');
      act(() => {
        usePrStore.setState({
          syncProblem: {
            repos: [],
            reason: 'No GitHub token',
            lastReadAt: Date.now() - 13 * 3_600_000,
          },
        });
      });
      expect(result.current.left).toBe('Not synced for 13 h · No GitHub token');
    } finally {
      usePrStore.setState({ lastPollTime: null, syncProblem: null });
      vi.useRealTimers();
    }
  });
  it('returns Work Items copy', () => {
    const { result } = renderHook(() => useStatusBar('workitems'));
    expect(result.current.left).toMatch(/ado:/i);
  });
  it('shows the back keys and the PR on a pull request detail view', () => {
    useUiStore.setState({
      viewStack: [{ kind: 'list' }, { kind: 'pr-detail', owner: 'octo', repo: 'app', number: 42 }],
    });
    const { result } = renderHook(() => useStatusBar('prs'));
    expect(result.current.left).toBe('octo/app #42');
    expect(result.current.right).toMatch(/Esc back/);
  });
  it('shows the back keys on a work item detail view', () => {
    useUiStore.setState({ viewStack: [{ kind: 'list' }, { kind: 'work-item-detail', id: 7 }] });
    const { result } = renderHook(() => useStatusBar('workitems'));
    expect(result.current.left).toMatch(/AB#7/);
    expect(result.current.right).toMatch(/Esc back/);
  });
  it('keeps the section copy on the list', () => {
    const { result } = renderHook(() => useStatusBar('prs'));
    expect(result.current.right).not.toMatch(/Esc/);
  });

  describe('list keys', () => {
    it('shows / search and R refresh on the PR list', () => {
      const { result } = renderHook(() => useStatusBar('prs'));
      expect(result.current.right).toBe(
        '/ search · R refresh · Q queue · Ctrl+F7 worktrees · Ctrl+F8 quick note · Ctrl+F9 ADO',
      );
    });
    it('names the row keys on Work items', () => {
      const { result } = renderHook(() => useStatusBar('workitems'));
      expect(result.current.right).toBe('/ search · R refresh · J K move · Enter open');
    });
    it('keeps R for Quick Review in Focus and names Ctrl+R for refresh', () => {
      const { result } = renderHook(() => useStatusBar('focus'));
      expect(result.current.right).toBe('R Quick Review · Ctrl+R refresh');
    });
  });
});
