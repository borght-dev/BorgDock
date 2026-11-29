const key = (vault: string | null) => `borgdock.notes.recent:${vault ?? ''}`;

export function recentNotes(vault: string | null): string[] {
  try {
    const paths: unknown = JSON.parse(localStorage.getItem(key(vault)) ?? '[]');
    return Array.isArray(paths) ? paths.filter((p) => typeof p === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberNote(vault: string | null, path: string) {
  try {
    const paths = [path, ...recentNotes(vault).filter((p) => p !== path)];
    localStorage.setItem(key(vault), JSON.stringify(paths.slice(0, 30)));
  } catch {
    // Recent notes are optional when storage is unavailable.
  }
}
