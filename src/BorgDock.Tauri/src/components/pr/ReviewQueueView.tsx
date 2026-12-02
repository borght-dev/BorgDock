import clsx from 'clsx';
import {
  Check,
  GitMerge,
  GripVertical,
  ListOrdered,
  MessageSquare,
  Plus,
  Search,
  TriangleAlert,
  X,
  XCircle,
} from 'lucide-react';
import { type CSSProperties, type DragEvent, useMemo, useState } from 'react';
import { Kbd } from '@/components/shared/primitives';
import { showPr } from '@/services/navigation';
import { type PrColumn, tableTemplate } from '@/services/pr-list/display';
import type { PrFacts } from '@/services/pr-list/facts';
import { matchesSearch } from '@/services/pr-search';
import {
  type LeftPr,
  newCommitsSince,
  type QueuedPr,
  type QueueVerdict,
  queueSize,
  type ReviewedPr,
} from '@/services/review-queue';
import { useReviewQueueStore } from '@/stores/review-queue-store';
import type { PrDensity } from '@/types';
import { formatAgo } from '@/utils/relative-time';
import { shortcutLabel } from '@/utils/shortcut-label';
import { PrListRow } from './PrListRow';

/** Queue rows show the list layout's columns: the checks and the next step. */
const COLUMNS: readonly PrColumn[] = ['checks', 'next'];
const LIST_STYLE = { '--bd-prl-cols': tableTemplate(COLUMNS) } as CSSProperties;

const VERDICT: Record<QueueVerdict, { label: string; tone: string }> = {
  approved: { label: 'Approved', tone: 'ok' },
  changes: { label: 'Changes requested', tone: 'bad' },
  commented: { label: 'Commented', tone: 'muted' },
};

function snapshotMatches(item: QueuedPr, text: string): boolean {
  return [item.title, item.author, item.repo, `#${item.number}`, String(item.number)].some(
    (value) => value.toLowerCase().includes(text),
  );
}

function RemoveButton({ item }: { item: QueuedPr }) {
  return (
    <button
      type="button"
      className="bd-rq-remove"
      aria-label={`Take #${item.number} out of the queue`}
      title="Take it out of the queue (Q)"
      onClick={(event) => {
        event.stopPropagation();
        useReviewQueueStore.getState().remove(item.key);
      }}
    >
      <X size={13} strokeWidth={2.25} aria-hidden="true" />
    </button>
  );
}

/** A queued PR the poll has not brought back (yet): what the queue kept of it. */
function SnapshotRow({ item, place }: { item: QueuedPr; place: number }) {
  return (
    <div className="bd-wb-rowwrap bd-wb-rowwrap--lead" data-key={item.key}>
      <span className="bd-row-lead">
        <span className="bd-rq-place">{place}</span>
      </span>
      <div className="bd-wb-row bd-prl-row bd-rq-snapshot" data-rq-snapshot="">
        <span className="bd-prl-mark" data-bucket="closed" aria-hidden="true" />
        <span className="bd-prl-row__text">
          <span className="bd-prl-title" title={item.title}>
            <span className="bd-wb-row__title bd-prl-title__subject">{item.title}</span>
          </span>
          <span className="bd-wb-row__meta">
            <span className="bd-wb-row__meta-text">
              {item.repo} #{item.number} · {item.author} · not in the last poll
            </span>
          </span>
        </span>
      </div>
      <span className="bd-row-action bd-row-action--shown" data-pr-card-action="">
        <RemoveButton item={item} />
      </span>
    </div>
  );
}

function LeftLine({ entry, now }: { entry: LeftPr; now: number }) {
  return (
    <div className="bd-rq-left" data-rq-left={entry.key}>
      {entry.how === 'merged' ? (
        <GitMerge size={13} strokeWidth={2} aria-hidden="true" />
      ) : (
        <XCircle size={13} strokeWidth={2} aria-hidden="true" />
      )}
      <span>
        {entry.repo} #{entry.number} left the queue: {entry.how === 'merged' ? 'merged' : 'closed'}{' '}
        {formatAgo(entry.at, now)}.
      </span>
      <button
        type="button"
        className="bd-rq-link"
        onClick={() => useReviewQueueStore.getState().dismissLeft(entry.key)}
      >
        Dismiss
      </button>
    </div>
  );
}

