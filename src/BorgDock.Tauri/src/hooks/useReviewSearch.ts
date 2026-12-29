import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { DiffSearch } from '@/components/pr-detail/diff/diff-search';
import { getTextFilesAtRef, TEXT_FILES_PER_REQUEST } from '@/services/github/contents';
import { getClientForRepo } from '@/services/github/singleton';
import {
  hasMoreToSearch,
  hitKey,
  isSameHit,
  type SearchHit,
  type SearchResult,
  searchesContent,
  searchFiles,
  searchPattern,
  stepHit,
} from '@/services/review-search';
import type { DiffFile } from '@/types';

/** The commit the files are read at. */
interface ReviewedCommit {
  owner: string;
  repo: string;
  sha: string;
}

type Texts = ReadonlyMap<string, string | null>;

export interface ReviewSearch extends SearchResult {
  query: string;
  setQuery: (query: string) => void;
  /** The text the results are for; null without a search. */
  pattern: RegExp | null;
  /** Files are still being read whole: more lines may turn up. */
  reading: boolean;
  /** The place last gone to. */
  target: SearchHit | null;
  aim: (hit: SearchHit) => void;
  /** The place after or before the last one, for what is typed now. */
  next: (openPath: string | null, delta: 1 | -1) => SearchHit | null;
  /** A file's whole text, when the search read it. */
  textOf: (path: string) => string | null;
  /** What the diff of the file at `path` marks. */
  inDiffOf: (path: string | null) => DiffSearch | null;
}

const NO_TEXTS: Texts = new Map();

/** The same array as before while it holds the same files: the walk builds its list on every render. */
function useSameFiles(files: readonly DiffFile[]): readonly DiffFile[] {
  const [kept, setKept] = useState(files);
  const same = kept.length === files.length && kept.every((file, i) => file === files[i]);
  if (!same) setKept(files);
  return same ? kept : files;
}

/** The files read whole at `commit`, null for one that could not be. Reads nothing until `wanted`. */
function useWholeFiles(
  files: readonly DiffFile[],
  commit: ReviewedCommit,
  wanted: boolean,
): { texts: Texts; reading: boolean } {
  const { owner, repo, sha } = commit;
  const [read, setRead] = useState<{ sha: string; texts: Texts }>({ sha, texts: NO_TEXTS });
  const asked = useRef(new Set<string>());
  const texts = read.sha === sha ? read.texts : NO_TEXTS;
  const paths = useMemo(() => files.filter(hasMoreToSearch).map((file) => file.filename), [files]);

  useEffect(() => {
    if (!wanted || !sha) return;
    const add = (batch: Texts) =>
      setRead((before) => ({
        sha,
        texts: new Map([...(before.sha === sha ? before.texts : []), ...batch]),
      }));
    const client = getClientForRepo(owner, repo);
    const open = paths.filter((path) => !asked.current.has(`${sha}:${path}`));
    for (let i = 0; i < open.length; i += TEXT_FILES_PER_REQUEST) {
      const batch = open.slice(i, i + TEXT_FILES_PER_REQUEST);
      const unread = new Map(batch.map((path) => [path, null]));
      if (!client) {
        add(unread);
        continue;
      }
      for (const path of batch) asked.current.add(`${sha}:${path}`);
      getTextFilesAtRef(client, owner, repo, batch, sha).then(add, () => {
        // The diff is searched meanwhile; the next search asks again.
        for (const path of batch) asked.current.delete(`${sha}:${path}`);
        add(unread);
      });
    }
  }, [wanted, paths, owner, repo, sha]);

  return { texts, reading: wanted && !!sha && paths.some((path) => !texts.has(path)) };
}

/** Search over the files of the walk, by name and content; `files` in the order the tree lists them. */
export function useReviewSearch(files: readonly DiffFile[], commit: ReviewedCommit): ReviewSearch {
  const [query, setQuery] = useState('');
  const [aimed, setAimed] = useState<{ hit: SearchHit; at: number } | null>(null);
  const shownAt = useRef(0);
  const searched = useSameFiles(files);
  // Typing stays quick: the tree and the diff's marks may follow a moment later.
  const settled = useDeferredValue(query);
  const { texts, reading } = useWholeFiles(searched, commit, searchesContent(settled));
  const pattern = useMemo(() => searchPattern(settled), [settled]);
  const result = useMemo(() => searchFiles(searched, texts, settled), [searched, texts, settled]);

  const at = aimed?.at ?? 0;
  /** Once per jump: rows drawn again later must not scroll the reader back. */
  const reveal = useCallback(
    (line: HTMLElement) => {
      if (shownAt.current === at) return;
      shownAt.current = at;
      line.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    },
    [at],
  );
  const target = aimed?.hit ?? null;
  const linePath = target?.line ? target.path : null;
  const lineAt = target?.line ? hitKey(target) : null;
  const elsewhere = useMemo<DiffSearch | null>(
    () => (pattern ? { pattern, current: null, reveal } : null),
    [pattern, reveal],
  );
  const onTarget = useMemo<DiffSearch | null>(
    () => (pattern ? { pattern, current: lineAt, reveal } : null),
    [pattern, lineAt, reveal],
  );

  return {
    ...result,
    query,
    setQuery,
    pattern,
    reading,
    target: result.hits.some((hit) => isSameHit(hit, target)) ? target : null,
    aim: (hit) => setAimed((before) => ({ hit, at: (before?.at ?? 0) + 1 })),
    next: (openPath, delta) => {
      const { hits } = settled === query ? result : searchFiles(searched, texts, query);
      return stepHit(hits, target, openPath, delta);
    },
    textOf: (path) => texts.get(path) ?? null,
    inDiffOf: (path) => (path !== null && path === linePath ? onTarget : elsewhere),
  };
}
