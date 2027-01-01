import React, { useState } from 'react';
import {
  Check,
  Copy,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  Minus,
  Plus,
  X,
} from 'lucide-react';

// ============================================================================
// Window Traffic Lights (Authentic macOS Sequoia controls -> window.oos.appWindow)
// ============================================================================

export interface TrafficLightsProps {
  compact?: boolean;
  onClose?: () => void;
  onMinimize?: () => void;
  onMaximize?: () => void;
  hideMaximize?: boolean;
}

export function TrafficLights({
  compact = false,
  onClose,
  onMinimize,
  onMaximize,
  hideMaximize = false,
}: TrafficLightsProps): React.ReactElement {
  const [hovered, setHovered] = useState(false);
  const dotSize = compact ? 'h-2.5 w-2.5' : 'h-3 w-3';
  const iconSize = compact ? 6 : 7;

  const handleClose = (): void => {
    if (onClose) {
      onClose();
      return;
    }
    void window.oos?.appWindow.close().catch(() => {});
  };

  const handleMinimize = (): void => {
    if (onMinimize) {
      onMinimize();
      return;
    }
    void window.oos?.appWindow.minimize().catch(() => {});
  };

  const handleMaximize = (): void => {
    if (onMaximize) {
      onMaximize();
      return;
    }
    void window.oos?.appWindow.toggleMaximize().catch(() => {});
  };

  return (
    <div
      className="no-drag flex shrink-0 items-center gap-2"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        onClick={handleClose}
        aria-label="Close window"
        title="Close"
        className={`${dotSize} flex items-center justify-center rounded-full bg-[#ff5f57] text-black/75 transition-opacity hover:opacity-90`}
      >
        {hovered && <X size={iconSize} strokeWidth={2.6} />}
      </button>
      <button
        type="button"
        onClick={handleMinimize}
        aria-label="Minimize window"
        title="Minimize"
        className={`${dotSize} flex items-center justify-center rounded-full bg-[#febc2e] text-black/75 transition-opacity hover:opacity-90`}
      >
        {hovered && <Minus size={iconSize} strokeWidth={2.6} />}
      </button>
      {!hideMaximize && (
        <button
          type="button"
          onClick={handleMaximize}
          aria-label="Maximize window"
          title="Maximize"
          className={`${dotSize} flex items-center justify-center rounded-full bg-[#28c840] text-black/75 transition-opacity hover:opacity-90`}
        >
          {hovered && <Plus size={iconSize} strokeWidth={2.6} />}
        </button>
      )}
    </div>
  );
}

// ============================================================================
// Monochrome Tactile Switch (No neon cyan/purple glows)
// ============================================================================

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: ToggleSwitchProps): React.ReactElement {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`no-drag relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full border transition-colors duration-200 ${
        disabled
          ? 'cursor-not-allowed border-white/10 bg-white/[0.06] opacity-50'
          : checked
            ? 'cursor-pointer border-white/30 bg-white/85'
            : 'cursor-pointer border-white/12 bg-white/[0.10] hover:bg-white/[0.16]'
      }`}
    >
      <span
        className={`inline-block h-[14px] w-[14px] rounded-full shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-[18px] bg-[#0b0e15]' : 'translate-x-[2px] bg-white/85'
        }`}
      />
    </button>
  );
}

// ============================================================================
// Formatting & Path Utilities
// ============================================================================

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  const formatted = exp === 0 ? String(Math.round(val)) : val >= 100 ? val.toFixed(0) : val.toFixed(1);
  return `${formatted} ${units[exp]}`;
}

export function formatRelativeTime(timestampMs: number): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return '—';
  const now = Date.now();
  const diffSec = Math.round((now - timestampMs) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;

  const date = new Date(timestampMs);
  const today = new Date();
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();

  if (sameDay) {
    return `Today, ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }

  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) {
    return `Yesterday, ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }

  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: date.getFullYear() !== today.getFullYear() ? 'numeric' : undefined });
}

