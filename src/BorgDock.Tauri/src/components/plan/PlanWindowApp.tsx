import { useEffect, useRef, useState } from 'react';
import { WindowTitleBar } from '@/components/shared/WindowTitleBar';
import { useSettingsSync } from '@/hooks/useSettingsSync';
import { planOfThisWindow } from '@/services/plans/read';
import { useSettingsStore } from '@/stores/settings-store';
import { onWindowFrame, revealWindow } from '@/utils/window-reveal';
import { PlanReader } from './PlanReader';

/** PlanWindowApp — one plan in a window of its own (`plan.html`), beside whatever else is open. */
export function PlanWindowApp() {
  const [shown] = useState(planOfThisWindow);

  // A work item the plan mentions reads its card with the Azure DevOps settings.
  useSettingsSync();
  useEffect(() => {
    void useSettingsStore.getState().loadSettings();
  }, []);

  // Built invisible: shown once the first frame is painted.
  const revealed = useRef(false);
  useEffect(() => {
    if (revealed.current) return;
    revealed.current = true;
    onWindowFrame(() => void revealWindow());
  }, []);

  return (
    <div className="bd-plan-window" data-app-ready="true">
      <WindowTitleBar
        title={shown?.title ?? 'Plan'}
        meta={shown && <span className="bd-plan-window__pr">{shown.context}</span>}
      />
      {shown && <PlanReader plans={[shown]} />}
    </div>
  );
}
