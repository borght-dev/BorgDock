import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { IconButton, Input } from '@/components/shared/primitives';
import type { ReviewSearch } from '@/hooks/useReviewSearch';
import {
  excerpt,
  type FileHits,
  hitKey,
  isSameHit,
  type SearchHit,
  splitByMatch,
} from '@/services/review-search';
import type { DiffLine } from '@/types';

/** Lines a file lists before "more lines" is clicked. */
const LINES_PER_FILE = 5;
const ICON = { size: 12, strokeWidth: 2.25, 'aria-hidden': true } as const;

function count(n: number, one: string, many: string): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

/** `text` with every match marked. */
export function Marked({ text, pattern }: { text: string; pattern: RegExp }) {
  return splitByMatch(text, pattern).map((piece, i) =>
    piece.hit ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one text, in their order.
      <mark key={i} className="bd-match">
        {piece.text}
      </mark>
    ) : (
      piece.text
    ),
  );
}

/**
 * The field above the walk's file list. It filters the list by file name and
 * by content; Enter and Shift+Enter go through the places it found.
 */
export function QuickReviewSearchField({
  search,
  inputRef,
  onStep,
  onLeave,
}: {
  search: ReviewSearch;
  inputRef: RefObject<HTMLInputElement | null>;
  onStep: (delta: 1 | -1) => void;
  /** Escape: the search is over. */
  onLeave: () => void;
}) {
  const { query, hits, files, target, diffOnly, reading } = search;
  const at = hits.findIndex((hit) => isSameHit(hit, target));
  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') onStep(event.shiftKey ? -1 : 1);
    else if (event.key === 'Escape') onLeave();
    else return;
    event.preventDefault();
  }
  return (
    <div className="qr-search" role="search">
      <Input
        ref={inputRef}
        aria-label="Search file names and content"
        aria-keyshortcuts="/ Control+F"
        placeholder="Search names and content"
        leading={<Search {...ICON} />}
        trailing={
          query ? (
            <IconButton
              icon={<X {...ICON} />}
              size={22}
              tooltip="Clear search"
              aria-label="Clear search"
              onClick={onLeave}
            />
          ) : undefined
        }
        value={query}
        onChange={(event) => search.setQuery(event.target.value)}
        onKeyDown={handleKey}
      />
      {search.pattern && (
        <div className="qr-search__found">
          <span role="status">
            {hits.length
              ? `${at >= 0 ? `${at + 1} of ` : ''}${count(hits.length, 'result', 'results')} in ${count(files.size, 'file', 'files')}`
              : reading
                ? 'Reading the files…'
                : 'No results'}
          </span>
          <IconButton
            icon={<ChevronUp {...ICON} />}
            size={22}
            tooltip="Previous result (Shift+Enter)"
            aria-label="Previous result"
            disabled={!hits.length}
            onClick={() => onStep(-1)}
          />
          <IconButton
            icon={<ChevronDown {...ICON} />}
            size={22}
            tooltip="Next result (Enter)"
            aria-label="Next result"
            disabled={!hits.length}
            onClick={() => onStep(1)}
          />
        </div>
      )}
      {!reading && diffOnly.length > 0 && (
        <p className="qr-search__note" title={diffOnly.join('\n')}>
          Only the diff was searched in {count(diffOnly.length, 'file', 'files')} (generated, too
          long or unreadable).
        </p>
      )}
    </div>
  );
}

function describeLine(line: DiffLine): string {
  if (line.type === 'delete') return `Old line ${line.oldLineNumber}, removed`;
  const change = line.type === 'add' ? ', added' : line.revealed ? ', outside the diff' : '';
  return `Line ${line.newLineNumber}${change}`;
}

/** The lines the search found in one file, under its name in the list. */
export function QuickReviewHitLines({
  path,
  hits,
  pattern,
  target,
  onOpen,
}: {
  path: string;
  hits: FileHits;
  pattern: RegExp;
  target: SearchHit | null;
  onOpen: (hit: SearchHit) => void;
}) {
  const [all, setAll] = useState(false);
  const currentRef = useRef<HTMLButtonElement>(null);
  const targetKey = target?.path === path && target.line ? hitKey(target) : null;
  const targetAt = hits.lines.findIndex((line) => hitKey({ path, line }) === targetKey);
  // Going through the results opens the list as far as it has to.
  const shown = all ? hits.lines : hits.lines.slice(0, Math.max(LINES_PER_FILE, targetAt + 1));
  const more = hits.lines.length - shown.length;

  useEffect(() => {
    if (targetKey) currentRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [targetKey]);

  if (!hits.lines.length) return null;
  return (
    <div className="qr-hits" role="group" aria-label={`Lines in ${path}`}>
      {shown.map((line) => {
        const key = hitKey({ path, line });
        const text = excerpt(line.content, pattern);
        const where = describeLine(line);
        return (
          <button
            key={key}
            ref={key === targetKey ? currentRef : undefined}
            type="button"
            className="qr-hit"
            data-kind={line.revealed ? 'outside' : line.type}
            aria-current={key === targetKey || undefined}
            aria-label={`${where}: ${text}`}
            title={`${where}\n${line.content.trim()}`}
            onClick={() => onOpen({ path, line })}
          >
            <span className="qr-hit__no">{line.newLineNumber ?? line.oldLineNumber}</span>
            <span className="qr-hit__sign">
              {line.type === 'add' ? '+' : line.type === 'delete' ? '−' : ''}
            </span>
            <code>
              <Marked text={text} pattern={pattern} />
            </code>
          </button>
        );
      })}
      {more > 0 && (
        <button type="button" className="qr-hits__more" onClick={() => setAll(true)}>
          {count(more, 'more line', 'more lines')}
        </button>
      )}
    </div>
  );
}
