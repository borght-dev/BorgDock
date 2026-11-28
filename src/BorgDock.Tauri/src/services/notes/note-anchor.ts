import { parseFrontmatter, parseNote } from './parse';

export function anchorRange(text: string, anchor: string) {
  const note = parseNote('', text);
  const name = anchor.trim().toLowerCase();
  if (name.startsWith('^')) {
    const block = note.blocks.find(({ id }) => id.toLowerCase() === name.slice(1));
    return block && { start: block.start, end: block.end + 1 };
  }
  const heading = note.headings.find(({ text }) => text.toLowerCase() === name);
  if (!heading) return;
  const next = note.headings.find(
    ({ line, level }) => line > heading.line && level <= heading.level,
  );
  return { start: heading.line, end: next?.line };
}

export function embeddedText(
  text: string,
  anchor?: string,
  range = anchor ? anchorRange(text, anchor) : undefined,
) {
  const lines = text.split(/\r?\n/);
  if (!anchor) return lines.slice(parseFrontmatter(lines).body).join('\n').trim();
  if (!range) return;
  const part = lines.slice(range.start, range.end).join('\n').trim();
  return anchor.startsWith('^') ? part.replace(/\s*\^[\w-]+$/, '') : part;
}

export interface NoteLinkPreview {
  path: string;
  text: string;
  line?: number;
}
