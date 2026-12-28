/** The parts of a markdown tree this reads: links and images hold a `url`. */
interface MarkdownNode {
  type: string;
  url?: string;
  children?: MarkdownNode[];
}

const RELATIVE = /^(?![a-z][a-z\d+.-]*:|\/\/|#)/i;

function resolve(node: MarkdownNode, base: string) {
  if (node.url && RELATIVE.test(node.url)) {
    try {
      node.url = new URL(node.url, base).href;
    } catch {
      // Not an address: it stays as the plan has it.
    }
  }
  for (const child of node.children ?? []) resolve(child, base);
}

/** Remark plugin: a plan's links to its neighbours get the hub's address, so they open in the browser. */
export function remarkPlanLinks(options: { base: string }) {
  return (tree: MarkdownNode) => resolve(tree, options.base);
}
