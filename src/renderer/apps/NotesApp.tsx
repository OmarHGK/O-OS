import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Check,
  CheckSquare,
  Code,
  Columns2,
  Copy,
  Eye,
  Heading2,
  Italic,
  PenLine,
  Pin,
  Plus,
  Quote,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { NoteDoc } from '@shared/ipc-types';
import { fuzzyFilter } from '@shared/math-fuzzy';
import {
  MarkdownRenderer,
  TrafficLights,
  copyToClipboard,
  formatRelativeTime,
} from './shared';

type EditorMode = 'edit' | 'split' | 'preview';

const FALLBACK_NOTES: NoteDoc[] = [
  {
    id: 'scratchpad',
    title: 'Wing Scratchpad',
    content: `# Wing Scratchpad

Everything you jot in the left-edge Utility Wing appears here automatically with live bidirectional sync.

## Today's Focus
- [x] Verify DWM Acrylic glass tokens
- [ ] Review Queueing Theory lecture 7 notes
- [ ] Test Dynamic Island Drop Pocket drag-out`,
    pinned: true,
    isScratchpad: true,
    updatedAt: Date.now() - 45_000,
    createdAt: Date.now() - 86_400_000 * 5,
  },
  {
    id: 'note-queueing',
    title: 'Queueing Formulas',
    content: `# M/M/1 Queueing Theory

- Utilization: \`rho = lambda / mu\`
- Expected number in system: \`L = rho / (1 - rho)\`
- **Little's Law:** \`L = lambda * W\`

> Steady-state exists if and only if \`lambda < mu\`.`,
    pinned: false,
    updatedAt: Date.now() - 3_600_000 * 4,
    createdAt: Date.now() - 86_400_000 * 2,
  },
  {
    id: 'note-japanese',
    title: 'Japanese Vocab',
    content: `# JLPT N4 Quick Review

- **静か (しずか)** — quiet, calm
- **透明 (とうめい)** — transparent, clear
- **習慣 (しゅうかん)** — habit, custom`,
    pinned: false,
    updatedAt: Date.now() - 86_400_000,
    createdAt: Date.now() - 86_400_000 * 4,
  },
];

function computeStats(text: string): { words: number; chars: number; lines: number } {
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const chars = text.length;
  const lines = text ? text.replace(/\r\n/g, '\n').split('\n').length : 0;
  return { words, chars, lines };
}

