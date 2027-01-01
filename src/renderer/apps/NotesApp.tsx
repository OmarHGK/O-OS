import React from 'react';

export function NotesApp(): React.ReactElement {
  return (
    <div className="flex h-full w-full overflow-hidden rounded-xl border border-white/10">
      <aside className="app-sidebar w-56 p-3 text-xs text-white/75">O-OS Notes</aside>
      <main className="app-body flex-1 p-4 text-sm text-white/90">Scratchpad</main>
    </div>
  );
}
