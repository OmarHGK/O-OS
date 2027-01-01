import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Code2,
  Columns3,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Folder,
  FolderPlus,
  GripVertical,
  HardDrive,
  Home,
  Image as ImageIcon,
  Inbox,
  LayoutGrid,
  List,
  Monitor,
  Pencil,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { FsEntry, FsQuickLocation, PocketItem } from '@shared/ipc-types';
import { fuzzyFilter } from '@shared/math-fuzzy';
import {
  FileTypeBadge,
  MarkdownRenderer,
  TrafficLights,
  classifyFile,
  formatBytes,
  formatRelativeTime,
  getBaseName,
  getKindLabel,
  getParentDir,
  toLocalFileUrl,
} from './shared';

// ============================================================================
// Types & Preview Fallback Data (used only when window.oos is unavailable)
// ============================================================================

type FinderViewMode = 'columns' | 'list' | 'grid';
type SortField = 'name' | 'modifiedAt' | 'sizeBytes' | 'kind';
type SortDir = 'asc' | 'desc';

interface FinderTab {
  id: string;
  title: string;
  path: string;
  history: string[];
  historyIndex: number;
  selectedPath: string | null;
}

interface MillerColumn {
  path: string;
  entries: FsEntry[];
  loading: boolean;
  error?: string;
}

interface ContextMenuState {
  x: number;
  y: number;
  entry: FsEntry | null;
  dirPath: string;
}

interface FsClipboard {
  mode: 'copy' | 'cut';
  paths: string[];
}

const NOW = Date.now();

const FALLBACK_LOCATIONS: FsQuickLocation[] = [
  { id: 'home', name: 'Home', path: 'C:\\Users\\Omar' },
  { id: 'desktop', name: 'Desktop', path: 'C:\\Users\\Omar\\Desktop' },
  { id: 'documents', name: 'Documents', path: 'C:\\Users\\Omar\\Documents' },
  { id: 'downloads', name: 'Downloads', path: 'C:\\Users\\Omar\\Downloads' },
  { id: 'pictures', name: 'Pictures', path: 'C:\\Users\\Omar\\Pictures' },
  { id: 'screenshots', name: 'Screenshots', path: 'C:\\Users\\Omar\\Pictures\\Screenshots' },
  { id: 'drive-c', name: 'Local Disk (C:)', path: 'C:\\' },
  { id: 'drive-d', name: 'Projects (D:)', path: 'D:\\' },
];

const FALLBACK_FS: Record<string, FsEntry[]> = {
  'C:\\Users\\Omar': [
    { name: 'Desktop', path: 'C:\\Users\\Omar\\Desktop', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 120_000, createdAt: NOW - 86_400_000 * 30, isHidden: false },
    { name: 'Documents', path: 'C:\\Users\\Omar\\Documents', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 900_000, createdAt: NOW - 86_400_000 * 30, isHidden: false },
    { name: 'Downloads', path: 'C:\\Users\\Omar\\Downloads', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 180_000, createdAt: NOW - 86_400_000 * 30, isHidden: false },
    { name: 'Pictures', path: 'C:\\Users\\Omar\\Pictures', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 3_600_000, createdAt: NOW - 86_400_000 * 30, isHidden: false },
  ],
  'C:\\Users\\Omar\\Desktop': [
    { name: 'O-OS', path: 'D:\\O-OS', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 60_000, createdAt: NOW - 86_400_000 * 5, isHidden: false },
    { name: 'Architecture.md', path: 'C:\\Users\\Omar\\Desktop\\Architecture.md', kind: 'file', extension: '.md', sizeBytes: 6240, modifiedAt: NOW - 300_000, createdAt: NOW - 86_400_000, isHidden: false },
  ],
  'C:\\Users\\Omar\\Documents': [
    { name: 'O-OS', path: 'D:\\O-OS', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 60_000, createdAt: NOW - 86_400_000 * 5, isHidden: false },
    { name: 'Japanese Study', path: 'C:\\Users\\Omar\\Documents\\Japanese Study', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 86_400_000 * 2, createdAt: NOW - 86_400_000 * 20, isHidden: false },
    { name: 'Queueing Theory', path: 'C:\\Users\\Omar\\Documents\\Queueing Theory', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 86_400_000 * 4, createdAt: NOW - 86_400_000 * 15, isHidden: false },
  ],
  'C:\\Users\\Omar\\Documents\\Japanese Study': [
    { name: 'Kanji_N4_Sheet.pdf', path: 'C:\\Users\\Omar\\Documents\\Japanese Study\\Kanji_N4_Sheet.pdf', kind: 'file', extension: '.pdf', sizeBytes: 3_984_588, modifiedAt: NOW - 86_400_000 * 2, createdAt: NOW - 86_400_000 * 10, isHidden: false },
    { name: 'Vocab_Notes.md', path: 'C:\\Users\\Omar\\Documents\\Japanese Study\\Vocab_Notes.md', kind: 'file', extension: '.md', sizeBytes: 4_310, modifiedAt: NOW - 86_400_000 * 3, createdAt: NOW - 86_400_000 * 10, isHidden: false },
  ],
  'C:\\Users\\Omar\\Documents\\Queueing Theory': [
    { name: 'Lecture_07.pdf', path: 'C:\\Users\\Omar\\Documents\\Queueing Theory\\Lecture_07.pdf', kind: 'file', extension: '.pdf', sizeBytes: 5_347_737, modifiedAt: NOW - 86_400_000 * 5, createdAt: NOW - 86_400_000 * 15, isHidden: false },
    { name: 'Simulation.py', path: 'C:\\Users\\Omar\\Documents\\Queueing Theory\\Simulation.py', kind: 'file', extension: '.py', sizeBytes: 3_482, modifiedAt: NOW - 86_400_000 * 5, createdAt: NOW - 86_400_000 * 15, isHidden: false },
  ],
  'C:\\Users\\Omar\\Downloads': [
    { name: 'HW4_Solutions.pdf', path: 'C:\\Users\\Omar\\Downloads\\HW4_Solutions.pdf', kind: 'file', extension: '.pdf', sizeBytes: 4_404_019, modifiedAt: NOW - 840_000, createdAt: NOW - 840_000, isHidden: false },
    { name: 'Screenshot_1748.png', path: 'C:\\Users\\Omar\\Downloads\\Screenshot_1748.png', kind: 'file', extension: '.png', sizeBytes: 1_677_721, modifiedAt: NOW - 120_000, createdAt: NOW - 120_000, isHidden: false },
    { name: 'dataset_clean.csv', path: 'C:\\Users\\Omar\\Downloads\\dataset_clean.csv', kind: 'file', extension: '.csv', sizeBytes: 860_160, modifiedAt: NOW - 3_600_000, createdAt: NOW - 3_600_000, isHidden: false },
  ],
  'C:\\Users\\Omar\\Pictures': [
    { name: 'Screenshots', path: 'C:\\Users\\Omar\\Pictures\\Screenshots', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 120_000, createdAt: NOW - 86_400_000 * 30, isHidden: false },
    { name: 'Desktop_Mockup.png', path: 'C:\\Users\\Omar\\Pictures\\Desktop_Mockup.png', kind: 'file', extension: '.png', sizeBytes: 2_516_582, modifiedAt: NOW - 2_400_000, createdAt: NOW - 86_400_000, isHidden: false },
  ],
  'C:\\Users\\Omar\\Pictures\\Screenshots': [
    { name: 'Screenshot_1748.png', path: 'C:\\Users\\Omar\\Pictures\\Screenshots\\Screenshot_1748.png', kind: 'file', extension: '.png', sizeBytes: 1_677_721, modifiedAt: NOW - 120_000, createdAt: NOW - 120_000, isHidden: false },
  ],
  'D:\\': [
    { name: 'O-OS', path: 'D:\\O-OS', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 60_000, createdAt: NOW - 86_400_000 * 5, isHidden: false },
  ],
  'D:\\O-OS': [
    { name: 'native', path: 'D:\\O-OS\\native', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 180_000, createdAt: NOW - 86_400_000 * 5, isHidden: false },
    { name: 'src', path: 'D:\\O-OS\\src', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 60_000, createdAt: NOW - 86_400_000 * 5, isHidden: false },
    { name: 'package.json', path: 'D:\\O-OS\\package.json', kind: 'file', extension: '.json', sizeBytes: 1_945, modifiedAt: NOW - 3_600_000, createdAt: NOW - 86_400_000 * 5, isHidden: false },
    { name: 'Architecture.md', path: 'D:\\O-OS\\Architecture.md', kind: 'file', extension: '.md', sizeBytes: 6_240, modifiedAt: NOW - 300_000, createdAt: NOW - 86_400_000 * 4, isHidden: false },
  ],
  'D:\\O-OS\\native': [
    { name: 'AcrylicHelper.cs', path: 'D:\\O-OS\\native\\AcrylicHelper.cs', kind: 'file', extension: '.cs', sizeBytes: 18_432, modifiedAt: NOW - 240_000, createdAt: NOW - 86_400_000 * 4, isHidden: false },
    { name: 'WindowManager.cs', path: 'D:\\O-OS\\native\\WindowManager.cs', kind: 'file', extension: '.cs', sizeBytes: 24_810, modifiedAt: NOW - 480_000, createdAt: NOW - 86_400_000 * 4, isHidden: false },
  ],
  'D:\\O-OS\\src': [
    { name: 'FinderApp.tsx', path: 'D:\\O-OS\\src\\FinderApp.tsx', kind: 'file', extension: '.tsx', sizeBytes: 22_140, modifiedAt: NOW - 60_000, createdAt: NOW - 86_400_000 * 2, isHidden: false },
  ],
  'C:\\': [
    { name: 'Users', path: 'C:\\Users', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 86_400_000, createdAt: NOW - 86_400_000 * 100, isHidden: false },
  ],
  'C:\\Users': [
    { name: 'Omar', path: 'C:\\Users\\Omar', kind: 'directory', extension: '', sizeBytes: 0, modifiedAt: NOW - 120_000, createdAt: NOW - 86_400_000 * 100, isHidden: false },
  ],
};

