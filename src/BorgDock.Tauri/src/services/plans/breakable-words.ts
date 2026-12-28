/** The parts of an HTML tree this reads. */
interface HtmlNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, never>;
  children?: HtmlNode[];
}

const LONG_WORD = /\S{21,}/g;
/** After a separator, or between the words of a compound name. */
const BREAK_AFTER = /[/._\-(,=:]|[a-z](?=[A-Z])/g;

/** Where in `text` a line may break inside a long word, as offsets. */
function breaksIn(text: string): number[] {
  const breaks: number[] = [];
  for (const word of text.matchAll(LONG_WORD))
    for (const place of word[0].matchAll(BREAK_AFTER)) {
      const at = place.index + 1;
      if (at < word[0].length) breaks.push(word.index + at);
    }
  return breaks;
}

function breakable(node: HtmlNode): HtmlNode[] {
  if (node.type === 'text' && node.value) {
    const pieces: HtmlNode[] = [];
    let start = 0;
    for (const at of breaksIn(node.value)) {
      pieces.push({ type: 'text', value: node.value.slice(start, at) });
      pieces.push({ type: 'element', tagName: 'wbr', properties: {}, children: [] });
      start = at;
    }
    return [...pieces, { type: 'text', value: node.value.slice(start) }];
  }
  if (node.children && node.tagName !== 'pre') node.children = node.children.flatMap(breakable);
  return [node];
}

/**
 * Rehype plugin: paths, signatures and test names may break where a reader
 * would break them. A plan's tables are full of them, and one that cannot
 * break sets the width of its whole column.
 */
export function rehypeBreakableWords() {
  return (tree: HtmlNode) => {
    breakable(tree);
  };
}
