import React from 'react';

export function UtilityWingHandle(): React.ReactElement {
  return (
    <div className="flex h-full w-full items-center pl-1">
      <div className="h-[58px] w-[4px] rounded-full bg-white/30" />
    </div>
  );
}

export function UtilityWingPanel(): React.ReactElement {
  return (
    <aside className="glass h-full w-full rounded-2xl p-3 text-xs text-white/80">
      Utility Wing
    </aside>
  );
}
