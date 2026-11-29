import { Bookmark as BookmarkIcon, FileText, Hash, Search, X } from 'lucide-react';
import { IconButton } from '@/components/shared/primitives';
import { type Heading, parseNote, titleOf } from '@/services/notes/parse';
import { type Bookmark, bookmarkKey } from '@/services/notes/workspace';
import { useNotesStore } from '@/stores/notes-store';

export function BookmarkButton({ bookmark, label }: { bookmark: Bookmark; label: string }) {
  const saved = useNotesStore((s) =>
    s.bookmarks.some((b) => bookmarkKey(b) === bookmarkKey(bookmark)),
  );
  const action = saved ? `Remove ${label} bookmark` : `Bookmark ${label}`;
  return (
    <IconButton
      icon={<BookmarkIcon size={13} fill={saved ? 'currentColor' : 'none'} />}
      aria-label={action}
      tooltip={action}
      aria-pressed={saved}
      onClick={() => useNotesStore.getState().toggleBookmark(bookmark)}
    />
  );
}

export function Bookmarks({ onOpen }: { onOpen(b: Bookmark): void }) {
  const bookmarks = useNotesStore((s) => s.bookmarks);
  if (!bookmarks.length) return null;
  return (
    <section aria-label="Bookmarks" className="bd-notes-bookmarks">
      <h2 className="bd-notes-side__title">Bookmarks</h2>
      {bookmarks.map((b) => {
        const Icon = b.kind === 'search' ? Search : b.kind === 'heading' ? Hash : FileText;
        const label =
          b.kind === 'search' ? b.query : b.kind === 'heading' ? b.heading : titleOf(b.path);
        const title =
          b.kind === 'search'
            ? `${b.mode === 'text' ? 'Search text' : 'Search titles'} · ${b.query}`
            : b.path;
        return (
          <div className="bd-notes-navrow" key={bookmarkKey(b)}>
            <button
              type="button"
              title={title}
              className="bd-notes-navrow__target"
              onClick={() => onOpen(b)}
            >
              <Icon size={13} />
              <span className="bd-notes-navrow__label">
                {label}
                {b.kind === 'heading' && <small>{titleOf(b.path)}</small>}
              </span>
            </button>
            <IconButton
              icon={<X size={12} />}
              aria-label={`Remove bookmark ${label}`}
              tooltip="Remove bookmark"
              onClick={() => useNotesStore.getState().toggleBookmark(b)}
            />
          </div>
        );
      })}
    </section>
  );
}

export function headingsFor(path: string) {
  const s = useNotesStore.getState();
  const draft = s.buffers[path];
  return draft !== undefined ? parseNote(path, draft).headings : (s.parsed[path]?.headings ?? []);
}

export function NoteOutline({
  path,
  line,
  jump,
}: {
  path: string | null;
  line: number;
  jump(line: number): void;
}) {
  const parsed = useNotesStore((s) => (path ? s.parsed[path] : undefined));
  const draft = useNotesStore((s) => (path ? s.buffers[path] : undefined));
  const headings =
    path && draft !== undefined ? parseNote(path, draft).headings : (parsed?.headings ?? []);
  const active =
    headings.reduce<Heading | undefined>((prev, h) => (h.line <= line ? h : prev), undefined) ??
    headings[0];
  const counts = new Map<string, number>();
  return (
    <section className="bd-notes-outline" aria-label="Note outline">
      {path && headings.length ? (
        headings.map((h) => {
          const occurrence = counts.get(h.text) ?? 0;
          counts.set(h.text, occurrence + 1);
          return (
            <div className="bd-notes-navrow" key={h.line} data-current={h === active || undefined}>
              <button
                type="button"
                aria-current={h === active ? 'location' : undefined}
                className="bd-notes-navrow__target"
                style={{ paddingLeft: 8 + (h.level - 1) * 9 }}
                onClick={() => jump(h.line)}
              >
                <span className="bd-notes-navrow__label">{h.text}</span>
              </button>
              <BookmarkButton
                bookmark={{ kind: 'heading', path, heading: h.text, occurrence }}
                label={`heading ${h.text}`}
              />
            </div>
          );
        })
      ) : (
        <p className="bd-notes-side__empty">
          {path ? 'No headings in this note.' : 'Open a note to see its headings.'}
        </p>
      )}
    </section>
  );
}
