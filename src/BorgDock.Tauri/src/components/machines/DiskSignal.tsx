import { RailCard } from '@/components/layout/rail-blocks';
import { Button } from '@/components/shared/primitives';
import { SignalPill } from '@/components/shared/SignalPill';
import { CleanUpButton, DiskDot } from './MachineParts';
import { canPrune, lowDiskCopy, machinesLowOnDisk } from './machines-model';
import { useMachines, useWorktreePrune } from './useMachines';

/**
 * DiskSignal — Focus's pill while a host runs out of disk: one pill for every
 * low disk, red once one is almost full. Its card names each disk and what
 * is left, with Clean up in T3 and, on this machine, Prune. Renders nothing
 * while every disk is healthy.
 */
export function DiskSignal() {
  const { machines, cleanup } = useMachines();
  const prune = useWorktreePrune();
  const low = machinesLowOnDisk(machines);

  const only = low.length === 1 ? low[0] : undefined;
  const label = only ? lowDiskCopy(only).title : `${low.length} machines low on disk`;

  return (
    <>
      {low.length > 0 && (
        <SignalPill
          label={label}
          tone={low.some((m) => m.severity === 2) ? 'red' : 'amber'}
          card={(close) => (
            <RailCard title={only ? 'Disk space' : label}>
              {low.map((machine) => {
                const { title, detail } = lowDiskCopy(machine);
                const error = cleanup[machine.id]?.error;
                return (
                  <section
                    key={machine.id}
                    className="bd-machines-signal"
                    aria-label={`Disk space on ${machine.name}`}
                    data-machine={machine.id}
                    data-severity={machine.severity}
                  >
                    <h3 className="bd-machines-signal__title">
                      <DiskDot severity={machine.severity} />
                      {title}
                    </h3>
                    <p className="bd-machines-signal__detail">{detail}</p>
                    <div className="bd-machines__actions">
                      <CleanUpButton
                        hostId={machine.id}
                        hostName={machine.name}
                        cleanup={cleanup[machine.id]}
                      />
                      {canPrune(machine) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            close();
                            prune.open();
                          }}
                        >
                          Prune {machine.prunable} worktree{machine.prunable === 1 ? '' : 's'}
                        </Button>
                      )}
                    </div>
                    {error && (
                      <p className="bd-machines__error" role="alert">
                        {error}
                      </p>
                    )}
                  </section>
                );
              })}
            </RailCard>
          )}
        >
          {only ? (
            label
          ) : (
            <>
              <b>{low.length}</b> machines low on disk
            </>
          )}
        </SignalPill>
      )}
      {prune.dialog}
    </>
  );
}
