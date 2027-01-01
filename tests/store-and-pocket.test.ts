import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OosStore } from '../src/main/store';

describe('OosStore (atomic persistence, settings, clipboard, pocket, notes)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oos-store-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('merges settings with clamping and persists atomically without leftover .tmp files', () => {
    const store = new OosStore({ baseDir: tmpDir });
    const updated = store.updateSettings({
      glassBlurPx: 999,
      glassAlpha: 0.72,
      clock24Hour: true,
      hooks: { interceptWinE: false },
      weatherLocation: { name: 'Cairo', latitude: 30.04, longitude: 31.23 },
    });

    expect(updated.glassBlurPx).toBe(64);
    expect(updated.glassAlpha).toBe(0.72);
    expect(updated.clock24Hour).toBe(true);
    expect(updated.hooks.interceptWinE).toBe(false);
    expect(updated.hooks.interceptAltTab).toBe(true);

    const files = fs.readdirSync(tmpDir);
    expect(files).toContain('settings.json');
    expect(files.some((f) => f.endsWith('.tmp'))).toBe(false);

    // Reload from disk in a fresh instance
    const reloaded = new OosStore({ baseDir: tmpDir });
    expect(reloaded.getSettings().glassBlurPx).toBe(64);
    expect(reloaded.getSettings().clock24Hour).toBe(true);
    expect(reloaded.getSettings().hooks.interceptWinE).toBe(false);
    expect(reloaded.getSettings().weatherLocation.name).toBe('Cairo');
  });

  it('manages clipboard history with kind detection, dedupe, pinning, and cap preservation', () => {
    const store = new OosStore({ baseDir: tmpDir, maxClipboardItems: 5 });

    const link = store.addClipboardItem('https://open-meteo.com/en/docs');
    const color = store.addClipboardItem('#1a2b3c');
    expect(link.kind).toBe('link');
    expect(color.kind).toBe('color');

    const pinned = store.toggleClipboardPin(link.id);
    expect(pinned?.pinned).toBe(true);

    // Push more items than maxClipboardItems
    for (let i = 0; i < 8; i++) {
      store.addClipboardItem(`entry-${i}`);
    }

    const items = store.getClipboardItems();
    expect(items.length).toBeLessThanOrEqual(5);
    // Pinned item MUST still be preserved and sorted first
    expect(items[0].id).toBe(link.id);
    expect(items[0].pinned).toBe(true);

    // Adding an already existing item deduplicates rather than creating a second copy
    store.addClipboardItem('entry-7');
    const afterDedupe = store.getClipboardItems();
    expect(afterDedupe.filter((c) => c.text === 'entry-7').length).toBe(1);

    // Clear unpinned keeps only pinned entries
    store.clearUnpinnedClipboard();
    const onlyPinned = store.getClipboardItems();
    expect(onlyPinned).toHaveLength(1);
    expect(onlyPinned[0].id).toBe(link.id);

    // Persists across restarts
    const reloaded = new OosStore({ baseDir: tmpDir, maxClipboardItems: 5 });
    expect(reloaded.getClipboardItems()).toHaveLength(1);
    expect(reloaded.getClipboardItems()[0].text).toBe('https://open-meteo.com/en/docs');
  });

  it('manages Magnetic Drop Pocket files, folders, snippets, and deduplication', () => {
    const store = new OosStore({ baseDir: tmpDir });
    const sampleFile = path.join(tmpDir, 'report.png');
    const sampleDir = path.join(tmpDir, 'assets');
    fs.writeFileSync(sampleFile, Buffer.from([1, 2, 3, 4]));
    fs.mkdirSync(sampleDir);

    const added = store.addPocketFiles([sampleFile, sampleDir]);
    expect(added).toHaveLength(2);
    expect(added.find((i) => i.name === 'report.png')?.kind).toBe('image');
    expect(added.find((i) => i.name === 'report.png')?.sizeBytes).toBe(4);
    expect(added.find((i) => i.name === 'assets')?.kind).toBe('folder');

    // Adding the same file path again deduplicates instead of growing list
    store.addPocketFiles([sampleFile]);
    expect(store.getPocketItems()).toHaveLength(2);

    // Adding snippets & links
    const linkSnippet = store.addPocketSnippet('Docs', 'https://github.com/OmarHGK/O-OS');
    expect(linkSnippet.kind).toBe('link');
    expect(store.getPocketItems()).toHaveLength(3);

    // Remove and clear
    expect(store.removePocketItem(linkSnippet.id)).toBe(true);
    expect(store.getPocketItems()).toHaveLength(2);

    const reloaded = new OosStore({ baseDir: tmpDir });
    expect(reloaded.getPocketItems()).toHaveLength(2);

    reloaded.clearPocket();
    expect(reloaded.getPocketItems()).toHaveLength(0);
  });

  it('keeps Wing Scratchpad synced with O-OS Notes and persists CRUD operations', () => {
    const store = new OosStore({ baseDir: tmpDir });

    const initialPad = store.getScratchpad();
    expect(initialPad.isScratchpad).toBe(true);
    expect(initialPad.content).toBe('');

    const savedPad = store.saveScratchpad('Sprint checklist:\n- Ship O-OS');
    expect(savedPad.content).toContain('Ship O-OS');

    const created = store.createNote('Architecture', 'Glass Obsidian notes');
    expect(store.listNotes()).toHaveLength(2);
    // Scratchpad is always listed first
    expect(store.listNotes()[0].isScratchpad).toBe(true);
    expect(store.listNotes()[0].content).toContain('Ship O-OS');

    // Updating scratchpad through regular updateNote syncs back to getScratchpad
    store.updateNote(initialPad.id, { content: 'Updated from Notes app' });
    expect(store.getScratchpad().content).toBe('Updated from Notes app');

    // Updating & removing regular note
    const renamed = store.updateNote(created.id, { title: 'Updated Arch', pinned: true });
    expect(renamed?.title).toBe('Updated Arch');
    expect(renamed?.pinned).toBe(true);

    expect(store.removeNote(created.id)).toBe(true);
    expect(store.listNotes()).toHaveLength(1);

    // Reload verifies persistence
    const reloaded = new OosStore({ baseDir: tmpDir });
    expect(reloaded.getScratchpad().content).toBe('Updated from Notes app');
  });

  it('persists workspace window assignments', () => {
    const store = new OosStore({ baseDir: tmpDir });
    const state = store.getWorkspacesState();
    expect(state.activeWorkspaceId).toBe('work');
    expect(state.workspaces.map((w) => w.name)).toEqual([
      '1 · Work',
      '2 · Study',
      '3 · Chill',
    ]);

    state.activeWorkspaceId = 'study';
    state.workspaces[1].hwnds = ['0x001A04B2'];
    state.workspaces[1].splitRatio = 68;
    store.saveWorkspacesState(state);

    const reloaded = new OosStore({ baseDir: tmpDir });
    const loadedState = reloaded.getWorkspacesState();
    expect(loadedState.activeWorkspaceId).toBe('study');
    expect(loadedState.workspaces[1].hwnds).toEqual(['0x001A04B2']);
    expect(loadedState.workspaces[1].splitRatio).toBe(68);
  });
});
