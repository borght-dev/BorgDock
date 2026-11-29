export const NOTES_VIEWS = ['note', 'tasks', 'library', 'canvas'] as const;
export type NotesView = (typeof NOTES_VIEWS)[number];
function isNotesView(value: unknown): value is NotesView {
  return NOTES_VIEWS.some((view) => view === value);
}

export type PaneSide = 'left' | 'right';
export type TreeTab = 'files' | 'outline';
export type SearchMode = 'titles' | 'text';
export type Bookmark =
  | { kind: 'note'; path: string }
  | { kind: 'heading'; path: string; heading: string; occurrence: number }
  | { kind: 'search'; query: string; mode: SearchMode };

export interface NotesLayout {
  view: NotesView;
  openPath: string | null;
  otherPath: string | null;
  activeSide: PaneSide;
  split: boolean;
  showTree: boolean;
  showMentions: boolean;
  treeTab: TreeTab;
  collapsed: string[];
}
export interface VaultWorkspace {
  current: NotesLayout;
  layouts: { name: string; layout: NotesLayout }[];
  bookmarks: Bookmark[];
}

export const defaultLayout: NotesLayout = {
  view: 'note',
  openPath: null,
  otherPath: null,
  activeSide: 'left',
  split: false,
  showTree: true,
  showMentions: true,
  treeTab: 'files',
  collapsed: ['Templates'],
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readLayout(value: unknown): NotesLayout {
  if (!record(value)) return defaultLayout;
  return {
    view: isNotesView(value.view) ? value.view : 'note',
    openPath: typeof value.openPath === 'string' ? value.openPath : null,
    otherPath: value.split === true && typeof value.otherPath === 'string' ? value.otherPath : null,
    activeSide: value.split === true && value.activeSide === 'right' ? 'right' : 'left',
    split: value.split === true,
    showTree: value.showTree !== false,
    showMentions: value.showMentions !== false,
    treeTab: value.treeTab === 'outline' ? 'outline' : 'files',
    collapsed:
      Array.isArray(value.collapsed) && value.collapsed.every((p) => typeof p === 'string')
        ? value.collapsed
        : defaultLayout.collapsed,
  };
}

function isBookmark(b: unknown): b is Bookmark {
  if (!record(b)) return false;
  if (b.kind === 'search')
    return typeof b.query === 'string' && (b.mode === 'titles' || b.mode === 'text');
  return (
    typeof b.path === 'string' &&
    (b.kind === 'note' ||
      (b.kind === 'heading' && typeof b.heading === 'string' && typeof b.occurrence === 'number'))
  );
}

export function bookmarkKey(b: Bookmark): string {
  if (b.kind === 'search') return JSON.stringify([b.kind, b.query, b.mode]);
  if (b.kind === 'heading') return JSON.stringify([b.kind, b.path, b.heading, b.occurrence]);
  return JSON.stringify([b.kind, b.path]);
}

export function readWorkspace(vault: string): VaultWorkspace {
  const empty = { current: defaultLayout, layouts: [], bookmarks: [] };
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(`borgdock.notes.workspace:${vault}`) ?? 'null',
    );
    if (!record(saved)) {
      const openPath = localStorage.getItem('borgdock.notes.open');
      const collapsed: unknown = JSON.parse(
        localStorage.getItem(`borgdock.notes.collapsed:${vault}`) ?? 'null',
      );
      const workspace = { ...empty, current: readLayout({ openPath, collapsed }) };
      if (openPath) {
        writeWorkspace(vault, workspace);
        localStorage.removeItem('borgdock.notes.open');
      }
      return workspace;
    }
    return {
      current: readLayout(saved.current),
      layouts: Array.isArray(saved.layouts)
        ? saved.layouts.flatMap((item: unknown) =>
            record(item) && typeof item.name === 'string' && record(item.layout)
              ? [{ name: item.name, layout: readLayout(item.layout) }]
              : [],
          )
        : [],
      bookmarks: Array.isArray(saved.bookmarks) ? saved.bookmarks.filter(isBookmark) : [],
    };
  } catch {
    return empty;
  }
}

export function writeWorkspace(vault: string, workspace: VaultWorkspace) {
  try {
    localStorage.setItem(`borgdock.notes.workspace:${vault}`, JSON.stringify(workspace));
  } catch {
    /* Preferences can be unavailable in private windows. */
  }
}

export function snapshotLayout(s: NotesLayout): NotesLayout {
  const {
    view,
    openPath,
    otherPath,
    activeSide,
    split,
    showTree,
    showMentions,
    treeTab,
    collapsed,
  } = s;
  return {
    view,
    openPath,
    otherPath,
    activeSide,
    split,
    showTree,
    showMentions,
    treeTab,
    collapsed,
  };
}

export function availableLayout(layout: NotesLayout, texts: Record<string, string>): NotesLayout {
  const exists = (p: string | null) => (p !== null && Object.hasOwn(texts, p) ? p : null);
  return { ...layout, openPath: exists(layout.openPath), otherPath: exists(layout.otherPath) };
}

export function retargetWorkspace(
  workspace: VaultWorkspace,
  from: string,
  to: string | null,
): VaultWorkspace {
  const change = (p: string | null) =>
    p === from || p?.startsWith(`${from}/`) ? (to === null ? null : to + p.slice(from.length)) : p;
  const retarget = (layout: NotesLayout): NotesLayout => ({
    ...layout,
    openPath: change(layout.openPath),
    otherPath: change(layout.otherPath),
    collapsed: layout.collapsed.flatMap((p) => change(p) ?? []),
  });
  return {
    current: retarget(workspace.current),
    layouts: workspace.layouts.map(({ name, layout }) => ({ name, layout: retarget(layout) })),
    bookmarks: workspace.bookmarks.flatMap((b): Bookmark[] => {
      if (b.kind === 'search') return [b];
      const path = change(b.path);
      return path ? [{ ...b, path }] : [];
    }),
  };
}
