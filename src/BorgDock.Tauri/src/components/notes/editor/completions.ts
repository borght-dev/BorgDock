/**
 * Autocomplete in the notes editor: `[[` (notes, then T3 threads), `AB#`
 * (work items), `#` (tags) and `/` (templates). Each
 * source is a function of the completion context and the caller's lists, so
 * a test drives it with a plain `CompletionContext`.
 */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSection,
  type CompletionSource,
  insertCompletionText,
  pickedCompletion,
} from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import { safeTitle } from '@/services/notes/paths';
import type { NoteCompletionSources } from './NoteEditor';

const WORK_ITEM_LIMIT = 50;
const CODE = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'CodeText']);

const NOTES: CompletionSection = { name: 'Notes', rank: 0 };
const THREADS: CompletionSection = { name: 'T3 threads', rank: 1 };

type Apply = (view: EditorView, completion: Completion, from: number, to: number) => void;

/** Replaces `back` characters before `from` up to `to` (and a `]]` right after it) with `text`. */
function replaceWith(text: string, back: number, closing: string | null): Apply {
  return (view, completion, from, to) => {
    const end =
      closing && view.state.sliceDoc(to, to + closing.length) === closing
        ? to + closing.length
        : to;
    view.dispatch({
      ...insertCompletionText(view.state, text, from - back, end),
      annotations: pickedCompletion.of(completion),
    });
  };
}

function folderOf(path: string): string | undefined {
  const slash = path.lastIndexOf('/');
  return slash > 0 ? path.slice(0, slash) : undefined;
}

