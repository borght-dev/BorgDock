import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startWindowFrame } from '../window-frame';

const win = vi.hoisted(() => ({
  isMaximized: vi.fn(),
  isFullscreen: vi.fn(),
  onResized: vi.fn(),
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => win }));

const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/157.0';
const framed = () => document.documentElement.hasAttribute('data-window-frame');

describe('startWindowFrame', () => {
  let resized: () => void;

  beforeEach(() => {
    win.isMaximized.mockResolvedValue(false);
    win.isFullscreen.mockResolvedValue(false);
    win.onResized.mockImplementation(async (handler: () => void) => {
      resized = handler;
      return () => undefined;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-window-frame');
  });

  it('frames a window on Linux, except while it fills the screen', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(LINUX);
    startWindowFrame();
    expect(framed()).toBe(true);
    await vi.waitFor(() => expect(win.isFullscreen).toHaveBeenCalled());

    win.isMaximized.mockResolvedValue(true);
    resized();
    await vi.waitFor(() => expect(framed()).toBe(false));

    win.isMaximized.mockResolvedValue(false);
    resized();
    await vi.waitFor(() => expect(framed()).toBe(true));
  });

  it('leaves Windows alone, which draws its own border', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(WINDOWS);
    startWindowFrame();
    expect(framed()).toBe(false);
  });
});