const FALLBACK_TEXT_PREVIEWS: Record<string, string> = {
  'AcrylicHelper.cs':
    'public static void EnableAcrylic(IntPtr hwnd) {\n  // Native Windows 10 DWM Acrylic Glass\n  var policy = new AccentPolicy {\n    AccentState = ACCENT_ENABLE_ACRYLICBLURBEHIND,\n    GradientColor = 0x99121622\n  };\n  SetWindowCompositionAttribute(hwnd, ref data);\n}',
  'Architecture.md':
    '# O-OS // Sequoia Obsidian\n\n- Zero Windows system file patching\n- Real DWM Acrylic + 256x256 Jumbo Icons\n- Native O-OS Finder (Miller Columns + Quick Look)\n- Dynamic Island Magnetic Drop Pocket',
  'package.json':
    '{\n  "name": "o-os",\n  "version": "0.1.0",\n  "main": "dist-electron/main/index.js"\n}',
  'Simulation.py':
    'import random\n\ndef simulate_mm1(lam: float, mu: float, n: int = 10000) -> float:\n    return lam / (mu * (mu - lam))\n',
  'Vocab_Notes.md':
    '# Chapter 7 Vocabulary\n\n- 静か (しずか) — quiet, calm\n- 透明 (とうめい) — transparent\n- 光 (ひかり) — light',
  'dataset_clean.csv':
    'timestamp,arrival_rate,service_rate,wait_ms\n09:00,4.2,6.0,118\n09:05,4.8,6.0,164\n09:10,5.1,6.0,210',
};

function isDriveLocation(loc: FsQuickLocation): boolean {
  return loc.id.startsWith('drive') || /^[a-zA-Z]:\\?$/.test(loc.path.trim());
}

function getLocationIcon(id: string): React.ReactElement {
  const props = { size: 14, strokeWidth: 1.65 };
  switch (id) {
    case 'home':
      return <Home {...props} />;
    case 'desktop':
      return <Monitor {...props} />;
    case 'documents':
      return <FileText {...props} />;
    case 'downloads':
      return <Download {...props} />;
    case 'pictures':
    case 'screenshots':
      return <ImageIcon {...props} />;
    default:
      return id.startsWith('drive') ? <HardDrive {...props} /> : <Folder {...props} />;
  }
}

function normalizePath(p: string): string {
  const trimmed = p.trim();
  if (/^[a-zA-Z]:$/.test(trimmed)) return `${trimmed}\\`;
  if (/^[a-zA-Z]:\\+$/.test(trimmed)) return `${trimmed.slice(0, 2)}\\`;
  return trimmed.replace(/[\\/]+$/, '') || trimmed;
}

function parseBreadcrumbs(dirPath: string): Array<{ label: string; path: string }> {
  const clean = normalizePath(dirPath);
  const parts = clean.split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0) return [{ label: clean, path: clean }];

  const crumbs: Array<{ label: string; path: string }> = [];
  let acc = '';
  parts.forEach((part, idx) => {
    if (idx === 0 && /^[a-zA-Z]:$/.test(part)) {
      acc = `${part}\\`;
      crumbs.push({ label: part, path: acc });
    } else if (idx === 0) {
      acc = part;
      crumbs.push({ label: part, path: acc });
    } else {
      acc = acc.endsWith('\\') ? `${acc}${part}` : `${acc}\\${part}`;
      crumbs.push({ label: part, path: acc });
    }
  });
  return crumbs;
}

function isDescendantOrSame(parent: string, child: string): boolean {
  const p = normalizePath(parent).toLowerCase();
  const c = normalizePath(child).toLowerCase();
  if (p === c) return true;
  const prefix = p.endsWith('\\') ? p : `${p}\\`;
  return c.startsWith(prefix);
}

let tabCounter = 1;
function createTab(dirPath: string): FinderTab {
  const norm = normalizePath(dirPath);
  return {
    id: `tab-${tabCounter++}`,
    title: getBaseName(norm) || norm,
    path: norm,
    history: [norm],
    historyIndex: 0,
    selectedPath: null,
  };
}

// ============================================================================
// Finder Component
// ============================================================================

