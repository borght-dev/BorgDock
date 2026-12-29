import type { DiffFile, DiffHunk, DiffLine } from '@/types';
import {
  hasHiddenLines,
  lineKey,
  MAX_FULL_FILE_LINES,
  readGaps,
  withContext,
} from './diff-context';
import { parsePatch } from './diff-parser';
import { isGeneratedPath } from './quick-review';

/**
 * Search over a pull request's files, by name and by content. Pure.
 *
 * Content is the diff's own lines, removed ones too, and once a file's text
 * was read also the unchanged lines the diff leaves out (`revealed`).
 */

/** One letter is on nearly every line: it only filters names. */
const MIN_CONTENT_QUERY = 2;
/** A match further along its line than this would fall outside the file list. */
const EXCERPT_REACH = 12;
/** Characters kept in front of a match when its line is cut. */
const EXCERPT_LEAD = 8;

/** A place the search found: a line, or with `line: null` the file by its name. */
export interface SearchHit {
  path: string;
  line: DiffLine | null;
}

export interface FileHits {
  /** The path holds the query. */
  named: boolean;
  lines: DiffLine[];
}

export interface SearchResult {
  files: ReadonlyMap<string, FileHits>;
  /** Every place found, file by file in the order they were given. */
  hits: SearchHit[];
  /** Files with unchanged lines that were not searched. */
  diffOnly: string[];
}

interface SearchableLines {
  text: string | null;
  lines: DiffLine[];
  /** No line of the file is left out. */
  whole: boolean;
}

const hunksByFile = new WeakMap<DiffFile, DiffHunk[]>();
const linesByFile = new WeakMap<DiffFile, SearchableLines>();

/** What to look for, in any case, or null for an empty query. */
export function searchPattern(query: string): RegExp | null {
  const wanted = query.trim();
  return wanted ? new RegExp(wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null;
}

export function searchesContent(query: string): boolean {
  return query.trim().length >= MIN_CONTENT_QUERY;
}

/** `text` in pieces, each inside or outside a match. */
export function splitByMatch(text: string, pattern: RegExp): Array<{ text: string; hit: boolean }> {
  const pieces: Array<{ text: string; hit: boolean }> = [];
  let from = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > from) pieces.push({ text: text.slice(from, match.index), hit: false });
    pieces.push({ text: match[0], hit: true });
    from = match.index + match[0].length;
  }
  if (from < text.length) pieces.push({ text: text.slice(from), hit: false });
  return pieces;
}

/** A line without its indentation, cut in front so a match far along it stays in view. */
export function excerpt(content: string, pattern: RegExp): string {
  const line = content.trim();
  const at = line.search(pattern);
  return at > EXCERPT_REACH ? `…${line.slice(at - EXCERPT_LEAD)}` : line;
}

export function hunksOf(file: DiffFile): DiffHunk[] {
  const kept = hunksByFile.get(file);
  if (kept) return kept;
  const hunks = file.hunks?.length ? file.hunks : parsePatch(file.patch ?? '');
  hunksByFile.set(file, hunks);
  return hunks;
}

/** Whether the file's text would add lines to search. Nobody reads a generated file's. */
export function hasMoreToSearch(file: DiffFile): boolean {
  return !isGeneratedPath(file.filename) && hasHiddenLines(hunksOf(file));
}

function searchableLines(file: DiffFile, text: string | null): SearchableLines {
  const kept = linesByFile.get(file);
  if (kept?.text === text) return kept;
  const hunks = hunksOf(file);
  // A longer file cannot be shown whole, so a line outside its diff could not be opened.
  const readable = text !== null && text.split('\n').length <= MAX_FULL_FILE_LINES;
  const gaps = readable ? readGaps(hunks, text) : null;
  const searchable: SearchableLines = {
    text,
    lines: (gaps ? withContext(hunks, gaps, 'all') : hunks)
      .flatMap((hunk) => hunk.lines)
      .filter((line) => line.type !== 'hunk-header'),
    whole: !file.isTruncated && (gaps !== null || !hasHiddenLines(hunks)),
  };
  linesByFile.set(file, searchable);
  return searchable;
}

/** Searches `files`; `texts` holds the ones read whole so far, null for one that could not be. */
export function searchFiles(
  files: readonly DiffFile[],
  texts: ReadonlyMap<string, string | null>,
  query: string,
): SearchResult {
  const pattern = searchPattern(query);
  const found = new Map<string, FileHits>();
  const hits: SearchHit[] = [];
  const diffOnly: string[] = [];
  if (!pattern) return { files: found, hits, diffOnly };
  const inContent = searchesContent(query);
  for (const file of files) {
    const path = file.filename;
    const searchable = inContent ? searchableLines(file, texts.get(path) ?? null) : null;
    if (searchable && !searchable.whole) diffOnly.push(path);
    const named = path.search(pattern) >= 0;
    const lines = searchable?.lines.filter((line) => line.content.search(pattern) >= 0) ?? [];
    if (!named && !lines.length) continue;
    found.set(path, { named, lines });
    if (named) hits.push({ path, line: null });
    for (const line of lines) hits.push({ path, line });
  }
  return { files: found, hits, diffOnly };
}

/** A name for the line a hit is on, the same whether or not the whole file is shown. */
export function hitKey(hit: SearchHit): string {
  return hit.line ? lineKey(hit.line, 0) : 'name';
}

export function isSameHit(a: SearchHit | null, b: SearchHit | null): boolean {
  return !!a && !!b && a.path === b.path && hitKey(a) === hitKey(b);
}

/**
 * The hit after or before `from`, going round at the ends. Without one in the
 * open file it starts at that file's first hit, or else the first of all.
 */
export function stepHit(
  hits: readonly SearchHit[],
  from: SearchHit | null,
  openPath: string | null,
  delta: 1 | -1,
): SearchHit | null {
  const at = from?.path === openPath ? hits.findIndex((hit) => isSameHit(hit, from)) : -1;
  if (at >= 0) return hits[(at + delta + hits.length) % hits.length] ?? null;
  return hits.find((hit) => hit.path === openPath) ?? hits[0] ?? null;
}

/** The hunk of `file` that holds the line of `hit`, or -1. */
export function hunkOfHit(file: DiffFile, hit: SearchHit): number {
  const key = hitKey(hit);
  return hunksOf(file).findIndex((hunk) =>
    hunk.lines.some((line, index) => lineKey(line, index) === key),
  );
}
