import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  ClipboardItem,
  ClipboardItemKind,
  NoteDoc,
  PocketItem,
  PocketItemKind,
  WorkspaceId,
  WorkspaceInfo,
} from '../shared/ipc-types';
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  type DeepPartial,
  type OosSettings,
} from '../shared/settings-schema';

export interface PersistedWorkspacesState {
  activeWorkspaceId: WorkspaceId;
  workspaces: WorkspaceInfo[];
}

export interface OosStoreOptions {
  baseDir?: string;
  maxClipboardItems?: number;
  maxPocketItems?: number;
}

const SCRATCHPAD_ID = 'scratchpad';

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.svg',
  '.ico',
  '.avif',
]);

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.ts': 'text/typescript',
  '.tsx': 'text/typescript',
  '.js': 'text/javascript',
  '.jsx': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.zip': 'application/zip',
};

export function createDefaultWorkspacesState(): PersistedWorkspacesState {
  return {
    activeWorkspaceId: 'work',
    workspaces: [
      {
        id: 'work',
        index: 1,
        name: '1 · Work',
        hwnds: [],
        splitLeftHwnd: null,
        splitRightHwnd: null,
        splitRatio: 50,
        layoutMode: 'desktop',
      },
      {
        id: 'study',
        index: 2,
        name: '2 · Study',
        hwnds: [],
        splitLeftHwnd: null,
        splitRightHwnd: null,
        splitRatio: 50,
        layoutMode: 'desktop',
      },
      {
        id: 'chill',
        index: 3,
        name: '3 · Chill',
        hwnds: [],
        splitLeftHwnd: null,
        splitRightHwnd: null,
        splitRatio: 50,
        layoutMode: 'desktop',
      },
    ],
  };
}

function defaultScratchpadNote(): NoteDoc {
  const now = Date.now();
  return {
    id: SCRATCHPAD_ID,
    title: 'Quick Scratchpad',
    content: '',
    pinned: true,
    isScratchpad: true,
    createdAt: now,
    updatedAt: now,
  };
}

function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function inferClipboardKind(text: string): ClipboardItemKind {
  const trimmed = text.trim();
  if (/^https?:\/\/\S+$/i.test(trimmed)) return 'link';
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) return 'color';
  if (
    trimmed.includes('\n') &&
    (/[{}();]/.test(trimmed) ||
      /^\s*(import|export|const|let|function|class|def|public|private)\b/m.test(trimmed))
  ) {
    return 'code';
  }
  return 'text';
}

function normalizePathKey(filePath: string): string {
  return path.resolve(filePath).toLowerCase();
}

export class OosStore {
  readonly baseDir: string;
  private readonly maxClipboardItems: number;
  private readonly maxPocketItems: number;

  private settings: OosSettings;
  private clipboard: ClipboardItem[];
  private pocket: PocketItem[];
  private notes: NoteDoc[];
  private workspaces: PersistedWorkspacesState;

  constructor(options: OosStoreOptions = {}) {
    const appData =
      process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    this.baseDir = options.baseDir ?? path.join(appData, 'O-OS');
    this.maxClipboardItems = Math.max(5, options.maxClipboardItems ?? 100);
    this.maxPocketItems = Math.max(5, options.maxPocketItems ?? 40);

    fs.mkdirSync(this.baseDir, { recursive: true });

    this.settings = this.loadSettings();
    this.clipboard = this.loadClipboard();
    this.pocket = this.loadPocket();
    this.notes = this.loadNotes();
    this.workspaces = this.loadWorkspaces();
  }

  private filePath(name: string): string {
    return path.join(this.baseDir, name);
  }

