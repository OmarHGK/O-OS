import React from 'react';

export function ActivitySettingsApp(): React.ReactElement {
  return (
    <div className="flex h-full w-full overflow-hidden rounded-xl border border-white/10">
      <aside className="app-sidebar w-52 p-3 text-xs text-white/75">
        Activity &amp; Settings
      </aside>
      <main className="app-body flex-1 p-4 text-sm text-white/90">System Overview</main>
    </div>
  );
}
