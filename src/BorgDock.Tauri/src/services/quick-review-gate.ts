/**
 * "Before you approve": the card's list of what to look at first, one row per
 * fact, each opening the panel tab that shows it. Pure; the overlay gathers
 * the facts from the stores and hooks it already reads.
 */

export type GateTab = 'proof' | 'checks' | 'work' | 'comments' | 'files';
/** bad: blocks the merge · warn: worth a look · open: to read · ok: fine. */
export type GateTone = 'bad' | 'warn' | 'open' | 'ok';

export interface GateRow {
  id: string;
  tone: GateTone;
  title: string;
  detail?: string;
  /** The panel tab the row's button opens. */
  tab?: GateTab;
  /** A page the row's button opens instead of a tab. */
  url?: string;
  /** The button's label. */
  action: string;
}

export interface GateFacts {
  checks: {
    failed: readonly string[];
    pending: readonly string[];
    passed: number;
    total: number;
    unavailable?: boolean;
  };
  /** Why the failures are not the PR's doing (the run fit's bypass), or null. */
  notItsDoing: string | null;
  /** The required checks of the base branch; null while they load or when unknown. */
  required: readonly { name: string; state: string }[] | null;
  headSha: string;
  /** The PR on GitHub. */
  prUrl: string;
  conflicts: boolean;
  /** The PR this one is stacked on, from its description. */
  stackedOn: number | null;
  /** Open review threads, oldest first. */
  openThreads: readonly { author: string; filePath: string; line: number }[];
  proof: {
    images: number;
    recordings: number;
    freshness: 'current' | 'outdated' | 'unknown';
  } | null;
  workItems: readonly { id: number; title?: string; type?: string; state?: string }[];
}

