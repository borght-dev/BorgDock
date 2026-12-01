import { useMemo } from 'react';
import { RailCard } from '@/components/layout/rail-blocks';
import { Flyout } from '@/components/shared/Flyout';
import { Button } from '@/components/shared/primitives';
import { dispatchActions, showDispatchItem } from '@/services/dispatch/actions';
import type { ItemOverview } from '@/services/dispatch/types';
import { type Lane, laneHeadline, needingYou, walkLanes } from '@/services/dispatch/walk';
import { showSection } from '@/services/navigation';
import { useDispatchStore } from '@/stores/dispatch-store';
import { rowAction } from './WalkRow';

/** At most this many items are listed in a lane's card; the rest are counted. */
const SHOWN = 8;

/** Dispatch with the lane's first item selected, or Dispatch itself for an empty lane. */
function openLane(lane: Lane) {
  const first = lane.rows[0];
  if (first) showDispatchItem(first.item.id);
  else void showSection('dispatch');
}

function LaneItem({ overview, close }: { overview: ItemOverview; close: () => void }) {
  const { item, verdict, latest } = overview;
  const action = rowAction(overview);
  return (
    <div className="bd-dp-laneitem">
      <button
        type="button"
        className="bd-dp-laneitem__main"
        onClick={() => {
          close();
          showDispatchItem(item.id);
        }}
      >
        <span className="bd-dp-laneitem__line">
          <em>{item.id}</em>
          <span className="bd-dp-laneitem__verdict" data-tone={verdict.tone}>
            {verdict.label}
          </span>
          <span className="bd-dp-laneitem__title">{item.title}</span>
        </span>
        {latest && (
          <span className="bd-dp-laneitem__latest">
            {latest.author}: {latest.text}
          </span>
        )}
      </button>
      {action && (
        <Button
          variant={action.primary ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => {
            close();
            action.run(dispatchActions);
          }}
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}

function LaneTile({ lane }: { lane: Lane }) {
  const headline = laneHeadline(lane.rows);
  const count = lane.rows.length;
  return (
    <Flyout
      label={`${lane.state}: ${count} ${count === 1 ? 'item' : 'items'}, ${headline.text.toLowerCase()}`}
      placement="below"
      width={500}
      className="bd-dp-tile"
      triggerData={{
        'data-state': lane.state,
        'data-calm': headline.tone === 'bad' ? undefined : '',
      }}
      onModifiedClick={() => openLane(lane)}
      card={(close) => (
        <RailCard
          title={lane.state}
          meta={`${count} ${count === 1 ? 'item' : 'items'}`}
          footer={
            <>
              {count > SHOWN && <span>and {count - SHOWN} more</span>}
              <Button
                variant="ghost"
                size="sm"
                className="bd-dp-lanecard__open"
                onClick={() => {
                  close();
                  openLane(lane);
                }}
              >
                Open {lane.state} in Dispatch
              </Button>
            </>
          }
        >
          {count === 0 ? (
            <p className="bd-dp-lanecard__empty">Nothing is in {lane.state} right now.</p>
          ) : (
            lane.rows
              .slice(0, SHOWN)
              .map((o) => <LaneItem key={o.item.id} overview={o} close={close} />)
          )}
        </RailCard>
      )}
    >
      <span className="bd-dp-tile__top">
        <span className="bd-dp-tile__name">{lane.state}</span>
        <span className="bd-dp-tile__count">{count}</span>
      </span>
      <span className="bd-dp-tile__pips" aria-hidden="true">
        {lane.rows.map((o) => (
          <i key={o.item.id} data-tone={o.verdict.tone} />
        ))}
      </span>
      <span className="bd-dp-tile__sub" data-tone={headline.tone ?? undefined}>
        {headline.text}
      </span>
    </Flyout>
  );
}

/**
 * DispatchBand — Dispatch on Focus: one tile per state of the morning walk
 * (and any other state that has items), each with its count, a square per
 * item in the colour of its verdict, and what it asks of you. A tile opens
 * its items in a card here, each with the one action its row offers;
 * Ctrl+click goes to Dispatch instead. Renders nothing until Dispatch has
 * items.
 */
export function DispatchBand() {
  const overview = useDispatchStore((s) => s.overview);
  const items = overview?.items ?? [];
  const lanes = useMemo(
    () => walkLanes(items).filter((lane) => lane.inWalk || lane.rows.length > 0),
    [items],
  );
  const waiting = useMemo(() => needingYou(items), [items]);
  if (items.length === 0) return null;

  const canMove = items.filter((o) => o.verdict.tone === 'ok').length;
  const working = items.filter((o) =>
    o.threads.some((t) => t.open && t.status === 'running'),
  ).length;
  const rest = [
    canMove > 0 ? `${canMove} can move` : null,
    working > 0 ? `${working} ${working === 1 ? 'agent' : 'agents'} working` : null,
  ].filter(Boolean);

  return (
    <section className="bd-dp-band" aria-label="Dispatch">
      <header className="bd-dp-band__head">
        <h2 className="bd-dp-band__title">Dispatch</h2>
        <span className="bd-dp-band__summary">
          {waiting.length > 0 ? (
            <b>{waiting.length} need you</b>
          ) : (
            <span>Nothing waits on you</span>
          )}
          {rest.length > 0 && ` · ${rest.join(' · ')}`}
        </span>
        <Button variant="ghost" size="sm" onClick={() => void showSection('dispatch')}>
          Open Dispatch
        </Button>
      </header>
      <div className="bd-dp-band__tiles">
        {lanes.map((lane) => (
          <LaneTile key={lane.state} lane={lane} />
        ))}
      </div>
    </section>
  );
}