/** A label that cannot break the `[label](address)` it goes into. */
function linkLabel(label: string): string {
  return label
    .replace(/[[\]\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function inCode(context: CompletionContext): boolean {
  const start = syntaxTree(context.state).resolveInner(context.pos, -1);
  for (let node: typeof start | null = start; node; node = node.parent) {
    if (CODE.has(node.name)) return true;
  }
  return false;
}

function optionsForNotes(
  notes: ReturnType<NoteCompletionSources['notes']>,
  at: boolean,
  includeAliases = true,
): Completion[] {
  return notes.flatMap((note) => {
    const target = note.target ?? note.title;
    return [note.title, ...(includeAliases ? (note.aliases ?? []) : [])]
      .filter((label) => !/[|[\]\n]/.test(label))
      .map((label) => ({
        label,
        detail: label === note.title ? folderOf(note.path) : note.path.replace(/\.md$/i, ''),
        type: 'note',
        section: NOTES,
        apply: replaceWith(
          `${at ? '[[' : ''}${target}${label === note.title ? '' : '|' + label}]]`,
          at ? 1 : 0,
          ']]',
        ),
      }));
  });
}

function fuzzyScore(value: string, query: string): number {
  const text = value.toLowerCase();
  if (text.startsWith(query)) return 0;
  if (text.includes(query)) return 1;
  let end = -1;
  for (const char of query) {
    end = text.indexOf(char, end + 1);
    if (end < 0) return Infinity;
  }
  return 2 + end / (text.length + 1);
}

function anchorCompletions(
  context: CompletionContext,
  sources: NoteCompletionSources,
  at: boolean,
) {
  const match = context.matchBefore(
    at ? /(?<![\w@])@[^@#|[\]\n]*#[^#|[\]\n]*$/ : /\[\[[^#|[\]\n]*#[^#|[\]\n]*$/,
  );
  if (!match) return null;
  const [target] = match.text.slice(at ? 1 : 2).split('#');
  const anchors = sources.anchors?.(target!.trim());
  if (!anchors?.length) return null;
  const prefix = match.text.indexOf('#') + 1;
  return {
    from: match.from + prefix,
    options: anchors.map((label) => ({
      label,
      detail: label.startsWith('^') ? 'Block' : 'Heading',
      apply: replaceWith(`[[${target!.trim()}#${label}]]`, prefix, ']]'),
    })),
  };
}

export function atCompletions(
  context: CompletionContext,
  sources: NoteCompletionSources,
): CompletionResult | null {
  const anchors = anchorCompletions(context, sources, true);
  if (anchors) return anchors;
  const match = context.matchBefore(/(?<![\w@/])@[^@#|[\]\n]*$/);
  if (!match) return null;
  const title = match.text.slice(1).trim();
  const query = title.toLowerCase();
  const notes = sources.notes();
  const options = optionsForNotes(notes, true, Boolean(query))
    .map((option) => ({
      option,
      score: Math.min(
        fuzzyScore(option.label, query),
        query.includes('/')
          ? fuzzyScore(`${option.detail ?? ''}/${option.label}`, query)
          : Infinity,
      ),
    }))
    .filter(({ score }) => Number.isFinite(score))
    .sort((a, b) => a.score - b.score)
    .map(({ option }) => option);
  if (
    sources.create &&
    title &&
    title.split('/').every((part) => part && safeTitle(part) === part) &&
    !/\.md$/i.test(title) &&
    !notes.some((note) =>
      [note.title, note.path.replace(/\.md$/i, ''), ...(note.aliases ?? [])].some(
        (name) => name.toLowerCase() === query,
      ),
    )
  ) {
    options.push({
      label: `Create “${title}”`,
      section: NOTES,
      type: 'note',
      apply: (view, completion, from, to) => {
        replaceWith(`[[${title}]]`, 1, ']]')(view, completion, from, to);
        sources.create?.(title);
        view.focus();
      },
    });
  }
  return options.length ? { from: match.from + 1, options, filter: false } : null;
}

/** `[[query`: note titles insert `Title]]`; threads become `[label](address)`. */
export function wikilinkCompletions(
  context: CompletionContext,
  sources: NoteCompletionSources,
): CompletionResult | null {
  const anchors = anchorCompletions(context, sources, false);
  if (anchors) return anchors;
  const match = context.matchBefore(/\[\[[^\]\n|#]*$/);
  if (!match) return null;
  const options: Completion[] = [
    ...optionsForNotes(sources.notes(), false),
    ...sources.threads().map((thread) => ({
      label: thread.label,
      detail: 'T3 thread',
      type: 'thread',
      section: THREADS,
      apply: replaceWith(`[${linkLabel(thread.label)}](${thread.url})`, 2, ']]'),
    })),
  ];
  if (!options.length) return null;
  return { from: match.from + 2, options, validFor: /^[^\]\n|#]*$/ };
}

/** `AB#query`: work items whose id starts with the query or whose title holds it; inserts the id. */
export function workItemCompletions(
  context: CompletionContext,
  sources: NoteCompletionSources,
): CompletionResult | null {
  const match = context.matchBefore(/(?<![\w#/])AB#[\w-]*$/i);
  if (!match) return null;
  const query = match.text.slice(3).toLowerCase();
  const ranked = sources
    .workItems()
    .map((item) => {
      if (!query) return { item, rank: 0 };
      if (String(item.id).startsWith(query)) return { item, rank: 0 };
      return { item, rank: item.title.toLowerCase().includes(query) ? 1 : -1 };
    })
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, WORK_ITEM_LIMIT);
  if (!ranked.length) return null;
  return {
    from: match.from + 3,
    // Matching ids and titles is done here; the label is only the id.
    filter: false,
    options: ranked.map(({ item }) => ({
      label: String(item.id),
      detail: item.title,
      type: 'workitem',
      apply: String(item.id),
    })),
  };
}

/** `#query` at the start of a word: tags. At the start of a line a bare `#` is a heading. */
export function tagCompletions(
  context: CompletionContext,
  sources: NoteCompletionSources,
): CompletionResult | null {
  const match = context.matchBefore(/(?<![\w#/&])#[\w/-]*$/);
  if (!match) return null;
  const line = context.state.doc.lineAt(context.pos);
  const lineStart = !context.state.sliceDoc(line.from, match.from).trim();
  if (match.text.length === 1 && lineStart && !context.explicit) return null;
  if (context.matchBefore(/(?:\[\[|@)[^@[\]\n]*#[^\s]*$/)) return null;
  const options = sources.tags().map((tag) => ({ label: tag, type: 'tag' }));
  if (!options.length) return null;
  return { from: match.from + 1, options, validFor: /^[\w/-]*$/ };
}

/** `/query` at the start of a line or after a space: templates, replacing the `/query`. */
export function templateCompletions(
  context: CompletionContext,
  sources: NoteCompletionSources,
): CompletionResult | null {
  const match = context.matchBefore(/(?<=^|\s)\/[\w-]*$/);
  if (!match) return null;
  const options = sources.templates().map((template) => ({
    label: template.name,
    detail: 'Template',
    type: 'template',
    apply: replaceWith(template.text, 1, null),
  }));
  if (!options.length) return null;
  return { from: match.from + 1, options, validFor: /^[\w-]*$/ };
}

/** Every notes source, reading the caller's current lists; none of them complete inside code. */
export function noteCompletionSources(sources: () => NoteCompletionSources): CompletionSource[] {
  return [
    wikilinkCompletions,
    atCompletions,
    workItemCompletions,
    tagCompletions,
    templateCompletions,
  ].map(
    (complete) => (context: CompletionContext) =>
      inCode(context) ? null : complete(context, sources()),
  );
}
