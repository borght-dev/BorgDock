import { error, info } from '@tauri-apps/plugin-log';
import { useEffect } from 'react';
import { commands } from '@/generated/commands';
import type { AppSettings } from '@/types';

/**
 * Makes the system's autostart entry follow the setting. Before settings have
 * loaded the store says "off": acting on that removed the entry at every start,
 * and sometimes after the real setting had looked at it.
 */
export function useRunAtStartup(settings: AppSettings, settingsLoaded: boolean) {
  useEffect(() => {
    if (!settingsLoaded) return;
    (async () => {
      try {
        const { enable, disable, isEnabled } = await import('@tauri-apps/plugin-autostart');

        const currentlyEnabled = await isEnabled();
        info(`[autostart] setting=${settings.ui.runAtStartup}, registry=${currentlyEnabled}`);

        if (settings.ui.runAtStartup && !currentlyEnabled) {
          await enable();
          info('[autostart] enabled successfully');
        } else if (!settings.ui.runAtStartup && currentlyEnabled) {
          await disable();
          info('[autostart] disabled successfully');
        }
        if (settings.ui.runAtStartup) {
          const launcher = await commands.autostartUseLauncher();
          if (launcher.status === 'error') error(`[autostart] ${launcher.error}`);
        }
      } catch (err) {
        error(`[autostart] failed to sync: ${err}`);
      }
    })();
  }, [settings.ui.runAtStartup, settingsLoaded]);
}