  private readJsonSafe<T>(name: string, fallback: T): T {
    const target = this.filePath(name);
    if (!fs.existsSync(target)) {
      return fallback;
    }
    try {
      const raw = fs.readFileSync(target, 'utf8');
      if (!raw.trim()) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJsonAtomic(name: string, value: unknown): void {
    fs.mkdirSync(this.baseDir, { recursive: true });
    const target = this.filePath(name);
    const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const serialized = `${JSON.stringify(value, null, 2)}\n`;

    try {
      fs.writeFileSync(tmp, serialized, 'utf8');
      try {
        fs.renameSync(tmp, target);
      } catch (renameErr) {
        // Windows rename fallback when antivirus/indexer briefly holds the target file
        const code = (renameErr as NodeJS.ErrnoException)?.code;
        if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') {
          fs.copyFileSync(tmp, target);
          fs.unlinkSync(tmp);
        } else {
          throw renameErr;
        }
      }
    } catch (err) {
      if (fs.existsSync(tmp)) {
        try {
          fs.unlinkSync(tmp);
        } catch {
          // ignore cleanup failure
        }
      }
      throw err;
    }
  }

  // ============================================================================
  // Settings
  // ============================================================================

  private loadSettings(): OosSettings {
    const parsed = this.readJsonSafe<DeepPartial<OosSettings> | null>(
      'settings.json',
      null
    );
    return mergeSettings(DEFAULT_SETTINGS, parsed ?? undefined);
  }

  getSettings(): OosSettings {
    return mergeSettings(this.settings);
  }

  updateSettings(patch: DeepPartial<OosSettings>): OosSettings {
    this.settings = mergeSettings(this.settings, patch);
    this.writeJsonAtomic('settings.json', this.settings);
    return this.getSettings();
  }

  // ============================================================================
  // Clipboard History (pinned preserved, unpinned capped)
  // ============================================================================

  private loadClipboard(): ClipboardItem[] {
    const raw = this.readJsonSafe<ClipboardItem[]>('clipboard.json', []);
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        typeof item.text === 'string' &&
        typeof item.createdAt === 'number'
    );
  }