function ReviewedRow({ entry, now }: { entry: ReviewedPr; now: number }) {
  const verdict = VERDICT[entry.verdict];
  return (
    <button
      type="button"
      className="bd-rq-done"
      data-rq-reviewed={entry.key}
      onClick={() => void showPr({ owner: entry.owner, repo: entry.repo, number: entry.number })}
    >
      <span className="bd-rq-done__mark" data-tone={verdict.tone} aria-hidden="true">
        {entry.verdict === 'approved' ? (
          <Check size={12} strokeWidth={2.5} />
        ) : entry.verdict === 'changes' ? (
          <TriangleAlert size={12} strokeWidth={2.5} />
        ) : (
          <MessageSquare size={12} strokeWidth={2.5} />
        )}
      </span>
      <span className="bd-rq-done__text">
        <span className="bd-rq-done__title">{entry.title}</span>
        <span className="bd-rq-done__meta">
          {entry.author} · {entry.repo} #{entry.number}
        </span>
      </span>
      <span className="bd-rq-done__verdict">
        <span data-tone={verdict.tone}>{verdict.label}</span> {formatAgo(entry.reviewedAt, now)}
      </span>
    </button>
  );
}

function EmptyQueue({ onShowYourTurn }: { onShowYourTurn: () => void }) {
  return (
    <div className="bd-rq-empty" data-rq-empty="">
      <span className="bd-rq-empty__badge" aria-hidden="true">
        <ListOrdered size={22} strokeWidth={1.8} />
      </span>
      <h2>Nothing in your queue</h2>
      <p>
        Pick the pull requests you want to review, in the order you want them. They stay here when
        you open one to read it, and after a restart.
      </p>
      <ul className="bd-rq-empty__ways">
        <li>
          <span className="bd-queue-toggle bd-queue-toggle--demo" aria-hidden="true">
            <Plus size={12} strokeWidth={2.25} />
          </span>
          <span>The circle at the start of any row</span>
          <Kbd>Q</Kbd>
        </li>
        <li>
          <span className="bd-rq-empty__fake">
            <Plus size={12} strokeWidth={2.25} aria-hidden="true" />
            Add to queue
          </span>
          <span>On a pull request's page</span>
        </li>
        <li>
          <span className="bd-rq-empty__fake">Right-click</span>
          <span>Add to review queue, on any PR</span>
        </li>
      </ul>
      <button type="button" className="bd-rq-link" onClick={onShowYourTurn}>
        Go to Your turn
      </button>
    </div>
  );
}

interface ReviewQueueViewProps {
  /** Facts of every open PR the list knows: a queued PR draws as its list row. */
  facts: readonly PrFacts[];
  density: PrDensity;
  now: number;
  me: string;
  onShowYourTurn: () => void;
}

/**
 * ReviewQueueView — the Queue tab (design/review-queue, A2): the PRs I put in
 * my review queue, in my order. Drag a row (or Alt+↑ / Alt+↓ on the selected
 * one) to change the order; Quick Review goes top to bottom. Under the queue:
 * one line per PR that was merged or closed while queued, and Reviewed, the
 * queued PRs I reviewed, until I clear them.
 */
