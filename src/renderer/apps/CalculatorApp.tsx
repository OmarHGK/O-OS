import React from 'react';

export function CalculatorApp(): React.ReactElement {
  return (
    <main className="glass flex h-full w-full flex-col justify-between rounded-2xl p-4 text-white/90">
      <div className="mono text-right text-3xl font-light">0</div>
    </main>
  );
}
