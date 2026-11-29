import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import type { ParsedNote } from './parse';

export type PropertyFilter = { id: string; key: string; value: string };
export interface LibraryQuery {
  filters: PropertyFilter[];
  order: string;
  descending: boolean;
  columns: string[];
}

export const defaultQuery: LibraryQuery = {
  filters: [],
  order: '',
  descending: false,
  columns: ['project', 'type', 'status'],
};

export function queryNotes(notes: readonly ParsedNote[], query: LibraryQuery) {
  const value = (note: ParsedNote, key: string) =>
    key ? String(note.frontmatter[key] ?? '') : note.title;
  return notes
    .filter((note) =>
      query.filters.every(({ key, value: wanted }) => {
        if (!key || !wanted.trim()) return true;
        const raw = note.frontmatter[key];
        return [raw]
          .flat()
          .some((v) => v?.toLocaleLowerCase() === wanted.trim().toLocaleLowerCase());
      }),
    )
    .sort((a, b) => {
      const diff = value(a, query.order).localeCompare(value(b, query.order), undefined, {
        numeric: true,
      });
      return (query.descending ? -diff : diff) || a.path.localeCompare(b.path);
    });
}

/** Keep comments, nested values and the Markdown body when editing one field. */
export function changeProperty(text: string, key: string, value: string) {
  if (!/^[\w-]+$/.test(key))
    throw new Error('Use letters, digits, underscores or hyphens for a property name.');
  const header = /^(?:\uFEFF)?---[^\S\r\n]*\r?\n([\s\S]*?)^---[^\S\r\n]*(?:\r?\n|$)/m.exec(text);
  const hasHeader = header?.index === 0;
  if (!hasHeader && /^\uFEFF?---\s*(?:\r?\n|$)/.test(text))
    throw new Error('Close the YAML header before editing properties.');
  const document = parseDocument(hasHeader ? (header[1] ?? '') : '');
  if (document.errors.length || (document.contents && !isMap(document.contents)))
    throw new Error('Fix the YAML header before editing properties.');
  const previous = document.get(key, true);
  if (previous && !isScalar(previous) && !(isSeq(previous) && previous.items.every(isScalar)))
    throw new Error('Edit this structured value in the note.');
  if (value.trim()) {
    const list = isSeq(previous) || ['tags', 'aliases'].includes(key);
    document.set(
      key,
      list
        ? value
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean)
        : value.trim(),
    );
  } else {
    if (!document.has(key)) return text;
    document.delete(key);
  }
  const body = hasHeader ? text.slice(header[0].length) : text;
  return `---\n${document.toString()}---\n${body}`;
}