export function ReviewQueueView({ facts, density, now, me, onShowYourTurn }: ReviewQueueViewProps) {
  const queue = useReviewQueueStore((s) => s.queue);
  const [search, setSearch] = useState('');
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const factsByKey = useMemo(() => new Map(facts.map((f) => [f.key, f])), [facts]);

  const text = search.trim().toLowerCase();
  const rows = queue.items.filter((item) => {
    if (!text) return true;
    const f = factsByKey.get(item.key);
    return f ? matchesSearch(f.pr, text) : snapshotMatches(item, text);
  });
  const canDrag = !text && queue.items.length > 1;
  const size = queueSize(queue.items);

  const endDrag = () => {
    setDragKey(null);
    setDropAt(null);
  };
  const dragOver = (event: DragEvent<HTMLDivElement>, index: number) => {
    if (!dragKey) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const box = event.currentTarget.getBoundingClientRect();
    setDropAt(index + (event.clientY > box.top + box.height / 2 ? 1 : 0));
  };
  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (dragKey && dropAt !== null) {
      const from = queue.items.findIndex((item) => item.key === dragKey);
      if (from >= 0)
        useReviewQueueStore.getState().move(dragKey, dropAt > from ? dropAt - 1 : dropAt);
    }
    endDrag();
  };

  if (queue.items.length === 0 && queue.reviewed.length === 0 && queue.left.length === 0) {
    return <EmptyQueue onShowYourTurn={onShowYourTurn} />;
  }

  return (
    <>
      <div className="bd-prl-bar" role="toolbar" aria-label="Search and order the queue">
        <div className="bd-prl-bar__query">
          <label className="bd-wb-head__search bd-prl-search">
            <Search
              size={13}
              strokeWidth={2}
              aria-hidden="true"
              className="bd-wb-head__search-icon"
            />
            <input
              aria-label="Search the queue"
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                event.preventDefault();
                if (search !== '') setSearch('');
                else event.currentTarget.blur();
              }}
              placeholder="Search the queue"
              spellCheck={false}
              data-section-search
            />
            <Kbd>{shortcutLabel('K')}</Kbd>
          </label>
        </div>
        <div className="bd-prl-bar__view">
          <span
            className="bd-prl-chipbtn bd-rq-order"
            title="Drag a row, or Alt+↑ and Alt+↓ on the selected row"
          >
            <span className="bd-rq-order__label">Order</span> Yours
          </span>
          <button
            type="button"
            className="bd-prl-btn bd-prl-btn--quiet"
            disabled={queue.items.length === 0 && queue.left.length === 0}
            onClick={() => useReviewQueueStore.getState().clear()}
          >
            Clear queue
          </button>
        </div>
      </div>
      <div
        className="bd-wb-list bd-prl-list bd-rq-list"
        data-density={density}
        data-review-queue=""
        style={LIST_STYLE}
      >
        <div className="bd-rq-sum">
          {queue.items.length > 0 ? (
            <>
              <b>{queue.items.length} to review</b>
              <span className="bd-rq-sum__size">
                +{size.additions.toLocaleString('en-US')} −{size.deletions.toLocaleString('en-US')}
              </span>
              <span>Quick Review goes top to bottom. Drag to change the order.</span>
            </>
          ) : (
            <b>Nothing left to review</b>
          )}
          <span className="bd-rq-sum__line" aria-hidden="true" />
        </div>
        {text && rows.length === 0 && (
          <p className="bd-rq-none">Nothing in the queue matches “{search.trim()}”.</p>
        )}
        {rows.map((item, index) => {
          const f = factsByKey.get(item.key);
          const place = queue.items.indexOf(item) + 1;
          const moved = newCommitsSince(item, f?.pr);
          return (
            <div
              key={item.key}
              className="bd-rq-item"
              data-rq-key={item.key}
              data-dragging={dragKey === item.key ? 'true' : undefined}
              data-drop={
                dropAt === index
                  ? 'before'
                  : dropAt === index + 1 && index === rows.length - 1
                    ? 'after'
                    : undefined
              }
              draggable={canDrag}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', item.key);
                setDragKey(item.key);
              }}
              onDragEnd={endDrag}
              onDragOver={(event) => dragOver(event, index)}
              onDrop={drop}
            >
              {f ? (
                <PrListRow
                  facts={f}
                  columns={COLUMNS}
                  groupBy="none"
                  density={density}
                  now={now}
                  me={me}
                  lead={
                    <>
                      {canDrag && (
                        <span className="bd-rq-grip" aria-hidden="true">
                          <GripVertical size={14} strokeWidth={2} />
                        </span>
                      )}
                      <span className="bd-rq-place">{place}</span>
                    </>
                  }
                  metaExtra={
                    moved > 0 && (
                      <span className="bd-rq-moved">
                        {moved} new commit{moved === 1 ? '' : 's'} since you queued it
                      </span>
                    )
                  }
                  extraAction={<RemoveButton item={item} />}
                />
              ) : (
                <SnapshotRow item={item} place={place} />
              )}
            </div>
          );
        })}
        {queue.left.map((entry) => (
          <LeftLine key={entry.key} entry={entry} now={now} />
        ))}
        {queue.reviewed.length > 0 && (
          <section className="bd-rq-reviewed" aria-label="Reviewed">
            <div className="bd-rq-sum">
              <b>Reviewed</b>
              <span>{queue.reviewed.length}</span>
              <span className="bd-rq-sum__line" aria-hidden="true" />
              <button
                type="button"
                className={clsx('bd-prl-btn', 'bd-rq-clear')}
                onClick={() => useReviewQueueStore.getState().clearReviewed()}
              >
                Clear
              </button>
            </div>
            {queue.reviewed.map((entry) => (
              <ReviewedRow key={entry.key} entry={entry} now={now} />
            ))}
          </section>
        )}
      </div>
    </>
  );
}
