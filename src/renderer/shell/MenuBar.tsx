import React from 'react';

export function MenuBar(): React.ReactElement {
  return (
    <header className="menubar w-full select-none">
      <div className="flex items-center gap-3">
        <span className="font-semibold tracking-tight text-white/95">O-OS</span>
      </div>
      <div className="island rounded-b-2xl px-4 py-1 text-xs text-white/70">
        Dynamic Island
      </div>
      <div className="mono text-xs text-white/75">00:00</div>
    </header>
  );
}
