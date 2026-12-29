import { describe, expect, it, vi } from 'vitest';
import { getTextFilesAtRef } from '../contents';

describe('getTextFilesAtRef', () => {
  it('reads every file in one request, null for one without its whole text', async () => {
    const graphql = vi.fn().mockResolvedValue({
      repository: {
        f0: { text: 'one\n', isTruncated: false },
        f1: { text: 'cut off', isTruncated: true },
        f2: { text: null, isTruncated: false },
        f3: null,
      },
    });
    const paths = ['src/a.ts', 'big.json', 'logo.png', 'gone.ts'];
    const texts = await getTextFilesAtRef({ graphql }, 'acme', 'shop', paths, 'abc123');
    expect([...texts]).toEqual([
      ['src/a.ts', 'one\n'],
      ['big.json', null],
      ['logo.png', null],
      ['gone.ts', null],
    ]);
    expect(graphql).toHaveBeenCalledTimes(1);
    expect(graphql.mock.calls[0]![1]).toMatchObject({
      owner: 'acme',
      repo: 'shop',
      f0: 'abc123:src/a.ts',
      f3: 'abc123:gone.ts',
    });
  });
});
