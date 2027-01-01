import React from 'react';

export function SplitSeam(): React.ReactElement {
  return (
    <div className="flex h-full w-full cursor-col-resize items-center justify-center">
      <div className="h-12 w-1 rounded-full bg-white/25" />
    </div>
  );
}
