import { useEffect, useMemo, useState } from 'react';
import { highlightLines } from '@/services/syntax-highlighter';
import type { DiffHunk, DiffLine, HighlightSpan } from '@/types';

/**
 * The colours of a diff's lines, by their place in the flat line list. Lines
 * keep theirs while more of the file is coloured around them.
 */
export function useSyntaxHighlight(
  filename: string,
  hunks: DiffHunk[],
): Map<number, HighlightSpan[]> | null {
  const [coloured, setColoured] = useState<Map<DiffLine, HighlightSpan[]> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const lines = hunks.flatMap((hunk) => hunk.lines.filter((line) => line.type !== 'hunk-header'));
    if (lines.length === 0) return;

    highlightLines(
      filename,
      lines.map((line) => line.content),
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted || !result) return;
        const next = new Map<DiffLine, HighlightSpan[]>();
        for (const [i, line] of lines.entries()) {
          const spans = result.get(i);
          if (spans) next.set(line, spans);
        }
        setColoured(next);
      })
      .catch(() => {
        /* syntax highlighting is best-effort */
      });

    return () => {
      controller.abort();
    };
  }, [filename, hunks]);

  return useMemo(() => {
    if (!coloured) return null;
    const byIndex = new Map<number, HighlightSpan[]>();
    let index = 0;
    for (const hunk of hunks)
      for (const line of hunk.lines) {
        const spans = coloured.get(line);
        if (spans) byIndex.set(index, spans);
        index++;
      }
    return byIndex.size ? byIndex : null;
  }, [coloured, hunks]);
}
