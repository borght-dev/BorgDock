import type { Window } from '@tauri-apps/api/window';

/**
 * The line around a window on Linux. BorgDock draws its own title bar, so its
 * windows have no system frame: Windows and macOS still give them a border and
 * a shadow, a Linux desktop gives them nothing and the window runs into
 * whatever is behind it. The line itself is in styles/window-frame.css.
 */
export const WINDOW_FRAME_ATTRIBUTE = 'windowFrame';

function isLinux(): boolean {
  return typeof navigator !== 'undefined' && /\bLinux\b/.test(navigator.userAgent);
}

/** A window that fills the screen has no edge to draw. */
async function fillsScreen(win: Window): Promise<boolean> {
  const [maximized, fullscreen] = await Promise.all([win.isMaximized(), win.isFullscreen()]);
  return maximized || fullscreen;
}

/**
 * Draws the line, and takes it off while the window is maximized or full
 * screen. Every window's entry calls it once, except the flyout's: that window
 * is transparent and its card has a frame of its own.
 */
export function startWindowFrame(): void {
  if (!isLinux()) return;
  const root = document.documentElement;
  root.dataset[WINDOW_FRAME_ATTRIBUTE] = '';

  void import('@tauri-apps/api/window')
    .then(async ({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      const update = async () => {
        if (await fillsScreen(win)) delete root.dataset[WINDOW_FRAME_ATTRIBUTE];
        else root.dataset[WINDOW_FRAME_ATTRIBUTE] = '';
      };
      await win.onResized(() => void update().catch(() => undefined));
      await update();
    })
    .catch(() => {
      // Outside Tauri (Storybook, tests) nothing maximizes the window.
    });
}