  private enforceClipboardCap(): void {
    const pinned: ClipboardItem[] = [];
    const unpinned: ClipboardItem[] = [];

    for (const item of this.clipboard) {
      if (item.pinned) pinned.push(item);
      else unpinned.push(item);
    }

    // Pinned items are NEVER dropped by the history cap; cap unpinned to keep total within limit
    const allowedUnpinned = Math.max(0, this.maxClipboardItems - pinned.length);
    const trimmedUnpinned = unpinned.slice(0, allowedUnpinned);

    this.clipboard = [...pinned, ...trimmedUnpinned].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.createdAt - a.createdAt;
    });
  }

  private persistClipboard(): void {
    this.enforceClipboardCap();
    this.writeJsonAtomic('clipboard.json', this.clipboard);
  }

  getClipboardItems(): ClipboardItem[] {
    return this.clipboard.map((item) => ({ ...item }));
  }

  addClipboardItem(
    input:
      | string
      | (Partial<ClipboardItem> & {
          text: string;
        })
  ): ClipboardItem {
    const normalized =
      typeof input === 'string'
        ? {
            text: input,
            kind: inferClipboardKind(input),
          }
        : {
            ...input,
            kind: input.kind ?? inferClipboardKind(input.text),
          };

    const now = normalized.createdAt ?? Date.now();
    const existingIdx = this.clipboard.findIndex(
      (existing) =>
        existing.text === normalized.text &&
        existing.imagePath === normalized.imagePath &&
        existing.kind === normalized.kind
    );

    if (existingIdx !== -1) {
      const existing = this.clipboard[existingIdx];
      const updated: ClipboardItem = {
        ...existing,
        preview: normalized.preview ?? existing.preview,
        createdAt: now,
      };
      this.clipboard.splice(existingIdx, 1);
      this.clipboard.unshift(updated);
      this.persistClipboard();
      return { ...updated };
    }

    const item: ClipboardItem = {
      id: normalized.id ?? createId('clip'),
      kind: normalized.kind,
      text: normalized.text,
      preview:
        normalized.preview ??
        (normalized.text.length > 160
          ? `${normalized.text.slice(0, 160)}…`
          : normalized.text),
      imagePath: normalized.imagePath,
      pinned: Boolean(normalized.pinned),
      createdAt: now,
    };

    this.clipboard.unshift(item);
    this.persistClipboard();
    return { ...item };
  }

  toggleClipboardPin(id: string): ClipboardItem | null {
    const found = this.clipboard.find((item) => item.id === id);
    if (!found) return null;
    found.pinned = !found.pinned;
    this.persistClipboard();
    return { ...found };
  }

  removeClipboardItem(id: string): boolean {
    const before = this.clipboard.length;
    this.clipboard = this.clipboard.filter((item) => item.id !== id);
    if (this.clipboard.length === before) return false;
    this.persistClipboard();
    return true;
  }

  clearUnpinnedClipboard(): void {
    this.clipboard = this.clipboard.filter((item) => item.pinned);
    this.persistClipboard();
  }

  // ============================================================================
  // Magnetic Drop Pocket
  // ============================================================================

  private loadPocket(): PocketItem[] {
    const raw = this.readJsonSafe<PocketItem[]>('pocket.json', []);
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (item) => item && typeof item.id === 'string' && typeof item.name === 'string'
    );
  }

  private persistPocket(): void {
    if (this.pocket.length > this.maxPocketItems) {
      this.pocket = this.pocket.slice(0, this.maxPocketItems);
    }
    this.writeJsonAtomic('pocket.json', this.pocket);
  }

  getPocketItems(): PocketItem[] {
    return this.pocket.map((item) => ({ ...item }));
  }

  getPocketItemById(id: string): PocketItem | null {
    const found = this.pocket.find((item) => item.id === id);
    return found ? { ...found } : null;
  }

  addPocketFiles(paths: string[]): PocketItem[] {
    const added: PocketItem[] = [];
    const now = Date.now();

    for (const rawPath of paths) {
      if (!rawPath || typeof rawPath !== 'string') continue;
      const resolved = path.resolve(rawPath);
      const key = normalizePathKey(resolved);

      const existingIdx = this.pocket.findIndex(
        (item) => item.path && normalizePathKey(item.path) === key
      );
      if (existingIdx !== -1) {
        const existing = this.pocket[existingIdx];
        existing.createdAt = now;
        this.pocket.splice(existingIdx, 1);
        this.pocket.unshift(existing);
        added.push({ ...existing });
        continue;
      }

      let kind: PocketItemKind = 'file';
      let sizeBytes: number | undefined;
      const ext = path.extname(resolved).toLowerCase();
      const mimeType = MIME_BY_EXT[ext];

      try {
        const stat = fs.statSync(resolved);
        if (stat.isDirectory()) {
          kind = 'folder';
        } else {
          sizeBytes = stat.size;
          if (IMAGE_EXTENSIONS.has(ext)) {
            kind = 'image';
          }
        }
      } catch {
        if (IMAGE_EXTENSIONS.has(ext)) {
          kind = 'image';
        }
      }

      const item: PocketItem = {
        id: createId('pkt'),
        name: path.basename(resolved) || resolved,
        kind,
        path: resolved,
        sizeBytes,
        mimeType,
        createdAt: now,
      };

      this.pocket.unshift(item);
      added.push({ ...item });
    }

    this.persistPocket();
    return added;
  }

  addPocketSnippet(
    name: string,
    content: string,
    kind?: PocketItemKind
  ): PocketItem {
    const trimmedContent = content.trim();
    const resolvedKind: PocketItemKind =
      kind ?? (/^https?:\/\/\S+$/i.test(trimmedContent) ? 'link' : 'snippet');

    const existingIdx = this.pocket.findIndex(
      (item) =>
        !item.path &&
        item.content === content &&
        item.kind === resolvedKind
    );

    const now = Date.now();
    if (existingIdx !== -1) {
      const existing = this.pocket[existingIdx];
      existing.name = name || existing.name;
      existing.createdAt = now;
      this.pocket.splice(existingIdx, 1);
      this.pocket.unshift(existing);
      this.persistPocket();
      return { ...existing };
    }

    const item: PocketItem = {
      id: createId('pkt'),
      name: name || (resolvedKind === 'link' ? trimmedContent : 'Snippet'),
      kind: resolvedKind,
      content,
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      createdAt: now,
    };

    this.pocket.unshift(item);
    this.persistPocket();
    return { ...item };
  }

  removePocketItem(id: string): boolean {
    const before = this.pocket.length;
    this.pocket = this.pocket.filter((item) => item.id !== id);
    if (this.pocket.length === before) return false;
    this.persistPocket();
    return true;
  }

  clearPocket(): void {
    this.pocket = [];
    this.persistPocket();
  }

  // ============================================================================
  // Notes & Wing Scratchpad Sync
  // ============================================================================

  private loadNotes(): NoteDoc[] {
    const raw = this.readJsonSafe<NoteDoc[]>('notes.json', []);
    const valid = Array.isArray(raw)
      ? raw.filter(
          (note) =>
            note &&
            typeof note.id === 'string' &&
            typeof note.title === 'string' &&
            typeof note.content === 'string'
        )
      : [];

    const hasScratchpad = valid.some(
      (note) => note.id === SCRATCHPAD_ID || note.isScratchpad
    );
    if (!hasScratchpad) {
      valid.unshift(defaultScratchpadNote());
    }
    return valid;
  }

  private persistNotes(): void {
    this.writeJsonAtomic('notes.json', this.notes);
  }

  private ensureScratchpadRef(): NoteDoc {
    let pad = this.notes.find(
      (note) => note.id === SCRATCHPAD_ID || note.isScratchpad
    );
    if (!pad) {
      pad = defaultScratchpadNote();
      this.notes.unshift(pad);
      this.persistNotes();
    }
    return pad;
  }

  listNotes(): NoteDoc[] {
    this.ensureScratchpadRef();
    return this.notes
      .map((note) => ({ ...note }))
      .sort((a, b) => {
        if (Boolean(a.isScratchpad) !== Boolean(b.isScratchpad)) {
          return a.isScratchpad ? -1 : 1;
        }
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
  }

  getScratchpad(): NoteDoc {
    return { ...this.ensureScratchpadRef() };
  }

  saveScratchpad(content: string): NoteDoc {
    const pad = this.ensureScratchpadRef();
    pad.content = content;
    pad.updatedAt = Date.now();
    this.persistNotes();
    return { ...pad };
  }

  createNote(title = 'Untitled Note', content = ''): NoteDoc {
    const now = Date.now();
    const note: NoteDoc = {
      id: createId('note'),
      title: title.trim() || 'Untitled Note',
      content,
      pinned: false,
      isScratchpad: false,
      createdAt: now,
      updatedAt: now,
    };
    this.notes.unshift(note);
    this.persistNotes();
    return { ...note };
  }

  updateNote(
    id: string,
    patch: Partial<Pick<NoteDoc, 'title' | 'content' | 'pinned'>>
  ): NoteDoc | null {
    const note = this.notes.find((n) => n.id === id);
    if (!note) return null;

    if (typeof patch.title === 'string') {
      note.title = patch.title;
    }
    if (typeof patch.content === 'string') {
      note.content = patch.content;
    }
    if (typeof patch.pinned === 'boolean' && !note.isScratchpad) {
      note.pinned = patch.pinned;
    }
    note.updatedAt = Date.now();
    this.persistNotes();
    return { ...note };
  }

  removeNote(id: string): boolean {
    const target = this.notes.find((n) => n.id === id);
    if (!target) return false;
    if (target.isScratchpad || target.id === SCRATCHPAD_ID) {
      // Scratchpad stays anchored; clearing its content instead of removing
      target.content = '';
      target.updatedAt = Date.now();
      this.persistNotes();
      return true;
    }
    this.notes = this.notes.filter((n) => n.id !== id);
    this.persistNotes();
    return true;
  }

  // ============================================================================
  // Workspaces Window Assignments
  // ============================================================================

  private loadWorkspaces(): PersistedWorkspacesState {
    const defaults = createDefaultWorkspacesState();
    const raw = this.readJsonSafe<Partial<PersistedWorkspacesState> | null>(
      'workspaces.json',
      null
    );
    if (!raw || !Array.isArray(raw.workspaces)) {
      return defaults;
    }

    const byId = new Map<WorkspaceId, WorkspaceInfo>();
    for (const ws of raw.workspaces) {
      if (ws && (ws.id === 'work' || ws.id === 'study' || ws.id === 'chill')) {
        byId.set(ws.id, {
          ...ws,
          hwnds: Array.isArray(ws.hwnds) ? [...ws.hwnds] : [],
          splitLeftHwnd: typeof ws.splitLeftHwnd === 'string' ? ws.splitLeftHwnd : null,
          splitRightHwnd:
            typeof ws.splitRightHwnd === 'string' ? ws.splitRightHwnd : null,
          splitRatio:
            typeof ws.splitRatio === 'number' && Number.isFinite(ws.splitRatio)
              ? Math.min(75, Math.max(25, ws.splitRatio))
              : 50,
          layoutMode: ws.layoutMode ?? 'desktop',
        });
      }
    }

    const mergedWorkspaces = defaults.workspaces.map((def) => {
      const saved = byId.get(def.id);
      return saved ? { ...def, ...saved, index: def.index, name: def.name } : def;
    });

    const activeWorkspaceId: WorkspaceId =
      raw.activeWorkspaceId === 'work' ||
      raw.activeWorkspaceId === 'study' ||
      raw.activeWorkspaceId === 'chill'
        ? raw.activeWorkspaceId
        : 'work';

    return {
      activeWorkspaceId,
      workspaces: mergedWorkspaces,
    };
  }

  getWorkspacesState(): PersistedWorkspacesState {
    return {
      activeWorkspaceId: this.workspaces.activeWorkspaceId,
      workspaces: this.workspaces.workspaces.map((ws) => ({
        ...ws,
        hwnds: [...ws.hwnds],
      })),
    };
  }

  saveWorkspacesState(state: PersistedWorkspacesState): void {
    this.workspaces = {
      activeWorkspaceId: state.activeWorkspaceId,
      workspaces: state.workspaces.map((ws) => ({
        ...ws,
        hwnds: [...ws.hwnds],
      })),
    };
    this.writeJsonAtomic('workspaces.json', this.workspaces);
  }
}
