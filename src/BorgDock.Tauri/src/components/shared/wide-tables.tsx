import type { Components } from 'react-markdown';

/** Markdown renderers that let a wide table scroll by itself, not the text around it. */
export const wideTables: Components = {
  table: ({ node: _node, ...props }) => (
    <div className="bd-wide-table">
      <table {...props} />
    </div>
  ),
};
