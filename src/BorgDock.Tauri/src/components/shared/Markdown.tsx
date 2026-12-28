import { type ComponentProps, type MouseEvent, useCallback } from 'react';
import ReactMarkdown, { type Components, type Options } from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { WorkItemRef } from '@/components/work-items/WorkItemRef';
import { rehypeWorkItemRefs, workItemIdFromHref } from '@/services/work-item-peek';
import { ImagePreview } from './ImageViewer';
import { MarkdownImage } from './MarkdownImage';

/**
 * Anchor renderer for markdown content. A bare `<a href>` inside the Tauri
 * webview navigates the window itself (the embedded SPA) instead of opening a
 * browser — so clicking a link in a PR comment would replace the whole detail
 * view with github.com. Intercept the click: hand real web/mail links to the OS
 * opener, and swallow in-page / relative hrefs so they can never blow away the
 * window either. A link to an Azure DevOps work item, or a plain `AB#123`
 * (see `rehypeWorkItemRefs`), becomes a `WorkItemRef` with its hover card.
 */
function MarkdownLink({
  href,
  children,
  node: _node,
  ...rest
}: ComponentProps<'a'> & { node?: unknown }) {
  const onClick = useCallback(
    (e: MouseEvent<HTMLAnchorElement>) => {
      e.preventDefault();
      if (href && /^(https?:|mailto:)/i.test(href)) {
        import('@tauri-apps/plugin-opener')
          .then(({ openUrl }) => openUrl(href))
          .catch((err) => console.error('openUrl failed', err));
      }
    },
    [href],
  );

  const workItemId = workItemIdFromHref(href);
  if (workItemId !== null) {
    return (
      <WorkItemRef id={workItemId} href={href}>
        {children}
      </WorkItemRef>
    );
  }

  return (
    <a {...rest} href={href} onClick={onClick} rel="noopener noreferrer">
      {children}
    </a>
  );
}

const MARKDOWN_COMPONENTS: Components = { a: MarkdownLink };
const PREVIEW_COMPONENTS: Components = {
  ...MARKDOWN_COMPONENTS,
  a: ({ node, children, ...props }) =>
    node?.children.some((child) => child.type === 'element' && child.tagName === 'img') ? (
      <span>
        {children}
        <MarkdownLink {...props}>Open linked page</MarkdownLink>
      </span>
    ) : (
      <MarkdownLink {...props}>{children}</MarkdownLink>
    ),
  img: ({ src, alt }) => (
    <MarkdownImage key={src} src={typeof src === 'string' ? src : undefined} alt={alt} />
  ),
};

type SanitizeSchema = typeof defaultSchema;
const SCHEMAS = new WeakMap<readonly string[], SanitizeSchema>();

/** The standard sanitizer, letting `attributes` (hast property names) through on any element. */
function schemaWith(attributes: readonly string[]): SanitizeSchema {
  let schema = SCHEMAS.get(attributes);
  if (!schema) {
    schema = {
      ...defaultSchema,
      attributes: {
        ...defaultSchema.attributes,
        '*': [...(defaultSchema.attributes?.['*'] ?? []), ...attributes],
      },
    };
    SCHEMAS.set(attributes, schema);
  }
  return schema;
}

interface MarkdownProps {
  children: string;
  /** Allow raw HTML embedded in the markdown (rehype-raw). Defaults to true. */
  allowRawHtml?: boolean;
  previewImages?: boolean;
  onImagePreview?: (src: string) => void;
  /** Remark plugins run after GFM, on the markdown tree, where every node has its source lines. */
  remarkPlugins?: Options['remarkPlugins'];
  /** Rehype plugins run last, on the sanitized HTML tree. */
  rehypePlugins?: NonNullable<Options['rehypePlugins']>;
  /** Renderers that replace or add to the standard ones. Keep the object's identity stable. */
  components?: Components;
  /**
   * Data attributes (hast names, `dataFoo`) a remark plugin sets and a
   * renderer reads: the sanitizer drops every other one. Pass a constant.
   */
  dataAttributes?: readonly string[];
}

/**
 * Shared markdown renderer. Wraps react-markdown with the project's standard
 * GFM + sanitize pipeline and routes link clicks through the OS browser instead
 * of navigating the Tauri webview. Render inside a `.markdown-body` wrapper for
 * styling, exactly like the raw `<ReactMarkdown>` it replaces.
 */
export function Markdown({
  children,
  allowRawHtml = true,
  previewImages = false,
  onImagePreview,
  remarkPlugins,
  rehypePlugins = [],
  components,
  dataAttributes,
}: MarkdownProps) {
  const sanitize: NonNullable<Options['rehypePlugins']>[number] = dataAttributes
    ? [rehypeSanitize, schemaWith(dataAttributes)]
    : rehypeSanitize;
  const standard: Components = onImagePreview
    ? {
        ...PREVIEW_COMPONENTS,
        img: ({ src, alt }) =>
          typeof src === 'string' && /^https?:\/\//i.test(src) ? (
            <ImagePreview
              image={{ src, alt: alt || 'Screenshot' }}
              onOpen={() => onImagePreview(src)}
            />
          ) : (
            <span>{alt || 'Image unavailable'}</span>
          ),
      }
    : previewImages
      ? PREVIEW_COMPONENTS
      : MARKDOWN_COMPONENTS;
  return (
    <ReactMarkdown
      remarkPlugins={remarkPlugins ? [remarkGfm, ...remarkPlugins] : [remarkGfm]}
      rehypePlugins={[
        ...(allowRawHtml ? [rehypeRaw] : []),
        rehypeWorkItemRefs,
        sanitize,
        ...rehypePlugins,
      ]}
      components={components ? { ...standard, ...components } : standard}
    >
      {children}
    </ReactMarkdown>
  );
}