export function FinderApp(): React.ReactElement {
  const isElectron = typeof window !== 'undefined' && Boolean(window.oos?.fs);

  // Sidebar locations & Island Drop Pocket
  const [locations, setLocations] = useState<FsQuickLocation[]>(FALLBACK_LOCATIONS);
  const [pocketItems, setPocketItems] = useState<PocketItem[]>([]);
  const [pocketDropHot, setPocketDropHot] = useState(false);

  // Tabs & Navigation
  const [tabs, setTabs] = useState<FinderTab[]>(() => [createTab('D:\\O-OS')]);
  const [activeTabId, setActiveTabId] = useState<string>('tab-1');
  const [viewMode, setViewMode] = useState<FinderViewMode>('columns');
  const [showHidden, setShowHidden] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // Miller Columns chain (always starts at activeTab's root anchor or parent chain)
  const [columns, setColumns] = useState<MillerColumn[]>([]);
  const [activeEntries, setActiveEntries] = useState<FsEntry[]>([]);
  const [loadingDir, setLoadingDir] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);

  // Selected entry & Inspector preview
  const [selectedEntry, setSelectedEntry] = useState<FsEntry | null>(null);
  const [inspectorSnippet, setInspectorSnippet] = useState<string | null>(null);
  const [inspectorSnippetLoading, setInspectorSnippetLoading] = useState(false);

  // Inline Quick Look fallback modal (used when window.oos is absent)
  const [inlineQuickLook, setInlineQuickLook] = useState<{
    entry: FsEntry;
    text: string | null;
  } | null>(null);

  // Filesystem actions state
  const [fsClipboard, setFsClipboard] = useState<FsClipboard | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [newFolderDir, setNewFolderDir] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [editingPathBar, setEditingPathBar] = useState(false);
  const [pathBarDraft, setPathBarDraft] = useState('');
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Fallback in-memory FS mutations for browser preview
  const fallbackFsRef = useRef<Record<string, FsEntry[]>>({ ...FALLBACK_FS });
  const filterInputRef = useRef<HTMLInputElement>(null);
  const columnsContainerRef = useRef<HTMLDivElement>(null);
  const statusTimerRef = useRef<number | null>(null);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  const favorites = useMemo(
    () => locations.filter((l) => !isDriveLocation(l)),
    [locations]
  );
  const drives = useMemo(
    () => locations.filter((l) => isDriveLocation(l)),
    [locations]
  );

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => setStatusMessage(null), 2600);
  }, []);

  // Safe directory reader (live Electron OR fallback)
  const readDirectory = useCallback(
    async (dirPath: string): Promise<FsEntry[]> => {
      const norm = normalizePath(dirPath);
      if (isElectron && window.oos?.fs) {
        return await window.oos.fs.listDir(norm, { showHidden });
      }
      const mock = fallbackFsRef.current[norm] ?? [];
      return showHidden ? mock : mock.filter((e) => !e.isHidden);
    },
    [isElectron, showHidden]
  );

  // Initialize locations & pocket from Electron
  useEffect(() => {
    if (!isElectron || !window.oos) return;

    void window.oos.fs
      .getLocations()
      .then((locs) => {
        if (locs && locs.length > 0) {
          setLocations(locs);
          // Navigate initial tab to Desktop or Home if available (or URL ?path=)
          const params = new URLSearchParams(window.location.search);
          const requestedPath = params.get('path');
          const startLoc =
            requestedPath ??
            locs.find((l) => l.id === 'home')?.path ??
            locs.find((l) => l.id === 'desktop')?.path ??
            locs[0].path;
          if (startLoc) {
            const norm = normalizePath(startLoc);
            setTabs([
              {
                id: 'tab-1',
                title: getBaseName(norm) || norm,
                path: norm,
                history: [norm],
                historyIndex: 0,
                selectedPath: null,
              },
            ]);
            setActiveTabId('tab-1');
          }
        }
      })
      .catch(() => {});

    void window.oos.pocket
      .list()
      .then((items) => setPocketItems(items))
      .catch(() => {});

    const unsubPocket = window.oos.onEvent('pocket.changed', ({ items }) => {
      setPocketItems(items);
    });

    return () => {
      unsubPocket();
    };
  }, [isElectron]);

  // Update active tab helper
  const updateTab = useCallback((tabId: string, updater: (t: FinderTab) => FinderTab) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? updater(t) : t)));
  }, []);

  // Navigate active tab to a path
  const navigateTo = useCallback(
    (targetPath: string, pushHistory = true) => {
      const norm = normalizePath(targetPath);
      setFilterQuery('');
      setRenamingPath(null);
      setContextMenu(null);
      updateTab(activeTab.id, (t) => {
        if (!pushHistory) {
          return { ...t, path: norm, title: getBaseName(norm) || norm, selectedPath: null };
        }
        const truncated = t.history.slice(0, t.historyIndex + 1);
        if (truncated[truncated.length - 1]?.toLowerCase() === norm.toLowerCase()) {
          return { ...t, path: norm, title: getBaseName(norm) || norm };
        }
        const nextHistory = [...truncated, norm];
        return {
          ...t,
          path: norm,
          title: getBaseName(norm) || norm,
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
          selectedPath: null,
        };
      });
    },
    [activeTab.id, updateTab]
  );

  const goBack = useCallback(() => {
    if (activeTab.historyIndex <= 0) return;
    const nextIdx = activeTab.historyIndex - 1;
    const target = activeTab.history[nextIdx];
    updateTab(activeTab.id, (t) => ({
      ...t,
      path: target,
      title: getBaseName(target) || target,
      historyIndex: nextIdx,
      selectedPath: null,
    }));
  }, [activeTab, updateTab]);

  const goForward = useCallback(() => {
    if (activeTab.historyIndex >= activeTab.history.length - 1) return;
    const nextIdx = activeTab.historyIndex + 1;
    const target = activeTab.history[nextIdx];
    updateTab(activeTab.id, (t) => ({
      ...t,
      path: target,
      title: getBaseName(target) || target,
      historyIndex: nextIdx,
      selectedPath: null,
    }));
  }, [activeTab, updateTab]);

  // Load current directory + rebuild Miller Columns chain when path changes
  const refreshDirectory = useCallback(async () => {
    const currentPath = activeTab.path;
    setLoadingDir(true);
    setDirError(null);
    try {
      const entries = await readDirectory(currentPath);
      setActiveEntries(entries);

      // Keep Miller Columns coherent:
      // If currentPath is already inside existing columns chain, slice & append;
      // otherwise build a clean 1-or-2 column chain (parent -> current) so drill-down feels effortless.
      setColumns((prev) => {
        const existingIdx = prev.findIndex(
          (c) => normalizePath(c.path).toLowerCase() === normalizePath(currentPath).toLowerCase()
        );
        if (existingIdx >= 0) {
          const updated = prev.slice(0, existingIdx + 1);
          updated[existingIdx] = { path: currentPath, entries, loading: false };
          return updated;
        }
        // Check if currentPath is a direct child of the last column
        const lastCol = prev[prev.length - 1];
        if (
          lastCol &&
          normalizePath(getParentDir(currentPath)).toLowerCase() ===
            normalizePath(lastCol.path).toLowerCase()
        ) {
          return [...prev, { path: currentPath, entries, loading: false }];
        }
        return [{ path: currentPath, entries, loading: false }];
      });

      setSelectedEntry((prevSel) => {
        if (!prevSel) return null;
        return entries.find((e) => e.path === prevSel.path) ?? null;
      });
    } catch (err) {
      setDirError(err instanceof Error ? err.message : 'Unable to read folder');
      setActiveEntries([]);
    } finally {
      setLoadingDir(false);
    }
  }, [activeTab.path, readDirectory]);

  useEffect(() => {
    void refreshDirectory();
  }, [refreshDirectory]);

  // Smooth horizontal auto-scroll in Miller Columns when new column opens
  useEffect(() => {
    if (viewMode === 'columns' && columnsContainerRef.current) {
      columnsContainerRef.current.scrollTo({
        left: columnsContainerRef.current.scrollWidth,
        behavior: 'smooth',
      });
    }
  }, [columns.length, selectedEntry?.path, viewMode]);

  // Load Inspector text preview for selected file
  useEffect(() => {
    if (!selectedEntry || selectedEntry.kind === 'directory') {
      setInspectorSnippet(null);
      return;
    }
    const cat = classifyFile(selectedEntry.name, false);
    if (cat !== 'code' && cat !== 'markdown' && cat !== 'text' && cat !== 'spreadsheet') {
      setInspectorSnippet(null);
      return;
    }

    let cancelled = false;
    setInspectorSnippetLoading(true);
    const loadText = async (): Promise<void> => {
      try {
        if (isElectron && window.oos?.fs) {
          const content = await window.oos.fs.readText(selectedEntry.path, 12 * 1024);
          if (!cancelled) setInspectorSnippet(content.slice(0, 1400));
        } else {
          const mock = FALLBACK_TEXT_PREVIEWS[selectedEntry.name] ?? `// Preview of ${selectedEntry.name}`;
          if (!cancelled) setInspectorSnippet(mock);
        }
      } catch {
        if (!cancelled) setInspectorSnippet(null);
      } finally {
        if (!cancelled) setInspectorSnippetLoading(false);
      }
    };
    void loadText();
    return () => {
      cancelled = true;
    };
  }, [selectedEntry, isElectron]);

  // Filtered & sorted entries for active view
  const filteredEntries = useMemo(() => {
    const base = filterQuery.trim()
      ? fuzzyFilter(activeEntries, filterQuery, (e) => e.name).map((h) => h.item)
      : [...activeEntries];

    if (filterQuery.trim()) return base;

    base.sort((a, b) => {
      // Directories first
      if (a.kind === 'directory' && b.kind !== 'directory') return -1;
      if (a.kind !== 'directory' && b.kind === 'directory') return 1;

      let cmp = 0;
      if (sortField === 'name') {
        cmp = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      } else if (sortField === 'modifiedAt') {
        cmp = a.modifiedAt - b.modifiedAt;
      } else if (sortField === 'sizeBytes') {
        cmp = a.sizeBytes - b.sizeBytes;
      } else if (sortField === 'kind') {
        cmp = getKindLabel(a.name, a.kind === 'directory').localeCompare(
          getKindLabel(b.name, b.kind === 'directory')
        );
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return base;
  }, [activeEntries, filterQuery, sortField, sortDir]);

  // Quick Look trigger (live Electron QuickLook window OR inline modal fallback)
  const triggerQuickLook = useCallback(
    async (entry: FsEntry | null) => {
      if (!entry || entry.kind === 'directory') return;
      if (isElectron && window.oos?.shell) {
        try {
          await window.oos.shell.openNativeApp('quick-look', { filePath: entry.path });
          return;
        } catch {
          // Fall through to inline viewer if main handler isn't ready
        }
      }
      const cat = classifyFile(entry.name, false);
      let text: string | null = null;
      if (cat === 'code' || cat === 'markdown' || cat === 'text' || cat === 'spreadsheet') {
        text = FALLBACK_TEXT_PREVIEWS[entry.name] ?? `// ${entry.name}`;
      }
      setInlineQuickLook({ entry, text });
    },
    [isElectron]
  );

  // Send item to Island Drop Pocket
  const sendToPocket = useCallback(
    async (entry: FsEntry) => {
      if (isElectron && window.oos?.pocket) {
        try {
          const items = await window.oos.pocket.addFiles([entry.path]);
          setPocketItems(items);
          flashStatus(`Stashed "${entry.name}" in Island Drop Pocket`);
          return;
        } catch {
          flashStatus('Could not add to Island Drop Pocket');
          return;
        }
      }
      setPocketItems((prev) => {
        if (prev.some((p) => p.path === entry.path)) return prev;
        return [
          {
            id: `pkt-${Date.now()}`,
            name: entry.name,
            kind: entry.kind === 'directory' ? 'folder' : classifyFile(entry.name) === 'image' ? 'image' : 'file',
            path: entry.path,
            sizeBytes: entry.sizeBytes,
            createdAt: Date.now(),
          },
          ...prev,
        ];
      });
      flashStatus(`Stashed "${entry.name}" in Island Drop Pocket`);
    },
    [isElectron, flashStatus]
  );

  const removeFromPocket = useCallback(
    async (id: string) => {
      if (isElectron && window.oos?.pocket) {
        await window.oos.pocket.remove(id).catch(() => {});
        const next = await window.oos.pocket.list().catch(() => []);
        setPocketItems(next);
        return;
      }
      setPocketItems((prev) => prev.filter((p) => p.id !== id));
    },
    [isElectron]
  );

  // Open file or navigate folder
  const handleOpenEntry = useCallback(
    async (entry: FsEntry) => {
      if (entry.kind === 'directory') {
        navigateTo(entry.path);
        return;
      }
      if (isElectron && window.oos?.fs) {
        await window.oos.fs.openPath(entry.path).catch(() => {
          flashStatus(`Failed to open ${entry.name}`);
        });
      } else {
        void triggerQuickLook(entry);
      }
    },
    [isElectron, navigateTo, flashStatus, triggerQuickLook]
  );

  // Miller column click: if folder, slice columns after colIdx and drill in
  const handleMillerClick = useCallback(
    async (colIdx: number, entry: FsEntry) => {
      setContextMenu(null);
      setSelectedEntry(entry);

      if (entry.kind === 'directory') {
        // Slice columns to colIdx + 1 and append loading column
        const normPath = normalizePath(entry.path);
        updateTab(activeTab.id, (t) => {
          const truncated = t.history.slice(0, t.historyIndex + 1);
          const nextHistory =
            truncated[truncated.length - 1]?.toLowerCase() === normPath.toLowerCase()
              ? truncated
              : [...truncated, normPath];
          return {
            ...t,
            path: normPath,
            title: getBaseName(normPath) || normPath,
            history: nextHistory,
            historyIndex: nextHistory.length - 1,
            selectedPath: entry.path,
          };
        });

        setColumns((prev) => [
          ...prev.slice(0, colIdx + 1),
          { path: normPath, entries: [], loading: true },
        ]);

        try {
          const childEntries = await readDirectory(normPath);
          setActiveEntries(childEntries);
          setColumns((prev) => {
            const copy = prev.slice(0, colIdx + 1);
            copy.push({ path: normPath, entries: childEntries, loading: false });
            return copy;
          });
        } catch (err) {
          setColumns((prev) => {
            const copy = prev.slice(0, colIdx + 1);
            copy.push({
              path: normPath,
              entries: [],
              loading: false,
              error: err instanceof Error ? err.message : 'Access denied',
            });
            return copy;
          });
        }
      } else {
        // Clicking a file trims any deeper folder columns past colIdx
        setColumns((prev) => prev.slice(0, colIdx + 1));
        updateTab(activeTab.id, (t) => ({ ...t, selectedPath: entry.path }));
      }
    },
    [activeTab.id, readDirectory, updateTab]
  );

  // Filesystem mutations
  const commitRename = useCallback(async () => {
    if (!renamingPath) return;
    const trimmed = renameDraft.trim();
    const oldName = getBaseName(renamingPath);
    if (!trimmed || trimmed === oldName) {
      setRenamingPath(null);
      return;
    }
    try {
      if (isElectron && window.oos?.fs) {
        const updated = await window.oos.fs.rename(renamingPath, trimmed);
        setSelectedEntry(updated);
        flashStatus(`Renamed to "${updated.name}"`);
      } else {
        const parent = getParentDir(renamingPath);
        const list = fallbackFsRef.current[parent];
        if (list) {
          const target = list.find((e) => e.path === renamingPath);
          if (target) {
            target.name = trimmed;
            target.path = `${parent}\\${trimmed}`;
            setSelectedEntry({ ...target });
          }
        }
        flashStatus(`Renamed to "${trimmed}"`);
      }
      setRenamingPath(null);
      await refreshDirectory();
    } catch (err) {
      flashStatus(err instanceof Error ? err.message : 'Rename failed');
    }
  }, [renamingPath, renameDraft, isElectron, flashStatus, refreshDirectory]);

  const commitNewFolder = useCallback(async () => {
    if (!newFolderDir) return;
    const name = newFolderName.trim();
    if (!name) {
      setNewFolderDir(null);
      return;
    }
    try {
      if (isElectron && window.oos?.fs) {
        const created = await window.oos.fs.createFolder(newFolderDir, name);
        setSelectedEntry(created);
        flashStatus(`Created folder "${created.name}"`);
      } else {
        const normParent = normalizePath(newFolderDir);
        const created: FsEntry = {
          name,
          path: `${normParent}\\${name}`,
          kind: 'directory',
          extension: '',
          sizeBytes: 0,
          modifiedAt: Date.now(),
          createdAt: Date.now(),
          isHidden: false,
        };
        fallbackFsRef.current[normParent] = [created, ...(fallbackFsRef.current[normParent] ?? [])];
        fallbackFsRef.current[created.path] = [];
        setSelectedEntry(created);
        flashStatus(`Created folder "${name}"`);
      }
      setNewFolderDir(null);
      setNewFolderName('');
      await refreshDirectory();
    } catch (err) {
      flashStatus(err instanceof Error ? err.message : 'Could not create folder');
    }
  }, [newFolderDir, newFolderName, isElectron, flashStatus, refreshDirectory]);

  const handleTrash = useCallback(
    async (entry: FsEntry) => {
      try {
        if (isElectron && window.oos?.fs) {
          await window.oos.fs.trash([entry.path]);
        } else {
          const parent = getParentDir(entry.path);
          if (fallbackFsRef.current[parent]) {
            fallbackFsRef.current[parent] = fallbackFsRef.current[parent].filter(
              (e) => e.path !== entry.path
            );
          }
        }
        if (selectedEntry?.path === entry.path) setSelectedEntry(null);
        flashStatus(`Moved "${entry.name}" to Recycle Bin`);
        await refreshDirectory();
      } catch (err) {
        flashStatus(err instanceof Error ? err.message : 'Delete failed');
      }
    },
    [isElectron, selectedEntry, flashStatus, refreshDirectory]
  );

  const handlePaste = useCallback(
    async (destDir: string) => {
      if (!fsClipboard || fsClipboard.paths.length === 0) return;
      try {
        if (isElectron && window.oos?.fs) {
          if (fsClipboard.mode === 'copy') {
            await window.oos.fs.copy(fsClipboard.paths, destDir);
            flashStatus(`Copied ${fsClipboard.paths.length} item(s)`);
          } else {
            await window.oos.fs.move(fsClipboard.paths, destDir);
            setFsClipboard(null);
            flashStatus(`Moved ${fsClipboard.paths.length} item(s)`);
          }
        } else {
          flashStatus(
            `${fsClipboard.mode === 'copy' ? 'Copied' : 'Moved'} ${fsClipboard.paths.length} item(s) (preview)`
          );
          if (fsClipboard.mode === 'cut') setFsClipboard(null);
        }
        await refreshDirectory();
      } catch (err) {
        flashStatus(err instanceof Error ? err.message : 'Paste failed');
      }
    },
    [fsClipboard, isElectron, flashStatus, refreshDirectory]
  );

  // Global keyboard shortcuts inside Finder
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        Boolean(target?.isContentEditable);

      if (e.key === 'Escape') {
        if (inlineQuickLook) {
          setInlineQuickLook(null);
          return;
        }
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (renamingPath) {
          setRenamingPath(null);
          return;
        }
        if (newFolderDir) {
          setNewFolderDir(null);
          return;
        }
        if (editingPathBar) {
          setEditingPathBar(false);
          return;
        }
      }

      if (isInput) return;

      // Spacebar Quick Look
      if (e.code === 'Space') {
        e.preventDefault();
        if (inlineQuickLook) {
          setInlineQuickLook(null);
        } else if (selectedEntry && selectedEntry.kind !== 'directory') {
          void triggerQuickLook(selectedEntry);
        }
        return;
      }

      // F2 Rename
      if (e.key === 'F2' && selectedEntry) {
        e.preventDefault();
        setRenamingPath(selectedEntry.path);
        setRenameDraft(selectedEntry.name);
        return;
      }

      // Delete -> Recycle Bin
      if (e.key === 'Delete' && selectedEntry) {
        e.preventDefault();
        void handleTrash(selectedEntry);
        return;
      }

      // Ctrl/Cmd shortcuts
      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'c' && selectedEntry) {
          e.preventDefault();
          setFsClipboard({ mode: 'copy', paths: [selectedEntry.path] });
          flashStatus(`Copied "${selectedEntry.name}"`);
        } else if (key === 'x' && selectedEntry) {
          e.preventDefault();
          setFsClipboard({ mode: 'cut', paths: [selectedEntry.path] });
          flashStatus(`Cut "${selectedEntry.name}"`);
        } else if (key === 'v' && fsClipboard) {
          e.preventDefault();
          void handlePaste(activeTab.path);
        } else if (key === 'f') {
          e.preventDefault();
          filterInputRef.current?.focus();
        } else if (key === 'l') {
          e.preventDefault();
          setPathBarDraft(activeTab.path);
          setEditingPathBar(true);
        } else if (key === 'n' && e.shiftKey) {
          e.preventDefault();
          setNewFolderDir(activeTab.path);
          setNewFolderName('New Folder');
        } else if (key === 't') {
          e.preventDefault();
          const nt = createTab(activeTab.path);
          setTabs((prev) => [...prev, nt]);
          setActiveTabId(nt.id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    inlineQuickLook,
    contextMenu,
    renamingPath,
    newFolderDir,
    editingPathBar,
    selectedEntry,
    fsClipboard,
    activeTab.path,
    triggerQuickLook,
    handleTrash,
    handlePaste,
    flashStatus,
  ]);

  // Close context menu on outside click
  useEffect(() => {
    if (!contextMenu) return;
    const close = (): void => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [contextMenu]);

  const openContextMenu = (e: React.MouseEvent, entry: FsEntry | null, dirPath: string): void => {
    e.preventDefault();
    e.stopPropagation();
    if (entry) setSelectedEntry(entry);
    const menuW = 216;
    const menuH = 310;
    const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
    const y = Math.min(e.clientY, window.innerHeight - menuH - 8);
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y), entry, dirPath });
  };

  const toggleSort = (field: SortField): void => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'name' ? 'asc' : 'desc');
    }
  };

  const breadcrumbs = useMemo(() => parseBreadcrumbs(activeTab.path), [activeTab.path]);

  // Drag helpers (HTML5 internal drag -> Island Pocket Drop Target; native drag-out via handle)
  const onEntryDragStart = (e: React.DragEvent, entry: FsEntry): void => {
    if (e.altKey && isElectron && window.oos?.fs) {
      e.preventDefault();
      window.oos.fs.startNativeDrag(entry.path);
      return;
    }
    e.dataTransfer.setData('application/x-oos-path', entry.path);
    e.dataTransfer.setData('text/plain', entry.path);
    e.dataTransfer.effectAllowed = 'copyMove';
  };

  const onPocketDrop = (e: React.DragEvent): void => {
    e.preventDefault();
    setPocketDropHot(false);
    const droppedPath =
      e.dataTransfer.getData('application/x-oos-path') || e.dataTransfer.getData('text/plain');
    if (!droppedPath) return;
    const entry =
      activeEntries.find((item) => item.path === droppedPath) ??
      columns.flatMap((c) => c.entries).find((item) => item.path === droppedPath);
    if (entry) {
      void sendToPocket(entry);
    } else {
      void sendToPocket({
        name: getBaseName(droppedPath),
        path: droppedPath,
        kind: 'file',
        extension: '',
        sizeBytes: 0,
        modifiedAt: Date.now(),
        createdAt: Date.now(),
        isHidden: false,
      });
    }
  };

  const addNewTab = (): void => {
    const nt = createTab(activeTab.path);
    setTabs((prev) => [...prev, nt]);
    setActiveTabId(nt.id);
  };

  const closeTab = (id: string, e: React.MouseEvent): void => {
    e.stopPropagation();
    if (tabs.length <= 1) return;
    const idx = tabs.findIndex((t) => t.id === id);
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) {
      setActiveTabId(remaining[Math.max(0, idx - 1)].id);
    }
  };

  const selectedCategory = selectedEntry
    ? classifyFile(selectedEntry.name, selectedEntry.kind === 'directory')
    : null;

  return (
    <div className="glass relative flex h-full w-full flex-col overflow-hidden rounded-[16px] text-white/90">
      {/* ==================== TITLEBAR & TOOLBAR ==================== */}
      <header className="drag-region flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] bg-[#11141e]/85 px-3.5">
        {/* Left: Traffic Lights + History + Interactive Breadcrumbs */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <TrafficLights />

          <div className="no-drag flex shrink-0 items-center gap-0.5 text-white/55">
            <button
              type="button"
              onClick={goBack}
              disabled={activeTab.historyIndex <= 0}
              title="Back"
              className="flex h-6 w-6 items-center justify-center rounded-md transition hover:bg-white/[0.08] hover:text-white disabled:opacity-30"
            >
              <ChevronLeft size={15} strokeWidth={1.7} />
            </button>
            <button
              type="button"
              onClick={goForward}
              disabled={activeTab.historyIndex >= activeTab.history.length - 1}
              title="Forward"
              className="flex h-6 w-6 items-center justify-center rounded-md transition hover:bg-white/[0.08] hover:text-white disabled:opacity-30"
            >
              <ChevronRight size={15} strokeWidth={1.7} />
            </button>
          </div>

          {/* Clickable Breadcrumb Path Bar (or inline editable input) */}
          <div className="no-drag min-w-0 flex-1">
            {editingPathBar ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (pathBarDraft.trim()) navigateTo(pathBarDraft.trim());
                  setEditingPathBar(false);
                }}
                className="flex items-center"
              >
                <input
                  autoFocus
                  value={pathBarDraft}
                  onChange={(e) => setPathBarDraft(e.target.value)}
                  onBlur={() => setEditingPathBar(false)}
                  className="mono w-full max-w-md rounded-md border border-white/20 bg-black/40 px-2.5 py-1 text-[12px] text-white outline-none"
                />
              </form>
            ) : (
              <div
                onDoubleClick={() => {
                  setPathBarDraft(activeTab.path);
                  setEditingPathBar(true);
                }}
                title="Click a segment to navigate, or double-click to edit path (Ctrl+L)"
                className="flex items-center gap-0.5 overflow-x-auto whitespace-nowrap text-[12px]"
              >
                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <React.Fragment key={crumb.path}>
                      {idx > 0 && <ChevronRight size={12} className="shrink-0 text-white/30" />}
                      <button
                        type="button"
                        onClick={() => navigateTo(crumb.path)}
                        className={`rounded-md px-1.5 py-0.5 transition hover:bg-white/[0.08] ${
                          isLast ? 'font-medium text-white/95' : 'text-white/55 hover:text-white/90'
                        }`}
                      >
                        {crumb.label}
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: View Switcher + Actions + Live Fuzzy Filter */}
        <div className="no-drag flex shrink-0 items-center gap-1.5">
          {/* 3 View Modes */}
          <div className="flex items-center rounded-lg border border-white/[0.07] bg-white/[0.04] p-0.5 text-[12px]">
            {(
              [
                { id: 'columns', label: 'Columns', Icon: Columns3 },
                { id: 'list', label: 'List', Icon: List },
                { id: 'grid', label: 'Grid', Icon: LayoutGrid },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = viewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setViewMode(id)}
                  title={`${label} View`}
                  className={`flex items-center gap-1.5 rounded-md px-2 py-1 transition ${
                    active
                      ? 'bg-white/[0.14] font-medium text-white'
                      : 'text-white/55 hover:text-white/90'
                  }`}
                >
                  <Icon size={13} strokeWidth={1.65} />
                  <span className="hidden lg:inline">{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setNewFolderDir(activeTab.path);
              setNewFolderName('New Folder');
            }}
            title="New Folder (Ctrl+Shift+N)"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.05] text-white/75 transition hover:bg-white/[0.12] hover:text-white"
          >
            <FolderPlus size={14} strokeWidth={1.65} />
          </button>

          <button
            type="button"
            onClick={() => setShowHidden((h) => !h)}
            title={showHidden ? 'Hide hidden files' : 'Show hidden files'}
            className={`flex h-7 w-7 items-center justify-center rounded-lg border transition ${
              showHidden
                ? 'border-white/25 bg-white/[0.14] text-white'
                : 'border-white/[0.07] bg-white/[0.05] text-white/60 hover:bg-white/[0.12] hover:text-white'
            }`}
          >
            {showHidden ? <Eye size={14} strokeWidth={1.65} /> : <EyeOff size={14} strokeWidth={1.65} />}
          </button>

          <button
            type="button"
            onClick={() => void triggerQuickLook(selectedEntry)}
            disabled={!selectedEntry || selectedEntry.kind === 'directory'}
            title="Quick Look selected file (Spacebar)"
            className="flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.06] px-2.5 text-[12px] text-white/85 transition hover:bg-white/[0.14] disabled:opacity-35"
          >
            <Eye size={13} strokeWidth={1.65} />
            <span className="hidden sm:inline">Space</span>
          </button>

          <div className="flex w-36 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.04] px-2.5 py-1 md:w-44">
            <Search size={13} strokeWidth={1.7} className="shrink-0 text-white/40" />
            <input
              ref={filterInputRef}
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter..."
              className="w-full bg-transparent text-[12px] text-white placeholder-white/35 outline-none"
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                className="text-white/40 hover:text-white"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* ==================== TABS STRIP ==================== */}
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-white/[0.06] bg-[#0e1018]/90 px-2 text-[12px]">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab.id;
            return (
              <div
                key={tab.id}
                onClick={() => setActiveTabId(tab.id)}
                className={`group flex h-6 max-w-[200px] min-w-[100px] flex-1 cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 transition ${
                  isActive
                    ? 'bg-white/[0.10] font-medium text-white'
                    : 'text-white/50 hover:bg-white/[0.05] hover:text-white/85'
                }`}
              >
                <span className="truncate">{tab.title}</span>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => closeTab(tab.id, e)}
                    aria-label={`Close ${tab.title} tab`}
                    className="rounded p-0.5 text-white/40 opacity-0 transition hover:bg-white/10 hover:text-white group-hover:opacity-100"
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={addNewTab}
          title="New Tab (Ctrl+T)"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white/50 transition hover:bg-white/[0.08] hover:text-white"
        >
          <Plus size={13} strokeWidth={1.7} />
        </button>
        <button
          type="button"
          onClick={() => void refreshDirectory()}
          title="Refresh"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white/45 transition hover:bg-white/[0.08] hover:text-white"
        >
          <RefreshCw size={12} strokeWidth={1.7} className={loadingDir ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* ==================== MAIN BODY: SIDEBAR + CANVAS ==================== */}
      <div className="flex min-h-0 flex-1">
        {/* Frosted DWM Acrylic Sidebar */}
        <aside className="app-sidebar flex w-48 shrink-0 flex-col justify-between overflow-y-auto p-3 text-[12px] md:w-52">
          <div className="space-y-4">
            {/* Favorites */}
            <div className="space-y-0.5">
              <div className="px-2 pb-1 text-[12px] font-medium text-white/38">Favorites</div>
              {favorites.map((loc) => {
                const isActive =
                  normalizePath(activeTab.path).toLowerCase() ===
                  normalizePath(loc.path).toLowerCase();
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => navigateTo(loc.path)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition ${
                      isActive
                        ? 'bg-white/[0.11] font-medium text-white'
                        : 'text-white/65 hover:bg-white/[0.06] hover:text-white/90'
                    }`}
                  >
                    <span className={isActive ? 'text-white/95' : 'text-white/50'}>
                      {getLocationIcon(loc.id)}
                    </span>
                    <span className="truncate">{loc.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Drives */}
            {drives.length > 0 && (
              <div className="space-y-0.5">
                <div className="px-2 pb-1 text-[12px] font-medium text-white/38">Locations</div>
                {drives.map((drv) => {
                  const isActive =
                    normalizePath(activeTab.path).toLowerCase() ===
                    normalizePath(drv.path).toLowerCase();
                  return (
                    <button
                      key={drv.id}
                      type="button"
                      onClick={() => navigateTo(drv.path)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition ${
                        isActive
                          ? 'bg-white/[0.11] font-medium text-white'
                          : 'text-white/65 hover:bg-white/[0.06] hover:text-white/90'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <HardDrive size={14} strokeWidth={1.65} className="shrink-0 text-white/50" />
                        <span className="truncate">{drv.name}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Island Drop Pocket Quick Shelf */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setPocketDropHot(true);
            }}
            onDragLeave={() => setPocketDropHot(false)}
            onDrop={onPocketDrop}
            className={`mt-4 rounded-xl border p-2.5 transition ${
              pocketDropHot
                ? 'border-white/45 bg-white/[0.12]'
                : 'border-white/[0.08] bg-white/[0.03]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-medium text-white/80">
                <Inbox size={13} strokeWidth={1.65} />
                <span>Island Pocket</span>
              </span>
              <span className="mono rounded-full bg-white/[0.10] px-1.5 py-0.5 text-[11px] text-white/80">
                {pocketItems.length}
              </span>
            </div>

            {pocketItems.length === 0 ? (
              <p className="mt-1.5 text-[12px] leading-relaxed text-white/40">
                Drag files here to carry across workspaces.
              </p>
            ) : (
              <div className="mt-2 max-h-28 space-y-1 overflow-y-auto">
                {pocketItems.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => {
                      if (isElectron && window.oos?.pocket) {
                        e.preventDefault();
                        window.oos.pocket.startDrag(item.id);
                      }
                    }}
                    title="Drag out to any Windows app"
                    className="group flex items-center justify-between gap-1.5 rounded-lg bg-white/[0.06] px-2 py-1 text-[12px] text-white/80 hover:bg-white/[0.10]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <GripVertical size={11} className="shrink-0 text-white/35" />
                      <span className="truncate">{item.name}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void removeFromPocket(item.id)}
                      className="shrink-0 text-white/35 opacity-0 transition hover:text-white group-hover:opacity-100"
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Main Content Canvas */}
        <main
          className="app-body relative flex min-w-0 flex-1 overflow-hidden"
          onContextMenu={(e) => openContextMenu(e, null, activeTab.path)}
        >
          {/* New Folder inline creation banner */}
          {newFolderDir && (
            <div className="absolute top-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-white/15 bg-[#121622]/95 px-3 py-2 shadow-2xl backdrop-blur-xl">
              <FolderPlus size={14} className="text-white/70" />
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void commitNewFolder();
                }}
                className="flex items-center gap-2"
              >
                <input
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Folder name"
                  className="w-44 rounded-md border border-white/15 bg-black/40 px-2 py-1 text-[12px] text-white outline-none"
                />
                <button
                  type="submit"
                  className="rounded-md bg-white px-2.5 py-1 text-[12px] font-medium text-black transition hover:opacity-90"
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => setNewFolderDir(null)}
                  className="rounded-md px-2 py-1 text-[12px] text-white/60 hover:bg-white/10 hover:text-white"
                >
                  Cancel
                </button>
              </form>
            </div>
          )}

          {dirError ? (
            <div className="m-auto flex flex-col items-center gap-2 text-center text-[13px] text-white/55">
              <span>{dirError}</span>
              <button
                type="button"
                onClick={() => void refreshDirectory()}
                className="rounded-lg bg-white/[0.08] px-3 py-1.5 text-[12px] text-white/85 hover:bg-white/[0.14]"
              >
                Retry
              </button>
            </div>
          ) : viewMode === 'columns' ? (
            /* ==================== VIEW 1: MILLER COLUMNS ==================== */
            <div
              ref={columnsContainerRef}
              className="flex min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
            >
              {columns.map((col, colIdx) => {
                const isLastCol = colIdx === columns.length - 1;
                const colEntries =
                  isLastCol && filterQuery.trim()
                    ? fuzzyFilter(col.entries, filterQuery, (e) => e.name).map((h) => h.item)
                    : col.entries;

                return (
                  <div
                    key={`${col.path}-${colIdx}`}
                    onContextMenu={(e) => openContextMenu(e, null, col.path)}
                    className="flex w-56 shrink-0 flex-col border-r border-white/[0.06] md:w-60"
                  >
                    <div className="flex items-center justify-between border-b border-white/[0.04] px-3 py-1.5 text-[12px] text-white/40">
                      <span className="truncate font-medium">{getBaseName(col.path) || col.path}</span>
                      <span className="mono text-[11px]">{colEntries.length}</span>
                    </div>
                    <div className="flex-1 space-y-0.5 overflow-y-auto p-1.5 text-[12px]">
                      {col.loading ? (
                        <div className="px-2.5 py-3 text-white/40">Loading...</div>
                      ) : col.error ? (
                        <div className="px-2.5 py-3 text-rose-300/80">{col.error}</div>
                      ) : colEntries.length === 0 ? (
                        <div className="px-2.5 py-3 text-white/35">Empty folder</div>
                      ) : (
                        colEntries.map((entry) => {
                          const isSelected = selectedEntry?.path === entry.path;
                          const isInTrail =
                            entry.kind === 'directory' &&
                            colIdx + 1 < columns.length &&
                            isDescendantOrSame(entry.path, columns[colIdx + 1].path);
                          const isCut =
                            fsClipboard?.mode === 'cut' &&
                            fsClipboard.paths.includes(entry.path);

                          return (
                            <div
                              key={entry.path}
                              draggable
                              onDragStart={(e) => onEntryDragStart(e, entry)}
                              onClick={() => void handleMillerClick(colIdx, entry)}
                              onDoubleClick={() => void handleOpenEntry(entry)}
                              onContextMenu={(e) => openContextMenu(e, entry, col.path)}
                              className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 transition ${
                                isSelected
                                  ? 'bg-white/[0.14] font-medium text-white'
                                  : isInTrail
                                    ? 'bg-white/[0.08] text-white/90'
                                    : 'text-white/75 hover:bg-white/[0.05] hover:text-white'
                              } ${isCut ? 'opacity-45' : ''}`}
                            >
                              <FileTypeBadge
                                name={entry.name}
                                isDirectory={entry.kind === 'directory'}
                                size="sm"
                              />
                              {renamingPath === entry.path ? (
                                <input
                                  autoFocus
                                  value={renameDraft}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onBlur={() => void commitRename()}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') void commitRename();
                                    if (e.key === 'Escape') setRenamingPath(null);
                                  }}
                                  className="min-w-0 flex-1 rounded border border-white/25 bg-black/50 px-1.5 py-0.5 text-[12px] text-white outline-none"
                                />
                              ) : (
                                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                              )}
                              {entry.kind === 'directory' && (
                                <ChevronRight size={13} className="shrink-0 text-white/35" />
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Right-hand Live Inspector Preview Column */}
              <div className="flex min-w-[270px] flex-1 flex-col justify-between overflow-y-auto p-5 text-[12px]">
                {selectedEntry ? (
                  <>
                    <div className="space-y-4">
                      {/* Visual Preview Frame */}
                      <div className="flex aspect-[16/10] max-h-48 w-full items-center justify-center overflow-hidden rounded-2xl border border-white/[0.08] bg-black/35 p-3">
                        {selectedCategory === 'image' && isElectron ? (
                          <img
                            src={toLocalFileUrl(selectedEntry.path)}
                            alt={selectedEntry.name}
                            className="h-full w-full rounded-lg object-contain"
                          />
                        ) : selectedCategory === 'image' ? (
                          <div className="flex h-full w-full flex-col justify-end rounded-xl bg-gradient-to-br from-[#1b2b44] via-[#0e1522] to-[#1a1829] p-3">
                            <span className="text-[12px] font-medium text-white/90">
                              {selectedEntry.name}
                            </span>
                            <span className="mono text-[11px] text-white/50">
                              {formatBytes(selectedEntry.sizeBytes)}
                            </span>
                          </div>
                        ) : inspectorSnippetLoading ? (
                          <span className="text-white/40">Loading preview...</span>
                        ) : inspectorSnippet !== null ? (
                          <pre className="mono h-full w-full overflow-hidden whitespace-pre-wrap text-left text-[11px] leading-5 text-white/75">
                            {inspectorSnippet}
                          </pre>
                        ) : (
                          <div className="flex flex-col items-center gap-2.5 text-center">
                            <FileTypeBadge
                              name={selectedEntry.name}
                              isDirectory={selectedEntry.kind === 'directory'}
                              size="lg"
                            />
                            <span className="text-[12px] text-white/45">
                              {getKindLabel(selectedEntry.name, selectedEntry.kind === 'directory')}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Title & Subtitle */}
                      <div>
                        <div className="break-words text-[14px] font-medium text-white">
                          {selectedEntry.name}
                        </div>
                        <div className="mono mt-0.5 text-[12px] text-white/45">
                          {getKindLabel(selectedEntry.name, selectedEntry.kind === 'directory')}
                          {selectedEntry.kind !== 'directory'
                            ? ` · ${formatBytes(selectedEntry.sizeBytes)}`
                            : ''}
                        </div>
                      </div>

                      {/* Metadata Rows */}
                      <div className="space-y-1.5 border-t border-white/[0.07] pt-3 text-white/55">
                        <div className="flex justify-between gap-4">
                          <span>Modified</span>
                          <span className="mono text-right text-white/85">
                            {formatRelativeTime(selectedEntry.modifiedAt)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-4">
                          <span>Created</span>
                          <span className="mono text-right text-white/75">
                            {formatRelativeTime(selectedEntry.createdAt)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-4">
                          <span className="shrink-0">Path</span>
                          <span
                            title={selectedEntry.path}
                            className="mono truncate text-right text-white/75"
                          >
                            {selectedEntry.path}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Inspector Action Buttons */}
                    <div className="mt-5 space-y-2 border-t border-white/[0.06] pt-4">
                      <div className="flex items-center gap-2">
                        {selectedEntry.kind !== 'directory' ? (
                          <button
                            type="button"
                            onClick={() => void triggerQuickLook(selectedEntry)}
                            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/[0.11] py-2 font-medium text-white transition hover:bg-white/[0.18]"
                          >
                            <Eye size={14} strokeWidth={1.65} />
                            <span>Quick Look</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => navigateTo(selectedEntry.path)}
                            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/[0.11] py-2 font-medium text-white transition hover:bg-white/[0.18]"
                          >
                            <Folder size={14} strokeWidth={1.65} />
                            <span>Open Folder</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void sendToPocket(selectedEntry)}
                          title="Send to Dynamic Island Drop Pocket"
                          className="flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.06] px-3 py-2 text-white/85 transition hover:bg-white/[0.14]"
                        >
                          <Sparkles size={13} strokeWidth={1.65} />
                          <span>Island</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => void window.oos?.fs.openInCode(selectedEntry.path)}
                          className="flex items-center justify-center gap-1.5 rounded-lg bg-white/[0.05] py-1.5 text-white/75 transition hover:bg-white/[0.11] hover:text-white"
                        >
                          <Code2 size={13} strokeWidth={1.65} />
                          <span>VS Code</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void window.oos?.fs.openInTerminal(
                              selectedEntry.kind === 'directory'
                                ? selectedEntry.path
                                : getParentDir(selectedEntry.path)
                            )
                          }
                          className="flex items-center justify-center gap-1.5 rounded-lg bg-white/[0.05] py-1.5 text-white/75 transition hover:bg-white/[0.11] hover:text-white"
                        >
                          <Terminal size={13} strokeWidth={1.65} />
                          <span>Terminal</span>
                        </button>
                        <div
                          draggable
                          onDragStart={(e) => {
                            if (isElectron && window.oos?.fs) {
                              e.preventDefault();
                              window.oos.fs.startNativeDrag(selectedEntry.path);
                            }
                          }}
                          title="Drag straight into Chrome, Discord, VS Code, or Explorer"
                          className="flex cursor-grab items-center justify-center gap-1 rounded-lg bg-white/[0.05] py-1.5 text-white/75 transition hover:bg-white/[0.11] hover:text-white active:cursor-grabbing"
                        >
                          <GripVertical size={13} strokeWidth={1.65} />
                          <span>Drag Out</span>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="m-auto flex flex-col items-center gap-2 text-center text-white/40">
                    <Folder size={28} strokeWidth={1.4} className="text-white/25" />
                    <span>Select any item to inspect</span>
                    <span className="text-[12px] text-white/30">
                      Press <kbd className="mono rounded bg-white/10 px-1.5 py-0.5 text-white/70">Space</kbd> for Quick Look
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : viewMode === 'list' ? (
            /* ==================== VIEW 2: SORTABLE LIST VIEW ==================== */
            <div className="flex flex-1 flex-col overflow-hidden text-[12px]">
              {/* Column Headers */}
              <div className="grid grid-cols-12 border-b border-white/[0.06] bg-white/[0.02] px-4 py-2 font-medium text-white/45">
                {(
                  [
                    { field: 'name', label: 'Name', span: 'col-span-5' },
                    { field: 'modifiedAt', label: 'Date Modified', span: 'col-span-3' },
                    { field: 'sizeBytes', label: 'Size', span: 'col-span-2 text-right' },
                    { field: 'kind', label: 'Kind', span: 'col-span-2 text-right' },
                  ] as const
                ).map(({ field, label, span }) => (
                  <button
                    key={field}
                    type="button"
                    onClick={() => toggleSort(field)}
                    className={`${span} flex items-center gap-1 transition hover:text-white/80 ${
                      span.includes('text-right') ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    <span>{label}</span>
                    {sortField === field &&
                      (sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </button>
                ))}
              </div>

              {/* Rows */}
              <div className="flex-1 divide-y divide-white/[0.035] overflow-y-auto px-2 py-1">
                {filteredEntries.length === 0 ? (
                  <div className="py-12 text-center text-white/35">No matching items</div>
                ) : (
                  filteredEntries.map((entry) => {
                    const isSelected = selectedEntry?.path === entry.path;
                    const isCut =
                      fsClipboard?.mode === 'cut' && fsClipboard.paths.includes(entry.path);
                    return (
                      <div
                        key={entry.path}
                        draggable
                        onDragStart={(e) => onEntryDragStart(e, entry)}
                        onClick={() => setSelectedEntry(entry)}
                        onDoubleClick={() => void handleOpenEntry(entry)}
                        onContextMenu={(e) => openContextMenu(e, entry, activeTab.path)}
                        className={`grid cursor-pointer grid-cols-12 items-center rounded-lg px-2.5 py-2 transition ${
                          isSelected
                            ? 'bg-white/[0.13] text-white'
                            : 'text-white/80 hover:bg-white/[0.05]'
                        } ${isCut ? 'opacity-45' : ''}`}
                      >
                        <div className="col-span-5 flex min-w-0 items-center gap-2.5 pr-2">
                          <FileTypeBadge
                            name={entry.name}
                            isDirectory={entry.kind === 'directory'}
                            size="sm"
                          />
                          {renamingPath === entry.path ? (
                            <input
                              autoFocus
                              value={renameDraft}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onBlur={() => void commitRename()}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void commitRename();
                                if (e.key === 'Escape') setRenamingPath(null);
                              }}
                              className="min-w-0 flex-1 rounded border border-white/25 bg-black/50 px-1.5 py-0.5 text-[12px] text-white outline-none"
                            />
                          ) : (
                            <span className="truncate font-medium">{entry.name}</span>
                          )}
                        </div>
                        <div className="mono col-span-3 truncate text-white/50">
                          {formatRelativeTime(entry.modifiedAt)}
                        </div>
                        <div className="mono col-span-2 text-right text-white/55">
                          {entry.kind === 'directory' ? '—' : formatBytes(entry.sizeBytes)}
                        </div>
                        <div className="col-span-2 truncate text-right text-white/45">
                          {getKindLabel(entry.name, entry.kind === 'directory')}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            /* ==================== VIEW 3: ICON GRID VIEW ==================== */
            <div className="grid flex-1 content-start grid-cols-2 gap-3 overflow-y-auto p-5 text-[12px] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {filteredEntries.length === 0 ? (
                <div className="col-span-full py-12 text-center text-white/35">No matching items</div>
              ) : (
                filteredEntries.map((entry) => {
                  const isSelected = selectedEntry?.path === entry.path;
                  const cat = classifyFile(entry.name, entry.kind === 'directory');
                  const isCut =
                    fsClipboard?.mode === 'cut' && fsClipboard.paths.includes(entry.path);

                  return (
                    <div
                      key={entry.path}
                      draggable
                      onDragStart={(e) => onEntryDragStart(e, entry)}
                      onClick={() => setSelectedEntry(entry)}
                      onDoubleClick={() => void handleOpenEntry(entry)}
                      onContextMenu={(e) => openContextMenu(e, entry, activeTab.path)}
                      className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl border p-3 text-center transition ${
                        isSelected
                          ? 'border-white/30 bg-white/[0.12] text-white'
                          : 'border-white/[0.06] bg-white/[0.025] text-white/80 hover:bg-white/[0.06]'
                      } ${isCut ? 'opacity-45' : ''}`}
                    >
                      <div className="flex h-16 w-full items-center justify-center overflow-hidden rounded-xl border border-white/[0.07] bg-black/30">
                        {cat === 'image' && isElectron ? (
                          <img
                            src={toLocalFileUrl(entry.path)}
                            alt={entry.name}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <FileTypeBadge
                            name={entry.name}
                            isDirectory={entry.kind === 'directory'}
                            size="lg"
                          />
                        )}
                      </div>
                      {renamingPath === entry.path ? (
                        <input
                          autoFocus
                          value={renameDraft}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => void commitRename()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitRename();
                            if (e.key === 'Escape') setRenamingPath(null);
                          }}
                          className="w-full rounded border border-white/25 bg-black/50 px-1.5 py-0.5 text-center text-[12px] text-white outline-none"
                        />
                      ) : (
                        <div className="w-full truncate font-medium">{entry.name}</div>
                      )}
                      <div className="mono text-[11px] text-white/40">
                        {entry.kind === 'directory' ? 'Folder' : formatBytes(entry.sizeBytes)}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </main>
      </div>

      {/* ==================== BOTTOM STATUS FOOTER ==================== */}
      <footer className="flex h-7 shrink-0 items-center justify-between border-t border-white/[0.06] bg-[#0d1017] px-3.5 text-[12px] text-white/45">
        <div className="flex items-center gap-3 truncate">
          <span className="mono">
            {filteredEntries.length} {filteredEntries.length === 1 ? 'item' : 'items'}
          </span>
          {selectedEntry && (
            <span className="truncate text-white/65">
              Selected: {selectedEntry.name}
              {selectedEntry.kind !== 'directory' ? ` (${formatBytes(selectedEntry.sizeBytes)})` : ''}
            </span>
          )}
          {fsClipboard && (
            <span className="mono rounded bg-white/[0.08] px-1.5 py-0.5 text-[11px] text-white/75">
              {fsClipboard.mode === 'cut' ? 'Cut' : 'Copied'}: {fsClipboard.paths.length}
            </span>
          )}
        </div>
        <div className="truncate text-white/50">
          {statusMessage ?? 'Space: Quick Look · F2: Rename · Drag to Island Pocket'}
        </div>
      </footer>

      {/* ==================== RIGHT-CLICK CONTEXT MENU ==================== */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="glass fixed z-50 w-52 rounded-xl p-1.5 text-[12px] text-white/85"
        >
          {contextMenu.entry && (
            <>
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.entry!;
                  setContextMenu(null);
                  void handleOpenEntry(target);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.10]"
              >
                <ExternalLink size={13} strokeWidth={1.65} />
                <span>Open</span>
              </button>
              {contextMenu.entry.kind !== 'directory' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextMenu.entry!;
                    setContextMenu(null);
                    void triggerQuickLook(target);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.10]"
                >
                  <span className="flex items-center gap-2">
                    <Eye size={13} strokeWidth={1.65} />
                    <span>Quick Look</span>
                  </span>
                  <span className="mono text-[11px] text-white/40">Space</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.entry!;
                  setContextMenu(null);
                  void sendToPocket(target);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.10]"
              >
                <Inbox size={13} strokeWidth={1.65} />
                <span>Send to Island Pocket</span>
              </button>
              <div className="my-1 border-t border-white/[0.07]" />
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.entry!;
                  setContextMenu(null);
                  setRenamingPath(target.path);
                  setRenameDraft(target.name);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.10]"
              >
                <span className="flex items-center gap-2">
                  <Pencil size={13} strokeWidth={1.65} />
                  <span>Rename</span>
                </span>
                <span className="mono text-[11px] text-white/40">F2</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.entry!;
                  setContextMenu(null);
                  setFsClipboard({ mode: 'copy', paths: [target.path] });
                  flashStatus(`Copied "${target.name}"`);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.10]"
              >
                <span className="flex items-center gap-2">
                  <Copy size={13} strokeWidth={1.65} />
                  <span>Copy</span>
                </span>
                <span className="mono text-[11px] text-white/40">Ctrl+C</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.entry!;
                  setContextMenu(null);
                  setFsClipboard({ mode: 'cut', paths: [target.path] });
                  flashStatus(`Cut "${target.name}"`);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.10]"
              >
                <span className="flex items-center gap-2">
                  <Scissors size={13} strokeWidth={1.65} />
                  <span>Cut</span>
                </span>
                <span className="mono text-[11px] text-white/40">Ctrl+X</span>
              </button>
            </>
          )}

          {fsClipboard && (
            <button
              type="button"
              onClick={() => {
                const dir = contextMenu.dirPath;
                setContextMenu(null);
                void handlePaste(dir);
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.10]"
            >
              <span className="flex items-center gap-2">
                <Clipboard size={13} strokeWidth={1.65} />
                <span>Paste Here</span>
              </span>
              <span className="mono text-[11px] text-white/40">Ctrl+V</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const dir = contextMenu.dirPath;
              setContextMenu(null);
              setNewFolderDir(dir);
              setNewFolderName('New Folder');
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.10]"
          >
            <FolderPlus size={13} strokeWidth={1.65} />
            <span>New Folder</span>
          </button>

          <div className="my-1 border-t border-white/[0.07]" />

          <button
            type="button"
            onClick={() => {
              const targetPath = contextMenu.entry ? contextMenu.entry.path : contextMenu.dirPath;
              setContextMenu(null);
              void window.oos?.fs.openInCode(targetPath);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.10]"
          >
            <Code2 size={13} strokeWidth={1.65} />
            <span>Open in VS Code</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const dir =
                contextMenu.entry?.kind === 'directory'
                  ? contextMenu.entry.path
                  : contextMenu.dirPath;
              setContextMenu(null);
              void window.oos?.fs.openInTerminal(dir);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.10]"
          >
            <Terminal size={13} strokeWidth={1.65} />
            <span>Open in Terminal</span>
          </button>
          {contextMenu.entry && (
            <button
              type="button"
              onClick={() => {
                const target = contextMenu.entry!;
                setContextMenu(null);
                void window.oos?.fs.revealInExplorer(target.path);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.10]"
            >
              <Folder size={13} strokeWidth={1.65} />
              <span>Reveal in Explorer</span>
            </button>
          )}

          {contextMenu.entry && (
            <>
              <div className="my-1 border-t border-white/[0.07]" />
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.entry!;
                  setContextMenu(null);
                  void handleTrash(target);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-rose-300 hover:bg-rose-500/20"
              >
                <span className="flex items-center gap-2">
                  <Trash2 size={13} strokeWidth={1.65} />
                  <span>Move to Recycle Bin</span>
                </span>
                <span className="mono text-[11px] text-rose-300/60">Del</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* ==================== INLINE QUICK LOOK FALLBACK MODAL ==================== */}
      {inlineQuickLook && (
        <div
          onClick={() => setInlineQuickLook(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-6 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass flex max-h-[82vh] w-full max-w-[680px] flex-col overflow-hidden rounded-[20px]"
          >
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#10131c]/90 px-4 text-[12px]">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileTypeBadge name={inlineQuickLook.entry.name} size="sm" />
                <span className="truncate font-medium text-white">
                  {inlineQuickLook.entry.name}
                </span>
                <span className="mono shrink-0 text-white/45">
                  {formatBytes(inlineQuickLook.entry.sizeBytes)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setInlineQuickLook(null)}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
              >
                <X size={13} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto bg-[#0b0e15]/92 p-5">
              {classifyFile(inlineQuickLook.entry.name) === 'markdown' && inlineQuickLook.text ? (
                <MarkdownRenderer content={inlineQuickLook.text} />
              ) : inlineQuickLook.text ? (
                <pre className="mono whitespace-pre-wrap text-[12px] leading-6 text-white/85">
                  {inlineQuickLook.text}
                </pre>
              ) : (
                <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 text-center">
                  <FileTypeBadge name={inlineQuickLook.entry.name} size="lg" />
                  <div className="text-[13px] font-medium text-white">
                    {inlineQuickLook.entry.name}
                  </div>
                  <div className="mono text-[12px] text-white/45">{inlineQuickLook.entry.path}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
