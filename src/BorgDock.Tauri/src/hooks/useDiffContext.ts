import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type ContextStep,
  MAX_FULL_FILE_LINES,
  type OpenedGaps,
  openGap,
  readGaps,
  withContext,
} from '@/services/diff-context';
import type { DiffHunk, DiffLine } from '@/types';
import { useKeptPlace } from './useKeptPlace';
import { type FileAtRef, readFileText } from './useRenderedFile';

interface FileRead {
  gaps: DiffLine[][];
  lines: number;
}

interface Reading {
  /** The hunks this belongs to: another diff starts over. */
  of: DiffHunk[];
  opened: OpenedGaps;
  file: FileRead | null;
  reading: boolean;
  problem: string | null;
}

export interface DiffContext {
  /** The hunks with the opened lines in place. */
  hunks: DiffHunk[];
  /** Opens part of a gap, reading the file first when it has to. */
  open: (gap: number, step: ContextStep) => void;
  reading: boolean;
  /** Why the lines asked for are not shown. */
  problem: string | null;
  /** The whole file is in `hunks`. */
  whole: boolean;
}

const NONE_OPEN: OpenedGaps = new Map();
const NO_ACCOUNT = 'Connect your GitHub account to read the rest of this file.';
const NO_TEXT =
  'Only the diff can be shown: this file is over 1 MB, is not text, or is no longer on GitHub.';

/** The file's gaps for `hunks`, or the reason they cannot be shown. */
async function readFile(hunks: DiffHunk[], source: FileAtRef): Promise<FileRead | string> {
  try {
    const reading = readFileText(source);
    if (!reading) return NO_ACCOUNT;
    const text = await reading;
    if (text === null) return NO_TEXT;
    const gaps = readGaps(hunks, text);
    if (!gaps) return 'This diff is of another version of the file. Reload the files.';
    return { gaps, lines: text.split('\n').length };
  } catch (error) {
    return `The file could not be read. ${error instanceof Error ? error.message : ''}`.trim();
  }
}

/**
 * A file's diff with the unchanged lines around it, as far as the reader
 * opened them. The file is read when they first ask, never for the diff alone.
 * Without a `source` the diff stays as it is. `section` holds the diff: the
 * line on screen stays put when the whole file comes in around it.
 */
export function useDiffContext(
  hunks: DiffHunk[],
  source: FileAtRef | null,
  wantsWhole: boolean,
  section: RefObject<HTMLElement | null>,
): DiffContext {
  const [state, setState] = useState<Reading | null>(null);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const current = state?.of === hunks ? state : null;
  const file = current?.file ?? null;
  const opened = current?.opened ?? NONE_OPEN;

  const ask = useCallback(
    (opening: (opened: OpenedGaps) => OpenedGaps) => {
      const from = sourceRef.current;
      if (!from) return;
      setState((now) => {
        const mine = now?.of === hunks ? now : null;
        return {
          of: hunks,
          opened: opening(mine?.opened ?? NONE_OPEN),
          file: mine?.file ?? null,
          reading: !mine?.file,
          problem: null,
        };
      });
      if (file) return;
      void readFile(hunks, from).then((result) =>
        setState((now) => {
          if (now?.of !== hunks) return now;
          return typeof result === 'string'
            ? { ...now, opened: NONE_OPEN, reading: false, problem: result }
            : { ...now, file: result, reading: false };
        }),
      );
    },
    [hunks, file],
  );

  useEffect(() => {
    if (wantsWhole) ask((before) => before);
  }, [wantsWhole, ask]);

  const tooLong = wantsWhole && !!file && file.lines > MAX_FULL_FILE_LINES;
  const whole = useKeptPlace(section, wantsWhole && !!file && !tooLong);
  const readable = source !== null;
  const shown = useMemo(
    () => (readable ? withContext(hunks, file?.gaps ?? null, whole ? 'all' : opened) : hunks),
    [hunks, readable, file, whole, opened],
  );

  return {
    hunks: shown,
    open: (gap, step) => ask((before) => openGap(before, gap, step)),
    reading: current?.reading ?? false,
    problem: tooLong
      ? `This file has ${file.lines.toLocaleString('en-US')} lines, too many to show at once. Open the parts you need from the grey bars.`
      : (current?.problem ?? null),
    whole,
  };
}
