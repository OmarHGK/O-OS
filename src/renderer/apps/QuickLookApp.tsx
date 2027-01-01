import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FileCode2,
  Inbox,
  Maximize2,
  Minimize2,
  WrapText,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { FsEntry } from '@shared/ipc-types';
import {
  FileTypeBadge,
  MarkdownRenderer,
  TrafficLights,
  classifyFile,
  copyToClipboard,
  formatBytes,
  formatRelativeTime,
  getBaseName,
  getKindLabel,
  toLocalFileUrl,
} from './shared';

const PREVIEW_SAMPLES: Record<string, { entry: FsEntry; content: string }> = {
  code: {
    entry: {
      name: 'AcrylicHelper.cs',
      path: 'D:\\O-OS\\native\\AcrylicHelper.cs',
      kind: 'file',
      extension: '.cs',
      sizeBytes: 18_432,
      modifiedAt: Date.now() - 360_000,
      createdAt: Date.now() - 86_400_000 * 3,
      isHidden: false,
    },
    content: `using System;
using System.Runtime.InteropServices;

namespace OosBridge {
  public static class AcrylicHelper {
    public static void EnableAcrylic(IntPtr hwnd, uint gradientColor = 0x99121622) {
      var policy = new AccentPolicy {
        AccentState = AccentState.ACCENT_ENABLE_ACRYLICBLURBEHIND,
        GradientColor = gradientColor,
      };
      SetWindowCompositionAttribute(hwnd, ref policy);
    }
  }
}`,
  },
  markdown: {
    entry: {
      name: 'Architecture.md',
      path: 'D:\\O-OS\\Architecture.md',
      kind: 'file',
      extension: '.md',
      sizeBytes: 6_240,
      modifiedAt: Date.now() - 180_000,
      createdAt: Date.now() - 86_400_000 * 2,
      isHidden: false,
    },
    content: `# O-OS Quick Look

Instant frosted glass previewer for **Images**, **Videos**, **PDFs**, **Code**, and **Markdown**.

## Highlights
- [x] Zero-lag Spacebar activation
- [x] Line-numbered \`JetBrains Mono\` source view
- [x] 1-click stash to **Island Drop Pocket**

\`\`\`ts
await window.oos.shell.openNativeApp('quick-look', { filePath });
\`\`\`

> Press \`Space\` or \`Esc\` at any time to dismiss.`,
  },
};

function resolveInitialPath(): string | null {
  const params = new URLSearchParams(window.location.search);
  return params.get('path') ?? params.get('filePath');
}

