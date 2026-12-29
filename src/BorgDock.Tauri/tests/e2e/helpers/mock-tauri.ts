import type { Page } from '@playwright/test';

/**
 * IPC chokepoint for Playwright e2e tests.
 *
 * Stubs window.__TAURI_INTERNALS__ + window.__TAURI__ at page-init time
 * so the frontend's invoke()/listen() resolve against an in-page recorded
 * log instead of crossing IPC. Tests assert against the log via
 * `getInvokeLog(page)`.
 *
 * Default handlers cover every command in MOCK_SURFACE.md so happy-path
 * boot succeeds with no per-test setup. Tests pass an `overrides` map to
 * customize per-scenario.
 *
 * Unmocked commands throw 'mock-tauri: unhandled command "X"' — making
 * production-side IPC additions surface loudly in CI rather than
 * silently passing because the missing call returned undefined.
 */

export type MockHandler =
  | unknown
  | ((args: Record<string, unknown>) => unknown | Promise<unknown>);

export type MockHandlers = Record<string, MockHandler>;

export interface SerializedHandler {
  type: 'value' | 'fn';
  data: unknown;
}

export function serializeHandlers(
  handlers: MockHandlers,
): Record<string, SerializedHandler> {
  const out: Record<string, SerializedHandler> = {};
  for (const [cmd, h] of Object.entries(handlers)) {
    if (typeof h === 'function') {
      out[cmd] = { type: 'fn', data: h.toString() };
    } else {
      out[cmd] = { type: 'value', data: h };
    }
  }
  return out;
}

/** `UpdateStatus` (Rust `updater/`) before any check: nothing to show. */
const IDLE_UPDATE_STATUS = {
  phase: 'idle',
  currentVersion: '1.0.0',
  version: null,
  progress: 0,
  lastCheckedAt: null,
  lastError: null,
};

/**
 * Default handlers for every command listed in MOCK_SURFACE.md. Boot
 * succeeds without any per-test setup; specs override what they need.
 */