const FINE = new Set(['success', 'neutral', 'skipped']);
const TONE_ORDER: Record<GateTone, number> = { bad: 0, warn: 1, open: 2, ok: 3 };
/** Required checks named one by one; the rest share a row. */
const NAMED_REQUIRED = 2;
const NAMED_WORK_ITEMS = 2;

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function listed(names: readonly string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** The PR a description says this one is stacked on ("Stacked on #12"). */
export function stackedOnOf(body: string): number | null {
  const match = /stacked\s+on\s+(?:\[)?#(\d+)/i.exec(body);
  return match ? Number(match[1]) : null;
}

function requiredRows(facts: GateFacts): GateRow[] {
  const sha = facts.headSha.slice(0, 7);
  // Broken before running, so a failure is never the one folded into "more".
  const issues = (facts.required ?? [])
    .filter((check) => !FINE.has(check.state) && check.state !== 'unverified')
    .sort((a, b) => Number(a.state === 'pending') - Number(b.state === 'pending'));
  const rows = issues.slice(0, NAMED_REQUIRED).map((check): GateRow => {
    const base = { id: `required:${check.name}`, tab: 'checks' as const, action: 'Checks' };
    if (check.state === 'missing')
      return {
        ...base,
        tone: 'bad',
        title: `${check.name} has not reported`,
        detail: sha ? `Required · never ran on ${sha}` : 'Required · never ran',
      };
    if (check.state === 'pending')
      return { ...base, tone: 'warn', title: `${check.name} is still running`, detail: 'Required' };
    return { ...base, tone: 'bad', title: `${check.name} ${check.state}`, detail: 'Required' };
  });
  const rest = issues.slice(NAMED_REQUIRED);
  if (rest.length)
    rows.push({
      id: 'required:more',
      tone: rest.every((check) => check.state === 'pending') ? 'warn' : 'bad',
      title: rest.every((check) => check.state === 'pending')
        ? `${plural(rest.length, 'more required check')} still running`
        : `${plural(rest.length, 'more required check')} not passed`,
      detail: listed(rest.map((check) => check.name)),
      tab: 'checks',
      action: 'Checks',
    });
  return rows;
}

function checkRows(facts: GateFacts, requiredNames: ReadonlySet<string>): GateRow[] {
  const { failed, pending, passed, total, unavailable } = facts.checks;
  const base = { tab: 'checks' as const, action: 'Checks' };
  if (unavailable)
    return [{ ...base, id: 'checks', tone: 'open', title: 'Check status unavailable' }];
  const rows: GateRow[] = [];
  const otherFailures = failed.filter((name) => !requiredNames.has(name));
  if (otherFailures.length)
    rows.push(
      facts.notItsDoing
        ? {
            ...base,
            id: 'checks:failed',
            tone: 'warn',
            title: `${plural(otherFailures.length, 'check')} failing, not this PR's doing`,
            detail: facts.notItsDoing,
          }
        : {
            ...base,
            id: 'checks:failed',
            tone: 'bad',
            title: `${plural(otherFailures.length, 'check')} failing`,
            detail: listed(otherFailures),
          },
    );
  const otherPending = pending.filter((name) => !requiredNames.has(name));
  if (otherPending.length)
    rows.push({
      ...base,
      id: 'checks:pending',
      tone: 'open',
      title: `${plural(otherPending.length, 'check')} still running`,
      detail: listed(otherPending),
    });
  if (!rows.length && !requiredNames.size)
    rows.push(
      total > 0
        ? {
            ...base,
            id: 'checks',
            tone: passed > 0 ? 'ok' : 'open',
            title: passed > 0 ? 'Checks passed' : 'No check passed',
            detail: [
              passed === total
                ? `${passed} of ${total}`
                : `${passed} of ${total}, the rest skipped`,
              (facts.required === null ||
                facts.required.some((check) => check.state === 'unverified')) &&
                'required checks unverified',
            ]
              .filter(Boolean)
              .join(' · '),
          }
        : { ...base, id: 'checks', tone: 'open', title: 'No checks ran' },
    );
  return rows;
}

function branchRows(facts: GateFacts): GateRow[] {
  const parent = facts.stackedOn;
  const parentUrl = parent ? facts.prUrl.replace(/\/pull\/\d+.*$/, `/pull/${parent}`) : '';
  if (facts.conflicts)
    return [
      parent
        ? {
            id: 'conflicts',
            tone: 'bad',
            title: `Conflicts, stacked on #${parent}`,
            detail: `Merge #${parent} first, then this one updates`,
            url: parentUrl,
            action: `Open #${parent}`,
          }
        : {
            id: 'conflicts',
            tone: 'bad',
            title: 'Merge conflicts',
            detail: 'The branch needs an update before it merges',
            url: facts.prUrl,
            action: 'GitHub',
          },
    ];
  if (parent)
    return [
      {
        id: 'stacked',
        tone: 'warn',
        title: `Stacked on #${parent}`,
        detail: `Merges after #${parent}`,
        url: parentUrl,
        action: `Open #${parent}`,
      },
    ];
  return [];
}

function threadRows(facts: GateFacts): GateRow[] {
  const first = facts.openThreads[0];
  if (!first) return [];
  return [
    {
      id: 'threads',
      tone: 'open',
      title: plural(facts.openThreads.length, 'open thread'),
      detail: `${first.author} on ${fileName(first.filePath)}${first.line ? `:${first.line}` : ''}`,
      tab: 'comments',
      action: 'Read',
    },
  ];
}

function proofRows(facts: GateFacts): GateRow[] {
  const proof = facts.proof;
  if (!proof)
    return [
      {
        id: 'proof',
        tone: 'warn',
        title: 'No proof yet',
        detail: 'No screenshot or recording shows it working',
        tab: 'proof',
        action: 'Proof',
      },
    ];
  const parts = [
    proof.images && plural(proof.images, 'screenshot'),
    proof.recordings && plural(proof.recordings, 'recording'),
  ].filter(Boolean);
  return [
    {
      id: 'proof',
      tone: proof.freshness === 'outdated' ? 'warn' : 'ok',
      title: parts.length ? `Proof: ${parts.join(', ')}` : 'Proof in the description',
      detail:
        proof.freshness === 'outdated'
          ? 'From before the latest push'
          : proof.freshness === 'current'
            ? 'Shows the latest push'
            : undefined,
      tab: 'proof',
      action: 'View',
    },
  ];
}

function workItemRows(facts: GateFacts): GateRow[] {
  const rows = facts.workItems.slice(0, NAMED_WORK_ITEMS).map(
    (item): GateRow => ({
      id: `work:${item.id}`,
      tone: 'ok',
      title: [`AB#${item.id}`, [item.type, item.state].filter(Boolean).join(' · ')]
        .filter(Boolean)
        .join(' '),
      detail: item.title,
      tab: 'work',
      action: 'Open',
    }),
  );
  const rest = facts.workItems.length - NAMED_WORK_ITEMS;
  if (rest > 0)
    rows.push({
      id: 'work:more',
      tone: 'ok',
      title: `${plural(rest, 'more work item')}`,
      tab: 'work',
      action: 'Open',
    });
  return rows;
}

/** Every row, worst first; rows of one tone keep the order above. */
export function gateRows(facts: GateFacts): GateRow[] {
  const required = requiredRows(facts);
  const requiredNames = new Set(
    (facts.required ?? [])
      .filter((check) => !FINE.has(check.state) && check.state !== 'unverified')
      .map((check) => check.name),
  );
  const rows = [
    ...required,
    ...checkRows(facts, requiredNames),
    ...branchRows(facts),
    ...threadRows(facts),
    ...proofRows(facts),
    ...workItemRows(facts),
  ];
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => TONE_ORDER[a.row.tone] - TONE_ORDER[b.row.tone] || a.index - b.index)
    .map(({ row }) => row);
}

/** "2 to look at · 3 fine". */
export function gateSummary(rows: readonly GateRow[]): string {
  const fine = rows.filter((row) => row.tone === 'ok').length;
  const look = rows.length - fine;
  if (!look) return 'Nothing to look at';
  return fine ? `${look} to look at · ${fine} fine` : `${look} to look at`;
}

/** The tab the panel opens on: the worst row's, else Proof. */
export function gateTab(rows: readonly GateRow[]): GateTab {
  return rows.find((row) => row.tone !== 'ok' && row.tab)?.tab ?? 'proof';
}