export function QuickLookApp(): React.ReactElement {
  const isElectron = typeof window !== 'undefined' && Boolean(window.oos?.fs);

  const [filePath, setFilePath] = useState<string | null>(() => resolveInitialPath());
  const [entry, setEntry] = useState<FsEntry | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Viewer controls
  const [zoom, setZoom] = useState<number>(1);
  const [fitMode, setFitMode] = useState<boolean>(true);
  const [imgDimensions, setImgDimensions] = useState<{ w: number; h: number } | null>(null);
  const [mdMode, setMdMode] = useState<'rendered' | 'raw'>('rendered');
  const [wordWrap, setWordWrap] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [stashed, setStashed] = useState<boolean>(false);
  const [previewSampleKey, setPreviewSampleKey] = useState<'code' | 'markdown'>('code');

  const closeViewer = useCallback(() => {
    void window.oos?.appWindow.close().catch(() => {});
  }, []);

  // Listen for quickLook.openFile IPC pushes
  useEffect(() => {
    if (!window.oos) return;
    const unsub = window.oos.onEvent('quickLook.openFile', ({ filePath: nextPath }) => {
      if (nextPath) {
        setFilePath(nextPath);
      }
    });
    return () => unsub();
  }, []);

  // Spacebar / Escape closes Quick Look
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
      if (e.key === 'Escape' || e.code === 'Space') {
        e.preventDefault();
        closeViewer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeViewer]);

  // Load metadata & text when filePath changes
  useEffect(() => {
    setZoom(1);
    setFitMode(true);
    setImgDimensions(null);
    setError(null);
    setStashed(false);

    if (!filePath) {
      if (!isElectron) {
        const sample = PREVIEW_SAMPLES[previewSampleKey];
        setEntry(sample.entry);
        setTextContent(sample.content);
      } else {
        setEntry(null);
        setTextContent(null);
      }
      return;
    }

    let cancelled = false;
    setLoading(true);

    const load = async (): Promise<void> => {
      try {
        if (isElectron && window.oos?.fs) {
          const stat = await window.oos.fs.stat(filePath);
          if (cancelled) return;
          const resolvedEntry: FsEntry = stat ?? {
            name: getBaseName(filePath),
            path: filePath,
            kind: 'file',
            extension: '',
            sizeBytes: 0,
            modifiedAt: Date.now(),
            createdAt: Date.now(),
            isHidden: false,
          };
          setEntry(resolvedEntry);

          const cat = classifyFile(resolvedEntry.name, resolvedEntry.kind === 'directory');
          if (cat === 'code' || cat === 'markdown' || cat === 'text' || cat === 'spreadsheet') {
            const raw = await window.oos.fs.readText(filePath, 512 * 1024);
            if (!cancelled) setTextContent(raw);
          } else {
            setTextContent(null);
          }
        } else {
          const sample = PREVIEW_SAMPLES[previewSampleKey];
          setEntry({ ...sample.entry, name: getBaseName(filePath), path: filePath });
          setTextContent(sample.content);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to preview file');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [filePath, isElectron, previewSampleKey]);

  const activeName = entry?.name ?? (filePath ? getBaseName(filePath) : 'Quick Look');
  const activePath = entry?.path ?? filePath ?? '';
  const category = useMemo(
    () => (entry ? classifyFile(entry.name, entry.kind === 'directory') : 'other'),
    [entry]
  );
  const fileUrl = useMemo(() => (activePath ? toLocalFileUrl(activePath) : ''), [activePath]);

  const isTextLike =
    category === 'code' ||
    category === 'markdown' ||
    category === 'text' ||
    category === 'spreadsheet';

  const codeLines = useMemo(() => {
    if (!textContent) return [];
    return textContent.replace(/\r\n/g, '\n').split('\n');
  }, [textContent]);

  const handleCopyText = (): void => {
    if (!textContent) return;
    void copyToClipboard(textContent).then((ok) => {
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }
    });
  };

  const handleAddToPocket = (): void => {
    if (!activePath) return;
    void window.oos?.pocket
      .addFiles([activePath])
      .then(() => {
        setStashed(true);
        setTimeout(() => setStashed(false), 1800);
      })
      .catch(() => {});
  };

  return (
    <div className="glass flex h-full w-full flex-col overflow-hidden rounded-[18px] text-white/90">
      {/* ==================== HEADER BAR ==================== */}
      <header className="drag-region flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] bg-[#10131c]/90 px-4 text-[12px]">
        <div className="flex min-w-0 items-center gap-3">
          <TrafficLights onClose={closeViewer} />
          {entry && <FileTypeBadge name={entry.name} isDirectory={entry.kind === 'directory'} size="sm" />}
          <span className="truncate font-medium text-white">{activeName}</span>
          {entry && (
            <span className="mono hidden shrink-0 text-white/45 sm:inline">
              {getKindLabel(entry.name, entry.kind === 'directory')} · {formatBytes(entry.sizeBytes)}
            </span>
          )}
        </div>

        {/* Header Actions */}
        <div className="no-drag flex shrink-0 items-center gap-1.5">
          {/* Preview sample switcher when opened standalone without a file path */}
          {!filePath && !isElectron && (
            <div className="mr-1 flex items-center rounded-lg border border-white/[0.08] bg-white/[0.04] p-0.5">
              <button
                type="button"
                onClick={() => setPreviewSampleKey('code')}
                className={`rounded-md px-2 py-0.5 transition ${
                  previewSampleKey === 'code' ? 'bg-white/[0.14] text-white' : 'text-white/50'
                }`}
              >
                Code
              </button>
              <button
                type="button"
                onClick={() => setPreviewSampleKey('markdown')}
                className={`rounded-md px-2 py-0.5 transition ${
                  previewSampleKey === 'markdown' ? 'bg-white/[0.14] text-white' : 'text-white/50'
                }`}
              >
                Markdown
              </button>
            </div>
          )}

          {/* Markdown Rendered / Raw Toggle */}
          {category === 'markdown' && textContent !== null && (
            <div className="flex items-center rounded-lg border border-white/[0.08] bg-white/[0.04] p-0.5">
              <button
                type="button"
                onClick={() => setMdMode('rendered')}
                className={`flex items-center gap-1 rounded-md px-2 py-0.5 transition ${
                  mdMode === 'rendered'
                    ? 'bg-white/[0.14] font-medium text-white'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                <Eye size={12} />
                <span>Rendered</span>
              </button>
              <button
                type="button"
                onClick={() => setMdMode('raw')}
                className={`flex items-center gap-1 rounded-md px-2 py-0.5 transition ${
                  mdMode === 'raw'
                    ? 'bg-white/[0.14] font-medium text-white'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                <FileCode2 size={12} />
                <span>Raw</span>
              </button>
            </div>
          )}

          {/* Image Zoom Controls */}
          {category === 'image' && (
            <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-white/[0.04] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setFitMode(false);
                  setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))));
                }}
                title="Zoom Out"
                className="flex h-6 w-6 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white"
              >
                <ZoomOut size={13} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setFitMode((f) => !f);
                  setZoom(1);
                }}
                title={fitMode ? 'Actual Size (100%)' : 'Fit to Frame'}
                className="mono flex h-6 items-center gap-1 rounded-md px-2 text-white/80 hover:bg-white/10"
              >
                {fitMode ? <Maximize2 size={11} /> : <Minimize2 size={11} />}
                <span>{fitMode ? 'Fit' : `${Math.round(zoom * 100)}%`}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFitMode(false);
                  setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))));
                }}
                title="Zoom In"
                className="flex h-6 w-6 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white"
              >
                <ZoomIn size={13} />
              </button>
            </div>
          )}

          {/* Code Copy + Word Wrap */}
          {isTextLike && textContent !== null && (
            <>
              {(category !== 'markdown' || mdMode === 'raw') && (
                <button
                  type="button"
                  onClick={() => setWordWrap((w) => !w)}
                  title="Toggle Word Wrap"
                  className={`flex h-7 w-7 items-center justify-center rounded-lg border transition ${
                    wordWrap
                      ? 'border-white/25 bg-white/[0.14] text-white'
                      : 'border-white/[0.08] bg-white/[0.05] text-white/65 hover:bg-white/[0.12] hover:text-white'
                  }`}
                >
                  <WrapText size={13} strokeWidth={1.65} />
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyText}
                className="flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.05] px-2.5 text-white/80 transition hover:bg-white/[0.13] hover:text-white"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </>
          )}

          {/* Add to Island Pocket */}
          {activePath && (
            <button
              type="button"
              onClick={handleAddToPocket}
              title="Add to Island Drop Pocket"
              className="flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.05] px-2.5 text-white/80 transition hover:bg-white/[0.13] hover:text-white"
            >
              {stashed ? <Check size={13} /> : <Inbox size={13} strokeWidth={1.65} />}
              <span className="hidden md:inline">{stashed ? 'Stashed' : 'Island Pocket'}</span>
            </button>
          )}

          {/* Open in VS Code (code/text/markdown) */}
          {activePath && isTextLike && (
            <button
              type="button"
              onClick={() => void window.oos?.fs.openInCode(activePath)}
              title="Open in VS Code"
              className="flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.05] px-2.5 text-white/80 transition hover:bg-white/[0.13] hover:text-white"
            >
              <Code2 size={13} strokeWidth={1.65} />
              <span className="hidden lg:inline">VS Code</span>
            </button>
          )}

          {/* Open in Default App */}
          {activePath && (
            <button
              type="button"
              onClick={() => void window.oos?.fs.openPath(activePath)}
              title="Open in Default App"
              className="flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.06] px-2.5 text-white/85 transition hover:bg-white/[0.14]"
            >
              <ExternalLink size={13} strokeWidth={1.65} />
              <span className="hidden sm:inline">Open</span>
            </button>
          )}

          <button
            type="button"
            onClick={closeViewer}
            title="Close (Space or Esc)"
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.08] text-white/75 transition hover:bg-white/[0.18] hover:text-white"
          >
            <X size={14} strokeWidth={1.8} />
          </button>
        </div>
      </header>

      {/* ==================== PREVIEW BODY ==================== */}
      <main className="app-body flex min-h-0 flex-1 flex-col overflow-hidden">
        {loading ? (
          <div className="m-auto text-[13px] text-white/45">Loading preview...</div>
        ) : error ? (
          <div className="m-auto flex flex-col items-center gap-2 text-center">
            <div className="text-[13px] text-rose-300/90">{error}</div>
            {activePath && <div className="mono text-[12px] text-white/40">{activePath}</div>}
          </div>
        ) : !entry ? (
          <div className="m-auto flex flex-col items-center gap-2 text-center text-white/45">
            <Eye size={28} strokeWidth={1.4} className="text-white/25" />
            <div className="text-[13px]">Select a file in O-OS Finder and press Space</div>
          </div>
        ) : category === 'image' ? (
          /* IMAGE VIEWER */
          <div className="flex flex-1 items-center justify-center overflow-auto bg-black/35 p-4">
            <img
              src={fileUrl}
              alt={entry.name}
              onClick={() => {
                setFitMode((f) => !f);
                setZoom(1);
              }}
              onLoad={(e) => {
                const img = e.currentTarget;
                setImgDimensions({ w: img.naturalWidth, h: img.naturalHeight });
              }}
              style={
                fitMode
                  ? undefined
                  : {
                      width: imgDimensions ? `${Math.round(imgDimensions.w * zoom)}px` : undefined,
                      maxWidth: 'none',
                    }
              }
              className={`rounded-lg shadow-2xl transition-transform duration-200 ${
                fitMode
                  ? 'max-h-full max-w-full cursor-zoom-in object-contain'
                  : 'cursor-zoom-out'
              }`}
            />
          </div>
        ) : category === 'video' ? (
          /* VIDEO VIEWER */
          <div className="flex flex-1 items-center justify-center bg-black/45 p-4">
            <video
              src={fileUrl}
              controls
              autoPlay
              className="max-h-full max-w-full rounded-xl border border-white/[0.08] bg-black shadow-2xl"
            />
          </div>
        ) : category === 'audio' ? (
          /* AUDIO VIEWER */
          <div className="m-auto flex w-full max-w-md flex-col items-center gap-5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-8">
            <FileTypeBadge name={entry.name} size="lg" />
            <div className="text-center">
              <div className="text-[15px] font-medium text-white">{entry.name}</div>
              <div className="mono mt-1 text-[12px] text-white/45">
                {getKindLabel(entry.name)} · {formatBytes(entry.sizeBytes)}
              </div>
            </div>
            <audio src={fileUrl} controls className="w-full" />
          </div>
        ) : category === 'pdf' ? (
          /* PDF VIEWER */
          <div className="flex flex-1 flex-col bg-black/30 p-2">
            <iframe
              src={fileUrl}
              title={entry.name}
              className="h-full w-full rounded-xl border border-white/[0.08] bg-[#141720]"
            />
          </div>
        ) : category === 'markdown' && mdMode === 'rendered' && textContent !== null ? (
          /* MARKDOWN RENDERED VIEWER */
          <div className="flex-1 overflow-y-auto px-8 py-6">
            <div className="mx-auto max-w-3xl">
              <MarkdownRenderer content={textContent} />
            </div>
          </div>
        ) : isTextLike && textContent !== null ? (
          /* LINE-NUMBERED CODE / TEXT VIEWER */
          <div className="flex-1 overflow-auto bg-[#0b0d14]/95 py-3">
            <table className="mono w-full border-collapse text-[12px] leading-6">
              <tbody>
                {codeLines.map((line, idx) => (
                  <tr key={idx} className="hover:bg-white/[0.03]">
                    <td className="w-12 shrink-0 select-none border-r border-white/[0.05] pr-3 pl-3 text-right align-top text-white/28">
                      {idx + 1}
                    </td>
                    <td
                      className={`select-text pl-4 pr-5 text-white/85 ${
                        wordWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
                      }`}
                    >
                      {line || ' '}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          /* BINARY / FALLBACK VIEWER */
          <div className="m-auto flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-8 text-center">
            <FileTypeBadge name={entry.name} isDirectory={entry.kind === 'directory'} size="lg" />
            <div>
              <div className="text-[15px] font-medium text-white">{entry.name}</div>
              <div className="mono mt-1 text-[12px] text-white/45">
                {getKindLabel(entry.name, entry.kind === 'directory')} ·{' '}
                {formatBytes(entry.sizeBytes)}
              </div>
            </div>
            <div className="w-full space-y-1.5 border-t border-white/[0.07] pt-3 text-left text-[12px] text-white/55">
              <div className="flex justify-between gap-4">
                <span>Modified</span>
                <span className="mono text-white/80">{formatRelativeTime(entry.modifiedAt)}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span>Location</span>
                <span title={entry.path} className="mono truncate text-white/75">
                  {entry.path}
                </span>
              </div>
            </div>
            {activePath && (
              <button
                type="button"
                onClick={() => void window.oos?.fs.openPath(activePath)}
                className="mt-1 flex items-center gap-2 rounded-xl bg-white/[0.12] px-4 py-2 text-[12px] font-medium text-white transition hover:bg-white/[0.20]"
              >
                <ExternalLink size={13} />
                <span>Open in Default App</span>
              </button>
            )}
          </div>
        )}
      </main>

      {/* ==================== FOOTER BAR ==================== */}
      <footer className="flex h-7 shrink-0 items-center justify-between border-t border-white/[0.06] bg-[#0d1017] px-4 text-[12px] text-white/45">
        <div className="mono flex items-center gap-3 truncate">
          {imgDimensions && (
            <span>
              {imgDimensions.w} × {imgDimensions.h} px
            </span>
          )}
          {isTextLike && textContent !== null && <span>{codeLines.length} lines</span>}
          {entry && <span>{formatBytes(entry.sizeBytes)}</span>}
          {entry && <span className="hidden sm:inline">Modified {formatRelativeTime(entry.modifiedAt)}</span>}
        </div>
        <div className="mono shrink-0 text-white/40">Space / Esc to close</div>
      </footer>
    </div>
  );
}