export const DEFAULT_HANDLERS: MockHandlers = {
  // Mirror of the AppSettings shape (src/types/settings.ts) — minimal but
  // structurally complete so the settings store hydrates without TypeError.
  // Specs that need richer settings should override via seed.ts.
  load_settings: {
    setupComplete: false,
    gitHub: { authMethod: 'ghCli', pollIntervalSeconds: 60, username: '' },
    repos: [],
    ui: {
      theme: 'system',
      globalHotkey: 'Ctrl+Win+Shift+G',
      flyoutHotkey: 'Ctrl+Win+Shift+F',
      editorCommand: 'code',
      runAtStartup: false,
      quickReviewHotkey: '',
      startMinimizedToTray: false,
      restoreLastSelection: true,
    },
    notifications: {
      toastOnCheckStatusChange: true,
      toastOnNewPR: false,
      toastOnReviewUpdate: true,
      toastOnMergeable: true,
      onlyMyPRs: false,
      playMergeSound: true,
      reviewNudgeEnabled: true,
      reviewNudgeIntervalMinutes: 60,
      reviewNudgeEscalation: true,
      deduplicationWindowSeconds: 60,
      channels: { tray: true, system: true, sound: true, emailDigest: false },
    },
    agents: {
      defaultProvider: 't3',
      fallbackProvider: 'claude',
      defaultPostFixAction: 'commitAndNotify',
      t3Model: 'claude-fable-5',
      t3ModelInstance: 'claudeAgent',
    },
    summaries: { enabled: true, provider: 'claude', model: 'sonnet' },
    claudeReview: { botUsername: 'claude[bot]' },
    updates: { autoCheckEnabled: true, autoDownload: true },
    azureDevOps: {
      organization: '',
      project: '',
      authMethod: 'azCli',
      authAutoDetected: false,
      pollIntervalSeconds: 120,
      favoriteQueryIds: [],
      trackedWorkItemIds: [],
      workingOnWorkItemIds: [],
      workItemWorktreePaths: {},
      recentWorkItemIds: [],
      linkMatchBy: 'branch',
      showWorkItemStateOnPrCard: true,
      updatePrStatusWhenWiDone: false,
    },
    sql: {
      connections: [],
      readOnlyByDefault: true,
      confirmDestructiveWithoutWhere: true,
    },
    repoPriority: {},
  },
  save_settings: null,
  check_github_auth: { authenticated: false, login: '' },
  gh_cli_token: 'gho_test_token',
  cache_load_prs: [],
  cache_load_etags: [],
  cache_load_etag_body: null,
  ado_fetch: {
    status: 200,
    status_text: 'OK',
    body: '{"value":[]}',
    body_base64: null,
    headers: { 'content-type': 'application/json' },
  },
  ado_resolve_auth_header: '',
  az_cli_available: false,
  discover_repos: [],
  scan_repos_under: [],
  list_worktrees: [],
  list_worktrees_bare: [],
  create_worktree: null,
  checkout_pr: null,
  search_content: [],
  cache_load_sql_schema: null,
  fetch_sql_schema: null,
  execute_sql_query: { columns: [], rows: [] },
  test_sql_connection: true,
  sql_snippets_list: [],
  agent_overview_status: [],
  list_agent_sessions: [],
  focus_session_pane: null,
  get_flyout_data: { prs: [], workItems: [] },
  get_credential: null,
  register_user_hotkeys: null,
  unregister_hotkey: null,
  update_status: IDLE_UPDATE_STATUS,
  check_for_update: IDLE_UPDATE_STATUS,
  run_self_test: { ok: true },
  get_cache_size: 0,
  generate_pr_summary: '',
  open_in_editor: null,
  open_in_terminal: null,
  reveal_in_file_manager: null,
  show_setup_wizard: null,
  window_ready: null,
  renderer_heartbeat: null,
  // Additional commands surfaced during smoke (cache, agent, window mgmt,
  // worktree mutations, gh/git plumbing). Defaults are conservative no-ops
  // or empty arrays — specs override when they need real values.
  cache_init: null,
  background_downloads_allowed: true,
  cache_save_tab_data: null,
  cache_load_tab_data: null,
  cache_save_etags: null,
  cache_save_prs: null,
  cache_flyout_data: null,
  cache_save_sql_schema: null,
  clear_cache: { bytesFreed: 0 },
  set_credential: null,
  reset_all_settings: null,
  download_update: IDLE_UPDATE_STATUS,
  restart_to_apply_update: null,
  open_log_folder: null,
  open_pr_detail_window: null,
  open_settings_window: null,
  open_whats_new_window: null,
  open_activity_history_window: null,
  open_workitem_detail_window: null,
  show_or_focus_main: null,
  show_flyout_toast: null,
  hide_flyout: null,
  resize_flyout: null,
  update_tray_icon: null,
  update_tray_tooltip: null,
  set_agent_overview_enabled: null,
  dismiss_agent_session: null,
  mark_agent_session_seen: null,
  snooze_agent_session: null,
  remove_worktree: null,
  git_checkout: null,
  git_fetch: null,
  run_gh_command: '',
  launch_claude_code: null,
  sql_snippets_save: null,
  sql_snippets_delete: null,
  t3_environment: 'env-test',
  // The rail's Machines block reads the disk probe and the worktree cache at
  // boot: one healthy disk on this machine and no worktrees.
  host_disk_space: () => [
    {
      id: 'local',
      label: 'Test machine',
      checkedAt: Date.now(),
      error: null,
      t3Host: { id: 'local' },
      disks: [{ drive: 'C:', totalBytes: 512 * 1024 ** 3, freeBytes: 256 * 1024 ** 3 }],
    },
  ],
  worktree_cache_get_all: [],
  worktree_cache_refresh: [],
  open_tool_window: null,
  // Activity journal: an empty one that accepts every commit. Specs that
  // exercise the section override these with an in-page journal.
  activity_open_source: (args: Record<string, unknown>) => {
    const source = args.source as { sourceId: string; kind: string; label: string; configKey: string };
    return {
      ...source,
      generation: 1,
      revision: null,
      baseline: null,
      seededAt: null,
      committedAt: null,
      retiredAt: null,
    };
  },
  activity_commit: { accepted: true, reason: null, inserted: [], revision: 1, capacity: 'ok' },
  activity_list: { entries: [], total: 0, revision: 0 },
  activity_counts: { unread: 0, needsYou: 0, byCategory: {}, bySource: {}, revision: 0 },
  activity_sources: [],
  activity_retire_source: false,
  activity_mark: { previous: [], changed: 0, revision: 0 },
  activity_restore: 0,
  activity_read_since: [],
  phone_link_state: { linked: false, server: null, serverName: null },
  phone_link_pr_views_get: null,
  // No AI account on the test machine: the rail shows GitHub's row alone and no sheet opens.
  ai_usage_accounts: [],
  ai_usage_read: [],
  activity_outbox_take: [],
  activity_outbox_ack: 0,
  activity_prune: 0,
  activity_store_info: {
    path: 'activity.db',
    readOnly: false,
    recoveredFrom: null,
    schemaVersion: 1,
    entries: 0,
    unread: 0,
    needsYou: 0,
    capacity: 'ok',
    unreadCapacity: 5000,
  },
  set_taskbar_badge: null,
  autostart_use_launcher: null,
  // File previews: the app hands a page to its sandboxed frame from a loopback
  // server. Here the page becomes a blob, which runs because the dev server
  // sends no CSP.
  file_preview_publish: (args: Record<string, unknown>) => {
    const files = args.files as Array<{ path: string; base64: string }>;
    const page = files.find((file) => file.path === args.entry);
    const bytes = Uint8Array.from(atob(page?.base64 ?? ''), (c) => c.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: 'text/html' }));
  },
  file_preview_release: null,
  // A plan a pull request links to, as the vera command would give it.
  plan_read: (args: Record<string, unknown>) => ({
    text:
      args.format === 'md'
        ? '# Order plan\n\n## Decisions\n\nThe handler validates the request.\n\n| File | Change |\n| --- | --- |\n| `src/storefront/checkout/discounts/__tests__/DiscountRefusalReasonMessage.integration.test.tsx` | One case per reason |'
        : '<!doctype html><html><head></head><body><h1>Order plan</h1><a href="https://example.com">Board</a></body></html>',
    ageSeconds: 0,
  }),
  open_plan_window: null,
  // Notes: an in-page vault (window.__notes) with the same write rule as the
  // Rust storage: a write over text the writer didn't read is a conflict.
  notes_folder_path: 'C:/Vault/BorgDock Notes',
  notes_list: () => {
    const notes =
      (window as unknown as { __notes?: Record<string, { text: string; modifiedMs: number }> })
        .__notes ?? {};
    const entries = Object.entries(notes).map(([path, note]) => ({
      path,
      modifiedMs: note.modifiedMs,
      size: note.text.length,
    }));
    return {
      folders: (window as unknown as { __notesFolders?: string[] }).__notesFolders ?? [],
      canvases: entries.filter((entry) => entry.path.endsWith('.canvas')),
      notes: entries.filter((entry) => entry.path.endsWith('.md')),
    };
  },
  notes_read_many: (args: Record<string, unknown>) => {
    const notes =
      (window as unknown as { __notes?: Record<string, { text: string }> }).__notes ?? {};
    return (args.paths as string[]).map((path) => ({ path, contents: notes[path]?.text ?? null }));
  },
  notes_write: (args: Record<string, unknown>) => {
    const w = window as unknown as {
      __notes?: Record<string, { text: string; modifiedMs: number }>;
      __notesClock?: number;
    };
    w.__notes = w.__notes ?? {};
    const path = args.path as string;
    const disk = w.__notes[path]?.text ?? null;
    if (disk !== (args.base ?? null)) return { status: 'conflict', disk };
    if (path.endsWith('.md') && disk !== null && args.contents !== disk) {
      const stamp = Date.now() + (w.__notesClock ?? 0);
      const id = stamp.toString().padStart(20, '0') + '-' + crypto.randomUUID();
      localStorage.setItem('bd.mock.history.' + path + ':' + id, disk);
    }
    w.__notesClock = (w.__notesClock ?? 0) + 1;
    w.__notes[path] = { text: args.contents as string, modifiedMs: w.__notesClock };
    return { status: 'written' };
  },
  notes_save_attachment: (args: Record<string, unknown>) => {
    const id = crypto.randomUUID() + '-' + String(args.filename).replace(/[^A-Za-z0-9.-]/g, '_');
    localStorage.setItem('bd.mock.attachment.' + id, String(args.data));
    return id;
  },
  notes_read_image: (args: Record<string, unknown>) => {
    const id = String(args.id);
    const bytes = localStorage.getItem('bd.mock.attachment.' + id);
    return 'data:image/' + id.split('.').at(-1) + ';base64,' + bytes;
  },
  notes_open_attachment: null,
  notes_revisions: (args: Record<string, unknown>) => {
    const prefix = 'bd.mock.history.' + args.path + ':';
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length))
      .sort()
      .reverse();
  },
  notes_revision: (args: Record<string, unknown>) =>
    localStorage.getItem('bd.mock.history.' + args.path + ':' + args.id),
  notes_rename: (args: Record<string, unknown>) => {
    const w = window as unknown as { __notes?: Record<string, { text: string; modifiedMs: number }> };
    const notes = w.__notes ?? {};
    const from = notes[args.from as string];
    if (!from) throw `${args.from as string} is gone.`;
    if (notes[args.to as string]) throw `${args.to as string} already exists.`;
    delete notes[args.from as string];
    notes[args.to as string] = from;
    return null;
  },
  notes_save_folder: (args: Record<string, unknown>) => {
    const w = window as unknown as { __notes?: Record<string, unknown>; __notesFolders?: string[] };
    const path = args.path as string;
    const from = args.from as string | null;
    if ((w.__notesFolders ?? []).includes(path)) throw new Error('Folder already exists');
    const folders = w.__notesFolders ?? [];
    if (!from) {
      w.__notesFolders = [...folders, path];
      return null;
    }
    const move = (key: string) =>
      key === from || key.startsWith(`${from}/`) ? path + key.slice(from.length) : key;
    w.__notesFolders = [...new Set([...folders, from].map(move))];
    w.__notes = Object.fromEntries(Object.entries(w.__notes ?? {}).map(([key, value]) => [move(key), value]));
    return null;
  },
  notes_trash: (args: Record<string, unknown>) => {
    const w = window as unknown as { __notes?: Record<string, unknown>; __notesFolders?: string[] };
    const path = args.path as string;
    if (args.isFolder) {
      const prefix = `${path}/`;
      for (const key of Object.keys(w.__notes ?? {})) {
        if (key.startsWith(prefix)) delete w.__notes?.[key];
      }
      w.__notesFolders = w.__notesFolders?.filter((key) => key !== path && !key.startsWith(prefix));
    } else if (w.__notes) {
      delete w.__notes[path];
    }
    return null;
  },
};