export function NotesApp(): React.ReactElement {
  const isElectron = typeof window !== 'undefined' && Boolean(window.oos?.notes);

  const [notes, setNotes] = useState<NoteDoc[]>(FALLBACK_NOTES);
  const [selectedId, setSelectedId] = useState<string>('scratchpad');
  const [searchQuery, setSearchQuery] = useState('');
  const [editorMode, setEditorMode] = useState<EditorMode>('split');

  // Active editor controlled draft
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<number>(Date.now());
  const [copied, setCopied] = useState(false);

  const saveTimerRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dirtyRef = useRef<boolean>(false);
  const selectedIdRef = useRef<string>(selectedId);
  selectedIdRef.current = selectedId;

  const scratchpadNote = useMemo(
    () => notes.find((n) => n.isScratchpad) ?? notes[0] ?? null,
    [notes]
  );

  const activeNote = useMemo(
    () => notes.find((n) => n.id === selectedId) ?? scratchpadNote,
    [notes, selectedId, scratchpadNote]
  );

  // Sync draft when switching notes
  useEffect(() => {
    if (!activeNote) return;
    setDraftTitle(activeNote.title);
    setDraftContent(activeNote.content);
    setLastSavedAt(activeNote.updatedAt);
    setSaveState('saved');
    dirtyRef.current = false;
  }, [activeNote?.id]);

  // Initial load & live bidirectional sync from Electron main
  useEffect(() => {
    if (!isElectron || !window.oos?.notes) return;

    const loadAll = async (): Promise<void> => {
      try {
        const [list, pad] = await Promise.all([
          window.oos.notes.list(),
          window.oos.notes.getScratchpad(),
        ]);
        const hasPad = list.some((n) => n.isScratchpad || n.id === pad.id);
        const merged = hasPad ? list : [pad, ...list];
        setNotes(merged);
        setSelectedId(pad.id);
        setDraftTitle(pad.title);
        setDraftContent(pad.content);
        setLastSavedAt(pad.updatedAt);
      } catch {
        // retain fallback
      }
    };

    void loadAll();

    const unsub = window.oos.onEvent('notes.changed', ({ notes: updated }) => {
      setNotes(updated);
      const current = updated.find((n) => n.id === selectedIdRef.current);
      // Apply incoming remote edits (e.g. from Utility Wing Scratchpad) cleanly
      if (current && !dirtyRef.current) {
        setDraftTitle(current.title);
        setDraftContent(current.content);
        setLastSavedAt(current.updatedAt);
      }
    });

    return () => unsub();
  }, [isElectron]);

  // Persist current draft (debounced)
  const flushSave = useCallback(
    async (note: NoteDoc, title: string, content: string) => {
      const now = Date.now();
      setNotes((prev) =>
        prev.map((n) => (n.id === note.id ? { ...n, title, content, updatedAt: now } : n))
      );

      if (isElectron && window.oos?.notes) {
        try {
          if (note.isScratchpad) {
            const saved = await window.oos.notes.saveScratchpad(content);
            setLastSavedAt(saved.updatedAt);
          } else {
            const saved = await window.oos.notes.update(note.id, { title, content });
            if (saved) setLastSavedAt(saved.updatedAt);
          }
        } catch {
          // ignore transient write errors
        }
      } else {
        setLastSavedAt(now);
      }

      dirtyRef.current = false;
      setSaveState('saved');
    },
    [isElectron]
  );

  const scheduleSave = useCallback(
    (note: NoteDoc, title: string, content: string) => {
      dirtyRef.current = true;
      setSaveState('saving');
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void flushSave(note, title, content);
      }, 350);
    },
    [flushSave]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const handleTitleChange = (nextTitle: string): void => {
    setDraftTitle(nextTitle);
    if (activeNote && !activeNote.isScratchpad) {
      scheduleSave(activeNote, nextTitle, draftContent);
    }
  };

  const handleContentChange = (nextContent: string): void => {
    setDraftContent(nextContent);
    if (activeNote) {
      scheduleSave(activeNote, draftTitle, nextContent);
    }
  };

  const handleCreateNote = async (): Promise<void> => {
    if (isElectron && window.oos?.notes) {
      try {
        const created = await window.oos.notes.create('Untitled Note', '');
        setNotes((prev) => [created, ...prev.filter((n) => n.id !== created.id)]);
        setSelectedId(created.id);
        return;
      } catch {
        // fallback below
      }
    }
    const created: NoteDoc = {
      id: `note-${Date.now()}`,
      title: 'Untitled Note',
      content: '',
      pinned: false,
      updatedAt: Date.now(),
      createdAt: Date.now(),
    };
    setNotes((prev) => [...prev, created]);
    setSelectedId(created.id);
  };

  const handleDeleteNote = async (note: NoteDoc, e: React.MouseEvent): Promise<void> => {
    e.stopPropagation();
    if (note.isScratchpad) return;
    if (isElectron && window.oos?.notes) {
      await window.oos.notes.remove(note.id).catch(() => {});
    }
    setNotes((prev) => {
      const next = prev.filter((n) => n.id !== note.id);
      if (selectedId === note.id) {
        const fallback = next.find((n) => n.isScratchpad) ?? next[0];
        if (fallback) setSelectedId(fallback.id);
      }
      return next;
    });
  };

  const handleTogglePin = async (note: NoteDoc, e: React.MouseEvent): Promise<void> => {
    e.stopPropagation();
    if (note.isScratchpad) return;
    const nextPinned = !note.pinned;
    setNotes((prev) =>
      prev.map((n) => (n.id === note.id ? { ...n, pinned: nextPinned } : n))
    );
    if (isElectron && window.oos?.notes) {
      await window.oos.notes.update(note.id, { pinned: nextPinned }).catch(() => {});
    }
  };

  const handleToggleCheckbox = (lineIdx: number): void => {
    const lines = draftContent.replace(/\r\n/g, '\n').split('\n');
    const target = lines[lineIdx];
    if (target === undefined) return;
    if (/^\s*[-*+]\s+\[ \]/.test(target)) {
      lines[lineIdx] = target.replace('[ ]', '[x]');
    } else if (/^\s*[-*+]\s+\[[xX]\]/.test(target)) {
      lines[lineIdx] = target.replace(/\[[xX]\]/, '[ ]');
    } else {
      return;
    }
    handleContentChange(lines.join('\n'));
  };

  const insertMarkdown = (prefix: string, suffix = ''): void => {
    const el = textareaRef.current;
    if (!el) {
      handleContentChange(`${draftContent}${prefix}${suffix}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = draftContent.slice(start, end);
    const next =
      draftContent.slice(0, start) + prefix + selected + suffix + draftContent.slice(end);
    handleContentChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + prefix.length + selected.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const regularNotes = useMemo(() => {
    const nonScratch = notes.filter((n) => !n.isScratchpad);
    const filtered = searchQuery.trim()
      ? fuzzyFilter(nonScratch, searchQuery, (n) => [n.title, n.content]).map((h) => h.item)
      : [...nonScratch].sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.updatedAt - a.updatedAt;
        });
    return filtered;
  }, [notes, searchQuery]);

  const stats = useMemo(() => computeStats(draftContent), [draftContent]);

  return (
    <div className="glass flex h-full w-full flex-col overflow-hidden rounded-[16px] text-white/90">
      {/* ==================== TITLEBAR ==================== */}
      <header className="drag-region flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] bg-[#11141e]/85 px-4 text-[12px]">
        <div className="flex items-center gap-3">
          <TrafficLights />
          <span className="font-semibold text-white">O-OS Notes</span>
          {activeNote?.isScratchpad && (
            <span className="flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.05] px-2 py-0.5 text-[11px] text-white/75">
              <span className="h-1.5 w-1.5 rounded-full bg-[#28c840]" />
              <span>Synced with Wing</span>
            </span>
          )}
        </div>

        {/* Mode Switcher: Edit / Split / Preview + Copy */}
        <div className="no-drag flex items-center gap-2">
          <div className="flex items-center rounded-lg border border-white/[0.07] bg-white/[0.04] p-0.5">
            {(
              [
                { id: 'edit', label: 'Edit', Icon: PenLine },
                { id: 'split', label: 'Split', Icon: Columns2 },
                { id: 'preview', label: 'Preview', Icon: Eye },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setEditorMode(id)}
                className={`flex items-center gap-1.5 rounded-md px-2 py-1 transition ${
                  editorMode === id
                    ? 'bg-white/[0.14] font-medium text-white'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                <Icon size={12} strokeWidth={1.65} />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              void copyToClipboard(draftContent).then((ok) => {
                if (ok) {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }
              });
            }}
            title="Copy Note"
            className="flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.05] px-2.5 text-white/75 transition hover:bg-white/[0.12] hover:text-white"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </header>

      {/* ==================== BODY: SIDEBAR + EDITOR ==================== */}
      <div className="flex min-h-0 flex-1">
        {/* Frosted Notes Sidebar */}
        <aside className="app-sidebar flex w-56 shrink-0 flex-col overflow-hidden p-3 text-[12px]">
          {/* Search + New Note */}
          <div className="flex items-center gap-1.5 pb-3">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 py-1.5">
              <Search size={12} className="shrink-0 text-white/40" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search notes..."
                className="w-full bg-transparent text-[12px] text-white placeholder-white/35 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-white/40 hover:text-white"
                >
                  <X size={11} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleCreateNote()}
              title="New Note"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.10] bg-white/[0.08] text-white transition hover:bg-white/[0.16]"
            >
              <Plus size={14} strokeWidth={1.8} />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto">
            {/* Pinned Wing Scratchpad */}
            {scratchpadNote && (
              <div>
                <div className="px-2 pb-1 text-[12px] font-medium text-white/38">
                  Pinned Scratchpad
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(scratchpadNote.id)}
                  className={`w-full rounded-xl border p-2.5 text-left transition ${
                    activeNote?.id === scratchpadNote.id
                      ? 'border-white/20 bg-white/[0.11] text-white'
                      : 'border-white/[0.06] bg-white/[0.03] text-white/75 hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Sparkles size={12} strokeWidth={1.7} className="text-white/80" />
                      <span>Wing Scratchpad</span>
                    </span>
                    <span className="flex items-center gap-1 text-[11px] text-emerald-300/90">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#28c840]" />
                      <span>Live</span>
                    </span>
                  </div>
                  <div className="mt-1 truncate text-white/45">
                    {scratchpadNote.content.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '') ||
                      'Live synced with Utility Wing...'}
                  </div>
                </button>
              </div>
            )}

            {/* User Notes List */}
            <div>
              <div className="px-2 pb-1 text-[12px] font-medium text-white/38">
                Notes ({regularNotes.length})
              </div>
              <div className="space-y-1">
                {regularNotes.length === 0 ? (
                  <div className="px-2 py-4 text-center text-white/35">
                    {searchQuery ? 'No matching notes' : 'Click + to create a note'}
                  </div>
                ) : (
                  regularNotes.map((note) => {
                    const isSelected = activeNote?.id === note.id;
                    const firstLine =
                      note.content
                        .split('\n')
                        .find((l) => l.trim())
                        ?.replace(/^#+\s*/, '') || 'Empty note';
                    return (
                      <div
                        key={note.id}
                        onClick={() => setSelectedId(note.id)}
                        className={`group cursor-pointer rounded-xl p-2.5 transition ${
                          isSelected
                            ? 'bg-white/[0.10] text-white'
                            : 'text-white/70 hover:bg-white/[0.05] hover:text-white/90'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate font-medium">
                            {note.title || 'Untitled Note'}
                          </span>
                          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={(e) => void handleTogglePin(note, e)}
                              title={note.pinned ? 'Unpin' : 'Pin'}
                              className={`rounded p-1 hover:bg-white/10 ${
                                note.pinned ? 'text-white opacity-100' : 'text-white/45'
                              }`}
                            >
                              <Pin size={11} />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => void handleDeleteNote(note, e)}
                              title="Delete note"
                              className="rounded p-1 text-white/45 hover:bg-rose-500/25 hover:text-rose-200"
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>
                        <div className="mt-0.5 truncate text-white/40">{firstLine}</div>
                        <div className="mono mt-1 text-[11px] text-white/30">
                          {formatRelativeTime(note.updatedAt)}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </aside>

        {/* Matte Obsidian Editor / Preview Canvas */}
        <main className="app-body flex min-w-0 flex-1 flex-col overflow-hidden">
          {activeNote ? (
            <>
              {/* Title + Subtle Markdown Formatting Bar */}
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3">
                {activeNote.isScratchpad ? (
                  <div className="text-[17px] font-semibold tracking-[-0.025em] text-white">
                    Wing Scratchpad
                  </div>
                ) : (
                  <input
                    value={draftTitle}
                    onChange={(e) => handleTitleChange(e.target.value)}
                    placeholder="Note title..."
                    className="w-full bg-transparent text-[17px] font-semibold tracking-[-0.025em] text-white placeholder-white/30 outline-none"
                  />
                )}

                {editorMode !== 'preview' && (
                  <div className="flex shrink-0 items-center gap-0.5 text-white/55">
                    <button
                      type="button"
                      onClick={() => insertMarkdown('## ')}
                      title="Heading"
                      className="rounded-md p-1.5 hover:bg-white/[0.08] hover:text-white"
                    >
                      <Heading2 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => insertMarkdown('**', '**')}
                      title="Bold"
                      className="rounded-md p-1.5 hover:bg-white/[0.08] hover:text-white"
                    >
                      <Bold size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => insertMarkdown('*', '*')}
                      title="Italic"
                      className="rounded-md p-1.5 hover:bg-white/[0.08] hover:text-white"
                    >
                      <Italic size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => insertMarkdown('`', '`')}
                      title="Inline Code"
                      className="rounded-md p-1.5 hover:bg-white/[0.08] hover:text-white"
                    >
                      <Code size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => insertMarkdown('- [ ] ')}
                      title="Checklist item"
                      className="rounded-md p-1.5 hover:bg-white/[0.08] hover:text-white"
                    >
                      <CheckSquare size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => insertMarkdown('> ')}
                      title="Quote"
                      className="rounded-md p-1.5 hover:bg-white/[0.08] hover:text-white"
                    >
                      <Quote size={13} />
                    </button>
                  </div>
                )}
              </div>

              {/* Editor / Split / Preview Area */}
              <div className="flex min-h-0 flex-1 divide-x divide-white/[0.06] overflow-hidden">
                {(editorMode === 'edit' || editorMode === 'split') && (
                  <textarea
                    ref={textareaRef}
                    value={draftContent}
                    onChange={(e) => handleContentChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Tab') {
                        e.preventDefault();
                        insertMarkdown('  ');
                      }
                    }}
                    spellCheck={false}
                    placeholder="Write in Markdown or plain text..."
                    className="mono h-full flex-1 resize-none bg-transparent p-5 text-[13px] leading-6 text-white/88 placeholder-white/25 outline-none"
                  />
                )}

                {(editorMode === 'preview' || editorMode === 'split') && (
                  <div className="h-full flex-1 overflow-y-auto p-6">
                    <MarkdownRenderer
                      content={draftContent}
                      onToggleCheckbox={handleToggleCheckbox}
                    />
                  </div>
                )}
              </div>

              {/* Status Footer */}
              <footer className="flex h-7 shrink-0 items-center justify-between border-t border-white/[0.06] bg-[#0d1017] px-4 text-[12px] text-white/45">
                <div className="mono flex items-center gap-3">
                  <span>{stats.words} words</span>
                  <span>{stats.chars} chars</span>
                  <span>{stats.lines} lines</span>
                </div>
                <div className="mono flex items-center gap-2">
                  <span>
                    {saveState === 'saving'
                      ? 'Saving...'
                      : `Saved ${formatRelativeTime(lastSavedAt)}`}
                  </span>
                </div>
              </footer>
            </>
          ) : (
            <div className="m-auto text-white/40">Select or create a note</div>
          )}
        </main>
      </div>
    </div>
  );
}
