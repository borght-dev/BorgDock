import type { PlanRef } from '@/generated/commands';

/** A plan a pull request links to. */
export interface PlanLink {
  plan: Required<PlanRef>;
  /** From the "Plan: …" heading above the link, else made from its address. */
  title: string;
  /** The link as the pull request has it, for the browser. */
  url: string;
}

const FOLDER = 'plan-documents';
const ADDRESS = /https:\/\/[^\s<>()[\]"'`]+/g;
/** What a sentence or bold text puts after an address. */
const AFTER_ADDRESS = /[.,;:!?*_]+$/;
const FORMAT = /\.(?:md|markdown|html?|pdf)$/i;
/** The names `plan_read` in Rust accepts (`valid_slug`). */
const SLUG = /^[A-Za-z0-9][\w.-]{0,199}$/;
const HEADING = /^ {0,3}#{1,6}\s+(.*)$/;
const PLAN_HEADING = /^(?:\*\*|__)?Plan:\s*(.+)$/i;

function withoutCommentsAndCode(body: string): string {
  return body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^ {0,3}(```|~~~)[\s\S]*?^ {0,3}\1[^\n]*$/gm, '');
}

function titleOf(heading: string): string | null {
  const title = PLAN_HEADING.exec(heading)?.[1]
    ?.replace(/[*_`#]+/g, '')
    .trim();
  return title || null;
}

function parseAddress(address: string): { plan: PlanLink['plan']; format: string } | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const segments = url.pathname.split('/');
  const name = segments.pop() ?? '';
  if (segments.pop() !== FOLDER) return null;
  const format = FORMAT.exec(name)?.[0].toLowerCase() ?? '';
  const slug = name.replace(FORMAT, '');
  if (!SLUG.test(slug)) return null;
  const version = Number(url.searchParams.get('v'));
  return {
    plan: {
      origin: url.origin,
      slug,
      version: Number.isInteger(version) && version > 0 ? version : null,
    },
    format,
  };
}

/** The plan as a page: the address the browser should get when several formats are linked. */
function isPage(format: string): boolean {
  return format === '' || format.startsWith('.htm');
}

/** The plans `body`, a pull request's description, links to: one per plan and version, in order. */
export function planLinksOf(body: string): PlanLink[] {
  const links = new Map<string, PlanLink>();
  let title: string | null = null;
  for (const line of withoutCommentsAndCode(body).split(/\r?\n/)) {
    const heading = HEADING.exec(line)?.[1];
    if (heading !== undefined) title = titleOf(heading);
    for (const [address] of line.matchAll(ADDRESS)) {
      const url = address.replace(AFTER_ADDRESS, '');
      const parsed = parseAddress(url);
      if (!parsed) continue;
      const { plan, format } = parsed;
      const key = `${plan.origin} ${plan.slug} ${plan.version}`;
      const known = links.get(key);
      if (!known) links.set(key, { plan, title: title ?? plan.slug.replace(/[-_]+/g, ' '), url });
      else if (isPage(format)) known.url = url;
    }
  }
  return [...links.values()];
}