/**
 * Install the mock at page boot. Handlers are merged with DEFAULT_HANDLERS
 * (overrides win). Must be called before page.goto().
 */
export async function installMockTauri(
  page: Page,
  overrides: MockHandlers = {},
): Promise<void> {
  const merged = { ...DEFAULT_HANDLERS, ...overrides };
  const serialized = serializeHandlers(merged);

  await page.addInitScript((payload: Record<string, SerializedHandler>) => {
    type Handler = (args: Record<string, unknown>) => unknown | Promise<unknown>;
    const invokeLog: { cmd: string; args: unknown }[] = [];
    const handlers = new Map<string, Handler>();
    const listeners = new Map<string, ((evt: unknown) => void)[]>();

    for (const [cmd, h] of Object.entries(payload)) {
      if (h.type === 'fn') {
        // h.data is the source of an arrow/function expression.
        const fn = new Function('args', `return (${h.data})(args);`) as Handler;
        handlers.set(cmd, fn);
      } else {
        const v = h.data;
        handlers.set(cmd, () => v);
      }
    }

    // Built-in Tauri plugin commands (log, store, app, event) are noisy
    // infrastructure that every window calls during boot. Default them to
    // no-op success so specs only care about app-level commands.
    const pluginDefault = (cmd: string): unknown => {
      // store: plugin:store|load returns a numeric resource id; subsequent
      // get returns [value, exists]. Match the real shape so the JS wrapper
      // doesn't blow up during destructure.
      if (cmd === 'plugin:store|load') return 1;
      if (cmd === 'plugin:store|get_store') return null;
      if (cmd === 'plugin:store|get') return [undefined, false];
      if (cmd === 'plugin:store|has') return false;
      if (cmd === 'plugin:store|keys') return [];
      if (cmd === 'plugin:store|values') return [];
      if (cmd === 'plugin:store|entries') return [];
      if (cmd === 'plugin:store|length') return 0;
      if (cmd === 'plugin:app|version') return '0.0.0-test';
      if (cmd === 'plugin:app|name') return 'BorgDock';
      if (cmd === 'plugin:app|tauri_version') return '2.0.0';
      // event listen returns a numeric eventId that unlisten then passes to
      // window.__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener (stubbed below).
      if (cmd === 'plugin:event|listen') return 1;
      if (cmd === 'plugin:event|emit') return null;
      if (cmd === 'plugin:event|emit_to') return null;
      if (cmd === 'plugin:event|unlisten') return null;
      // log, window, webview, dialog, set, save, clear, etc.: no-op.
      return null;
    };

    // The event API's _unlisten() calls
    // window.__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener(event, id).
    // Without this stub, every component that returns from listen().then(unlisten)
    // throws "Cannot read properties of undefined (reading 'unregisterListener')".
    (window as unknown as {
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => void };
    }).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener: () => {},
    };

    const tauriInternals = {
      transformCallback: (cb: unknown) => cb,
      // Both currentWindow and currentWebview are read by @tauri-apps/api
      // (window.js, webview.js, webviewWindow.js) via the metadata field.
      metadata: {
        currentWindow: { label: 'main' },
        currentWebview: { label: 'main' },
      },
    };
    // Read-only like Tauri's own (core.js), so code that tries to wrap it fails here too.
    Object.defineProperty(tauriInternals, 'invoke', {
      value: async (cmd: string, args: Record<string, unknown> = {}) => {
        invokeLog.push({ cmd, args });
        const handler = handlers.get(cmd);
        if (handler) return await handler(args);
        if (cmd.startsWith('plugin:')) return pluginDefault(cmd);
        throw new Error(`mock-tauri: unhandled command "${cmd}"`);
      },
    });

    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = tauriInternals;

    const tauriEvents = {
      listen: async (event: string, cb: (evt: unknown) => void) => {
        const arr = listeners.get(event) ?? [];
        arr.push(cb);
        listeners.set(event, arr);
        return () => {
          const a = listeners.get(event);
          if (!a) return;
          const idx = a.indexOf(cb);
          if (idx >= 0) a.splice(idx, 1);
        };
      },
      emit: async () => {},
    };

    const tauri = (window as unknown as { __TAURI__?: Record<string, unknown> }).__TAURI__ ?? {};
    tauri.event = tauriEvents;
    (window as unknown as { __TAURI__: unknown }).__TAURI__ = tauri;

    (window as unknown as { __mockTauri: unknown }).__mockTauri = {
      invokeLog,
      addHandler(cmd: string, h: Handler) {
        handlers.set(cmd, h);
      },
      emit(event: string, payload: unknown) {
        const arr = listeners.get(event) ?? [];
        for (const cb of arr) cb({ event, payload, id: Math.random() });
      },
    };
  }, serialized);
}

/**
 * Read the recorded invoke log. Tests assert against this for IPC payloads.
 */
export async function getInvokeLog(
  page: Page,
): Promise<{ cmd: string; args: unknown }[]> {
  return page.evaluate(
    () =>
      (window as unknown as { __mockTauri?: { invokeLog: unknown } }).__mockTauri
        ?.invokeLog as { cmd: string; args: unknown }[] ?? [],
  );
}

/**
 * Emit a Tauri event into the page (for mocked listen() consumers).
 */
export async function emitTauriEvent(
  page: Page,
  event: string,
  payload: unknown,
): Promise<void> {
  await page.evaluate(
    ({ e, p }) =>
      (window as unknown as {
        __mockTauri?: { emit: (e: string, p: unknown) => void };
      }).__mockTauri?.emit(e, p),
    { e: event, p: payload },
  );
}