export function toLocalFileUrl(filePath: string): string {
  if (!filePath) return '';
  if (/^(https?:|data:|blob:|file:)/i.test(filePath)) return filePath;
  const normalized = filePath.replace(/\\/g, '/');
  const encoded = normalized
    .split('/')
    .map((seg, idx) => (idx === 0 && /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)))
    .join('/');
  return normalized.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`;
}

export function getExtension(filePathOrName: string): string {
  const base = filePathOrName.replace(/\\/g, '/').split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot).toLowerCase();
}

export function getBaseName(filePath: string): string {
  const clean = filePath.replace(/[\\/]+$/, '');
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

export function getParentDir(filePath: string): string {
  const clean = filePath.replace(/[\\/]+$/, '');
  const idx = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
  if (idx < 0) return filePath;
  if (idx === 2 && clean[1] === ':') return `${clean.slice(0, 2)}\\`;
  return clean.slice(0, idx) || filePath;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (window.oos?.clipboard) {
      return await window.oos.clipboard.copyText(text);
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  return false;
}

// ============================================================================
// File Type Classification & Crisp Geometric File Badges
// ============================================================================

export type FileCategory =
  | 'folder'
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'markdown'
  | 'code'
  | 'text'
  | 'spreadsheet'
  | 'archive'
  | 'other';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.ico', '.avif']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mkv', '.mov', '.m4v', '.avi', '.wmv']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.opus']);
const MD_EXTS = new Set(['.md', '.mdx', '.markdown']);
const CODE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.cs', '.py', '.json', '.css', '.scss',
  '.less', '.html', '.htm', '.xml', '.yml', '.yaml', '.toml', '.ps1', '.sh', '.bash',
  '.bat', '.cmd', '.sql', '.rs', '.go', '.cpp', '.cc', '.c', '.h', '.hpp', '.java',
  '.kt', '.swift', '.rb', '.php', '.lua', '.vue', '.svelte', '.ini', '.conf', '.env',
  '.gitignore', '.dockerfile',
]);
const TEXT_EXTS = new Set(['.txt', '.log', '.rtf', '.cfg']);
const SHEET_EXTS = new Set(['.csv', '.tsv', '.xlsx', '.xls']);
const ARCHIVE_EXTS = new Set(['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz']);

export function classifyFile(nameOrPath: string, isDirectory = false): FileCategory {
  if (isDirectory) return 'folder';
  const ext = getExtension(nameOrPath);
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (ext === '.pdf') return 'pdf';
  if (MD_EXTS.has(ext)) return 'markdown';
  if (CODE_EXTS.has(ext)) return 'code';
  if (SHEET_EXTS.has(ext)) return 'spreadsheet';
  if (TEXT_EXTS.has(ext)) return 'text';
  if (ARCHIVE_EXTS.has(ext)) return 'archive';
  return 'other';
}

export function getKindLabel(nameOrPath: string, isDirectory = false): string {
  if (isDirectory) return 'Folder';
  const cat = classifyFile(nameOrPath, false);
  const ext = getExtension(nameOrPath).replace('.', '').toUpperCase();
  switch (cat) {
    case 'image':
      return ext ? `${ext} Image` : 'Image';
    case 'video':
      return ext ? `${ext} Video` : 'Video';
    case 'audio':
      return ext ? `${ext} Audio` : 'Audio';
    case 'pdf':
      return 'PDF Document';
    case 'markdown':
      return 'Markdown';
    case 'code':
      return ext ? `${ext} Source` : 'Source Code';
    case 'spreadsheet':
      return ext ? `${ext} Data` : 'Spreadsheet';
    case 'text':
      return 'Plain Text';
    case 'archive':
      return ext ? `${ext} Archive` : 'Archive';
    default:
      return ext ? `${ext} File` : 'Document';
  }
}

export interface FileTypeBadgeProps {
  name: string;
  isDirectory?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export function FileTypeBadge({
  name,
  isDirectory = false,
  size = 'sm',
}: FileTypeBadgeProps): React.ReactElement {
  const category = classifyFile(name, isDirectory);

  if (size === 'lg') {
    const iconProps = { size: 24, strokeWidth: 1.5 };
    switch (category) {
      case 'folder':
        return (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-sky-300/20 bg-sky-400/12 text-sky-300">
            <Folder {...iconProps} />
          </div>
        );
      case 'image':
        return (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-sky-300/20 bg-sky-500/14 text-sky-200">
            <FileImage {...iconProps} />
          </div>
        );
      case 'video':
        return (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-indigo-300/20 bg-indigo-500/14 text-indigo-200">
            <FileVideo {...iconProps} />
          </div>
        );
      case 'audio':
        return (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-teal-300/20 bg-teal-500/14 text-teal-200">
            <FileAudio {...iconProps} />
          </div>
        );
      case 'pdf':
        return (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-rose-300/20 bg-rose-500/14 text-rose-200">
            <FileText {...iconProps} />
          </div>
        );
      case 'markdown':
        return (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-amber-300/20 bg-amber-500/14 text-amber-200">
            <FileText {...iconProps} />
          </div>
        );
      case 'code':
        return (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-300/20 bg-emerald-500/14 text-emerald-200">
            <FileCode2 {...iconProps} />
          </div>
        );
      case 'spreadsheet':
        return (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-300/20 bg-emerald-500/12 text-emerald-200">
            <FileSpreadsheet {...iconProps} />
          </div>
        );
      case 'archive':
        return (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/15 bg-white/[0.07] text-white/75">
            <FileArchive {...iconProps} />
          </div>
        );
      default:
        return (
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/12 bg-white/[0.06] text-white/70">
            <File {...iconProps} />
          </div>
        );
    }
  }

  const boxClass = size === 'md' ? 'h-7 w-7 rounded-lg text-[11px]' : 'h-5 w-5 rounded-[6px] text-[11px]';

  if (category === 'folder') {
    return (
      <span className={`flex shrink-0 items-center justify-center text-sky-300/90 ${size === 'md' ? 'h-7 w-7' : 'h-5 w-5'}`}>
        <Folder size={size === 'md' ? 18 : 15} strokeWidth={1.6} />
      </span>
    );
  }

  const badgeSpec: Record<Exclude<FileCategory, 'folder'>, { label: string; cls: string }> = {
    image: { label: 'IMG', cls: 'border-sky-300/25 bg-sky-500/15 text-sky-200' },
    video: { label: 'VID', cls: 'border-indigo-300/25 bg-indigo-500/15 text-indigo-200' },
    audio: { label: 'AUD', cls: 'border-teal-300/25 bg-teal-500/15 text-teal-200' },
    pdf: { label: 'PDF', cls: 'border-rose-300/25 bg-rose-500/15 text-rose-200' },
    markdown: { label: 'MD', cls: 'border-amber-300/25 bg-amber-500/15 text-amber-200' },
    code: { label: '{}', cls: 'border-emerald-300/25 bg-emerald-500/15 text-emerald-200' },
    spreadsheet: { label: 'CSV', cls: 'border-emerald-300/20 bg-emerald-500/12 text-emerald-200' },
    text: { label: 'TXT', cls: 'border-white/18 bg-white/[0.08] text-white/80' },
    archive: { label: 'ZIP', cls: 'border-white/18 bg-white/[0.08] text-white/75' },
    other: { label: 'DOC', cls: 'border-white/14 bg-white/[0.06] text-white/65' },
  };

  const spec = badgeSpec[category];
  return (
    <span
      className={`mono flex shrink-0 items-center justify-center border font-medium leading-none tracking-tight ${boxClass} ${spec.cls}`}
    >
      {spec.label}
    </span>
  );
}

// ============================================================================
// Safe, High-Typography Markdown Renderer (Shared by QuickLook & Notes)
// ============================================================================

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*|\[([^\]]+)\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={keyIdx++}
          className="mono rounded bg-white/[0.08] px-1.5 py-0.5 text-[12px] text-white/90"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={keyIdx++} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={keyIdx++} className="text-white/45 line-through">
          {token.slice(2, -2)}
        </del>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={keyIdx++} className="italic text-white/90">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('[')) {
      const label = match[2];
      const href = match[3];
      nodes.push(
        <span
          key={keyIdx++}
          title={href}
          className="underline decoration-white/35 underline-offset-2 text-white/90"
        >
          {label}
        </span>
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function CodeBlockView({ code, lang }: { code: string; lang: string }): React.ReactElement {
  const [copied, setCopied] = useState(false);

  const handleCopy = (): void => {
    void copyToClipboard(code).then((ok) => {
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    });
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-white/[0.08] bg-black/35">
      <div className="flex items-center justify-between border-b border-white/[0.06] bg-white/[0.03] px-3 py-1.5 text-[12px] text-white/45">
        <span className="mono">{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-white/60 transition hover:bg-white/[0.08] hover:text-white"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="mono overflow-x-auto p-3.5 text-[12px] leading-6 text-white/85">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export interface MarkdownRendererProps {
  content: string;
  onToggleCheckbox?: (lineIndex: number) => void;
  className?: string;
}

export function MarkdownRenderer({
  content,
  onToggleCheckbox,
  className = '',
}: MarkdownRendererProps): React.ReactElement {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];

  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fenceMatch = /^```(\S*)\s*$/.exec(line.trim());
    if (fenceMatch) {
      const lang = fenceMatch[1];
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // consume closing ```
      elements.push(<CodeBlockView key={key++} code={codeLines.join('\n')} lang={lang} />);
      continue;
    }

    // Blank line
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      elements.push(<hr key={key++} className="my-4 border-white/[0.08]" />);
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? 'mt-5 mb-2.5 text-[20px] font-semibold tracking-[-0.025em] text-white first:mt-0'
          : level === 2
            ? 'mt-4 mb-2 text-[16px] font-semibold tracking-[-0.02em] text-white/95 first:mt-0'
            : level === 3
              ? 'mt-3.5 mb-1.5 text-[14px] font-medium text-white/90 first:mt-0'
              : 'mt-3 mb-1 text-[13px] font-medium text-white/80 first:mt-0';
      elements.push(
        <div key={key++} className={cls}>
          {renderInlineMarkdown(text)}
        </div>
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (line.trim().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      elements.push(
        <blockquote
          key={key++}
          className="my-2.5 border-l-2 border-white/20 bg-white/[0.03] py-1.5 pl-3.5 pr-3 text-[13px] leading-6 text-white/70"
        >
          {quoteLines.map((ql, idx) => (
            <div key={idx}>{renderInlineMarkdown(ql)}</div>
          ))}
        </blockquote>
      );
      continue;
    }

    // Checklist or unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: Array<{ lineIdx: number; text: string; checkbox: boolean | null }> = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const raw = lines[i].replace(/^\s*[-*+]\s+/, '');
        const checkMatch = /^\[([ xX])\]\s*(.*)$/.exec(raw);
        if (checkMatch) {
          items.push({
            lineIdx: i,
            text: checkMatch[2],
            checkbox: checkMatch[1].toLowerCase() === 'x',
          });
        } else {
          items.push({ lineIdx: i, text: raw, checkbox: null });
        }
        i += 1;
      }
      elements.push(
        <ul key={key++} className="my-2 space-y-1.5 text-[13px] leading-6 text-white/82">
          {items.map((item) => (
            <li key={item.lineIdx} className="flex items-start gap-2.5">
              {item.checkbox !== null ? (
                <button
                  type="button"
                  onClick={() => onToggleCheckbox?.(item.lineIdx)}
                  className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                    item.checkbox
                      ? 'border-white/50 bg-white/85 text-[#0b0e15]'
                      : 'border-white/25 bg-white/[0.04] hover:border-white/45'
                  } ${onToggleCheckbox ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  {item.checkbox && <Check size={11} strokeWidth={2.8} />}
                </button>
              ) : (
                <span className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-white/45" />
              )}
              <span className={item.checkbox ? 'text-white/45 line-through' : ''}>
                {renderInlineMarkdown(item.text)}
              </span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      elements.push(
        <ol key={key++} className="my-2 space-y-1.5 text-[13px] leading-6 text-white/82">
          {items.map((text, idx) => (
            <li key={idx} className="flex items-start gap-2.5">
              <span className="mono mt-0.5 w-5 shrink-0 text-right text-[12px] text-white/40">
                {idx + 1}.
              </span>
              <span>{renderInlineMarkdown(text)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s+|```|\s*[-*+]\s+|\s*\d+\.\s+|\s*>|(-{3,}|\*{3,}|_{3,})$)/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    elements.push(
      <p key={key++} className="my-2 text-[13px] leading-6 text-white/82">
        {renderInlineMarkdown(paraLines.join(' '))}
      </p>
    );
  }

  return (
    <div className={`select-text ${className}`}>
      {elements.length > 0 ? (
        elements
      ) : (
        <div className="text-[13px] text-white/35">Empty document</div>
      )}
    </div>
  );
}
