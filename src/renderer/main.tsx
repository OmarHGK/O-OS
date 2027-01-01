import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { ShellViewName } from '@shared/ipc-types';
import type { OosSettings } from '@shared/settings-schema';
import './styles/index.css';

import { MenuBar } from './shell/MenuBar';
import { UtilityWingHandle, UtilityWingPanel } from './shell/UtilityWing';
import { CosineDock } from './shell/CosineDock';
import { SplitSeam } from './shell/SplitSeam';
import { ControlCenter } from './shell/ControlCenter';
import { Spotlight } from './shell/Spotlight';
import { AltTabSwitcher } from './shell/AltTabSwitcher';
import { Launchpad } from './shell/Launchpad';

import { FinderApp } from './apps/FinderApp';
import { QuickLookApp } from './apps/QuickLookApp';
import { ActivitySettingsApp } from './apps/ActivitySettingsApp';
import { NotesApp } from './apps/NotesApp';
import { CalculatorApp } from './apps/CalculatorApp';

function resolveView(): ShellViewName {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('view') ?? 'menubar';
  const validViews: ReadonlySet<ShellViewName> = new Set<ShellViewName>([
    'menubar',
    'wing-handle',
    'wing-panel',
    'dock',
    'split-seam',
    'control-center',
    'spotlight',
    'alt-tab',
    'launchpad',
    'finder',
    'quick-look',
    'activity-settings',
    'notes',
    'calculator',
  ]);
  return validViews.has(raw as ShellViewName) ? (raw as ShellViewName) : 'menubar';
}

function applyGlassSettings(settings: OosSettings): void {
  const root = document.documentElement;
  root.style.setProperty('--glass-blur', `${settings.glassBlurPx}px`);
  root.style.setProperty('--glass-alpha', String(settings.glassAlpha));
  root.style.setProperty('--menubar-height', `${settings.menuBarHeightPx}px`);
  root.style.setProperty('--split-gap', `${settings.splitGapPx}px`);
}

function renderView(view: ShellViewName): React.ReactElement {
  switch (view) {
    case 'menubar':
      return <MenuBar />;
    case 'wing-handle':
      return <UtilityWingHandle />;
    case 'wing-panel':
      return <UtilityWingPanel />;
    case 'dock':
      return <CosineDock />;
    case 'split-seam':
      return <SplitSeam />;
    case 'control-center':
      return <ControlCenter />;
    case 'spotlight':
      return <Spotlight />;
    case 'alt-tab':
      return <AltTabSwitcher />;
    case 'launchpad':
      return <Launchpad />;
    case 'finder':
      return <FinderApp />;
    case 'quick-look':
      return <QuickLookApp />;
    case 'activity-settings':
      return <ActivitySettingsApp />;
    case 'notes':
      return <NotesApp />;
    case 'calculator':
      return <CalculatorApp />;
  }
}

function RootRouter(): React.ReactElement {
  const view = resolveView();

  useEffect(() => {
    document.documentElement.dataset.view = view;
    if (!window.oos) return;

    void window.oos.shell
      .getSettings()
      .then(applyGlassSettings)
      .catch(() => {
        // Ignore if main process handler is not yet mounted in early scaffold
      });

    const unsub = window.oos.onEvent('settings.changed', applyGlassSettings);
    return () => unsub();
  }, [view]);

  return renderView(view);
}

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <React.StrictMode>
      <RootRouter />
    </React.StrictMode>
  );
}
