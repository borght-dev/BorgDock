import { GFM, parser } from '@lezer/markdown';
import { type ParsedNote, parseFrontmatter, scanLine } from './parse';
import { aliasesOf } from './vault-index';

const markdown = parser.configure(GFM);
const protectedNodes = new Set([
  'FencedCode',
  'CodeBlock',
  'InlineCode',
  'Link',
  'Image',
  'Autolink',
  'URL',
  'LinkReference',
  'HTMLTag',
  'HTMLBlock',
  'Comment',
  'CommentBlock',
  'ProcessingInstruction',
  'Escape',
]);

export interface UnlinkedMention {
  from: number;
  to: number;
  label: string;
  before: string;
  after: string;
}

export function unlinkedMentions(text: string, target: ParsedNote): UnlinkedMention[] {
  if (/[#|[\]\n]/.test(target.path)) return [];
  const names = [...new Set([target.title, ...aliasesOf(target)])]
    .filter((name) => name && !/[|[\]\n]/.test(name))
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!names.length) return [];
  const matches = [
    ...text.matchAll(
      new RegExp(`(?<![\\p{L}\\p{N}_])(?:${names.join('|')})(?![\\p{L}\\p{N}_])`, 'giu'),
    ),
  ];
  if (!matches.length) return [];
  const blocked: { from: number; to: number }[] = [];
  const lines = text.split(/(?<=\n)/);
  const { body } = parseFrontmatter(lines);
  if (body) blocked.push({ from: 0, to: lines.slice(0, body).join('').length });
  let offset = 0;
  for (const line of lines) {
    for (const token of scanLine(line))
      blocked.push({ from: offset + token.from, to: offset + token.to });
    const id = /(?:^|\s)\^[\w-]+\s*$/.exec(line);
    if (id) blocked.push({ from: offset + id.index, to: offset + line.length });
    offset += line.length;
  }
  markdown.parse(text).iterate({
    enter(node) {
      if (protectedNodes.has(node.name)) {
        blocked.push({ from: node.from, to: node.to });
        return false;
      }
    },
  });
  for (const match of text.matchAll(
    /!?\[\[[^\n]*?(?:\]\]|$)|\b[\w+.-]+:\/\/\S+|[\w.+-]+@[\w.-]+|<!--[\s\S]*?(?:-->|$)|\[[^\]\n]*\](?:\[[^\]\n]*\])?/gm,
  ))
    blocked.push({ from: match.index, to: match.index + match[0].length });
  return matches.flatMap((match) => {
    const from = match.index,
      to = from + match[0].length;
    if (blocked.some((span) => from < span.to && to > span.from)) return [];
    const lineStart = text.lastIndexOf('\n', from - 1) + 1;
    const lineEnd = text.indexOf('\n', to);
    return [
      {
        from,
        to,
        label: match[0],
        before: text.slice(Math.max(lineStart, from - 40), from),
        after: text.slice(to, Math.min(lineEnd < 0 ? text.length : lineEnd, to + 60)),
      },
    ];
  });
}
